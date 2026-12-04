namespace IMApp.Domain.ValueObjects;

public sealed record StickerGroup(string Id, string Name, IReadOnlyList<string> StickerIds);
