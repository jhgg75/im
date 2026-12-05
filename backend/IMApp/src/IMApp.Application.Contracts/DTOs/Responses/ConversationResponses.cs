using IMApp.Domain.Enums;

namespace IMApp.Application.DTOs.Responses;

/// <summary>
/// 会话响应
/// </summary>
public class ConversationResponse
{
    public Guid Id { get; set; }
    public string? Title { get; set; }
    public string? Avatar { get; set; }
    public int Type { get; set; }
    public Guid? CreatorId { get; set; }
    public int MaxMembers { get; set; }
    public bool IsArchived { get; set; }
    public DateTime CreatedAt { get; set; }
    public List<ConversationMemberResponse> Members { get; set; } = new();
}

/// <summary>
/// 会话成员响应
/// </summary>
public class ConversationMemberResponse
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public int Role { get; set; }
    public bool IsSpeechRestricted { get; set; }
    public string? NicknameInGroup { get; set; }
    public DateTime JoinedAt { get; set; }
}

/// <summary>
/// 会话列表项响应（用于会话列表）
/// </summary>
public class ConversationListItemResponse
{
    public bool DissolvedByAdministrator { get; set; }
    public bool IsDissolved { get; set; }
    public List<GroupAvatarMemberResponse> AvatarMembers { get; set; } = new();
    public Guid Id { get; set; }
    public string? Title { get; set; }
    public string? Avatar { get; set; }
    public int Type { get; set; }
    
    // 最后消息
    public Guid? LastMessageId { get; set; }
    public string? LastMessageContent { get; set; }
    public int? LastMessageType { get; set; }
    public string? LastMessageSenderName { get; set; }
    public DateTime? LastMessageTime { get; set; }
    public long LastMessageSequence { get; set; }
    public long LastReadSequence { get; set; }
    
    // 未读数和其他状态
    public int UnreadCount { get; set; }
    public bool HasUnreadMention { get; set; }
    public bool IsMuted { get; set; }
    public bool IsPinned { get; set; }
    
    // 对方信息（单聊时有效）
    public Guid? OtherUserId { get; set; }
    public string? OtherUserStatus { get; set; }
}

/// <summary>
/// 会话详情响应
/// </summary>
public class ConversationDetailResponse : ConversationResponse
{
    public bool DissolvedByAdministrator { get; set; }
    public bool IsAdministrativelyRestricted { get; set; }
    public DateTime? AdministrativeRestrictionUntil { get; set; }
    public long? AdministrativeRestrictionRemainingMs { get; set; }
    public bool IsDissolved { get; set; }
    public bool IsGroupMuted { get; set; }
    public string? SpeechRestriction { get; set; }
    public string? Announcement { get; set; }
    public int MemberCount { get; set; }
    public int OnlineMemberCount { get; set; }
    public List<UserBriefResponse> OnlineMembers { get; set; } = new();
    public bool IsCurrentUserMember { get; set; }
    public string? CurrentUserRole { get; set; }
}
