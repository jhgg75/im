using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Announcements;

public sealed class EditAnnouncementRequest : AnnouncementContentRequest
{
    [Required]
    public Guid? Revision { get; init; }
}
