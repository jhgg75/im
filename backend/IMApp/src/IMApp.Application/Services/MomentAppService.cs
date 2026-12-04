using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using System.Text.Json;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Repositories;
using IMApp.Domain.Exceptions;

namespace IMApp.Application.Services;

public class MomentAppService : ApplicationService, IMomentService
{
    private readonly IMomentRepository _momentRepository;
    private readonly IContactRepository _contactRepository;
    private readonly IRealtimeNotifier _realtimeNotifier;
    private readonly IMomentImageProtection _imageProtection;
    private readonly IUserRepository _userRepository;
    private readonly MomentManager _momentManager;

    public MomentAppService(
        IMomentRepository momentRepository,
        IContactRepository contactRepository,
        IRealtimeNotifier realtimeNotifier,
        IMomentImageProtection imageProtection,
        IUserRepository userRepository,
        MomentManager momentManager)
    {
        _momentRepository = momentRepository;
        _contactRepository = contactRepository;
        _realtimeNotifier = realtimeNotifier;
        _imageProtection = imageProtection;
        _userRepository = userRepository;
        _momentManager = momentManager;
    }

    public virtual async Task<MomentPublishContactsResponse> GetPublishContactsAsync(Guid currentUserId, string keyword, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        keyword = (keyword ?? string.Empty).Trim();
        if (keyword.Length > 64)
        {
            throw new ValidationException("搜索内容最多 64 个字符");
        }
        pageSize = Math.Clamp(pageSize, 1, 50);
        var contacts = await _momentRepository.SearchPublishContactsAsync(currentUserId, keyword, page, pageSize, cancellationToken);
        return new MomentPublishContactsResponse
        {
            Items = contacts.Take(pageSize).Select(contact => new MomentPublishContactResponse
            {
                UserId = contact.ContactUserId,
                Username = contact.ContactUser.Username,
                Nickname = contact.ContactUser.Nickname,
                Alias = contact.Alias,
                Avatar = contact.ContactUser.Avatar
            }).ToList(),
            HasMore = contacts.Count > pageSize
        };
    }

    public virtual Task<List<MomentResponse>> GetTimelineAsync(Guid currentUserId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        return GetTimelineAsync(currentUserId, page, pageSize, null, cancellationToken);
    }

    public virtual async Task<List<MomentResponse>> GetTimelineAsync(Guid currentUserId, int page, int pageSize, Guid? userId, CancellationToken cancellationToken = default)
    {
        var contacts = await _contactRepository.GetByUserIdAsync(currentUserId, cancellationToken);
        var visibleUserIds = contacts
            .Where(x => !x.IsBlocked)
            .Select(x => x.ContactUserId)
            .ToList();

        var moments = await _momentRepository.GetTimelineAsync(currentUserId, visibleUserIds, page, pageSize, userId, cancellationToken);
        return moments.Select(x => MapMoment(x, currentUserId)).ToList();
    }

    public virtual async Task<MomentResponse> GetDetailAsync(Guid currentUserId, Guid momentId, CancellationToken cancellationToken = default)
    {
        await EnsureVisibleAsync(currentUserId, momentId, cancellationToken);
        var moment = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new NotFoundException("这条动态已被删除");
        return MapMoment(moment, currentUserId);
    }

