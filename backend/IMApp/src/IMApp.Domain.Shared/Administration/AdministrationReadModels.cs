namespace IMApp.Domain.Administration;

public sealed record AdministrationOverview(int Users, int Groups, long Messages);
public sealed record ManagedUser(Guid Id, string Username, string? Nickname, DateTime CreatedAt, DateTime? LastSeenAt);
public sealed record ManagedGroup(Guid Id, string? Title, string? Creator, int MemberCount, DateTime CreatedAt);
