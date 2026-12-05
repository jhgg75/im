namespace IMApp.Application.DTOs.Responses;

public sealed record ChunkedUploadProgress(int PartSize, long NextPart, long ReceivedBytes);
