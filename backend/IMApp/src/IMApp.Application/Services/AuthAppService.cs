using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using IMApp.Domain.ValueObjects;
using IMApp.Domain.Enums;

namespace IMApp.Application.Services;

public class AuthAppService : ApplicationService, IAuthService
{
    private readonly IUserRepository _userRepository;
    private readonly IIdentityService _identityService;
    private readonly ICacheService _cacheService;
    private readonly IRealtimeNotifier _realtimeNotifier;

    public AuthAppService(
        IUserRepository userRepository,
        IIdentityService identityService,
        ICacheService cacheService, IRealtimeNotifier realtimeNotifier)
    {
        _userRepository = userRepository;
        _identityService = identityService;
        _cacheService = cacheService;
        _realtimeNotifier = realtimeNotifier;
    }

    public virtual async Task<LoginResponse> LoginAsync(LoginRequest request, CancellationToken cancellationToken = default)
    {
        var platform = ClientPlatform.Normalize(request.ClientType);
        var user = await _userRepository.GetByUsernameAsync(request.Username, cancellationToken)
            ?? throw new InvalidOperationException("用户名或密码错误");

        if (!_identityService.VerifyPassword(request.Password, user.PasswordHash, user.Salt))
        {
            throw new InvalidOperationException("用户名或密码错误");
        }

        EnsureAvailable(user);
        return await StartSessionAsync(user, platform, cancellationToken);
    }

