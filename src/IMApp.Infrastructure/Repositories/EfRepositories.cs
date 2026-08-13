using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using IMApp.Domain.ValueObjects;
using IMApp.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace IMApp.Infrastructure.Repositories;

public class EfUnitOfWork : IUnitOfWork
{
    private readonly IMAppDbContext _context;
    private IDbContextTransactionWrapper? _transaction;

    public EfUnitOfWork(IMAppDbContext context)
    {
        _context = context;
    }

    public async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        return await _context.SaveChangesAsync(cancellationToken);
    }

    public async Task BeginTransactionAsync(CancellationToken cancellationToken = default)
    {
        if (_context.Database.CurrentTransaction != null)
        {
            return;
        }

        var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
        _transaction = new DbContextTransactionWrapper(transaction);
    }

    public async Task CommitTransactionAsync(CancellationToken cancellationToken = default)
    {
        if (_transaction == null)
        {
            return;
        }

        await _transaction.CommitAsync(cancellationToken);
        await _transaction.DisposeAsync();
        _transaction = null;
    }

    public async Task RollbackTransactionAsync(CancellationToken cancellationToken = default)
    {
        if (_transaction == null)
        {
            return;
        }

        await _transaction.RollbackAsync(cancellationToken);
        await _transaction.DisposeAsync();
        _transaction = null;
    }

    public void Dispose()
    {
        _transaction?.Dispose();
    }

    private interface IDbContextTransactionWrapper : IDisposable, IAsyncDisposable
    {
        Task CommitAsync(CancellationToken cancellationToken);
        Task RollbackAsync(CancellationToken cancellationToken);
    }

    private sealed class DbContextTransactionWrapper : IDbContextTransactionWrapper
    {
        private readonly Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction _inner;

        public DbContextTransactionWrapper(Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction inner)
        {
            _inner = inner;
        }

        public Task CommitAsync(CancellationToken cancellationToken) => _inner.CommitAsync(cancellationToken);
        public Task RollbackAsync(CancellationToken cancellationToken) => _inner.RollbackAsync(cancellationToken);
        public void Dispose() => _inner.Dispose();
        public ValueTask DisposeAsync() => _inner.DisposeAsync();
    }
}

public class Repository<T> : IRepository<T> where T : class
{
    protected readonly IMAppDbContext Context;
    protected readonly DbSet<T> DbSet;

    public Repository(IMAppDbContext context)
    {
        Context = context;
        DbSet = context.Set<T>();
    }

    public virtual async Task<T?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await DbSet.FindAsync([id], cancellationToken);
    }

    public virtual async Task<IReadOnlyList<T>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        return await DbSet.ToListAsync(cancellationToken);
    }

    public virtual async Task<T> AddAsync(T entity, CancellationToken cancellationToken = default)
    {
        await DbSet.AddAsync(entity, cancellationToken);
        return entity;
    }

    public virtual Task UpdateAsync(T entity, CancellationToken cancellationToken = default)
    {
        DbSet.Update(entity);
        return Task.CompletedTask;
    }

    public virtual Task DeleteAsync(T entity, CancellationToken cancellationToken = default)
    {
        DbSet.Remove(entity);
        return Task.CompletedTask;
    }
}

public class SoftDeleteRepository<T> : Repository<T>, ISoftDeleteRepository<T> where T : class, ISoftDeletable
{
    public SoftDeleteRepository(IMAppDbContext context) : base(context)
    {
    }

    public virtual async Task SoftDeleteAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var entity = await GetByIdAsync(id, cancellationToken);
        if (entity == null)
        {
            return;
        }

        entity.IsDeleted = true;
        entity.DeletedAt = DateTime.UtcNow;
        DbSet.Update(entity);
    }

    public virtual async Task<IReadOnlyList<T>> GetAllIncludingDeletedAsync(CancellationToken cancellationToken = default)
    {
        return await DbSet.IgnoreQueryFilters().ToListAsync(cancellationToken);
    }
}

public class UserRepository : SoftDeleteRepository<User>, IUserRepository
{
    public UserRepository(IMAppDbContext context) : base(context)
    {
    }

