using System.Security.Claims;
using IMApp.Domain.Repositories;
using Volo.Abp.Uow;

namespace IMApp.HttpApi.Host.Services;

public sealed class AdministrationSessionGuard(IUserRepository users, IUnitOfWorkManager units)
{
    public async Task<bool> IsValidAsync(ClaimsPrincipal? principal, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
        {
            return false;
        }

        var claim = principal.FindFirstValue(ChatSessionGuard.StampClaim);
        if (claim is not null && !Guid.TryParse(claim, out _))
        {
            return false;
        }
        var stamp = Guid.TryParse(claim, out var parsed) ? parsed : (Guid?)null;
        using var unit = units.Begin(requiresNew: false, isTransactional: false);
        var state = await users.GetSessionStateAsync(userId, cancellationToken);
        await unit.CompleteAsync(cancellationToken);
        return state is not null && state.Stamp == stamp && !state.IsSuspendedAt(DateTime.UtcNow);
    }
}
