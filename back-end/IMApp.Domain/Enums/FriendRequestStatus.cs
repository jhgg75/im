namespace IMApp.Domain.Enums;

/// <summary>
/// 好友请求状态
/// </summary>
public enum FriendRequestStatus
{
    /// <summary>
    /// 待处理
    /// </summary>
    Pending = 0,
    
    /// <summary>
    /// 已接受
    /// </summary>
    Accepted = 1,
    
    /// <summary>
    /// 已拒绝
    /// </summary>
    Rejected = 2,
    
    /// <summary>
    /// 已忽略
    /// </summary>
    Ignored = 3
}
