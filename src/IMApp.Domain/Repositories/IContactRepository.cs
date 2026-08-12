using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

/// <summary>
/// 联系人仓储接口
/// </summary>
public interface IContactRepository : ISoftDeleteRepository<Contact>
{
    Task<Contact?> GetByUserAndContactIdAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Contact>> GetByUserIdAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Contact>> GetBlockedContactsAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<bool> IsContactAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default);
    Task<bool> IsBlockedAsync(Guid userId, Guid contactUserId, CancellationToken cancellationToken = default);
}
