namespace IMApp.Application.DTOs.Responses;

public sealed class MomentImageUploadResponse
{
    public string Reference { get; set; } = string.Empty;
    public long FileSize { get; set; }
    public string ContentType { get; set; } = string.Empty;
}
