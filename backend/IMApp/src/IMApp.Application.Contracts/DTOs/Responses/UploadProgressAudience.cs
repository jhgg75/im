namespace IMApp.Application.DTOs.Responses;

public sealed record UploadProgressAudience(IReadOnlyList<Guid> UserIds, MessageUploadProgressResponse Progress);
