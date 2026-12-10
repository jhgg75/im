using System.ComponentModel.DataAnnotations;
using IMApp.Domain.Enums;

namespace IMApp.Application.DTOs.Requests;

public sealed class UploadProgressRequest
{
    public Guid UploadId { get; set; }
    public Guid ConversationId { get; set; }
    [Range(typeof(long), "0", "9007199254740991")]
    public long UploadedBytes { get; set; }
    [Range(typeof(long), "1", "9007199254740991")]
    public long TotalBytes { get; set; }
    [Range(0, 86400)]
    public double Duration { get; set; }
    public MessageUploadStage Stage { get; set; }
}
