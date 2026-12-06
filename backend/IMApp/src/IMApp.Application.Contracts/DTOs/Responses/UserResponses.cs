namespace IMApp.Application.DTOs.Responses;

/// <summary>
/// 用户响应
/// </summary>
public class UserResponse
{
    public bool IsExternalAccount { get; set; }
    public List<string> ExternalProviders { get; set; } = new();
    public Guid Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string? PhoneNumber { get; set; }
    public string? Email { get; set; }
    public string? Country { get; set; }
    public string? Region { get; set; }
    public int Status { get; set; }
    public DateTime? LastSeenAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>
/// 当前用户响应
/// </summary>
public class CurrentUserResponse : UserResponse
{
    public int UnreadMessageCount { get; set; }
    public int PendingFriendRequestCount { get; set; }
}

/// <summary>
/// 用户简略信息响应
/// </summary>
public class UserBriefResponse
{
    public Guid Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public int Status { get; set; }
}

/// <summary>
/// 用户搜索响应
/// </summary>
public class UserSearchResponse
{
    public Guid Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public bool IsFriend { get; set; }
}
