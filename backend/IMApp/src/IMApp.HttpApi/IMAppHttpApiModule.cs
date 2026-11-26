using Microsoft.Extensions.DependencyInjection;
using Volo.Abp.AspNetCore.Mvc;
using Volo.Abp.Modularity;

namespace IMApp;

[DependsOn(typeof(IMAppApplicationContractsModule), typeof(AbpAspNetCoreMvcModule))]
public class IMAppHttpApiModule : AbpModule
{
    public override void ConfigureServices(ServiceConfigurationContext context)
    {
        context.Services.AddControllers().AddApplicationPart(typeof(IMAppHttpApiModule).Assembly);
    }
}
