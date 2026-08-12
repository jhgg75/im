using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Repositories;

namespace IMApp.Application.Services;

public class MessageAppService : IMessageService
{
    private readonly IMessageRepository _messageRepository;
    private readonly IConversationRepository _conversationRepository;
    private readonly IUserConversationSummaryRepository _summaryRepository;
    private readonly IRealtimeNotifier _realtimeNotifier;
    private readonly IUnitOfWork _unitOfWork;

    public MessageAppService(
        IMessageRepository messageRepository,
        IConversationRepository conversationRepository,
        IUserConversationSummaryRepository summaryRepository,
        IRealtimeNotifier realtimeNotifier,
        IUnitOfWork unitOfWork)
    {
        _messageRepository = messageRepository;
        _conversationRepository = conversationRepository;
        _summaryRepository = summaryRepository;
        _realtimeNotifier = realtimeNotifier;
        _unitOfWork = unitOfWork;
    }

    public async Task<MessageResponse> SendAsync(Guid currentUserId, SendMessageRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetWithMembersAsync(request.ConversationId, cancellationToken)
            ?? throw new InvalidOperationException("会话不存在");

        if (conversation.IsDeleted)
        {
            throw new InvalidOperationException("会话已解散");
        }

        if (!conversation.Members.Any(x => x.UserId == currentUserId && !x.IsDeleted))
        {
            throw new InvalidOperationException("当前用户不在会话中");
        }

        var nextSequence = conversation.AllocateNextMessageSequence();
        var message = Message.Create(
            request.ConversationId,
            currentUserId,
            nextSequence,
            (MessageType)request.MessageType,
            request.Content,
            request.ExtraData,
            request.ReplyToMessageId);

        message.MarkAsSent();
        conversation.ApplyLastMessage(message);
        await _messageRepository.AddAsync(message, cancellationToken);

        foreach (var member in conversation.Members.Where(x => !x.IsDeleted))
        {
            var summary = await _summaryRepository.GetByUserAndConversationAsync(member.UserId, conversation.Id, cancellationToken);
            if (summary == null)
            {
                summary = UserConversationSummary.Create(
                    member.UserId,
                    conversation.Id,
                    GetConversationTitleForMember(conversation, member.UserId),
                    conversation.Avatar,
                    conversation.Type);
                await _summaryRepository.AddAsync(summary, cancellationToken);
            }
            else if (summary.IsDeleted)
            {
                summary.Restore(GetConversationTitleForMember(conversation, member.UserId), conversation.Avatar, conversation.Type);
            }

            summary.UpdateLastMessage(message);

            if (member.UserId != currentUserId)
            {
                summary.IncreaseUnreadTo(message.Sequence);
            }
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = MapMessage(message, conversation.Members.First(x => x.UserId == currentUserId).User);
        var recipientIds = conversation.Members.Where(x => !x.IsDeleted).Select(x => x.UserId.ToString());
        await _realtimeNotifier.SendToUsersAsync(recipientIds, "ReceiveMessage", response, cancellationToken);

        return response;
    }

    public async Task<OperationResult> RecallAsync(Guid currentUserId, RecallMessageRequest request, CancellationToken cancellationToken = default)
    {
        var message = await _messageRepository.GetByIdAsync(request.MessageId, cancellationToken);
        if (message == null)
        {
            return OperationResult.ErrorResult("消息不存在");
        }

        message.Recall(currentUserId);
        await _messageRepository.UpdateAsync(message, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        await _realtimeNotifier.SendToGroupAsync(message.ConversationId.ToString(), "MessageRecalled", new
        {
            MessageId = message.Id,
            ConversationId = message.ConversationId,
            RecalledAt = message.RecalledAt
        }, cancellationToken);

        return OperationResult.SuccessResult("消息已撤回");
    }

    public async Task<OperationResult> MarkAsReadAsync(Guid currentUserId, MarkMessagesAsReadRequest request, CancellationToken cancellationToken = default)
    {
        var member = await _conversationRepository.GetMemberAsync(request.ConversationId, currentUserId, cancellationToken);
        if (member == null)
        {
            return OperationResult.ErrorResult("会话成员不存在");
        }

        var messageIds = request.MessageIds;
        if (messageIds == null || messageIds.Count == 0)
        {
            messageIds = (await _messageRepository.GetUnreadByUserAsync(currentUserId, request.ConversationId, cancellationToken))
                .Select(x => x.Id)
                .ToList();
        }

        long lastReadSequence = member.LastReadSequence;
        Guid? lastReadMessageId = member.LastReadMessageId;

        if (messageIds.Count > 0)
        {
            var unreadMessages = await _messageRepository.GetUnreadByUserAsync(currentUserId, request.ConversationId, cancellationToken);
            var matched = unreadMessages.Where(x => messageIds.Contains(x.Id)).OrderByDescending(x => x.Sequence).FirstOrDefault();
            if (matched != null)
            {
                lastReadSequence = matched.Sequence;
                lastReadMessageId = matched.Id;
            }
        }
        else
        {
            var conversation = await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken);
            if (conversation != null)
            {
                lastReadSequence = conversation.LastMessageSequence;
                lastReadMessageId = conversation.LastMessageId;
            }
        }

        member.UpdateReadProgress(lastReadSequence, lastReadMessageId);

        var summary = await _summaryRepository.GetByUserAndConversationAsync(currentUserId, request.ConversationId, cancellationToken);
        summary?.UpdateReadProgress(lastReadSequence, lastReadMessageId);

        await _unitOfWork.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("已标记为已读");
    }

    public async Task<MessageListResponse> GetHistoryAsync(Guid currentUserId, GetHistoryMessagesRequest request, CancellationToken cancellationToken = default)
    {
        var conversation = await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken);
        if (conversation == null || conversation.IsDeleted)
        {
            throw new InvalidOperationException("会话不存在或已解散");
        }

        if (!await _conversationRepository.IsMemberAsync(request.ConversationId, currentUserId, cancellationToken))
        {
            throw new InvalidOperationException("当前用户不在会话中");
        }

        var messages = await _messageRepository.GetByConversationAsync(
            request.ConversationId,
            request.BeforeSequence,
            request.Count,
            cancellationToken);

        var items = messages
            .OrderBy(x => x.CreatedAt)
            .Select(x => MapMessage(x, x.Sender))
            .ToList();

        return new MessageListResponse
        {
            Messages = items,
            HasMore = messages.Count >= request.Count,
            OldestMessageTime = messages.MinBy(x => x.CreatedAt)?.CreatedAt
        };
    }