    public override async Task<User?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await Context.Users.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, cancellationToken);
    }

    public async Task<User?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        return await Context.Users.FirstOrDefaultAsync(x => x.Username == username && !x.IsDeleted, cancellationToken);
    }

    public async Task<User?> GetByPhoneNumberAsync(PhoneNumber phoneNumber, CancellationToken cancellationToken = default)
    {
        return await Context.Users.FirstOrDefaultAsync(x => x.PhoneNumber == phoneNumber && !x.IsDeleted, cancellationToken);
    }

    public async Task<bool> ExistsByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        return await Context.Users.AnyAsync(x => x.Username == username && !x.IsDeleted, cancellationToken);
    }

    public async Task<bool> ExistsByPhoneNumberAsync(PhoneNumber phoneNumber, CancellationToken cancellationToken = default)
    {
        return await Context.Users.AnyAsync(x => x.PhoneNumber == phoneNumber && !x.IsDeleted, cancellationToken);
    }

    public async Task<IReadOnlyList<User>> SearchByKeywordAsync(string keyword, int maxResults = 20, CancellationToken cancellationToken = default)
    {
        return await Context.Users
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
        var idSet = ids.ToHashSet();
        return await Context.Users.Where(x => idSet.Contains(x.Id) && !x.IsDeleted).ToListAsync(cancellationToken);
    }
}

public class ContactRepository : SoftDeleteRepository<Contact>, IContactRepository
{
    public ContactRepository(IMAppDbContext context) : base(context)
    {
    }

    public override async Task<Contact?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await Context.Contacts
            .Include(x => x.ContactUser)
            .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, cancellationToken);
    }

    public async Task<Contact?> GetByUserAndContactIdAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default)
    {
        return await Context.Contacts
            .Include(x => x.ContactUser)
            .FirstOrDefaultAsync(x => x.UserId == userId && x.ContactUserId == contactUserId && !x.IsDeleted, cancellationToken);
    }

    public async Task<IReadOnlyList<Contact>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.Contacts
            .Include(x => x.ContactUser)
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Contact>> GetBlockedContactsAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.Contacts
            .Include(x => x.ContactUser)
            .Where(x => x.UserId == userId && x.IsBlocked && !x.IsDeleted)
            .ToListAsync(cancellationToken);
    }

    public async Task<bool> IsContactAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default)
    {
        return await Context.Contacts.AnyAsync(x => x.UserId == userId && x.ContactUserId == contactUserId && !x.IsDeleted, cancellationToken);
    }

    public async Task<bool> IsBlockedAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default)
    {
        return await Context.Contacts.AnyAsync(x => x.UserId == userId && x.ContactUserId == contactUserId && x.IsBlocked && !x.IsDeleted, cancellationToken);
    }
}

public class FriendRequestRepository : Repository<FriendRequest>, IFriendRequestRepository
{
    public FriendRequestRepository(IMAppDbContext context) : base(context)
    {
    }

