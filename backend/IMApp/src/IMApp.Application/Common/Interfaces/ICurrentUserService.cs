namespace IMApp.Application.Common.Interfaces;

/// <summary>
/// 当前用户服务接口
/// </summary>
public interface ICurrentUserService
{
    Guid? UserId { get; }
    string? Username { get; }
    string? Nickname { get; }
    bool IsAuthenticated { get; }
    IReadOnlyList<string> Roles { get; }
    
    bool IsInRole(string role);
}
