using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;
using IMApp.Domain.Exceptions;

namespace IMApp.Domain.Entities;

public class Moment : Entity<Guid>, IAuditableEntity, ISoftDeletable
{
    public Guid UserId { get; private set; }
    public string Content { get; private set; } = string.Empty;
    public string? ImagesJson { get; private set; }
    public MomentVisibility Visibility { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }

    public User User { get; private set; } = null!;
    public ICollection<MomentLike> Likes { get; private set; } = new List<MomentLike>();
    public ICollection<MomentComment> Comments { get; private set; } = new List<MomentComment>();
    public ICollection<MomentRecipient> Recipients { get; private set; } = new List<MomentRecipient>();

    private Moment()
    {
    }

    public static Moment Create(Guid userId, string content, string? imagesJson = null,
        MomentVisibility visibility = MomentVisibility.Friends, IReadOnlyCollection<Guid>? audienceUserIds = null,
        IReadOnlyCollection<Guid>? mentionUserIds = null)
    {
        if (content?.Length > 500)
        {
            throw new InvalidOperationException("朋友圈内容最多 500 个字符");
        }
        if (string.IsNullOrWhiteSpace(content) && string.IsNullOrWhiteSpace(imagesJson))
        {
            throw new InvalidOperationException("朋友圈内容不能为空");
        }

        if (!Enum.IsDefined(visibility))
        {
            throw new ValidationException("请选择有效的朋友圈可见范围");
        }
        var audience = (audienceUserIds ?? []).Distinct().ToArray();
        var mentions = (mentionUserIds ?? []).Distinct().ToArray();
        if (audience.Length > MomentLimits.MaximumAudienceUsers || mentions.Length > MomentLimits.MaximumMentionUsers)
        {
            throw new ValidationException("可见范围最多选择 500 位好友，提醒最多选择 20 位好友");
        }
        if (audience.Concat(mentions).Any(id => id == Guid.Empty || id == userId))
        {
            throw new ValidationException("请选择有效的好友，不能选择自己");
        }
        var scoped = visibility is MomentVisibility.SelectedFriends or MomentVisibility.ExcludedFriends;
        if (scoped != (audience.Length > 0))
        {
            throw new ValidationException(scoped ? "请至少选择一位好友" : "当前可见范围不接受指定好友名单");
        }
        var moment = new Moment
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Content = (content ?? string.Empty).Trim(),
            ImagesJson = string.IsNullOrWhiteSpace(imagesJson) ? null : imagesJson,
            Visibility = visibility,
            CreatedAt = DateTime.UtcNow
        };
        foreach (var recipient in audience)
        {
            moment.Recipients.Add(MomentRecipient.Create(moment.Id, recipient, false));
        }
        foreach (var recipient in mentions)
        {
            if (!moment.IncludesViewer(recipient))
            {
                throw new ValidationException("提醒对象必须有权查看这条动态");
            }
            moment.Recipients.Add(MomentRecipient.Create(moment.Id, recipient, true));
        }
        return moment;
    }

    public bool IncludesViewer(Guid userId)
    {
        if (UserId == userId)
        {
            return true;
        }
        var selected = Recipients.Any(recipient => !recipient.IsMention && recipient.UserId == userId);
        return Visibility switch
        {
            MomentVisibility.Friends => true,
            MomentVisibility.SelectedFriends => selected,
            MomentVisibility.ExcludedFriends => !selected,
            _ => false
        };
    }

    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
    }
}
