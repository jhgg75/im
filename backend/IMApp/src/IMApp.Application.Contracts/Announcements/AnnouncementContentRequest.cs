using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Announcements;

public class AnnouncementContentRequest
{
    [Required, StringLength(80)]
    public string Title { get; init; } = string.Empty;

    [Required, StringLength(2000)]
    public string Content { get; init; } = string.Empty;
}
