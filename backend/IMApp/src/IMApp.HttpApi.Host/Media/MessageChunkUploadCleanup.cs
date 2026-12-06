namespace IMApp.HttpApi.Host.Media;

public sealed class MessageChunkUploadCleanup(MessageMediaStore store, ILogger<MessageChunkUploadCleanup> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(30));
        do
        {
            try { await store.PruneChunkUploadsAsync(stoppingToken); }
            catch (IOException exception) { logger.LogWarning(exception, "Could not prune expired message upload sessions"); }
            catch (UnauthorizedAccessException exception) { logger.LogWarning(exception, "Could not prune expired message upload sessions"); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
