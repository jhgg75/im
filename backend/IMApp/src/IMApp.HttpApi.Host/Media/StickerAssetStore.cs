using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using IMApp.HttpApi.Media;

namespace IMApp.HttpApi.Host.Media;

/// <summary>Public source stickers only. Chat attachments continue to use protected message storage.</summary>
public sealed class StickerAssetStore : IStickerAssetStore
{
    private readonly IReadOnlyDictionary<string, Asset> _assets;
    private readonly ConcurrentDictionary<string, Lazy<Task<string>>> _inflight = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _downloads = new(3, 3);
    private readonly IHttpClientFactory _clients;
    private readonly string _root;
    private static readonly Regex SourcePath = new("^(media|thumbs)/[a-f0-9]{64}\\.(jpg|gif|png|webp)$", RegexOptions.Compiled | RegexOptions.CultureInvariant);

    public StickerAssetStore(
        IWebHostEnvironment environment,
        IConfiguration configuration,
        IHttpClientFactory clients)
    {
        _clients = clients;
        _root = Path.Combine(configuration["ChatEncryption:MediaPath"] ?? Path.Combine(environment.ContentRootPath, "data", "message-media"), "sticker-assets");
        var assets = JsonSerializer.Deserialize<List<Asset>>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Resources", "sticker-assets.json")), new JsonSerializerOptions(JsonSerializerDefaults.Web))
            ?? throw new InvalidDataException("表情资源目录缺失");
        if (assets.Any(asset => !SourcePath.IsMatch(asset.SourcePath) || asset.Name != (asset.Thumbnail ? "thumb-" : "") + Path.GetFileName(asset.SourcePath)))
        {
            throw new InvalidDataException("表情资源目录无效");
        }
        _assets = assets.ToDictionary(asset => asset.Name, StringComparer.Ordinal);
    }

    public async Task<StickerAssetDownload?> OpenAsync(string name, CancellationToken cancellationToken)
    {
        if (!_assets.TryGetValue(name, out var asset)) return null;
        var path = Path.Combine(_root, name);
        if (!File.Exists(path))
        {
            if (_inflight.Count >= 64 && !_inflight.ContainsKey(name)) throw new HttpRequestException("表情资源正在加载，请稍后重试");
            var pending = _inflight.GetOrAdd(name, _ => new Lazy<Task<string>>(() => FetchAsync(asset), LazyThreadSafetyMode.ExecutionAndPublication));
            var task = pending.Value;
            try { path = await task.WaitAsync(cancellationToken); }
            finally
            {
                // A canceled viewer must not cancel another viewer's shared download.
                if (task.IsCompleted) _inflight.TryRemove(new KeyValuePair<string, Lazy<Task<string>>>(name, pending));
                else _ = task.ContinueWith(_ => _inflight.TryRemove(new KeyValuePair<string, Lazy<Task<string>>>(name, pending)), CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
            }
        }
        var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 65536, FileOptions.Asynchronous | FileOptions.SequentialScan);
        return new StickerAssetDownload(stream, MomentImageFormat.ContentType(Path.GetExtension(name)), '"' + name + '"');
    }

    private async Task<string> FetchAsync(Asset asset)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        await _downloads.WaitAsync(timeout.Token);
        try
        {
            var path = Path.Combine(_root, asset.Name);
            if (File.Exists(path)) return path;
            var limit = asset.Thumbnail ? 1024 * 1024L : asset.Size;
            if (limit <= 0 || limit > 20 * 1024 * 1024) throw new InvalidDataException("表情资源大小无效");
            // No caller-provided URL, redirects, credentials, cookies, or forwarded authentication.
            using var response = await _clients.CreateClient("StickerSource").GetAsync("https://zhaoolee.com/ChineseBQB/" + asset.SourcePath, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            response.EnsureSuccessStatusCode();
            if (response.Content.Headers.ContentLength > limit) throw new InvalidDataException("表情资源超出大小限制");
            await using var source = await response.Content.ReadAsStreamAsync(timeout.Token);
            using var bytes = new MemoryStream();
            var buffer = new byte[65536];
            while (await source.ReadAsync(buffer, timeout.Token) is var read && read > 0)
            {
                if (bytes.Length + read > limit) throw new InvalidDataException("表情资源超出大小限制");
                await bytes.WriteAsync(buffer.AsMemory(0, read), timeout.Token);
            }
            var data = bytes.ToArray();
            var dimensions = MomentImageFormat.ReadSize(data);
            if (dimensions.Width <= 0 || dimensions.Height <= 0) throw new InvalidDataException("表情图片格式无效");
            if (!asset.Thumbnail)
            {
                using var gitHash = IncrementalHash.CreateHash(HashAlgorithmName.SHA1);
                gitHash.AppendData(Encoding.UTF8.GetBytes("blob " + data.Length + '\0'));
                gitHash.AppendData(data);
                if (data.Length != asset.Size || Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant() != asset.Sha256 ||
                    Convert.ToHexString(gitHash.GetHashAndReset()).ToLowerInvariant() != asset.GitBlob || dimensions != (asset.Width, asset.Height))
                {
                    throw new InvalidDataException("表情原图内容校验失败");
                }
            }
            else if (dimensions.Width > 1024 || dimensions.Height > 1024 || !data.AsSpan(0, Math.Min(4, data.Length)).SequenceEqual("RIFF"u8))
            {
                throw new InvalidDataException("表情缩略图格式无效");
            }
            Directory.CreateDirectory(_root);
            var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await File.WriteAllBytesAsync(temporary, data, timeout.Token);
                File.Move(temporary, path, true);
            }
            finally { File.Delete(temporary); }
            return path;
        }
        finally { _downloads.Release(); }
    }

    private sealed record Asset(string Name, string SourcePath, string Sha256, string GitBlob, long Size, int Width, int Height, bool Thumbnail);
}
