using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Repositories;

/// <summary>
/// 好友请求仓储接口
/// </summary>
public interface IFriendRequestRepository : IRepository<FriendRequest>
{
    Task<FriendRequest?> GetPendingRequestAsync(Guid senderId, Guid receiverId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FriendRequest>> GetByReceiverIdAsync(Guid receiverId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FriendRequest>> GetBySenderIdAsync(Guid senderId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FriendRequest>> GetByStatusAsync(Guid userId, FriendRequestStatus status, CancellationToken cancellationToken = default);
    Task<int> GetPendingCountAsync(Guid receiverId, CancellationToken cancellationToken = default);
    Task<bool> HasPendingRequestAsync(Guid senderId, Guid receiverId, CancellationToken cancellationToken = default);
}
