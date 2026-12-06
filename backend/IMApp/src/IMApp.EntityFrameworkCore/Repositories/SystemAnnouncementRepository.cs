using IMApp.Domain.Entities;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.Data;
using Volo.Abp.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Repositories;

public sealed class SystemAnnouncementRepository(IDbContextProvider<IMAppDbContext> provider) : ISystemAnnouncementRepository
{
    public async Task<IReadOnlyList<SystemAnnouncement>> ListPublishedAsync(CancellationToken cancellationToken)
    {
        var db = await provider.GetDbContextAsync();
        return await db.SystemAnnouncements.AsNoTracking().Where(notice => notice.IsPublished)
            .OrderByDescending(notice => notice.UpdatedAt).ThenBy(notice => notice.Id).ToListAsync(cancellationToken);
    }

    public async Task<(IReadOnlyList<SystemAnnouncement> Items, int Total)> ListAsync(string? keyword, int skip, int take, CancellationToken cancellationToken)
    {
        var db = await provider.GetDbContextAsync();
        var query = db.SystemAnnouncements.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(keyword)) query = query.Where(notice => notice.Title.Contains(keyword));
        var total = await query.CountAsync(cancellationToken);
        var items = await query.OrderByDescending(notice => notice.UpdatedAt).ThenBy(notice => notice.Id)
            .Skip(skip).Take(take).ToListAsync(cancellationToken);
        return (items, total);
    }

    public async Task<SystemAnnouncement?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        await (await provider.GetDbContextAsync()).SystemAnnouncements.SingleOrDefaultAsync(notice => notice.Id == id, cancellationToken);

    public async Task AddAsync(SystemAnnouncement notice, CancellationToken cancellationToken) =>
        await (await provider.GetDbContextAsync()).SystemAnnouncements.AddAsync(notice, cancellationToken);

    public async Task RemoveAsync(SystemAnnouncement notice, CancellationToken cancellationToken)
    {
        (await provider.GetDbContextAsync()).SystemAnnouncements.Remove(notice);
        await SaveAsync(cancellationToken);
    }

    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await (await provider.GetDbContextAsync()).SaveChangesAsync(cancellationToken);
        }
        catch (AbpDbConcurrencyException)
        {
            throw new DuplicateException("公告已被修改，请刷新后重试");
        }
    }
}
