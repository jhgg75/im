using System.Collections.Concurrent;
using System.Security.Claims;
using IMApp.Domain.Repositories;
using Microsoft.AspNetCore.SignalR;
using Volo.Abp.Uow;
using IMApp.Domain.Enums;
using IMApp.Domain.Security;

namespace IMApp.HttpApi.Host.Services;

public sealed class ChatSessionGuard(IUserRepository users, IUnitOfWorkManager units)
{
    public const string StampClaim = "im_session_stamp";
    public const string Suspended = "account_suspended";
    public const string Revoked = "session_revoked";
    public const string Replaced = "session_replaced";

    public async Task<string?> GetDenialAsync(ClaimsPrincipal? principal, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
        {
            return Revoked;
        }
        var claim = principal.FindFirstValue(StampClaim);
        var stamp = Guid.TryParse(claim, out var parsed) ? parsed : (Guid?)null;
        using var unit = units.Begin(requiresNew: false, isTransactional: false);
        var state = await users.GetSessionStateAsync(userId, cancellationToken);
        await unit.CompleteAsync(cancellationToken);
        if (state?.IsSuspendedAt(DateTime.UtcNow) == true)
        {
            return Suspended;
        }
        if (state is null || state.Stamp != stamp)
        {
            return Revoked;
        }
        var platform = principal.FindFirstValue(ClientSessionClaims.Platform);
        if (platform is not (ClientPlatform.Pc or ClientPlatform.Mobile) ||
            !Guid.TryParse(principal.FindFirstValue(ClientSessionClaims.SessionId), out var sessionId))
        {
            return Revoked;
        }
        var currentSession = platform == ClientPlatform.Pc ? state.PcSessionId : state.MobileSessionId;
        return currentSession != sessionId ? Replaced : null;
    }
}

public sealed class ChatConnections : IOnlineUserPresence
{
    private readonly ConcurrentDictionary<string, HubCallerContext> _connections = new();

    public void Add(HubCallerContext connection) => _connections[connection.ConnectionId] = connection;
    public void Remove(string connectionId) => _connections.TryRemove(connectionId, out _);
    public HashSet<string?> ConnectedUsers() => _connections.Values.Select(connection => connection.UserIdentifier).ToHashSet();

    public IReadOnlySet<Guid> GetOnlineUsers(IReadOnlyCollection<Guid>? userIds = null)
    {
        var requested = userIds?.ToHashSet();
        return _connections.Values.Where(connection => !connection.ConnectionAborted.IsCancellationRequested)
            .Select(connection => Guid.TryParse(connection.UserIdentifier, out var userId) ? userId : Guid.Empty)
            .Where(userId => userId != Guid.Empty && (requested == null || requested.Contains(userId))).ToHashSet();
    }

    public void Disconnect(string userId)
    {
        foreach (var connection in _connections.Values)
        {
            if (connection.UserIdentifier == userId)
            {
                connection.Abort();
            }
        }
    }

    public List<string> ForSession(Guid userId, Guid sessionId) => _connections.Values
        .Where(connection => connection.UserIdentifier == userId.ToString() &&
            Guid.TryParse(connection.User?.FindFirstValue(ClientSessionClaims.SessionId), out var id) && id == sessionId)
        .Select(connection => connection.ConnectionId).ToList();

    public void DisconnectSession(Guid userId, Guid sessionId)
    {
        foreach (var id in ForSession(userId, sessionId))
        {
            if (_connections.TryGetValue(id, out var connection))
            {
                connection.Abort();
            }
        }
    }
}

public sealed class ChatSessionHubFilter(ChatSessionGuard guard, ChatConnections connections, IUnitOfWorkManager units) : IHubFilter
{
    public async Task OnConnectedAsync(HubLifetimeContext context, Func<HubLifetimeContext, Task> next)
    {
        try
        {
            if (await guard.GetDenialAsync(context.Context.User, context.Context.ConnectionAborted) is not null)
            {
                context.Context.Abort();
                connections.Remove(context.Context.ConnectionId);
                return;
            }
            connections.Add(context.Context);
            await next(context);
        }
        catch
        {
            connections.Remove(context.Context.ConnectionId);
            throw;
        }
    }

    public Task OnDisconnectedAsync(HubLifetimeContext context, Exception? exception,
        Func<HubLifetimeContext, Exception?, Task> next)
    {
        connections.Remove(context.Context.ConnectionId);
        return next(context, exception);
    }

    public async ValueTask<object?> InvokeMethodAsync(HubInvocationContext context,
        Func<HubInvocationContext, ValueTask<object?>> next)
    {
        if (await guard.GetDenialAsync(context.Context.User, context.Context.ConnectionAborted) is not null)
        {
            context.Context.Abort();
            throw new HubException("当前会话已失效");
        }
        // Hub invocations need their own commit boundary, just like HTTP actions.
        // Publish queued read/message events only after their database updates commit.
        using var unit = units.Begin(requiresNew: true, isTransactional: true);
        var result = await next(context);
        await unit.CompleteAsync(context.Context.ConnectionAborted);
        return result;
    }
}
