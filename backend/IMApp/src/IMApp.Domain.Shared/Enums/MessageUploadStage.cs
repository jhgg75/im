namespace IMApp.Domain.Enums;

public enum MessageUploadStage
{
    Uploading = 0,
    Processing = 1,
    Failed = 2,
    Cancelled = 3,
    Completed = 4
}
