using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using IMApp.HttpApi.Media;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/conversations")]
public class ConversationsController : ControllerBase
{
    [HttpGet("groups")]
    public async Task<ApiResponse<List<GroupDirectoryItemResponse>>> GetGroups(CancellationToken cancellationToken)
    {
        var groups = await _conversationService.GetUserGroupsAsync(GetCurrentUserId(), cancellationToken);
        return ApiResponse<List<GroupDirectoryItemResponse>>.SuccessResult(groups);
    }

    [HttpGet("{conversationId:guid}/read-position")]
    public async Task<ApiResponse<ConversationReadPositionResponse>> ReadPosition(Guid conversationId, CancellationToken cancellationToken) =>
        ApiResponse<ConversationReadPositionResponse>.SuccessResult(await _conversationService.GetReadPositionAsync(GetCurrentUserId(), conversationId, cancellationToken));
    private readonly IConversationService _conversationService;
    private readonly IChatWireProtection _wire;

    public ConversationsController(IConversationService conversationService, IChatWireProtection wire)
    {
        _conversationService = conversationService;
        _wire = wire;
    }

    [HttpGet]
    [ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
    public async Task<ApiResponse<ChatEnvelope>> GetMine(CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var result = await _conversationService.GetUserConversationsAsync(userId, cancellationToken);
        foreach (var conversation in result)
        {
            var label = conversation.LastMessageType switch { 2 => "[图片]", 4 => "[语音]", 5 => "[视频]", _ => null };
            if (label is not null) conversation.LastMessageContent = label;
        }
        return ApiResponse<ChatEnvelope>.SuccessResult(_wire.Seal(userId, "conversations", result));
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
    public async Task<ActionResult<ApiResponse<OperationResult>>> Delete(
        Guid conversationId,
        [FromQuery] bool? dissolveGroup = null,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] DeleteConversationRequest? request = null,
        CancellationToken cancellationToken = default)
    {
        if (dissolveGroup.HasValue && request?.DissolveGroup is { } bodyValue && dissolveGroup.Value != bodyValue)
        {
            return BadRequest(ApiResponse<OperationResult>.ErrorResult("解散操作参数不一致，请刷新后重试"));
        }

        var shouldDissolve = dissolveGroup ?? request?.DissolveGroup ?? false;
        var result = await _conversationService.DeleteAsync(GetCurrentUserId(), conversationId, shouldDissolve, cancellationToken);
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

    [HttpPut("{conversationId:guid}/speech")]
    public async Task<ApiResponse<OperationResult>> RestrictGroupSpeech(Guid conversationId,
        SetSpeechRestrictionRequest request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await _conversationService.SetSpeechRestrictionAsync(
            GetCurrentUserId(), conversationId, null, request.Restricted!.Value, cancellationToken));

    [HttpPut("{conversationId:guid}/members/{userId:guid}/speech")]
    public async Task<ApiResponse<OperationResult>> RestrictMemberSpeech(Guid conversationId, Guid userId,
        SetSpeechRestrictionRequest request, CancellationToken cancellationToken) =>
        ApiResponse<OperationResult>.SuccessResult(await _conversationService.SetSpeechRestrictionAsync(
            GetCurrentUserId(), conversationId, userId, request.Restricted!.Value, cancellationToken));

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
