using IMApp.Domain.ValueObjects;

namespace IMApp.Domain.Repositories;

public interface IStickerSelectionStore
{
    Task<StickerSelection> ReadAsync(Guid userId, CancellationToken cancellationToken);
    Task<StickerSelection> SaveAsync(Guid userId, long expectedRevision, IReadOnlyList<StickerGroup> groups, CancellationToken cancellationToken);
}
