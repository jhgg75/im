using System.Collections.Concurrent;
using System.Security.Claims;
using IMApp.Domain.Repositories;
using Microsoft.AspNetCore.SignalR;
using Volo.Abp.Uow;

namespace IMApp.HttpApi.Host.Services;

public sealed class ChatSessionGuard(IUserRepository users, IUnitOfWorkManager units)
{
    public const string StampClaim = "im_session_stamp";
    public const string Suspended = "account_suspended";
    public const string Revoked = "session_revoked";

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
        return state is null || state.Stamp != stamp ? Revoked : null;
    }
}

public sealed class ChatConnections
{
    private readonly ConcurrentDictionary<string, HubCallerContext> _connections = new();

    public void Add(HubCallerContext connection) => _connections[connection.ConnectionId] = connection;
    public void Remove(string connectionId) => _connections.TryRemove(connectionId, out _);
    public HashSet<string?> ConnectedUsers() => _connections.Values.Select(connection => connection.UserIdentifier).ToHashSet();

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
}

public sealed class ChatSessionHubFilter(ChatSessionGuard guard, ChatConnections connections) : IHubFilter
{
    public async Task OnConnectedAsync(HubLifetimeContext context, Func<HubLifetimeContext, Task> next)
    {
        connections.Add(context.Context);
        try
        {
            if (await guard.GetDenialAsync(context.Context.User, context.Context.ConnectionAborted) is not null)
            {
                context.Context.Abort();
                connections.Remove(context.Context.ConnectionId);
                return;
            }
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
        return await next(context);
    }
}
