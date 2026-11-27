namespace IMApp.Application.DTOs.Responses;

public class ConversationReadResponse
{
    public Guid ConversationId { get; set; }
    public long LastReadSequence { get; set; }
    public long LastMessageSequence { get; set; }
    public int UnreadCount { get; set; }
}
