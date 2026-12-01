using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using IMApp.Application.Administration;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
namespace IMApp.HttpApi.Controllers;

[ApiController, Authorize, Route("api/feedback"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class UserFeedbackController : ControllerBase
{
    private readonly IUserFeedbackService _service;
    public UserFeedbackController(
        IUserFeedbackService service)
    {
        _service = service;
    }
    [HttpPost]
    public async Task<ApiResponse<object>> Submit(SubmitFeedbackRequest request, CancellationToken cancellationToken)
    {
        var id = await _service.SubmitAsync(Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), request, cancellationToken);
        return ApiResponse<object>.SuccessResult(new { id }, "反馈已提交");
    }
}

[ApiController, Route("api/admin/feedback"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[Authorize(AuthenticationSchemes = AdministrationAuthentication.Scheme, Policy = AdministrationPermissions.Access)]
public class AdminUserFeedbackController : ControllerBase
{
    private readonly IUserFeedbackService _service;
    public AdminUserFeedbackController(
        IUserFeedbackService service)
    {
        _service = service;
    }
    [HttpGet]
    public async Task<ApiResponse<PagedResponse<FeedbackResponse>>> List([FromQuery] AdministrationPage request, [FromQuery] int? status, CancellationToken cancellationToken) =>
        ApiResponse<PagedResponse<FeedbackResponse>>.SuccessResult(await _service.ListAsync(request.PageNumber, request.PageSize, status, request.Keyword, cancellationToken));
    [HttpPut("{id:guid}")]
    public async Task<ApiResponse<object>> Handle(Guid id, HandleFeedbackRequest request, CancellationToken cancellationToken)
    {
        await _service.HandleAsync(id, Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), request, cancellationToken);
        return ApiResponse<object>.SuccessResult(new { success = true });
    }
}
