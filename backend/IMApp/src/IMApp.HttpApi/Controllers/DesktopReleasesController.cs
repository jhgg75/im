using IMApp.Application.Administration;
using IMApp.Application.DesktopUpdates;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Exceptions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Route("api/admin/desktop-releases")]
[Authorize(AuthenticationSchemes = AdministrationAuthentication.Scheme, Policy = AdministrationPermissions.Access)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class DesktopReleasesController(IDesktopReleaseService releases) : ControllerBase
{
    [HttpGet]
    public async Task<ApiResponse<PagedResponse<DesktopReleaseDto>>> List([FromQuery] AdministrationPage request, CancellationToken cancellationToken) =>
        ApiResponse<PagedResponse<DesktopReleaseDto>>.SuccessResult(await releases.ListAsync(request.PageNumber, request.PageSize, cancellationToken));

    [HttpPost]
    public async Task<ApiResponse<DesktopReleaseDto>> Create(CreateDesktopRelease request, CancellationToken cancellationToken) =>
        ApiResponse<DesktopReleaseDto>.SuccessResult(await releases.CreateAsync(request, cancellationToken));

    [HttpPost("{id:guid}/artifacts/{kind}")]
    [RequestSizeLimit(301L * 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = 301L * 1024 * 1024)]
    public async Task<ApiResponse<DesktopReleaseDto>> Upload(Guid id, string kind, IFormFile file, CancellationToken cancellationToken)
    {
        if (file.Length == 0) throw new ValidationException("不能上传空文件");
        await using var stream = file.OpenReadStream();
        return ApiResponse<DesktopReleaseDto>.SuccessResult(await releases.SaveArtifactAsync(id, kind, file.FileName, stream, cancellationToken));
    }

    [HttpPost("{id:guid}/publish")]
    public async Task<ApiResponse<object>> Publish(Guid id, CancellationToken cancellationToken)
    {
        await releases.PublishAsync(id, cancellationToken); return ApiResponse<object>.SuccessResult(new { success = true });
    }

    [HttpPost("{id:guid}/withdraw")]
    public async Task<ApiResponse<object>> Withdraw(Guid id, CancellationToken cancellationToken)
    {
        await releases.WithdrawAsync(id, cancellationToken); return ApiResponse<object>.SuccessResult(new { success = true });
    }
}
