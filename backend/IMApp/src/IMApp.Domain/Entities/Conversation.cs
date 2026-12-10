using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Entities;

/// <summary>
/// 会话实体
/// </summary>
public class Conversation : Entity<Guid>, IAuditableEntity, ISoftDeletable, IHasDomainEvents
{
    public const string AdministratorDissolutionNotice = "该群已被系统管理员解散";
    private readonly List<IDomainEvent> _domainEvents = new();
    
    public string? Title { get; private set; }
    public string? Avatar { get; private set; }
    public ConversationType Type { get; private set; }
    public Guid? CreatorId { get; private set; }
    public int MaxMembers { get; private set; } = 500;
    public int ActiveMemberCount { get; private set; }
    public long MessageCount { get; private set; }
    public Guid? LastMessageId { get; private set; }
    public long LastMessageSequence { get; private set; }
    public DateTime? LastMessageAt { get; private set; }
    public bool IsArchived { get; private set; }
    public bool IsGroupMuted { get; private set; }
    public bool IsPermanentlyRestricted { get; private set; }
    public DateTime? AdministrativeRestrictionUntil { get; private set; }
    public string? AdministrativeRestrictionReason { get; private set; }
    public Guid? DissolvedByAdministratorId { get; private set; }
    public string? Announcement { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    
    public IReadOnlyCollection<IDomainEvent> DomainEvents => _domainEvents.AsReadOnly();
    
    // 导航属性
    public User? Creator { get; private set; }
    public ICollection<ConversationMember> Members { get; private set; } = new List<ConversationMember>();
    public ICollection<Message> Messages { get; private set; } = new List<Message>();
    public ICollection<UserConversationSummary> UserSummaries { get; private set; } = new List<UserConversationSummary>();
    
    private Conversation() { }
    
    public static Conversation CreatePrivate(Guid creatorId, Guid targetUserId)
    {
        var conversation = new Conversation
        {
            Id = Guid.NewGuid(),
            Type = ConversationType.Private,
            CreatorId = creatorId,
            MaxMembers = 2,
            ActiveMemberCount = creatorId == targetUserId ? 1 : 2,
            CreatedAt = DateTime.UtcNow
        };
        
        // 添加创建者为成员
        conversation.Members.Add(ConversationMember.Create(conversation.Id, creatorId, MemberRole.Member));
        if (targetUserId != creatorId)
        {
            conversation.Members.Add(ConversationMember.Create(conversation.Id, targetUserId, MemberRole.Member));
        }
        
        conversation.AddDomainEvent(new Events.ConversationCreatedEvent(conversation.Id, conversation.Type, creatorId));
        
        return conversation;
    }
    
    public static Conversation CreateGroup(string title, Guid creatorId, string? avatar = null, int maxMembers = 500)
    {
        if (string.IsNullOrWhiteSpace(title))
            throw new ArgumentException("群聊名称不能为空", nameof(title));
        
        var conversation = new Conversation
        {
            Id = Guid.NewGuid(),
            Title = title,
            Avatar = avatar,
            Type = ConversationType.Group,
            CreatorId = creatorId,
            MaxMembers = maxMembers,
            ActiveMemberCount = 1,
            CreatedAt = DateTime.UtcNow
        };
        
        // 创建者自动成为群主
        conversation.Members.Add(ConversationMember.Create(conversation.Id, creatorId, MemberRole.Owner));
        
        conversation.AddDomainEvent(new Events.ConversationCreatedEvent(conversation.Id, conversation.Type, creatorId));
        
        return conversation;
    }
    
    public void UpdateInfo(string? title, string? avatar)
    {
        if (!string.IsNullOrWhiteSpace(title))
            Title = title;
        
        if (avatar != null)
            Avatar = avatar;
        
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.ConversationUpdatedEvent(Id, Title, Avatar));
    }

    public bool IsGroupOwner(Guid userId) =>
        Type == ConversationType.Group && CreatorId == userId && Members.Any(x => x.UserId == userId && !x.IsDeleted);

    public void SetGroupMute(bool muted)
    {
        IsGroupMuted = muted;
        UpdatedAt = DateTime.UtcNow;
    }

    public void SetAnnouncement(string announcement)
    {
        Announcement = announcement.Length == 0 ? null : announcement;
        UpdatedAt = DateTime.UtcNow;
    }

    public bool IsAdministrativelyRestrictedAt(DateTime utcNow) =>
        IsPermanentlyRestricted || AdministrativeRestrictionUntil > utcNow;

    public ConversationMember GetSendingMember(Guid userId, DateTime utcNow)
    {
        if (IsDeleted)
        {
            throw new InvalidOperationException("会话已解散");
        }
        var member = Members.FirstOrDefault(item => item.UserId == userId && !item.IsDeleted)
            ?? throw new IMApp.Domain.Exceptions.ForbiddenException("当前用户不在会话中");
        if (GetSpeechRestriction(member, utcNow) is { } restriction)
        {
            throw new IMApp.Domain.Exceptions.ForbiddenException(restriction);
        }
        return member;
    }

    public string? GetSpeechRestriction(ConversationMember member, DateTime utcNow)
    {
        if (Type == ConversationType.Group && IsAdministrativelyRestrictedAt(utcNow))
            return "该群已被系统管理员封控，暂时无法发送消息";
        if (Type != ConversationType.Group || CreatorId == member.UserId)
        {
            return null;
        }

        if (member.IsSpeechRestricted)
        {
            return "你已被群主禁言";
        }

        return IsGroupMuted && member.Role != MemberRole.Admin ? "群主已开启全群禁言" : null;
    }
    
