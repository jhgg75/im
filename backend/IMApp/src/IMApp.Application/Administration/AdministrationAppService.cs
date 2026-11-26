using IMApp.Domain.Administration;
using IMApp.Application.Common.Interfaces;
using IMApp.Domain.Enums;
using IMApp.Domain.Exceptions;
using Microsoft.AspNetCore.Authorization;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Repositories;
using Volo.Abp.Application.Services;

namespace IMApp.Application.Administration;

[Authorize(AdministrationPermissions.Access)]
public class AdministrationAppService(
    IAdministrationQueries queries,
    IUserRepository users,
    IConversationRepository conversations,
    IUserConversationSummaryRepository summaries,
    IRealtimeNotifier realtime) : ApplicationService, IAdministrationAppService
{
    public virtual Task<AdministrationOverview> GetOverviewAsync(CancellationToken cancellationToken) =>
        queries.GetOverviewAsync(cancellationToken);

    public virtual async Task<PagedResponse<ManagedUser>> GetUsersAsync(AdministrationPage request, CancellationToken cancellationToken) =>
        ToResponse(await queries.GetUsersAsync(ToQuery(request), cancellationToken), request);

    public virtual async Task<PagedResponse<ManagedGroup>> GetGroupsAsync(AdministrationPage request, CancellationToken cancellationToken) =>
        ToResponse(await queries.GetGroupsAsync(ToQuery(request), cancellationToken), request);

    public virtual async Task<OperationResult> UpdateUserNicknameAsync(
        Guid userId, AdministrationName request, CancellationToken cancellationToken)
    {
        var nickname = request.Name.Trim();
        if (nickname.Length is 0 or > 100)
        {
            throw new ValidationException("昵称长度需为 1 至 100 个字符");
        }

        var user = await users.GetByIdAsync(userId, cancellationToken) ?? throw new NotFoundException("用户不存在");
        user.UpdateProfile(nickname, null, null, null);
        return OperationResult.SuccessResult("昵称已更新");
    }

    public virtual async Task<OperationResult> UpdateGroupTitleAsync(
        Guid groupId, AdministrationName request, CancellationToken cancellationToken)
    {
        var title = request.Name.Trim();
        if (title.Length == 0)
        {
            throw new ValidationException("群名称不能为空");
        }

        var group = await conversations.GetWithMembersAsync(groupId, cancellationToken);
        if (group is not { Type: ConversationType.Group })
        {
            throw new NotFoundException("群聊不存在");
        }

        group.UpdateInfo(title, null);
        foreach (var summary in await summaries.GetByConversationIdAsync(groupId, cancellationToken))
        {
            summary.UpdateConversationInfo(title, null);
        }
        await realtime.SendToUsersAsync(
            group.Members.Where(member => !member.IsDeleted).Select(member => member.UserId.ToString()),
            "ConversationChanged", new { ConversationId = groupId }, cancellationToken);
        return OperationResult.SuccessResult("群名称已更新");
    }

    private static AdministrationQuery ToQuery(AdministrationPage request) =>
        new(request.Keyword?.Trim(), (request.PageNumber - 1) * request.PageSize, request.PageSize);

    private static PagedResponse<T> ToResponse<T>(AdministrationResult<T> result, AdministrationPage request) =>
        new()
        {
            Items = result.Items,
            TotalCount = result.TotalCount,
            PageNumber = request.PageNumber,
            PageSize = request.PageSize
        };
}
