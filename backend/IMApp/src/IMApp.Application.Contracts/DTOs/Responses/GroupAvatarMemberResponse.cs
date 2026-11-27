namespace IMApp.Application.DTOs.Responses;

public class GroupAvatarMemberResponse
{
    public Guid UserId { get; set; }
    public string DisplayName { get; set; } = string.Empty;
    public string? Avatar { get; set; }
}
