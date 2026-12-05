using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DTOs.Requests;

public sealed class StartChunkedUploadRequest
{
    public Guid UploadId { get; init; }

    [Required, StringLength(512)]
    public string FileName { get; init; } = string.Empty;

    [StringLength(128)]
    public string? ContentType { get; init; }

    public long Size { get; init; }
    public bool AsFile { get; init; }
}
