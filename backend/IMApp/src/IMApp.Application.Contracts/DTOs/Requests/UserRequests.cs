namespace IMApp.Application.DTOs.Requests;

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
