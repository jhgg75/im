using IMApp.Application.DTOs.Responses;
using Volo.Abp.Application.Services;

namespace IMApp.Application.DesktopUpdates;

public interface IDesktopReleaseService : IApplicationService
{
    Task<PagedResponse<DesktopReleaseDto>> ListAsync(int page, int size, CancellationToken cancellationToken);
    Task<DesktopReleaseDto> CreateAsync(CreateDesktopRelease request, CancellationToken cancellationToken);
    Task<DesktopReleaseDto> SaveArtifactAsync(Guid id, string kind, string fileName, Stream stream, CancellationToken cancellationToken);
    Task PublishAsync(Guid id, CancellationToken cancellationToken);
    Task WithdrawAsync(Guid id, CancellationToken cancellationToken);
    Task<SignedDesktopUpdate?> LatestAsync(CancellationToken cancellationToken);
    Task<DesktopUpdateManifest> ManifestAsync(Guid id, CancellationToken cancellationToken);
    Task<(Stream Content, string Name)> DownloadAsync(Guid id, string name, CancellationToken cancellationToken);
}
