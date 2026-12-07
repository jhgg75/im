using IMApp.Application.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using Volo.Abp.Uow;

namespace IMApp.HttpApi.Host.Services;

public sealed class ChatRetentionWorker(
    IServiceScopeFactory scopes,
    IHostApplicationLifetime lifetime,
    IRealtimeNotifier realtime,
    ILogger<ChatRetentionWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var registration = lifetime.ApplicationStarted.Register(() => ready.TrySetResult());
        await ready.Task.WaitAsync(stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            Guid? runId = null;
            try
            {
                runId = await InUnitAsync(services => services.GetRequiredService<ChatRetentionManager>().TryStartAsync(DateTime.UtcNow, stoppingToken), stoppingToken);
                if (runId.HasValue)
                {
                    var completed = false;
                    // The committed cutoff invalidates all expired reads before physical batches start.
                    await realtime.SendToAllAsync("ChatHistoryRetentionChanged", new { changed = true }, stoppingToken);
                    while (!stoppingToken.IsCancellationRequested)
                    {
                        var batch = await InUnitAsync(services => services.GetRequiredService<IChatRetentionRepository>()
                            .DeleteBatchAsync(runId.Value, DateTime.UtcNow, stoppingToken), stoppingToken);
                        if (!batch.LeaseHeld)
                        {
                            break;
                        }
                        if (batch.DeletedCount == 0)
                        {
                            completed = true;
                            break;
                        }
                        var policy = await InUnitAsync(services => services.GetRequiredService<IChatRetentionRepository>().GetAsync(stoppingToken), stoppingToken);
                        await Task.Delay(policy.BatchDelayMilliseconds, stoppingToken);
                    }
                    await FinishAsync(runId.Value, completed ? null : "任务已暂停或租约失效，将在启用后自动重试", stoppingToken);
                    logger.LogInformation("Chat history retention run {RunId} stopped; completed: {Completed}", runId, completed);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                // An uncompleted lease expires automatically; no unbounded shutdown operation is necessary.
                break;
            }
            catch (Exception error)
            {
                logger.LogError(error, "Chat history retention run {RunId} failed", runId);
                if (runId.HasValue)
                {
                    try
                    {
                        await FinishAsync(runId.Value, "清理未完成，系统将在 5 分钟后重试；请查看服务日志", stoppingToken);
                    }
                    catch (Exception releaseError)
                    {
                        logger.LogError(releaseError, "Could not release chat retention lease");
                    }
                }
            }
            await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
        }
    }

    private Task<bool> FinishAsync(Guid runId, string? error, CancellationToken cancellationToken) => InUnitAsync(async services =>
    {
        await services.GetRequiredService<IChatRetentionRepository>().FinishAsync(runId, DateTime.UtcNow, error, cancellationToken);
        return true;
    }, cancellationToken);

    private async Task<T> InUnitAsync<T>(Func<IServiceProvider, Task<T>> action, CancellationToken cancellationToken)
    {
        using var scope = scopes.CreateScope();
        using var unit = scope.ServiceProvider.GetRequiredService<IUnitOfWorkManager>().Begin(requiresNew: true, isTransactional: true);
        var result = await action(scope.ServiceProvider);
        await unit.CompleteAsync(cancellationToken);
        return result;
    }
}
