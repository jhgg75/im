using IMApp.Domain.Administration;
using IMApp.Application.Administration;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize(AuthenticationSchemes = AdministrationAuthentication.Scheme, Policy = AdministrationPermissions.Access)]
[Route("api/admin")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class AdministrationController(IAdministrationAppService service) : ControllerBase
{
    [HttpGet("overview")]
    public async Task<ApiResponse<AdministrationOverview>> Overview(CancellationToken cancellationToken) =>
        ApiResponse<AdministrationOverview>.SuccessResult(await service.GetOverviewAsync(cancellationToken));

    [HttpGet("users")]
    public async Task<ApiResponse<PagedResponse<ManagedUser>>> Users(
        [FromQuery] AdministrationUserPage request, CancellationToken cancellationToken) =>
        ApiResponse<PagedResponse<ManagedUser>>.SuccessResult(await service.GetUsersAsync(request, cancellationToken));

    [HttpGet("groups")]
    public async Task<ApiResponse<PagedResponse<ManagedGroup>>> Groups(
        [FromQuery] AdministrationPage request, CancellationToken cancellationToken) =>
        ApiResponse<PagedResponse<ManagedGroup>>.SuccessResult(await service.GetGroupsAsync(request, cancellationToken));

    [HttpPut("users/{userId:guid}/nickname")]
    public async Task<ApiResponse<OperationResult>> UpdateUserNickname(Guid userId, AdministrationName request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.UpdateUserNicknameAsync(userId, request, cancellationToken));

    [HttpPut("users/{userId:guid}/password")]
    public async Task<ApiResponse<OperationResult>> ResetPassword(Guid userId, ResetManagedUserPasswordRequest request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.ResetUserPasswordAsync(userId, request, cancellationToken));

    [HttpPut("account/password")]
    public async Task<ApiResponse<OperationResult>> ChangePassword(ChangeAdministratorPasswordRequest request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.ChangeOwnPasswordAsync(request, cancellationToken));

    [HttpPut("users/{userId:guid}/suspension")]
    public async Task<ApiResponse<OperationResult>> UpdateUserSuspension(Guid userId, AdministrationSuspension request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.UpdateUserSuspensionAsync(userId, request, cancellationToken));

    [HttpPut("groups/{groupId:guid}/title")]
    public async Task<ApiResponse<OperationResult>> UpdateGroupTitle(Guid groupId, AdministrationName request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.UpdateGroupTitleAsync(groupId, request, cancellationToken));

    [HttpPost("groups/{groupId:guid}/dissolve")]
    public async Task<ApiResponse<OperationResult>> DissolveGroup(Guid groupId, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.DissolveGroupAsync(groupId, cancellationToken));

    [HttpPut("groups/{groupId:guid}/restriction")]
    public async Task<ApiResponse<OperationResult>> SetGroupRestriction(Guid groupId, AdministrativeGroupRestrictionRequest request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await service.SetGroupRestrictionAsync(groupId, request, cancellationToken));
}
