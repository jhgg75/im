using IMApp.Domain.Exceptions;
using Volo.Abp.Domain.Entities;

namespace IMApp.Domain.Entities;

public class SystemAnnouncement : Entity<Guid>
{
    public string Title { get; private set; } = string.Empty;
    public string Content { get; private set; } = string.Empty;
    public bool IsPublished { get; private set; }
    public DateTime CreatedAt { get; private set; }
    public DateTime UpdatedAt { get; private set; }
    public DateTime? PublishedAt { get; private set; }
    public Guid Revision { get; private set; }

    private SystemAnnouncement() { }

    public SystemAnnouncement(Guid id, string title, string content, DateTime now) : base(id)
    {
        CreatedAt = now;
        Edit(title, content, now);
    }

    public bool Edit(string title, string content, DateTime now)
    {
        title = title.Trim();
        content = content.Trim();
        if (title.Length is < 1 or > 80) throw new ValidationException("公告标题需为 1 至 80 个字符");
        if (content.Length is < 1 or > 2000) throw new ValidationException("公告正文需为 1 至 2000 个字符");
        if (Title == title && Content == content) return false;

        Title = title;
        Content = content;
        UpdateRevision(now);
        return true;
    }

    public bool SetPublished(bool publish, DateTime now)
    {
        if (IsPublished == publish) return false;
        IsPublished = publish;
        if (publish) PublishedAt = now;
        UpdateRevision(now);
        return true;
    }

    public void VerifyRevision(Guid expectedRevision)
    {
        if (Revision != expectedRevision) throw new DuplicateException("公告已被修改，请刷新后重试");
    }

    public void EnsureDeletable()
    {
        if (IsPublished) throw new ValidationException("请先下线公告再删除");
    }

    private void UpdateRevision(DateTime now)
    {
        Revision = Guid.NewGuid();
        UpdatedAt = now;
    }
}
