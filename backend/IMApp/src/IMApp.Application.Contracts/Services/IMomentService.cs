using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

public interface IMomentService : IApplicationService
{
    Task<MomentPublishContactsResponse> GetPublishContactsAsync(Guid currentUserId, string keyword, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<MomentResponse> GetDetailAsync(Guid currentUserId, Guid momentId, CancellationToken cancellationToken = default);
    Task<List<MomentResponse>> GetTimelineAsync(Guid currentUserId, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<List<MomentResponse>> GetTimelineAsync(Guid currentUserId, int page, int pageSize, Guid? userId, CancellationToken cancellationToken = default);
    Task<MomentResponse> CreateAsync(Guid currentUserId, CreateMomentRequest request, CancellationToken cancellationToken = default);
    Task<MomentResponse> ToggleLikeAsync(Guid currentUserId, Guid momentId, CancellationToken cancellationToken = default);
    Task<MomentCommentResponse> CommentAsync(Guid currentUserId, Guid momentId, CreateMomentCommentRequest request, CancellationToken cancellationToken = default);
    Task<List<MomentNotificationResponse>> GetNotificationsAsync(Guid currentUserId, CancellationToken cancellationToken = default);
    Task<List<MomentNotificationResponse>> GetNotificationsAsync(Guid currentUserId, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<MomentStatsResponse> GetStatsAsync(Guid currentUserId, CancellationToken cancellationToken = default);
    Task<MomentStatsResponse> MarkFeedReadAsync(Guid currentUserId, ReadMomentFeedRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> MarkNotificationsReadAsync(Guid currentUserId, CancellationToken cancellationToken = default);
}
