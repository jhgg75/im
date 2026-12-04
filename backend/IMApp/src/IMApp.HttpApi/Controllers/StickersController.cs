using System.Security.Claims;
using IMApp.Application.Stickers;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController, Authorize, Route("api/stickers")]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
public sealed class StickersController(IStickerLibraryService library) : ControllerBase
{
    [HttpGet("catalog")]
    public ApiResponse<StickerCatalogDto> Catalog() => ApiResponse<StickerCatalogDto>.SuccessResult(library.GetCatalog());

    [HttpGet("mine")]
    public async Task<ApiResponse<StickerSelectionDto>> Mine(CancellationToken cancellationToken) =>
        ApiResponse<StickerSelectionDto>.SuccessResult(await library.GetSelectionAsync(UserId, cancellationToken));

    [HttpPut("mine"), RequestSizeLimit(100_000)]
    public async Task<ApiResponse<StickerSelectionDto>> Save(SaveStickerSelectionRequest request, CancellationToken cancellationToken) =>
        ApiResponse<StickerSelectionDto>.SuccessResult(await library.SaveSelectionAsync(UserId, request, cancellationToken));

    private Guid UserId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
}
