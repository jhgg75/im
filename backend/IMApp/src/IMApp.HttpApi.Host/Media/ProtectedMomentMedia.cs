using System.Text.Json;
using System.Collections.Concurrent;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using IMApp.HttpApi.Media;
using Volo.Abp.Uow;

namespace IMApp.HttpApi.Host.Media;

public sealed class ProtectedMomentMedia(
    IChatWireProtection wire,
    IMessageMediaStore storage,
    IMomentRepository moments,
    IUnitOfWorkManager units) : IMomentMedia, IMomentImageProtection
{
    private const string ReferencePrefix = "moment-image1.";
    private const int MaximumImageBytes = 20 * 1024 * 1024;
    private static readonly TimeSpan UploadLifetime = TimeSpan.FromHours(2);
    private static readonly TimeSpan LinkLifetime = TimeSpan.FromMinutes(30);
    private static readonly ConcurrentDictionary<string, MomentImageSizeResponse> ImageSizes = new();

    public async Task<MomentImageUploadResponse> SaveUploadAsync(Guid ownerUserId, string fileName, string contentType,
        Stream source, CancellationToken cancellationToken)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[64 * 1024];
        while (true)
        {
            var count = await source.ReadAsync(chunk, cancellationToken);
            if (count == 0)
            {
                break;
            }
            if (buffer.Length + count > MaximumImageBytes)
            {
                throw new ValidationException("朋友圈图片不能超过 20 MB");
            }
            await buffer.WriteAsync(chunk.AsMemory(0, count), cancellationToken);
        }

        var extension = MomentImageFormat.Validate(fileName, contentType,
            buffer.GetBuffer().AsSpan(0, (int)buffer.Length));
        var name = $"{ownerUserId:N}_{Guid.NewGuid():N}{extension}";
        buffer.Position = 0;
        var length = await storage.SaveAsync("images", name, buffer, MaximumImageBytes, cancellationToken);
        var size = MomentImageFormat.ReadSize(buffer.GetBuffer().AsSpan(0, (int)buffer.Length));
        var reference = ReferencePrefix + wire.ProtectReference("moment-image-upload",
            new UploadedImage(ownerUserId, name, DateTime.UtcNow.Add(UploadLifetime), size.Width, size.Height));
        return new MomentImageUploadResponse
        {
            Reference = reference,
            FileSize = length,
            ContentType = MomentImageFormat.ContentType(extension)
        };
    }

    public Task<List<string>> ValidateForCreateAsync(Guid ownerUserId, IReadOnlyList<string>? references,
        CancellationToken cancellationToken)
    {
        if (references is null || references.Count > 9)
        {
            throw new ValidationException("朋友圈最多添加 9 张图片");
        }
        var validated = new List<string>(references.Count);
        foreach (var reference in references)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var upload = ReadUpload(reference);
            if (upload is null || upload.OwnerUserId != ownerUserId || upload.ExpiresAt <= DateTime.UtcNow)
            {
                throw new ValidationException("朋友圈图片无效或已过期，请重新选择图片");
            }
            using var image = storage.Open("images", upload.Name);
            if (image is null)
            {
                throw new ValidationException("朋友圈图片不存在，请重新上传");
            }
            validated.Add(reference);
        }
        return Task.FromResult(validated);
    }

    public List<string> CreateImageUrls(Guid viewerUserId, Guid momentId, Guid ownerUserId,
        IReadOnlyList<string> references)
    {
        return references.Take(9)
            .Where(reference => ReadUpload(reference) is { } upload && upload.OwnerUserId == ownerUserId)
            .Select(reference => "/api/moments/media/" + wire.ProtectReference("moment-image-download",
                new DownloadTicket(viewerUserId, momentId, reference, DateTime.UtcNow.Add(LinkLifetime))))
            .ToList();
    }

    public List<MomentImageSizeResponse> GetImageSizes(Guid ownerUserId, IReadOnlyList<string> references)
    {
        return references.Take(9).Select(ReadUpload).Where(upload => upload is not null && upload.OwnerUserId == ownerUserId)
            .Select(upload =>
            {
                if (upload!.Width > 0 && upload.Height > 0) return new MomentImageSizeResponse(upload.Width, upload.Height);
                if (ImageSizes.TryGetValue(upload.Name, out var known)) return known;
                // Legacy references have no dimensions. Read only their bounded header,
                // without transferring the picture to the client or changing stored posts.
                using var stream = storage.Open("images", upload.Name);
                if (stream is null) return new MomentImageSizeResponse(0, 0);
                var header = new byte[(int)Math.Min(stream.Length, 128 * 1024)];
                var length = 0;
                while (length < header.Length)
                {
                    var read = stream.Read(header, length, header.Length - length); if (read == 0) break; length += read;
                }
                var size = MomentImageFormat.ReadSize(header.AsSpan(0, length));
                var result = new MomentImageSizeResponse(size.Width, size.Height);
                if (ImageSizes.Count >= 1000) ImageSizes.Clear();
                ImageSizes[upload.Name] = result;
                return result;
            }).ToList();
    }

    public async Task<MomentMediaDownload?> OpenAsync(string ticket, CancellationToken cancellationToken)
    {
        var download = wire.ReadReference<DownloadTicket>("moment-image-download", ticket);
        if (download is null || download.ExpiresAt <= DateTime.UtcNow || ReadUpload(download.Reference) is not { } upload)
        {
            return null;
        }

        using var unit = units.Begin(requiresNew: false, isTransactional: false);
        var source = await moments.GetImageSourceAsync(download.ViewerUserId, download.MomentId, DateTime.UtcNow, cancellationToken);
        if (source is null || source.UserId != upload.OwnerUserId || !ContainsReference(source.ImagesJson, download.Reference))
        {
            return null;
        }
        await unit.CompleteAsync(cancellationToken);

        var image = storage.Open("images", upload.Name);
        return image is null ? null : new MomentMediaDownload(image, upload.Name, MomentImageFormat.ContentType(Path.GetExtension(upload.Name)));
    }

    private UploadedImage? ReadUpload(string? reference)
    {
        if (reference is null || !reference.StartsWith(ReferencePrefix, StringComparison.Ordinal))
        {
            return null;
        }
        var upload = wire.ReadReference<UploadedImage>("moment-image-upload", reference[ReferencePrefix.Length..]);
        return upload is not null && MessageMediaName.IsValid("images", upload.Name) &&
            upload.Name.StartsWith(upload.OwnerUserId.ToString("N") + "_", StringComparison.OrdinalIgnoreCase)
            ? upload : null;
    }

    private static bool ContainsReference(string? imagesJson, string reference)
    {
        try
        {
            return imagesJson is not null &&
                (JsonSerializer.Deserialize<List<string>>(imagesJson)?.Contains(reference, StringComparer.Ordinal) ?? false);
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private sealed record UploadedImage(Guid OwnerUserId, string Name, DateTime ExpiresAt, int Width = 0, int Height = 0);
    private sealed record DownloadTicket(Guid ViewerUserId, Guid MomentId, string Reference, DateTime ExpiresAt);
}
