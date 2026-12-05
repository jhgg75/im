using Volo.Abp.Uow;
using IMApp.HttpApi.Hubs;
using IMApp.Application.Common.Interfaces;
using Microsoft.AspNetCore.SignalR;
using IMApp.HttpApi.Host.Services;
using IMApp.Application.DTOs.Responses;
using IMApp.HttpApi.Media;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Repositories;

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

    public Task EndClientSessionAsync(Guid userId, Guid sessionId, string message, CancellationToken cancellationToken = default)
    {
        return PublishAsync(async () =>
        {
            try
            {
                var ids = _connections.ForSession(userId, sessionId);
                if (ids.Count > 0)
                {
                    await _hubContext.Clients.Clients(ids).SendAsync("SessionReplaced", new { sessionId, message });
                }
            }
            finally
            {
                _connections.DisconnectSession(userId, sessionId);
            }
        });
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
                using var unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWorkManager>().Begin(requiresNew: true, isTransactional: false);
                var wire = scope.ServiceProvider.GetRequiredService<IChatWireProtection>();
                var media = scope.ServiceProvider.GetRequiredService<IProtectedMessageMedia>();
                var conversations = scope.ServiceProvider.GetRequiredService<IConversationRepository>();
                var conversation = await conversations.GetWithMembersAsync(message.ConversationId);
                if (conversation == null && message.Type == (int)MessageType.System)
                {
                    conversation = await conversations.GetDissolvedWithMembersAsync(message.ConversationId, message.Id);
                    if (conversation == null || (conversation.CreatorId != message.SenderId && conversation.DissolvedByAdministratorId != message.SenderId)) return;
                }
                var members = conversation?.Members.Where(x => !x.IsDeleted).ToDictionary(x => x.UserId);
                var connected = _connections.ConnectedUsers();
                await Task.WhenAll(recipients.Where(connected.Contains).Select(id =>
                {
                    var viewer = Guid.Parse(id);
                    if (members == null || !members.TryGetValue(viewer, out var member))
                    {
                        return Task.CompletedTask;
                    }
                    var projected = media.Project(viewer, message) with
                    {
                        ShouldNotify = MessageNotificationPolicy.ShouldNotify(message.SenderId, (MessageType)message.Type,
                            conversation!.Type == ConversationType.Group ? message.ExtraData : null, member)
                    };
                    return _hubContext.Clients.User(id).SendAsync(method, wire.Seal(viewer, "realtime", projected));
                }));
                await unitOfWork.CompleteAsync();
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
