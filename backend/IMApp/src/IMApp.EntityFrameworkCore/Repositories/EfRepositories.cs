using Volo.Abp.Domain.Entities;
using Volo.Abp.EntityFrameworkCore;
using Volo.Abp.Domain.Repositories.EntityFrameworkCore;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Repositories;
using IMApp.Domain.ValueObjects;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Repositories;

public class Repository<T>(IDbContextProvider<IMAppDbContext> provider)
    : EfCoreRepository<IMAppDbContext, T, Guid>(provider), IRepository<T> where T : class, IEntity<Guid>
{
    public virtual async Task<T?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        return await entities.FindAsync([id], cancellationToken);
    }

    public virtual async Task<IReadOnlyList<T>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        return await entities.ToListAsync(cancellationToken);
    }

    public virtual async Task<T> AddAsync(T entity, CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        await entities.AddAsync(entity, cancellationToken);
        return entity;
    }

    public virtual async Task UpdateAsync(T entity, CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        entities.Update(entity);
    }

    public virtual async Task DeleteAsync(T entity, CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        entities.Remove(entity);
    }
}

public class SoftDeleteRepository<T> : Repository<T>, ISoftDeleteRepository<T> where T : class, IEntity<Guid>, ISoftDeletable
{
    public SoftDeleteRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public virtual async Task SoftDeleteAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        var entity = await GetByIdAsync(id, cancellationToken);
        if (entity == null)
        {
            return;
        }

        entity.IsDeleted = true;
        entity.DeletedAt = DateTime.UtcNow;
        entities.Update(entity);
    }

    public virtual async Task<IReadOnlyList<T>> GetAllIncludingDeletedAsync(CancellationToken cancellationToken = default)
    {
        var entities = await GetDbSetAsync();
        return await entities.IgnoreQueryFilters().ToListAsync(cancellationToken);
    }
}

public class UserRepository : SoftDeleteRepository<User>, IUserRepository
{
    public async Task<User?> GetByExternalIdIncludingDeletedAsync(string provider, long providerUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var users = db.Users.IgnoreQueryFilters();
        return Domain.Enums.ExternalLoginProvider.Normalize(provider) == Domain.Enums.ExternalLoginProvider.GitHub
            ? await users.SingleOrDefaultAsync(user => user.GitHubUserId == providerUserId, cancellationToken)
            : await users.SingleOrDefaultAsync(user => user.GiteeUserId == providerUserId, cancellationToken);
    }

    public async Task<DateTime?> GetMomentsSeenThroughAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.Where(user => user.Id == id && !user.IsDeleted)
            .Select(user => user.MomentsSeenThrough).SingleOrDefaultAsync(cancellationToken);
    }

    public async Task AdvanceMomentsSeenAsync(Guid id, DateTime publishedAt, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var user = await db.Users.AsNoTracking().SingleAsync(user => user.Id == id && !user.IsDeleted, cancellationToken);
        user.MarkMomentsSeen(publishedAt);
        var through = user.MomentsSeenThrough!.Value;
        // An older device acknowledgement must never overwrite a newer device's progress.
        await db.Users.Where(user => user.Id == id && !user.IsDeleted &&
            (user.MomentsSeenThrough == null || user.MomentsSeenThrough < through))
            .ExecuteUpdateAsync(setters => setters.SetProperty(user => user.MomentsSeenThrough, (DateTime?)through), cancellationToken);
    }

    public UserRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public override async Task<User?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, cancellationToken);
    }

    public async Task<UserSessionState?> GetSessionStateAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.Where(user => user.Id == id && !user.IsDeleted)
            .Select(user => new UserSessionState(user.SessionStamp, user.PermanentlySuspended, user.SuspendedUntil, user.PcSessionId, user.MobileSessionId))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<bool> RevokeClientSessionAsync(Guid id, string platform, Guid sessionId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var query = db.Users.Where(user => user.Id == id && !user.IsDeleted);
        var updated = Domain.Enums.ClientPlatform.Normalize(platform) == Domain.Enums.ClientPlatform.Pc
            ? await query.Where(user => user.PcSessionId == sessionId).ExecuteUpdateAsync(setters => setters
                .SetProperty(user => user.PcSessionId, (Guid?)null)
                .SetProperty(user => user.Status, user => user.MobileSessionId == null ? UserStatus.Offline : UserStatus.Online), cancellationToken)
            : await query.Where(user => user.MobileSessionId == sessionId).ExecuteUpdateAsync(setters => setters
                .SetProperty(user => user.MobileSessionId, (Guid?)null)
                .SetProperty(user => user.Status, user => user.PcSessionId == null ? UserStatus.Offline : UserStatus.Online), cancellationToken);
        return updated > 0;
    }

    public async Task<User?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.FirstOrDefaultAsync(x => x.Username == username && !x.IsDeleted, cancellationToken);
    }

    public async Task<User?> GetByPhoneNumberAsync(PhoneNumber phoneNumber, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.FirstOrDefaultAsync(x => x.PhoneNumber == phoneNumber && !x.IsDeleted, cancellationToken);
    }

    public async Task<bool> ExistsByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.AnyAsync(x => x.Username == username && !x.IsDeleted, cancellationToken);
    }

    public async Task<bool> ExistsByPhoneNumberAsync(PhoneNumber phoneNumber, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users.AnyAsync(x => x.PhoneNumber == phoneNumber && !x.IsDeleted, cancellationToken);
    }

    public async Task<IReadOnlyList<User>> SearchByKeywordAsync(string keyword, int maxResults = 20, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Users
            .Where(x => !x.IsDeleted &&
                        (x.Username.Contains(keyword) ||
                         (x.Nickname != null && x.Nickname.Contains(keyword)) ||
                         (x.Email != null && x.Email.Contains(keyword))))
            .OrderBy(x => x.Username)
            .Take(maxResults)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<User>> GetByIdsAsync(IEnumerable<Guid> ids, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var idSet = ids.ToHashSet();
        return await db.Users.Where(x => idSet.Contains(x.Id) && !x.IsDeleted).ToListAsync(cancellationToken);
    }
}

