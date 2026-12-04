using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

public interface IMomentRepository : ISoftDeleteRepository<Moment>
{
    Task<IReadOnlyList<Contact>> SearchPublishContactsAsync(Guid authorId, string keyword, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Guid>> GetEligiblePublishContactIdsAsync(Guid authorId, IReadOnlyCollection<Guid> candidateIds, CancellationToken cancellationToken = default);
    Task<Moment?> GetLatestFriendMomentAsync(Guid viewerId, CancellationToken cancellationToken = default);
    Task<DateTime?> GetLatestOwnMomentPublishedAtAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<Moment?> GetVisibleFriendMomentAsync(Guid viewerId, Guid momentId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Guid>> GetFeedViewerIdsAsync(Guid authorId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Moment>> GetTimelineAsync(Guid currentUserId, IEnumerable<Guid> visibleUserIds, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Moment>> GetTimelineAsync(Guid currentUserId, IEnumerable<Guid> visibleUserIds, int page, int pageSize, Guid? userId, CancellationToken cancellationToken = default);
    Task<Moment?> GetDetailAsync(Guid momentId, CancellationToken cancellationToken = default);
    Task<MomentImageSource?> GetImageSourceAsync(Guid viewerId, Guid momentId, DateTime utcNow, CancellationToken cancellationToken = default);
    Task<MomentLike?> GetLikeAsync(Guid momentId, Guid userId, CancellationToken cancellationToken = default);
    Task AddLikeAsync(MomentLike like, CancellationToken cancellationToken = default);
    Task RemoveLikeAsync(MomentLike like, CancellationToken cancellationToken = default);
    Task AddCommentAsync(MomentComment comment, CancellationToken cancellationToken = default);
    Task AddNotificationAsync(MomentNotification notification, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<MomentNotification>> GetNotificationsAsync(Guid ownerUserId, int count, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<MomentNotification>> GetNotificationPageAsync(Guid ownerUserId, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<int> GetUnreadNotificationCountAsync(Guid ownerUserId, CancellationToken cancellationToken = default);
    Task MarkNotificationsReadAsync(Guid ownerUserId, CancellationToken cancellationToken = default);
}
