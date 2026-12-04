namespace IMApp.HttpApi.Media;

public interface IStickerAssetStore
{
    Task<StickerAssetDownload?> OpenAsync(string name, CancellationToken cancellationToken);
}