public class ContactRepository : SoftDeleteRepository<Contact>, IContactRepository
{
    public ContactRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public override async Task<Contact?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Contacts
            .Include(x => x.ContactUser)
            .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, cancellationToken);
    }

    public async Task<Contact?> GetByUserAndContactIdAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Contacts
            .Include(x => x.ContactUser)
            .FirstOrDefaultAsync(x => x.UserId == userId && x.ContactUserId == contactUserId && !x.IsDeleted, cancellationToken);
    }

    public async Task<IReadOnlyList<Contact>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Contacts
            .Include(x => x.ContactUser)
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Contact>> GetBlockedContactsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Contacts
            .Include(x => x.ContactUser)
            .Where(x => x.UserId == userId && x.IsBlocked && !x.IsDeleted)
            .ToListAsync(cancellationToken);
    }

    public async Task<bool> IsContactAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Contacts.AnyAsync(x => x.UserId == userId && x.ContactUserId == contactUserId && !x.IsDeleted, cancellationToken);
    }

    public async Task<bool> IsBlockedAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Contacts.AnyAsync(x => x.UserId == userId && x.ContactUserId == contactUserId && x.IsBlocked && !x.IsDeleted, cancellationToken);
    }
}

public class FriendRequestRepository : Repository<FriendRequest>, IFriendRequestRepository
{
    public FriendRequestRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public override async Task<FriendRequest?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .FirstOrDefaultAsync(x => x.Id == id, cancellationToken);
    }

    public async Task<FriendRequest?> GetPendingRequestAsync(Guid senderId, Guid receiverId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .FirstOrDefaultAsync(x => x.SenderId == senderId && x.ReceiverId == receiverId && x.Status == Domain.Enums.FriendRequestStatus.Pending, cancellationToken);
    }

    public async Task<IReadOnlyList<FriendRequest>> GetByReceiverIdAsync(Guid receiverId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .Where(x => x.ReceiverId == receiverId)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<FriendRequest>> GetBySenderIdAsync(Guid senderId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .Where(x => x.SenderId == senderId)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<FriendRequest>> GetByStatusAsync(Guid userId, Domain.Enums.FriendRequestStatus status, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .Where(x => (x.SenderId == userId || x.ReceiverId == userId) && x.Status == status)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetPendingCountAsync(Guid receiverId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests.CountAsync(x => x.ReceiverId == receiverId && x.Status == Domain.Enums.FriendRequestStatus.Pending, cancellationToken);
    }

    public async Task<bool> HasPendingRequestAsync(Guid senderId, Guid receiverId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.FriendRequests.AnyAsync(x => x.SenderId == senderId && x.ReceiverId == receiverId && x.Status == Domain.Enums.FriendRequestStatus.Pending, cancellationToken);
    }
}

public class ConversationRepository : SoftDeleteRepository<Conversation>, IConversationRepository
{
    public async Task<IReadOnlyList<Conversation>> GetGroupsByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations.AsNoTracking().Where(conversation => !conversation.IsDeleted &&
                conversation.Type == Domain.Enums.ConversationType.Group &&
                conversation.Members.Any(member => member.UserId == userId && !member.IsDeleted))
            .OrderByDescending(conversation => conversation.CreatedAt).ThenBy(conversation => conversation.Id)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> CountCommonGroupsAsync(Guid userId, Guid otherUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations.CountAsync(conversation =>
            !conversation.IsDeleted && conversation.Type == Domain.Enums.ConversationType.Group &&
            conversation.Members.Any(member => !member.IsDeleted && member.UserId == userId) &&
            conversation.Members.Any(member => !member.IsDeleted && member.UserId == otherUserId), cancellationToken);
    }

    public ConversationRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public override async Task<Conversation?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, cancellationToken);
    }

    public async Task<Conversation?> GetWithMembersAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations
            .Include(x => x.Members.Where(m => !m.IsDeleted))
            .ThenInclude(x => x.User)
            .FirstOrDefaultAsync(x => x.Id == conversationId && !x.IsDeleted, cancellationToken);
    }

    public async Task<Conversation?> GetDissolvedWithMembersAsync(Guid conversationId, Guid noticeId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations.Include(conversation => conversation.Members.Where(member => !member.IsDeleted))
            .FirstOrDefaultAsync(conversation => conversation.Id == conversationId && conversation.IsDeleted &&
                conversation.Type == Domain.Enums.ConversationType.Group && conversation.LastMessageId == noticeId, cancellationToken);
    }

    public async Task<IReadOnlyDictionary<Guid, List<ConversationAvatarMember>>> GetGroupAvatarMembersAsync(
        IEnumerable<Guid> conversationIds, CancellationToken cancellationToken = default)
    {
        var ids = conversationIds.Distinct().ToArray();
        if (ids.Length == 0)
        {
            return new Dictionary<Guid, List<ConversationAvatarMember>>();
        }

        var db = await GetDbContextAsync();
        // EF's correlated Take projection emits APPLY, which SQLite cannot execute.
        // ROW_NUMBER is supported by both configured providers; values remain EF parameters.
        var placeholders = string.Join(", ", Enumerable.Range(0, ids.Length).Select(index => "{" + index + "}"));
        var sql = "SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY [ConversationId] ORDER BY [CreatedAt], [UserId]) AS [AvatarRank] " +
            "FROM [ConversationMembers] WHERE [IsDeleted] = 0 AND [ConversationId] IN (" + placeholders +
            ")) AS [AvatarMembers] WHERE [AvatarRank] <= 9";
        var members = await db.ConversationMembers.FromSqlRaw(sql, ids.Cast<object>().ToArray()).AsNoTracking()
            .Where(m => !m.Conversation.IsDeleted && m.Conversation.Type == Domain.Enums.ConversationType.Group)
            .OrderBy(m => m.CreatedAt).ThenBy(m => m.UserId)
            .Select(m => new { m.ConversationId, m.UserId, DisplayName = m.User.Nickname ?? m.User.Username, m.User.Avatar })
            .ToListAsync(cancellationToken);
        return members.GroupBy(m => m.ConversationId).ToDictionary(group => group.Key,
            group => group.Select(m => new ConversationAvatarMember(m.UserId, m.DisplayName, m.Avatar)).ToList());
    }

    public async Task<Conversation?> GetWithMessagesAsync(Guid conversationId, int messageCount = 20, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations
            .Include(x => x.Messages.Where(m => !m.IsDeleted).OrderByDescending(m => m.CreatedAt).Take(messageCount))
            .FirstOrDefaultAsync(x => x.Id == conversationId && !x.IsDeleted, cancellationToken);
    }

    public async Task<Conversation?> GetPrivateConversationAsync(Guid userId1, Guid userId2, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations
            .Include(x => x.Members.Where(m => !m.IsDeleted))
            .Where(x => !x.IsDeleted && x.Type == Domain.Enums.ConversationType.Private)
            .FirstOrDefaultAsync(x =>
                x.Members.Count(m => !m.IsDeleted) == (userId1 == userId2 ? 1 : 2) &&
                x.Members.Any(m => m.UserId == userId1 && !m.IsDeleted) &&
                x.Members.Any(m => m.UserId == userId2 && !m.IsDeleted), cancellationToken);
    }

    public async Task<IReadOnlyList<Conversation>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations
            .Where(x => !x.IsDeleted && x.Members.Any(m => m.UserId == userId && !m.IsDeleted))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Conversation>> GetByCreatorIdAsync(Guid creatorId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Conversations.Where(x => x.CreatorId == creatorId && !x.IsDeleted).ToListAsync(cancellationToken);
    }

    public async Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.ConversationMembers.AnyAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted && !x.Conversation.IsDeleted, cancellationToken);
    }

    public async Task<ConversationMember?> GetMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.ConversationMembers.FirstOrDefaultAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted && !x.Conversation.IsDeleted, cancellationToken);
    }

    public async Task<ConversationMember?> GetMemberIncludingDeletedAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.ConversationMembers
            .IgnoreQueryFilters()
            .FirstOrDefaultAsync(x => x.ConversationId == conversationId && x.UserId == userId, cancellationToken);
    }

    public async Task<ConversationReadPosition> AdvanceReadProgressAsync(Guid conversationId, Guid userId,
        long lastReadSequence, Guid? lastReadMessageId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var now = DateTime.UtcNow;
        // Conditional updates preserve the domain's monotonic read progress across concurrent devices.
        await db.ConversationMembers.Where(x => x.ConversationId == conversationId && x.UserId == userId &&
                !x.IsDeleted && x.LastReadSequence <= lastReadSequence)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.LastReadSequence, lastReadSequence)
                .SetProperty(x => x.LastReadMessageId, lastReadMessageId)
                .SetProperty(x => x.LastReadTime, now)
                .SetProperty(x => x.UpdatedAt, now), cancellationToken);
        await db.UserConversationSummaries.Where(x => x.ConversationId == conversationId && x.UserId == userId &&
                !x.IsDeleted && x.LastReadSequence <= lastReadSequence)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.LastReadSequence, lastReadSequence)
                .SetProperty(x => x.LastReadMessageId, lastReadMessageId)
                .SetProperty(x => x.LastReadTime, now)
                .SetProperty(x => x.UpdatedAt, now)
                .SetProperty(x => x.UnreadCount, x => x.LastMessageSequence <= lastReadSequence ? 0 :
                    x.LastMessageSequence - lastReadSequence > int.MaxValue ? int.MaxValue : (int)(x.LastMessageSequence - lastReadSequence)), cancellationToken);
        var state = await (from member in db.ConversationMembers.AsNoTracking()
                           where member.ConversationId == conversationId && member.UserId == userId && !member.IsDeleted
                           join summary in db.UserConversationSummaries.AsNoTracking().Where(x => x.UserId == userId && !x.IsDeleted)
                               on member.ConversationId equals summary.ConversationId into summaries
                           from summary in summaries.DefaultIfEmpty()
                           select new ConversationReadPosition(member.LastReadSequence, member.LastReadMessageId,
                               member.Conversation.LastMessageSequence, summary == null ? 0 : summary.UnreadCount))
            .SingleAsync(cancellationToken);
        return state;
    }

    public async Task UpsertMemberAsync(
        Guid conversationId,
        Guid userId,
        Domain.Enums.MemberRole role,
        Guid? inviterId,
        long joinedBySequence,
        Guid? lastReadMessageId,
        DateTime now,
        CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        Task<int> UpdateExistingAsync()
        {
            return db.ConversationMembers
                .IgnoreQueryFilters()
                .Where(x => x.ConversationId == conversationId && x.UserId == userId && x.IsDeleted)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.Role, role)
                    .SetProperty(x => x.InviterId, inviterId)
                    .SetProperty(x => x.NicknameInGroup, (string?)null)
                    .SetProperty(x => x.JoinedBySequence, joinedBySequence)
                    .SetProperty(x => x.LastReadSequence, joinedBySequence)
                    .SetProperty(x => x.LastReadMessageId, lastReadMessageId)
                    .SetProperty(x => x.LastReadTime, now)
                    .SetProperty(x => x.IsMuted, false)
                    .SetProperty(x => x.IsSpeechRestricted, false)
                    .SetProperty(x => x.IsPinned, false)
                    .SetProperty(x => x.IsDeleted, false)
                    .SetProperty(x => x.DeletedAt, (DateTime?)null)
                    .SetProperty(x => x.UpdatedAt, now), cancellationToken);
        }

        var updated = await UpdateExistingAsync();

        if (updated > 0)
        {
            return;
        }

        try
        {
            await db.Database.ExecuteSqlInterpolatedAsync($@"
                INSERT INTO ConversationMembers
                    (Id, ConversationId, UserId, Role, JoinedBySequence, LastReadSequence, LastReadMessageId, LastReadTime, IsMuted, IsSpeechRestricted, IsPinned, InviterId, CreatedAt, UpdatedAt, IsDeleted)
                VALUES
                    ({Guid.NewGuid()}, {conversationId}, {userId}, {(int)role}, {joinedBySequence}, {joinedBySequence}, {lastReadMessageId}, {now}, {false}, {false}, {false}, {inviterId}, {now}, {now}, {false})", cancellationToken);
        }
        catch (System.Data.Common.DbException)
        {
            if (await UpdateExistingAsync() == 0 && !await db.ConversationMembers.AnyAsync(
                x => x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted, cancellationToken))
            {
                throw;
            }
        }
    }

    public async Task RefreshActiveMemberCountAsync(Guid conversationId, DateTime now, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var activeCount = await db.ConversationMembers
            .IgnoreQueryFilters()
            .CountAsync(x => x.ConversationId == conversationId && !x.IsDeleted, cancellationToken);

        await db.Conversations
            .Where(x => x.Id == conversationId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.ActiveMemberCount, activeCount)
                .SetProperty(x => x.UpdatedAt, now), cancellationToken);
    }
}

