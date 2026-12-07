using IMApp.Domain;
using IMApp.Domain.Repositories;
using IMApp.EntityFrameworkCore.Data;
using IMApp.EntityFrameworkCore.Repositories;
using IMApp.EntityFrameworkCore.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Volo.Abp.Data;
using Volo.Abp.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore.Sqlite;
using Volo.Abp.EntityFrameworkCore.SqlServer;
using Microsoft.Extensions.Configuration;
using Volo.Abp.Modularity;

namespace IMApp.EntityFrameworkCore;

[DependsOn(
    typeof(IMAppDomainModule),
    typeof(AbpEntityFrameworkCoreSqliteModule),
    typeof(AbpEntityFrameworkCoreSqlServerModule))]
public class IMAppEntityFrameworkCoreModule : AbpModule
{
    public override void ConfigureServices(ServiceConfigurationContext context)
    {
        var services = context.Services;
        var configuration = services.GetConfiguration();
        var provider = configuration["DatabaseProvider"] ?? "SQLite";
        Configure<AbpDbConnectionOptions>(options =>
        {
            options.ConnectionStrings.Default = configuration.GetConnectionString("Default")
                ?? configuration.GetConnectionString("DefaultConnection")
                ?? "Data Source=IMDatabase.db";
        });

        services.AddSingleton<MessageContentProtector>();
        services.AddAbpDbContext<IMAppDbContext>();
        Configure<AbpDbContextOptions>(options =>
        {
            options.Configure<IMAppDbContext>(db =>
            {
                db.DbContextOptions.ReplaceService<Microsoft.EntityFrameworkCore.Infrastructure.IModelCacheKeyFactory, MessageModelCacheKeyFactory>();
                if (string.Equals(provider, "SQLServer", StringComparison.OrdinalIgnoreCase))
                {
                    db.DbContextOptions.UseSqlServer(db.ConnectionString);
                }
                else
                {
                    db.DbContextOptions.UseSqlite(db.ConnectionString);
                }
            });
        });

        services.AddTransient<IUserRepository, UserRepository>();
        services.AddTransient<IContactRepository, ContactRepository>();
        services.AddTransient<IFriendRequestRepository, FriendRequestRepository>();
        services.AddTransient<IConversationRepository, ConversationRepository>();
        services.AddTransient<IMessageRepository, MessageRepository>();
        services.AddTransient<IUserConversationSummaryRepository, UserConversationSummaryRepository>();
        services.AddTransient<IMomentRepository, MomentRepository>();
        services.AddTransient<IAdministrationQueries, AdministrationQueries>();
        services.AddTransient<ISystemAnnouncementRepository, SystemAnnouncementRepository>();
        services.AddTransient<IChatRetentionRepository, ChatRetentionRepository>();
        services.AddTransient<IDesktopReleaseRepository, DesktopReleaseRepository>();
        services.AddTransient<IUserFeedbackRepository, UserFeedbackRepository>();
    }
}
