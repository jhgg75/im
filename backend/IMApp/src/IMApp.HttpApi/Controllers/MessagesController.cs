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

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/messages")]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
public class MessagesController : ControllerBase
{
    private readonly IMessageService _messageService;
    private readonly IMessageMediaStore _media;
    private readonly IProtectedMessageMedia _protectedMedia;
    private readonly IChatWireProtection _wire;
    private static readonly FileExtensionContentTypeProvider MediaTypes = new();

    public MessagesController(IMessageService messageService, IMessageMediaStore media, IProtectedMessageMedia protectedMedia,
        IChatWireProtection wire)
    {
        _messageService = messageService;
        _media = media;
        _protectedMedia = protectedMedia;
        _wire = wire;
    }

    [HttpGet("session")]
    public ApiResponse<ChatWireSession> Session() =>
        ApiResponse<ChatWireSession>.SuccessResult(_wire.CreateSession(GetCurrentUserId()));

    [HttpPost]
    [RequestSizeLimit(1_100_000)]
    public async Task<ApiResponse<ChatEnvelope>> Send([FromBody] ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<SendMessageRequest>(userId, "send", envelope);
        request.Content = await _protectedMedia.ResolveSendReferenceAsync(userId, request.MessageType, request.Content, cancellationToken);
        var result = await _messageService.SendAsync(userId, request, cancellationToken);
        return Protect("send", _protectedMedia.Project(userId, result));
    }

    [HttpPost("upload")]
    [StreamMultipart]
    [RequestSizeLimit(101 * 1024 * 1024)]
    public async Task<IActionResult> Upload(CancellationToken cancellationToken, [FromQuery] bool asFile = false)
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
                    return asFile
                        ? await SaveFileUploadAsync(file, cancellationToken)
                        : await SaveUploadAsync(file, cancellationToken);
                }
            }
        }
        catch (InvalidDataException exception)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult(exception.Message));
        }

        return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("请选择要发送的文件"));
    }

    private async Task<IActionResult> SaveFileUploadAsync(FileMultipartSection file, CancellationToken cancellationToken)
    {
        var originalName = Path.GetFileName(file.FileName.Replace('\\', '/'));
        originalName = string.Concat(originalName.Select(character => char.IsControl(character) || "<>:\"/\\|?*".Contains(character) ? '_' : character));
        if (originalName.Length > 180)
        {
            var extension = Path.GetExtension(originalName);
            extension = extension.Length <= 20 ? extension : string.Empty;
            var prefix = originalName[..(180 - extension.Length)];
            if (char.IsHighSurrogate(prefix[^1]))
            {
                prefix = prefix[..^1];
            }
            originalName = prefix + extension;
        }
        originalName = originalName.Trim().TrimEnd('.', ' ');
        if (string.IsNullOrWhiteSpace(originalName))
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("请选择要发送的文件"));
        }

        var fileId = Guid.NewGuid().ToString("N");
        // Ordinary attachments are opaque bytes, never executable or inline web content.
        var storedName = $"{GetCurrentUserId():N}_{fileId}.bin";
        var size = await _media.SaveAsync("files", storedName, file.FileStream!, 100 * 1024 * 1024L, cancellationToken);
        return Ok(Protect("upload", new FileUploadResponse
        {
            FileId = fileId,
            FileName = originalName,
            FileSize = size,
            ContentType = "application/octet-stream",
            MediaReference = _protectedMedia.CreateUploadReference("files", storedName, originalName)
        }));
    }

    private async Task<IActionResult> SaveUploadAsync(FileMultipartSection file, CancellationToken cancellationToken)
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

        var response = new FileUploadResponse
        {
            FileId = fileId,
            FileName = file.FileName,
            MediaReference = _protectedMedia.CreateUploadReference(subDirectory, fileName),
            FileSize = fileSize,
            ContentType = contentType
        };

        return Ok(Protect("upload", response));
    }

    [HttpPost("media")]
    public async Task<ApiResponse<ChatEnvelope>> RenewMedia(ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<MessageMediaRequest>(userId, "media", envelope);
        return Protect("media", await _protectedMedia.RenewAsync(userId, request.Reference, cancellationToken));
    }

    [AllowAnonymous]
    [HttpGet("media/{ticket}")]
    [HttpHead("media/{ticket}")]
    public async Task<IActionResult> Download(string ticket, CancellationToken cancellationToken)
    {
        if (await _protectedMedia.OpenAsync(ticket, cancellationToken) is not { } source)
        {
            return NotFound();
        }

        var contentType = MediaTypes.TryGetContentType(source.Name, out var mime) ? mime : "application/octet-stream";
        if (source.Category == "audios" && Path.GetExtension(source.Name).Equals(".webm", StringComparison.OrdinalIgnoreCase))
        {
            contentType = "audio/webm";
        }

        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        if (source.Category == "files")
        {
            return File(source.Stream, "application/octet-stream", source.DownloadName ?? "文件", enableRangeProcessing: true);
        }
        return File(source.Stream, contentType, enableRangeProcessing: true);
    }

    [HttpPost("read")]
    public async Task<ApiResponse<ChatEnvelope>> MarkRead([FromBody] ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var request = _wire.Open<MarkMessagesAsReadRequest>(GetCurrentUserId(), "read", envelope);
        var result = await _messageService.MarkAsReadAsync(GetCurrentUserId(), request, cancellationToken);
        return Protect("read", result);
    }

    [HttpPost("recall")]
    public async Task<ApiResponse<ChatEnvelope>> Recall([FromBody] ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var request = _wire.Open<RecallMessageRequest>(GetCurrentUserId(), "recall", envelope);
        var result = await _messageService.RecallAsync(GetCurrentUserId(), request, cancellationToken);
        return Protect("recall", result);
    }

    [HttpPost("history")]
    public async Task<ApiResponse<ChatEnvelope>> History([FromBody] ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<GetHistoryMessagesRequest>(userId, "history", envelope);
        request.Count = Math.Clamp(request.Count, 1, 100);
        var result = await _messageService.GetHistoryAsync(userId, request, cancellationToken);
        result.Messages = result.Messages.Select(message => _protectedMedia.Project(userId, message)).ToList();
        return Protect("history", result);
    }

    [HttpPost("search")]
    public async Task<ApiResponse<ChatEnvelope>> Search([FromBody] ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<SearchMessagesRequest>(userId, "search", envelope);
        var result = await _messageService.SearchAsync(userId, request, cancellationToken);
        return Protect("search", result.Select(message => _protectedMedia.Project(userId, message)));
    }

    [HttpGet("offline")]
    public async Task<ApiResponse<ChatEnvelope>> Offline(CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var result = await _messageService.GetOfflineMessagesAsync(userId, cancellationToken);
        return Protect("offline", result.Select(message => _protectedMedia.Project(userId, message)));
    }

    private ApiResponse<ChatEnvelope> Protect<T>(string purpose, T value) =>
        ApiResponse<ChatEnvelope>.SuccessResult(_wire.Seal(GetCurrentUserId(), purpose, value));

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
