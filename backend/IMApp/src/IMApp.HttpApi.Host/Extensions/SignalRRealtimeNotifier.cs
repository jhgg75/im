using Volo.Abp.Uow;
using IMApp.HttpApi.Hubs;
using IMApp.Application.Common.Interfaces;
using Microsoft.AspNetCore.SignalR;

namespace IMApp.HttpApi.Host.Extensions;

public class SignalRRealtimeNotifier : IRealtimeNotifier
{
    private readonly IHubContext<ChatHub> _hubContext;

    private readonly IUnitOfWorkManager _unitOfWorkManager;

    public SignalRRealtimeNotifier(IHubContext<ChatHub> hubContext, IUnitOfWorkManager unitOfWorkManager)
    {
        _hubContext = hubContext;
        _unitOfWorkManager = unitOfWorkManager;
    }

    public Task SendToUserAsync(string userId, string method, object? data, CancellationToken cancellationToken = default)
    {
        return PublishAsync(() => _hubContext.Clients.User(userId).SendAsync(method, data));
    }

    public Task SendToUsersAsync(IEnumerable<string> userIds, string method, object? data, CancellationToken cancellationToken = default)
    {
        var recipients = userIds.ToArray();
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
