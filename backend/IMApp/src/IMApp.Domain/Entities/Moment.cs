using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;

namespace IMApp.Domain.Entities;

public class Moment : Entity<Guid>, IAuditableEntity, ISoftDeletable
{
    public Guid UserId { get; private set; }
    public string Content { get; private set; } = string.Empty;
    public string? ImagesJson { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }

    public User User { get; private set; } = null!;
    public ICollection<MomentLike> Likes { get; private set; } = new List<MomentLike>();
    public ICollection<MomentComment> Comments { get; private set; } = new List<MomentComment>();

    private Moment()
    {
    }

    public static Moment Create(Guid userId, string content, string? imagesJson = null)
    {
        if (content?.Length > 500)
        {
            throw new InvalidOperationException("朋友圈内容最多 500 个字符");
        }
        if (string.IsNullOrWhiteSpace(content) && string.IsNullOrWhiteSpace(imagesJson))
        {
            throw new InvalidOperationException("朋友圈内容不能为空");
        }

        return new Moment
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Content = (content ?? string.Empty).Trim(),
            ImagesJson = string.IsNullOrWhiteSpace(imagesJson) ? null : imagesJson,
            CreatedAt = DateTime.UtcNow
        };
    }

    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
    }
}
