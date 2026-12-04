namespace IMApp.Application.Stickers;

public sealed record StickerPackIdsDto(string Id, string Name, IReadOnlyList<string> StickerIds);
