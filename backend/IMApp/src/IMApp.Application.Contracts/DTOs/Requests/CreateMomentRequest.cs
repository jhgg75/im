using System.ComponentModel.DataAnnotations;
using IMApp.Domain;
using IMApp.Domain.Enums;

namespace IMApp.Application.DTOs.Requests;

public class CreateMomentRequest
{
    [MaxLength(500)]
    public string Content { get; set; } = string.Empty;
    [MaxLength(9)]
    public List<string> Images { get; set; } = new();
    public MomentVisibility Visibility { get; set; } = MomentVisibility.Friends;
    [MaxLength(MomentLimits.MaximumAudienceUsers)]
    public List<Guid> AudienceUserIds { get; set; } = new();
    [MaxLength(MomentLimits.MaximumMentionUsers)]
    public List<Guid> MentionUserIds { get; set; } = new();
}
