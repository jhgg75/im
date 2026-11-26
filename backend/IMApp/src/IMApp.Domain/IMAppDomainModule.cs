using Volo.Abp.Domain;
using Volo.Abp.Modularity;

namespace IMApp.Domain;

[DependsOn(typeof(IMAppDomainSharedModule), typeof(AbpDddDomainModule))]
public class IMAppDomainModule : AbpModule
{
}
