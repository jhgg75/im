namespace IMApp.HttpApi.Media;

public sealed record StickerAssetDownload(Stream Stream, string ContentType, string ETag);