public class MessageRepository : SoftDeleteRepository<Message>, IMessageRepository
{
    public MessageRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public async Task<long> GetNextSequenceAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var maxSequence = await db.Messages
            .Where(x => x.ConversationId == conversationId)
            .MaxAsync(x => (long?)x.Sequence, cancellationToken);

        var allocated = await db.Conversations.IgnoreQueryFilters().Where(conversation => conversation.Id == conversationId)
            .Select(conversation => conversation.LastMessageSequence).SingleAsync(cancellationToken);
        return Math.Max(maxSequence ?? 0, allocated) + 1;
    }

    public async Task<IReadOnlyList<Message>> GetByConversationAsync(Guid conversationId, long? beforeSequence = null, int count = 20, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var query = db.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted);

        if (beforeSequence.HasValue)
        {
            query = query.Where(x => x.Sequence < beforeSequence.Value);
        }

        return await query
            .OrderByDescending(x => x.Sequence)
            .Take(count)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Message>> GetByConversationAfterAsync(Guid conversationId, long afterSequence, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted && x.Sequence > afterSequence)
            .OrderBy(x => x.Sequence)
            .ToListAsync(cancellationToken);
    }

    public async Task<Message?> GetByConversationAndSequenceAsync(Guid conversationId, long sequence, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Messages
            .Include(x => x.Sender)
            .FirstOrDefaultAsync(x => x.ConversationId == conversationId && x.Sequence == sequence && !x.IsDeleted, cancellationToken);
    }

    public async Task<IReadOnlyList<Message>> GetReplyTargetsAsync(
        Guid conversationId, Guid[] messageIds, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Messages.AsNoTracking()
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted && messageIds.Contains(x.Id))
            .ToListAsync(cancellationToken);
    }

    public async Task<MessageMediaSource?> GetMediaSourceAsync(
        Guid viewerId, Guid conversationId, Guid messageId, DateTime utcNow, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Messages
            .Where(message => message.Id == messageId && message.ConversationId == conversationId &&
                !message.IsDeleted && message.RecalledAt == null && !message.Conversation.IsDeleted &&
                message.Conversation.Members.Any(member => member.UserId == viewerId && !member.IsDeleted) &&
                db.Users.Any(user => user.Id == viewerId && !user.IsDeleted && !user.PermanentlySuspended &&
                    (user.SuspendedUntil == null || user.SuspendedUntil <= utcNow)))
            .Select(message => new MessageMediaSource((int)message.Type, message.Content))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<MessageReadPosition?> GetLatestPresentedPositionAsync(Guid userId, Guid conversationId, long afterSequence,
        IReadOnlySet<Guid> messageIds, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var ids = messageIds.ToArray();
        var query = db.Messages.Where(x => x.ConversationId == conversationId &&
            !x.IsDeleted && !x.Conversation.IsDeleted && x.Sequence > afterSequence && ids.Contains(x.Id) &&
            x.Conversation.Members.Any(member => member.UserId == userId && !member.IsDeleted));

        return await query.OrderByDescending(x => x.Sequence)
            .Select(x => new MessageReadPosition(x.Id, x.Sequence))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Message>> GetUnreadByUserAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var member = await db.ConversationMembers.FirstOrDefaultAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted, cancellationToken);

        var afterSequence = member?.LastReadSequence ?? 0;

        return await db.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted && x.SenderId != userId && x.Sequence > afterSequence)
            .OrderBy(x => x.Sequence)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetUnreadCountAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var member = await db.ConversationMembers.FirstOrDefaultAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted, cancellationToken);

        var afterSequence = member?.LastReadSequence ?? 0;

        return await db.Messages.CountAsync(x =>
            x.ConversationId == conversationId && !x.IsDeleted && x.SenderId != userId && x.Sequence > afterSequence, cancellationToken);
    }

    public async Task<IReadOnlyDictionary<Guid, int>> GetUnreadCountsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await (from message in db.Messages
                      join member in db.ConversationMembers on message.ConversationId equals member.ConversationId
                      where member.UserId == userId && !member.IsDeleted && !member.Conversation.IsDeleted &&
                          !message.IsDeleted && message.SenderId != userId && message.Sequence > member.LastReadSequence
                      group message by message.ConversationId into conversation
                      select new { Id = conversation.Key, Count = conversation.Count() })
            .ToDictionaryAsync(item => item.Id, item => item.Count, cancellationToken);
    }

    public async Task<IReadOnlyList<Message>> SearchInConversationAsync(Guid conversationId, string keyword, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        const int batchSize = 256;
        const int resultLimit = 50;
        var comparison = db.Database.IsSqlServer() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        var query = db.Messages.AsNoTracking()
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted);
        var ids = new List<Guid>(resultLimit);
        long beforeSequence = long.MaxValue;
        while (ids.Count < resultLimit)
        {
            var batch = await query.Where(x => x.Sequence < beforeSequence)
                .OrderByDescending(x => x.Sequence)
                .Select(x => new { x.Id, x.Sequence, x.Content })
                .Take(batchSize)
                .ToListAsync(cancellationToken);

            ids.AddRange(batch.Where(x => x.Content.Contains(keyword, comparison))
                .Take(resultLimit - ids.Count)
                .Select(x => x.Id));
            if (batch.Count < batchSize)
            {
                break;
            }

            beforeSequence = batch[^1].Sequence;
        }

        return await query.Where(x => ids.Contains(x.Id))
            .Include(x => x.Sender)
            .OrderByDescending(x => x.Sequence)
            .ToListAsync(cancellationToken);
    }

    public async Task<Message?> GetLastMessageAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted)
            .OrderByDescending(x => x.Sequence)
            .FirstOrDefaultAsync(cancellationToken);
    }
}

