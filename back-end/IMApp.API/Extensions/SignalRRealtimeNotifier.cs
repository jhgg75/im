using IMApp.API.Hubs;
using IMApp.Application.Common.Interfaces;
using Microsoft.AspNetCore.SignalR;

namespace IMApp.API.Extensions;

public class SignalRRealtimeNotifier : IRealtimeNotifier
{
    private readonly IHubContext<ChatHub> _hubContext;

    public SignalRRealtimeNotifier(IHubContext<ChatHub> hubContext)
    {
        _hubContext = hubContext;
    }

    public Task SendToUserAsync(string userId, string method, object? data, CancellationToken cancellationToken = default)
    {
        return _hubContext.Clients.User(userId).SendAsync(method, data, cancellationToken);
    }

    public Task SendToUsersAsync(IEnumerable<string> userIds, string method, object? data, CancellationToken cancellationToken = default)
    {
        return _hubContext.Clients.Users(userIds).SendAsync(method, data, cancellationToken);
    }

    public Task SendToGroupAsync(string groupName, string method, object? data, CancellationToken cancellationToken = default)
    {
        return _hubContext.Clients.Group(groupName).SendAsync(method, data, cancellationToken);
    }

    public Task SendToGroupsAsync(IEnumerable<string> groupNames, string method, object? data, CancellationToken cancellationToken = default)
    {
        return _hubContext.Clients.Groups(groupNames).SendAsync(method, data, cancellationToken);
    }

    public Task SendToAllAsync(string method, object? data, CancellationToken cancellationToken = default)
    {
        return _hubContext.Clients.All.SendAsync(method, data, cancellationToken);
    }

    public Task AddToGroupAsync(string userId, string groupName, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task RemoveFromGroupAsync(string userId, string groupName, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }
}
