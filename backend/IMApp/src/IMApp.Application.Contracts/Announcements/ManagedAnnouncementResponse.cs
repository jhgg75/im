namespace IMApp.Application.Announcements;

public sealed record ManagedAnnouncementResponse(Guid Id, Guid Revision, string Title, string Content, bool IsPublished,
    DateTime CreatedAt, DateTime UpdatedAt, DateTime? PublishedAt);
