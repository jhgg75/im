using IMApp.Domain.Administration;
using IMApp.Domain.Entities;

namespace IMApp.Domain.Repositories;

public interface IChatRetentionRepository
{
    Task<ChatRetentionPolicy> GetAsync(CancellationToken cancellationToken = default);
    Task SaveConfigurationAsync(ChatRetentionPolicy policy, Guid expectedRevision, CancellationToken cancellationToken = default);
    Task<bool> TryClaimAsync(Guid runId, Guid expectedRevision, DateTime utcNow, DateTime cutoffUtc, CancellationToken cancellationToken = default);
    Task<ChatRetentionBatch> DeleteBatchAsync(Guid runId, DateTime utcNow, CancellationToken cancellationToken = default);
    Task FinishAsync(Guid runId, DateTime utcNow, string? error, CancellationToken cancellationToken = default);
}
