using IMApp.Application.Common.Interfaces;
using IMApp.Domain.Repositories;
using Volo.Abp.Application.Services;

namespace IMApp.Application.Administration;

public interface IAdministrationAccess
{
    bool IsGranted(Guid userId);
}

public interface IAdministrationTokenIssuer
{
    AdministrationSession Issue(Guid userId, string username, string? nickname, Guid? sessionStamp);
}

public class AdministrationAuthenticationAppService(
    IUserRepository users,
    IIdentityService identity,
    IAdministrationAccess access,
    IAdministrationTokenIssuer tokens) : ApplicationService, IAdministrationAuthenticationAppService
{
    public virtual async Task<AdministrationSession?> SignInAsync(
        AdministrationLogin request, CancellationToken cancellationToken)
    {
        var user = await users.GetByUsernameAsync(request.Username.Trim(), cancellationToken);
        if (user == null ||
            !identity.VerifyPassword(request.Password, user.PasswordHash, user.Salt) ||
            !access.IsGranted(user.Id) || user.IsSuspendedAt(DateTime.UtcNow))
        {
            return null;
        }

        return tokens.Issue(user.Id, user.Username, user.Nickname, user.SessionStamp);
    }
}
