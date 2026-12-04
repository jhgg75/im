namespace IMApp.Application.Stickers;

public interface IStickerLibraryService
{
    StickerCatalogDto GetCatalog();
    Task<StickerSelectionDto> GetSelectionAsync(Guid userId, CancellationToken cancellationToken);
    Task<StickerSelectionDto> SaveSelectionAsync(Guid userId, SaveStickerSelectionRequest request, CancellationToken cancellationToken);
}