    public void AddMember(Guid userId, MemberRole role = MemberRole.Member, Guid? inviterId = null)
    {
        if (Members.Count >= MaxMembers)
            throw new InvalidOperationException("群聊成员数已达上限");
        
        if (Members.Any(m => m.UserId == userId && !m.IsDeleted))
            throw new InvalidOperationException("用户已是群成员");
        
        var member = ConversationMember.Create(Id, userId, role, inviterId);
        Members.Add(member);
        ActiveMemberCount++;
        
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MemberJoinedEvent(Id, userId, role));
    }

    public void MarkMemberRestored(Guid userId, MemberRole role)
    {
        if (Members.Count >= MaxMembers)
            throw new InvalidOperationException("群聊成员数已达上限");

        ActiveMemberCount = Members.Count(m => !m.IsDeleted) + 1;
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MemberJoinedEvent(Id, userId, role));
    }
    
    public void RemoveMember(Guid userId, Guid operatorId)
    {
        var member = Members.FirstOrDefault(m => m.UserId == userId && !m.IsDeleted);
        if (member == null)
            throw new InvalidOperationException("用户不是群成员");
        
        if (!IsGroupOwner(operatorId))
            throw new InvalidOperationException("只有群主可以移除成员");

        if (member.UserId == CreatorId)
            throw new InvalidOperationException("不能移除群主");
        
        member.SoftDelete();
        if (ActiveMemberCount > 0)
        {
            ActiveMemberCount--;
        }

        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MemberLeftEvent(Id, userId));
    }

    public void Leave(Guid userId)
    {
        var member = Members.FirstOrDefault(m => m.UserId == userId && !m.IsDeleted);
        if (member == null)
            throw new InvalidOperationException("用户不是群成员");

        if (member.Role == MemberRole.Owner)
            throw new InvalidOperationException("群主不能直接退出群聊，请先解散群聊");

        member.SoftDelete();
        if (ActiveMemberCount > 0)
        {
            ActiveMemberCount--;
        }

        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MemberLeftEvent(Id, userId));
    }

    public long AllocateNextMessageSequence()
    {
        // This is the allocated sequence watermark; retention must never make IDs or read positions go backwards.
        MessageCount = Math.Max(MessageCount, LastMessageSequence) + 1;
        UpdatedAt = DateTime.UtcNow;
        return MessageCount;
    }

    public void ApplyLastMessage(Message message)
    {
        LastMessageId = message.Id;
        LastMessageSequence = message.Sequence;
        LastMessageAt = message.CreatedAt;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void ChangeMemberRole(Guid userId, MemberRole newRole, Guid operatorId)
    {
        var member = Members.FirstOrDefault(m => m.UserId == userId && !m.IsDeleted);
        if (member == null)
            throw new InvalidOperationException("用户不是群成员");
        
        var operatorMember = Members.FirstOrDefault(m => m.UserId == operatorId && !m.IsDeleted);
        if (operatorMember == null)
            throw new InvalidOperationException("操作者不是群成员");
        
        // 只有群主可以变更角色
        if (operatorMember.Role != MemberRole.Owner)
            throw new InvalidOperationException("只有群主可以变更成员角色");
        
        // 不能变更群主角色
        if (member.Role == MemberRole.Owner)
            throw new InvalidOperationException("不能变更群主角色");
        
        var oldRole = member.Role;
        member.ChangeRole(newRole);
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MemberRoleChangedEvent(Id, userId, oldRole, newRole));
    }
    
    public void Archive()
    {
        IsArchived = true;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void Unarchive()
    {
        IsArchived = false;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public Message Dissolve(Guid operatorId)
    {
        if (Type != ConversationType.Group || CreatorId != operatorId)
        {
            throw new InvalidOperationException("只有群主可以解散群聊");
        }
        return CreateDissolutionNotice(operatorId, "群主已解散该群聊");
    }

    public Message DissolveByAdministrator(Guid administratorId)
    {
        if (Type != ConversationType.Group || administratorId == Guid.Empty || IsDeleted)
            throw new InvalidOperationException("群聊不存在或已解散");
        DissolvedByAdministratorId = administratorId;
        return CreateDissolutionNotice(administratorId, AdministratorDissolutionNotice);
    }

    public bool SetAdministrativeRestriction(bool permanent, DateTime? until, string? reason, DateTime utcNow)
    {
        if (Type != ConversationType.Group || IsDeleted)
            throw new InvalidOperationException("群聊不存在或已解散");
        if (until.HasValue && (permanent || until <= utcNow))
            throw new ArgumentException("封控到期时间无效", nameof(until));

        reason = permanent || until.HasValue ? reason?.Trim() : null;
        if (string.IsNullOrEmpty(reason)) reason = null;
        if (IsPermanentlyRestricted == permanent && AdministrativeRestrictionUntil == until && AdministrativeRestrictionReason == reason)
            return false;

        IsPermanentlyRestricted = permanent;
        AdministrativeRestrictionUntil = until;
        AdministrativeRestrictionReason = reason;
        UpdatedAt = utcNow;
        return true;
    }

    private Message CreateDissolutionNotice(Guid operatorId, string content)
    {
        if (IsDeleted)
        {
            throw new InvalidOperationException("群聊已解散");
        }
        var notice = Message.Create(Id, operatorId, AllocateNextMessageSequence(), MessageType.System,
            content, null, null);
        notice.MarkAsSent();
        ApplyLastMessage(notice);
        SoftDelete();
        return notice;
    }

    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.ConversationDeletedEvent(Id));
    }
    
    public void AddDomainEvent(IDomainEvent domainEvent)
    {
        _domainEvents.Add(domainEvent);
    }
    
    public void ClearDomainEvents()
    {
        _domainEvents.Clear();
    }
}
