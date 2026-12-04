namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 发送消息请求
/// </summary>
public class SendMessageRequest
{
    public Guid? ClientMessageId { get; set; }
    public Guid ConversationId { get; set; }
    public int MessageType { get; set; }
    public string Content { get; set; } = string.Empty;
    public string? ExtraData { get; set; }
    public Guid? ReplyToMessageId { get; set; }
}

/// <summary>
/// 撤回消息请求
/// </summary>
public class RecallMessageRequest
{
    public Guid MessageId { get; set; }
}

/// <summary>
/// 编辑消息请求
/// </summary>
public class EditMessageRequest
{
    public Guid MessageId { get; set; }
    public string NewContent { get; set; } = string.Empty;
}

/// <summary>
/// 标记消息已读请求
/// </summary>
public class MarkMessagesAsReadRequest
{
    public Guid ConversationId { get; set; }
    public List<Guid>? MessageIds { get; set; }
}

/// <summary>
/// 获取历史消息请求
/// </summary>
public class GetHistoryMessagesRequest
{
    public Guid ConversationId { get; set; }
    public long? BeforeSequence { get; set; }
    public int Count { get; set; } = 20;
    public string? CacheVersion { get; set; }
}

/// <summary>
/// 搜索消息请求
/// </summary>
public class SearchMessagesRequest
{
    public Guid ConversationId { get; set; }
    public string Keyword { get; set; } = string.Empty;
}
