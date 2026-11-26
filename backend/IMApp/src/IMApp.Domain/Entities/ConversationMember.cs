using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Entities;

/// <summary>
/// 会话成员
/// </summary>
public class ConversationMember : Entity<Guid>, IAuditableEntity, ISoftDeletable
{
    public Guid ConversationId { get; private set; }
    public Guid UserId { get; private set; }
    public MemberRole Role { get; private set; }
    public string? NicknameInGroup { get; private set; }
    public long JoinedBySequence { get; private set; }
    public long LastReadSequence { get; private set; }
    public Guid? LastReadMessageId { get; private set; }
    public DateTime? LastReadTime { get; private set; }
    public bool IsMuted { get; private set; }
    public bool IsPinned { get; private set; }
    public Guid? InviterId { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    
    // 导航属性
    public Conversation Conversation { get; private set; } = null!;
    public User User { get; private set; } = null!;
    public User? Inviter { get; private set; }
    
    private ConversationMember() { }
    
    public static ConversationMember Create(
        Guid conversationId,
        Guid userId,
        MemberRole role = MemberRole.Member,
        Guid? inviterId = null,
        string? nicknameInGroup = null)
    {
        return new ConversationMember
        {
            Id = Guid.NewGuid(),
            ConversationId = conversationId,
            UserId = userId,
            Role = role,
            InviterId = inviterId,
            NicknameInGroup = nicknameInGroup,
            JoinedBySequence = 0,
            CreatedAt = DateTime.UtcNow
        };
    }

    public void SetJoinedBySequence(long joinedBySequence)
    {
        JoinedBySequence = joinedBySequence;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void ChangeRole(MemberRole newRole)
    {
        Role = newRole;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SetNicknameInGroup(string? nickname)
    {
        NicknameInGroup = nickname;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void UpdateReadProgress(long lastReadSequence, Guid? lastReadMessageId, DateTime? lastReadTime = null)
    {
        if (lastReadSequence < LastReadSequence)
        {
            return;
        }

        LastReadSequence = lastReadSequence;
        LastReadMessageId = lastReadMessageId;
        LastReadTime = lastReadTime ?? DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SetMuteStatus(bool isMuted)
    {
        IsMuted = isMuted;
        UpdatedAt = DateTime.UtcNow;
    }

    public bool IsSpeechRestricted { get; private set; }

    public void RestrictSpeech(bool restricted)
    {
        IsSpeechRestricted = restricted;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SetPinStatus(bool isPinned)
    {
        IsPinned = isPinned;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
    }

    public void Restore(MemberRole role, Guid? inviterId = null)
    {
        IsDeleted = false;
        DeletedAt = null;
        Role = role;
        InviterId = inviterId;
        NicknameInGroup = null;
        IsMuted = false;
        IsSpeechRestricted = false;
        IsPinned = false;
        UpdatedAt = DateTime.UtcNow;
    }
}
