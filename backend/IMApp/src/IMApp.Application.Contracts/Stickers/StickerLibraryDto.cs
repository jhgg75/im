namespace IMApp.Application.Stickers;

public sealed record StickerLibraryDto(string Version, string Source, string SourceCommit, int TotalCount, IReadOnlyList<StickerPackSummaryDto> Packs);
