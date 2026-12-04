using System.Text.Json;
using IMApp.Application.DesktopUpdates;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController, AllowAnonymous]
[Route("api/desktop-updates/windows-x64")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class DesktopUpdateFeedController(IDesktopReleaseService releases, IDesktopReleaseStore store) : ControllerBase
{
    [HttpGet("latest")]
    public async Task<ApiResponse<SignedDesktopUpdate?>> Latest(CancellationToken cancellationToken) =>
        ApiResponse<SignedDesktopUpdate?>.SuccessResult(await releases.LatestAsync(cancellationToken));

    // Public bootstrap material for build operators. Installed clients only trust their pinned copy.
    [HttpGet("public-key")]
    public ApiResponse<string> PublicKey() => ApiResponse<string>.SuccessResult(store.PublicKey);

    [HttpGet("releases/{id:guid}/latest.yml")]
    public async Task<IActionResult> Manifest(Guid id, CancellationToken cancellationToken)
    {
        var manifest = await releases.ManifestAsync(id, cancellationToken);
        // JSON is a YAML subset; serialize plain notes rather than interpolating user text into YAML.
        return Content(JsonSerializer.Serialize(new {
            version = manifest.Version, releaseDate = manifest.ReleaseDate, releaseNotes = manifest.ReleaseNotes,
            path = manifest.Path, sha512 = manifest.Sha512,
            files = new[] { new { url = manifest.Path, sha512 = manifest.Sha512, size = manifest.Size } }
        }), "application/yaml");
    }

    [HttpGet("releases/{id:guid}/{name}")]
    public async Task<IActionResult> Download(Guid id, string name, CancellationToken cancellationToken)
    {
        var artifact = await releases.DownloadAsync(id, name, cancellationToken);
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(artifact.Content, "application/octet-stream", artifact.Name, enableRangeProcessing: true);
    }
}
