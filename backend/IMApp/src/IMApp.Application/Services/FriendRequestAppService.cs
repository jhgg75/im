using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;
using IMApp.Domain.Repositories;

namespace IMApp.Application.Services;

public class FriendRequestAppService : ApplicationService, IFriendRequestService
{
    private readonly IFriendRequestRepository _friendRequestRepository;
    private readonly IContactRepository _contactRepository;
    private readonly IUserRepository _userRepository;
    private readonly IRealtimeNotifier _realtimeNotifier;
    private readonly IConversationService _conversationService;
    private readonly IConversationRepository _conversationRepository;
    private readonly IMessageRepository _messageRepository;
    private readonly IUserConversationSummaryRepository _summaryRepository;

    public FriendRequestAppService(
        IFriendRequestRepository friendRequestRepository,
        IContactRepository contactRepository,
        IUserRepository userRepository,
        IRealtimeNotifier realtimeNotifier,
        IConversationService conversationService,
        IConversationRepository conversationRepository,
        IMessageRepository messageRepository,
        IUserConversationSummaryRepository summaryRepository)
    {
        _friendRequestRepository = friendRequestRepository;
        _contactRepository = contactRepository;
        _userRepository = userRepository;
        _realtimeNotifier = realtimeNotifier;
        _conversationService = conversationService;
        _conversationRepository = conversationRepository;
        _messageRepository = messageRepository;
        _summaryRepository = summaryRepository;
    }

    public virtual async Task<FriendRequestListResponse> GetMyRequestsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var sent = await _friendRequestRepository.GetBySenderIdAsync(currentUserId, cancellationToken);
        var received = await _friendRequestRepository.GetByReceiverIdAsync(currentUserId, cancellationToken);

