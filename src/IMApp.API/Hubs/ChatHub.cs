using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace IMApp.API.Hubs;

[Authorize]
public class ChatHub : Hub
{
    private readonly IMessageService _messageService;

    public ChatHub(IMessageService messageService)
    {
        _messageService = messageService;
    }

    public async Task JoinConversation(Guid conversationId)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, conversationId.ToString());
    }

    public async Task LeaveConversation(Guid conversationId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, conversationId.ToString());
    }

    public async Task<object> SendMessage(SendMessageRequest request)
    {
        var userId = GetCurrentUserId();
        return await _messageService.SendAsync(userId, request);
    }

    public async Task<object> MarkAsRead(MarkMessagesAsReadRequest request)
    {
        var userId = GetCurrentUserId();
        return await _messageService.MarkAsReadAsync(userId, request);
    }

    public async Task<object> RecallMessage(RecallMessageRequest request)
    {
        var userId = GetCurrentUserId();
        return await _messageService.RecallAsync(userId, request);
    }

    public async Task<object> SyncOfflineMessages()
    {
        var userId = GetCurrentUserId();
        return await _messageService.GetOfflineMessagesAsync(userId);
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
