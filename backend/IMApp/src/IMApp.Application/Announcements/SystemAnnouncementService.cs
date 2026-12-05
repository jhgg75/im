using IMApp.Application.Administration;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Administration;
using IMApp.Domain.Entities;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using Microsoft.AspNetCore.Authorization;
using Volo.Abp.Application.Services;

namespace IMApp.Application.Announcements;

public class SystemAnnouncementService(ISystemAnnouncementRepository announcements, IRealtimeNotifier realtime)
    : ApplicationService, ISystemAnnouncementService
{
    [Authorize]
    public virtual async Task<IReadOnlyList<AnnouncementResponse>> GetPublishedAsync(CancellationToken cancellationToken) =>
        (await announcements.ListPublishedAsync(cancellationToken)).Select(notice => new AnnouncementResponse(
            notice.Id, notice.Revision, notice.Title, notice.Content, AsUtc(notice.PublishedAt!.Value))).ToList();

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<PagedResponse<ManagedAnnouncementResponse>> ListAsync(AdministrationPage page, CancellationToken cancellationToken)
    {
        var result = await announcements.ListAsync(page.Keyword?.Trim(), (page.PageNumber - 1) * page.PageSize, page.PageSize, cancellationToken);
        return new PagedResponse<ManagedAnnouncementResponse>
        {
            Items = result.Items.Select(Map).ToList(), TotalCount = result.Total, PageNumber = page.PageNumber, PageSize = page.PageSize
        };
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<ManagedAnnouncementResponse> CreateAsync(AnnouncementContentRequest request, CancellationToken cancellationToken)
    {
        var notice = new SystemAnnouncement(GuidGenerator.Create(), request.Title, request.Content, DateTime.UtcNow);
        await announcements.AddAsync(notice, cancellationToken);
        return Map(notice);
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<ManagedAnnouncementResponse> EditAsync(Guid id, EditAnnouncementRequest request, CancellationToken cancellationToken)
    {
        var notice = await FindAsync(id, request.Revision, cancellationToken);
        if (notice.Edit(request.Title, request.Content, DateTime.UtcNow))
        {
            await announcements.SaveAsync(cancellationToken);
            if (notice.IsPublished) NotifyAfterCommit();
        }
        return Map(notice);
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task<ManagedAnnouncementResponse> SetPublicationAsync(Guid id, AnnouncementPublicationRequest request, CancellationToken cancellationToken)
    {
        var notice = await FindAsync(id, request.Revision, cancellationToken);
        var published = request.IsPublished ?? throw new ValidationException("请选择发布状态");
        if (notice.SetPublished(published, DateTime.UtcNow))
        {
            await announcements.SaveAsync(cancellationToken);
            NotifyAfterCommit();
        }
        return Map(notice);
    }

    [Authorize(AdministrationPermissions.Access)]
    public virtual async Task DeleteAsync(Guid id, Guid revision, CancellationToken cancellationToken)
    {
        var notice = await FindAsync(id, revision, cancellationToken);
        notice.EnsureDeletable();
        await announcements.RemoveAsync(notice, cancellationToken);
    }

    private async Task<SystemAnnouncement> FindAsync(Guid id, Guid? revision, CancellationToken cancellationToken)
    {
        var notice = await announcements.FindAsync(id, cancellationToken) ?? throw new NotFoundException("公告不存在");
        notice.VerifyRevision(revision ?? throw new ValidationException("缺少公告版本，请刷新后重试"));
        return notice;
    }

    private void NotifyAfterCommit() => UnitOfWorkManager.Current!.OnCompleted(
        () => realtime.SendToAllAsync("SystemAnnouncementsChanged", null));

    private static DateTime AsUtc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);
    private static ManagedAnnouncementResponse Map(SystemAnnouncement notice) => new(notice.Id, notice.Revision,
        notice.Title, notice.Content, notice.IsPublished, AsUtc(notice.CreatedAt), AsUtc(notice.UpdatedAt),
        notice.PublishedAt is { } publishedAt ? AsUtc(publishedAt) : null);
}
