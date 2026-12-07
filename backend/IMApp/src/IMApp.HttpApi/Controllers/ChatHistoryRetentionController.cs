using IMApp.Application.Administration;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/messages/retention")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class ChatHistoryRetentionController(
    IChatRetentionAppService service) : ControllerBase
{
    [HttpGet]
    public async Task<ApiResponse<ChatHistoryRetentionStateDto>> Get(CancellationToken cancellationToken)
    {
        return ApiResponse<ChatHistoryRetentionStateDto>.SuccessResult(await service.GetHistoryStateAsync(cancellationToken));
    }
}
