using IMApp.Domain.Administration;
using IMApp.Domain.Repositories;
using IMApp.Domain.Enums;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Repositories;

public sealed class AdministrationQueries(IDbContextProvider<IMAppDbContext> provider) : IAdministrationQueries
{
    public async Task<AdministrationOverview> GetOverviewAsync(CancellationToken cancellationToken)
    {
        var db = await provider.GetDbContextAsync();
        return new AdministrationOverview(
            await db.Users.CountAsync(x => !x.IsDeleted, cancellationToken),
            await db.Conversations.CountAsync(x => !x.IsDeleted && x.Type == ConversationType.Group, cancellationToken),
            await db.Messages.LongCountAsync(x => !x.IsDeleted && !x.Conversation.IsDeleted, cancellationToken));
    }

    public async Task<AdministrationResult<ManagedUser>> GetUsersAsync(AdministrationQuery request, CancellationToken cancellationToken)
    {
        var db = await provider.GetDbContextAsync();
        var query = db.Users.Where(x => !x.IsDeleted);
        var keyword = request.Keyword?.Trim();
        if (!string.IsNullOrEmpty(keyword))
        {
            query = query.Where(x => x.Username.Contains(keyword) || (x.Nickname != null && x.Nickname.Contains(keyword)));
        }

        return await ReadPageAsync(query.OrderByDescending(x => x.CreatedAt).ThenBy(x => x.Id)
            .Select(x => new ManagedUser(x.Id, x.Username, x.Nickname, x.CreatedAt, x.LastSeenAt,
                x.PermanentlySuspended, x.SuspendedUntil, x.SuspensionReason, false, x.GitHubUserId.HasValue || x.GiteeUserId.HasValue,
                x.GitHubUserId.HasValue ? "github" : x.GiteeUserId.HasValue ? "gitee" : "password")), request, cancellationToken);
    }

    public async Task<AdministrationResult<ManagedGroup>> GetGroupsAsync(AdministrationQuery request, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var db = await provider.GetDbContextAsync();
        var query = db.Conversations.Where(x => !x.IsDeleted && x.Type == ConversationType.Group);
        var keyword = request.Keyword?.Trim();
        if (!string.IsNullOrEmpty(keyword))
        {
            query = query.Where(x => x.Title != null && x.Title.Contains(keyword));
        }

        return await ReadPageAsync(query.OrderByDescending(x => x.CreatedAt).ThenBy(x => x.Id)
            .Select(x => new ManagedGroup(x.Id, x.Title, x.Creator == null ? null : x.Creator.Username,
                x.Members.Count(member => !member.IsDeleted), x.CreatedAt,
                x.IsPermanentlyRestricted || (x.AdministrativeRestrictionUntil.HasValue && x.AdministrativeRestrictionUntil.Value > now),
                x.IsPermanentlyRestricted, x.AdministrativeRestrictionUntil, x.AdministrativeRestrictionReason)), request, cancellationToken);
    }

    private static async Task<AdministrationResult<T>> ReadPageAsync<T>(
        IQueryable<T> query, AdministrationQuery request, CancellationToken cancellationToken)
    {
        var count = await query.CountAsync(cancellationToken);
        var items = await query.Skip(request.Offset)
            .Take(request.Limit)
            .ToListAsync(cancellationToken);

        return new AdministrationResult<T>(items, count);
    }
}