        return new FriendRequestListResponse
        {
            SentRequests = sent.OrderByDescending(x => x.CreatedAt).Select(Map).ToList(),
            ReceivedRequests = received.OrderByDescending(x => x.CreatedAt).Select(Map).ToList(),
            TotalPendingReceived = received.Count(x => x.Status == FriendRequestStatus.Pending)
        };
    }

    public virtual async Task<FriendRequestStatsResponse> GetStatsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var sent = await _friendRequestRepository.GetBySenderIdAsync(currentUserId, cancellationToken);
        var received = await _friendRequestRepository.GetByReceiverIdAsync(currentUserId, cancellationToken);

        return new FriendRequestStatsResponse
        {
            PendingReceivedCount = received.Count(x => x.Status == FriendRequestStatus.Pending),
            TotalSent = sent.Count,
            TotalReceived = received.Count,
            AcceptedCount = sent.Count(x => x.Status == FriendRequestStatus.Accepted) + received.Count(x => x.Status == FriendRequestStatus.Accepted),
            RejectedCount = sent.Count(x => x.Status == FriendRequestStatus.Rejected) + received.Count(x => x.Status == FriendRequestStatus.Rejected)
        };
    }

    public virtual async Task<FriendRequestResponse> SendAsync(Guid currentUserId, SendFriendRequest request, CancellationToken cancellationToken = default)
    {
        if (await _contactRepository.IsContactAsync(currentUserId, request.ReceiverId, cancellationToken))
        {
            throw new InvalidOperationException("对方已经是你的好友");
        }

        if (await _friendRequestRepository.HasPendingRequestAsync(currentUserId, request.ReceiverId, cancellationToken))
        {
            throw new InvalidOperationException("已经发送过待处理的好友请求");
        }

        var receiver = await _userRepository.GetByIdAsync(request.ReceiverId, cancellationToken)
            ?? throw new InvalidOperationException("目标用户不存在");
        _ = receiver;

        var entity = FriendRequest.Create(currentUserId, request.ReceiverId, request.Message);
        await _friendRequestRepository.AddAsync(entity, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        var saved = (await _friendRequestRepository.GetBySenderIdAsync(currentUserId, cancellationToken))
            .First(x => x.Id == entity.Id);
        await NotifyReceiverAsync(entity.ReceiverId, cancellationToken, isNewRequest: true);
        return Map(saved);
    }

    public virtual async Task<OperationResult> AcceptAsync(Guid currentUserId, AcceptFriendRequest request, CancellationToken cancellationToken = default)
    {
        var entity = await _friendRequestRepository.GetByIdAsync(request.RequestId, cancellationToken);
        if (entity == null || entity.ReceiverId != currentUserId)
        {
            return OperationResult.ErrorResult("好友请求不存在");
        }

        if (entity.Status != FriendRequestStatus.Pending)
        {
            return OperationResult.ErrorResult("该好友请求已处理");
        }

        entity.Accept(request.RemarkAlias);

        if (!await _contactRepository.IsContactAsync(entity.SenderId, entity.ReceiverId, cancellationToken))
        {
            await _contactRepository.AddAsync(Contact.Create(entity.SenderId, entity.ReceiverId, request.RemarkAlias), cancellationToken);
        }

        if (!await _contactRepository.IsContactAsync(entity.ReceiverId, entity.SenderId, cancellationToken))
        {
            await _contactRepository.AddAsync(Contact.Create(entity.ReceiverId, entity.SenderId), cancellationToken);
        }

        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await AddFriendAcceptedMessageAsync(entity, cancellationToken);
        await NotifyReceiverAsync(currentUserId, cancellationToken);
        await NotifyReceiverAsync(entity.SenderId, cancellationToken);
        return OperationResult.SuccessResult("已添加为好友");
    }

    public virtual async Task<OperationResult> RejectAsync(Guid currentUserId, RejectFriendRequest request, CancellationToken cancellationToken = default)
    {
        var entity = await _friendRequestRepository.GetByIdAsync(request.RequestId, cancellationToken);
        if (entity == null || entity.ReceiverId != currentUserId)
        {
            return OperationResult.ErrorResult("好友请求不存在");
        }

        if (entity.Status != FriendRequestStatus.Pending)
        {
            return OperationResult.ErrorResult("该好友请求已处理");
        }

        entity.Reject();
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyReceiverAsync(currentUserId, cancellationToken);
        return OperationResult.SuccessResult("已拒绝");
    }

    public virtual async Task<OperationResult> IgnoreAsync(Guid currentUserId, IgnoreFriendRequest request, CancellationToken cancellationToken = default)
    {
        var entity = await _friendRequestRepository.GetByIdAsync(request.RequestId, cancellationToken);
        if (entity == null || entity.ReceiverId != currentUserId)
        {
            return OperationResult.ErrorResult("好友请求不存在");
        }

        if (entity.Status != FriendRequestStatus.Pending)
        {
            return OperationResult.ErrorResult("该好友请求已处理");
        }

        entity.Ignore();
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await NotifyReceiverAsync(currentUserId, cancellationToken);
        return OperationResult.SuccessResult("已忽略");
    }

    private async Task AddFriendAcceptedMessageAsync(FriendRequest request, CancellationToken cancellationToken)
    {
        var created = await _conversationService.CreatePrivateAsync(request.ReceiverId,
            new CreatePrivateConversationRequest { TargetUserId = request.SenderId }, cancellationToken);
        var conversation = await _conversationRepository.GetWithMembersAsync(created.Id, cancellationToken)
            ?? throw new InvalidOperationException("好友会话创建失败");
        var message = Message.CreateFriendAccepted(conversation.Id, request.ReceiverId, conversation.AllocateNextMessageSequence());
        conversation.ApplyLastMessage(message);
        await _messageRepository.AddAsync(message, cancellationToken);
        var summaries = await _summaryRepository.GetAllForConversationAsync(conversation.Id, cancellationToken);
        foreach (var summary in summaries)
        {
            if (summary.IsDeleted)
            {
                summary.Restore(summary.ConversationTitle, summary.ConversationAvatar, ConversationType.Private);
            }
            summary.UpdateLastMessage(message);
            summary.IncreaseUnreadTo(message.Sequence);
        }
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        await _realtimeNotifier.SendToUsersAsync(new[] { request.SenderId.ToString(), request.ReceiverId.ToString() },
            "ReceiveMessage", new MessageResponse
            {
                Id = message.Id, ConversationId = conversation.Id, SenderId = message.SenderId,
                Sequence = message.Sequence, Type = (int)message.Type, Content = message.Content,
                Status = (int)message.Status, CreatedAt = message.CreatedAt
            }, cancellationToken);
    }

    private async Task NotifyReceiverAsync(Guid receiverId, CancellationToken cancellationToken, bool isNewRequest = false)
    {
        var pendingReceivedCount = await _friendRequestRepository.GetPendingCountAsync(receiverId, cancellationToken);
        await _realtimeNotifier.SendToUserAsync(
            receiverId.ToString(), "FriendRequestChanged", new { pendingReceivedCount, isNewRequest }, cancellationToken);
    }

    private static FriendRequestResponse Map(FriendRequest entity)
    {
        return new FriendRequestResponse
        {
            Id = entity.Id,
            SenderId = entity.SenderId,
            SenderUsername = entity.Sender?.Username ?? string.Empty,
            SenderNickname = entity.Sender?.Nickname,
            SenderAvatar = entity.Sender?.Avatar,
            ReceiverId = entity.ReceiverId,
            ReceiverUsername = entity.Receiver?.Username ?? string.Empty,
            ReceiverNickname = entity.Receiver?.Nickname,
            ReceiverAvatar = entity.Receiver?.Avatar,
            Message = entity.Message,
            Status = (int)entity.Status,
            RemarkAlias = entity.RemarkAlias,
            RespondedAt = entity.RespondedAt,
            CreatedAt = entity.CreatedAt
        };
    }
}
