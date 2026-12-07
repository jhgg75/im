using IMApp.Application.Administration;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize(AuthenticationSchemes = AdministrationAuthentication.Scheme, Policy = AdministrationPermissions.Access)]
[Route("api/admin/background-tasks/chat-retention")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class ChatRetentionController(
    IChatRetentionAppService service) : ControllerBase
{
    [HttpGet]
    public async Task<ApiResponse<ChatRetentionSettingsDto>> Get(CancellationToken cancellationToken)
    {
        return ApiResponse<ChatRetentionSettingsDto>.SuccessResult(await service.GetSettingsAsync(cancellationToken));
    }

    [HttpPut]
    public async Task<ApiResponse<ChatRetentionSettingsDto>> Configure(UpdateChatRetentionSettingsRequest request, CancellationToken cancellationToken)
    {
        return ApiResponse<ChatRetentionSettingsDto>.SuccessResult(await service.ConfigureAsync(request, cancellationToken));
    }
}