    public override async Task<FriendRequest?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .FirstOrDefaultAsync(x => x.Id == id, cancellationToken);
    }

    public async Task<FriendRequest?> GetPendingRequestAsync(Guid senderId, Guid receiverId, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .FirstOrDefaultAsync(x => x.SenderId == senderId && x.ReceiverId == receiverId && x.Status == Domain.Enums.FriendRequestStatus.Pending, cancellationToken);
    }

    public async Task<IReadOnlyList<FriendRequest>> GetByReceiverIdAsync(Guid receiverId, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .Where(x => x.ReceiverId == receiverId)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<FriendRequest>> GetBySenderIdAsync(Guid senderId, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .Where(x => x.SenderId == senderId)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<FriendRequest>> GetByStatusAsync(Guid userId, Domain.Enums.FriendRequestStatus status, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests
            .Include(x => x.Sender)
            .Include(x => x.Receiver)
            .Where(x => (x.SenderId == userId || x.ReceiverId == userId) && x.Status == status)
            .OrderByDescending(x => x.CreatedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetPendingCountAsync(Guid receiverId, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests.CountAsync(x => x.ReceiverId == receiverId && x.Status == Domain.Enums.FriendRequestStatus.Pending, cancellationToken);
    }

    public async Task<bool> HasPendingRequestAsync(Guid senderId, Guid receiverId, CancellationToken cancellationToken = default)
    {
        return await Context.FriendRequests.AnyAsync(x => x.SenderId == senderId && x.ReceiverId == receiverId && x.Status == Domain.Enums.FriendRequestStatus.Pending, cancellationToken);
    }
}

public class ConversationRepository : SoftDeleteRepository<Conversation>, IConversationRepository
{
    public ConversationRepository(IMAppDbContext context) : base(context)
    {
    }

    public override async Task<Conversation?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await Context.Conversations.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, cancellationToken);
    }

    public async Task<Conversation?> GetWithMembersAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        return await Context.Conversations
            .Include(x => x.Members.Where(m => !m.IsDeleted))
            .ThenInclude(x => x.User)
            .FirstOrDefaultAsync(x => x.Id == conversationId && !x.IsDeleted, cancellationToken);
    }

    public async Task<Conversation?> GetWithMessagesAsync(Guid conversationId, int messageCount = 20, CancellationToken cancellationToken = default)
    {
        return await Context.Conversations
            .Include(x => x.Messages.Where(m => !m.IsDeleted).OrderByDescending(m => m.CreatedAt).Take(messageCount))
            .FirstOrDefaultAsync(x => x.Id == conversationId && !x.IsDeleted, cancellationToken);
    }

    public async Task<Conversation?> GetPrivateConversationAsync(Guid userId1, Guid userId2, CancellationToken cancellationToken = default)
    {
        return await Context.Conversations
            .Include(x => x.Members.Where(m => !m.IsDeleted))
            .Where(x => !x.IsDeleted && x.Type == Domain.Enums.ConversationType.Private)
            .FirstOrDefaultAsync(x =>
                x.Members.Count(m => !m.IsDeleted) == 2 &&
                x.Members.Any(m => m.UserId == userId1 && !m.IsDeleted) &&
                x.Members.Any(m => m.UserId == userId2 && !m.IsDeleted), cancellationToken);
    }

    public async Task<IReadOnlyList<Conversation>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.Conversations
            .Where(x => !x.IsDeleted && x.Members.Any(m => m.UserId == userId && !m.IsDeleted))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Conversation>> GetByCreatorIdAsync(Guid creatorId, CancellationToken cancellationToken = default)
    {
        return await Context.Conversations.Where(x => x.CreatorId == creatorId && !x.IsDeleted).ToListAsync(cancellationToken);
    }

    public async Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.ConversationMembers.AnyAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted && !x.Conversation.IsDeleted, cancellationToken);
    }

    public async Task<ConversationMember?> GetMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.ConversationMembers.FirstOrDefaultAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted && !x.Conversation.IsDeleted, cancellationToken);
    }

    public async Task<ConversationMember?> GetMemberIncludingDeletedAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.ConversationMembers
            .IgnoreQueryFilters()
            .FirstOrDefaultAsync(x => x.ConversationId == conversationId && x.UserId == userId, cancellationToken);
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
        Task<int> UpdateExistingAsync()
        {
            return Context.ConversationMembers
                .IgnoreQueryFilters()
                .Where(x => x.ConversationId == conversationId && x.UserId == userId)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(x => x.Role, role)
                    .SetProperty(x => x.InviterId, inviterId)
                    .SetProperty(x => x.NicknameInGroup, (string?)null)
                    .SetProperty(x => x.JoinedBySequence, joinedBySequence)
                    .SetProperty(x => x.LastReadSequence, joinedBySequence)
                    .SetProperty(x => x.LastReadMessageId, lastReadMessageId)
                    .SetProperty(x => x.LastReadTime, now)
                    .SetProperty(x => x.IsMuted, false)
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
            await Context.Database.ExecuteSqlInterpolatedAsync($@"
                INSERT INTO ConversationMembers
                    (Id, ConversationId, UserId, Role, JoinedBySequence, LastReadSequence, LastReadMessageId, LastReadTime, IsMuted, IsPinned, InviterId, CreatedAt, UpdatedAt, IsDeleted)
                VALUES
                    ({Guid.NewGuid()}, {conversationId}, {userId}, {(int)role}, {joinedBySequence}, {joinedBySequence}, {lastReadMessageId}, {now}, {false}, {false}, {inviterId}, {now}, {now}, {false})", cancellationToken);
        }
        catch (System.Data.Common.DbException)
        {
            await UpdateExistingAsync();
        }
    }

    public async Task RefreshActiveMemberCountAsync(Guid conversationId, DateTime now, CancellationToken cancellationToken = default)
    {
        var activeCount = await Context.ConversationMembers
            .IgnoreQueryFilters()
            .CountAsync(x => x.ConversationId == conversationId && !x.IsDeleted, cancellationToken);

        await Context.Conversations
            .Where(x => x.Id == conversationId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.ActiveMemberCount, activeCount)
                .SetProperty(x => x.UpdatedAt, now), cancellationToken);
    }
}

