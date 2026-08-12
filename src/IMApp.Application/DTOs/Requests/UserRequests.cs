namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 更新用户资料请求
/// </summary>
public class UpdateProfileRequest
{
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string? PhoneNumber { get; set; }
    public string? Email { get; set; }
}

/// <summary>
/// 更新用户状态请求
/// </summary>
public class UpdateStatusRequest
{
    public int Status { get; set; }
}

/// <summary>
/// 搜索用户请求
/// </summary>
public class SearchUsersRequest
{
    public string Keyword { get; set; } = string.Empty;
    public int MaxResults { get; set; } = 20;
}
