using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;

namespace IMApp.Application.Services;

public class ConversationAppService : ApplicationService, IConversationService
{
    private readonly IConversationRepository _conversationRepository;
    private readonly IContactRepository _contactRepository;
    private readonly IMessageRepository _messageRepository;
    private readonly IUserRepository _userRepository;
    private readonly IUserConversationSummaryRepository _summaryRepository;
    private readonly IRealtimeNotifier _realtimeNotifier;
    private readonly GroupDissolutionService _groupDissolution;
    private readonly IChatRetentionRepository _retention;

    public ConversationAppService(
        IConversationRepository conversationRepository,
        IContactRepository contactRepository,
        IMessageRepository messageRepository,
        IUserRepository userRepository,
        IUserConversationSummaryRepository summaryRepository,
        IRealtimeNotifier realtimeNotifier,
        GroupDissolutionService groupDissolution,
        IChatRetentionRepository retention)
    {
        _conversationRepository = conversationRepository;
        _contactRepository = contactRepository;
        _messageRepository = messageRepository;
        _userRepository = userRepository;
        _summaryRepository = summaryRepository;
        _realtimeNotifier = realtimeNotifier;
        _groupDissolution = groupDissolution;
        _retention = retention;
    }

    public virtual async Task<ConversationResponse> CreatePrivateAsync(Guid currentUserId, CreatePrivateConversationRequest request, CancellationToken cancellationToken = default)
    {
        var currentUser = await _userRepository.GetByIdAsync(currentUserId, cancellationToken)
            ?? throw new InvalidOperationException("当前用户不存在");
        var targetUser = await _userRepository.GetByIdAsync(request.TargetUserId, cancellationToken)
            ?? throw new InvalidOperationException("目标用户不存在");

        var existing = await _conversationRepository.GetPrivateConversationAsync(currentUserId, request.TargetUserId, cancellationToken);
        if (existing != null)
        {
            var existingWithMembers = await _conversationRepository.GetWithMembersAsync(existing.Id, cancellationToken) ?? existing;
            return MapConversation(existingWithMembers);
        }

        var conversation = Conversation.CreatePrivate(currentUserId, request.TargetUserId);
        await _conversationRepository.AddAsync(conversation, cancellationToken);

        await _summaryRepository.AddAsync(UserConversationSummary.Create(
            currentUserId, conversation.Id, targetUser.Nickname ?? targetUser.Username, targetUser.Avatar, ConversationType.Private), cancellationToken);
        if (request.TargetUserId != currentUserId)
        {
            await _summaryRepository.AddAsync(UserConversationSummary.Create(
                request.TargetUserId, conversation.Id, currentUser.Nickname ?? currentUser.Username, currentUser.Avatar, ConversationType.Private), cancellationToken);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return MapConversation(conversation);
    }

    public virtual async Task<ConversationResponse> CreateGroupAsync(Guid currentUserId, CreateGroupConversationRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = Conversation.CreateGroup(request.Title, currentUserId, request.Avatar, request.MaxMembers);

        foreach (var memberId in request.InitialMembers?.Distinct().Where(x => x != currentUserId) ?? [])
        {
            conversation.AddMember(memberId);
        }

        await _conversationRepository.AddAsync(conversation, cancellationToken);

        foreach (var member in conversation.Members)
        {
            await _summaryRepository.AddAsync(UserConversationSummary.Create(
                member.UserId, conversation.Id, conversation.Title, conversation.Avatar, ConversationType.Group), cancellationToken);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyGroupChangeAsync(conversation, "GroupCreated", null, cancellationToken);
        return MapConversation(conversation);
    }

    public virtual async Task<ConversationResponse?> GetByIdAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken);
        return conversation == null ? null : MapConversation(conversation);
    }

    public virtual async Task<ConversationDetailResponse> GetDetailAsync(Guid currentUserId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken);
        if (conversation == null)
        {
            var notice = await _summaryRepository.GetDissolutionNoticeAsync(currentUserId, conversationId, cancellationToken)
                ?? throw new NotFoundException("会话不存在");
            return new ConversationDetailResponse
            {
                Id = conversationId, Title = notice.ConversationTitle, Avatar = notice.ConversationAvatar,
                Type = (int)ConversationType.Group, IsDissolved = true,
                DissolvedByAdministrator = notice.Conversation?.DissolvedByAdministratorId.HasValue == true,
                SpeechRestriction = "群聊已解散，无法发送消息", CreatedAt = notice.CreatedAt
            };
        }
        var member = conversation.Members.FirstOrDefault(x => x.UserId == currentUserId && !x.IsDeleted)
            ?? throw new ForbiddenException("你已不在当前会话中");

