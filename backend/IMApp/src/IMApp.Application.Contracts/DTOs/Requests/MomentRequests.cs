namespace IMApp.Application.DTOs.Requests;

public class CreateMomentCommentRequest
{
    public string Content { get; set; } = string.Empty;
    public Guid? ReplyToCommentId { get; set; }
}
