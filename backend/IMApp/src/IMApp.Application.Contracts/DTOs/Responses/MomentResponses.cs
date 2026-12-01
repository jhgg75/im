namespace IMApp.Application.DTOs.Responses;

public class MomentResponse
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string Content { get; set; } = string.Empty;
    public List<string> Images { get; set; } = new();
    public List<MomentImageSizeResponse> ImageSizes { get; set; } = new();
    public int LikeCount { get; set; }
    public int CommentCount { get; set; }
    public bool IsLikedByMe { get; set; }
    public List<MomentLikeResponse> Likes { get; set; } = new();
    public List<MomentCommentResponse> Comments { get; set; } = new();
    public DateTime CreatedAt { get; set; }
}

public class MomentLikeResponse
{
    public string? Avatar { get; set; }
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
}

public class MomentCommentResponse
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string Content { get; set; } = string.Empty;
    public Guid? ReplyToCommentId { get; set; }
    public Guid? ReplyToUserId { get; set; }
    public string? ReplyToUsername { get; set; }
    public string? ReplyToNickname { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class MomentNotificationResponse
{
    public Guid Id { get; set; }
    public Guid ActorUserId { get; set; }
    public string ActorUsername { get; set; } = string.Empty;
    public string? ActorNickname { get; set; }
    public string? ActorAvatar { get; set; }
    public Guid MomentId { get; set; }
    public int Type { get; set; }
    public string TypeText { get; set; } = string.Empty;
    public string MomentPreview { get; set; } = string.Empty;
    public string? CommentContent { get; set; }
    public Guid? CommentId { get; set; }
    public Guid? ReplyToCommentId { get; set; }
    public Guid? ReplyToUserId { get; set; }
    public string? ReplyToUsername { get; set; }
    public string? ReplyToNickname { get; set; }
    public string? ReplyToContent { get; set; }
    public string? MomentThumbnail { get; set; }
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class MomentStatsResponse
{
    public int UnreadNotificationCount { get; set; }
    public bool HasUnseenMoments { get; set; }
    public Guid? LatestFriendMomentId { get; set; }
}
