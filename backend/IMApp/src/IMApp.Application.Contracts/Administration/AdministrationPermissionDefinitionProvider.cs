using Volo.Abp.Authorization.Permissions;

namespace IMApp.Application.Administration;

public class AdministrationPermissionDefinitionProvider : PermissionDefinitionProvider
{
    public override void Define(IPermissionDefinitionContext context)
    {
        context.AddGroup("IMApp").AddPermission(AdministrationPermissions.Access);
    }
}
