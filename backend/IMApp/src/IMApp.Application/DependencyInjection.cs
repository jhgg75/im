using IMApp.Application.Administration;
using IMApp.Application.Announcements;
using Microsoft.Extensions.DependencyInjection;

namespace IMApp.Application.Services;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddTransient<IAuthService, AuthAppService>();
        services.AddTransient<IUserService, UserAppService>();
        services.AddTransient<IContactService, ContactAppService>();
        services.AddTransient<IFriendRequestService, FriendRequestAppService>();
        services.AddTransient<IConversationService, ConversationAppService>();
        services.AddTransient<GroupDissolutionService>();
        services.AddTransient<IMessageService, MessageAppService>();
        services.AddTransient<IMApp.Application.Stickers.IStickerLibraryService, IMApp.Application.Stickers.StickerLibraryService>();
        services.AddTransient<IMomentService, MomentAppService>();
        services.AddSingleton<IFaultAnalysisService, FaultAnalysisAppService>();
        services.AddTransient<IAdministrationAppService, AdministrationAppService>();
        services.AddTransient<ISystemAnnouncementService, SystemAnnouncementService>();
        services.AddTransient<IChatRetentionAppService, ChatRetentionAppService>();
        services.AddTransient<IMApp.Application.DesktopUpdates.IDesktopReleaseService, IMApp.Application.DesktopUpdates.DesktopReleaseService>();
        services.AddTransient<IAdministrationAuthenticationAppService, AdministrationAuthenticationAppService>();
        return services;
    }
}
