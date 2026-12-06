namespace IMApp.Application.Announcements;

public sealed record AnnouncementResponse(Guid Id, Guid Revision, string Title, string Content, DateTime PublishedAt);
