using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Entities;

/// <summary>
/// 用户会话摘要表 - 用于优化会话列表查询
/// </summary>
public class UserConversationSummary : Entity<Guid>, IAuditableEntity, ISoftDeletable
{
    public Guid UserId { get; private set; }
    public Guid ConversationId { get; private set; }
    public string? ConversationTitle { get; private set; }
    public string? ConversationAvatar { get; private set; }
    public ConversationType ConversationType { get; private set; }
    public Guid? LastMessageId { get; private set; }
    public long LastMessageSequence { get; private set; }
    public string? LastMessageContent { get; private set; }
    public MessageType? LastMessageType { get; private set; }
    public Guid? LastMessageSenderId { get; private set; }
    public DateTime? LastMessageTime { get; private set; }
    public int UnreadCount { get; private set; }
    public bool IsMuted { get; private set; }
    public bool IsPinned { get; private set; }
    public long LastReadSequence { get; private set; }
    public Guid? LastReadMessageId { get; private set; }
    public DateTime? LastReadTime { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    
    // 导航属性
    public User User { get; private set; } = null!;
    public Conversation Conversation { get; private set; } = null!;
    public Message? LastMessage { get; private set; }
    
    private UserConversationSummary() { }
    
    public static UserConversationSummary Create(
        Guid userId,
        Guid conversationId,
        string? conversationTitle,
        string? conversationAvatar,
        ConversationType conversationType)
    {
        return new UserConversationSummary
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ConversationId = conversationId,
            ConversationTitle = conversationTitle,
            ConversationAvatar = conversationAvatar,
            ConversationType = conversationType,
            UnreadCount = 0,
            IsMuted = false,
            IsPinned = false,
            IsDeleted = false,
            CreatedAt = DateTime.UtcNow
        };
    }

    public void Restore(string? conversationTitle, string? conversationAvatar, ConversationType conversationType)
    {
        IsDeleted = false;
        DeletedAt = null;
        ConversationTitle = conversationTitle;
        ConversationAvatar = conversationAvatar;
        ConversationType = conversationType;
        UnreadCount = 0;
        LastReadSequence = LastMessageSequence;
        LastReadMessageId = LastMessageId;
        LastReadTime = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
    }

    public void Hide()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
        UnreadCount = 0;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void UpdateLastMessage(Message message)
    {
        LastMessageId = message.Id;
        LastMessageSequence = message.Sequence;
        LastMessageContent = message.Content;
        LastMessageType = message.Type;
        LastMessageSenderId = message.SenderId;
        LastMessageTime = message.CreatedAt;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void IncreaseUnreadTo(long latestSequence)
    {
        if (latestSequence <= LastReadSequence)
        {
            UnreadCount = 0;
        }
        else
        {
            UnreadCount = (int)Math.Min(int.MaxValue, latestSequence - LastReadSequence);
        }

        UpdatedAt = DateTime.UtcNow;
    }
    
    public void UpdateReadProgress(long lastReadSequence, Guid? lastReadMessageId, DateTime? lastReadTime = null)
    {
        if (lastReadSequence >= LastReadSequence)
        {
            LastReadSequence = lastReadSequence;
            LastReadMessageId = lastReadMessageId;
            LastReadTime = lastReadTime ?? DateTime.UtcNow;
            UnreadCount = LastMessageSequence > LastReadSequence
                ? (int)Math.Min(int.MaxValue, LastMessageSequence - LastReadSequence)
                : 0;
            UpdatedAt = DateTime.UtcNow;
        }
    }
    
    public void SetMuteStatus(bool isMuted)
    {
        IsMuted = isMuted;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SetPinStatus(bool isPinned)
    {
        IsPinned = isPinned;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void UpdateConversationInfo(string? title, string? avatar)
    {
        if (!string.IsNullOrWhiteSpace(title))
            ConversationTitle = title;
        
        if (avatar != null)
            ConversationAvatar = avatar;
        
        UpdatedAt = DateTime.UtcNow;
    }
}
