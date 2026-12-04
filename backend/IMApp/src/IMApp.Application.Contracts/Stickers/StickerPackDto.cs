namespace IMApp.Application.Stickers;

public sealed record StickerPackDto(string Id, string Name, IReadOnlyList<StickerItemDto> Items);
