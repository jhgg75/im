using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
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
    private readonly IChunkedMessageUploadStore _chunked;
    private readonly IProtectedMessageMedia _protectedMedia;
    private readonly IChatWireProtection _wire;
    private static readonly FileExtensionContentTypeProvider MediaTypes = new();

    public MessagesController(IMessageService messageService, IMessageMediaStore media, IProtectedMessageMedia protectedMedia,
        IChatWireProtection wire, IChunkedMessageUploadStore chunked)
    {
        _messageService = messageService;
        _media = media;
        _chunked = chunked;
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
                    return await SaveUploadAsync(file, asFile, cancellationToken);
                }
            }
        }
        catch (InvalidDataException exception)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult(exception.Message));
        }

        return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult("请选择要发送的文件"));
    }

    [HttpPost("upload/check")]
    [RequestSizeLimit(4096)]
    public async Task<IActionResult> CheckUpload([FromBody] FindUploadRequest request, CancellationToken cancellationToken)
    {
        try
        {
            var name = MediaUploadPolicy.NormalizeFileName(request.FileName);
            var policy = MediaUploadPolicy.Resolve(name, request.ContentType, request.AsFile);
            if (request.Size > policy.MaxSize)
            {
                throw new InvalidDataException("聊天附件超出大小限制");
            }
            var existing = await _media.FindUploadAsync(GetCurrentUserId(), policy.Category, policy.Extension, request.Sha256, request.Size, cancellationToken);
            return Ok(Protect("upload", existing == null ? null : UploadResponse(policy, existing, name)));
        }
        catch (InvalidDataException exception)
        {
            return BadRequest(ApiResponse<FileUploadResponse>.ErrorResult(exception.Message));
        }
    }

    [HttpPost("upload/chunks")]
    [RequestSizeLimit(4096)]
    public async Task<IActionResult> StartChunkedUpload(StartChunkedUploadRequest request, CancellationToken cancellationToken)
    {
        try
        {
            var name = MediaUploadPolicy.NormalizeFileName(request.FileName);
            var policy = MediaUploadPolicy.Resolve(name, request.ContentType, request.AsFile, chunked: true);
            var progress = await _chunked.StartAsync(GetCurrentUserId(), request.UploadId, name, request.Size, policy, cancellationToken);
            return Ok(ApiResponse<ChunkedUploadProgress>.SuccessResult(progress));
        }
        catch (InvalidDataException exception)
        {
            return BadRequest(ApiResponse<ChunkedUploadProgress>.ErrorResult(exception.Message));
        }
    }

    [HttpPut("upload/chunks/{id:guid}/{part:long}")]
    [Consumes("application/octet-stream")]
    [RequestSizeLimit(IChunkedMessageUploadStore.PartSize)]
    public async Task<ApiResponse<ChunkedUploadProgress>> AppendUploadPart(Guid id, long part, CancellationToken cancellationToken) =>
        ApiResponse<ChunkedUploadProgress>.SuccessResult(await _chunked.AppendAsync(GetCurrentUserId(), id, part,
            Request.Body, Request.ContentLength, cancellationToken));

    [HttpPost("upload/chunks/{id:guid}/complete")]
    [RequestSizeLimit(4096)]
    public async Task<ApiResponse<ChatEnvelope>> CompleteChunkedUpload(Guid id, CancellationToken cancellationToken)
    {
        var result = await _chunked.CompleteAsync(GetCurrentUserId(), id, cancellationToken);
        return Protect("upload", UploadResponse(result.Policy, result.Upload, result.FileName));
    }

    private async Task<IActionResult> SaveUploadAsync(FileMultipartSection file, bool asFile, CancellationToken cancellationToken)
    {
        var originalName = MediaUploadPolicy.NormalizeFileName(file.FileName);
        var policy = MediaUploadPolicy.Resolve(originalName, file.Section.ContentType, asFile);
        var hash = Request.Headers["X-File-Sha256"].ToString();
        var sizeHeader = Request.Headers["X-File-Size"].ToString();
        long? size = null;
        if (hash.Length > 0 && (hash.Length != 64 || !hash.All(Uri.IsHexDigit)))
        {
            throw new InvalidDataException("文件校验参数无效");
        }
        if (sizeHeader.Length > 0)
        {
            if (!long.TryParse(sizeHeader, out var value) || value <= 0 || value > policy.MaxSize)
            {
                throw new InvalidDataException("聊天附件超出大小限制");
            }
            size = value;
        }
        var saved = await _media.SaveUploadAsync(GetCurrentUserId(), policy.Category, policy.Extension,
            file.FileStream!, policy.MaxSize, hash.Length == 0 ? null : hash, size, cancellationToken);
        return Ok(Protect("upload", UploadResponse(policy, saved, originalName)));
    }

    private FileUploadResponse UploadResponse(MediaUploadPolicy policy, StoredMediaUpload saved, string originalName) => new()
    {
        FileId = Path.GetFileNameWithoutExtension(saved.Name)[33..],
        FileName = originalName,
        FileSize = saved.Size,
        Sha256 = saved.Sha256,
        InstantUpload = saved.Reused,
        ContentType = policy.ContentType,
        MediaReference = _protectedMedia.CreateUploadReference(policy.Category, saved.Name, policy.Category == "files" ? originalName : null)
    };

    [HttpPost("media")]
    public async Task<ApiResponse<ChatEnvelope>> RenewMedia(ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<MessageMediaRequest>(userId, "media", envelope);
        return Protect("media", await _protectedMedia.RenewAsync(userId, request.Reference, cancellationToken));
    }

    [HttpPost("favorite-images")]
    [RequestSizeLimit(16384)]
    public async Task<ApiResponse<ChatEnvelope>> SaveFavoriteImage(ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<MessageMediaRequest>(userId, "favorite-image", envelope);
        return Protect("favorite-image", await _protectedMedia.SaveFavoriteImageAsync(userId, request.Reference, cancellationToken));
    }

    [HttpPost("favorite-images/link")]
    [RequestSizeLimit(16384)]
    public async Task<ApiResponse<ChatEnvelope>> RenewFavoriteImage(ChatEnvelope envelope, CancellationToken cancellationToken)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<MessageMediaRequest>(userId, "favorite-image", envelope);
        return Protect("favorite-image", await _protectedMedia.RenewFavoriteImageAsync(userId, request.Reference, cancellationToken));
    }

    [AllowAnonymous]
    [HttpGet("media/{ticket}/poster")]
    public async Task<IActionResult> VideoPoster(string ticket, [FromServices] IVideoPosterStore posters, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.XContentTypeOptions = "nosniff";
        var source = await _protectedMedia.OpenAsync(ticket, cancellationToken);
        if (source is null) return NotFound();
        await source.Stream.DisposeAsync();
        if (source.Category != "videos") return NotFound();
        if (posters.Open(source.Name) is { } cached) return File(cached, "image/jpeg");

        if (!await posters.GenerateAsync(source.Name, cancellationToken)) return NotFound();
        // A recall or membership change can arrive while the decoder is running.
        var current = await _protectedMedia.OpenAsync(ticket, cancellationToken);
        if (current is null) return NotFound();
        await current.Stream.DisposeAsync();
        return current.Category == "videos" && current.Name == source.Name && posters.Open(source.Name) is { } poster
            ? File(poster, "image/jpeg") : NotFound();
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
        if (source.Category == "videos")
        {
            // Let a browser cancel a partial stream when it seeks or leaves the conversation.
            Response.Headers["X-Accel-Buffering"] = "no";
            var identity = Encoding.UTF8.GetBytes(source.Name + ":" + source.Stream.Length);
            var tag = new EntityTagHeaderValue("\"" + Convert.ToHexString(SHA256.HashData(identity)) + "\"");
            return File(source.Stream, contentType, lastModified: null, entityTag: tag, enableRangeProcessing: true);
        }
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
