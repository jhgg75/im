using IMApp.Application.Services;
using IMApp.Domain;
using Volo.Abp.Application;
using Volo.Abp.Modularity;

namespace IMApp.Application;

[DependsOn(typeof(IMAppDomainModule), typeof(IMAppApplicationContractsModule), typeof(AbpDddApplicationModule))]
public class IMAppApplicationModule : AbpModule
{
    public override void ConfigureServices(ServiceConfigurationContext context)
    {
        context.Services.AddApplication();
    }
}
