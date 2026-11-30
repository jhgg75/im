using System.Text.Json;
using IMApp.Application.Administration;
using IMApp.Application.DesktopUpdates;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using Microsoft.AspNetCore.Authorization;
using Volo.Abp.Application.Services;
using Volo.Abp.Validation;

namespace IMApp.Application.DesktopUpdates;

public class DesktopReleaseService(
    IDesktopReleaseRepository releases,
    IDesktopReleaseStore store) : ApplicationService, IDesktopReleaseService
{
    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<PagedResponse<DesktopReleaseDto>> ListAsync(int page, int size, CancellationToken cancellationToken)
    {
        if (page < 1 || page > 1_000_000 || size < 1 || size > 100) throw new ValidationException("分页参数无效");
        var result = await releases.ListAsync(page, size, cancellationToken);
        return new PagedResponse<DesktopReleaseDto> { Items = result.Items.Select(ToDto).ToList(), TotalCount = result.Total, PageNumber = page, PageSize = size };
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<DesktopReleaseDto> CreateAsync(CreateDesktopRelease request, CancellationToken cancellationToken)
    {
        var release = new DesktopRelease(GuidGenerator.Create(), request.Version, request.Notes, CurrentUser.Id ?? throw new UnauthorizedException("请先登录管理员账号"));
        if (await releases.FindVersionAsync(request.Version, cancellationToken) != null) throw new DuplicateException("版本号已存在");
        await releases.AddAsync(release, cancellationToken);
        return ToDto(release);
    }

    [Authorize(AdministrationPermissions.Access)]
    [DisableValidation] // Stream properties cannot be traversed by DTO validation; validate upload metadata below.
    public virtual async Task<DesktopReleaseDto> SaveArtifactAsync(Guid id, string kind, string fileName, Stream stream, CancellationToken cancellationToken)
    {
        var release = await GetAsync(id, cancellationToken); release.EnsureDraft();
        var expected = kind == "installer" ? release.InstallerName : kind == "blockmap" ? release.InstallerName + ".blockmap" : throw new ValidationException("不支持的文件类型");
        if (!string.Equals(fileName, expected, StringComparison.Ordinal)) throw new ValidationException($"请选择与版本一致的文件：{expected}");
        var artifact = await store.SaveAsync(id, kind, stream, cancellationToken);
        release.SetArtifact(kind, artifact.Sha512, artifact.Size);
        await releases.SaveAsync(release, cancellationToken);
        return ToDto(release);
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task PublishAsync(Guid id, CancellationToken cancellationToken)
    {
        var release = await GetAsync(id, cancellationToken);
        var latest = await releases.LatestAsync(cancellationToken);
        if (release.InstallerSha512 == null || release.BlockmapSha512 == null ||
            !store.Exists(id, "installer", release.InstallerSha512) || !store.Exists(id, "blockmap", release.BlockmapSha512)) throw new ValidationException("更新文件不完整，请重新上传");
        // Ensure the durable signing key is available before exposing a release.
        _ = store.PublicKey;
        release.Publish(latest?.Version); await releases.SaveAsync(release, cancellationToken);
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task WithdrawAsync(Guid id, CancellationToken cancellationToken)
    {
        var release = await GetAsync(id, cancellationToken); release.Withdraw();
        await releases.SaveAsync(release, cancellationToken);
    }

    [AllowAnonymous]
    public virtual async Task<SignedDesktopUpdate?> LatestAsync(CancellationToken cancellationToken)
    {
        var latest = await releases.LatestAsync(cancellationToken);
        if (latest == null) return null;
        var payload = JsonSerializer.SerializeToUtf8Bytes(ToManifest(latest), new JsonSerializerOptions(JsonSerializerDefaults.Web));
        return new SignedDesktopUpdate(Convert.ToBase64String(payload), store.Sign(payload));
    }

    [AllowAnonymous]
    public virtual async Task<DesktopUpdateManifest> ManifestAsync(Guid id, CancellationToken cancellationToken)
    {
        var release = await GetAsync(id, cancellationToken);
        if (!release.IsPublished) throw new NotFoundException("此版本未发布或已撤回");
        return ToManifest(release);
    }

    [AllowAnonymous]
    public virtual async Task<(Stream Content, string Name)> DownloadAsync(Guid id, string name, CancellationToken cancellationToken)
    {
        var manifest = await ManifestAsync(id, cancellationToken);
        // electron-updater may request the previous version's blockmap under the new feed directory.
        var older = System.Text.RegularExpressions.Regex.Match(name, @"^IM-Setup-((0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5}))-x64\.exe\.blockmap$");
        if (older.Success && older.Groups[1].Value != manifest.Version)
        {
            var previous = await releases.FindVersionAsync(older.Groups[1].Value, cancellationToken);
            if (previous == null || !previous.IsPublished || previous.BlockmapSha512 == null || System.Version.Parse(previous.Version) >= System.Version.Parse(manifest.Version)) throw new NotFoundException("分块文件不存在");
            return (store.Open(previous.Id, "blockmap", previous.BlockmapSha512), name);
        }
        var kind = name == manifest.Path ? "installer" : name == manifest.Path + ".blockmap" ? "blockmap" : throw new NotFoundException("文件不存在");
        return (store.Open(id, kind, kind == "installer" ? manifest.Sha512 : manifest.BlockmapSha512), name);
    }

    private async Task<DesktopRelease> GetAsync(Guid id, CancellationToken cancellationToken) =>
        await releases.FindAsync(id, cancellationToken) ?? throw new NotFoundException("版本不存在");
    private static DesktopReleaseDto ToDto(DesktopRelease release) => new(release.Id, release.Version, release.Notes, release.CreatedAt,
        release.IsPublished, release.WasPublished, release.PublishedAt, release.InstallerName, release.InstallerSize, release.BlockmapSize);
    private static DesktopUpdateManifest ToManifest(DesktopRelease release) => new(release.Version, release.Notes, release.PublishedAt!.Value,
        release.InstallerName, release.InstallerSha512!, release.InstallerSize, release.BlockmapSha512!, release.BlockmapSize,
        $"/api/desktop-updates/windows-x64/releases/{release.Id:D}/");
}
