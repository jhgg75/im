using System.Security.Claims;
using IMApp.HttpApi.Filters;
using IMApp.HttpApi.Media;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;
using Microsoft.Extensions.Configuration;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/messages")]
public class MessagesController : ControllerBase
{
    private readonly IMessageService _messageService;
    private readonly IMessageMediaStore _media;
    private readonly string? _mediaPublicOrigin;
    private static readonly FileExtensionContentTypeProvider MediaTypes = new();

    public MessagesController(IMessageService messageService, IMessageMediaStore media, IConfiguration configuration)
    {
        _messageService = messageService;
        _media = media;
        _mediaPublicOrigin = configuration["ChatEncryption:PublicOrigin"]?.TrimEnd('/');
    }

    [HttpPost]
    public async Task<ActionResult<ApiResponse<MessageResponse>>> Send([FromBody] SendMessageRequest request, CancellationToken cancellationToken)
    {
        var result = await _messageService.SendAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<MessageResponse>.SuccessResult(result));
    }

    [HttpPost("upload")]
    [StreamMultipart]
    [RequestSizeLimit(101 * 1024 * 1024)]
    public async Task<ActionResult<ApiResponse<FileUploadResponse>>> Upload(CancellationToken cancellationToken)
    {
        if (!MediaTypeHeaderValue.TryParse(Request.ContentType, out var formType) ||
            !string.Equals(formType.MediaType.Value, "multipart/form-data", StringComparison.OrdinalIgnoreCase) ||
            HeaderUtilities.RemoveQuotes(formType.Boundary).Value is not { Length: > 0 and <= 128 } boundary)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("请选择要发送的文件"));
        }

        try
        {
            var reader = new MultipartReader(boundary, Request.Body);
            while (await reader.ReadNextSectionAsync(cancellationToken) is { } section)
            {
                if (section.AsFileSection() is { } file && file.Name == "file")
                {
                    return await SaveUploadAsync(file, cancellationToken);
                }
            }
        }
        catch (InvalidDataException exception)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult(exception.Message));
        }

        return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("请选择要发送的文件"));
    }

    private async Task<ActionResult<ApiResponse<FileUploadResponse>>> SaveUploadAsync(FileMultipartSection file, CancellationToken cancellationToken)
    {
        var extension = Path.GetExtension(file.FileName);
        var contentType = file.Section.ContentType ?? "application/octet-stream";
        var normalizedExtension = extension?.ToLowerInvariant() ?? string.Empty;
        var imageExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".jpg", ".jpeg", ".png", ".webp", ".gif" };
        var videoExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp4", ".mov", ".m4v", ".webm" };
        var audioExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".webm", ".amr" };

        var isImage = contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase) || imageExtensions.Contains(normalizedExtension);
        var isVideo = contentType.StartsWith("video/", StringComparison.OrdinalIgnoreCase) || videoExtensions.Contains(normalizedExtension);
        var isAudio = contentType.StartsWith("audio/", StringComparison.OrdinalIgnoreCase) ||
            (!contentType.StartsWith("video/", StringComparison.OrdinalIgnoreCase) && audioExtensions.Contains(normalizedExtension));
        if (!isImage && !isVideo && !isAudio)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("仅支持发送图片、视频或语音"));
        }

        var maxSize = isImage ? 20 * 1024 * 1024L : isAudio ? 20 * 1024 * 1024L : 100 * 1024 * 1024L;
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

        var subDirectory = isImage ? "images" : isAudio ? "audios" : "videos";
        var fileId = Guid.NewGuid().ToString("N");
        var fileName = $"{GetCurrentUserId():N}_{fileId}{safeExtension}";
        var fileSize = await _media.SaveAsync(subDirectory, fileName, file.FileStream!, maxSize, cancellationToken);

        var relativePath = $"/uploads/messages/{subDirectory}/{fileName}";
        var publicOrigin = string.IsNullOrWhiteSpace(_mediaPublicOrigin)
            ? $"{Request.Scheme}://{Request.Host}"
            : _mediaPublicOrigin;
        var response = new FileUploadResponse
        {
            FileId = fileId,
            FileName = file.FileName,
            FileUrl = $"{publicOrigin}{relativePath}",
            FileSize = fileSize,
            ContentType = contentType
        };

        return Ok(ApiResponse<FileUploadResponse>.SuccessResult(response, "上传成功"));
    }

    [AllowAnonymous]
    [HttpGet("/uploads/messages/{category}/{name}")]
    public IActionResult Download(string category, string name)
    {
        if (!MessageMediaName.IsValid(category, name) || _media.Open(category, name) is not { } source)
        {
            return NotFound();
        }

        var contentType = MediaTypes.TryGetContentType(name, out var mime) ? mime : "application/octet-stream";
        if (category == "audios" && Path.GetExtension(name).Equals(".webm", StringComparison.OrdinalIgnoreCase))
        {
            contentType = "audio/webm";
        }

        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(source, contentType, enableRangeProcessing: true);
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
