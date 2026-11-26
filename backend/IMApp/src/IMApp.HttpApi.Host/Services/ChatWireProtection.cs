using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using IMApp.Domain.Exceptions;
using IMApp.HttpApi.Media;
using Microsoft.AspNetCore.WebUtilities;

namespace IMApp.HttpApi.Host.Services;

public sealed class ChatWireProtection : IChatWireProtection
{
    private const int NonceSize = 12;
    private const int TagSize = 16;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly byte[] _root;

    public ChatWireProtection(IConfiguration configuration)
    {
        var master = Convert.FromBase64String(configuration["ChatEncryption:Key"] ?? "");
        if (master.Length != 32)
        {
            throw new InvalidOperationException("ChatEncryption:Key must encode 32 bytes");
        }
        _root = HMACSHA256.HashData(master, "IMApp wire protection v1"u8);
        CryptographicOperations.ZeroMemory(master);
    }

    public ChatWireSession CreateSession(Guid userId)
    {
        var id = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
        return new ChatWireSession(id, Convert.ToBase64String(Key($"send:{userId:N}:{id}")),
            Convert.ToBase64String(Key($"receive:{userId:N}")));
    }

    public ChatEnvelope Seal<T>(Guid userId, string purpose, T value) =>
        new(Convert.ToBase64String(Encrypt(Key($"receive:{userId:N}"), purpose, value)));

    public T Open<T>(Guid userId, string purpose, ChatEnvelope envelope)
    {
        try
        {
            if (envelope.Session is not { Length: 22 } session || WebEncoders.Base64UrlDecode(session).Length != 16 ||
                envelope.Payload is not { Length: > 0 and <= 1_048_576 } payload)
            {
                throw new FormatException();
            }
            return Decrypt<T>(Key($"send:{userId:N}:{session}"), purpose, Convert.FromBase64String(payload));
        }
        catch (Exception error) when (error is FormatException or CryptographicException or JsonException or ArgumentException)
        {
            throw new ValidationException("无效的加密消息，请刷新后重试");
        }
    }

    public string ProtectReference<T>(string purpose, T value) =>
        WebEncoders.Base64UrlEncode(Encrypt(Key($"reference:{purpose}"), purpose, value));

    public T? ReadReference<T>(string purpose, string token) where T : class
    {
        if (token.Length is 0 or > 2048)
        {
            return null;
        }
        try
        {
            return Decrypt<T>(Key($"reference:{purpose}"), purpose, WebEncoders.Base64UrlDecode(token));
        }
        catch (Exception error) when (error is FormatException or CryptographicException or JsonException or ArgumentException)
        {
            return null;
        }
    }

    private byte[] Key(string purpose) => HMACSHA256.HashData(_root, Encoding.UTF8.GetBytes(purpose));

    private static byte[] Encrypt<T>(byte[] key, string purpose, T value)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(value, Json);
        var blob = new byte[NonceSize + bytes.Length + TagSize];
        var nonce = blob.AsSpan(0, NonceSize);
        RandomNumberGenerator.Fill(nonce);
        using var aes = new AesGcm(key, TagSize);
        aes.Encrypt(nonce, bytes, blob.AsSpan(NonceSize, bytes.Length), blob.AsSpan(NonceSize + bytes.Length),
            Encoding.UTF8.GetBytes(purpose));
        return blob;
    }

    private static T Decrypt<T>(byte[] key, string purpose, byte[] blob)
    {
        if (blob.Length <= NonceSize + TagSize)
        {
            throw new FormatException();
        }
        var bytes = new byte[blob.Length - NonceSize - TagSize];
        using var aes = new AesGcm(key, TagSize);
        aes.Decrypt(blob.AsSpan(0, NonceSize), blob.AsSpan(NonceSize, bytes.Length), blob.AsSpan(NonceSize + bytes.Length),
            bytes, Encoding.UTF8.GetBytes(purpose));
        return JsonSerializer.Deserialize<T>(bytes, Json) ?? throw new JsonException();
    }
}