public class UserConversationSummaryRepository : Repository<UserConversationSummary>, IUserConversationSummaryRepository
{
    private static IQueryable<UserConversationSummary> DissolutionNotices(IMAppDbContext db, Guid userId)
    {
        return db.UserConversationSummaries.Where(summary => summary.UserId == userId && !summary.IsDeleted &&
            summary.ConversationType == Domain.Enums.ConversationType.Group &&
            summary.LastMessageType == Domain.Enums.MessageType.System &&
            summary.LastMessageId.HasValue && summary.LastMessageTime.HasValue && summary.LastMessageContent != null &&
            !db.ChatRetentionPolicies.Any(policy => policy.PurgedBeforeUtc != null && summary.LastMessageTime < policy.PurgedBeforeUtc) &&
            summary.LastMessageSenderId.HasValue && (summary.LastMessageSenderId == summary.Conversation.CreatorId ||
                summary.LastMessageSenderId == summary.Conversation.DissolvedByAdministratorId) &&
            summary.Conversation.IsDeleted && summary.LastMessageId == summary.Conversation.LastMessageId &&
            summary.Conversation.Members.Any(member => member.UserId == userId && !member.IsDeleted));
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetDissolutionNoticesAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await DissolutionNotices(await GetDbContextAsync(), userId).Include(summary => summary.Conversation).ToListAsync(cancellationToken);
    }

