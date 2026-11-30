using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

public interface IDesktopReleaseRepository
{
    Task<DesktopRelease?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task<DesktopRelease?> FindVersionAsync(string version, CancellationToken cancellationToken);
    Task<DesktopRelease?> LatestAsync(CancellationToken cancellationToken);
    Task<(IReadOnlyList<DesktopRelease> Items, int Total)> ListAsync(int page, int size, CancellationToken cancellationToken);
    Task AddAsync(DesktopRelease release, CancellationToken cancellationToken);
    Task SaveAsync(DesktopRelease release, CancellationToken cancellationToken);
}