public class MessageRepository : SoftDeleteRepository<Message>, IMessageRepository
{
    public MessageRepository(IMAppDbContext context) : base(context)
    {
    }

    public async Task<long> GetNextSequenceAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        var maxSequence = await Context.Messages
            .Where(x => x.ConversationId == conversationId)
            .MaxAsync(x => (long?)x.Sequence, cancellationToken);

        return (maxSequence ?? 0) + 1;
    }

    public async Task<IReadOnlyList<Message>> GetByConversationAsync(Guid conversationId, long? beforeSequence = null, int count = 20, CancellationToken cancellationToken = default)
    {
        var query = Context.Messages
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
        return await Context.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted && x.Sequence > afterSequence)
            .OrderBy(x => x.Sequence)
            .ToListAsync(cancellationToken);
    }

    public async Task<Message?> GetByConversationAndSequenceAsync(Guid conversationId, long sequence, CancellationToken cancellationToken = default)
    {
        return await Context.Messages
            .Include(x => x.Sender)
            .FirstOrDefaultAsync(x => x.ConversationId == conversationId && x.Sequence == sequence && !x.IsDeleted, cancellationToken);
    }

    public async Task<IReadOnlyList<Message>> GetUnreadByUserAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var member = await Context.ConversationMembers.FirstOrDefaultAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted, cancellationToken);

        var afterSequence = member?.LastReadSequence ?? 0;

        return await Context.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted && x.SenderId != userId && x.Sequence > afterSequence)
            .OrderBy(x => x.Sequence)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetUnreadCountAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        var member = await Context.ConversationMembers.FirstOrDefaultAsync(x =>
            x.ConversationId == conversationId && x.UserId == userId && !x.IsDeleted, cancellationToken);

        var afterSequence = member?.LastReadSequence ?? 0;

        return await Context.Messages.CountAsync(x =>
            x.ConversationId == conversationId && !x.IsDeleted && x.SenderId != userId && x.Sequence > afterSequence, cancellationToken);
    }

    public async Task<IReadOnlyList<Message>> SearchInConversationAsync(Guid conversationId, string keyword, CancellationToken cancellationToken = default)
    {
        return await Context.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted && x.Content.Contains(keyword))
            .OrderByDescending(x => x.Sequence)
            .Take(50)
            .ToListAsync(cancellationToken);
    }

    public async Task<Message?> GetLastMessageAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        return await Context.Messages
            .Include(x => x.Sender)
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted)
            .OrderByDescending(x => x.Sequence)
            .FirstOrDefaultAsync(cancellationToken);
    }
}

public class UserConversationSummaryRepository : Repository<UserConversationSummary>, IUserConversationSummaryRepository
{
    public UserConversationSummaryRepository(IMAppDbContext context) : base(context)
    {
    }

    public async Task<UserConversationSummary?> GetByUserAndConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries
            .FirstOrDefaultAsync(x => x.UserId == userId && x.ConversationId == conversationId, cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetByConversationIdAsync(Guid conversationId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries
            .Where(x => x.ConversationId == conversationId && !x.IsDeleted)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries.Where(x => x.UserId == userId && !x.IsDeleted).ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetByUserIdOrderedAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .OrderByDescending(x => x.IsPinned)
            .ThenByDescending(x => x.LastMessageTime)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<UserConversationSummary>> GetPinnedByUserIdAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries
            .Where(x => x.UserId == userId && x.IsPinned && !x.IsDeleted)
            .OrderByDescending(x => x.LastMessageTime)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetTotalUnreadCountAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries
            .Where(x => x.UserId == userId && !x.IsDeleted)
            .SumAsync(x => x.UnreadCount, cancellationToken);
    }

    public async Task<bool> ExistsAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default)
    {
        return await Context.UserConversationSummaries.AnyAsync(x => x.UserId == userId && x.ConversationId == conversationId, cancellationToken);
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
        Task<int> UpdateExistingAsync()
        {
            return Context.UserConversationSummaries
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
            await Context.Database.ExecuteSqlInterpolatedAsync($@"
                INSERT INTO UserConversationSummaries
                    (Id, UserId, ConversationId, ConversationTitle, ConversationAvatar, ConversationType, UnreadCount, IsMuted, IsPinned, LastReadSequence, LastReadMessageId, LastReadTime, CreatedAt, UpdatedAt, IsDeleted)
                VALUES
                    ({Guid.NewGuid()}, {userId}, {conversationId}, {title}, {avatar}, {(int)type}, {0}, {false}, {false}, {lastReadSequence}, {lastReadMessageId}, {now}, {now}, {now}, {false})", cancellationToken);
        }
        catch (System.Data.Common.DbException)
        {
            await UpdateExistingAsync();
        }
    }
}

public class MomentRepository : SoftDeleteRepository<Moment>, IMomentRepository
{
    public MomentRepository(IMAppDbContext context) : base(context)
    {
    }

