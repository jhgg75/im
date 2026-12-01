using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

/// <summary>
/// 认证服务接口
/// </summary>
public interface IAuthService : IApplicationService
{
    Task<LoginResponse> LoginAsync(LoginRequest request, CancellationToken cancellationToken = default);
    Task<LoginResponse> LoginWithExternalAsync(string provider, long providerUserId, string nickname, string? avatar, string clientType, CancellationToken cancellationToken = default);
    Task<LoginResponse> RegisterAsync(RegisterRequest request, CancellationToken cancellationToken = default);
    Task<RefreshTokenResponse> RefreshTokenAsync(RefreshTokenRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> ChangePasswordAsync(Guid userId, ChangePasswordRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> LogoutAsync(Guid userId, string clientType, Guid sessionId, CancellationToken cancellationToken = default);
}
