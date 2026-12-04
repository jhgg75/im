namespace IMApp.Application.DTOs.Responses;

public sealed record ConversationReadPositionResponse(Guid Id, long LastReadSequence, long LastMessageSequence, int UnreadCount);
