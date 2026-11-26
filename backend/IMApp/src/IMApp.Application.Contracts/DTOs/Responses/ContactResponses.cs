namespace IMApp.Application.DTOs.Responses;

/// <summary>
/// 联系人响应
/// </summary>
public class ContactResponse
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ContactUserId { get; set; }
    public string ContactUsername { get; set; } = string.Empty;
    public string? ContactNickname { get; set; }
    public string? ContactAvatar { get; set; }
    public string? Alias { get; set; }
    public string? ExtraInfo { get; set; }
    public bool IsBlocked { get; set; }
    public bool IsMuted { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>
/// 联系人列表项响应
/// </summary>
public class ContactListItemResponse
{
    public Guid Id { get; set; }
    public Guid ContactUserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string? Alias { get; set; }
    public int Status { get; set; }
    public bool IsBlocked { get; set; }
}

/// <summary>
/// 被拉黑的联系人响应
/// </summary>
public class BlockedContactResponse
{
    public Guid Id { get; set; }
    public Guid ContactUserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public DateTime BlockedAt { get; set; }
}
