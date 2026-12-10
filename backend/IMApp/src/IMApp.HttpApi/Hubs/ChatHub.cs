using System.Security.Claims;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.Services;
using IMApp.HttpApi.Media;
using IMApp.Domain.Enums;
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

    public async Task ReportUploadProgress(UploadProgressRequest request)
    {
        const string stateKey = "video-upload-progress";
        if (!Context.Items.TryGetValue(stateKey, out var state))
        {
            state = new Dictionary<Guid, (Guid ConversationId, long Total, long Uploaded, DateTime Updated)>();
            Context.Items[stateKey] = state;
        }
        var uploads = (Dictionary<Guid, (Guid ConversationId, long Total, long Uploaded, DateTime Updated)>)state!;
        var now = DateTime.UtcNow;
        foreach (var stale in uploads.Where(item => now - item.Value.Updated > TimeSpan.FromMinutes(3)).Select(item => item.Key).ToArray()) uploads.Remove(stale);
        if (uploads.TryGetValue(request.UploadId, out var previous))
        {
            if (previous.ConversationId != request.ConversationId || previous.Total != request.TotalBytes || request.UploadedBytes < previous.Uploaded)
                throw new HubException("上传进度顺序无效");
            if (request.Stage == MessageUploadStage.Uploading && now - previous.Updated < TimeSpan.FromMilliseconds(250)) return;
        }
        else if (uploads.Count >= 32) throw new HubException("同时上传的任务过多");

        var audience = await _messageService.PrepareUploadProgressAsync(GetCurrentUserId(), request, Context.ConnectionAborted);
        // Ephemeral status is delivered now; it is never deferred until an upload's
        // HTTP transaction ends, stored as a chat message, or counted as unread.
        await Clients.Users(audience.UserIds.Select(id => id.ToString()).ToArray())
            .SendAsync("MessageUploadProgress", audience.Progress, Context.ConnectionAborted);
        if (request.Stage >= MessageUploadStage.Failed) uploads.Remove(request.UploadId);
        else uploads[request.UploadId] = (request.ConversationId, request.TotalBytes, request.UploadedBytes, now);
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
