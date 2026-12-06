namespace IMApp.HttpApi.Media;

public sealed record MediaUploadPolicy(string Category, string Extension, string ContentType, long MaxSize)
{
    public static MediaUploadPolicy Resolve(string fileName, string? contentType, bool asFile, bool chunked = false)
    {
        if (asFile)
        {
            return new("files", ".bin", "application/octet-stream", chunked ? long.MaxValue : 100 * 1024 * 1024L);
        }
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        var mime = (contentType ?? "application/octet-stream").Split(';')[0].Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(extension))
        {
            extension = mime switch
            {
                "image/jpeg" => ".jpg", "image/png" => ".png", "image/gif" => ".gif", "image/webp" => ".webp",
                "video/mp4" => ".mp4", "video/quicktime" => ".mov", "video/webm" or "audio/webm" => ".webm",
                "audio/mpeg" => ".mp3", "audio/wav" => ".wav", "audio/mp4" => ".m4a", "audio/ogg" => ".ogg", _ => ""
            };
        }
        var image = extension is ".jpg" or ".jpeg" or ".png" or ".webp" or ".gif";
        var video = extension is ".mp4" or ".mov" or ".m4v" || extension == ".webm" && !mime.StartsWith("audio/");
        var audio = extension is ".mp3" or ".wav" or ".m4a" or ".aac" or ".ogg" or ".amr" || extension == ".webm" && mime.StartsWith("audio/");
        if (!image && !video && !audio)
        {
            throw new InvalidDataException("仅支持发送图片、视频或语音");
        }
        // Classification is shared by preflight and upload. A MIME claim cannot cross categories.
        var safeType = extension switch
        {
            ".jpg" or ".jpeg" => "image/jpeg", ".png" => "image/png", ".webp" => "image/webp", ".gif" => "image/gif",
            ".webm" => audio ? "audio/webm" : "video/webm", ".mp4" or ".m4v" => "video/mp4", ".mov" => "video/quicktime",
            ".mp3" => "audio/mpeg", ".wav" => "audio/wav", ".m4a" => "audio/mp4", ".aac" => "audio/aac", ".ogg" => "audio/ogg", _ => "audio/amr"
        };
        var maxSize = video ? (chunked ? long.MaxValue : 100 * 1024 * 1024L) : 20 * 1024 * 1024L;
        return new(image ? "images" : audio ? "audios" : "videos", extension, safeType, maxSize);
    }

    public static string NormalizeFileName(string name)
    {
        name = Path.GetFileName(name.Replace('\\', '/'));
        name = string.Concat(name.Select(character => char.IsControl(character) || "<>:\"/\\|?*".Contains(character) ? '_' : character));
        if (name.Length > 180)
        {
            var extension = Path.GetExtension(name);
            extension = extension.Length <= 20 ? extension : string.Empty;
            var prefix = name[..(180 - extension.Length)];
            if (char.IsHighSurrogate(prefix[^1]))
            {
                prefix = prefix[..^1];
            }
            name = prefix + extension;
        }
        name = name.Trim().TrimEnd('.', ' ');
        return string.IsNullOrWhiteSpace(name) ? throw new InvalidDataException("请选择要发送的文件") : name;
    }
}
