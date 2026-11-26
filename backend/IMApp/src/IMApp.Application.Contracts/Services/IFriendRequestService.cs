using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

public interface IFriendRequestService : IApplicationService
{
    Task<FriendRequestListResponse> GetMyRequestsAsync(Guid currentUserId, CancellationToken cancellationToken = default);
    Task<FriendRequestStatsResponse> GetStatsAsync(Guid currentUserId, CancellationToken cancellationToken = default);
    Task<FriendRequestResponse> SendAsync(Guid currentUserId, SendFriendRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> AcceptAsync(Guid currentUserId, AcceptFriendRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> RejectAsync(Guid currentUserId, RejectFriendRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> IgnoreAsync(Guid currentUserId, IgnoreFriendRequest request, CancellationToken cancellationToken = default);
}
