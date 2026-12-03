namespace IMApp.Application.DTOs.Responses;

public class GroupDirectoryItemResponse
{
    public Guid Id { get; set; }
    public string? Title { get; set; }
    public string? Avatar { get; set; }
    public int Type { get; set; } = 2;
    public int MemberCount { get; set; }
    public DateTime CreatedAt { get; set; }
    public List<GroupAvatarMemberResponse> AvatarMembers { get; set; } = new();
}
