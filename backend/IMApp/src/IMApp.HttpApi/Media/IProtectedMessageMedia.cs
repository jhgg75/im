using IMApp.Application.DTOs.Responses;

namespace IMApp.HttpApi.Media;

public sealed record MessageMediaLink(string Url, DateTime ExpiresAt);
public sealed record MessageMediaDownload(Stream Stream, string Category, string Name, string? DownloadName = null);
public sealed record MessageMediaRequest(string Reference);
public sealed record FavoriteImageMedia(string Reference, string Url, DateTime ExpiresAt);

public interface IProtectedMessageMedia
{
    string CreateUploadReference(string category, string name, string? downloadName = null);
    Task<string> ResolveSendReferenceAsync(Guid userId, int type, string reference, CancellationToken cancellationToken);
    MessageResponse Project(Guid viewer, MessageResponse message);
    OfflineMessageResponse Project(Guid viewer, OfflineMessageResponse message);
    Task<MessageMediaLink> RenewAsync(Guid viewer, string reference, CancellationToken cancellationToken);
    Task<FavoriteImageMedia> SaveFavoriteImageAsync(Guid viewer, string reference, CancellationToken cancellationToken);
    Task<MessageMediaLink> RenewFavoriteImageAsync(Guid viewer, string reference, CancellationToken cancellationToken);
    Task<MessageMediaDownload?> OpenAsync(string ticket, CancellationToken cancellationToken);
}
