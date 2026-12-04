using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using Volo.Abp.Application.Services;
namespace IMApp.Application.Services;
public interface IUserFeedbackService : IApplicationService
{
    Task<Guid> SubmitAsync(Guid userId, SubmitFeedbackRequest request, CancellationToken cancellationToken);
    Task<PagedResponse<FeedbackResponse>> ListAsync(int page, int size, int? status, string? keyword, CancellationToken cancellationToken);
    Task HandleAsync(Guid id, Guid administrator, HandleFeedbackRequest request, CancellationToken cancellationToken);
}
