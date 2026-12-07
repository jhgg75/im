using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using Microsoft.AspNetCore.Authorization;
using Volo.Abp.Application.Services;

namespace IMApp.Application.Administration;

public class ChatRetentionAppService(
    IChatRetentionRepository repository,
    ChatRetentionManager manager) : ApplicationService, IChatRetentionAppService
{
    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<ChatRetentionSettingsDto> GetSettingsAsync(CancellationToken cancellationToken) =>
        Map(await repository.GetAsync(cancellationToken));

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<ChatRetentionSettingsDto> ConfigureAsync(UpdateChatRetentionSettingsRequest request, CancellationToken cancellationToken)
    {
        await manager.ConfigureAsync(request.Revision, request.Enabled, request.RetentionDays, request.BatchSize,
            request.BatchDelayMilliseconds, cancellationToken);
        return Map(await repository.GetAsync(cancellationToken));
    }

    [Authorize]
    public virtual async Task<ChatHistoryRetentionStateDto> GetHistoryStateAsync(CancellationToken cancellationToken)
    {
        var policy = await repository.GetAsync(cancellationToken);
        var now = DateTime.UtcNow;
        var deadline = now.AddMinutes(2);
        var midnight = ChatRetentionPolicy.NextMidnight(now);
        if (policy.Enabled && deadline > midnight)
        {
            deadline = midnight;
        }
        return new ChatHistoryRetentionStateDto(Instant(policy.PurgedBeforeUtc), Instant(now)!.Value, Instant(deadline)!.Value);
    }

    private static ChatRetentionSettingsDto Map(ChatRetentionPolicy policy) => new(policy.Enabled, policy.RetentionDays,
        policy.BatchSize, policy.BatchDelayMilliseconds, policy.Revision, Instant(policy.NextRunAtUtc)!.Value, Instant(policy.PurgedBeforeUtc),
        policy.RunId != null && policy.LeaseUntilUtc > DateTime.UtcNow, Instant(policy.LastStartedAtUtc), Instant(policy.LastFinishedAtUtc),
        policy.DeletedMessageCount, policy.CompletedBatchCount, policy.LastError);

    private static DateTimeOffset? Instant(DateTime? value) => value.HasValue
        ? new DateTimeOffset(DateTime.SpecifyKind(value.Value, DateTimeKind.Utc)) : null;
}
