using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.API.Controllers;

[ApiController]
[Authorize]
[Route("api/messages")]
public class MessagesController : ControllerBase
{
    private readonly IMessageService _messageService;
    private readonly IWebHostEnvironment _environment;

    public MessagesController(IMessageService messageService, IWebHostEnvironment environment)
    {
        _messageService = messageService;
        _environment = environment;
    }

    [HttpPost]
    public async Task<ActionResult<ApiResponse<MessageResponse>>> Send([FromBody] SendMessageRequest request, CancellationToken cancellationToken)
    {
        var result = await _messageService.SendAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<MessageResponse>.SuccessResult(result));
    }

    [HttpPost("upload")]
    [RequestSizeLimit(100 * 1024 * 1024)]
    public async Task<ActionResult<ApiResponse<FileUploadResponse>>> Upload([FromForm] IFormFile file, CancellationToken cancellationToken)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("请选择要发送的文件"));
        }

        var extension = Path.GetExtension(file.FileName);
        var normalizedExtension = extension?.ToLowerInvariant() ?? string.Empty;
        var imageExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png", ".webp", ".gif" };
        var videoExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp4", ".mov", ".m4v", ".webm" };
        var audioExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".webm", ".amr" };

        var isImage = file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase) || imageExtensions.Contains(normalizedExtension);
        var isVideo = file.ContentType.StartsWith("video/", StringComparison.OrdinalIgnoreCase) || videoExtensions.Contains(normalizedExtension);
        var isAudio = file.ContentType.StartsWith("audio/", StringComparison.OrdinalIgnoreCase) || audioExtensions.Contains(normalizedExtension);
        if (!isImage && !isVideo && !isAudio)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("仅支持发送图片、视频或语音"));
        }

        var maxSize = isImage ? 20 * 1024 * 1024L : isAudio ? 20 * 1024 * 1024L : 100 * 1024 * 1024L;
        if (file.Length > maxSize)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult(isVideo ? "视频不能超过 100MB" : "文件不能超过 20MB"));
        }

        var safeExtension = string.IsNullOrWhiteSpace(extension) ? (isImage ? ".jpg" : isAudio ? ".mp3" : ".mp4") : normalizedExtension;
        var allowedExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".jpg", ".jpeg", ".png", ".webp", ".gif",
            ".mp4", ".mov", ".m4v", ".webm",
            ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".webm", ".amr"
        };

        if (!allowedExtensions.Contains(safeExtension))
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("文件格式不支持"));
        }

        var webRoot = _environment.WebRootPath;
        if (string.IsNullOrWhiteSpace(webRoot))
        {
            webRoot = Path.Combine(_environment.ContentRootPath, "wwwroot");
        }

        var subDirectory = isImage ? "images" : isAudio ? "audios" : "videos";
        var uploadDirectory = Path.Combine(webRoot, "uploads", "messages", subDirectory);
        Directory.CreateDirectory(uploadDirectory);

        var fileId = Guid.NewGuid().ToString("N");
        var fileName = $"{GetCurrentUserId():N}_{fileId}{safeExtension}";
        var filePath = Path.Combine(uploadDirectory, fileName);

        await using (var stream = System.IO.File.Create(filePath))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        var relativePath = $"/uploads/messages/{subDirectory}/{fileName}";
        var response = new FileUploadResponse
        {
            FileId = fileId,
            FileName = file.FileName,
            FileUrl = $"{Request.Scheme}://{Request.Host}{relativePath}",
            FileSize = file.Length,
            ContentType = file.ContentType
        };

        return Ok(ApiResponse<FileUploadResponse>.SuccessResult(response, "上传成功"));
    }

    [HttpPost("read")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> MarkRead([FromBody] MarkMessagesAsReadRequest request, CancellationToken cancellationToken)
    {
        var result = await _messageService.MarkAsReadAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result));
    }

    [HttpPost("recall")]
    public async Task<ActionResult<ApiResponse<OperationResult>>> Recall([FromBody] RecallMessageRequest request, CancellationToken cancellationToken)
    {
        var result = await _messageService.RecallAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<OperationResult>.SuccessResult(result));
    }

    [HttpPost("history")]
    public async Task<ActionResult<ApiResponse<MessageListResponse>>> History([FromBody] GetHistoryMessagesRequest request, CancellationToken cancellationToken)
    {
        var result = await _messageService.GetHistoryAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<MessageListResponse>.SuccessResult(result));
    }

    [HttpPost("search")]
    public async Task<ActionResult<ApiResponse<List<MessageResponse>>>> Search([FromBody] SearchMessagesRequest request, CancellationToken cancellationToken)
    {
        var result = await _messageService.SearchAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<List<MessageResponse>>.SuccessResult(result));
    }

    [HttpGet("offline")]
    public async Task<ActionResult<ApiResponse<List<OfflineMessageResponse>>>> Offline(CancellationToken cancellationToken)
    {
        var result = await _messageService.GetOfflineMessagesAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<List<OfflineMessageResponse>>.SuccessResult(result));
    }

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
