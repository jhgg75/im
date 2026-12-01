using IMApp.Domain.Enums;

namespace IMApp.Application.DTOs.Responses;

/// <summary>
/// 消息响应
/// </summary>
public record MessageResponse
{
    // Only realtime delivery sets this per recipient. History and sender responses stay silent.
    public bool ShouldNotify { get; init; }
    public Guid Id { get; set; }
    public Guid ConversationId { get; set; }
    public Guid SenderId { get; set; }
    public long Sequence { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public string? SenderAvatar { get; set; }
    public int Type { get; set; }
    public string Content { get; set; } = string.Empty;
    public string? MediaReference { get; set; }
    public DateTime? MediaExpiresAt { get; set; }
    public string? ExtraData { get; set; }
    public int Status { get; set; }
    public Guid? ReplyToMessageId { get; set; }
    public MessageBriefResponse? ReplyToMessage { get; set; }
    public DateTime? RecalledAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

/// <summary>
/// 消息简略响应
/// </summary>
public class MessageBriefResponse
{
    public Guid Id { get; set; }
    public Guid SenderId { get; set; }
    public long Sequence { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public int Type { get; set; }
    public string Content { get; set; } = string.Empty;
    public DateTime? RecalledAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>
/// 消息列表响应
/// </summary>
public class MessageListResponse
{
    public string? CacheVersion { get; set; }
    public bool NotModified { get; set; }
    public List<MessageResponse> Messages { get; set; } = new();
    public bool HasMore { get; set; }
    public DateTime? OldestMessageTime { get; set; }
}

/// <summary>
/// 离线消息响应
/// </summary>
public record OfflineMessageResponse
{
    public Guid MessageId { get; set; }
    public Guid ConversationId { get; set; }
    public Guid SenderId { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public int Type { get; set; }
    public string Content { get; set; } = string.Empty;
    public string? MediaReference { get; set; }
    public DateTime? MediaExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; }
}
