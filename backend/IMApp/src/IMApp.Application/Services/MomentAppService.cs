using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using System.Text.Json;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;

namespace IMApp.Application.Services;

public class MomentAppService : ApplicationService, IMomentService
{
    private readonly IMomentRepository _momentRepository;
    private readonly IContactRepository _contactRepository;
    private readonly IRealtimeNotifier _realtimeNotifier;

    public MomentAppService(
        IMomentRepository momentRepository,
        IContactRepository contactRepository,
        IRealtimeNotifier realtimeNotifier)
    {
        _momentRepository = momentRepository;
        _contactRepository = contactRepository;
        _realtimeNotifier = realtimeNotifier;
    }

    public virtual async Task<List<MomentResponse>> GetTimelineAsync(Guid currentUserId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        var contacts = await _contactRepository.GetByUserIdAsync(currentUserId, cancellationToken);
        var visibleUserIds = contacts
            .Where(x => !x.IsBlocked)
            .Select(x => x.ContactUserId)
            .ToList();

        var moments = await _momentRepository.GetTimelineAsync(currentUserId, visibleUserIds, page, pageSize, cancellationToken);
        return moments.Select(x => MapMoment(x, currentUserId)).ToList();
    }

    public virtual async Task<MomentResponse> CreateAsync(Guid currentUserId, CreateMomentRequest request, CancellationToken cancellationToken = default)
    {
        var images = request.Images
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Take(9)
            .ToList();

        var moment = Moment.Create(currentUserId, request.Content, images.Count > 0 ? JsonSerializer.Serialize(images) : null);
        await _momentRepository.AddAsync(moment, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var detail = await _momentRepository.GetDetailAsync(moment.Id, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态创建失败");

        return MapMoment(detail, currentUserId);
    }

    public virtual async Task<MomentResponse> ToggleLikeAsync(Guid currentUserId, Guid momentId, CancellationToken cancellationToken = default)
    {
        var moment = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态不存在");

        var existingLike = await _momentRepository.GetLikeAsync(momentId, currentUserId, cancellationToken);
        var liked = existingLike == null;

        if (liked)
        {
            await _momentRepository.AddLikeAsync(MomentLike.Create(momentId, currentUserId), cancellationToken);
            if (moment.UserId != currentUserId)
            {
                await _momentRepository.AddNotificationAsync(MomentNotification.CreateLike(moment.UserId, currentUserId, momentId), cancellationToken);
            }
        }
        else
        {
            await _momentRepository.RemoveLikeAsync(existingLike!, cancellationToken);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        if (liked && moment.UserId != currentUserId)
        {
            await NotifyMomentOwnerAsync(moment.UserId, cancellationToken);
        }

        var updated = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态不存在");
        return MapMoment(updated, currentUserId);
    }

    public virtual async Task<MomentCommentResponse> CommentAsync(Guid currentUserId, Guid momentId, CreateMomentCommentRequest request, CancellationToken cancellationToken = default)
    {
        var moment = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态不存在");

        var comment = MomentComment.Create(momentId, currentUserId, request.Content);
        await _momentRepository.AddCommentAsync(comment, cancellationToken);

        if (moment.UserId != currentUserId)
        {
            await _momentRepository.AddNotificationAsync(MomentNotification.CreateComment(moment.UserId, currentUserId, momentId, comment.Id), cancellationToken);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        if (moment.UserId != currentUserId)
        {
            await NotifyMomentOwnerAsync(moment.UserId, cancellationToken);
        }

        var updated = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态不存在");
        return MapMoment(updated, currentUserId).Comments.First(x => x.Id == comment.Id);
    }

    public virtual async Task<List<MomentNotificationResponse>> GetNotificationsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var notifications = await _momentRepository.GetNotificationsAsync(currentUserId, 30, cancellationToken);
        return notifications.Select(MapNotification).ToList();
    }

    public virtual async Task<MomentStatsResponse> GetStatsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        return new MomentStatsResponse
        {
            UnreadNotificationCount = await _momentRepository.GetUnreadNotificationCountAsync(currentUserId, cancellationToken)
        };
    }

    public virtual async Task<OperationResult> MarkNotificationsReadAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        await _momentRepository.MarkNotificationsReadAsync(currentUserId, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyMomentOwnerAsync(currentUserId, cancellationToken);
        return OperationResult.SuccessResult("朋友圈提醒已读");
    }

    private async Task NotifyMomentOwnerAsync(Guid ownerUserId, CancellationToken cancellationToken)
    {
        var unreadCount = await _momentRepository.GetUnreadNotificationCountAsync(ownerUserId, cancellationToken);
        await _realtimeNotifier.SendToUserAsync(ownerUserId.ToString(), "MomentNotificationChanged", new
        {
            unreadNotificationCount = unreadCount
        }, cancellationToken);
    }

    private static MomentResponse MapMoment(Moment moment, Guid currentUserId)
    {
        return new MomentResponse
        {
            Id = moment.Id,
            UserId = moment.UserId,
            Username = moment.User.Username,
            Nickname = moment.User.Nickname,
            Avatar = moment.User.Avatar,
            Content = moment.Content,
            Images = ParseImages(moment.ImagesJson),
            LikeCount = moment.Likes.Count,
            CommentCount = moment.Comments.Count,
            IsLikedByMe = moment.Likes.Any(x => x.UserId == currentUserId),
            Likes = moment.Likes
                .OrderBy(x => x.CreatedAt)
                .Select(x => new MomentLikeResponse
                {
                    UserId = x.UserId,
                    Username = x.User.Username,
                    Nickname = x.User.Nickname
                })
                .ToList(),
            Comments = moment.Comments
                .OrderBy(x => x.CreatedAt)
                .Select(x => new MomentCommentResponse
                {
                    Id = x.Id,
                    UserId = x.UserId,
                    Username = x.User.Username,
                    Nickname = x.User.Nickname,
                    Avatar = x.User.Avatar,
                    Content = x.Content,
                    CreatedAt = x.CreatedAt
                })
                .ToList(),
            CreatedAt = moment.CreatedAt
        };
    }

    private static MomentNotificationResponse MapNotification(MomentNotification notification)
    {
        return new MomentNotificationResponse
        {
            Id = notification.Id,
            ActorUserId = notification.ActorUserId,
            ActorUsername = notification.ActorUser.Username,
            ActorNickname = notification.ActorUser.Nickname,
            ActorAvatar = notification.ActorUser.Avatar,
            MomentId = notification.MomentId,
            Type = notification.Type,
            TypeText = notification.Type == 1 ? "赞了你" : "评论了你",
            MomentPreview = BuildPreview(notification.Moment.Content),
            CommentContent = notification.Comment?.Content,
            IsRead = notification.IsRead,
            CreatedAt = notification.CreatedAt
        };
    }

    private static List<string> ParseImages(string? imagesJson)
    {
        if (string.IsNullOrWhiteSpace(imagesJson))
        {
            return new List<string>();
        }

        try
        {
            return JsonSerializer.Deserialize<List<string>>(imagesJson) ?? new List<string>();
        }
        catch
        {
            return new List<string>();
        }
    }

    private static string BuildPreview(string content)
    {
        var value = string.IsNullOrWhiteSpace(content) ? "图片动态" : content.Trim();
        return value.Length <= 40 ? value : $"{value[..40]}...";
    }
}
