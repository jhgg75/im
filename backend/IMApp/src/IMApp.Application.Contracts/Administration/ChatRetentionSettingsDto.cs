namespace IMApp.Application.Administration;

public sealed record ChatRetentionSettingsDto(bool Enabled, int RetentionDays, int BatchSize, int BatchDelayMilliseconds,
    Guid Revision, DateTimeOffset NextRunAtUtc, DateTimeOffset? PurgedBeforeUtc, bool IsRunning,
    DateTimeOffset? LastStartedAtUtc, DateTimeOffset? LastFinishedAtUtc, long DeletedMessageCount, int CompletedBatchCount, string? LastError);
