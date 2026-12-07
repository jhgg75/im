using IMApp.Domain.Repositories;
using Volo.Abp.Domain.Services;

namespace IMApp.Domain.Entities;

public class ChatRetentionManager(
    IChatRetentionRepository repository) : DomainService
{
    public async Task<Guid?> TryStartAsync(DateTime utcNow, CancellationToken cancellationToken)
    {
        var policy = await repository.GetAsync(cancellationToken);
        if (!policy.IsDue(utcNow))
        {
            return null;
        }
        var runId = Guid.NewGuid();
        var cutoff = utcNow.AddDays(-policy.RetentionDays);
        if (policy.PurgedBeforeUtc > cutoff)
        {
            cutoff = policy.PurgedBeforeUtc.Value;
        }
        return await repository.TryClaimAsync(runId, policy.Revision, utcNow, cutoff, cancellationToken) ? runId : null;
    }

    public async Task ConfigureAsync(Guid revision, bool enabled, int retentionDays, int batchSize,
        int delayMilliseconds, CancellationToken cancellationToken)
    {
        var policy = await repository.GetAsync(cancellationToken);
        policy.Configure(enabled, retentionDays, batchSize, delayMilliseconds);
        await repository.SaveConfigurationAsync(policy, revision, cancellationToken);
    }
}
