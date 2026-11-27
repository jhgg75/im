namespace IMApp.Application.DTOs.Requests;

public class CreateMomentRequest
{
    public string Content { get; set; } = string.Empty;
    public List<string> Images { get; set; } = new();
}

public class CreateMomentCommentRequest
{
    public string Content { get; set; } = string.Empty;
    public Guid? ReplyToCommentId { get; set; }
}
