using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/moments")]
public class MomentsController : ControllerBase
{
    private readonly IMomentService _momentService;

    public MomentsController(IMomentService momentService)
    {
        _momentService = momentService;
    }

    [HttpGet]
    public async Task<ActionResult<ApiResponse<List<MomentResponse>>>> GetTimeline([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] Guid? userId = null, CancellationToken cancellationToken = default)
    {
        var result = await _momentService.GetTimelineAsync(GetCurrentUserId(), page, pageSize, userId, cancellationToken);
        return Ok(ApiResponse<List<MomentResponse>>.SuccessResult(result));
    }

    [HttpGet("{momentId:guid}")]
    public async Task<ActionResult<ApiResponse<MomentResponse>>> GetDetail(Guid momentId, CancellationToken cancellationToken)
    {
        var result = await _momentService.GetDetailAsync(GetCurrentUserId(), momentId, cancellationToken);
        return Ok(ApiResponse<MomentResponse>.SuccessResult(result));
    }

    [HttpGet("publish-contacts")]
    public async Task<ActionResult<ApiResponse<MomentPublishContactsResponse>>> GetPublishContacts(
        [FromQuery] string keyword = "", [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken cancellationToken = default)
    {
        var result = await _momentService.GetPublishContactsAsync(GetCurrentUserId(), keyword, page, pageSize, cancellationToken);
        return Ok(ApiResponse<MomentPublishContactsResponse>.SuccessResult(result));
    }

    [HttpPost]
    public async Task<ActionResult<ApiResponse<MomentResponse>>> Create([FromBody] CreateMomentRequest request, CancellationToken cancellationToken)
    {
        var result = await _momentService.CreateAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<MomentResponse>.SuccessResult(result, "已发布"));
    }

    [HttpPost("{momentId:guid}/like")]
    public async Task<ActionResult<ApiResponse<MomentResponse>>> ToggleLike(Guid momentId, CancellationToken cancellationToken)
    {
        var result = await _momentService.ToggleLikeAsync(GetCurrentUserId(), momentId, cancellationToken);
        return Ok(ApiResponse<MomentResponse>.SuccessResult(result));
    }

    [HttpPost("{momentId:guid}/comments")]
    public async Task<ActionResult<ApiResponse<MomentCommentResponse>>> Comment(Guid momentId, [FromBody] CreateMomentCommentRequest request, CancellationToken cancellationToken)
    {
        var result = await _momentService.CommentAsync(GetCurrentUserId(), momentId, request, cancellationToken);
        return Ok(ApiResponse<MomentCommentResponse>.SuccessResult(result, "评论已发送"));
    }

    [HttpGet("notifications")]
    public async Task<ActionResult<ApiResponse<List<MomentNotificationResponse>>>> GetNotifications([FromQuery] int page = 1, [FromQuery] int pageSize = 30, CancellationToken cancellationToken = default)
    {
        var result = await _momentService.GetNotificationsAsync(GetCurrentUserId(), page, pageSize, cancellationToken);
        return Ok(ApiResponse<List<MomentNotificationResponse>>.SuccessResult(result));
    }

    [HttpGet("stats")]
    public async Task<ActionResult<ApiResponse<MomentStatsResponse>>> GetStats(CancellationToken cancellationToken)
    {
        var result = await _momentService.GetStatsAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<MomentStatsResponse>.SuccessResult(result));
    }

    [HttpPost("notifications/read")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> MarkNotificationsRead(CancellationToken cancellationToken)
    {
        var result = await _momentService.MarkNotificationsReadAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("feed/read")]
    public async Task<ActionResult<ApiResponse<MomentStatsResponse>>> MarkFeedRead([FromBody] ReadMomentFeedRequest request, CancellationToken cancellationToken)
    {
        var result = await _momentService.MarkFeedReadAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<MomentStatsResponse>.SuccessResult(result));
    }

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
