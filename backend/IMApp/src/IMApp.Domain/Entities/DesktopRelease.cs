using IMApp.Domain.Exceptions;
using Volo.Abp.Domain.Entities;

namespace IMApp.Domain.Entities;

public class DesktopRelease : Entity<Guid>
{
    public string Version { get; private set; } = "";
    public int Major { get; private set; }
    public int Minor { get; private set; }
    public int Patch { get; private set; }
    public string Notes { get; private set; } = "";
    public DateTime CreatedAt { get; private set; }
    public Guid CreatedBy { get; private set; }
    public bool IsPublished { get; private set; }
    public bool WasPublished { get; private set; }
    public DateTime? PublishedAt { get; private set; }
    public string? InstallerSha512 { get; private set; }
    public long InstallerSize { get; private set; }
    public string? BlockmapSha512 { get; private set; }
    public long BlockmapSize { get; private set; }
    public Guid Revision { get; private set; }
    public string InstallerName => $"IM-Setup-{Version}-x64.exe";

    private DesktopRelease() { }

    public DesktopRelease(Guid id, string version, string notes, Guid createdBy) : base(id)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(version, @"^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$"))
        {
            throw new ValidationException("版本号应为三段数字，例如 1.0.11");
        }
        if (string.IsNullOrWhiteSpace(notes) || notes.Trim().Length > 8000)
        {
            throw new ValidationException("请填写 1 至 8000 字的更新说明");
        }
        var parts = version.Split('.').Select(int.Parse).ToArray();
        Version = version; Major = parts[0]; Minor = parts[1]; Patch = parts[2];
        Notes = notes.Trim(); CreatedAt = DateTime.UtcNow; CreatedBy = createdBy; Revision = Guid.NewGuid();
    }

    public void EnsureDraft()
    {
        if (WasPublished) throw new ValidationException("已发布过的版本不能修改安装包，请创建新版本");
    }

    public void SetArtifact(string kind, string sha512, long size)
    {
        EnsureDraft();
        if (kind == "installer") { InstallerSha512 = sha512; InstallerSize = size; }
        else if (kind == "blockmap") { BlockmapSha512 = sha512; BlockmapSize = size; }
        else throw new ValidationException("不支持的更新文件类型");
        Revision = Guid.NewGuid();
    }

    public void Publish(string? latestVersion)
    {
        EnsureDraft();
        if (latestVersion != null && System.Version.Parse(Version) <= System.Version.Parse(latestVersion)) throw new ValidationException("发布版本必须高于当前已发布版本");
        if (InstallerSha512 == null || BlockmapSha512 == null) throw new ValidationException("请先上传安装包及对应的 blockmap 文件");
        IsPublished = true; WasPublished = true; PublishedAt = DateTime.UtcNow; Revision = Guid.NewGuid();
    }

    public void Withdraw()
    {
        IsPublished = false; Revision = Guid.NewGuid();
    }
}
