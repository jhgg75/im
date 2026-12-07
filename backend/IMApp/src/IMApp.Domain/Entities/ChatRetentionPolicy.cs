using IMApp.Domain.Exceptions;
using Volo.Abp.Domain.Entities;

namespace IMApp.Domain.Entities;

public sealed class ChatRetentionPolicy : Entity<Guid>
{
    public static readonly Guid PolicyId = Guid.Parse("d5c7a974-a8d0-45bd-ab13-934a96e50600");
    public bool Enabled { get; private set; } = true;
    public int RetentionDays { get; private set; } = 3;
    public int BatchSize { get; private set; } = 200;
    public int BatchDelayMilliseconds { get; private set; } = 500;
    public Guid Revision { get; private set; } = Guid.NewGuid();
    public DateTime NextRunAtUtc { get; private set; }
    public DateTime? PurgedBeforeUtc { get; private set; }
    public Guid? RunId { get; private set; }
    public DateTime? LeaseUntilUtc { get; private set; }
    public DateTime? LastStartedAtUtc { get; private set; }
    public DateTime? LastFinishedAtUtc { get; private set; }
    public long DeletedMessageCount { get; private set; }
    public int CompletedBatchCount { get; private set; }
    public string? LastError { get; private set; }

    private ChatRetentionPolicy() { }

    public static ChatRetentionPolicy Create(DateTime utcNow) => new()
    {
        Id = PolicyId,
        NextRunAtUtc = NextMidnight(utcNow)
    };

    // China standard time has no daylight saving transitions. Persist all instants in UTC.
    public static DateTime NextMidnight(DateTime utcNow) =>
        DateTime.SpecifyKind(utcNow.AddHours(8).Date.AddDays(1).AddHours(-8), DateTimeKind.Utc);

    public void Configure(bool enabled, int retentionDays, int batchSize, int delayMilliseconds)
    {
        if (retentionDays is < 1 or > 3650 || batchSize is < 10 or > 1000 || delayMilliseconds is < 100 or > 10000)
        {
            throw new ValidationException("保留天数应为 1–3650，每批 10–1000 条，批次间隔 100–10000 毫秒");
        }
        Enabled = enabled;
        RetentionDays = retentionDays;
        BatchSize = batchSize;
        BatchDelayMilliseconds = delayMilliseconds;
        Revision = Guid.NewGuid();
    }

    public bool IsDue(DateTime utcNow) =>
        Enabled && NextRunAtUtc <= utcNow && (LeaseUntilUtc == null || LeaseUntilUtc <= utcNow);
}
