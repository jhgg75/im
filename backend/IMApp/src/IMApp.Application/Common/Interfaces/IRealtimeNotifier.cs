namespace IMApp.Application.Common.Interfaces;

/// <summary>
/// 实时通知接口
/// </summary>
public interface IRealtimeNotifier
{
    Task EndClientSessionAsync(Guid userId, Guid sessionId, string message, CancellationToken cancellationToken = default);
    Task SendToUserAsync(string userId, string method, object? data, CancellationToken cancellationToken = default);
    Task SendToUsersAsync(IEnumerable<string> userIds, string method, object? data, CancellationToken cancellationToken = default);
    Task SendToGroupAsync(string groupName, string method, object? data, CancellationToken cancellationToken = default);
    Task SendToGroupsAsync(IEnumerable<string> groupNames, string method, object? data, CancellationToken cancellationToken = default);
    Task SendToAllAsync(string method, object? data, CancellationToken cancellationToken = default);
    Task AddToGroupAsync(string userId, string groupName, CancellationToken cancellationToken = default);
    Task RemoveFromGroupAsync(string userId, string groupName, CancellationToken cancellationToken = default);
}
