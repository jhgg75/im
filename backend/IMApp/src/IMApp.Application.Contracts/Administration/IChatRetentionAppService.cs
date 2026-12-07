using Volo.Abp.Application.Services;

namespace IMApp.Application.Administration;

public interface IChatRetentionAppService : IApplicationService
{
    Task<ChatRetentionSettingsDto> GetSettingsAsync(CancellationToken cancellationToken);
    Task<ChatRetentionSettingsDto> ConfigureAsync(UpdateChatRetentionSettingsRequest request, CancellationToken cancellationToken);
    Task<ChatHistoryRetentionStateDto> GetHistoryStateAsync(CancellationToken cancellationToken);
}
