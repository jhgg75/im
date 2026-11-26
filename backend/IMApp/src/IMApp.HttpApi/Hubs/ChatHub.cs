using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.Services;
using IMApp.Application.DTOs.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace IMApp.HttpApi.Hubs;

[Authorize]
public class ChatHub : Hub
{
    private readonly IMessageService _messageService;

    private readonly IConversationService _conversations;

    public ChatHub(IMessageService messageService, IConversationService conversations)
    {
        _messageService = messageService;
        _conversations = conversations;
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

    public async Task<MessageResponse> SendMessage(SendMessageRequest request)
    {
        var userId = GetCurrentUserId();
        return await _messageService.SendAsync(userId, request, Context.ConnectionAborted);
    }

    public async Task<OperationResult> MarkAsRead(MarkMessagesAsReadRequest request)
    {
        var userId = GetCurrentUserId();
        return await _messageService.MarkAsReadAsync(userId, request, Context.ConnectionAborted);
    }

    public async Task<OperationResult> RecallMessage(RecallMessageRequest request)
    {
        var userId = GetCurrentUserId();
        return await _messageService.RecallAsync(userId, request, Context.ConnectionAborted);
    }

    public async Task<List<OfflineMessageResponse>> SyncOfflineMessages()
    {
        var userId = GetCurrentUserId();
        return await _messageService.GetOfflineMessagesAsync(userId, Context.ConnectionAborted);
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
