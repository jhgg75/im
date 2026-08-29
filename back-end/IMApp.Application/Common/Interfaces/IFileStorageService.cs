namespace IMApp.Application.Common.Interfaces;

/// <summary>
/// 文件存储服务接口
/// </summary>
public interface IFileStorageService
{
    Task<string> SaveFileAsync(byte[] fileData, string fileName, string contentType, CancellationToken cancellationToken = default);
    Task<string> SaveFileAsync(Stream fileStream, string fileName, string contentType, CancellationToken cancellationToken = default);
    Task<byte[]> GetFileAsync(string filePath, CancellationToken cancellationToken = default);
    Task<Stream> GetFileStreamAsync(string filePath, CancellationToken cancellationToken = default);
    Task<bool> DeleteFileAsync(string filePath, CancellationToken cancellationToken = default);
    Task<bool> FileExistsAsync(string filePath, CancellationToken cancellationToken = default);
    string GetFileUrl(string filePath);
}
