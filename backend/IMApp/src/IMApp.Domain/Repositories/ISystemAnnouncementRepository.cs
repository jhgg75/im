using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

public interface ISystemAnnouncementRepository
{
    Task<IReadOnlyList<SystemAnnouncement>> ListPublishedAsync(CancellationToken cancellationToken);
    Task<(IReadOnlyList<SystemAnnouncement> Items, int Total)> ListAsync(string? keyword, int skip, int take, CancellationToken cancellationToken);
    Task<SystemAnnouncement?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task AddAsync(SystemAnnouncement notice, CancellationToken cancellationToken);
    Task RemoveAsync(SystemAnnouncement notice, CancellationToken cancellationToken);
    Task SaveAsync(CancellationToken cancellationToken);
}
