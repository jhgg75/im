using IMApp.Domain.Administration;

namespace IMApp.Domain.Repositories;

public interface IAdministrationQueries
{
    Task<AdministrationOverview> GetOverviewAsync(CancellationToken cancellationToken);
    Task<AdministrationResult<ManagedUser>> GetUsersAsync(AdministrationUserQuery request, CancellationToken cancellationToken);
    Task<AdministrationResult<ManagedGroup>> GetGroupsAsync(AdministrationQuery request, CancellationToken cancellationToken);
}

public sealed record AdministrationQuery(string? Keyword, int Offset, int Limit);
public sealed record AdministrationResult<T>(List<T> Items, int TotalCount);
