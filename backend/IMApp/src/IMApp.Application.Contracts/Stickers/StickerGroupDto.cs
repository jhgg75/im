namespace IMApp.Application.Stickers;

public sealed record StickerGroupDto(string Id, string Name, IReadOnlyList<string> StickerIds);
