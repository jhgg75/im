namespace IMApp.Application.DesktopUpdates;

public sealed record DesktopReleaseDto(Guid Id, string Version, string Notes, DateTime CreatedAt,
    bool IsPublished, bool WasPublished, DateTime? PublishedAt, string InstallerName,
    long InstallerSize, long BlockmapSize);
