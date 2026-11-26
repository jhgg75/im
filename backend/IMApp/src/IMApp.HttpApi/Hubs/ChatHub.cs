using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.Services;
using IMApp.HttpApi.Media;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace IMApp.HttpApi.Hubs;

[Authorize]
public class ChatHub : Hub
{
    private readonly IMessageService _messageService;

    private readonly IConversationService _conversations;
    private readonly IChatWireProtection _wire;
    private readonly IProtectedMessageMedia _media;

    public ChatHub(IMessageService messageService, IConversationService conversations, IChatWireProtection wire,
        IProtectedMessageMedia media)
    {
        _messageService = messageService;
        _conversations = conversations;
        _wire = wire;
        _media = media;
    }

    public async Task JoinConversation(Guid conversationId)
    {
        if (!await _conversations.IsMemberAsync(conversationId, GetCurrentUserId(), Context.ConnectionAborted))
        {
            throw new HubException("当前用户不在会话中");
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, conversationId.ToString(), Context.ConnectionAborted);
    }

    public async Task LeaveConversation(Guid conversationId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, conversationId.ToString());
    }

    public async Task<ChatEnvelope> SendMessage(ChatEnvelope envelope)
    {
        var userId = GetCurrentUserId();
        var request = _wire.Open<SendMessageRequest>(userId, "send", envelope);
        request.Content = await _media.ResolveSendReferenceAsync(userId, request.MessageType, request.Content, Context.ConnectionAborted);
        var result = await _messageService.SendAsync(userId, request, Context.ConnectionAborted);
        return _wire.Seal(userId, "send", _media.Project(userId, result));
    }

    public async Task<ChatEnvelope> MarkAsRead(ChatEnvelope envelope)
    {
        var userId = GetCurrentUserId();
        var result = await _messageService.MarkAsReadAsync(userId,
            _wire.Open<MarkMessagesAsReadRequest>(userId, "read", envelope), Context.ConnectionAborted);
        return _wire.Seal(userId, "read", result);
    }

    public async Task<ChatEnvelope> RecallMessage(ChatEnvelope envelope)
    {
        var userId = GetCurrentUserId();
        var result = await _messageService.RecallAsync(userId,
            _wire.Open<RecallMessageRequest>(userId, "recall", envelope), Context.ConnectionAborted);
        return _wire.Seal(userId, "recall", result);
    }

    public async Task<ChatEnvelope> SyncOfflineMessages()
    {
        var userId = GetCurrentUserId();
        var result = await _messageService.GetOfflineMessagesAsync(userId, Context.ConnectionAborted);
        return _wire.Seal(userId, "offline", result.Select(message => _media.Project(userId, message)));
    }

    private Guid GetCurrentUserId()
    {
        var userId = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var parsed))
        {
            throw new HubException("用户未登录");
        }

        return parsed;
    }
}
