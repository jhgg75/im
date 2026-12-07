using IMApp.EntityFrameworkCore.Services;
using Volo.Abp.DependencyInjection;

namespace IMApp.EntityFrameworkCore.Data;

public sealed class IMAppDatabaseMigrator(IMAppDbContext dbContext, MessageContentProtector protector) : ITransientDependency
{
    public async Task MigrateAsync(CancellationToken cancellationToken = default)
    {
        await dbContext.Database.EnsureCreatedAsync(cancellationToken);
        await DatabaseSchemaFixer.EnsureCompatibilityAsync(dbContext, cancellationToken);
        await MomentAudienceMigration.RunAsync(dbContext, cancellationToken);
        await DesktopReleaseMigration.RunAsync(dbContext, cancellationToken);
        await ChatRetentionMigration.RunAsync(dbContext, cancellationToken);
        await MessageEncryptionMigration.RunAsync(dbContext, protector, cancellationToken);
    }
}
