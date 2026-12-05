using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Entities;
using IMApp.Domain.Enums;

namespace IMApp.Application.Services;

internal static class GroupDissolutionNotice
{
    public static MessageResponse Map(UserConversationSummary summary, bool? byAdministrator = null)
    {
        return new MessageResponse
        {
            Id = summary.LastMessageId!.Value,
            ConversationId = summary.ConversationId,
            SenderId = summary.LastMessageSenderId!.Value,
            SenderName = (byAdministrator ?? summary.Conversation?.DissolvedByAdministratorId.HasValue ?? false) ? "系统管理员" : "群主",
            Sequence = summary.LastMessageSequence,
            Type = (int)MessageType.System,
            Content = summary.LastMessageContent!,
            Status = (int)MessageStatus.Sent,
            CreatedAt = summary.LastMessageTime!.Value
        };
    }
}
