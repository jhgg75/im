using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

/// <summary>
/// 会话仓储接口
/// </summary>
public interface IConversationRepository : ISoftDeleteRepository<Conversation>
{
    Task<ConversationReadPosition> AdvanceReadProgressAsync(Guid conversationId, Guid userId, long lastReadSequence, Guid? lastReadMessageId, CancellationToken cancellationToken = default);
    Task<IReadOnlyDictionary<Guid, List<ConversationAvatarMember>>> GetGroupAvatarMembersAsync(IEnumerable<Guid> conversationIds, CancellationToken cancellationToken = default);
    Task<int> CountCommonGroupsAsync(Guid userId, Guid otherUserId, CancellationToken cancellationToken = default);
    Task<Conversation?> GetWithMembersAsync(Guid conversationId, CancellationToken cancellationToken = default);
    Task<Conversation?> GetDissolvedWithMembersAsync(Guid conversationId, Guid noticeId, CancellationToken cancellationToken = default);
    Task<Conversation?> GetWithMessagesAsync(Guid conversationId, int messageCount = 20, CancellationToken cancellationToken = default);
    Task<Conversation?> GetPrivateConversationAsync(Guid userId1, Guid userId2, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Conversation>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Conversation>> GetGroupsByUserIdAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Conversation>> GetByCreatorIdAsync(Guid creatorId, CancellationToken cancellationToken = default);
    Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default);
    Task<ConversationMember?> GetMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default);
    Task<ConversationMember?> GetMemberIncludingDeletedAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default);
    Task UpsertMemberAsync(Guid conversationId, Guid userId, Domain.Enums.MemberRole role, Guid? inviterId, long joinedBySequence, Guid? lastReadMessageId, DateTime now, CancellationToken cancellationToken = default);
    Task RefreshActiveMemberCountAsync(Guid conversationId, DateTime now, CancellationToken cancellationToken = default);
}
