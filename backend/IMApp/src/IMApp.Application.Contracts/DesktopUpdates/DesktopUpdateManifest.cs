namespace IMApp.Application.DesktopUpdates;

public sealed record DesktopUpdateManifest(string Version, string ReleaseNotes, DateTime ReleaseDate,
    string Path, string Sha512, long Size, string BlockmapSha512, long BlockmapSize, string FeedPath);
