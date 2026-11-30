using System.Security.Cryptography;
using IMApp.Application.DesktopUpdates;
using IMApp.Domain.Exceptions;

namespace IMApp.HttpApi.Host.Media;

public sealed class DesktopReleaseStore : IDesktopReleaseStore
{
    private readonly string _root;
    private readonly RSA _signer;
    private readonly object _signLock = new();

    public DesktopReleaseStore(IWebHostEnvironment environment, IConfiguration configuration)
    {
        _root = Path.GetFullPath(configuration["DesktopUpdates:StoragePath"] ?? Path.Combine(environment.ContentRootPath, "data", "desktop-updates"));
        Directory.CreateDirectory(_root);
        var keyPath = Path.Combine(_root, "signing-key.pem");
        _signer = RSA.Create(3072);
        if (File.Exists(keyPath)) _signer.ImportFromPem(File.ReadAllText(keyPath));
        else
        {
            // The trust root is durable in the existing data volume; never regenerate an existing key.
            using var file = new FileStream(keyPath, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(keyPath, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            using var writer = new StreamWriter(file); writer.Write(_signer.ExportPkcs8PrivateKeyPem());
        }
    }

    public string PublicKey => _signer.ExportSubjectPublicKeyInfoPem();
    public string Sign(byte[] payload)
    {
        lock (_signLock) return Convert.ToBase64String(_signer.SignData(payload, HashAlgorithmName.SHA256, RSASignaturePadding.Pss));
    }

    public async Task<DesktopArtifact> SaveAsync(Guid releaseId, string kind, Stream stream, CancellationToken cancellationToken)
    {
        var limit = kind == "installer" ? 300L * 1024 * 1024 : kind == "blockmap" ? 8L * 1024 * 1024 : throw new ValidationException("更新文件类型无效");
        var directory = Path.Combine(_root, releaseId.ToString("N")); Directory.CreateDirectory(directory);
        var temporary = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            long size = 0; var header = new byte[2];
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA512);
            await using (var target = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true))
            {
                var buffer = new byte[65536];
                while (true)
                {
                    var count = await stream.ReadAsync(buffer, cancellationToken); if (count == 0) break;
                    for (var i = 0; i < Math.Min(count, 2 - Math.Min(size, 2)); i++) header[(int)size + i] = buffer[i];
                    size += count; if (size > limit) throw new ValidationException("更新文件过大，安装包最多 300 MB，blockmap 最多 8 MB");
                    hash.AppendData(buffer, 0, count); await target.WriteAsync(buffer.AsMemory(0, count), cancellationToken);
                }
            }
            if (size < 2 || (kind == "installer" ? header[0] != 'M' || header[1] != 'Z' : header[0] != 0x1f || header[1] != 0x8b)) throw new ValidationException("文件格式无效，请上传原始 EXE 或 blockmap");
            var sha512 = Convert.ToBase64String(hash.GetHashAndReset());
            var destination = ArtifactPath(releaseId, kind, sha512);
            if (!File.Exists(destination)) File.Move(temporary, destination);
            return new DesktopArtifact(sha512, size);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    public bool Exists(Guid releaseId, string kind, string sha512) => File.Exists(ArtifactPath(releaseId, kind, sha512));
    public Stream Open(Guid releaseId, string kind, string sha512)
    {
        var path = ArtifactPath(releaseId, kind, sha512);
        if (!File.Exists(path)) throw new NotFoundException("更新文件不存在");
        return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, true);
    }
    private string ArtifactPath(Guid releaseId, string kind, string sha512)
    {
        var suffix = kind == "installer" ? ".exe" : kind == "blockmap" ? ".blockmap" : throw new ValidationException("更新文件类型无效");
        var digest = Convert.FromBase64String(sha512); if (digest.Length != 64) throw new ValidationException("更新文件校验值无效");
        return Path.Combine(_root, releaseId.ToString("N"), Convert.ToHexString(digest) + suffix);
    }
}
