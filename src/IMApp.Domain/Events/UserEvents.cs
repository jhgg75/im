using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Events;

// 用户相关领域事件
public record UserCreatedEvent(Guid UserId, string Username) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record UserProfileUpdatedEvent(Guid UserId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record UserStatusChangedEvent(Guid UserId, UserStatus NewStatus) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record UserDeletedEvent(Guid UserId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

// 会话相关领域事件
public record ConversationCreatedEvent(Guid ConversationId, ConversationType Type, Guid CreatorId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record ConversationUpdatedEvent(Guid ConversationId, string? Title, string? Avatar) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record ConversationDeletedEvent(Guid ConversationId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MemberJoinedEvent(Guid ConversationId, Guid UserId, MemberRole Role) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MemberLeftEvent(Guid ConversationId, Guid UserId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MemberRoleChangedEvent(Guid ConversationId, Guid UserId, MemberRole OldRole, MemberRole NewRole) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

// 消息相关领域事件
public record MessageCreatedEvent(Guid MessageId, Guid ConversationId, Guid SenderId, MessageType Type) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MessageSentEvent(Guid MessageId, Guid ConversationId, Guid SenderId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MessageDeliveredEvent(Guid MessageId, Guid ConversationId, Guid UserId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MessageReadEvent(Guid MessageId, Guid ConversationId, Guid UserId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MessageRecalledEvent(Guid MessageId, Guid ConversationId, Guid SenderId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record MessageEditedEvent(Guid MessageId, Guid ConversationId, Guid SenderId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

// 好友请求相关领域事件
public record FriendRequestAcceptedEvent(Guid RequestId, Guid SenderId, Guid ReceiverId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}

public record FriendRequestRejectedEvent(Guid RequestId, Guid SenderId, Guid ReceiverId) : IDomainEvent
{
    public DateTime OccurredOn { get; } = DateTime.UtcNow;
}
