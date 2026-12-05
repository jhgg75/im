using IMApp.Application.Administration;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Announcements;

public interface ISystemAnnouncementService
{
    Task<IReadOnlyList<AnnouncementResponse>> GetPublishedAsync(CancellationToken cancellationToken);
    Task<PagedResponse<ManagedAnnouncementResponse>> ListAsync(AdministrationPage page, CancellationToken cancellationToken);
    Task<ManagedAnnouncementResponse> CreateAsync(AnnouncementContentRequest request, CancellationToken cancellationToken);
    Task<ManagedAnnouncementResponse> EditAsync(Guid id, EditAnnouncementRequest request, CancellationToken cancellationToken);
    Task<ManagedAnnouncementResponse> SetPublicationAsync(Guid id, AnnouncementPublicationRequest request, CancellationToken cancellationToken);
    Task DeleteAsync(Guid id, Guid revision, CancellationToken cancellationToken);
}
