namespace IMApp.Domain.Repositories;

public record ConversationReadPosition(long LastReadSequence, Guid? LastReadMessageId, long LastMessageSequence, int UnreadCount);
