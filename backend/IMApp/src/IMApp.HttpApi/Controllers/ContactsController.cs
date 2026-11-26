using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/contacts")]
public class ContactsController : ControllerBase
{
    private readonly IContactService _contactService;

    public ContactsController(IContactService contactService)
    {
        _contactService = contactService;
    }

    [HttpGet]
    public async Task<ActionResult<ApiResponse<List<ContactListItemResponse>>>> GetMine(CancellationToken cancellationToken)
    {
        var result = await _contactService.GetContactsAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<List<ContactListItemResponse>>.SuccessResult(result));
    }

    [HttpGet("blocked")]
    public async Task<ActionResult<ApiResponse<List<BlockedContactResponse>>>> GetBlocked(CancellationToken cancellationToken)
    {
        var result = await _contactService.GetBlockedContactsAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<List<BlockedContactResponse>>.SuccessResult(result));
    }

    [HttpPut("{contactId:guid}")]
    public async Task<ActionResult<ApiResponse<ContactListItemResponse>>> Update(Guid contactId, [FromBody] UpdateContactRequest request, CancellationToken cancellationToken)
    {
        request.ContactId = contactId;
        var result = await _contactService.UpdateContactAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<ContactListItemResponse>.SuccessResult(result, "好友备注已更新"));
    }

    [HttpPost("{contactId:guid}/block")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Block(Guid contactId, CancellationToken cancellationToken)
    {
        var result = await _contactService.BlockContactAsync(GetCurrentUserId(), new BlockContactRequest
        {
            ContactId = contactId
        }, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    [HttpPost("{contactId:guid}/unblock")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Unblock(Guid contactId, CancellationToken cancellationToken)
    {
        var result = await _contactService.UnblockContactAsync(GetCurrentUserId(), new UnblockContactRequest
        {
            ContactId = contactId
        }, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result, result.Message));
    }

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
