namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 添加联系人请求
/// </summary>
public class AddContactRequest
{
    public Guid ContactUserId { get; set; }
    public string? Alias { get; set; }
    public string? ExtraInfo { get; set; }
}

/// <summary>
/// 更新联系人请求
/// </summary>
public class UpdateContactRequest
{
    public Guid ContactId { get; set; }
    public string? Alias { get; set; }
    public string? ExtraInfo { get; set; }
}

/// <summary>
/// 删除联系人请求
/// </summary>
public class DeleteContactRequest
{
    public Guid ContactId { get; set; }
}

/// <summary>
/// 拉黑联系人请求
/// </summary>
public class BlockContactRequest
{
    public Guid ContactId { get; set; }
}

/// <summary>
/// 取消拉黑联系人请求
/// </summary>
public class UnblockContactRequest
{
    public Guid ContactId { get; set; }
}

/// <summary>
/// 设置联系人静音请求
/// </summary>
public class SetContactMuteRequest
{
    public Guid ContactId { get; set; }
    public bool IsMuted { get; set; }
}

/// <summary>
/// 搜索联系人请求
/// </summary>
public class SearchContactsRequest
{
    public string Keyword { get; set; } = string.Empty;
}
