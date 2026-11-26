using Volo.Abp.Domain;
using Volo.Abp.Modularity;

namespace IMApp;

[DependsOn(typeof(AbpDddDomainSharedModule))]
public class IMAppDomainSharedModule : AbpModule
{
}