    public virtual async Task<MomentResponse> CreateAsync(Guid currentUserId, CreateMomentRequest request, CancellationToken cancellationToken = default)
    {
        var images = await _imageProtection.ValidateForCreateAsync(currentUserId, request.Images, cancellationToken);

        var moment = await _momentManager.CreateAsync(currentUserId, request.Content, images.Count > 0 ? JsonSerializer.Serialize(images) : null,
            request.Visibility, request.AudienceUserIds, request.MentionUserIds, cancellationToken);
        await _momentRepository.AddAsync(moment, cancellationToken);
        var mentions = moment.Recipients.Where(recipient => recipient.IsMention).Select(recipient => recipient.UserId).ToArray();
        foreach (var recipientId in mentions)
        {
            await _momentRepository.AddNotificationAsync(MomentNotification.CreateMention(recipientId, currentUserId, moment.Id), cancellationToken);
        }
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var detail = await _momentRepository.GetDetailAsync(moment.Id, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态创建失败");

        var viewers = await _momentRepository.GetFeedViewerIdsAsync(currentUserId, cancellationToken);
        await _realtimeNotifier.SendToUsersAsync(viewers.Where(moment.IncludesViewer).Select(id => id.ToString()), "MomentFeedChanged", new { }, cancellationToken);
        foreach (var recipientId in mentions)
        {
            await NotifyMomentOwnerAsync(recipientId, cancellationToken);
        }
        // Publishing also updates the author's other online device's feed badge.
        await _realtimeNotifier.SendToUserAsync(currentUserId.ToString(), "MomentFeedChanged", new { }, cancellationToken);

        return MapMoment(detail, currentUserId);
    }

    public virtual async Task<MomentResponse> ToggleLikeAsync(Guid currentUserId, Guid momentId, CancellationToken cancellationToken = default)
    {
        await EnsureVisibleAsync(currentUserId, momentId, cancellationToken);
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
        await EnsureVisibleAsync(currentUserId, momentId, cancellationToken);
        var moment = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态不存在");

        MomentComment? replyToComment = null;
        if (request.ReplyToCommentId is { } replyToCommentId)
        {
            replyToComment = moment.Comments.FirstOrDefault(comment => comment.Id == replyToCommentId)
                ?? throw new ValidationException("要回复的评论不存在或不属于当前动态");
        }
        var comment = MomentComment.Create(momentId, currentUserId, request.Content, replyToComment);
        await _momentRepository.AddCommentAsync(comment, cancellationToken);

        var recipients = new Dictionary<Guid, bool>();
        if (replyToComment is not null && replyToComment.UserId != currentUserId &&
            await _momentRepository.GetImageSourceAsync(replyToComment.UserId, momentId, DateTime.UtcNow, cancellationToken) is not null)
        {
            recipients.Add(replyToComment.UserId, true);
        }
        if (moment.UserId != currentUserId)
        {
            recipients.TryAdd(moment.UserId, false);
        }
        foreach (var recipient in recipients)
        {
            var notification = recipient.Value
                ? MomentNotification.CreateReply(recipient.Key, currentUserId, momentId, comment.Id)
                : MomentNotification.CreateComment(recipient.Key, currentUserId, momentId, comment.Id);
            await _momentRepository.AddNotificationAsync(notification, cancellationToken);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        foreach (var recipientId in recipients.Keys)
        {
            await NotifyMomentOwnerAsync(recipientId, cancellationToken);
        }

        var updated = await _momentRepository.GetDetailAsync(momentId, cancellationToken)
            ?? throw new InvalidOperationException("朋友圈动态不存在");
        return MapMoment(updated, currentUserId).Comments.First(x => x.Id == comment.Id);
    }

    public virtual async Task<List<MomentNotificationResponse>> GetNotificationsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        return await GetNotificationsAsync(currentUserId, 1, 30, cancellationToken);
    }

    public virtual async Task<List<MomentNotificationResponse>> GetNotificationsAsync(Guid currentUserId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        var notifications = await _momentRepository.GetNotificationPageAsync(currentUserId, page, pageSize, cancellationToken);
        return notifications.Select(notification => MapNotification(notification, currentUserId)).ToList();
    }

    public virtual async Task<MomentStatsResponse> GetStatsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var latest = await _momentRepository.GetLatestFriendMomentAsync(currentUserId, cancellationToken);
        var seenThrough = await _userRepository.GetMomentsSeenThroughAsync(currentUserId, cancellationToken);
        var latestOwnPublishedAt = await _momentRepository.GetLatestOwnMomentPublishedAtAsync(currentUserId, cancellationToken);
        // A user's own newer post supersedes older feed dots, including posts made
        // before this rule was introduced. Likes/comments remain independent.
        if (latestOwnPublishedAt.HasValue && (!seenThrough.HasValue || latestOwnPublishedAt.Value > seenThrough.Value))
        {
            seenThrough = latestOwnPublishedAt;
        }
        return new MomentStatsResponse
        {
            UnreadNotificationCount = await _momentRepository.GetUnreadNotificationCountAsync(currentUserId, cancellationToken),
            HasUnseenMoments = latest is not null && (seenThrough is null || latest.CreatedAt > seenThrough),
            LatestFriendMomentId = latest?.Id
        };
    }

