using IMApp.Application.DTOs.Responses;

namespace IMApp.HttpApi.Media;

public interface IChunkedMessageUploadStore
{
    const int PartSize = 4 * 1024 * 1024;

    Task<ChunkedUploadProgress> StartAsync(Guid owner, Guid id, string fileName, long size, MediaUploadPolicy policy,
        CancellationToken cancellationToken);
    Task<ChunkedUploadProgress> AppendAsync(Guid owner, Guid id, long part, Stream body, long? bodyLength,
        CancellationToken cancellationToken);
    Task<(StoredMediaUpload Upload, MediaUploadPolicy Policy, string FileName)> CompleteAsync(Guid owner, Guid id,
        CancellationToken cancellationToken);
}