    public async Task<UserConversationSummary?> GetDissolutionNoticeAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        return await DissolutionNotices(await GetDbContextAsync(), userId)
            .Include(summary => summary.Conversation)
            .SingleOrDefaultAsync(summary => summary.ConversationId == conversationId, cancellationToken);
    }

    public UserConversationSummaryRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public async Task<UserConversationSummary?> GetByUserAndConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries
            .FirstOrDefaultAsync(x => x.UserId == userId && x.ConversationId == conversationId, cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetAllForConversationAsync(
        Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries.Where(x => x.ConversationId == conversationId)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetByConversationIdAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries.Where(x => x.UserId == userId && !x.IsDeleted).ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetByUserIdOrderedAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .OrderByDescending(x => x.IsPinned)
            .ThenByDescending(x => x.LastMessageTime)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetPinnedByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries
            .Where(x => x.UserId == userId && x.IsPinned && !x.IsDeleted)
            .OrderByDescending(x => x.LastMessageTime)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetTotalUnreadCountAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .SumAsync(x => x.UnreadCount, cancellationToken);
    }

    public async Task<bool> ExistsAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.UserConversationSummaries.AnyAsync(x => x.UserId == userId && x.ConversationId == conversationId, cancellationToken);
    }

    public async Task UpdateLastMessageAsync(Guid userId, Guid conversationId, Message message, CancellationToken cancellationToken = default)
    {
        var summary = await GetByUserAndConversationAsync(userId, conversationId, cancellationToken);
        summary?.UpdateLastMessage(message);
    }

    public async Task RefreshUnreadAsync(Guid userId, Guid conversationId, long latestSequence, CancellationToken cancellationToken = default)
    {
        var summary = await GetByUserAndConversationAsync(userId, conversationId, cancellationToken);
        summary?.IncreaseUnreadTo(latestSequence);
    }

    public async Task MarkReadAsync(Guid userId, Guid conversationId, long lastReadSequence, Guid? lastReadMessageId, CancellationToken cancellationToken = default)
    {
        var summary = await GetByUserAndConversationAsync(userId, conversationId, cancellationToken);
        summary?.UpdateReadProgress(lastReadSequence, lastReadMessageId);
    }

    public async Task UpsertVisibleAsync(
        Guid userId,
        Guid conversationId,
        string? title,
        string? avatar,
        Domain.Enums.ConversationType type,
        long lastReadSequence,
        Guid? lastReadMessageId,
        DateTime now,
        CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        Task<int> UpdateExistingAsync()
        {
            return db.UserConversationSummaries
                .Where(x => x.UserId == userId && x.ConversationId == conversationId)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.ConversationTitle, title)
                    .SetProperty(x => x.ConversationAvatar, avatar)
                    .SetProperty(x => x.ConversationType, type)
                    .SetProperty(x => x.UnreadCount, 0)
                    .SetProperty(x => x.LastReadSequence, lastReadSequence)
                    .SetProperty(x => x.LastReadMessageId, lastReadMessageId)
                    .SetProperty(x => x.LastReadTime, now)
                    .SetProperty(x => x.IsDeleted, false)
                    .SetProperty(x => x.DeletedAt, (DateTime?)null)
                    .SetProperty(x => x.UpdatedAt, now), cancellationToken);
        }

        var updated = await UpdateExistingAsync();

        if (updated > 0)
        {
            return;
        }

        try
        {
            await db.Database.ExecuteSqlInterpolatedAsync($@"
                INSERT INTO UserConversationSummaries
                    (Id, UserId, ConversationId, ConversationTitle, ConversationAvatar, ConversationType, LastMessageSequence, UnreadCount, IsMuted, IsPinned, LastReadSequence, LastReadMessageId, LastReadTime, CreatedAt, UpdatedAt, IsDeleted)
                VALUES
                    ({Guid.NewGuid()}, {userId}, {conversationId}, {title}, {avatar}, {(int)type}, {lastReadSequence}, {0}, {false}, {false}, {lastReadSequence}, {lastReadMessageId}, {now}, {now}, {now}, {false})", cancellationToken);
        }
        catch (System.Data.Common.DbException)
        {
            if (await UpdateExistingAsync() == 0) throw;
        }
    }
}

