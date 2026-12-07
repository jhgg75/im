using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

/// <summary>
/// 消息仓储接口
/// </summary>
public interface IMessageRepository : ISoftDeleteRepository<Message>
{
    Task<long> GetNextSequenceAsync(Guid conversationId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Message>> GetByConversationAsync(
        Guid conversationId, 
        long? beforeSequence = null,
        int count = 20, 
        CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Message>> GetByConversationAfterAsync(
        Guid conversationId, 
        long afterSequence,
        CancellationToken cancellationToken = default);
    Task<Message?> GetByConversationAndSequenceAsync(Guid conversationId, long sequence, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Message>> GetReplyTargetsAsync(
        Guid conversationId, Guid[] messageIds, CancellationToken cancellationToken = default);
    Task<MessageMediaSource?> GetMediaSourceAsync(
        Guid viewerId, Guid conversationId, Guid messageId, DateTime utcNow, CancellationToken cancellationToken = default);
    Task<MessageReadPosition?> GetLatestPresentedPositionAsync(Guid userId, Guid conversationId, long afterSequence,
        IReadOnlySet<Guid> messageIds, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Message>> GetUnreadByUserAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<int> GetUnreadCountAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<IReadOnlyDictionary<Guid, int>> GetUnreadCountsAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Message>> SearchInConversationAsync(Guid conversationId, string keyword, CancellationToken cancellationToken = default);
    Task<Message?> GetLastMessageAsync(Guid conversationId, CancellationToken cancellationToken = default);
}

public sealed record MessageReadPosition(Guid Id, long Sequence);
public sealed record MessageMediaSource(int Type, string Content);
