using Volo.Abp.Uow;
using IMApp.HttpApi.Hubs;
using IMApp.Application.Common.Interfaces;
using Microsoft.AspNetCore.SignalR;
using IMApp.HttpApi.Host.Services;
using IMApp.Application.DTOs.Responses;
using IMApp.HttpApi.Media;

namespace IMApp.HttpApi.Host.Extensions;

public class SignalRRealtimeNotifier : IRealtimeNotifier
{
    private readonly IHubContext<ChatHub> _hubContext;

    private readonly IUnitOfWorkManager _unitOfWorkManager;
    private readonly ChatConnections _connections;
    private readonly IServiceScopeFactory _scopes;

    public SignalRRealtimeNotifier(IHubContext<ChatHub> hubContext, IUnitOfWorkManager unitOfWorkManager,
        ChatConnections connections, IServiceScopeFactory scopes)
    {
        _hubContext = hubContext;
        _unitOfWorkManager = unitOfWorkManager;
        _connections = connections;
        _scopes = scopes;
    }

    public Task SendToUserAsync(string userId, string method, object? data, CancellationToken cancellationToken = default)
    {
        if (method == "AccountSuspended")
        {
            return PublishAsync(async () =>
            {
                try
                {
                    await _hubContext.Clients.User(userId).SendAsync(method, data);
                }
                finally
                {
                    _connections.Disconnect(userId);
                }
            });
        }
        return PublishAsync(() => _hubContext.Clients.User(userId).SendAsync(method, data));
    }

    public Task SendToUsersAsync(IEnumerable<string> userIds, string method, object? data, CancellationToken cancellationToken = default)
    {
        var recipients = userIds.ToArray();
        if (method == "ReceiveMessage" && data is MessageResponse message)
        {
            return PublishAsync(async () =>
            {
                using var scope = _scopes.CreateScope();
                var wire = scope.ServiceProvider.GetRequiredService<IChatWireProtection>();
                var media = scope.ServiceProvider.GetRequiredService<IProtectedMessageMedia>();
                var connected = _connections.ConnectedUsers();
                await Task.WhenAll(recipients.Where(connected.Contains).Select(id =>
                {
                    var viewer = Guid.Parse(id);
                    return _hubContext.Clients.User(id).SendAsync(method, wire.Seal(viewer, "realtime", media.Project(viewer, message)));
                }));
            });
        }
        return PublishAsync(() => _hubContext.Clients.Users(recipients).SendAsync(method, data));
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

    private Task PublishAsync(Func<Task> send)
    {
        if (_unitOfWorkManager.Current is { } unitOfWork)
        {
            unitOfWork.OnCompleted(send);
            return Task.CompletedTask;
        }

        return send();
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
