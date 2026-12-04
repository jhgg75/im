using IMApp.Application.DTOs.Responses;
namespace IMApp.Application.Common.Interfaces;

public interface IMomentImageProtection
{
    Task<List<string>> ValidateForCreateAsync(Guid ownerUserId, IReadOnlyList<string>? references, CancellationToken cancellationToken);
    List<string> CreateImageUrls(Guid viewerUserId, Guid momentId, Guid ownerUserId, IReadOnlyList<string> references);
    List<MomentImageSizeResponse> GetImageSizes(Guid ownerUserId, IReadOnlyList<string> references);
}
