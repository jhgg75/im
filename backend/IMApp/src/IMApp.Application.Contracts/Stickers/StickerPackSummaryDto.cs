namespace IMApp.Application.Stickers;

public sealed record StickerPackSummaryDto(string Id, string Name, int Count, StickerItemDto? Cover);
