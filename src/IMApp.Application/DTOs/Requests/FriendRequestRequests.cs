namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 发送好友请求
/// </summary>
public class SendFriendRequest
{
    public Guid ReceiverId { get; set; }
    public string? Message { get; set; }
}

/// <summary>
/// 接受好友请求
/// </summary>
public class AcceptFriendRequest
{
    public Guid RequestId { get; set; }
    public string? RemarkAlias { get; set; }
}

/// <summary>
/// 拒绝好友请求
/// </summary>
public class RejectFriendRequest
{
    public Guid RequestId { get; set; }
}

/// <summary>
/// 忽略好友请求
/// </summary>
public class IgnoreFriendRequest
{
    public Guid RequestId { get; set; }
}

/// <summary>
/// 取消已发送的好友请求
/// </summary>
public class CancelFriendRequest
{
    public Guid RequestId { get; set; }
}
