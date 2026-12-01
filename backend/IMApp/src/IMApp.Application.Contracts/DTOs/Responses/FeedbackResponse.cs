namespace IMApp.Application.DTOs.Responses;
public class FeedbackResponse
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string Content { get; set; } = string.Empty;
    public string ClientVersion { get; set; } = string.Empty;
    public int Status { get; set; }
    public string AdminNote { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public Guid Revision { get; set; }
}
