using IMApp.Domain.Administration;
using IMApp.Domain.Repositories;
using IMApp.Domain.Enums;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Repositories;

public sealed class AdministrationQueries(IDbContextProvider<IMAppDbContext> provider) : IAdministrationQueries
{
    private const int ActivityDays = 14;
    private const int BeijingOffsetHours = 8;

    public async Task<AdministrationOverview> GetOverviewAsync(CancellationToken cancellationToken)
    {
        var db = await provider.GetDbContextAsync();
        var users = db.Users.Where(x => !x.IsDeleted);
        var groups = db.Conversations.Where(x => !x.IsDeleted && x.Type == ConversationType.Group);
        var messages = db.Messages.Where(x => !x.IsDeleted && !x.Conversation.IsDeleted);

        var firstDay = DateTime.UtcNow.AddHours(BeijingOffsetHours).Date.AddDays(1 - ActivityDays);
        var startUtc = firstDay.AddHours(-BeijingOffsetHours);
        var endUtc = startUtc.AddDays(ActivityDays);
        var dailyUsers = await CountActivityAsync(users.Select(x => x.CreatedAt), startUtc, endUtc, cancellationToken);
        var dailyGroups = await CountActivityAsync(groups.Select(x => x.CreatedAt), startUtc, endUtc, cancellationToken);
        var dailyMessages = await CountActivityAsync(messages.Select(x => x.CreatedAt), startUtc, endUtc, cancellationToken);

        var activity = new List<AdministrationActivityDay>(ActivityDays);
        for (var offset = 0; offset < ActivityDays; offset++)
        {
            var day = firstDay.AddDays(offset);
            activity.Add(new AdministrationActivityDay(DateOnly.FromDateTime(day),
                dailyUsers.GetValueOrDefault(day), dailyGroups.GetValueOrDefault(day), dailyMessages.GetValueOrDefault(day)));
        }

        return new AdministrationOverview(
            await users.CountAsync(cancellationToken),
            await groups.CountAsync(cancellationToken),
            await messages.LongCountAsync(cancellationToken),
            activity);
    }

    private static Task<Dictionary<DateTime, long>> CountActivityAsync(
        IQueryable<DateTime> timestamps, DateTime startUtc, DateTime endUtc, CancellationToken cancellationToken) =>
        timestamps.Where(createdAt => createdAt >= startUtc && createdAt < endUtc)
            .GroupBy(createdAt => createdAt.AddHours(BeijingOffsetHours).Date)
            .Select(day => new { Date = day.Key, Count = day.LongCount() })
            .ToDictionaryAsync(day => day.Date, day => day.Count, cancellationToken);

    public async Task<AdministrationResult<ManagedUser>> GetUsersAsync(AdministrationUserQuery request, CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var onlineIds = request.OnlineUserIds?.ToArray() ?? Array.Empty<Guid>();
        var db = await provider.GetDbContextAsync();
        var query = db.Users.Where(x => !x.IsDeleted);
        var keyword = request.Keyword?.Trim();
        if (!string.IsNullOrEmpty(keyword))
        {
            query = query.Where(x => x.Username.Contains(keyword) || (x.Nickname != null && x.Nickname.Contains(keyword)));
        }

        if (request.IsOnline.HasValue)
        {
            query = request.IsOnline.Value
                ? query.Where(x => onlineIds.Contains(x.Id))
                : query.Where(x => !onlineIds.Contains(x.Id));
        }

        query = request.AccountStatus switch
        {
            "normal" => query.Where(x => !x.PermanentlySuspended && (!x.SuspendedUntil.HasValue || x.SuspendedUntil.Value <= now)),
            "temporary" => query.Where(x => !x.PermanentlySuspended && x.SuspendedUntil.HasValue && x.SuspendedUntil.Value > now),
            "permanent" => query.Where(x => x.PermanentlySuspended),
            _ => query
        };
        query = request.RegistrationSource switch
        {
            "github" => query.Where(x => x.GitHubUserId.HasValue),
            "gitee" => query.Where(x => !x.GitHubUserId.HasValue && x.GiteeUserId.HasValue),
            "password" => query.Where(x => !x.GitHubUserId.HasValue && !x.GiteeUserId.HasValue),
            _ => query
        };

        return await ReadPageAsync(query.OrderByDescending(x => x.CreatedAt).ThenBy(x => x.Id)
            .Select(x => new ManagedUser(x.Id, x.Username, x.Nickname, x.CreatedAt, x.LastSeenAt,
                x.PermanentlySuspended, x.SuspendedUntil, x.SuspensionReason, false, x.GitHubUserId.HasValue || x.GiteeUserId.HasValue,
                x.GitHubUserId.HasValue ? "github" : x.GiteeUserId.HasValue ? "gitee" : "password", onlineIds.Contains(x.Id))),
            new AdministrationQuery(request.Keyword, request.Offset, request.Limit), cancellationToken);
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
