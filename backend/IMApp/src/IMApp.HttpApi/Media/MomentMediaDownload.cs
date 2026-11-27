namespace IMApp.HttpApi.Media;

public sealed record MomentMediaDownload(Stream Stream, string Name, string ContentType);
