using IMApp.Domain.Enums;

namespace IMApp.Application.DTOs.Responses;

public sealed record MessageUploadProgressResponse(
    Guid UploadId,
    Guid ConversationId,
    Guid SenderId,
    string SenderName,
    string? SenderAvatar,
    long UploadedBytes,
    long TotalBytes,
    int Percent,
    double Duration,
    MessageUploadStage Stage,
    DateTime UpdatedAtUtc);
