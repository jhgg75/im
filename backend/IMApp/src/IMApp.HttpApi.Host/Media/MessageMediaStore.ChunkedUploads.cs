using System.Buffers;
using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text.Json;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Exceptions;
using IMApp.EntityFrameworkCore.Services;
using IMApp.HttpApi.Media;

namespace IMApp.HttpApi.Host.Media;

public sealed partial class MessageMediaStore
{
    private const int UploadPartSize = IChunkedMessageUploadStore.PartSize;
    private const int CipherBlockSize = BlockSize + MessageContentProtector.BlockOverhead;
    private const long DiskHeadroom = 64 * 1024 * 1024;
    private static readonly TimeSpan ChunkUploadLifetime = TimeSpan.FromHours(24);
    private readonly SemaphoreSlim[] _chunkLocks = Enumerable.Range(0, 128).Select(_ => new SemaphoreSlim(1, 1)).ToArray();

    private string ChunkRoot => Path.Combine(_root, "chunk-uploads");

    public Task<ChunkedUploadProgress> StartAsync(Guid owner, Guid id, string fileName, long size,
        MediaUploadPolicy policy, CancellationToken cancellationToken) => WithUploadLockAsync(owner, id, async directory =>
    {
        if (size is <= 0 or > 9_007_199_254_740_991L) throw new ValidationException("文件大小无效");
        if (size > policy.MaxSize) throw new ValidationException("图片或语音不能超过 20 MB");
        var name = $"{owner:N}_{id:N}{policy.Extension}";
        var state = await ReadChunkStateAsync(directory, owner, id, cancellationToken);
        if (state != null)
        {
            if (state.Size != size || state.FileName != fileName || state.Policy != policy)
                throw new DuplicateException("该上传任务已用于其他文件，请重新选择文件");
            return Progress(state);
        }

        if (File.Exists(GetPath(policy.Category, name))) throw new DuplicateException("上传任务已完成，请重新选择文件");
        CheckAvailableSpace(CipherLength(size));
        Directory.CreateDirectory(directory);
        state = new ChunkState(fileName, name, size, policy, 0, null);
        await WriteChunkStateAsync(directory, owner, id, state, cancellationToken);
        return Progress(state);
    }, cancellationToken);

