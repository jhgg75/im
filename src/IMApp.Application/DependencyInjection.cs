using Microsoft.Extensions.DependencyInjection;

namespace IMApp.Application.Services;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<IAuthService, AuthAppService>();
        services.AddScoped<IUserService, UserAppService>();
        services.AddScoped<IContactService, ContactAppService>();
        services.AddScoped<IFriendRequestService, FriendRequestAppService>();
        services.AddScoped<IConversationService, ConversationAppService>();
        services.AddScoped<IMessageService, MessageAppService>();
        services.AddScoped<IMomentService, MomentAppService>();
        return services;
    }
}
