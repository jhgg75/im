using IMApp.Application.Administration;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Route("api/admin/auth")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class AdministrationAuthenticationController(IAdministrationAuthenticationAppService authentication) : ControllerBase
{
    [AllowAnonymous]
    [HttpPost("login")]
    public async Task<ActionResult<ApiResponse<AdministrationSession>>> Login(
        [FromBody] AdministrationLogin request, CancellationToken cancellationToken)
    {
        var session = await authentication.SignInAsync(request, cancellationToken);
        return session == null
            ? Unauthorized(ApiResponse<AdministrationSession>.ErrorResult("账号或密码错误，或该账号未获后台访问授权"))
            : Ok(ApiResponse<AdministrationSession>.SuccessResult(session));
    }
}
