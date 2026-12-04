using System.Security.Claims;
using IMApp.Application.Stickers;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using IMApp.HttpApi.Media;

namespace IMApp.HttpApi.Controllers;

[ApiController, Authorize, Route("api/stickers")]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
public sealed class StickersController(IStickerLibraryService library, IStickerAssetStore assets) : ControllerBase
{
    [AllowAnonymous, HttpGet("assets/{name}")]
    [HttpHead("assets/{name}")]
    [ResponseCache(Duration = 31536000, Location = ResponseCacheLocation.Any)]
    public async Task<IActionResult> Asset(string name, CancellationToken cancellationToken)
    {
        try
        {
            var asset = await assets.OpenAsync(name, cancellationToken);
            if (asset == null) return NotFound();
            Response.Headers.XContentTypeOptions = "nosniff";
            Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            return File(asset.Stream, asset.ContentType, null, null, new Microsoft.Net.Http.Headers.EntityTagHeaderValue(asset.ETag), true);
        }
        catch (Exception error) when (error is HttpRequestException or InvalidDataException || error is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            Response.Headers.CacheControl = "no-store";
            return StatusCode(503, ApiResponse<object>.ErrorResult("表情暂时无法加载，请稍后重试"));
        }
    }

    [HttpGet("catalog")]
    public ApiResponse<StickerCatalogDto> Catalog() => ApiResponse<StickerCatalogDto>.SuccessResult(library.GetCatalog());

    [HttpGet("library")]
    public ApiResponse<StickerLibraryDto> Library() => ApiResponse<StickerLibraryDto>.SuccessResult(library.GetLibrary());

    [HttpGet("items")]
    public ApiResponse<PagedResponse<StickerItemDto>> Items([FromQuery] StickerItemsQuery query) => ApiResponse<PagedResponse<StickerItemDto>>.SuccessResult(library.GetItems(query));

    [HttpPost("resolve"), RequestSizeLimit(10000)]
    public ApiResponse<IReadOnlyList<StickerItemDto>> Resolve(ResolveStickersRequest request) => ApiResponse<IReadOnlyList<StickerItemDto>>.SuccessResult(library.ResolveItems(request));

    [HttpGet("packs/{id}/ids")]
    public ApiResponse<StickerPackIdsDto> PackIds(string id) => ApiResponse<StickerPackIdsDto>.SuccessResult(library.GetPackIds(id));

    [HttpGet("mine")]
    public async Task<ApiResponse<StickerSelectionDto>> Mine(CancellationToken cancellationToken) =>
        ApiResponse<StickerSelectionDto>.SuccessResult(await library.GetSelectionAsync(UserId, cancellationToken));

    [HttpPut("mine"), RequestSizeLimit(1_500_000)]
    public async Task<ApiResponse<StickerSelectionDto>> Save(SaveStickerSelectionRequest request, CancellationToken cancellationToken) =>
        ApiResponse<StickerSelectionDto>.SuccessResult(await library.SaveSelectionAsync(UserId, request, cancellationToken));

    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
}
