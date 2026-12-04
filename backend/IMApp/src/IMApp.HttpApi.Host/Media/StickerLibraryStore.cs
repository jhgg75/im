using System.Text.Json;
using IMApp.Application.Stickers;
using IMApp.Domain.Exceptions;
using IMApp.Domain.ValueObjects;
using IMApp.Domain.Repositories;
using IMApp.EntityFrameworkCore.Services;

namespace IMApp.HttpApi.Host.Media;

public sealed class StickerLibraryStore : IStickerCatalog, IStickerSelectionStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly StickerCatalogDto _catalog;
    private readonly string _root;
    private readonly MessageContentProtector _protector;
    private readonly SemaphoreSlim[] _locks = Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1)).ToArray();

    public StickerLibraryStore(
        IWebHostEnvironment environment,
        IConfiguration configuration,
        MessageContentProtector protector)
    {
        _protector = protector;
        _root = Path.Combine(configuration["ChatEncryption:MediaPath"] ?? Path.Combine(environment.ContentRootPath, "data", "message-media"), "sticker-selections");
        _catalog = JsonSerializer.Deserialize<StickerCatalogDto>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Resources", "sticker-catalog.json")), Json)
            ?? throw new InvalidDataException("表情目录缺失");
    }

    public StickerCatalogDto Get() => _catalog;

    public async Task<StickerSelection> ReadAsync(Guid userId, CancellationToken cancellationToken)
    {
        var path = SelectionPath(userId);
        if (!File.Exists(path))
        {
            return new StickerSelection(0, []);
        }
        await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete, 4096, true);
        using var reader = new StreamReader(stream);
        return JsonSerializer.Deserialize<StickerSelection>(_protector.Unprotect(await reader.ReadToEndAsync(cancellationToken), Purpose(userId)), Json)
            ?? throw new InvalidDataException("表情分组数据无效");
    }

    public async Task<StickerSelection> SaveAsync(Guid userId, long expectedRevision, IReadOnlyList<StickerGroup> groups, CancellationToken cancellationToken)
    {
        var gate = _locks[(userId.GetHashCode() & int.MaxValue) % _locks.Length];
        await gate.WaitAsync(cancellationToken);
        try
        {
            var current = await ReadAsync(userId, cancellationToken);
            if (current.Revision != expectedRevision)
            {
                throw new DuplicateException("表情分组已在其他设备更新，请刷新后重试");
            }
            var saved = new StickerSelection(checked(current.Revision + 1), groups);
            Directory.CreateDirectory(_root);
            var path = SelectionPath(userId);
            var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await File.WriteAllTextAsync(temporary, _protector.Protect(JsonSerializer.Serialize(saved, Json), Purpose(userId)), cancellationToken);
                await ReplaceAsync(temporary, path, cancellationToken);
            }
            finally { File.Delete(temporary); }
            return saved;
        }
        finally { gate.Release(); }
    }

    private static async Task ReplaceAsync(string temporary, string path, CancellationToken cancellationToken)
    {
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                File.Move(temporary, path, true);
                return;
            }
            catch (Exception error) when (OperatingSystem.IsWindows() && attempt < 4 &&
                (error is UnauthorizedAccessException || error is IOException && (error.HResult & 0xffff) is 32 or 33))
            {
                // Windows can briefly retain a replace/delete handle after a concurrent reader.
                // Keep the previous encrypted revision intact until an atomic replacement succeeds.
                await Task.Delay(15 * (attempt + 1) * (attempt + 1), cancellationToken);
            }
        }
    }

    private string SelectionPath(Guid userId) => userId == Guid.Empty ? throw new ArgumentException("账号无效") : Path.Combine(_root, userId.ToString("N") + ".enc");
    private static string Purpose(Guid userId) => $"sticker-selection:v1:{userId:N}";
}
