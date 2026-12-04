using IMApp.Domain.Enums;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using Volo.Abp.Domain.Services;

namespace IMApp.Domain.Entities;

public class MomentManager : DomainService
{
    private readonly IMomentRepository _moments;

    public MomentManager(IMomentRepository moments)
    {
        _moments = moments;
    }

    public async Task<Moment> CreateAsync(Guid authorId, string content, string? imagesJson, MomentVisibility visibility,
        IReadOnlyCollection<Guid>? audienceUserIds, IReadOnlyCollection<Guid>? mentionUserIds, CancellationToken cancellationToken)
    {
        var moment = Moment.Create(authorId, content, imagesJson, visibility, audienceUserIds, mentionUserIds);
        var requested = moment.Recipients.Select(recipient => recipient.UserId).Distinct().ToArray();
        if (requested.Length > 0)
        {
            var eligible = await _moments.GetEligiblePublishContactIdsAsync(authorId, requested, cancellationToken);
            if (eligible.Count != requested.Length)
            {
                throw new ValidationException("部分好友已不可选择，请重新选择可见范围和提醒对象");
            }
        }
        return moment;
    }
}
