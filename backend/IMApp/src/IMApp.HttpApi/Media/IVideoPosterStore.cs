namespace IMApp.HttpApi.Media;

public interface IVideoPosterStore
{
    Stream? Open(string videoName);
    Task<bool> GenerateAsync(string videoName, CancellationToken cancellationToken);
}
