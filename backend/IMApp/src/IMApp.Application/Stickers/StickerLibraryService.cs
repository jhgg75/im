using IMApp.Application.Common.Interfaces;
using IMApp.Domain.ValueObjects;
using IMApp.Domain.Repositories;
using IMApp.Domain.Exceptions;
using IMApp.Application.DTOs.Responses;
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

    public virtual StickerLibraryDto GetLibrary()
    {
        var full = catalog.Get();
        return new(full.Version, full.Source, full.SourceCommit, full.Packs.Sum(pack => pack.Items.Count),
            full.Packs.Select(pack => new StickerPackSummaryDto(pack.Id, pack.Name, pack.Items.Count, pack.Items.FirstOrDefault())).ToArray());
    }

    public virtual PagedResponse<StickerItemDto> GetItems(StickerItemsQuery query)
    {
        var packs = catalog.Get().Packs;
        if (!string.IsNullOrEmpty(query.PackId))
        {
            packs = packs.Where(pack => pack.Id == query.PackId).ToArray();
            if (packs.Count == 0) throw new NotFoundException("表情包不存在");
        }
        var keyword = query.Keyword?.Trim();
        var matches = packs.SelectMany(pack => pack.Items.Where(item => string.IsNullOrEmpty(keyword) ||
            item.Name.Contains(keyword, StringComparison.OrdinalIgnoreCase) || pack.Name.Contains(keyword, StringComparison.OrdinalIgnoreCase))).ToArray();
        return new PagedResponse<StickerItemDto> { TotalCount = matches.Length, PageNumber = query.PageNumber, PageSize = query.PageSize,
            Items = matches.Skip((query.PageNumber - 1) * query.PageSize).Take(query.PageSize).ToList() };
    }

    public virtual IReadOnlyList<StickerItemDto> ResolveItems(ResolveStickersRequest request)
    {
        if (request.Ids == null || request.Ids.Count > 100 || request.Ids.Any(id => string.IsNullOrEmpty(id) || id.Length > 64)) throw new ValidationException("表情查询参数无效");
        var wanted = request.Ids.ToHashSet(StringComparer.Ordinal);
        return catalog.Get().Packs.SelectMany(pack => pack.Items).Where(item => wanted.Contains(item.Id)).ToArray();
    }

    public virtual StickerPackIdsDto GetPackIds(string id)
    {
        var pack = catalog.Get().Packs.FirstOrDefault(pack => pack.Id == id) ?? throw new NotFoundException("表情包不存在");
        return new(pack.Id, pack.Name, pack.Items.Select(item => item.Id).ToArray());
    }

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
