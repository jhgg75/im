namespace IMApp.Application.Administration;

public sealed record ChatHistoryRetentionStateDto(DateTimeOffset? PurgedBeforeUtc, DateTimeOffset ServerTimeUtc, DateTimeOffset CacheValidUntilUtc);
