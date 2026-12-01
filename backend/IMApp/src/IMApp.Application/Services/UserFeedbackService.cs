using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using Volo.Abp.Application.Services;
namespace IMApp.Application.Services;
public class UserFeedbackService : ApplicationService, IUserFeedbackService
{
    private readonly IUserFeedbackRepository _repository;
    public UserFeedbackService(
        IUserFeedbackRepository repository)
    {
        _repository = repository;
    }
    public virtual async Task<Guid> SubmitAsync(Guid userId, SubmitFeedbackRequest request, CancellationToken cancellationToken)
    {
        var existing = await _repository.FindSubmissionAsync(userId, request.RequestId, cancellationToken);
        if (existing != null) return existing.Id;
        var feedback = UserFeedback.Create(userId, request.RequestId, request.Content, request.ClientVersion);
        await _repository.AddAsync(feedback, cancellationToken);
        return feedback.Id;
    }
    public virtual async Task<PagedResponse<FeedbackResponse>> ListAsync(int page, int size, int? status, string? keyword, CancellationToken cancellationToken)
    {
        if (status is < 0 or > 2) throw new InvalidOperationException("反馈状态无效");
        page = Math.Clamp(page, 1, 1000000); size = Math.Clamp(size, 1, 100);
        var result = await _repository.ListAsync(page, size, status, keyword, cancellationToken);
        return new PagedResponse<FeedbackResponse> { TotalCount = result.Total, PageNumber = page, PageSize = size,
            Items = result.Items.Select(entry => new FeedbackResponse { Id = entry.Feedback.Id, UserId = entry.Feedback.UserId,
                Username = entry.Username, Nickname = entry.Nickname, Content = entry.Feedback.Content, ClientVersion = entry.Feedback.ClientVersion,
                Status = entry.Feedback.Status, AdminNote = entry.Feedback.AdminNote, CreatedAt = entry.Feedback.CreatedAt,
                UpdatedAt = entry.Feedback.UpdatedAt, Revision = entry.Feedback.Revision }).ToList() };
    }
    public virtual async Task HandleAsync(Guid id, Guid administrator, HandleFeedbackRequest request, CancellationToken cancellationToken)
    {
        var feedback = await _repository.FindAsync(id, cancellationToken) ?? throw new InvalidOperationException("反馈不存在");
        feedback.Handle(request.Status, request.AdminNote, administrator, request.Revision);
        await _repository.SaveAsync(cancellationToken);
    }
}
