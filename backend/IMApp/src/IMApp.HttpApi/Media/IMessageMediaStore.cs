namespace IMApp.HttpApi.Media;

public interface IMessageMediaStore
{
    Task<long> SaveAsync(string category, string name, Stream source, long maxLength, CancellationToken cancellationToken);
    Stream? Open(string category, string name);
}

public static class MessageMediaName
{
    public static bool IsValid(string category, string name)
    {
        var stem = Path.GetFileNameWithoutExtension(name);
        return (category is "images" or "videos" or "audios") && name == Path.GetFileName(name) &&
            stem.Length == 65 && stem[32] == '_' &&
            Guid.TryParseExact(stem[..32], "N", out _) && Guid.TryParseExact(stem[33..], "N", out _);
    }
}
