namespace IMApp.Application.Stickers;

public interface IStickerLibraryService
{
    StickerCatalogDto GetCatalog();
    StickerLibraryDto GetLibrary();
    IMApp.Application.DTOs.Responses.PagedResponse<StickerItemDto> GetItems(StickerItemsQuery query);
    IReadOnlyList<StickerItemDto> ResolveItems(ResolveStickersRequest request);
    StickerPackIdsDto GetPackIds(string id);
    Task<StickerSelectionDto> GetSelectionAsync(Guid userId, CancellationToken cancellationToken);
    Task<StickerSelectionDto> SaveSelectionAsync(Guid userId, SaveStickerSelectionRequest request, CancellationToken cancellationToken);
}