    public Task<ChunkedUploadProgress> AppendAsync(Guid owner, Guid id, long part, Stream body, long? bodyLength,
        CancellationToken cancellationToken) => WithUploadLockAsync(owner, id, async directory =>
    {
        var state = await RequireChunkStateAsync(directory, owner, id, cancellationToken);
        if (part < 0 || part >= PartCount(state.Size)) throw new ValidationException("分片序号无效");
        if (part < state.NextPart) return Progress(state);
        if (part != state.NextPart) throw new DuplicateException("分片顺序有误，请继续上传缺失的分片");

        var size = (int)Math.Min(UploadPartSize, state.Size - part * UploadPartSize);
        if (bodyLength.HasValue && bodyLength != size) throw new ValidationException("分片长度不正确");
        CheckAvailableSpace(CipherLength(size));

        var buffer = ArrayPool<byte>.Shared.Rent(size + 1);
        try
        {
            var bytesRead = await body.ReadAtLeastAsync(buffer.AsMemory(0, size + 1), size + 1, false, cancellationToken);
            if (bytesRead != size) throw new ValidationException("分片长度不正确");
            var firstBlock = part * (UploadPartSize / BlockSize);
            var offset = HeaderSize + firstBlock * CipherBlockSize;
            var identity = $"{state.Policy.Category}/{state.Name}";
            await using (var target = new FileStream(ChunkDataPath(directory), FileMode.OpenOrCreate, FileAccess.Write,
                FileShare.None, BlockSize, FileOptions.Asynchronous))
            {
                // The manifest advances only after the ciphertext is committed. A retried part replaces any partial write.
                if (firstBlock > 0 && target.Length < offset) throw new ValidationException("已上传的分片不完整，请重新选择文件");
                target.SetLength(offset);
                target.Position = offset;
                for (var cursor = 0; cursor < size; cursor += BlockSize)
                {
                    var count = Math.Min(BlockSize, size - cursor);
                    var ciphertext = _mediaProtector.ProtectBytes(buffer.AsSpan(cursor, count), AssociatedData(identity, firstBlock + cursor / BlockSize));
                    await target.WriteAsync(ciphertext, cancellationToken);
                }
                await target.FlushAsync(cancellationToken);
            }
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer, clearArray: true);
        }

        state = state with { NextPart = part + 1 };
        await WriteChunkStateAsync(directory, owner, id, state, cancellationToken);
        return Progress(state);
    }, cancellationToken);

    public Task<(StoredMediaUpload Upload, MediaUploadPolicy Policy, string FileName)> CompleteAsync(Guid owner, Guid id,
        CancellationToken cancellationToken) => WithUploadLockAsync(owner, id, async directory =>
    {
        var state = await RequireChunkStateAsync(directory, owner, id, cancellationToken);
        if (state.NextPart != PartCount(state.Size)) throw new DuplicateException("文件还有分片未上传");
        var staged = ChunkDataPath(directory);
        var published = GetPath(state.Policy.Category, state.Name);
        if (state.Saved == null)
        {
            var identity = $"{state.Policy.Category}/{state.Name}";
            var length = new byte[sizeof(long)];
            BinaryPrimitives.WriteInt64LittleEndian(length, state.Size);
            await using (var writer = new FileStream(staged, FileMode.Open, FileAccess.Write, FileShare.None))
            {
                if (writer.Length != CipherLength(state.Size)) throw new ValidationException("附件数据不完整，请重新上传文件");
                await writer.WriteAsync(_mediaProtector.ProtectBytes(length, AssociatedData(identity, -1)), cancellationToken);
            }

            await using var input = new FileStream(staged, FileMode.Open, FileAccess.Read,
                FileShare.Read, BlockSize, FileOptions.Asynchronous | FileOptions.SequentialScan);
            using var encrypted = new EncryptedMediaStream(input, _mediaProtector, identity);
            var hash = await SHA256.HashDataAsync(encrypted, cancellationToken);
            state = state with { Saved = new StoredMediaUpload(state.Name, state.Size, Convert.ToHexString(hash).ToLowerInvariant(), false) };
            await WriteChunkStateAsync(directory, owner, id, state, cancellationToken);
        }

        // Store the verified receipt first so retrying completion after a restart returns the same attachment.
        if (File.Exists(staged))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(published)!);
            File.Move(staged, published);
        }
        if (!File.Exists(published)) throw new NotFoundException("上传文件已失效，请重新上传");
        return (state.Saved!, state.Policy, state.FileName);
    }, cancellationToken);

    public async Task PruneChunkUploadsAsync(CancellationToken cancellationToken)
    {
        if (!Directory.Exists(ChunkRoot)) return;
        var expiredBefore = DateTime.UtcNow - ChunkUploadLifetime;
        foreach (var ownerDirectory in Directory.EnumerateDirectories(ChunkRoot))
        {
            if (!Guid.TryParseExact(Path.GetFileName(ownerDirectory), "N", out var owner)) continue;
            foreach (var directory in Directory.EnumerateDirectories(ownerDirectory))
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (!Guid.TryParseExact(Path.GetFileName(directory), "N", out var id)) continue;
                var gate = ChunkLock(owner, id);
                if (!await gate.WaitAsync(0, cancellationToken)) continue;
                try
                {
                    var lastWrite = File.Exists(ChunkManifestPath(directory))
                        ? File.GetLastWriteTimeUtc(ChunkManifestPath(directory)) : Directory.GetLastWriteTimeUtc(directory);
                    if (lastWrite < expiredBefore && Directory.Exists(directory)) Directory.Delete(directory, recursive: true);
                }
                finally { gate.Release(); }
            }
        }
    }

    private async Task<T> WithUploadLockAsync<T>(Guid owner, Guid id, Func<string, Task<T>> action, CancellationToken cancellationToken)
    {
        if (owner == Guid.Empty || id == Guid.Empty) throw new ValidationException("上传任务编号无效");
        var gate = ChunkLock(owner, id);
        await gate.WaitAsync(cancellationToken);
        try { return await action(Path.Combine(ChunkRoot, owner.ToString("N"), id.ToString("N"))); }
        finally { gate.Release(); }
    }

    private SemaphoreSlim ChunkLock(Guid owner, Guid id) => _chunkLocks[(owner.GetHashCode() ^ id.GetHashCode()) & (_chunkLocks.Length - 1)];
    private static string ChunkManifestPath(string directory) => Path.Combine(directory, "state.enc");
    private static string ChunkDataPath(string directory) => Path.Combine(directory, "data.enc");
    private static string ChunkPurpose(Guid owner, Guid id) => $"message-upload:v1:{owner:N}:{id:N}";
    private static long PartCount(long size) => (size - 1) / UploadPartSize + 1;
    private static long CipherLength(long size) => HeaderSize + size + ((size - 1) / BlockSize + 1) * MessageContentProtector.BlockOverhead;
    private static ChunkedUploadProgress Progress(ChunkState state) => new(UploadPartSize, state.NextPart, Math.Min(state.Size, state.NextPart * UploadPartSize));

    private async Task<ChunkState?> ReadChunkStateAsync(string directory, Guid owner, Guid id, CancellationToken cancellationToken)
    {
        var manifest = ChunkManifestPath(directory);
        if (!File.Exists(manifest)) return null;
        var text = await File.ReadAllTextAsync(manifest, cancellationToken);
        return JsonSerializer.Deserialize<ChunkState>(_mediaProtector.Unprotect(text, ChunkPurpose(owner, id)));
    }

    private async Task<ChunkState> RequireChunkStateAsync(string directory, Guid owner, Guid id, CancellationToken cancellationToken) =>
        await ReadChunkStateAsync(directory, owner, id, cancellationToken) ?? throw new NotFoundException("上传任务不存在或已过期");

    private async Task WriteChunkStateAsync(string directory, Guid owner, Guid id, ChunkState state, CancellationToken cancellationToken)
    {
        var temporary = Path.Combine(directory, "state.tmp");
        try
        {
            await File.WriteAllTextAsync(temporary, _mediaProtector.Protect(JsonSerializer.Serialize(state), ChunkPurpose(owner, id)), cancellationToken);
            File.Move(temporary, ChunkManifestPath(directory), overwrite: true);
        }
        finally { File.Delete(temporary); }
    }

    private void CheckAvailableSpace(long required)
    {
        var root = Path.GetFullPath(_root);
        var drive = DriveInfo.GetDrives().Where(item =>
        {
            var relative = Path.GetRelativePath(item.RootDirectory.FullName, root);
            return !Path.IsPathRooted(relative) && relative != ".." && !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal);
        })
            .OrderByDescending(item => item.RootDirectory.FullName.Length).FirstOrDefault();
        if (drive is { IsReady: true } && drive.AvailableFreeSpace - DiskHeadroom < required)
            throw new ValidationException("服务器存储空间不足，暂时无法上传此文件");
    }

    private sealed record ChunkState(string FileName, string Name, long Size, MediaUploadPolicy Policy, long NextPart, StoredMediaUpload? Saved);
}
