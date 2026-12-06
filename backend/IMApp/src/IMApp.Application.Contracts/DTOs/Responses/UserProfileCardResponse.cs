namespace IMApp.Application.DTOs.Responses;

public class UserProfileCardResponse
{
    public List<string> ExternalProviders { get; set; } = new();
    public Guid Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string? Country { get; set; }
    public string? Region { get; set; }
    public bool IsSelf { get; set; }
    public bool IsFriend { get; set; }
    public Guid? ContactId { get; set; }
    public string? Alias { get; set; }
    public string? ExtraInfo { get; set; }
    public DateTime? FriendSince { get; set; }
    public int CommonGroupCount { get; set; }
}
