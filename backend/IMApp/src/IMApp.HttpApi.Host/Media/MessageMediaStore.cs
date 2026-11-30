using System.Buffers.Binary;
using System.Text;
using IMApp.HttpApi.Media;
using IMApp.EntityFrameworkCore.Services;

namespace IMApp.HttpApi.Host.Media;

public sealed class MessageMediaStore(IWebHostEnvironment environment, IConfiguration configuration, MessageContentProtector protector) : IMessageMediaStore
{
    private const int BlockSize = 64 * 1024;
    private const int HeaderSize = sizeof(long) + MessageContentProtector.BlockOverhead;
    private static readonly string[] Categories = ["images", "videos", "audios", "files"];
    private readonly string _root = configuration["ChatEncryption:MediaPath"]
        ?? Path.Combine(environment.ContentRootPath, "data", "message-media");

    public async Task<long> SaveAsync(string category, string name, Stream source, long maxLength, CancellationToken cancellationToken)
    {
        var path = GetPath(category, name);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temporaryPath = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        var identity = $"{category}/{name}";
        long length = 0;
        try
        {
            await using (var target = System.IO.File.Create(temporaryPath))
            {
                target.Position = HeaderSize;
                var buffer = new byte[BlockSize];
                for (long index = 0; ; index++)
                {
                    var size = await source.ReadAtLeastAsync(buffer, buffer.Length, false, cancellationToken);
                    if (size == 0)
                    {
                        break;
                    }

                    length += size;
                    if (length > maxLength)
                    {
                        throw new InvalidDataException("聊天附件超出大小限制");
                    }
                    await target.WriteAsync(protector.ProtectBytes(buffer.AsSpan(0, size), AssociatedData(identity, index)), cancellationToken);
                }

                if (length == 0)
                {
                    throw new InvalidDataException("请选择要发送的文件");
                }

                var header = new byte[sizeof(long)];
                BinaryPrimitives.WriteInt64LittleEndian(header, length);
                target.Position = 0;
                await target.WriteAsync(protector.ProtectBytes(header, AssociatedData(identity, -1)), cancellationToken);
            }
            System.IO.File.Move(temporaryPath, path, overwrite: true);
            return length;
        }
        finally
        {
            System.IO.File.Delete(temporaryPath);
        }
    }

    public Stream? Open(string category, string name)
    {
        var path = GetPath(category, name);
        if (!System.IO.File.Exists(path))
        {
            return null;
        }

        var file = System.IO.File.OpenRead(path);
        try
        {
            return new EncryptedMediaStream(file, protector, $"{category}/{name}");
        }
        catch
        {
            file.Dispose();
            throw;
        }
    }

    public async Task MigrateLegacyUploadsAsync(CancellationToken cancellationToken = default)
    {
        var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
        foreach (var category in Categories)
        {
            var existing = Path.Combine(webRoot, "uploads", "messages", category);
            if (!Directory.Exists(existing))
            {
                continue;
            }

            foreach (var path in Directory.EnumerateFiles(existing))
            {
                var name = Path.GetFileName(path);
                if (!MessageMediaName.IsValid(category, name))
                {
                    continue;
                }

                await using (var source = System.IO.File.OpenRead(path))
                {
                    if (source.Length > 0)
                    {
                        await SaveAsync(category, name, source, source.Length, cancellationToken);
                    }
                }
                System.IO.File.Delete(path);
            }
        }
    }

    private string GetPath(string category, string name)
    {
        if (!MessageMediaName.IsValid(category, name))
        {
            throw new ArgumentException("聊天附件名称无效");
        }
        return Path.Combine(_root, category, name);
    }

    private static byte[] AssociatedData(string identity, long block) =>
        Encoding.UTF8.GetBytes(FormattableString.Invariant($"message-media:v1:{identity}:{block}"));

    private sealed class EncryptedMediaStream : Stream
    {
        private readonly FileStream _file;
        private readonly MessageContentProtector _protector;
        private readonly string _identity;
        private readonly byte[] _ciphertext = new byte[BlockSize + MessageContentProtector.BlockOverhead];
        private readonly byte[] _plaintext = new byte[BlockSize];
        private long _cachedIndex = -1;
        private long _position;

        public EncryptedMediaStream(FileStream file, MessageContentProtector protector, string identity)
        {
            _file = file;
            _protector = protector;
            _identity = identity;
            Span<byte> header = stackalloc byte[HeaderSize];
            Span<byte> length = stackalloc byte[sizeof(long)];
            file.ReadExactly(header);
            protector.UnprotectBytes(header, length, AssociatedData(identity, -1));
            Length = BinaryPrimitives.ReadInt64LittleEndian(length);
        }

        public override bool CanRead => true;
        public override bool CanSeek => true;
        public override bool CanWrite => false;
        public override long Length { get; }
        public override long Position
        {
            get => _position;
            set => _position = value >= 0 ? value : throw new ArgumentOutOfRangeException(nameof(value));
        }

        public override int Read(byte[] buffer, int offset, int count) =>
            ReadAsync(buffer.AsMemory(offset, count)).AsTask().GetAwaiter().GetResult();

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            ReadAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            if (buffer.IsEmpty || Position >= Length)
            {
                return 0;
            }

            var index = Position / BlockSize;
            var offset = (int)(Position % BlockSize);
            var size = (int)Math.Min(BlockSize, Length - index * BlockSize);
            if (_cachedIndex != index)
            {
                _file.Position = HeaderSize + index * _ciphertext.Length;
                var count = size + MessageContentProtector.BlockOverhead;
                await _file.ReadExactlyAsync(_ciphertext.AsMemory(0, count), cancellationToken);
                _protector.UnprotectBytes(_ciphertext.AsSpan(0, count), _plaintext.AsSpan(0, size), AssociatedData(_identity, index));
                _cachedIndex = index;
            }

            var read = Math.Min(buffer.Length, size - offset);
            _plaintext.AsMemory(offset, read).CopyTo(buffer);
            Position += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            Position = origin switch
            {
                SeekOrigin.Begin => offset,
                SeekOrigin.Current => checked(Position + offset),
                SeekOrigin.End => checked(Length + offset),
                _ => throw new ArgumentOutOfRangeException(nameof(origin))
            };
            return Position;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                _file.Dispose();
            }
            base.Dispose(disposing);
        }

        public override void Flush() => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