    public virtual async Task<MomentStatsResponse> MarkFeedReadAsync(Guid currentUserId, ReadMomentFeedRequest request, CancellationToken cancellationToken = default)
    {
        var observed = await _momentRepository.GetVisibleFriendMomentAsync(currentUserId, request.ThroughMomentId, cancellationToken)
            ?? throw new ForbiddenException("该朋友圈动态不可访问");
        await _userRepository.AdvanceMomentsSeenAsync(currentUserId, observed.CreatedAt, cancellationToken);
        await _realtimeNotifier.SendToUserAsync(currentUserId.ToString(), "MomentFeedChanged", new { }, cancellationToken);
        return await GetStatsAsync(currentUserId, cancellationToken);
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

    private async Task EnsureVisibleAsync(Guid currentUserId, Guid momentId, CancellationToken cancellationToken)
    {
        if (await _momentRepository.GetImageSourceAsync(currentUserId, momentId, DateTime.UtcNow, cancellationToken) is null)
        {
            throw new ForbiddenException("该朋友圈动态不可访问");
        }
    }

    private MomentResponse MapMoment(Moment moment, Guid currentUserId)
    {
        return new MomentResponse
        {
            Id = moment.Id,
            UserId = moment.UserId,
            Username = moment.User.Username,
            Nickname = moment.User.Nickname,
            Avatar = moment.User.Avatar,
            Content = moment.Content,
            Visibility = (int)moment.Visibility,
            AudienceUserIds = moment.UserId == currentUserId ? moment.Recipients.Where(recipient => !recipient.IsMention).Select(recipient => recipient.UserId).ToList() : [],
            MentionUserIds = moment.UserId == currentUserId ? moment.Recipients.Where(recipient => recipient.IsMention).Select(recipient => recipient.UserId).ToList() : [],
            Images = _imageProtection.CreateImageUrls(currentUserId, moment.Id, moment.UserId, ParseImages(moment.ImagesJson)),
            ImageSizes = _imageProtection.GetImageSizes(moment.UserId, ParseImages(moment.ImagesJson)),
            LikeCount = moment.Likes.Count,
            CommentCount = moment.Comments.Count,
            IsLikedByMe = moment.Likes.Any(x => x.UserId == currentUserId),
            Likes = moment.Likes
                .OrderBy(x => x.CreatedAt)
                .Select(x => new MomentLikeResponse
                {
                    UserId = x.UserId,
                    Username = x.User.Username,
                    Nickname = x.User.Nickname,
                    Avatar = x.User.Avatar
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
                    ReplyToCommentId = x.ReplyToCommentId,
                    ReplyToUserId = x.ReplyToComment?.UserId,
                    ReplyToUsername = x.ReplyToComment?.User.Username,
                    ReplyToNickname = x.ReplyToComment?.User.Nickname,
                    CreatedAt = x.CreatedAt
                })
                .ToList(),
            CreatedAt = moment.CreatedAt
        };
    }

    private MomentNotificationResponse MapNotification(MomentNotification notification, Guid currentUserId)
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
            TypeText = notification.Type switch { 1 => "赞了你", 3 => "回复了你", 4 => "提醒你看", _ => "评论了你" },
            MomentPreview = BuildPreview(notification.Moment.Content),
            CommentContent = notification.Comment?.Content,
            CommentId = notification.CommentId,
            ReplyToCommentId = notification.Comment?.ReplyToCommentId,
            ReplyToUserId = notification.Comment?.ReplyToComment?.UserId,
            ReplyToUsername = notification.Comment?.ReplyToComment?.User.Username,
            ReplyToNickname = notification.Comment?.ReplyToComment?.User.Nickname,
            ReplyToContent = notification.Comment?.ReplyToComment is { } replyToComment
                ? BuildCommentPreview(replyToComment.Content) : null,
            MomentThumbnail = _imageProtection.CreateImageUrls(currentUserId, notification.MomentId,
                notification.Moment.UserId, ParseImages(notification.Moment.ImagesJson)).FirstOrDefault(),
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
        catch (JsonException)
        {
            return new List<string>();
        }
    }

    private static string BuildPreview(string content)
    {
        var value = string.IsNullOrWhiteSpace(content) ? "图片动态" : content.Trim();
        return value.Length <= 40 ? value : $"{value[..40]}...";
    }

    private static string BuildCommentPreview(string content)
    {
        return content.Length <= 80 ? content : content[..80] + "...";
    }
}
