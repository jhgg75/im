namespace IMApp.HttpApi.Media;

public interface IMessageMediaStore
{
    Task<long> SaveAsync(string category, string name, Stream source, long maxLength, CancellationToken cancellationToken);
    Task<StoredMediaUpload> SaveUploadAsync(Guid owner, string category, string extension, Stream source, long maxLength,
        string? expectedHash, long? expectedSize, CancellationToken cancellationToken);
    Task<StoredMediaUpload?> FindUploadAsync(Guid owner, string category, string extension, string hash, long size, CancellationToken cancellationToken);
    Stream? Open(string category, string name);
}

public static class MessageMediaName
{
    public static bool IsValid(string category, string name)
    {
        var stem = Path.GetFileNameWithoutExtension(name);
        var extension = Path.GetExtension(name).ToLowerInvariant();
        var allowed = category switch
        {
            "images" => extension is ".jpg" or ".jpeg" or ".png" or ".webp" or ".gif",
            "videos" => extension is ".mp4" or ".mov" or ".m4v" or ".webm",
            "video-posters" => extension == ".jpg",
            "audios" => extension is ".mp3" or ".wav" or ".m4a" or ".aac" or ".ogg" or ".webm" or ".amr",
            "files" => extension == ".bin",
            _ => false
        };
        return allowed && name == Path.GetFileName(name) &&
            stem.Length == 65 && stem[32] == '_' &&
            Guid.TryParseExact(stem[..32], "N", out _) && Guid.TryParseExact(stem[33..], "N", out _);
    }
}
