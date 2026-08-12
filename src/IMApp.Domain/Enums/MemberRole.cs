namespace IMApp.Domain.Enums;

/// <summary>
/// 成员角色
/// </summary>
public enum MemberRole
{
    /// <summary>
    /// 普通成员
    /// </summary>
    Member = 0,
    
    /// <summary>
    /// 管理员
    /// </summary>
    Admin = 1,
    
    /// <summary>
    /// 群主/创建者
    /// </summary>
    Owner = 2
}
