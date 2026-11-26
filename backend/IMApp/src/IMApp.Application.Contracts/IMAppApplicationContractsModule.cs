using Volo.Abp.Application;
using Volo.Abp.Authorization;
using Volo.Abp.Modularity;

namespace IMApp;

[DependsOn(typeof(IMAppDomainSharedModule), typeof(AbpDddApplicationContractsModule), typeof(AbpAuthorizationModule))]
public class IMAppApplicationContractsModule : AbpModule
{
}
