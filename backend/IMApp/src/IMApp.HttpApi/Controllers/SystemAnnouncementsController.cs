using IMApp.Application.Administration;
using IMApp.Application.Announcements;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Administration;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController, Authorize, Route("api/announcements"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class SystemAnnouncementsController(ISystemAnnouncementService service) : ControllerBase
{
    [HttpGet]
    public async Task<ApiResponse<IReadOnlyList<AnnouncementResponse>>> List(CancellationToken cancellationToken) =>
        ApiResponse<IReadOnlyList<AnnouncementResponse>>.SuccessResult(await service.GetPublishedAsync(cancellationToken));
}

[ApiController, Route("api/admin/announcements"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[Authorize(AuthenticationSchemes = AdministrationAuthentication.Scheme, Policy = AdministrationPermissions.Access)]
public class AdminSystemAnnouncementsController(ISystemAnnouncementService service) : ControllerBase
{
    [HttpGet]
    public async Task<ApiResponse<PagedResponse<ManagedAnnouncementResponse>>> List([FromQuery] AdministrationPage page, CancellationToken cancellationToken) =>
        ApiResponse<PagedResponse<ManagedAnnouncementResponse>>.SuccessResult(await service.ListAsync(page, cancellationToken));

    [HttpPost]
    public async Task<ApiResponse<ManagedAnnouncementResponse>> Create(AnnouncementContentRequest request, CancellationToken cancellationToken) =>
        ApiResponse<ManagedAnnouncementResponse>.SuccessResult(await service.CreateAsync(request, cancellationToken));

    [HttpPut("{id:guid}")]
    public async Task<ApiResponse<ManagedAnnouncementResponse>> Edit(Guid id, EditAnnouncementRequest request, CancellationToken cancellationToken) =>
        ApiResponse<ManagedAnnouncementResponse>.SuccessResult(await service.EditAsync(id, request, cancellationToken));

    [HttpPut("{id:guid}/publication")]
    public async Task<ApiResponse<ManagedAnnouncementResponse>> SetPublication(Guid id, AnnouncementPublicationRequest request, CancellationToken cancellationToken) =>
        ApiResponse<ManagedAnnouncementResponse>.SuccessResult(await service.SetPublicationAsync(id, request, cancellationToken));

    [HttpDelete("{id:guid}")]
    public async Task<ApiResponse<OperationResult>> Delete(Guid id, [FromQuery] Guid revision, CancellationToken cancellationToken)
    {
        await service.DeleteAsync(id, revision, cancellationToken);
        return ApiResponse<OperationResult>.SuccessResult(OperationResult.SuccessResult("公告已删除"));
    }
}
