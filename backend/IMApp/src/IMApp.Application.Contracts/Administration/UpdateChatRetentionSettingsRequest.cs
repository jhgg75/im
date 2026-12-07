using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Administration;

public sealed class UpdateChatRetentionSettingsRequest
{
    public bool Enabled { get; init; }

    [Range(1, 3650)]
    public int RetentionDays { get; init; }

    [Range(10, 1000)]
    public int BatchSize { get; init; }

    [Range(100, 10000)]
    public int BatchDelayMilliseconds { get; init; }

    public Guid Revision { get; init; }
}