        var now = DateTime.UtcNow;
        var restrictedUntil = conversation.AdministrativeRestrictionUntil > now
            ? DateTime.SpecifyKind(conversation.AdministrativeRestrictionUntil.Value, DateTimeKind.Utc)
            : (DateTime?)null;
        var response = new ConversationDetailResponse
        {
            Id = conversation.Id,
            Title = conversation.Title,
            Avatar = conversation.Avatar,
            Type = (int)conversation.Type,
            CreatorId = conversation.CreatorId,
            MaxMembers = conversation.MaxMembers,
            IsArchived = conversation.IsArchived,
            CreatedAt = conversation.CreatedAt,
            Members = conversation.Members
                .Where(x => !x.IsDeleted)
                .Select(MapMember)
                .ToList(),
            MemberCount = conversation.Members.Count(x => !x.IsDeleted),
            IsCurrentUserMember = true,
            CurrentUserRole = member.Role.ToString(),
            IsGroupMuted = conversation.IsGroupMuted,
            IsAdministrativelyRestricted = conversation.IsAdministrativelyRestrictedAt(now),
            AdministrativeRestrictionUntil = restrictedUntil,
            AdministrativeRestrictionRemainingMs = restrictedUntil is { } until ? (long)Math.Ceiling((until - now).TotalMilliseconds) : null,
            SpeechRestriction = conversation.GetSpeechRestriction(member, now),
            Announcement = conversation.Announcement
        };