    public async Task<IReadOnlyList<Moment>> GetTimelineAsync(Guid currentUserId, IEnumerable<Guid> visibleUserIds, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        var visibleIdSet = visibleUserIds.Append(currentUserId).ToHashSet();
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 50);

        return await Context.Moments
            .AsSplitQuery()
            .Include(x => x.User)
            .Include(x => x.Likes)
            .ThenInclude(x => x.User)
            .Include(x => x.Comments.OrderBy(c => c.CreatedAt))
            .ThenInclude(x => x.User)
            .Where(x => !x.IsDeleted && visibleIdSet.Contains(x.UserId))
            .OrderByDescending(x => x.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);
    }

    public async Task<Moment?> GetDetailAsync(Guid momentId, CancellationToken cancellationToken = default)
    {
        return await Context.Moments
            .AsSplitQuery()
            .Include(x => x.User)
            .Include(x => x.Likes)
            .ThenInclude(x => x.User)
            .Include(x => x.Comments.OrderBy(c => c.CreatedAt))
            .ThenInclude(x => x.User)
            .FirstOrDefaultAsync(x => x.Id == momentId && !x.IsDeleted, cancellationToken);
    }

    public async Task<MomentLike?> GetLikeAsync(Guid momentId, Guid userId, CancellationToken cancellationToken = default)
    {
        return await Context.MomentLikes.FirstOrDefaultAsync(x => x.MomentId == momentId && x.UserId == userId, cancellationToken);
    }

    public async Task AddLikeAsync(MomentLike like, CancellationToken cancellationToken = default)
    {
        await Context.MomentLikes.AddAsync(like, cancellationToken);
    }

    public Task RemoveLikeAsync(MomentLike like, CancellationToken cancellationToken = default)
    {
        Context.MomentLikes.Remove(like);
        return Task.CompletedTask;
    }

    public async Task AddCommentAsync(MomentComment comment, CancellationToken cancellationToken = default)
    {
        await Context.MomentComments.AddAsync(comment, cancellationToken);
    }

    public async Task AddNotificationAsync(MomentNotification notification, CancellationToken cancellationToken = default)
    {
        await Context.MomentNotifications.AddAsync(notification, cancellationToken);
    }

    public async Task<IReadOnlyList<MomentNotification>> GetNotificationsAsync(Guid ownerUserId, int count, CancellationToken cancellationToken = default)
    {
        return await Context.MomentNotifications
            .Include(x => x.ActorUser)
            .Include(x => x.Moment)
            .Include(x => x.Comment)
            .Where(x => x.OwnerUserId == ownerUserId)
            .OrderByDescending(x => x.CreatedAt)
            .Take(Math.Clamp(count, 1, 50))
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetUnreadNotificationCountAsync(Guid ownerUserId, CancellationToken cancellationToken = default)
    {
        return await Context.MomentNotifications.CountAsync(x => x.OwnerUserId == ownerUserId && !x.IsRead, cancellationToken);
    }

    public async Task MarkNotificationsReadAsync(Guid ownerUserId, CancellationToken cancellationToken = default)
    {
        await Context.MomentNotifications
            .Where(x => x.OwnerUserId == ownerUserId && !x.IsRead)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.IsRead, true)
                .SetProperty(x => x.ReadAt, DateTime.UtcNow), cancellationToken);
    }
}
