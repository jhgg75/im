using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DTOs.Requests;

public sealed class FindUploadRequest
{
    [Required, RegularExpression("^[a-fA-F0-9]{64}$")]
    public string Sha256 { get; set; } = string.Empty;
    [Range(1, 100 * 1024 * 1024)]
    public long Size { get; set; }
    [Required, StringLength(240)]
    public string FileName { get; set; } = string.Empty;
    [StringLength(120)]
    public string ContentType { get; set; } = "application/octet-stream";
    public bool AsFile { get; set; }
}
