using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using IMApp.Domain.ValueObjects;

namespace IMApp.Application.Services;

public class AuthAppService : ApplicationService, IAuthService
{
    private readonly IUserRepository _userRepository;
    private readonly IIdentityService _identityService;
    private readonly ICacheService _cacheService;

    public AuthAppService(
        IUserRepository userRepository,
        IIdentityService identityService,
        ICacheService cacheService)
    {
        _userRepository = userRepository;
        _identityService = identityService;
        _cacheService = cacheService;
    }

    public virtual async Task<LoginResponse> LoginAsync(LoginRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByUsernameAsync(request.Username, cancellationToken)
            ?? throw new InvalidOperationException("用户名或密码错误");

        if (!_identityService.VerifyPassword(request.Password, user.PasswordHash, user.Salt))
        {
            throw new InvalidOperationException("用户名或密码错误");
        }

        user.ChangeStatus(UserStatus.Online);
        await _userRepository.UpdateAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var token = await _identityService.GenerateTokenAsync(user.Id, user.Username, user.Nickname, [], cancellationToken);
        var refreshToken = Guid.NewGuid().ToString("N");
        await _cacheService.SetAsync($"refresh:{refreshToken}", user.Id, TimeSpan.FromDays(7), cancellationToken);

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
            Password = request.Password
        }, cancellationToken);
    }

    public virtual async Task<RefreshTokenResponse> RefreshTokenAsync(RefreshTokenRequest request, CancellationToken cancellationToken = default)
    {
        var userId = await _cacheService.GetAsync<Guid>($"refresh:{request.RefreshToken}", cancellationToken);
        if (userId == Guid.Empty)
        {
            throw new InvalidOperationException("刷新令牌无效");
        }

        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        var token = await _identityService.GenerateTokenAsync(user.Id, user.Username, user.Nickname, [], cancellationToken);
        var refreshToken = Guid.NewGuid().ToString("N");
        await _cacheService.RemoveAsync($"refresh:{request.RefreshToken}", cancellationToken);
        await _cacheService.SetAsync($"refresh:{refreshToken}", user.Id, TimeSpan.FromDays(7), cancellationToken);

        return new RefreshTokenResponse
        {
            Token = token,
            RefreshToken = refreshToken,
            ExpiresAt = DateTime.UtcNow.AddHours(24)
        };
    }

    public virtual async Task<OperationResult> ChangePasswordAsync(Guid userId, ChangePasswordRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken);
        if (user == null)
        {
            return OperationResult.ErrorResult("用户不存在");
        }

        if (!_identityService.VerifyPassword(request.CurrentPassword, user.PasswordHash, user.Salt))
        {
            return OperationResult.ErrorResult("当前密码错误");
        }

        var newSalt = _identityService.GenerateSalt();
        var newHash = _identityService.HashPassword(request.NewPassword, newSalt);
        user.UpdatePassword(newHash, newSalt);
        await _userRepository.UpdateAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        return OperationResult.SuccessResult("密码修改成功");
    }

    public virtual async Task<OperationResult> LogoutAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken);
        if (user == null)
        {
            return OperationResult.ErrorResult("用户不存在");
        }

        user.ChangeStatus(UserStatus.Offline);
        await _userRepository.UpdateAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        return OperationResult.SuccessResult("已退出登录");
    }
}