    public virtual async Task<LoginResponse> LoginWithExternalAsync(string provider, long providerUserId, string nickname, string? avatar, string clientType, CancellationToken cancellationToken = default)
    {
        provider = ExternalLoginProvider.Normalize(provider);
        var platform = ClientPlatform.Normalize(clientType);
        if (providerUserId <= 0)
        {
            throw new ArgumentException("第三方身份无效");
        }
        var user = await _userRepository.GetByExternalIdIncludingDeletedAsync(provider, providerUserId, cancellationToken);
        if (user is null)
        {
            // A stable provider ID owns the account. Never link by username or email.
            // The random local password is never returned or used by the OAuth client.
            var salt = _identityService.GenerateSalt();
            var password = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48));
            var prefix = provider == ExternalLoginProvider.GitHub ? "gh" : "gt";
            var username = $"{prefix}_{providerUserId}_{Guid.NewGuid():N}"[..32];
            user = User.Create(username, _identityService.HashPassword(password, salt), salt, nickname, avatar);
            user.BindExternalIdentity(provider, providerUserId);
            await _userRepository.AddAsync(user, cancellationToken);
        }
        EnsureAvailable(user);
        return await StartSessionAsync(user, platform, cancellationToken);
    }

    private async Task<LoginResponse> StartSessionAsync(User user, string platform, CancellationToken cancellationToken)
    {
        var previousSession = user.GetClientSessionId(platform);
        var sessionId = user.StartClientSession(platform);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var token = await _identityService.GenerateTokenAsync(user.Id, user.Username, user.Nickname, [], user.SessionStamp, platform, sessionId, cancellationToken);
        var refreshToken = Guid.NewGuid().ToString("N");
        await StoreRefreshTokenAsync(refreshToken, user, platform, sessionId, cancellationToken);
        if (previousSession is { } oldSession)
        {
            await _realtimeNotifier.EndClientSessionAsync(user.Id, oldSession,
                platform == ClientPlatform.Pc ? "账号已在其他电脑端登录，当前电脑端已退出" : "账号已在其他移动端登录，当前移动端已退出", cancellationToken);
        }

        return new LoginResponse
        {
            UserId = user.Id,
            Username = user.Username,
            Nickname = user.Nickname,
            Avatar = user.Avatar,
            Token = token,
            RefreshToken = refreshToken,
            ExpiresAt = DateTime.UtcNow.AddHours(24)
        };
    }

    public virtual async Task<LoginResponse> RegisterAsync(RegisterRequest request, CancellationToken cancellationToken = default)
    {
        var platform = ClientPlatform.Normalize(request.ClientType);
        if (await _userRepository.ExistsByUsernameAsync(request.Username, cancellationToken))
        {
            throw new InvalidOperationException("用户名已存在");
        }

        PhoneNumber? phoneNumber = null;
        if (!string.IsNullOrWhiteSpace(request.PhoneNumber))
        {
            phoneNumber = PhoneNumber.Create(request.PhoneNumber);
            if (await _userRepository.ExistsByPhoneNumberAsync(phoneNumber, cancellationToken))
            {
                throw new InvalidOperationException("手机号已被使用");
            }
        }

        var salt = _identityService.GenerateSalt();
        var passwordHash = _identityService.HashPassword(request.Password, salt);
        var user = User.Create(request.Username, passwordHash, salt, request.Nickname, request.Avatar, phoneNumber, request.Email);

        await _userRepository.AddAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        return await LoginAsync(new LoginRequest
        {
            Username = request.Username,
            Password = request.Password,
            ClientType = platform
        }, cancellationToken);
    }

    public virtual async Task<RefreshTokenResponse> RefreshTokenAsync(RefreshTokenRequest request, CancellationToken cancellationToken = default)
    {
        var session = await _cacheService.GetAsync<RefreshSession>($"refresh:{request.RefreshToken}", cancellationToken);
        if (session is null)
        {
            throw new InvalidOperationException("刷新令牌无效");
        }

        var user = await _userRepository.GetByIdAsync(session.UserId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        EnsureAvailable(user);
        if (session.Stamp != user.SessionStamp || user.GetClientSessionId(session.Platform) != session.SessionId)
        {
            throw new ForbiddenException("会话已失效，请重新登录");
        }

        var token = await _identityService.GenerateTokenAsync(user.Id, user.Username, user.Nickname, [], user.SessionStamp, session.Platform, session.SessionId, cancellationToken);
        var refreshToken = Guid.NewGuid().ToString("N");
        await _cacheService.RemoveAsync($"refresh:{request.RefreshToken}", cancellationToken);
        await StoreRefreshTokenAsync(refreshToken, user, session.Platform, session.SessionId, cancellationToken);

        return new RefreshTokenResponse
        {
            Token = token,
            RefreshToken = refreshToken,
            ExpiresAt = DateTime.UtcNow.AddHours(24)
        };
    }

    private Task StoreRefreshTokenAsync(string token, User user, string platform, Guid sessionId, CancellationToken cancellationToken) =>
        _cacheService.SetAsync($"refresh:{token}", new RefreshSession(user.Id, user.SessionStamp, platform, sessionId), TimeSpan.FromDays(7), cancellationToken);

    private static void EnsureAvailable(User user)
    {
        if (user.IsDeleted)
        {
            throw new ForbiddenException("该账号已删除，无法登录");
        }
        if (!user.IsSuspendedAt(DateTime.UtcNow))
        {
            return;
        }
        var message = user.PermanentlySuspended ? "账号已永久封禁" : "账号已被临时封禁";
        if (user.SuspendedUntil is { } until)
        {
            message += $"，解封时间 {DateTime.SpecifyKind(until, DateTimeKind.Utc):u}";
        }
        if (!string.IsNullOrEmpty(user.SuspensionReason))
        {
            message += $"。{user.SuspensionReason}";
        }
        throw new ForbiddenException(message);
    }

    private sealed record RefreshSession(Guid UserId, Guid? Stamp, string Platform, Guid SessionId);

    public virtual async Task<OperationResult> ChangePasswordAsync(Guid userId, ChangePasswordRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken);
        if (user == null)
        {
            return OperationResult.ErrorResult("用户不存在");
        }

        if (user.IsExternalAccount())
            throw new IMApp.Domain.Exceptions.ForbiddenException("第三方授权账号不支持修改密码");

        if (!_identityService.VerifyPassword(request.CurrentPassword, user.PasswordHash, user.Salt))
        {
            return OperationResult.ErrorResult("当前密码错误");
        }

        if (_identityService.VerifyPassword(request.NewPassword, user.PasswordHash, user.Salt))
        {
            return OperationResult.ErrorResult("新密码不能与原密码相同");
        }

        var sessions = new[] { user.PcSessionId, user.MobileSessionId }
            .Where(id => id.HasValue).Select(id => id!.Value).Distinct().ToArray();
        var newSalt = _identityService.GenerateSalt();
        var newHash = _identityService.HashPassword(request.NewPassword, newSalt);
        user.UpdatePassword(newHash, newSalt);
        await _userRepository.UpdateAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        foreach (var session in sessions)
        {
            await _realtimeNotifier.EndClientSessionAsync(user.Id, session, "密码已修改，请重新登录", cancellationToken);
        }

        return OperationResult.SuccessResult("密码修改成功");
    }

    public virtual async Task<OperationResult> LogoutAsync(Guid userId, string clientType, Guid sessionId, CancellationToken cancellationToken = default)
    {
        await _userRepository.RevokeClientSessionAsync(userId, clientType, sessionId, cancellationToken);
        await _realtimeNotifier.EndClientSessionAsync(userId, sessionId, "当前端已退出登录", cancellationToken);
        return OperationResult.SuccessResult("已退出登录");
    }
}
