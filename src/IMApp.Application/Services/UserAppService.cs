using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using IMApp.Domain.ValueObjects;

namespace IMApp.Application.Services;

public class UserAppService : IUserService
{
    private readonly IUserRepository _userRepository;
    private readonly IUserConversationSummaryRepository _summaryRepository;
    private readonly IFriendRequestRepository _friendRequestRepository;
    private readonly IContactRepository _contactRepository;
    private readonly IUnitOfWork _unitOfWork;

    public UserAppService(
        IUserRepository userRepository,
        IUserConversationSummaryRepository summaryRepository,
        IFriendRequestRepository friendRequestRepository,
        IContactRepository contactRepository,
        IUnitOfWork unitOfWork)
    {
        _userRepository = userRepository;
        _summaryRepository = summaryRepository;
        _friendRequestRepository = friendRequestRepository;
        _contactRepository = contactRepository;
        _unitOfWork = unitOfWork;
    }

    public async Task<UserResponse?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(id, cancellationToken);
        return user == null ? null : MapUser(user);
    }

    public async Task<UserResponse?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByUsernameAsync(username, cancellationToken);
        return user == null ? null : MapUser(user);
    }

    public async Task<CurrentUserResponse> GetCurrentUserAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        return new CurrentUserResponse
        {
            Id = user.Id,
            Username = user.Username,
            Nickname = user.Nickname,
            Avatar = user.Avatar,
            PhoneNumber = user.PhoneNumber?.Value,
            Email = user.Email,
            Status = (int)user.Status,
            LastSeenAt = user.LastSeenAt,
            CreatedAt = user.CreatedAt,
            UnreadMessageCount = await _summaryRepository.GetTotalUnreadCountAsync(userId, cancellationToken),
            PendingFriendRequestCount = await _friendRequestRepository.GetPendingCountAsync(userId, cancellationToken)
        };
    }

    public async Task<UserResponse> UpdateProfileAsync(Guid userId, UpdateProfileRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        var phone = string.IsNullOrWhiteSpace(request.PhoneNumber) ? null : PhoneNumber.Create(request.PhoneNumber);
        user.UpdateProfile(request.Nickname, request.Avatar, phone, request.Email);

        await _userRepository.UpdateAsync(user, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return MapUser(user);
    }

    public async Task<UserResponse> UpdateStatusAsync(Guid userId, UpdateStatusRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        user.ChangeStatus((UserStatus)request.Status);
        await _userRepository.UpdateAsync(user, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return MapUser(user);
    }

    public async Task<List<UserSearchResponse>> SearchAsync(Guid currentUserId, SearchUsersRequest request, CancellationToken cancellationToken = default)
    {
        var users = await _userRepository.SearchByKeywordAsync(request.Keyword, request.MaxResults, cancellationToken);
        var result = new List<UserSearchResponse>();

        foreach (var user in users.Where(x => x.Id != currentUserId))
        {
            result.Add(new UserSearchResponse
            {
                Id = user.Id,
                Username = user.Username,
                Nickname = user.Nickname,
                Avatar = user.Avatar,
                IsFriend = await _contactRepository.IsContactAsync(currentUserId, user.Id, cancellationToken)
            });
        }

        return result;
    }

    public Task<bool> CheckUsernameExistsAsync(string username, CancellationToken cancellationToken = default)
    {
        return _userRepository.ExistsByUsernameAsync(username, cancellationToken);
    }

    private static UserResponse MapUser(User user)
    {
        return new UserResponse
        {
            Id = user.Id,
            Username = user.Username,
            Nickname = user.Nickname,
            Avatar = user.Avatar,
            PhoneNumber = user.PhoneNumber?.Value,
            Email = user.Email,
            Status = (int)user.Status,
            LastSeenAt = user.LastSeenAt,
            CreatedAt = user.CreatedAt
        };
    }
}
