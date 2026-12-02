using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

public interface IExternalLoginService
{
    bool IsEnabled(string provider);
    OAuthLoginStartResponse Start(string provider, OAuthLoginStartRequest request);
    string GetReturnTarget(string provider, string? ticket);
    string BeginAuthorization(string provider, string ticket, Action<string> setCorrelation);
    Task<OAuthLoginCallbackResponse> CallbackAsync(string provider, string? code, string? state, string? error, string? correlation, CancellationToken cancellationToken);
    Task<OAuthLoginPollResponse> PollAsync(string provider, OAuthLoginPollRequest request, CancellationToken cancellationToken);
    void Cancel(string provider, OAuthLoginPollRequest request);
}
