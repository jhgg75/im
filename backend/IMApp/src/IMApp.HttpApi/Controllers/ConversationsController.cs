using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/conversations")]
public class ConversationsController : ControllerBase
{
    private readonly IConversationService _conversationService;

    public ConversationsController(IConversationService conversationService)
    {
        _conversationService = conversationService;
    }

    [HttpGet]
    public async Task<ActionResult<ApiResponse<List<ConversationListItemResponse>>>> GetMine(CancellationToken cancellationToken)
    {
        var result = await _conversationService.GetUserConversationsAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<List<ConversationListItemResponse>>.SuccessResult(result));
    }

    [HttpGet("{conversationId:guid}")]
    public async Task<ActionResult<ApiResponse<ConversationDetailResponse>>> GetDetail(Guid conversationId, CancellationToken cancellationToken)
    {
        var result = await _conversationService.GetDetailAsync(GetCurrentUserId(), conversationId, cancellationToken);
        return Ok(ApiResponse<ConversationDetailResponse>.SuccessResult(result));
    }

    [HttpPost("private")]
    public async Task<ActionResult<ApiResponse<ConversationResponse>>> CreatePrivate([FromBody] CreatePrivateConversationRequest request, CancellationToken cancellationToken)
    {
        var result = await _conversationService.CreatePrivateAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<ConversationResponse>.SuccessResult(result));
    }

    [HttpPost("group")]
    public async Task<ActionResult<ApiResponse<ConversationResponse>>> CreateGroup([FromBody] CreateGroupConversationRequest request, CancellationToken cancellationToken)
    {
        var result = await _conversationService.CreateGroupAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<ConversationResponse>.SuccessResult(result));
    }

    [HttpPut("{conversationId:guid}")]
    public async Task<ActionResult<ApiResponse<ConversationResponse>>> Update(Guid conversationId, [FromBody] UpdateConversationRequest request, CancellationToken cancellationToken)
    {
        var result = await _conversationService.UpdateAsync(GetCurrentUserId(), conversationId, request, cancellationToken);
        return Ok(ApiResponse<ConversationResponse>.SuccessResult(result));
    }

    [HttpDelete("{conversationId:guid}")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Delete(Guid conversationId, [FromQuery] bool dissolveGroup = false, CancellationToken cancellationToken = default)
    {
        var result = await _conversationService.DeleteAsync(GetCurrentUserId(), conversationId, dissolveGroup, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("{conversationId:guid}/leave")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Leave(Guid conversationId, CancellationToken cancellationToken)
    {
        var result = await _conversationService.LeaveConversationAsync(GetCurrentUserId(), conversationId, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("{conversationId:guid}/members")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> AddMember(Guid conversationId, [FromBody] AddMemberRequest request, CancellationToken cancellationToken)
    {
        var result = await _conversationService.AddMemberAsync(GetCurrentUserId(), conversationId, request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpDelete("{conversationId:guid}/members/{userId:guid}")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> RemoveMember(Guid conversationId, Guid userId, CancellationToken cancellationToken)
    {
        var result = await _conversationService.RemoveMemberAsync(GetCurrentUserId(), conversationId, new RemoveMemberRequest
        {
            UserId = userId
        }, cancellationToken);

        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("{conversationId:guid}/mute")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> SetMute(Guid conversationId, [FromBody] SetMuteRequest request, CancellationToken cancellationToken)
    {
        var result = await _conversationService.SetMuteAsync(GetCurrentUserId(), conversationId, request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result));
    }

    [HttpPost("{conversationId:guid}/pin")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> SetPin(Guid conversationId, [FromBody] SetPinRequest request, CancellationToken cancellationToken)
    {
        var result = await _conversationService.SetPinAsync(GetCurrentUserId(), conversationId, request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result));
    }

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
