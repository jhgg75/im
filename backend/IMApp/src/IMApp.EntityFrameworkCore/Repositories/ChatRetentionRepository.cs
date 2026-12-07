using IMApp.Domain.Administration;
using IMApp.Domain.Entities;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.EntityFrameworkCore;
using Volo.Abp.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Repositories;

public sealed class ChatRetentionRepository(IDbContextProvider<IMAppDbContext> provider) : IChatRetentionRepository
{
    public async Task<ChatRetentionPolicy> GetAsync(CancellationToken cancellationToken = default)
    {
        var db = await provider.GetDbContextAsync();
        return await db.ChatRetentionPolicies.AsNoTracking().SingleAsync(cancellationToken);
    }

    public async Task SaveConfigurationAsync(ChatRetentionPolicy policy, Guid expectedRevision, CancellationToken cancellationToken = default)
    {
        var db = await provider.GetDbContextAsync();
        var changed = await db.ChatRetentionPolicies.Where(item => item.Id == ChatRetentionPolicy.PolicyId && item.Revision == expectedRevision)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.Enabled, policy.Enabled)
                .SetProperty(item => item.RetentionDays, policy.RetentionDays).SetProperty(item => item.BatchSize, policy.BatchSize)
                .SetProperty(item => item.BatchDelayMilliseconds, policy.BatchDelayMilliseconds).SetProperty(item => item.Revision, policy.Revision), cancellationToken);
        if (changed != 1) throw new ValidationException("配置已被其他管理员修改，请刷新后重试");
    }

    public async Task<bool> TryClaimAsync(Guid runId, Guid expectedRevision, DateTime utcNow, DateTime cutoffUtc, CancellationToken cancellationToken = default)
    {
        var db = await provider.GetDbContextAsync();
        return await db.ChatRetentionPolicies.Where(item => item.Id == ChatRetentionPolicy.PolicyId && item.Revision == expectedRevision && item.Enabled &&
                item.NextRunAtUtc <= utcNow && (item.LeaseUntilUtc == null || item.LeaseUntilUtc <= utcNow))
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.RunId, runId)
                .SetProperty(item => item.LeaseUntilUtc, utcNow.AddMinutes(2)).SetProperty(item => item.LastStartedAtUtc, utcNow)
                .SetProperty(item => item.LastFinishedAtUtc, (DateTime?)null).SetProperty(item => item.DeletedMessageCount, 0L)
                .SetProperty(item => item.CompletedBatchCount, 0).SetProperty(item => item.LastError, (string?)null)
                .SetProperty(item => item.PurgedBeforeUtc, cutoffUtc), cancellationToken) == 1;
    }

    public async Task<ChatRetentionBatch> DeleteBatchAsync(Guid runId, DateTime utcNow, CancellationToken cancellationToken = default)
    {
        var db = await provider.GetDbContextAsync();
        // Renew under the same short transaction as the batch. A second instance cannot take this lease mid-batch.
        var held = await db.ChatRetentionPolicies.Where(item => item.RunId == runId && item.Enabled && item.LeaseUntilUtc > utcNow)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.LeaseUntilUtc, utcNow.AddMinutes(2)), cancellationToken);
        if (held != 1) return new ChatRetentionBatch(false, 0, null);
        var policy = await GetAsync(cancellationToken);
        var cutoff = policy.PurgedBeforeUtc!.Value;
        var expired = db.Messages.IgnoreQueryFilters().Where(message => message.CreatedAt < cutoff);
        // One conversation per batch bounds both the message work and its member/preview reconciliation.
        var conversationId = await expired.OrderBy(message => message.CreatedAt).ThenBy(message => message.Id)
            .Select(message => (Guid?)message.ConversationId).FirstOrDefaultAsync(cancellationToken);
        if (conversationId == null) return new ChatRetentionBatch(true, 0, cutoff);
        var ids = await expired.Where(message => message.ConversationId == conversationId)
            .OrderBy(message => message.CreatedAt).ThenBy(message => message.Id).Select(message => message.Id)
            .Take(policy.BatchSize).ToArrayAsync(cancellationToken);

        await db.Messages.IgnoreQueryFilters().Where(message => message.ReplyToMessageId != null && ids.Contains(message.ReplyToMessageId.Value))
            .ExecuteUpdateAsync(setters => setters.SetProperty(message => message.ReplyToMessageId, (Guid?)null), cancellationToken);
        await db.UserConversationSummaries.IgnoreQueryFilters().Where(summary => summary.LastMessageId != null && ids.Contains(summary.LastMessageId.Value))
            .ExecuteUpdateAsync(setters => setters.SetProperty(summary => summary.LastMessageId, (Guid?)null), cancellationToken);
        await db.UserConversationSummaries.IgnoreQueryFilters().Where(summary => summary.LastReadMessageId != null && ids.Contains(summary.LastReadMessageId.Value))
            .ExecuteUpdateAsync(setters => setters.SetProperty(summary => summary.LastReadMessageId, (Guid?)null), cancellationToken);
        await db.ConversationMembers.IgnoreQueryFilters().Where(member => member.ConversationId == conversationId &&
                member.LastReadMessageId != null && ids.Contains(member.LastReadMessageId.Value))
            .ExecuteUpdateAsync(setters => setters.SetProperty(member => member.LastReadMessageId, (Guid?)null), cancellationToken);
        var deleted = await db.Messages.IgnoreQueryFilters().Where(message => ids.Contains(message.Id)).ExecuteDeleteAsync(cancellationToken);

        var conversation = await db.Conversations.IgnoreQueryFilters().AsNoTracking().SingleAsync(item => item.Id == conversationId, cancellationToken);
        var remaining = db.Messages.Where(message => message.ConversationId == conversationId && !message.IsDeleted);
        var latest = await remaining.OrderByDescending(message => message.Sequence).AsNoTracking().FirstOrDefaultAsync(cancellationToken);
        var firstSequence = await remaining.MinAsync(message => (long?)message.Sequence, cancellationToken);
        var floor = firstSequence.HasValue ? Math.Max(0, firstSequence.Value - 1) : conversation.LastMessageSequence;
        await db.ConversationMembers.IgnoreQueryFilters().Where(member => member.ConversationId == conversationId && member.LastReadSequence < floor)
            .ExecuteUpdateAsync(setters => setters.SetProperty(member => member.LastReadSequence, floor)
                .SetProperty(member => member.LastReadMessageId, (Guid?)null), cancellationToken);
        await db.UserConversationSummaries.IgnoreQueryFilters().Where(summary => summary.ConversationId == conversationId && summary.LastReadSequence < floor)
            .ExecuteUpdateAsync(setters => setters.SetProperty(summary => summary.LastReadSequence, floor), cancellationToken);
        var content = latest?.Content;
        var latestId = latest?.Id;
        var latestType = latest?.Type;
        var latestSender = latest?.SenderId;
        var latestAt = latest?.CreatedAt;
        // SetProperty parameters pass through the summary's own encryption converter.
        await db.UserConversationSummaries.IgnoreQueryFilters().Where(summary => summary.ConversationId == conversationId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(summary => summary.LastMessageId, latestId)
                .SetProperty(summary => summary.LastMessageContent, content).SetProperty(summary => summary.LastMessageType, latestType)
                .SetProperty(summary => summary.LastMessageSenderId, latestSender).SetProperty(summary => summary.LastMessageTime, latestAt)
                .SetProperty(summary => summary.LastMessageSequence, conversation.LastMessageSequence)
                .SetProperty(summary => summary.UnreadCount, summary => db.Messages.Count(message => !message.IsDeleted &&
                    message.ConversationId == summary.ConversationId && message.SenderId != summary.UserId && message.Sequence > summary.LastReadSequence))
                .SetProperty(summary => summary.UpdatedAt, utcNow), cancellationToken);
        await db.Conversations.IgnoreQueryFilters().Where(item => item.Id == conversationId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.LastMessageId, latestId)
                .SetProperty(item => item.LastMessageAt, latestAt), cancellationToken);
        await db.ChatRetentionPolicies.Where(item => item.RunId == runId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.DeletedMessageCount, item => item.DeletedMessageCount + deleted)
                .SetProperty(item => item.CompletedBatchCount, item => item.CompletedBatchCount + 1), cancellationToken);
        return new ChatRetentionBatch(true, deleted, cutoff);
    }

    public async Task FinishAsync(Guid runId, DateTime utcNow, string? error, CancellationToken cancellationToken = default)
    {
        var db = await provider.GetDbContextAsync();
        var retry = error == null ? (DateTime?)null : utcNow.AddMinutes(5);
        await db.ChatRetentionPolicies.Where(item => item.RunId == runId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.RunId, (Guid?)null)
                .SetProperty(item => item.LeaseUntilUtc, retry).SetProperty(item => item.LastFinishedAtUtc, utcNow)
                .SetProperty(item => item.LastError, error)
                .SetProperty(item => item.NextRunAtUtc, item => error == null ? ChatRetentionPolicy.NextMidnight(utcNow) : item.NextRunAtUtc), cancellationToken);
    }
}