public class MomentRepository : SoftDeleteRepository<Moment>, IMomentRepository
{
    private static IQueryable<Moment> VisibleMoments(IMAppDbContext db, Guid viewerId)
    {
        return db.Moments.Where(moment => !moment.IsDeleted && !moment.User.IsDeleted &&
            (moment.UserId == viewerId ||
                (db.Contacts.Any(contact => contact.UserId == viewerId && contact.ContactUserId == moment.UserId && !contact.IsDeleted && !contact.IsBlocked) &&
                 db.Contacts.Any(contact => contact.UserId == moment.UserId && contact.ContactUserId == viewerId && !contact.IsDeleted && !contact.IsBlocked) &&
                 (moment.Visibility == MomentVisibility.Friends ||
                  (moment.Visibility == MomentVisibility.SelectedFriends && moment.Recipients.Any(recipient => !recipient.IsMention && recipient.UserId == viewerId)) ||
                  (moment.Visibility == MomentVisibility.ExcludedFriends && !moment.Recipients.Any(recipient => !recipient.IsMention && recipient.UserId == viewerId))))));
    }

    private static IQueryable<Moment> FriendMoments(IMAppDbContext db, Guid viewerId)
    {
        return VisibleMoments(db, viewerId).AsNoTracking().Where(moment => moment.UserId != viewerId);
    }

