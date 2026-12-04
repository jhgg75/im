namespace IMApp.HttpApi.Media;

public sealed record StoredMediaUpload(string Name, long Size, string Sha256, bool Reused);
