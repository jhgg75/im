using Volo.Abp.Domain.Entities;
namespace IMApp.Domain.Entities;

public class MomentComment : Entity<Guid>
{
    public Guid MomentId { get; private set; }
    public Guid UserId { get; private set; }
    public string Content { get; private set; } = string.Empty;
    public DateTime CreatedAt { get; private set; }

    public Moment Moment { get; private set; } = null!;
    public User User { get; private set; } = null!;

    private MomentComment()
    {
    }

    public static MomentComment Create(Guid momentId, Guid userId, string content)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            throw new InvalidOperationException("评论内容不能为空");
        }

        return new MomentComment
        {
            Id = Guid.NewGuid(),
            MomentId = momentId,
            UserId = userId,
            Content = content.Trim(),
            CreatedAt = DateTime.UtcNow
        };
    }
}
