using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/friend-requests")]
public class FriendRequestsController : ControllerBase
{
    private readonly IFriendRequestService _friendRequestService;

    public FriendRequestsController(IFriendRequestService friendRequestService)
    {
        _friendRequestService = friendRequestService;
    }

    [HttpGet]
    public async Task<ActionResult<ApiResponse<FriendRequestListResponse>>> GetMine(CancellationToken cancellationToken)
    {
        var result = await _friendRequestService.GetMyRequestsAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<FriendRequestListResponse>.SuccessResult(result));
    }

    [HttpGet("stats")]
    public async Task<ActionResult<ApiResponse<FriendRequestStatsResponse>>> GetStats(CancellationToken cancellationToken)
    {
        var result = await _friendRequestService.GetStatsAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<FriendRequestStatsResponse>.SuccessResult(result));
    }

    [HttpPost]
    public async Task<ActionResult<ApiResponse<FriendRequestResponse>>> Send([FromBody] SendFriendRequest request, CancellationToken cancellationToken)
    {
        var result = await _friendRequestService.SendAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<FriendRequestResponse>.SuccessResult(result, "好友请求已发送"));
    }

    [HttpPost("accept")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Accept([FromBody] AcceptFriendRequest request, CancellationToken cancellationToken)
    {
        var result = await _friendRequestService.AcceptAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("reject")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Reject([FromBody] RejectFriendRequest request, CancellationToken cancellationToken)
    {
        var result = await _friendRequestService.RejectAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("ignore")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Ignore([FromBody] IgnoreFriendRequest request, CancellationToken cancellationToken)
    {
        var result = await _friendRequestService.IgnoreAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
