namespace IMApp.Application.DTOs.Responses;

/// <summary>
/// API通用响应
/// </summary>
public class ApiResponse<T>
{
    public bool Success { get; set; }
    public string? Message { get; set; }
    public T? Data { get; set; }
    public List<string>? Errors { get; set; }

    public static ApiResponse<T> SuccessResult(T data, string? message = null)
    {
        return new ApiResponse<T>
        {
            Success = true,
            Message = message,
            Data = data
        };
    }

    public static ApiResponse<T> ErrorResult(string message, List<string>? errors = null)
    {
        return new ApiResponse<T>
        {
            Success = false,
            Message = message,
            Errors = errors
        };
    }
}

/// <summary>
/// 分页响应
/// </summary>
public class PagedResponse<T>
{
    public List<T> Items { get; set; } = new();
    public int PageNumber { get; set; }
    public int PageSize { get; set; }
    public int TotalCount { get; set; }
    public int TotalPages => (int)Math.Ceiling((double)TotalCount / PageSize);
    public bool HasPrevious => PageNumber > 1;
    public bool HasNext => PageNumber < TotalPages;
}

/// <summary>
/// 操作结果响应
/// </summary>
public class OperationResult
{
    public bool Success { get; set; }
    public string? Message { get; set; }

    public static OperationResult SuccessResult(string? message = null)
    {
        return new OperationResult { Success = true, Message = message };
    }

    public static OperationResult ErrorResult(string message)
    {
        return new OperationResult { Success = false, Message = message };
    }
}

/// <summary>
/// 文件上传响应
/// </summary>
public class FileUploadResponse
{
    public string Sha256 { get; set; } = string.Empty;
    public bool InstantUpload { get; set; }
    public string MediaReference { get; set; } = string.Empty;
    public string FileId { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public long FileSize { get; set; }
    public string ContentType { get; set; } = string.Empty;
}
