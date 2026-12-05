using IMApp.Application.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Repositories;
using Volo.Abp.Uow;

namespace IMApp.Application.Services;

public sealed class GroupDissolutionService(IMessageRepository messages, IUserConversationSummaryRepository summaries,
    IRealtimeNotifier realtime, IUnitOfWorkManager units)
{
    public async Task DissolveAsync(Conversation group, Guid operatorId, bool byAdministrator, CancellationToken cancellationToken)
    {
        var previousMessageId = group.LastMessageId;
        var notice = byAdministrator ? group.DissolveByAdministrator(operatorId) : group.Dissolve(operatorId);
        await messages.AddAsync(notice, cancellationToken);
        var existing = (await summaries.GetAllForConversationAsync(group.Id, cancellationToken)).ToDictionary(summary => summary.UserId);
        var recipients = group.Members.Where(member => !member.IsDeleted).Select(member => member.UserId).ToArray();
        foreach (var userId in recipients)
        {
            if (!byAdministrator && userId == operatorId) { existing.GetValueOrDefault(userId)?.Hide(); continue; }
            if (!existing.TryGetValue(userId, out var summary))
            {
                summary = UserConversationSummary.Create(userId, group.Id, group.Title, group.Avatar, ConversationType.Group);
                await summaries.AddAsync(summary, cancellationToken); existing.Add(userId, summary);
            }
            summary.Restore(group.Title, group.Avatar, ConversationType.Group);
            summary.UpdateReadProgress(notice.Sequence - 1, previousMessageId);
            summary.UpdateLastMessage(notice); summary.IncreaseUnreadTo(notice.Sequence);
        }
        await units.Current!.SaveChangesAsync(cancellationToken);
        var notified = recipients.Where(id => (byAdministrator || id != operatorId) && existing[id].LastMessageId == notice.Id).ToArray();
        if (notified.Length > 0)
            await realtime.SendToUsersAsync(notified.Select(id => id.ToString()), "ReceiveMessage", GroupDissolutionNotice.Map(existing[notified[0]], byAdministrator), cancellationToken);
        await realtime.SendToUsersAsync(recipients.Select(id => id.ToString()), "ConversationChanged", new
        {
            conversationId = group.Id, type = "GroupDissolved", creatorId = group.CreatorId,
            conversationTitle = group.Title, dissolvedByAdministrator = byAdministrator
        }, cancellationToken);
    }
}
