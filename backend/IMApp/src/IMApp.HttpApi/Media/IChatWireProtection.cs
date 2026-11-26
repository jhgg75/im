namespace IMApp.HttpApi.Media;

public sealed record ChatEnvelope(string Payload, string? Session = null);
public sealed record ChatWireSession(string Id, string SendKey, string ReceiveKey);

public interface IChatWireProtection
{
    ChatWireSession CreateSession(Guid userId);
    ChatEnvelope Seal<T>(Guid userId, string purpose, T value);
    T Open<T>(Guid userId, string purpose, ChatEnvelope envelope);
    string ProtectReference<T>(string purpose, T value);
    T? ReadReference<T>(string purpose, string token) where T : class;
}
