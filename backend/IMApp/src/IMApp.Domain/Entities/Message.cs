using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Entities;

/// <summary>
/// 消息实体
/// </summary>
public class Message : Entity<Guid>, IAuditableEntity, ISoftDeletable, IHasDomainEvents
{
    private readonly List<IDomainEvent> _domainEvents = new();
    
    public Guid ConversationId { get; private set; }
    public Guid SenderId { get; private set; }
    public long Sequence { get; private set; }
    public MessageType Type { get; private set; }
    public string Content { get; private set; } = string.Empty;
    public string? ExtraData { get; private set; }
    public MessageStatus Status { get; private set; }
    public Guid? ReplyToMessageId { get; private set; }
    public DateTime? RecalledAt { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    public IReadOnlyCollection<IDomainEvent> DomainEvents => _domainEvents.AsReadOnly();
    
    // 导航属性
    public Conversation Conversation { get; private set; } = null!;
    public User Sender { get; private set; } = null!;
    public Message? ReplyToMessage { get; private set; }
    private Message() { }

    public static Message CreateFriendAccepted(Guid conversationId, Guid acceptedBy, long sequence)
    {
        var message = Create(conversationId, acceptedBy, sequence, MessageType.System, "通过好友验证，我们一起聊天吧~");
        message.MarkAsSent();
        return message;
    }
    
    public static Message Create(
        Guid conversationId,
        Guid senderId,
        long sequence,
        MessageType type,
        string content,
        string? extraData = null,
        Guid? replyToMessageId = null,
        Guid? messageId = null)
    {
        if (string.IsNullOrWhiteSpace(content))
            throw new ArgumentException("消息内容不能为空", nameof(content));
        if (messageId == Guid.Empty)
        {
            throw new ArgumentException("消息发送标识无效", nameof(messageId));
        }
        
        var message = new Message
        {
            Id = messageId ?? Guid.NewGuid(),
            ConversationId = conversationId,
            SenderId = senderId,
            Sequence = sequence,
            Type = type,
            Content = content,
            ExtraData = extraData,
            Status = MessageStatus.Sending,
            ReplyToMessageId = replyToMessageId,
            CreatedAt = DateTime.UtcNow
        };
        
        message.AddDomainEvent(new Events.MessageCreatedEvent(message.Id, conversationId, senderId, type));
        
        return message;
    }

    public void EnsureSameSend(Guid senderId, Guid conversationId, MessageType type,
        string content, string? extraData, Guid? replyToMessageId)
    {
        if (SenderId != senderId || ConversationId != conversationId || Type != type ||
            Content != content || ExtraData != extraData || ReplyToMessageId != replyToMessageId)
        {
            throw new InvalidOperationException("消息发送标识已用于另一条消息");
        }
    }
    
    public void UpdateStatus(MessageStatus status)
    {
        Status = status;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void MarkAsSent()
    {
        Status = MessageStatus.Sent;
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MessageSentEvent(Id, ConversationId, SenderId));
    }
    
    public void MarkAsDelivered()
    {
        if (Status < MessageStatus.Delivered)
        {
            Status = MessageStatus.Delivered;
            UpdatedAt = DateTime.UtcNow;
        }
    }
    
    public void MarkAsRead()
    {
        if (Status < MessageStatus.Read)
        {
            Status = MessageStatus.Read;
            UpdatedAt = DateTime.UtcNow;
            AddDomainEvent(new Events.MessageReadEvent(Id, ConversationId, SenderId));
        }
    }
    
    public void Recall(Guid operatorId)
    {
        if (SenderId != operatorId)
            throw new InvalidOperationException("只有发送者可以撤回消息");
        
        var minutesSinceSent = (DateTime.UtcNow - CreatedAt).TotalMinutes;
        if (minutesSinceSent > 2)
            throw new InvalidOperationException("消息发送超过2分钟，无法撤回");
        
        RecalledAt = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MessageRecalledEvent(Id, ConversationId, SenderId));
    }
    
    public void Edit(string newContent)
    {
        if (string.IsNullOrWhiteSpace(newContent))
            throw new ArgumentException("消息内容不能为空", nameof(newContent));
        
        Content = newContent;
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.MessageEditedEvent(Id, ConversationId, SenderId));
    }
    
    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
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
