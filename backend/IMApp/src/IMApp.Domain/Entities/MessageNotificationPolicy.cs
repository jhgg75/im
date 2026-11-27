using System.Text.Json;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Entities;

public static class MessageNotificationPolicy
{
    public static bool ShouldNotify(Guid senderId, MessageType type, string? extraData, ConversationMember recipient)
    {
        return !recipient.IsDeleted && recipient.UserId != senderId && type != MessageType.System &&
            (!recipient.IsMuted || IsMentioned(extraData, recipient.UserId));
    }

    public static bool IsMentioned(string? extraData, Guid userId)
    {
        if (string.IsNullOrWhiteSpace(extraData))
        {
            return false;
        }

        try
        {
            using var document = JsonDocument.Parse(extraData);
            if (document.RootElement.ValueKind != JsonValueKind.Object ||
                !document.RootElement.TryGetProperty("mentions", out var mentions) ||
                mentions.ValueKind != JsonValueKind.Array)
            {
                return false;
            }

            return mentions.EnumerateArray().Any(mention =>
                mention.ValueKind == JsonValueKind.Object &&
                mention.TryGetProperty("userId", out var id) && id.ValueKind == JsonValueKind.String &&
                Guid.TryParse(id.GetString(), out var mentionedId) && mentionedId == userId);
        }
        catch (JsonException)
        {
            return false;
        }
    }
}
