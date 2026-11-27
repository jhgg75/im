using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[Authorize]
[Route("api/users")]
public class UsersController : ControllerBase
{
    private readonly IUserService _userService;
    private readonly IWebHostEnvironment _environment;

    public UsersController(IUserService userService, IWebHostEnvironment environment)
    {
        _userService = userService;
        _environment = environment;
    }

    [HttpGet("me")]
    public async Task<ActionResult<ApiResponse<CurrentUserResponse>>> GetCurrent(CancellationToken cancellationToken)
    {
        var result = await _userService.GetCurrentUserAsync(GetCurrentUserId(), cancellationToken);
        return Ok(ApiResponse<CurrentUserResponse>.SuccessResult(result));
    }

    [HttpGet("{userId:guid}/profile-card")]
    [ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
    public async Task<ActionResult<ApiResponse<UserProfileCardResponse>>> GetProfileCard(Guid userId, CancellationToken cancellationToken)
    {
        var result = await _userService.GetProfileCardAsync(GetCurrentUserId(), userId, cancellationToken);
        return Ok(ApiResponse<UserProfileCardResponse>.SuccessResult(result));
    }

    [HttpPut("me")]
    public async Task<ActionResult<ApiResponse<UserResponse>>> UpdateProfile([FromBody] UpdateProfileRequest request, CancellationToken cancellationToken)
    {
        var result = await _userService.UpdateProfileAsync(GetCurrentUserId(), request, cancellationToken);
        return Ok(ApiResponse<UserResponse>.SuccessResult(result, "资料已更新"));
    }

    [HttpPost("me/avatar")]
    [RequestSizeLimit(5 * 1024 * 1024)]
    public async Task<ActionResult<ApiResponse<CurrentUserResponse>>> UploadAvatar([FromForm] IFormFile file, CancellationToken cancellationToken)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest(ApiResponse<CurrentUserResponse>.ErrorResult("请选择头像文件"));
        }

        if (!file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
        {
            return BadRequest(ApiResponse<CurrentUserResponse>.ErrorResult("头像必须是图片文件"));
        }

        var extension = Path.GetExtension(file.FileName);
        var safeExtension = string.IsNullOrWhiteSpace(extension) ? ".jpg" : extension.ToLowerInvariant();
        var allowedExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".jpg",
            ".jpeg",
            ".png",
            ".webp",
            ".gif"
        };

        if (!allowedExtensions.Contains(safeExtension))
        {
            return BadRequest(ApiResponse<CurrentUserResponse>.ErrorResult("仅支持 jpg、png、webp、gif 头像"));
        }

        var userId = GetCurrentUserId();
        var webRoot = _environment.WebRootPath;
        if (string.IsNullOrWhiteSpace(webRoot))
        {
            webRoot = Path.Combine(_environment.ContentRootPath, "wwwroot");
        }

        var avatarDirectory = Path.Combine(webRoot, "uploads", "avatars");
        Directory.CreateDirectory(avatarDirectory);

        var fileName = $"{userId:N}_{Guid.NewGuid():N}{safeExtension}";
        var filePath = Path.Combine(avatarDirectory, fileName);

        await using (var stream = System.IO.File.Create(filePath))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        var avatarPath = $"/uploads/avatars/{fileName}";
        var avatarUrl = $"{Request.Scheme}://{Request.Host}{avatarPath}";
        await _userService.UpdateProfileAsync(userId, new UpdateProfileRequest
        {
            Avatar = avatarUrl
        }, cancellationToken);

        var result = await _userService.GetCurrentUserAsync(userId, cancellationToken);
        return Ok(ApiResponse<CurrentUserResponse>.SuccessResult(result, "头像已更新"));
    }

    [HttpGet("search")]
    public async Task<ActionResult<ApiResponse<List<UserSearchResponse>>>> Search([FromQuery] string keyword, [FromQuery] int maxResults = 20, CancellationToken cancellationToken = default)
    {
        var result = await _userService.SearchAsync(GetCurrentUserId(), new SearchUsersRequest
        {
            Keyword = keyword,
            MaxResults = maxResults
        }, cancellationToken);

        return Ok(ApiResponse<List<UserSearchResponse>>.SuccessResult(result));
    }

    private Guid GetCurrentUserId()
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.Parse(value!);
    }
}
