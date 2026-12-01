using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.ValueObjects;

namespace IMApp.Domain.Repositories;

/// <summary>
/// 用户仓储接口
/// </summary>
public interface IUserRepository : ISoftDeleteRepository<User>
{
    Task<User?> GetByExternalIdIncludingDeletedAsync(string provider, long providerUserId, CancellationToken cancellationToken = default);
    Task<DateTime?> GetMomentsSeenThroughAsync(Guid id, CancellationToken cancellationToken = default);
    Task AdvanceMomentsSeenAsync(Guid id, DateTime publishedAt, CancellationToken cancellationToken = default);
    Task<UserSessionState?> GetSessionStateAsync(Guid id, CancellationToken cancellationToken = default);
    Task<bool> RevokeClientSessionAsync(Guid id, string platform, Guid sessionId, CancellationToken cancellationToken = default);
    Task<User?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default);
    Task<User?> GetByPhoneNumberAsync(PhoneNumber phoneNumber, CancellationToken cancellationToken = default);
    Task<bool> ExistsByUsernameAsync(string username, CancellationToken cancellationToken = default);
    Task<bool> ExistsByPhoneNumberAsync(PhoneNumber phoneNumber, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<User>> SearchByKeywordAsync(string keyword, int maxResults = 20, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<User>> GetByIdsAsync(IEnumerable<Guid> ids, CancellationToken cancellationToken = default);
}

public sealed record UserSessionState(Guid? Stamp, bool PermanentlySuspended, DateTime? SuspendedUntil, Guid? PcSessionId, Guid? MobileSessionId)
{
    public bool IsSuspendedAt(DateTime utcNow) =>
        PermanentlySuspended || SuspendedUntil > utcNow;
}
