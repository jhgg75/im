namespace IMApp.Domain.Repositories;

public interface IOnlineUserPresence
{
    IReadOnlySet<Guid> GetOnlineUsers(IReadOnlyCollection<Guid>? userIds = null);
}
