using Volo.Abp;
using IMApp.EntityFrameworkCore;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Volo.Abp.Autofac;
using Volo.Abp.Modularity;

var configuration = new ConfigurationBuilder()
    .AddEnvironmentVariables()
    .AddCommandLine(args)
    .Build();
var services = new ServiceCollection();
services.ReplaceConfiguration(configuration);
using var application = await services.AddApplicationAsync<IMAppDbMigratorModule>(options => options.UseAutofac());
var serviceProvider = services.BuildServiceProviderFromFactory();
await using var providerLifetime = (IAsyncDisposable)serviceProvider;
await application.InitializeAsync(serviceProvider);
try
{
    using var scope = application.ServiceProvider.CreateScope();
    await scope.ServiceProvider.GetRequiredService<IMAppDatabaseMigrator>().MigrateAsync();
    Console.WriteLine("数据库迁移完成");
}
finally
{
    await application.ShutdownAsync();
}

[DependsOn(typeof(IMAppEntityFrameworkCoreModule), typeof(AbpAutofacModule))]
public class IMAppDbMigratorModule : AbpModule
{
}
