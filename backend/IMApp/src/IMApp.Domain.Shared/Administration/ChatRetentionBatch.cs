namespace IMApp.Domain.Administration;

public sealed record ChatRetentionBatch(bool LeaseHeld, int DeletedCount, DateTime? PurgedBeforeUtc);
