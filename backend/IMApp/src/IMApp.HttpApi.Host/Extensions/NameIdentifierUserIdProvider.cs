using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;

namespace IMApp.HttpApi.Host.Extensions;

public class NameIdentifierUserIdProvider : IUserIdProvider
{
    public string? GetUserId(HubConnectionContext connection)
    {
        return connection.User?.FindFirstValue(ClaimTypes.NameIdentifier);
    }
}
