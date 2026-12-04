using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Repositories;

public sealed class DesktopReleaseRepository(IDbContextProvider<IMAppDbContext> provider) : IDesktopReleaseRepository
{
    public async Task<DesktopRelease?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        await (await provider.GetDbContextAsync()).Set<DesktopRelease>().SingleOrDefaultAsync(x => x.Id == id, cancellationToken);
    public async Task<DesktopRelease?> FindVersionAsync(string version, CancellationToken cancellationToken) =>
        await (await provider.GetDbContextAsync()).Set<DesktopRelease>().SingleOrDefaultAsync(x => x.Version == version, cancellationToken);
    public async Task<DesktopRelease?> LatestAsync(CancellationToken cancellationToken) =>
        await (await provider.GetDbContextAsync()).Set<DesktopRelease>().Where(x => x.IsPublished)
            .OrderByDescending(x => x.Major).ThenByDescending(x => x.Minor).ThenByDescending(x => x.Patch).FirstOrDefaultAsync(cancellationToken);
    public async Task<(IReadOnlyList<DesktopRelease> Items, int Total)> ListAsync(int page, int size, CancellationToken cancellationToken)
    {
        var entities = (await provider.GetDbContextAsync()).Set<DesktopRelease>().AsNoTracking();
        var count = await entities.CountAsync(cancellationToken);
        var items = await entities.OrderByDescending(x => x.Major).ThenByDescending(x => x.Minor).ThenByDescending(x => x.Patch)
            .Skip((page - 1) * size).Take(size).ToListAsync(cancellationToken);
        return (items, count);
    }
    public async Task AddAsync(DesktopRelease release, CancellationToken cancellationToken)
    {
        var db = await provider.GetDbContextAsync();
        await db.Set<DesktopRelease>().AddAsync(release, cancellationToken);
        await db.SaveChangesAsync(cancellationToken);
    }
    public async Task SaveAsync(DesktopRelease release, CancellationToken cancellationToken)
    {
        try { await (await provider.GetDbContextAsync()).SaveChangesAsync(cancellationToken); }
        catch (DbUpdateConcurrencyException) { throw new IMApp.Domain.Exceptions.DuplicateException("版本状态已变化，请刷新后重试"); }
    }
}
