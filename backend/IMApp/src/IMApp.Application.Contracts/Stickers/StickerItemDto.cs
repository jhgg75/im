namespace IMApp.Application.Stickers;

public sealed record StickerItemDto(string Id, string Name, string Url, int Width, int Height, long Size, string Sha256, string SourcePath, string? ThumbnailUrl = null);