    private static IQueryable<Contact> PublishContacts(IMAppDbContext db, Guid authorId)
    {
        return db.Contacts.Where(contact => contact.UserId == authorId && !contact.IsDeleted && !contact.IsBlocked &&
            contact.ContactUserId != authorId && !contact.ContactUser.IsDeleted &&
            db.Contacts.Any(reverse => reverse.UserId == contact.ContactUserId && reverse.ContactUserId == authorId && !reverse.IsDeleted && !reverse.IsBlocked));
    }

    public async Task<IReadOnlyList<Contact>> SearchPublishContactsAsync(Guid authorId, string keyword, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 50);
        return await PublishContacts(db, authorId).AsNoTracking().Include(contact => contact.ContactUser)
            .Where(contact => keyword == "" || (contact.Alias != null && contact.Alias.Contains(keyword)) ||
                contact.ContactUser.Username.Contains(keyword) || (contact.ContactUser.Nickname != null && contact.ContactUser.Nickname.Contains(keyword)))
            .OrderBy(contact => contact.Alias ?? contact.ContactUser.Nickname ?? contact.ContactUser.Username).ThenBy(contact => contact.Id)
            .Skip((int)Math.Min((long)(page - 1) * pageSize, int.MaxValue)).Take(pageSize + 1).ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Guid>> GetEligiblePublishContactIdsAsync(Guid authorId, IReadOnlyCollection<Guid> candidateIds, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await PublishContacts(db, authorId).Where(contact => candidateIds.Contains(contact.ContactUserId))
            .Select(contact => contact.ContactUserId).Distinct().ToListAsync(cancellationToken);
    }

    public async Task<Moment?> GetLatestFriendMomentAsync(Guid viewerId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await FriendMoments(db, viewerId).OrderByDescending(moment => moment.CreatedAt).ThenByDescending(moment => moment.Id)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<DateTime?> GetLatestOwnMomentPublishedAtAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Moments.Where(moment => moment.UserId == userId && !moment.IsDeleted)
            .Select(moment => (DateTime?)moment.CreatedAt).MaxAsync(cancellationToken);
    }

    public async Task<Moment?> GetVisibleFriendMomentAsync(Guid viewerId, Guid momentId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await FriendMoments(db, viewerId).SingleOrDefaultAsync(moment => moment.Id == momentId, cancellationToken);
    }

    public async Task<IReadOnlyList<Guid>> GetFeedViewerIdsAsync(Guid authorId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await PublishContacts(db, authorId)
            .Select(contact => contact.ContactUserId).Distinct().ToListAsync(cancellationToken);
    }

    public MomentRepository(IDbContextProvider<IMAppDbContext> provider) : base(provider)
    {
    }

    public Task<IReadOnlyList<Moment>> GetTimelineAsync(Guid currentUserId, IEnumerable<Guid> visibleUserIds, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        return GetTimelineAsync(currentUserId, visibleUserIds, page, pageSize, null, cancellationToken);
    }

