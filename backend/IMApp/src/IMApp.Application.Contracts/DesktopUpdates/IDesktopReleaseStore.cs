namespace IMApp.Application.DesktopUpdates;

public interface IDesktopReleaseStore
{
    Task<DesktopArtifact> SaveAsync(Guid releaseId, string kind, Stream stream, CancellationToken cancellationToken);
    Stream Open(Guid releaseId, string kind, string sha512);
    bool Exists(Guid releaseId, string kind, string sha512);
    string PublicKey { get; }
    string Sign(byte[] payload);
}
