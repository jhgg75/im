using Volo.Abp.Domain.Entities;
namespace IMApp.Domain.Entities;

public class MomentNotification : Entity<Guid>
{
    public Guid OwnerUserId { get; private set; }
    public Guid ActorUserId { get; private set; }
    public Guid MomentId { get; private set; }
    public Guid? CommentId { get; private set; }
    public int Type { get; private set; }
    public bool IsRead { get; private set; }
    public DateTime CreatedAt { get; private set; }
    public DateTime? ReadAt { get; private set; }

    public User OwnerUser { get; private set; } = null!;
    public User ActorUser { get; private set; } = null!;
    public Moment Moment { get; private set; } = null!;
    public MomentComment? Comment { get; private set; }

    private MomentNotification()
    {
    }

    public static MomentNotification CreateLike(Guid ownerUserId, Guid actorUserId, Guid momentId)
    {
        return Create(ownerUserId, actorUserId, momentId, null, 1);
    }

    public static MomentNotification CreateComment(Guid ownerUserId, Guid actorUserId, Guid momentId, Guid commentId)
    {
        return Create(ownerUserId, actorUserId, momentId, commentId, 2);
    }

    public static MomentNotification CreateReply(Guid ownerUserId, Guid actorUserId, Guid momentId, Guid commentId)
    {
        if (ownerUserId == actorUserId)
        {
            throw new InvalidOperationException("不为自己创建回复提醒");
        }
        return Create(ownerUserId, actorUserId, momentId, commentId, 3);
    }

    public void MarkRead()
    {
        if (IsRead)
        {
            return;
        }

        IsRead = true;
        ReadAt = DateTime.UtcNow;
    }

    public static MomentNotification CreateMention(Guid ownerUserId, Guid actorUserId, Guid momentId)
    {
        if (ownerUserId == actorUserId)
        {
            throw new InvalidOperationException("不能提醒自己查看动态");
        }
        return Create(ownerUserId, actorUserId, momentId, null, 4);
    }

    private static MomentNotification Create(Guid ownerUserId, Guid actorUserId, Guid momentId, Guid? commentId, int type)
    {
        return new MomentNotification
        {
            Id = Guid.NewGuid(),
            OwnerUserId = ownerUserId,
            ActorUserId = actorUserId,
            MomentId = momentId,
            CommentId = commentId,
            Type = type,
            IsRead = false,
            CreatedAt = DateTime.UtcNow
        };
    }
}
