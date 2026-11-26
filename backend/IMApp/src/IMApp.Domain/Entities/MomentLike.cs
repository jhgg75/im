using Volo.Abp.Domain.Entities;
namespace IMApp.Domain.Entities;

public class MomentLike : Entity<Guid>
{
    public Guid MomentId { get; private set; }
    public Guid UserId { get; private set; }
    public DateTime CreatedAt { get; private set; }

    public Moment Moment { get; private set; } = null!;
    public User User { get; private set; } = null!;

    private MomentLike()
    {
    }

    public static MomentLike Create(Guid momentId, Guid userId)
    {
        return new MomentLike
        {
            Id = Guid.NewGuid(),
            MomentId = momentId,
            UserId = userId,
            CreatedAt = DateTime.UtcNow
        };
    }
}
