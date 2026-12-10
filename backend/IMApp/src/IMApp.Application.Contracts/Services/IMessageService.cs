using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

/// <summary>
/// 消息应用服务接口
/// </summary>
public interface IMessageService : IApplicationService
{
    Task<MessageResponse> SendAsync(Guid currentUserId, SendMessageRequest request, CancellationToken cancellationToken = default);
    Task<UploadProgressAudience> PrepareUploadProgressAsync(Guid currentUserId, UploadProgressRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> RecallAsync(Guid currentUserId, RecallMessageRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> MarkAsReadAsync(Guid currentUserId, MarkMessagesAsReadRequest request, CancellationToken cancellationToken = default);
    Task<MessageListResponse> GetHistoryAsync(Guid currentUserId, GetHistoryMessagesRequest request, CancellationToken cancellationToken = default);
    Task<List<MessageResponse>> SearchAsync(Guid currentUserId, SearchMessagesRequest request, CancellationToken cancellationToken = default);
    Task<List<OfflineMessageResponse>> GetOfflineMessagesAsync(Guid currentUserId, CancellationToken cancellationToken = default);
}
