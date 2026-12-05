using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Announcements;

public sealed class AnnouncementPublicationRequest
{
    [Required]
    public Guid? Revision { get; init; }

    [Required]
    public bool? IsPublished { get; init; }
}
