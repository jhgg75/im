using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using System.Security.Cryptography;
using System.Text.Json;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Repositories;

namespace IMApp.Application.Services;

public class MessageAppService : ApplicationService, IMessageService
{
    private readonly IMessageRepository _messageRepository;
    private readonly IConversationRepository _conversationRepository;
    private readonly IUserConversationSummaryRepository _summaryRepository;
    private readonly IRealtimeNotifier _realtimeNotifier;

    public MessageAppService(
        IMessageRepository messageRepository,
        IConversationRepository conversationRepository,
        IUserConversationSummaryRepository summaryRepository,
        IRealtimeNotifier realtimeNotifier)
    {
        _messageRepository = messageRepository;
        _conversationRepository = conversationRepository;
        _summaryRepository = summaryRepository;
        _realtimeNotifier = realtimeNotifier;
    }

    public virtual async Task<MessageResponse> SendAsync(Guid currentUserId, SendMessageRequest request, CancellationToken cancellationToken = default)
    {
        if (!Enum.IsDefined(typeof(MessageType), request.MessageType) || request.MessageType == (int)MessageType.System)
        {
            throw new InvalidOperationException("不支持发送此消息类型");
        }
        var conversation = await _conversationRepository.GetWithMembersAsync(request.ConversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        var senderMember = conversation.GetSendingMember(currentUserId, DateTime.UtcNow);

        if (request.ClientMessageId is { } clientMessageId &&
            await _messageRepository.GetByIdAsync(clientMessageId, cancellationToken) is { } existing)
        {
            existing.EnsureSameSend(currentUserId, conversation.Id, (MessageType)request.MessageType,
                request.Content, request.ExtraData, request.ReplyToMessageId);
            var replyTargets = existing.ReplyToMessageId is { } existingReplyId
                ? await _messageRepository.GetReplyTargetsAsync(conversation.Id, [existingReplyId], cancellationToken)
                : [];
            return MapMessage(existing, senderMember.User, replyTargets.SingleOrDefault());
        }

        Message? replyTarget = null;
        if (request.ReplyToMessageId is { } replyToMessageId)
        {
            var targets = await _messageRepository.GetReplyTargetsAsync(
                conversation.Id, [replyToMessageId], cancellationToken);
            replyTarget = targets.SingleOrDefault();
            if (replyTarget is null || replyTarget.RecalledAt.HasValue)
            {
                throw new InvalidOperationException("要回复的消息不存在或已撤回");
            }
        }

        var nextSequence = conversation.AllocateNextMessageSequence();
        var message = Message.Create(
            request.ConversationId,
            currentUserId,
            nextSequence,
            (MessageType)request.MessageType,
            request.Content,
            request.ExtraData,
            request.ReplyToMessageId,
            request.ClientMessageId);

        message.MarkAsSent();
        conversation.ApplyLastMessage(message);
        await _messageRepository.AddAsync(message, cancellationToken);

        var summaries = (await _summaryRepository.GetAllForConversationAsync(conversation.Id, cancellationToken))
            .ToDictionary(x => x.UserId);
        foreach (var member in conversation.Members.Where(x => !x.IsDeleted))
        {
            if (!summaries.TryGetValue(member.UserId, out var summary))
            {
                summary = UserConversationSummary.Create(
                    member.UserId,
                    conversation.Id,
                    GetConversationTitleForMember(conversation, member.UserId),
                    conversation.Avatar,
                    conversation.Type);
                await _summaryRepository.AddAsync(summary, cancellationToken);
            }
            else if (summary.IsDeleted)
            {
                summary.Restore(GetConversationTitleForMember(conversation, member.UserId), conversation.Avatar, conversation.Type);
            }

            summary.UpdateLastMessage(message);

            if (member.UserId != currentUserId)
            {
                summary.IncreaseUnreadTo(message.Sequence);
            }
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var response = MapMessage(message, conversation.Members.First(x => x.UserId == currentUserId).User, replyTarget);
        var recipientIds = conversation.Members.Where(x => !x.IsDeleted).Select(x => x.UserId.ToString());
        await _realtimeNotifier.SendToUsersAsync(recipientIds, "ReceiveMessage", response, cancellationToken);

        return response;
    }

    public virtual async Task<UploadProgressAudience> PrepareUploadProgressAsync(Guid currentUserId, UploadProgressRequest request, CancellationToken cancellationToken = default)
    {
        if (request.UploadId == Guid.Empty || request.ConversationId == Guid.Empty || request.TotalBytes is <= 0 or > 9_007_199_254_740_991L ||
            request.UploadedBytes < 0 || request.UploadedBytes > request.TotalBytes || !Enum.IsDefined(request.Stage) ||
            !double.IsFinite(request.Duration) || request.Duration is < 0 or > 86400)
        {
            throw new InvalidOperationException("上传进度参数无效");
        }
        var conversation = await _conversationRepository.GetWithMembersAsync(request.ConversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");
        var now = DateTime.UtcNow;
        var member = conversation.GetSendingMember(currentUserId, now);
        var progress = new MessageUploadProgressResponse(request.UploadId, conversation.Id, currentUserId,
            member.User.Nickname ?? member.User.Username, member.User.Avatar,
            request.UploadedBytes, request.TotalBytes, (int)Math.Min(99, request.UploadedBytes * 100 / request.TotalBytes),
            request.Duration, request.Stage, now);
        return new UploadProgressAudience(conversation.Members.Where(item => !item.IsDeleted).Select(item => item.UserId).ToArray(), progress);
    }

    public virtual async Task<OperationResult> RecallAsync(Guid currentUserId, RecallMessageRequest request, CancellationToken cancellationToken = default)
    {
        var message = await _messageRepository.GetByIdAsync(request.MessageId, cancellationToken);
        if (message == null)
        {
            return OperationResult.ErrorResult("消息不存在");
        }

        var conversation = await _conversationRepository.GetWithMembersAsync(message.ConversationId, cancellationToken);
        if (conversation == null || !conversation.Members.Any(x => x.UserId == currentUserId && !x.IsDeleted))
        {
            return OperationResult.ErrorResult("当前用户不在会话中");
        }

        message.Recall(currentUserId);
        await _messageRepository.UpdateAsync(message, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var recipientIds = conversation.Members.Where(x => !x.IsDeleted).Select(x => x.UserId.ToString());
        await _realtimeNotifier.SendToUsersAsync(recipientIds, "MessageRecalled", new
        {
            MessageId = message.Id,
            ConversationId = message.ConversationId,
            RecalledAt = message.RecalledAt
        }, cancellationToken);

        return OperationResult.SuccessResult("消息已撤回");
    }

    public virtual async Task<OperationResult> MarkAsReadAsync(Guid currentUserId, MarkMessagesAsReadRequest request, CancellationToken cancellationToken = default)
    {
        var member = await _conversationRepository.GetMemberAsync(request.ConversationId, currentUserId, cancellationToken);
        if (member == null)
        {
            var notice = await _summaryRepository.GetDissolutionNoticeAsync(currentUserId, request.ConversationId, cancellationToken);
            if (notice != null)
            {
                var changed = notice.UnreadCount > 0;
                notice.UpdateReadProgress(notice.LastMessageSequence, notice.LastMessageId);
                await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
                if (changed)
                {
                    await _realtimeNotifier.SendToUserAsync(currentUserId.ToString(), "ConversationRead", new ConversationReadResponse
                    {
                        ConversationId = notice.ConversationId, LastReadSequence = notice.LastReadSequence,
                        LastMessageSequence = notice.LastMessageSequence, UnreadCount = 0
                    }, cancellationToken);
                }
                return OperationResult.SuccessResult("已标记为已读");
            }
            return OperationResult.ErrorResult("会话成员不存在");
        }

        var lastReadSequence = member.LastReadSequence;
        var lastReadMessageId = member.LastReadMessageId;
        if (request.MessageIds is { Count: > 0 } ids)
        {
            var latestPresented = await _messageRepository.GetLatestPresentedPositionAsync(
                currentUserId, request.ConversationId, member.LastReadSequence, ids.ToHashSet(), cancellationToken);
            if (latestPresented != null)
            {
                lastReadSequence = latestPresented.Sequence;
                lastReadMessageId = latestPresented.Id;
            }
        }
        else if (await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken) is { } conversation)
        {
            lastReadSequence = conversation.LastMessageSequence;
            lastReadMessageId = conversation.LastMessageId;
        }

        var summary = await _summaryRepository.GetByUserAndConversationAsync(currentUserId, request.ConversationId, cancellationToken);
        var position = await _conversationRepository.AdvanceReadProgressAsync(
            request.ConversationId, currentUserId, lastReadSequence, lastReadMessageId, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        if (position.LastReadSequence != member.LastReadSequence ||
            (summary != null && (position.LastReadSequence != summary.LastReadSequence || position.UnreadCount != summary.UnreadCount)))
        {
            // The notifier publishes after commit and targets every session of this user only.
            await _realtimeNotifier.SendToUserAsync(currentUserId.ToString(), "ConversationRead", new ConversationReadResponse
            {
                ConversationId = request.ConversationId,
                LastReadSequence = position.LastReadSequence,
                LastMessageSequence = position.LastMessageSequence,
                UnreadCount = position.UnreadCount
            }, cancellationToken);
        }
        return OperationResult.SuccessResult("已标记为已读");
    }

    public virtual async Task<MessageListResponse> GetHistoryAsync(Guid currentUserId, GetHistoryMessagesRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken);
        if (conversation == null || conversation.IsDeleted)
        {
            var notice = await _summaryRepository.GetDissolutionNoticeAsync(currentUserId, request.ConversationId, cancellationToken);
            if (notice != null)
            {
                // Former members can read this one persisted notice, never the dissolved group's old content.
                var noticeItems = request.BeforeSequence == null || request.BeforeSequence > notice.LastMessageSequence
                    ? new List<MessageResponse> { GroupDissolutionNotice.Map(notice) } : [];
                var noticeVersion = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(noticeItems)));
                var unchanged = string.Equals(request.CacheVersion, noticeVersion, StringComparison.Ordinal);
                return new MessageListResponse { Messages = unchanged ? [] : noticeItems, HasMore = false, CacheVersion = noticeVersion, NotModified = unchanged };
            }
            throw new InvalidOperationException("会话不存在或已解散");
        }

        if (!await _conversationRepository.IsMemberAsync(request.ConversationId, currentUserId, cancellationToken))
        {
            throw new InvalidOperationException("当前用户不在会话中");
        }

        var messages = await _messageRepository.GetByConversationAsync(
            request.ConversationId,
            request.BeforeSequence,
            request.Count,
            cancellationToken);

        var items = await MapMessagesAsync(request.ConversationId, messages.OrderBy(x => x.Sequence), cancellationToken);
        // Validate membership and the current page, including recall and reply-target
        // state, before allowing a client to reuse its locally encrypted history.
        var version = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(items)));
        var notModified = string.Equals(request.CacheVersion, version, StringComparison.Ordinal);

