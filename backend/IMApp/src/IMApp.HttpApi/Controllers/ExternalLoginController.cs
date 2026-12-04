using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController, AllowAnonymous, Route("api/auth/{provider:regex(^(github|gitee)$)}")]
public sealed class ExternalLoginController(IExternalLoginService oauth) : ControllerBase
{
    private void NoCache()
    {
        Response.Headers.CacheControl = "no-store";
        Response.Headers.Pragma = "no-cache";
        Response.Headers["Referrer-Policy"] = "no-referrer";
    }

    [HttpGet("status")]
    public IActionResult Status(string provider)
    {
        NoCache();
        return Ok(ApiResponse<object>.SuccessResult(new { enabled = oauth.IsEnabled(provider) }));
    }

    [HttpPost("start")]
    public ActionResult<ApiResponse<OAuthLoginStartResponse>> Start(string provider, OAuthLoginStartRequest request)
    {
        NoCache();
        return Ok(ApiResponse<OAuthLoginStartResponse>.SuccessResult(oauth.Start(provider, request)));
    }

    [HttpGet("authorize")]
    public IActionResult Authorize(string provider, [FromQuery] string ticket)
    {
        NoCache();
        var url = oauth.BeginAuthorization(provider, ticket, correlation => Response.Cookies.Append(CookieName(provider, ticket), correlation,
            new CookieOptions { HttpOnly = true, Secure = Request.IsHttps, SameSite = SameSiteMode.Lax,
                Path = $"/api/auth/{provider}/callback", MaxAge = TimeSpan.FromMinutes(10), IsEssential = true }));
        return Redirect(url);
    }

    [HttpGet("callback")]
    public async Task<IActionResult> Callback(string provider, [FromQuery] string? code, [FromQuery] string? state, [FromQuery] string? error, CancellationToken cancellationToken)
    {
        NoCache();
        var cookie = state?.Length == 43 ? Request.Cookies[CookieName(provider, state)] : null;
        var result = await oauth.CallbackAsync(provider, code, state, error, cookie, cancellationToken);
        var completed = result.Completed;
        if (state?.Length == 43)
        {
            Response.Cookies.Delete(CookieName(provider, state), new CookieOptions { Path = $"/api/auth/{provider}/callback", Secure = Request.IsHttps, SameSite = SameSiteMode.Lax });
        }
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
        // No provider tokens, IM tokens or poll secrets ever pass through this page or redirect URL.
        var label = IMApp.Domain.Enums.ExternalLoginProvider.DisplayName(provider);
        var desktop = oauth.GetReturnTarget(provider, state) == "desktop";
        var returnUrl = desktop ? $"imapp://oauth/complete?provider={provider}&ticket={Uri.EscapeDataString(state!)}" : "/#/pages/login/login";
        var returnLabel = desktop ? "打开 IM" : "返回 IM";
        var title = completed ? $"{label} 授权完成" : $"{label} 授权未完成";
        var message = completed
            ? desktop ? "授权成功，请打开 IM 客户端继续。首次登录会自动创建 IM 账号。" : "请返回 IM，正在为你完成登录。首次登录会自动创建 IM 账号。"
            : result.Message ?? "授权未完成，请返回 IM 重新尝试。";
        var hint = desktop ? "<p class=\"hint\">浏览器询问是否打开应用时，请选择打开 IM。若未能唤醒，请确认已更新客户端，也可以从任务栏打开 IM。</p>" : "";
        return Content($"<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{title}</title><style>body{{margin:0;min-height:100vh;display:grid;place-content:center;background:#f7f7f7;color:#222;font:16px/1.8 system-ui;padding:24px;box-sizing:border-box}}main{{max-width:480px}}h1{{font-size:24px;font-weight:500}}p{{color:#666}}a{{display:inline-block;padding:9px 30px;border-radius:6px;background:#07c160;color:#fff;text-decoration:none}}a:focus-visible{{outline:2px solid #222;outline-offset:3px}}.hint{{font-size:13px;line-height:1.7}}</style><main><h1>{title}</h1><p>{System.Net.WebUtility.HtmlEncode(message)}</p><a href=\"{System.Net.WebUtility.HtmlEncode(returnUrl)}\">{returnLabel}</a>{hint}</main></html>", "text/html; charset=utf-8");
    }

    [HttpPost("poll")]
    public async Task<ActionResult<ApiResponse<OAuthLoginPollResponse>>> Poll(string provider, OAuthLoginPollRequest request, CancellationToken cancellationToken)
    {
        NoCache();
        return Ok(ApiResponse<OAuthLoginPollResponse>.SuccessResult(await oauth.PollAsync(provider, request, cancellationToken)));
    }

    [HttpPost("cancel")]
    public IActionResult Cancel(string provider, OAuthLoginPollRequest request)
    {
        NoCache();
        oauth.Cancel(provider, request);
        return Ok(ApiResponse<object>.SuccessResult(new { cancelled = true }));
    }

    private static string CookieName(string provider, string ticket) => "im_" + provider + "_" + ticket;
}
