using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

/// <summary>
/// 用户会话摘要仓储接口 - 用于优化会话列表查询
/// </summary>
public interface IUserConversationSummaryRepository : IRepository<UserConversationSummary>
{
    Task<IReadOnlyList<UserConversationSummary>> GetDissolutionNoticesAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<UserConversationSummary?> GetDissolutionNoticeAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<UserConversationSummary?> GetByUserAndConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<UserConversationSummary>> GetAllForConversationAsync(Guid conversationId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<UserConversationSummary>> GetByConversationIdAsync(Guid conversationId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<UserConversationSummary>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<UserConversationSummary>> GetByUserIdOrderedAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<UserConversationSummary>> GetPinnedByUserIdAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<int> GetTotalUnreadCountAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<bool> ExistsAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task UpdateLastMessageAsync(Guid userId, Guid conversationId, Message message, CancellationToken cancellationToken = default);
    Task RefreshUnreadAsync(Guid userId, Guid conversationId, long latestSequence, CancellationToken cancellationToken = default);
    Task MarkReadAsync(Guid userId, Guid conversationId, long lastReadSequence, Guid? lastReadMessageId, CancellationToken cancellationToken = default);
    Task UpsertVisibleAsync(Guid userId, Guid conversationId, string? title, string? avatar, Domain.Enums.ConversationType type, long lastReadSequence, Guid? lastReadMessageId, DateTime now, CancellationToken cancellationToken = default);
}
