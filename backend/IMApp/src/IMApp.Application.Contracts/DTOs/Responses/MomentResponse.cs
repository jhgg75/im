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
    public int Visibility { get; set; }
    public List<Guid> AudienceUserIds { get; set; } = new();
    public List<Guid> MentionUserIds { get; set; } = new();
    public DateTime CreatedAt { get; set; }
}
