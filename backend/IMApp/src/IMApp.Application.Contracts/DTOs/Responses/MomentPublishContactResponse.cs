namespace IMApp.Application.DTOs.Responses;

public class MomentPublishContactResponse
{
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Alias { get; set; }
    public string? Avatar { get; set; }
}
