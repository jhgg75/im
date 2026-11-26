using System.Security.Claims;
using IMApp.Application.Administration;
using Volo.Abp.Authorization.Permissions;

namespace IMApp.HttpApi.Host.Extensions;

public sealed record AdministrationAccess(IReadOnlySet<Guid> UserIds) : IAdministrationAccess
{
    public bool IsGranted(Guid userId) => UserIds.Contains(userId);

    public static AdministrationAccess FromConfiguration(IConfiguration configuration)
    {
        var configuredIds = configuration["Administration:UserIds"] ?? string.Empty;
        return new AdministrationAccess(configuredIds
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(Guid.Parse)
            .ToHashSet());
    }
}

public class AdministrationPermissionValueProvider(IPermissionStore permissionStore, IAdministrationAccess access)
    : PermissionValueProvider(permissionStore)
{
    public override string Name => "IMAppAdmin";

    public override Task<PermissionGrantResult> CheckAsync(PermissionValueCheckContext context) =>
        Task.FromResult(Check(context.Permission.Name, context.Principal));

    public override Task<MultiplePermissionGrantResult> CheckAsync(PermissionValuesCheckContext context)
    {
        var result = new MultiplePermissionGrantResult();
        foreach (var permission in context.Permissions)
        {
            result.Result[permission.Name] = Check(permission.Name, context.Principal);
        }
        return Task.FromResult(result);
    }

    private PermissionGrantResult Check(string permissionName, ClaimsPrincipal? principal)
    {
        if (permissionName != AdministrationPermissions.Access)
        {
            return PermissionGrantResult.Undefined;
        }

        var allowed = principal?.Identity?.IsAuthenticated == true &&
            principal.HasClaim(AdministrationAuthentication.SessionClaim, "true") &&
            Guid.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var userId) &&
            access.IsGranted(userId);

        return allowed ? PermissionGrantResult.Granted : PermissionGrantResult.Prohibited;
    }
}
