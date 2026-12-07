namespace IMApp.Domain.Repositories;

public sealed record AdministrationUserQuery(string? Keyword, int Offset, int Limit,
    bool? IsOnline = null, string? AccountStatus = null, string? RegistrationSource = null,
    IReadOnlyCollection<Guid>? OnlineUserIds = null);
