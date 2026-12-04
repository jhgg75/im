using Volo.Abp.Domain.Entities;

namespace IMApp.Domain.Entities;

public class MomentRecipient : Entity<Guid>
{
    public Guid MomentId { get; private set; }
    public Guid UserId { get; private set; }
    public bool IsMention { get; private set; }
    public Moment Moment { get; private set; } = null!;

    private MomentRecipient()
    {
    }

    internal static MomentRecipient Create(Guid momentId, Guid userId, bool isMention)
    {
        return new MomentRecipient
        {
            Id = Guid.NewGuid(),
            MomentId = momentId,
            UserId = userId,
            IsMention = isMention
        };
    }
}