    public async Task<IReadOnlyList<Moment>> GetTimelineAsync(Guid currentUserId, IEnumerable<Guid> visibleUserIds, int page, int pageSize, Guid? userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        var visibleIdSet = visibleUserIds.Append(currentUserId).ToHashSet();
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 50);

        return await VisibleMoments(db, currentUserId)
            .AsSplitQuery()
            .Include(x => x.User)
            .Include(x => x.Recipients)
            .Include(x => x.Likes)
            .ThenInclude(x => x.User)
            .Include(x => x.Comments.OrderBy(c => c.CreatedAt))
            .ThenInclude(x => x.User)
            .Include(x => x.Comments)
            .ThenInclude(x => x.ReplyToComment)
            .ThenInclude(x => x!.User)
            .Where(x => visibleIdSet.Contains(x.UserId))
            .Where(x => !userId.HasValue || x.UserId == userId.Value)
            .OrderByDescending(x => x.CreatedAt)
            .ThenByDescending(x => x.Id)
            .Skip((int)Math.Min((long)(page - 1) * pageSize, int.MaxValue))
            .Take(pageSize)
            .ToListAsync(cancellationToken);
    }

    public async Task<Moment?> GetDetailAsync(Guid momentId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.Moments
            .AsSplitQuery()
            .Include(x => x.User)
            .Include(x => x.Recipients)
            .Include(x => x.Likes)
            .ThenInclude(x => x.User)
            .Include(x => x.Comments.OrderBy(c => c.CreatedAt))
            .ThenInclude(x => x.User)
            .Include(x => x.Comments)
            .ThenInclude(x => x.ReplyToComment)
            .ThenInclude(x => x!.User)
            .FirstOrDefaultAsync(x => x.Id == momentId && !x.IsDeleted, cancellationToken);
    }

    public async Task<MomentImageSource?> GetImageSourceAsync(Guid viewerId, Guid momentId, DateTime utcNow, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await VisibleMoments(db, viewerId)
            .Where(moment => moment.Id == momentId &&
                db.Users.Any(user => user.Id == viewerId && !user.IsDeleted && !user.PermanentlySuspended &&
                    (user.SuspendedUntil == null || user.SuspendedUntil <= utcNow)))
            .Select(moment => new MomentImageSource(moment.UserId, moment.ImagesJson))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<MomentLike?> GetLikeAsync(Guid momentId, Guid userId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await db.MomentLikes.FirstOrDefaultAsync(x => x.MomentId == momentId && x.UserId == userId, cancellationToken);
    }

    public async Task AddLikeAsync(MomentLike like, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        await db.MomentLikes.AddAsync(like, cancellationToken);
    }

    public async Task RemoveLikeAsync(MomentLike like, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        db.MomentLikes.Remove(like);
    }

    public async Task AddCommentAsync(MomentComment comment, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        await db.MomentComments.AddAsync(comment, cancellationToken);
    }

    public async Task AddNotificationAsync(MomentNotification notification, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        await db.MomentNotifications.AddAsync(notification, cancellationToken);
    }

    public Task<IReadOnlyList<MomentNotification>> GetNotificationsAsync(Guid ownerUserId, int count, CancellationToken cancellationToken = default)
    {
        return GetNotificationPageAsync(ownerUserId, 1, count, cancellationToken);
    }

    public async Task<IReadOnlyList<MomentNotification>> GetNotificationPageAsync(Guid ownerUserId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 50);
        return await VisibleMomentNotifications(db, ownerUserId)
            .Include(x => x.ActorUser)
            .Include(x => x.Moment)
            .Include(x => x.Comment)
            .ThenInclude(x => x!.ReplyToComment)
            .ThenInclude(x => x!.User)
            .OrderByDescending(x => x.CreatedAt)
            .ThenByDescending(x => x.Id)
            .Skip((int)Math.Min((long)(page - 1) * pageSize, int.MaxValue))
            .Take(pageSize)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetUnreadNotificationCountAsync(Guid ownerUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        return await VisibleMomentNotifications(db, ownerUserId).CountAsync(x => !x.IsRead, cancellationToken);
    }

    public async Task MarkNotificationsReadAsync(Guid ownerUserId, CancellationToken cancellationToken = default)
    {
        var db = await GetDbContextAsync();
        await db.MomentNotifications
            .Where(x => x.OwnerUserId == ownerUserId && !x.IsRead)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.IsRead, true)
                .SetProperty(x => x.ReadAt, DateTime.UtcNow), cancellationToken);
    }

    private static IQueryable<MomentNotification> VisibleMomentNotifications(IMAppDbContext db, Guid ownerUserId)
    {
        var visible = VisibleMoments(db, ownerUserId);
        return db.MomentNotifications.Where(notification => notification.OwnerUserId == ownerUserId &&
            visible.Any(moment => moment.Id == notification.MomentId));
    }
}