        return response;
    }

    public virtual async Task<ConversationReadPositionResponse> GetReadPositionAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetByIdAsync(conversationId, cancellationToken);
        if (conversation == null || conversation.IsDeleted)
        {
            var notice = await _summaryRepository.GetDissolutionNoticeAsync(userId, conversationId, cancellationToken)
                ?? throw new NotFoundException("会话不存在");
            return new ConversationReadPositionResponse(conversationId, notice.LastReadSequence, notice.LastMessageSequence, notice.UnreadCount);
        }
        var member = await _conversationRepository.GetMemberAsync(conversationId, userId, cancellationToken);
        if (member == null || member.IsDeleted) throw new ForbiddenException("你已不在当前会话中");
        var summary = await _summaryRepository.GetByUserAndConversationAsync(userId, conversationId, cancellationToken);
        var read = Math.Max(member.LastReadSequence, summary?.LastReadSequence ?? 0);
        var latest = Math.Max(read, Math.Max(conversation.LastMessageSequence, summary?.LastMessageSequence ?? 0));
        var unread = (int)Math.Min(int.MaxValue, Math.Min(summary?.UnreadCount ?? latest - read, latest - read));
        if ((await _retention.GetAsync(cancellationToken)).PurgedBeforeUtc != null)
        {
            unread = await _messageRepository.GetUnreadCountAsync(userId, conversationId, cancellationToken);
        }
        return new ConversationReadPositionResponse(conversationId, read, latest, Math.Max(0, unread));
    }

    public virtual async Task<List<ConversationListItemResponse>> GetUserConversationsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var summaries = await _summaryRepository.GetByUserIdOrderedAsync(userId, cancellationToken);
        var cutoff = (await _retention.GetAsync(cancellationToken)).PurgedBeforeUtc;
        var retainedUnread = cutoff.HasValue ? await _messageRepository.GetUnreadCountsAsync(userId, cancellationToken) : null;
        var dissolvedNotices = (await _summaryRepository.GetDissolutionNoticesAsync(userId, cancellationToken)).ToDictionary(summary => summary.ConversationId);
        var dissolvedIds = dissolvedNotices.Keys.ToHashSet();
        var activeConversationIds = (await _conversationRepository.GetByUserIdAsync(userId, cancellationToken))
            .Select(x => x.Id)
            .ToHashSet();
        summaries = summaries.Where(x => activeConversationIds.Contains(x.ConversationId) || dissolvedIds.Contains(x.ConversationId)).ToList();
        var groupAvatars = await _conversationRepository.GetGroupAvatarMembersAsync(
            summaries.Where(x => x.ConversationType == ConversationType.Group).Select(x => x.ConversationId), cancellationToken);
        var senderIds = summaries.Where(x => x.LastMessageSenderId.HasValue).Select(x => x.LastMessageSenderId!.Value).Distinct();
        var senders = (await _userRepository.GetByIdsAsync(senderIds, cancellationToken)).ToDictionary(x => x.Id, x => x);

        var conversations = new Dictionary<Guid, Conversation>();
        foreach (var summary in summaries.Where(x => x.ConversationType == ConversationType.Private))
        {
            var conversation = await _conversationRepository.GetWithMembersAsync(summary.ConversationId, cancellationToken);
            if (conversation != null)
            {
                conversations[summary.ConversationId] = conversation;
            }
        }

        var privateContacts = new Dictionary<Guid, Contact>();
        foreach (var conversation in conversations.Values)
        {
            var otherUserId = conversation.Members.FirstOrDefault(member => member.UserId != userId && !member.IsDeleted)?.UserId;
            if (!otherUserId.HasValue || privateContacts.ContainsKey(otherUserId.Value))
            {
                continue;
            }

            var contact = await _contactRepository.GetByUserAndContactIdAsync(userId, otherUserId.Value, cancellationToken);
            if (contact != null)
            {
                privateContacts[otherUserId.Value] = contact;
            }
        }

        var unreadMentionConversationIds = new HashSet<Guid>();
        foreach (var summary in summaries.Where(x => x.ConversationType == ConversationType.Group && x.UnreadCount > 0 && !dissolvedIds.Contains(x.ConversationId)))
        {
            var unreadMessages = await _messageRepository.GetUnreadByUserAsync(userId, summary.ConversationId, cancellationToken);
            if (unreadMessages.Any(message => MessageNotificationPolicy.IsMentioned(message.ExtraData, userId)))
            {
                unreadMentionConversationIds.Add(summary.ConversationId);
            }
        }

        return summaries.Select(x =>
        {
            var otherUser = conversations.TryGetValue(x.ConversationId, out var conversation)
                ? conversation.Members.FirstOrDefault(member => member.UserId != userId && !member.IsDeleted)?.User
                : null;
            if (otherUser == null && x.ConversationType == ConversationType.Private && conversation != null &&
                conversation.Members.Count(member => !member.IsDeleted) == 1)
            {
                otherUser = conversation.Members.FirstOrDefault(member => member.UserId == userId && !member.IsDeleted)?.User;
            }
            var isSelfConversation = otherUser?.Id == userId && x.ConversationType == ConversationType.Private;
            var expiredPreview = cutoff.HasValue && x.LastMessageTime < cutoff;
            var contactAlias = otherUser != null && privateContacts.TryGetValue(otherUser.Id, out var contact)
                ? contact.Alias
                : null;

            return new ConversationListItemResponse
            {
                Id = x.ConversationId,
                IsDissolved = dissolvedIds.Contains(x.ConversationId),
                DissolvedByAdministrator = dissolvedNotices.TryGetValue(x.ConversationId, out var dissolution) && dissolution.Conversation?.DissolvedByAdministratorId.HasValue == true,
                AvatarMembers = groupAvatars.TryGetValue(x.ConversationId, out var avatarMembers)
                    ? avatarMembers.Select(m => new GroupAvatarMemberResponse { UserId = m.UserId, DisplayName = m.DisplayName, Avatar = m.Avatar }).ToList()
                    : new(),
                Title = isSelfConversation ? $"{otherUser!.Nickname ?? otherUser.Username}（我）" : contactAlias ?? otherUser?.Nickname ?? otherUser?.Username ?? x.ConversationTitle,
                Avatar = x.ConversationType == ConversationType.Private ? otherUser?.Avatar : x.ConversationAvatar,
                Type = (int)x.ConversationType,
                LastMessageId = expiredPreview ? null : x.LastMessageId,
                LastMessageContent = expiredPreview ? null : x.LastMessageContent,
                LastMessageType = !expiredPreview && x.LastMessageType.HasValue ? (int)x.LastMessageType.Value : null,
                LastMessageSenderName = !expiredPreview && x.LastMessageSenderId.HasValue && senders.TryGetValue(x.LastMessageSenderId.Value, out var sender)
                    ? sender.Nickname ?? sender.Username
                    : null,
                LastMessageTime = expiredPreview ? null : x.LastMessageTime,
                LastMessageSequence = x.LastMessageSequence,
                LastReadSequence = x.LastReadSequence,
                UnreadCount = expiredPreview ? 0 : retainedUnread != null && !dissolvedIds.Contains(x.ConversationId)
                    ? retainedUnread.GetValueOrDefault(x.ConversationId) : x.UnreadCount,
                HasUnreadMention = unreadMentionConversationIds.Contains(x.ConversationId),
                IsMuted = x.IsMuted,
                IsPinned = x.IsPinned,
                OtherUserId = otherUser?.Id,
                OtherUserStatus = otherUser?.Status.ToString()
            };
        }).ToList();
    }

    public virtual async Task<List<GroupDirectoryItemResponse>> GetUserGroupsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var groups = await _conversationRepository.GetGroupsByUserIdAsync(userId, cancellationToken);
        var avatars = await _conversationRepository.GetGroupAvatarMembersAsync(groups.Select(group => group.Id), cancellationToken);
        return groups.Select(group => new GroupDirectoryItemResponse
        {
            Id = group.Id, Title = group.Title, Avatar = group.Avatar, MemberCount = group.ActiveMemberCount,
            CreatedAt = group.CreatedAt,
            AvatarMembers = avatars.TryGetValue(group.Id, out var members)
                ? members.Select(member => new GroupAvatarMemberResponse { UserId = member.UserId, DisplayName = member.DisplayName, Avatar = member.Avatar }).ToList()
                : new()
        }).ToList();
    }

    public virtual async Task<ConversationResponse> UpdateAsync(Guid currentUserId, Guid conversationId, UpdateConversationRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        if (!conversation.Members.Any(x => x.UserId == currentUserId && !x.IsDeleted) ||
            (conversation.Type == ConversationType.Group && !conversation.IsGroupOwner(currentUserId)))
        {
            throw new ForbiddenException("只有群主可以修改群资料");
        }

        if (request.Announcement is { } announcement && conversation.Type == ConversationType.Group)
        {
            if (announcement.Length > 500) throw new ValidationException("群公告最多 500 个字符");
            conversation.SetAnnouncement(announcement.Trim());
        }
        if (request.Title is not null || request.Avatar is not null)
        {
            conversation.UpdateInfo(request.Title, request.Avatar);
            foreach (var summary in await _summaryRepository.GetByConversationIdAsync(conversationId, cancellationToken))
            {
                summary.UpdateConversationInfo(conversation.Title, conversation.Avatar);
            }
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyGroupChangeAsync(conversation, "DetailsChanged", null, cancellationToken);
        return MapConversation(conversation);
    }

    public virtual async Task<OperationResult> DeleteAsync(Guid currentUserId, Guid conversationId, bool dissolveGroup = false, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken);
        if (conversation == null)
        {
            if (!dissolveGroup && await _summaryRepository.GetDissolutionNoticeAsync(currentUserId, conversationId, cancellationToken) is { } notice)
            {
                notice.Hide();
                await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
                return OperationResult.SuccessResult("聊天已删除");
            }
            return OperationResult.ErrorResult("会话不存在");
        }

        if (!conversation.Members.Any(x => x.UserId == currentUserId && !x.IsDeleted))
        {
            return OperationResult.ErrorResult("你不在当前会话中");
        }

        if (dissolveGroup)
        {
            if (conversation.Type != ConversationType.Group)
            {
                return OperationResult.ErrorResult("只有群聊可以解散");
            }

            if (conversation.CreatorId != currentUserId)
            {
                return OperationResult.ErrorResult("只有群主可以解散群聊");
            }

            await _groupDissolution.DissolveAsync(conversation, currentUserId, false, cancellationToken);
            return OperationResult.SuccessResult("群聊已解散");
        }

        var currentSummary = await _summaryRepository.GetByUserAndConversationAsync(currentUserId, conversationId, cancellationToken);
        if (currentSummary != null)
        {
            currentSummary.Hide();
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("聊天已删除");
    }

    public virtual Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default) =>
        _conversationRepository.IsMemberAsync(conversationId, userId, cancellationToken);

    public virtual async Task<OperationResult> AddMemberAsync(Guid currentUserId, Guid conversationId, AddMemberRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        if (conversation.Type != ConversationType.Group)
        {
            return OperationResult.ErrorResult("只有群聊可以添加成员");
        }

        var operatorMember = conversation.Members.FirstOrDefault(x => x.UserId == currentUserId && !x.IsDeleted);
        if (operatorMember == null)
        {
            return OperationResult.ErrorResult("当前用户不在会话中");
        }

        var isOwner = conversation.IsGroupOwner(currentUserId);
        if (!isOwner && !await _contactRepository.IsContactAsync(currentUserId, request.UserId, cancellationToken))
        {
            throw new ForbiddenException("只能邀请自己的好友入群");
        }

        var targetUser = await _userRepository.GetByIdAsync(request.UserId, cancellationToken);
        if (targetUser == null)
        {
            return OperationResult.ErrorResult("目标用户不存在");
        }

        if (conversation.Members.Any(x => x.UserId == request.UserId && !x.IsDeleted))
        {
            return OperationResult.SuccessResult("用户已在群聊中");
        }

        if (conversation.Members.Count >= conversation.MaxMembers)
        {
            return OperationResult.ErrorResult("群聊成员数已达上限");
        }

        var role = isOwner && Enum.TryParse<MemberRole>(request.Role, true, out var parsedRole) && parsedRole == MemberRole.Admin
            ? MemberRole.Admin
            : MemberRole.Member;
        var now = DateTime.UtcNow;
        await _conversationRepository.UpsertMemberAsync(
            conversationId,
            request.UserId,
            role,
            currentUserId,
            conversation.LastMessageSequence,
            conversation.LastMessageId,
            now,
            cancellationToken);

        await _summaryRepository.UpsertVisibleAsync(
            request.UserId,
            conversationId,
            conversation.Title,
            conversation.Avatar,
            conversation.Type,
            conversation.LastMessageSequence,
            conversation.LastMessageId,
            now,
            cancellationToken);

        await _conversationRepository.RefreshActiveMemberCountAsync(conversationId, now, cancellationToken);
        await NotifyGroupChangeAsync(conversation, "MemberAdded", request.UserId, cancellationToken);
        return OperationResult.SuccessResult("成员已添加");
    }

    public virtual async Task<OperationResult> RemoveMemberAsync(Guid currentUserId, Guid conversationId, RemoveMemberRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        if (conversation.Type != ConversationType.Group)
        {
            return OperationResult.ErrorResult("只有群聊可以移除成员");
        }
        if (!conversation.IsGroupOwner(currentUserId))
        {
            throw new ForbiddenException("只有群主可以移除成员");
        }

        conversation.RemoveMember(request.UserId, currentUserId);
        var summary = await _summaryRepository.GetByUserAndConversationAsync(request.UserId, conversationId, cancellationToken);
        if (summary != null)
        {
            summary.Hide();
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyGroupChangeAsync(conversation, "MemberRemoved", request.UserId, cancellationToken);
        return OperationResult.SuccessResult("成员已移除");
    }

    public virtual async Task<OperationResult> SetSpeechRestrictionAsync(Guid currentUserId, Guid conversationId,
        Guid? memberId, bool restricted, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken)
            ?? throw new NotFoundException("群聊不存在");
        if (!conversation.IsGroupOwner(currentUserId))
        {
            throw new ForbiddenException("只有群主可以设置群聊禁言");
        }

        if (memberId is { } id)
        {
            if (id == currentUserId) throw new ValidationException("不能禁言群主");
            var member = conversation.Members.FirstOrDefault(x => x.UserId == id && !x.IsDeleted)
                ?? throw new NotFoundException("该用户已不在群聊中");
            member.RestrictSpeech(restricted);
        }
        else
        {
            conversation.SetGroupMute(restricted);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyGroupChangeAsync(conversation, "SpeechRestrictionChanged", memberId, cancellationToken);
        return OperationResult.SuccessResult(restricted ? "禁言已开启" : "禁言已解除");
    }

    private Task NotifyGroupChangeAsync(Conversation conversation, string type, Guid? userId, CancellationToken cancellationToken)
    {
        var recipients = conversation.Members.Where(member => !member.IsDeleted).Select(member => member.UserId);
        if (userId.HasValue) recipients = recipients.Append(userId.Value);
        return _realtimeNotifier.SendToUsersAsync(recipients.Distinct().Select(id => id.ToString()),
            "ConversationChanged", new { conversationId = conversation.Id, type, userId, creatorId = conversation.CreatorId, conversationTitle = conversation.Title }, cancellationToken);
    }

    public virtual async Task<OperationResult> ChangeMemberRoleAsync(Guid currentUserId, Guid conversationId, ChangeMemberRoleRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        if (!conversation.IsGroupOwner(currentUserId))
        {
            throw new ForbiddenException("只有群主可以变更成员角色");
        }
        if (!Enum.TryParse<MemberRole>(request.NewRole, true, out var role) || role is not (MemberRole.Admin or MemberRole.Member))
        {
            return OperationResult.ErrorResult("角色无效");
        }

        conversation.ChangeMemberRole(request.UserId, role, currentUserId);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("成员角色已更新");
    }

    public virtual async Task<OperationResult> UpdateGroupNicknameAsync(Guid currentUserId, Guid conversationId, UpdateGroupNicknameRequest request, CancellationToken cancellationToken = default)
    {
        var member = await _conversationRepository.GetMemberAsync(conversationId, currentUserId, cancellationToken);
        if (member == null)
        {
            return OperationResult.ErrorResult("当前用户不在会话中");
        }

        member.SetNicknameInGroup(request.Nickname);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("群昵称已更新");
    }

    public virtual async Task<OperationResult> LeaveConversationAsync(Guid currentUserId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(conversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        if (conversation.Type != ConversationType.Group)
        {
            return OperationResult.ErrorResult("私聊无需退出");
        }

        conversation.Leave(currentUserId);
        var summary = await _summaryRepository.GetByUserAndConversationAsync(currentUserId, conversationId, cancellationToken);
        if (summary != null)
        {
            summary.Hide();
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyGroupChangeAsync(conversation, "MemberLeft", currentUserId, cancellationToken);
        return OperationResult.SuccessResult("已退出会话");
    }

    public virtual async Task<OperationResult> SetMuteAsync(Guid userId, Guid conversationId, SetMuteRequest request, CancellationToken cancellationToken = default)
    {
        var member = await _conversationRepository.GetMemberAsync(conversationId, userId, cancellationToken);
        if (member == null)
        {
            return OperationResult.ErrorResult("会话成员不存在");
        }

        member.SetMuteStatus(request.IsMuted);
        var summary = await _summaryRepository.GetByUserAndConversationAsync(userId, conversationId, cancellationToken);
        summary?.SetMuteStatus(request.IsMuted);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("静音状态已更新");
    }

    public virtual async Task<OperationResult> SetPinAsync(Guid userId, Guid conversationId, SetPinRequest request, CancellationToken cancellationToken = default)
    {
        var member = await _conversationRepository.GetMemberAsync(conversationId, userId, cancellationToken);
        if (member == null)
        {
            return OperationResult.ErrorResult("会话成员不存在");
        }

        member.SetPinStatus(request.IsPinned);
        var summary = await _summaryRepository.GetByUserAndConversationAsync(userId, conversationId, cancellationToken);
        summary?.SetPinStatus(request.IsPinned);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("置顶状态已更新");
    }

    public virtual async Task<OperationResult> ArchiveConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetByIdAsync(conversationId, cancellationToken);
        if (conversation == null)
        {
            return OperationResult.ErrorResult("会话不存在");
        }

        conversation.Archive();
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("会话已归档");
    }

    public virtual async Task<OperationResult> UnarchiveConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetByIdAsync(conversationId, cancellationToken);
        if (conversation == null)
        {
            return OperationResult.ErrorResult("会话不存在");
        }

        conversation.Unarchive();
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("会话已取消归档");
    }

    private static ConversationResponse MapConversation(Conversation conversation)
    {
        return new ConversationResponse
        {
            Id = conversation.Id,
            Title = conversation.Title,
            Avatar = conversation.Avatar,
            Type = (int)conversation.Type,
            CreatorId = conversation.CreatorId,
            MaxMembers = conversation.MaxMembers,
            IsArchived = conversation.IsArchived,
            CreatedAt = conversation.CreatedAt,
            Members = conversation.Members
                .Where(x => !x.IsDeleted)
                .Select(MapMember)
                .ToList()
        };
    }

    private static ConversationMemberResponse MapMember(ConversationMember member)
    {
        return new ConversationMemberResponse
        {
            Id = member.Id,
            UserId = member.UserId,
            Username = member.User?.Username ?? string.Empty,
            Nickname = member.User?.Nickname,
            Avatar = member.User?.Avatar,
            Role = (int)member.Role,
            IsSpeechRestricted = member.IsSpeechRestricted,
            NicknameInGroup = member.NicknameInGroup,
            JoinedAt = member.CreatedAt
        };
    }

}