        return new MessageListResponse
        {
            Messages = notModified ? [] : items,
            CacheVersion = version,
            NotModified = notModified,
            HasMore = messages.Count >= request.Count,
            OldestMessageTime = messages.MinBy(x => x.CreatedAt)?.CreatedAt
        };
    }

    public virtual async Task<List<MessageResponse>> SearchAsync(Guid currentUserId, SearchMessagesRequest request, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.Keyword))
        {
            return [];
        }

        var conversation = await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken);
        if (conversation == null || conversation.IsDeleted)
        {
            throw new InvalidOperationException("会话不存在或已解散");
        }

        if (!await _conversationRepository.IsMemberAsync(request.ConversationId, currentUserId, cancellationToken))
        {
            throw new InvalidOperationException("当前用户不在会话中");
        }

        var messages = await _messageRepository.SearchInConversationAsync(
            request.ConversationId,
            request.Keyword.Trim(),
            cancellationToken);

        return await MapMessagesAsync(
            request.ConversationId, messages.OrderByDescending(x => x.Sequence), cancellationToken);
    }

    public virtual async Task<List<OfflineMessageResponse>> GetOfflineMessagesAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var summaries = await _summaryRepository.GetByUserIdOrderedAsync(currentUserId, cancellationToken);
        var unreadSummaries = summaries.Where(x => x.UnreadCount > 0).ToList();
        var result = new List<OfflineMessageResponse>();
        var notices = (await _summaryRepository.GetDissolutionNoticesAsync(currentUserId, cancellationToken))
            .ToDictionary(summary => summary.ConversationId);

        foreach (var summary in unreadSummaries)
        {
            if (notices.TryGetValue(summary.ConversationId, out var notice))
            {
                var message = GroupDissolutionNotice.Map(notice);
                result.Add(new OfflineMessageResponse { MessageId = message.Id, ConversationId = message.ConversationId,
                    SenderId = message.SenderId, SenderName = message.SenderName, Type = message.Type, Content = message.Content, CreatedAt = message.CreatedAt });
                continue;
            }
            var unreadMessages = await _messageRepository.GetUnreadByUserAsync(currentUserId, summary.ConversationId, cancellationToken);
            result.AddRange(unreadMessages.Where(x => x.RecalledAt == null).Select(x => new OfflineMessageResponse
            {
                MessageId = x.Id,
                ConversationId = x.ConversationId,
                SenderId = x.SenderId,
                SenderName = x.Sender?.Nickname ?? x.Sender?.Username ?? string.Empty,
                Type = (int)x.Type,
                Content = x.Content,
                CreatedAt = x.CreatedAt
            }));
        }

        return result
            .OrderBy(x => x.CreatedAt)
            .Take(200)
            .ToList();
    }

    private async Task<List<MessageResponse>> MapMessagesAsync(
        Guid conversationId, IEnumerable<Message> messages, CancellationToken cancellationToken)
    {
        var items = messages.ToList();
        var replyIds = items.Select(x => x.ReplyToMessageId).OfType<Guid>().Distinct().ToArray();
        if (replyIds.Length == 0)
        {
            return items.Select(x => MapMessage(x, x.Sender, null)).ToList();
        }

        var targets = (await _messageRepository.GetReplyTargetsAsync(conversationId, replyIds, cancellationToken))
            .ToDictionary(x => x.Id);
        return items.Select(x => MapMessage(x, x.Sender,
            x.ReplyToMessageId is { } id ? targets.GetValueOrDefault(id) : null)).ToList();
    }

    private static MessageResponse MapMessage(Message message, User? sender, Message? replyTarget)
    {
        return new MessageResponse
        {
            Id = message.Id,
            ConversationId = message.ConversationId,
            SenderId = message.SenderId,
            Sequence = message.Sequence,
            SenderName = sender?.Nickname ?? sender?.Username ?? string.Empty,
            SenderAvatar = sender?.Avatar,
            Type = (int)message.Type,
            Content = message.Content,
            ExtraData = message.ExtraData,
            Status = (int)message.Status,
            ReplyToMessageId = message.ReplyToMessageId,
            ReplyToMessage = replyTarget is null ? null : MapReplyPreview(replyTarget),
            RecalledAt = message.RecalledAt,
            CreatedAt = message.CreatedAt,
            UpdatedAt = message.UpdatedAt
        };
    }

    private static MessageBriefResponse MapReplyPreview(Message target)
    {
        const int previewLength = 160;
        var content = target.Type == MessageType.Text && !target.RecalledAt.HasValue ? target.Content.Trim() : string.Empty;
        if (content.Length > previewLength)
        {
            var end = char.IsHighSurrogate(content[previewLength - 1]) ? previewLength - 1 : previewLength;
            content = content[..end] + "…";
        }

        return new MessageBriefResponse
        {
            Id = target.Id,
            SenderId = target.SenderId,
            Sequence = target.Sequence,
            SenderName = target.Sender?.Nickname ?? target.Sender?.Username ?? string.Empty,
            Type = (int)target.Type,
            Content = content,
            CreatedAt = target.CreatedAt,
            RecalledAt = target.RecalledAt
        };
    }

    private static string? GetConversationTitleForMember(Conversation conversation, Guid userId)
    {
        if (conversation.Type == ConversationType.Group)
        {
            return conversation.Title;
        }

        var peer = conversation.Members.FirstOrDefault(x => x.UserId != userId && !x.IsDeleted)?.User;
        if (peer == null && conversation.Members.Count(member => !member.IsDeleted) == 1)
        {
            peer = conversation.Members.FirstOrDefault(member => member.UserId == userId && !member.IsDeleted)?.User;
        }
        return peer?.Nickname ?? peer?.Username ?? conversation.Title;
    }
}
