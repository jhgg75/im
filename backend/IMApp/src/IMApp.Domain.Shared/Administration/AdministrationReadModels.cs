namespace IMApp.Domain.Administration;

public sealed record AdministrationOverview(int Users, int Groups, long Messages, IReadOnlyList<AdministrationActivityDay> Activity);
public sealed record AdministrationActivityDay(DateOnly Date, long Users, long Groups, long Messages);
public sealed record ManagedUser(Guid Id, string Username, string? Nickname, DateTime CreatedAt, DateTime? LastSeenAt,
    bool PermanentlySuspended, DateTime? SuspendedUntil, string? SuspensionReason, bool IsAdministrator, bool IsExternalAccount, string RegistrationSource, bool IsOnline = false);
public sealed record ManagedGroup(Guid Id, string? Title, string? Creator, int MemberCount, DateTime CreatedAt,
    bool IsAdministrativelyRestricted, bool IsPermanentlyRestricted, DateTime? AdministrativeRestrictionUntil,
    string? AdministrativeRestrictionReason);
