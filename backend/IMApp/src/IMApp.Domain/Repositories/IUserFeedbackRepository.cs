using IMApp.Domain.Entities;
namespace IMApp.Domain.Repositories;

public interface IUserFeedbackRepository
{
    Task<UserFeedback?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task<UserFeedback?> FindSubmissionAsync(Guid userId, string requestId, CancellationToken cancellationToken);
    Task AddAsync(UserFeedback feedback, CancellationToken cancellationToken);
    Task SaveAsync(CancellationToken cancellationToken);
    Task<(IReadOnlyList<FeedbackEntry> Items, int Total)> ListAsync(int page, int size, int? status, string? keyword, CancellationToken cancellationToken);
}
public sealed record FeedbackEntry(UserFeedback Feedback, string Username, string? Nickname);
