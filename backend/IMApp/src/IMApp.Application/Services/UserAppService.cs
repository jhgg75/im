using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using IMApp.Domain.ValueObjects;

namespace IMApp.Application.Services;

public class UserAppService : ApplicationService, IUserService
{
    private readonly IUserRepository _userRepository;
    private readonly IUserConversationSummaryRepository _summaryRepository;
    private readonly IFriendRequestRepository _friendRequestRepository;
    private readonly IContactRepository _contactRepository;
    private readonly IConversationRepository _conversationRepository;

    public UserAppService(
        IUserRepository userRepository,
        IUserConversationSummaryRepository summaryRepository,
        IFriendRequestRepository friendRequestRepository,
        IContactRepository contactRepository,
        IConversationRepository conversationRepository)
    {
        _userRepository = userRepository;
        _summaryRepository = summaryRepository;
        _friendRequestRepository = friendRequestRepository;
        _contactRepository = contactRepository;
        _conversationRepository = conversationRepository;
    }

    public virtual async Task<UserProfileCardResponse> GetProfileCardAsync(Guid currentUserId, Guid targetUserId, CancellationToken cancellationToken = default)
    {
        var isSelf = currentUserId == targetUserId;
        Contact? contact = null;
        var isFriend = false;
        var commonGroupCount = 0;

        if (!isSelf)
        {
            contact = await _contactRepository.GetByUserAndContactIdAsync(currentUserId, targetUserId, cancellationToken);
            var reverseContact = await _contactRepository.GetByUserAndContactIdAsync(targetUserId, currentUserId, cancellationToken);
            if (contact?.IsBlocked == true || reverseContact?.IsBlocked == true)
            {
                throw new ForbiddenException("无法查看该用户的资料");
            }

            isFriend = contact != null && reverseContact != null;
            commonGroupCount = await _conversationRepository.CountCommonGroupsAsync(currentUserId, targetUserId, cancellationToken);
            if (!isFriend && commonGroupCount == 0)
            {
                throw new ForbiddenException("只能查看好友或共同群成员的资料");
            }
        }

        var user = await _userRepository.GetByIdAsync(targetUserId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");
        return new UserProfileCardResponse
        {
            ExternalProviders = user.GetExternalProviders(),
            Id = user.Id,
            Username = user.Username,
            Nickname = user.Nickname,
            Avatar = user.Avatar,
            IsSelf = isSelf,
            Country = user.Country,
            Region = user.Region,
            IsFriend = isFriend,
            ContactId = isFriend ? contact?.Id : null,
            Alias = isFriend ? contact?.Alias : null,
            ExtraInfo = isFriend ? contact?.ExtraInfo : null,
            FriendSince = isFriend ? contact?.CreatedAt : null,
            CommonGroupCount = commonGroupCount
        };
    }

    public virtual async Task<UserResponse?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(id, cancellationToken);
        return user == null ? null : MapUser(user);
    }

    public virtual async Task<UserResponse?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByUsernameAsync(username, cancellationToken);
        return user == null ? null : MapUser(user);
    }

    public virtual async Task<CurrentUserResponse> GetCurrentUserAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        return new CurrentUserResponse
        {
            IsExternalAccount = user.IsExternalAccount(),
            ExternalProviders = user.GetExternalProviders(),
            Id = user.Id,
            Username = user.Username,
            Nickname = user.Nickname,
            Avatar = user.Avatar,
            PhoneNumber = user.PhoneNumber?.Value,
            Email = user.Email,
            Country = user.Country,
            Region = user.Region,
            Status = (int)user.Status,
            LastSeenAt = user.LastSeenAt,
            CreatedAt = user.CreatedAt,
            UnreadMessageCount = await _summaryRepository.GetTotalUnreadCountAsync(userId, cancellationToken),
            PendingFriendRequestCount = await _friendRequestRepository.GetPendingCountAsync(userId, cancellationToken)
        };
    }

    public virtual async Task<UserResponse> UpdateProfileAsync(Guid userId, UpdateProfileRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        var phone = string.IsNullOrWhiteSpace(request.PhoneNumber) ? null : PhoneNumber.Create(request.PhoneNumber);
        user.UpdateProfile(request.Nickname, request.Avatar, phone, request.Email, request.Country, request.Region);

        await _userRepository.UpdateAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        return MapUser(user);
    }

    public virtual async Task<UserResponse> UpdateStatusAsync(Guid userId, UpdateStatusRequest request, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken)
            ?? throw new InvalidOperationException("用户不存在");

        user.ChangeStatus((UserStatus)request.Status);
        await _userRepository.UpdateAsync(user, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        return MapUser(user);
    }

    public virtual async Task<List<UserSearchResponse>> SearchAsync(Guid currentUserId, SearchUsersRequest request, CancellationToken cancellationToken = default)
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

    public virtual Task<bool> CheckUsernameExistsAsync(string username, CancellationToken cancellationToken = default)
    {
        return _userRepository.ExistsByUsernameAsync(username, cancellationToken);
    }

    private static UserResponse MapUser(User user)
    {
        return new UserResponse
        {
            IsExternalAccount = user.IsExternalAccount(),
            ExternalProviders = user.GetExternalProviders(),
            Id = user.Id,
            Username = user.Username,
            Nickname = user.Nickname,
            Avatar = user.Avatar,
            PhoneNumber = user.PhoneNumber?.Value,
            Email = user.Email,
            Country = user.Country,
            Region = user.Region,
            Status = (int)user.Status,
            LastSeenAt = user.LastSeenAt,
            CreatedAt = user.CreatedAt
        };
    }
}
