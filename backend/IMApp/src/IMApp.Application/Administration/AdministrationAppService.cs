using IMApp.Domain.Administration;
using IMApp.Application.Common.Interfaces;
using IMApp.Domain.Enums;
using IMApp.Domain.Exceptions;
using Microsoft.AspNetCore.Authorization;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Repositories;
using Volo.Abp.Application.Services;
using Microsoft.Extensions.Logging;
using IMApp.Application.Services;

namespace IMApp.Application.Administration;

[Authorize(AdministrationPermissions.Access)]
public class AdministrationAppService(
    IAdministrationQueries queries,
    IUserRepository users,
    IConversationRepository conversations,
    IUserConversationSummaryRepository summaries,
    IAdministrationAccess access,
    IIdentityService identity,
    IOnlineUserPresence presence,
    ILogger<AdministrationAppService> logger,
    IRealtimeNotifier realtime,
    GroupDissolutionService groupDissolution) : ApplicationService, IAdministrationAppService
{
    public virtual Task<AdministrationOverview> GetOverviewAsync(CancellationToken cancellationToken) =>
        queries.GetOverviewAsync(cancellationToken);

    public virtual async Task<PagedResponse<ManagedUser>> GetUsersAsync(AdministrationUserPage request, CancellationToken cancellationToken)
    {
        var query = new AdministrationUserQuery(request.Keyword?.Trim(), (request.PageNumber - 1) * request.PageSize,
            request.PageSize, request.IsOnline, request.AccountStatus, request.RegistrationSource, presence.GetOnlineUsers().ToArray());
        var response = ToResponse(await queries.GetUsersAsync(query, cancellationToken), request);
        response.Items = response.Items.Select(user => user with
        {
            IsAdministrator = access.IsGranted(user.Id)
        }).ToList();
        return response;
    }

    public virtual async Task<OperationResult> ResetUserPasswordAsync(Guid userId, ResetManagedUserPasswordRequest request, CancellationToken cancellationToken)
    {
        if (access.IsGranted(userId)) throw new ValidationException("管理员账号请由本人通过修改密码操作处理");
        var user = await users.GetByIdAsync(userId, cancellationToken) ?? throw new NotFoundException("用户不存在");
        if (user.IsExternalAccount()) throw new ValidationException("第三方授权账号不支持修改密码");
        if (identity.VerifyPassword(request.NewPassword, user.PasswordHash, user.Salt)) throw new ValidationException("新密码不能与原密码相同");
        await ReplacePasswordAsync(user, request.NewPassword, "密码已由管理员重置，请重新登录", cancellationToken);
        logger.LogInformation("Administrator {AdministratorId} reset password for user {UserId}", CurrentUser.Id, userId);
        return OperationResult.SuccessResult("密码已重置，用户的所有设备需要重新登录");
    }

    public virtual async Task<OperationResult> ChangeOwnPasswordAsync(ChangeAdministratorPasswordRequest request, CancellationToken cancellationToken)
    {
        var user = CurrentUser.Id.HasValue ? await users.GetByIdAsync(CurrentUser.Id.Value, cancellationToken) : null;
        if (user == null) throw new UnauthorizedException("会话已失效，请重新登录");
        if (user.IsExternalAccount()) throw new ValidationException("第三方授权账号不支持修改密码");
        if (!identity.VerifyPassword(request.CurrentPassword, user.PasswordHash, user.Salt)) throw new ValidationException("当前密码错误");
        if (identity.VerifyPassword(request.NewPassword, user.PasswordHash, user.Salt)) throw new ValidationException("新密码不能与原密码相同");
        await ReplacePasswordAsync(user, request.NewPassword, "密码已修改，请重新登录", cancellationToken);
        logger.LogInformation("Administrator {AdministratorId} changed their password", user.Id);
        return OperationResult.SuccessResult("密码已修改，请使用新密码重新登录");
    }

    private async Task ReplacePasswordAsync(IMApp.Domain.Entities.User user, string password, string message, CancellationToken cancellationToken)
    {
        var sessions = new[] { user.PcSessionId, user.MobileSessionId }.Where(id => id.HasValue).Select(id => id!.Value).Distinct().ToArray();
        var salt = identity.GenerateSalt();
        user.UpdatePassword(identity.HashPassword(password, salt), salt);
        await users.UpdateAsync(user, cancellationToken);
        foreach (var session in sessions) await realtime.EndClientSessionAsync(user.Id, session, message, cancellationToken);
    }

    public virtual async Task<PagedResponse<ManagedGroup>> GetGroupsAsync(AdministrationPage request, CancellationToken cancellationToken) =>
        ToResponse(await queries.GetGroupsAsync(ToQuery(request), cancellationToken), request);

    public virtual async Task<OperationResult> DissolveGroupAsync(Guid groupId, CancellationToken cancellationToken)
    {
        var administratorId = CurrentUser.Id ?? throw new UnauthorizedException("请先登录管理后台");
        if (!access.IsGranted(administratorId)) throw new ForbiddenException("当前账号没有管理员权限");
        var group = await conversations.GetWithMembersAsync(groupId, cancellationToken);
        if (group is not { Type: ConversationType.Group }) throw new NotFoundException("群聊不存在或已解散");
        await groupDissolution.DissolveAsync(group, administratorId, true, cancellationToken);
        logger.LogInformation("Administrator {AdministratorId} dissolved group {GroupId}", administratorId, groupId);
        return OperationResult.SuccessResult("群聊已由系统管理员解散");
    }

    public virtual async Task<OperationResult> SetGroupRestrictionAsync(Guid groupId, AdministrativeGroupRestrictionRequest request, CancellationToken cancellationToken)
    {
        var administratorId = CurrentUser.Id ?? throw new UnauthorizedException("请先登录管理后台");
        if (!access.IsGranted(administratorId)) throw new ForbiddenException("当前账号没有管理员权限");
        var group = await conversations.GetWithMembersAsync(groupId, cancellationToken);
        if (group is not { Type: ConversationType.Group }) throw new NotFoundException("群聊不存在或已解散");
        if (request.Mode != null && request.IsRestricted.HasValue)
            throw new ValidationException("请选择一种群聊封控方式");

        var mode = request.Mode ?? (request.IsRestricted switch { true => "permanent", false => "none", _ => null });
        var now = DateTime.UtcNow;
        var until = mode switch
        {
            "temporary" when request.Hours is >= 1 and <= 8760 => (DateTime?)now.AddHours(request.Hours.Value),
            "none" or "permanent" when request.Hours == null => null,
            _ => throw new ValidationException("请选择有效的封控等级和时长")
        };
        if (group.SetAdministrativeRestriction(mode == "permanent", until, request.Reason, now))
        {
            await realtime.SendToUsersAsync(group.Members.Where(member => !member.IsDeleted).Select(member => member.UserId.ToString()),
                "ConversationChanged", new { conversationId = group.Id, type = "AdministrativeRestrictionChanged", isAdministrativelyRestricted = mode != "none" }, cancellationToken);
            logger.LogInformation("Administrator {AdministratorId} set restriction of group {GroupId} to {Mode}", administratorId, groupId, mode);
        }
        return OperationResult.SuccessResult(mode == "none" ? "群聊已解封" : "群聊封控已生效");
    }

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

    public virtual async Task<OperationResult> UpdateUserSuspensionAsync(
        Guid userId, AdministrationSuspension request, CancellationToken cancellationToken)
    {
        if (access.IsGranted(userId))
        {
            throw new ValidationException("管理员账号由管理员授权配置管理");
        }

        var now = DateTime.UtcNow;
        var until = request.Mode switch
        {
            "temporary" when request.Hours is >= 1 and <= 8760 => (DateTime?)now.AddHours(request.Hours.Value),
            "none" or "permanent" => null,
            _ => throw new ValidationException("请选择有效的封禁等级和时长")
        };
        var user = await users.GetByIdAsync(userId, cancellationToken) ?? throw new NotFoundException("用户不存在");
        if (request.Mode == "none" && !user.IsSuspendedAt(now))
        {
            return OperationResult.SuccessResult("账号当前可用");
        }

        var permanent = request.Mode == "permanent";
        var reason = request.Mode == "none" ? null : request.Reason?.Trim();
        user.SetSuspension(permanent, until, reason);
        if (request.Mode != "none")
        {
            await realtime.SendToUserAsync(userId.ToString(), "AccountSuspended",
                new { PermanentlySuspended = permanent, SuspendedUntil = until, Reason = reason }, cancellationToken);
        }
        return OperationResult.SuccessResult(request.Mode == "none" ? "账号已解封" : "封禁已生效");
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
