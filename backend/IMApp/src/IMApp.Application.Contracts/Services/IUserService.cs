using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

/// <summary>
/// 用户服务接口
/// </summary>
public interface IUserService : IApplicationService
{
    Task<UserProfileCardResponse> GetProfileCardAsync(Guid currentUserId, Guid targetUserId, CancellationToken cancellationToken = default);
    Task<UserResponse?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<UserResponse?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default);
    Task<CurrentUserResponse> GetCurrentUserAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<UserResponse> UpdateProfileAsync(Guid userId, UpdateProfileRequest request, CancellationToken cancellationToken = default);
    Task<UserResponse> UpdateStatusAsync(Guid userId, UpdateStatusRequest request, CancellationToken cancellationToken = default);
    Task<List<UserSearchResponse>> SearchAsync(Guid currentUserId, SearchUsersRequest request, CancellationToken cancellationToken = default);
    Task<bool> CheckUsernameExistsAsync(string username, CancellationToken cancellationToken = default);
}
