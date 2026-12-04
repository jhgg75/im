namespace IMApp.Application.Stickers;

public sealed record StickerCatalogDto(string Version, string Source, string SourceCommit, IReadOnlyList<StickerPackDto> Packs);
