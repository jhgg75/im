using IMApp.Application.Common.Interfaces;
using IMApp.Domain.ValueObjects;
using IMApp.Domain.Repositories;
using Volo.Abp;
using Volo.Abp.Application.Services;

namespace IMApp.Application.Stickers;

[RemoteService(false)]
public class StickerLibraryService(
    IStickerCatalog catalog,
    IStickerSelectionStore store,
    IRealtimeNotifier notifier) : ApplicationService, IStickerLibraryService
{
    public virtual StickerCatalogDto GetCatalog() => catalog.Get();

    public virtual async Task<StickerSelectionDto> GetSelectionAsync(Guid userId, CancellationToken cancellationToken) =>
        Project(await store.ReadAsync(userId, cancellationToken));

    public virtual async Task<StickerSelectionDto> SaveSelectionAsync(Guid userId, SaveStickerSelectionRequest request, CancellationToken cancellationToken)
    {
        var available = catalog.Get().Packs.SelectMany(pack => pack.Items).Select(item => item.Id).ToHashSet(StringComparer.Ordinal);
        var groups = StickerSelection.Validate(request.Groups?.Select(group => group == null ? null! : new StickerGroup(group.Id, group.Name, group.StickerIds)).ToArray(), available);
        var saved = await store.SaveAsync(userId, request.Revision, groups, cancellationToken);
        await notifier.SendToUserAsync(userId.ToString(), "StickerSelectionChanged", new { saved.Revision }, cancellationToken);
        return Project(saved);
    }

    private static StickerSelectionDto Project(StickerSelection selection) =>
        new(selection.Revision, selection.Groups.Select(group => new StickerGroupDto(group.Id, group.Name, group.StickerIds)).ToArray());
}
