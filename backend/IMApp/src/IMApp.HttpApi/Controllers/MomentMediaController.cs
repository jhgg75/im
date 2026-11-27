using System.Security.Claims;
using IMApp.Application.DTOs.Responses;
using IMApp.HttpApi.Filters;
using IMApp.HttpApi.Media;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/moments")]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
public sealed class MomentMediaController(IMomentMedia media) : ControllerBase
{
    [HttpPost("upload")]
    [StreamMultipart]
    [RequestSizeLimit(21 * 1024 * 1024)]
    public async Task<ActionResult<ApiResponse<MomentImageUploadResponse>>> Upload(CancellationToken cancellationToken)
    {
        if (!MediaTypeHeaderValue.TryParse(Request.ContentType, out var contentType) ||
            !string.Equals(contentType.MediaType.Value, "multipart/form-data", StringComparison.OrdinalIgnoreCase) ||
            HeaderUtilities.RemoveQuotes(contentType.Boundary).Value is not { Length: > 0 and <= 128 } boundary)
        {
            return BadRequest(ApiResponse<MomentImageUploadResponse>.ErrorResult("请选择要发表的图片"));
        }

        try
        {
            var reader = new MultipartReader(boundary, Request.Body);
            while (await reader.ReadNextSectionAsync(cancellationToken) is { } section)
            {
                if (section.AsFileSection() is not { Name: "file" } file)
                {
                    continue;
                }
                var userId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
                var result = await media.SaveUploadAsync(userId, file.FileName,
                    file.Section.ContentType ?? "application/octet-stream", file.FileStream!, cancellationToken);
                return Ok(ApiResponse<MomentImageUploadResponse>.SuccessResult(result));
            }
        }
        catch (InvalidDataException)
        {
            return BadRequest(ApiResponse<MomentImageUploadResponse>.ErrorResult("图片上传数据无效，请重新选择"));
        }
        return BadRequest(ApiResponse<MomentImageUploadResponse>.ErrorResult("请选择要发表的图片"));
    }

    [AllowAnonymous]
    [HttpGet("media/{ticket}")]
    [HttpHead("media/{ticket}")]
    public async Task<IActionResult> Download(string ticket, CancellationToken cancellationToken)
    {
        if (await media.OpenAsync(ticket, cancellationToken) is not { } image)
        {
            return NotFound();
        }
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
        return File(image.Stream, image.ContentType, enableRangeProcessing: true);
    }
}
