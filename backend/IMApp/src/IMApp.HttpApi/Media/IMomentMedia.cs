using IMApp.Application.DTOs.Responses;

namespace IMApp.HttpApi.Media;

public interface IMomentMedia
{
    Task<MomentImageUploadResponse> SaveUploadAsync(Guid ownerUserId, string fileName, string contentType, Stream source, CancellationToken cancellationToken);
    Task<MomentMediaDownload?> OpenAsync(string ticket, CancellationToken cancellationToken);
}
