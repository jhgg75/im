using System.Security.Cryptography;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using IMApp.Domain.Enums;
using IMApp.Domain.Exceptions;
using Volo.Abp.Uow;

namespace IMApp.HttpApi.Host.OAuth;

public sealed class ExternalLoginService(OAuthLoginFlows flows, ExternalOAuthClient oauth, IAuthService auth, IUnitOfWorkManager unitOfWork, ILogger<ExternalLoginService> logger) : IExternalLoginService
{
    public bool IsEnabled(string provider) => oauth.IsEnabled(provider);

    public OAuthLoginStartResponse Start(string provider, OAuthLoginStartRequest request)
    {
        if (!IsEnabled(provider))
        {
            throw new InvalidOperationException("第三方登录尚未配置，请使用账号密码登录");
        }
        if (request.ReturnTarget is not ("web" or "desktop"))
        {
            throw new ArgumentException("授权返回入口只支持 web 或 desktop");
        }
        var platform = ClientPlatform.Normalize(request.ClientType);
        if (request.ReturnTarget == "desktop" && platform != ClientPlatform.Pc)
        {
            throw new ArgumentException("桌面回跳仅支持电脑端登录");
        }
        var flow = flows.Create(ExternalLoginProvider.Normalize(provider), platform, request.ReturnTarget);
        return new OAuthLoginStartResponse
        {
            Provider = provider,
            AuthorizationUrl = oauth.CallbackUri(provider)!.GetLeftPart(UriPartial.Authority) + $"/api/auth/{provider}/authorize?ticket=" + flow.Ticket,
            Ticket = flow.Ticket, Secret = flow.TakeSecret(), ExpiresAt = flow.ExpiresAt
        };
    }

    public string GetReturnTarget(string provider, string? ticket) => flows.Find(provider, ticket)?.ReturnTarget ?? "web";

    public string BeginAuthorization(string provider, string ticket, Action<string> setCorrelation)
    {
        var flow = flows.Find(provider, ticket) ?? throw new InvalidOperationException("授权已失效，请重新发起 第三方登录");
        lock (flow.Gate)
        {
            if (flow.Status != "pending" || flow.Correlation is not null)
            {
                throw new InvalidOperationException("此授权链接已使用，请重新发起登录");
            }
            flow.Correlation = OAuthLoginFlows.RandomToken();
            setCorrelation(flow.Correlation);
            return oauth.AuthorizationUrl(flow);
        }
    }

