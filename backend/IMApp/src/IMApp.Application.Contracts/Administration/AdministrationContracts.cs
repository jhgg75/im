using IMApp.Domain.Administration;
using System.ComponentModel.DataAnnotations;
using IMApp.Application.DTOs.Responses;
using Volo.Abp.Application.Services;

namespace IMApp.Application.Administration;

public interface IAdministrationAuthenticationAppService : IApplicationService
{
    Task<AdministrationSession?> SignInAsync(AdministrationLogin request, CancellationToken cancellationToken);
}

public static class AdministrationAuthentication
{
    public const string Scheme = "IMAdmin";
    public const string SessionClaim = "im_admin_session";
}

public sealed class AdministrationLogin
{
    [Required]
    [StringLength(100)]
    public string Username { get; init; } = string.Empty;

    [Required]
    [StringLength(1024)]
    public string Password { get; init; } = string.Empty;
}

public sealed record AdministrationSession(
    Guid UserId, string Username, string? Nickname, string Token, DateTime ExpiresAt);

public interface IAdministrationAppService : IApplicationService
{
    Task<OperationResult> ResetUserPasswordAsync(Guid userId, ResetManagedUserPasswordRequest request, CancellationToken cancellationToken);
    Task<OperationResult> ChangeOwnPasswordAsync(ChangeAdministratorPasswordRequest request, CancellationToken cancellationToken);
    Task<OperationResult> UpdateUserNicknameAsync(Guid userId, AdministrationName request, CancellationToken cancellationToken);
    Task<OperationResult> UpdateUserSuspensionAsync(Guid userId, AdministrationSuspension request, CancellationToken cancellationToken);
    Task<OperationResult> UpdateGroupTitleAsync(Guid groupId, AdministrationName request, CancellationToken cancellationToken);
    Task<OperationResult> DissolveGroupAsync(Guid groupId, CancellationToken cancellationToken);
    Task<OperationResult> SetGroupRestrictionAsync(Guid groupId, AdministrativeGroupRestrictionRequest request, CancellationToken cancellationToken);
    Task<AdministrationOverview> GetOverviewAsync(CancellationToken cancellationToken);
    Task<PagedResponse<ManagedUser>> GetUsersAsync(AdministrationPage request, CancellationToken cancellationToken);
    Task<PagedResponse<ManagedGroup>> GetGroupsAsync(AdministrationPage request, CancellationToken cancellationToken);
}

public static class AdministrationPermissions
{
    public const string Access = "IMApp.Administration";
}

public sealed class AdministrationPage
{
    [Range(1, 1_000_000)]
    public int PageNumber { get; init; } = 1;

    [Range(1, 100)]
    public int PageSize { get; init; } = 10;

    [StringLength(100)]
    public string? Keyword { get; init; }
}

public sealed class AdministrationName
{
    [Required]
    [StringLength(200)]
    public string Name { get; init; } = string.Empty;
}

public sealed class AdministrationSuspension
{
    [Required]
    [RegularExpression("none|temporary|permanent")]
    public string Mode { get; init; } = string.Empty;

    [Range(1, 8760)]
    public int? Hours { get; init; }

    [StringLength(200)]
    public string? Reason { get; init; }
}
