using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore;
namespace IMApp.EntityFrameworkCore.Repositories;
public class UserFeedbackRepository : IUserFeedbackRepository
{
    private readonly IDbContextProvider<IMAppDbContext> _provider;
    public UserFeedbackRepository(
        IDbContextProvider<IMAppDbContext> provider)
    {
        _provider = provider;
    }
    public async Task<UserFeedback?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        await (await _provider.GetDbContextAsync()).Set<UserFeedback>().SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
    public async Task<UserFeedback?> FindSubmissionAsync(Guid userId, string requestId, CancellationToken cancellationToken) =>
        await (await _provider.GetDbContextAsync()).Set<UserFeedback>().SingleOrDefaultAsync(item => item.UserId == userId && item.RequestId == requestId, cancellationToken);
    public async Task AddAsync(UserFeedback feedback, CancellationToken cancellationToken)
    {
        var db = await _provider.GetDbContextAsync();
        await db.Set<UserFeedback>().AddAsync(feedback, cancellationToken);
        await db.SaveChangesAsync(cancellationToken);
    }
    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        try { await (await _provider.GetDbContextAsync()).SaveChangesAsync(cancellationToken); }
        catch (DbUpdateConcurrencyException) { throw new IMApp.Domain.Exceptions.DuplicateException("反馈已被更新，请刷新后重试"); }
    }
    public async Task<(IReadOnlyList<FeedbackEntry> Items, int Total)> ListAsync(int page, int size, int? status, string? keyword, CancellationToken cancellationToken)
    {
        var db = await _provider.GetDbContextAsync();
        var query = from feedback in db.Set<UserFeedback>().AsNoTracking()
                    join user in db.Users on feedback.UserId equals user.Id
                    select new { Feedback = feedback, user.Username, user.Nickname };
        if (status.HasValue) query = query.Where(item => item.Feedback.Status == status.Value);
        if (!string.IsNullOrWhiteSpace(keyword)) query = query.Where(item => item.Username.Contains(keyword) || item.Nickname != null && item.Nickname.Contains(keyword));
        var total = await query.CountAsync(cancellationToken);
        var items = await query.OrderByDescending(item => item.Feedback.CreatedAt).ThenByDescending(item => item.Feedback.Id)
            .Skip((page - 1) * size).Take(size).ToListAsync(cancellationToken);
        return (items.Select(item => new FeedbackEntry(item.Feedback, item.Username, item.Nickname)).ToList(), total);
    }
}