    public async Task<OAuthLoginCallbackResponse> CallbackAsync(string provider, string? code, string? state, string? error, string? correlation, CancellationToken cancellationToken)
    {
        var flow = flows.Find(provider, state);
        if (flow is null)
        {
            return new OAuthLoginCallbackResponse { Message = "授权链接已失效，请从 IM 重新发起登录。" };
        }
        lock (flow.Gate)
        {
            if (flow.Status is "authorized" or "redeeming" or "consumed")
            {
                return new OAuthLoginCallbackResponse { Completed = true };
            }
            if (flow.Status is "failed" or "cancelled")
            {
                return new OAuthLoginCallbackResponse { Message = flow.Error ?? "已取消第三方授权，请从 IM 重新发起登录。" };
            }
            if (flow.Status == "processing")
            {
                return new OAuthLoginCallbackResponse { Message = "授权正在处理中，请返回 IM 等待结果。" };
            }
            if (flow.Status != "pending" || correlation is null || flow.Correlation is null ||
                !CryptographicOperations.FixedTimeEquals(OAuthLoginFlows.Hash(correlation), OAuthLoginFlows.Hash(flow.Correlation)))
            {
                return new OAuthLoginCallbackResponse { Message = "授权浏览器验证失败，请从 IM 重新发起登录。" };
            }
            flow.Status = "processing";
        }
        try
        {
            if (!string.IsNullOrEmpty(error))
            {
                throw new InvalidOperationException(error == "access_denied" ? "已取消第三方授权" : "第三方授权未完成，请重新尝试");
            }
            if (string.IsNullOrWhiteSpace(code) || code.Length > 512)
            {
                throw new InvalidOperationException("第三方授权码无效，请重新登录");
            }
            var profile = await oauth.ExchangeAsync(provider, code, flow.Verifier, cancellationToken);
            lock (flow.Gate)
            {
                if (flow.Status != "processing" || flow.ExpiresAt <= DateTime.UtcNow)
                {
                    return new OAuthLoginCallbackResponse { Message = "授权已取消或失效，请从 IM 重新发起登录。" };
                }
                flow.Profile = profile;
                flow.Status = "authorized";
            }
            return new OAuthLoginCallbackResponse { Completed = true };
        }
        catch (Exception exception) when (exception is HttpRequestException or OperationCanceledException or System.Text.Json.JsonException or InvalidOperationException)
        {
            var label = ExternalLoginProvider.DisplayName(provider);
            var message = exception switch
            {
                OperationCanceledException => $"连接 {label} 授权服务超时，请稍后重新授权。",
                HttpRequestException => $"无法连接 {label} 授权服务，请稍后重新授权。",
                System.Text.Json.JsonException => $"{label} 授权服务返回异常，请稍后重新授权。",
                _ => exception.Message
            };
            // Do not log exceptions or request bodies: they can include codes, tokens or provider responses.
            logger.LogWarning("OAuth callback failed for {Provider}: {FailureType}, transport {TransportError}",
                provider, exception.GetType().Name, (exception as HttpRequestException)?.HttpRequestError.ToString() ?? "none");
            lock (flow.Gate)
            {
                if (flow.Status == "processing")
                {
                    flow.Status = "failed";
                    flow.Error = message;
                }
                return new OAuthLoginCallbackResponse { Message = flow.Error ?? "授权已取消，请从 IM 重新发起登录。" };
            }
        }
    }

    public async Task<OAuthLoginPollResponse> PollAsync(string provider, OAuthLoginPollRequest request, CancellationToken cancellationToken)
    {
        var flow = flows.Authenticate(provider, request.Ticket, request.Secret);
        lock (flow.Gate)
        {
            if (flow.Status is "failed" or "cancelled")
            {
                return new OAuthLoginPollResponse { Status = "failed", Message = flow.Error ?? "已取消 第三方登录" };
            }
            if (flow.Status == "consumed")
            {
                throw new ForbiddenException("授权已使用，请重新发起 第三方登录");
            }
            if (flow.Status != "authorized")
            {
                return new OAuthLoginPollResponse();
            }
            flow.Status = "redeeming";
        }

        await flows.RedemptionGate.WaitAsync(cancellationToken);
        try
        {
            using var work = unitOfWork.Begin(requiresNew: true, isTransactional: true);
            var profile = flow.Profile!;
            var login = await auth.LoginWithExternalAsync(provider, profile.Id, profile.Nickname, profile.Avatar, flow.Platform, cancellationToken);
            await work.CompleteAsync(cancellationToken);
            lock (flow.Gate)
            {
                flow.Status = "consumed";
                flow.Profile = null;
            }
            return new OAuthLoginPollResponse { Status = "completed", Login = login };
        }
        catch (Exception exception) when (exception is ForbiddenException or InvalidOperationException)
        {
            lock (flow.Gate)
            {
                flow.Status = "failed";
                flow.Error = exception.Message;
            }
            return new OAuthLoginPollResponse { Status = "failed", Message = flow.Error };
        }
        finally
        {
            flows.RedemptionGate.Release();
        }
    }

    public void Cancel(string provider, OAuthLoginPollRequest request)
    {
        var flow = flows.Authenticate(provider, request.Ticket, request.Secret);
        lock (flow.Gate)
        {
            if (flow.Status is "pending" or "processing" or "authorized")
            {
                flow.Status = "cancelled";
                flow.Profile = null;
            }
        }
    }
}
