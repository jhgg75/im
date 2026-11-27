using Volo.Abp.Domain.Entities;
namespace IMApp.Domain.Entities;

public class MomentComment : Entity<Guid>
{
    public Guid MomentId { get; private set; }
    public Guid UserId { get; private set; }
    public string Content { get; private set; } = string.Empty;
    public Guid? ReplyToCommentId { get; private set; }
    public DateTime CreatedAt { get; private set; }

    public Moment Moment { get; private set; } = null!;
    public User User { get; private set; } = null!;
    public MomentComment? ReplyToComment { get; private set; }

    private MomentComment()
    {
    }

    public static MomentComment Create(Guid momentId, Guid userId, string content, MomentComment? replyToComment = null)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            throw new InvalidOperationException("评论内容不能为空");
        }
        var value = content.Trim();
        if (value.Length > 500)
        {
            throw new InvalidOperationException("评论内容最多 500 个字符");
        }
        if (replyToComment is not null && replyToComment.MomentId != momentId)
        {
            throw new InvalidOperationException("只能回复当前动态内的评论");
        }

        return new MomentComment
        {
            Id = Guid.NewGuid(),
            MomentId = momentId,
            UserId = userId,
            Content = value,
            ReplyToCommentId = replyToComment?.Id,
            ReplyToComment = replyToComment,
            CreatedAt = DateTime.UtcNow
        };
    }
}