    public async Task<List<MessageResponse>> SearchAsync(Guid currentUserId, SearchMessagesRequest request, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.Keyword))
        {
            return [];
        }

        var conversation = await _conversationRepository.GetByIdAsync(request.ConversationId, cancellationToken);
        if (conversation == null || conversation.IsDeleted)
        {
            throw new InvalidOperationException("会话不存在或已解散");
        }

        if (!await _conversationRepository.IsMemberAsync(request.ConversationId, currentUserId, cancellationToken))
        {
            throw new InvalidOperationException("当前用户不在会话中");
        }

        var messages = await _messageRepository.SearchInConversationAsync(
            request.ConversationId,
            request.Keyword.Trim(),
            cancellationToken);

        return messages
            .OrderByDescending(x => x.Sequence)
            .Select(x => MapMessage(x, x.Sender))
            .ToList();
    }

    public async Task<List<OfflineMessageResponse>> GetOfflineMessagesAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var summaries = await _summaryRepository.GetByUserIdOrderedAsync(currentUserId, cancellationToken);
        var unreadSummaries = summaries.Where(x => x.UnreadCount > 0).ToList();
        var result = new List<OfflineMessageResponse>();

        foreach (var summary in unreadSummaries)
        {
            var unreadMessages = await _messageRepository.GetUnreadByUserAsync(currentUserId, summary.ConversationId, cancellationToken);
            result.AddRange(unreadMessages.Select(x => new OfflineMessageResponse
            {
                MessageId = x.Id,
                ConversationId = x.ConversationId,
                SenderId = x.SenderId,
                SenderName = x.Sender?.Nickname ?? x.Sender?.Username ?? string.Empty,
                Type = (int)x.Type,
                Content = x.Content,
                CreatedAt = x.CreatedAt
            }));
        }

        return result
            .OrderBy(x => x.CreatedAt)
            .Take(200)
            .ToList();
    }

    private static MessageResponse MapMessage(Message message, User? sender)
    {
        return new MessageResponse
        {
            Id = message.Id,
            ConversationId = message.ConversationId,
            SenderId = message.SenderId,
            Sequence = message.Sequence,
            SenderName = sender?.Nickname ?? sender?.Username ?? string.Empty,
            SenderAvatar = sender?.Avatar,
            Type = (int)message.Type,
            Content = message.Content,
            ExtraData = message.ExtraData,
            Status = (int)message.Status,
            ReplyToMessageId = message.ReplyToMessageId,
            RecalledAt = message.RecalledAt,
            CreatedAt = message.CreatedAt,
            UpdatedAt = message.UpdatedAt
        };
    }

    private static string? GetConversationTitleForMember(Conversation conversation, Guid userId)
    {
        if (conversation.Type == ConversationType.Group)
        {
            return conversation.Title;
        }

        var peer = conversation.Members.FirstOrDefault(x => x.UserId != userId && !x.IsDeleted)?.User;
        return peer?.Nickname ?? peer?.Username ?? conversation.Title;
    }
}
