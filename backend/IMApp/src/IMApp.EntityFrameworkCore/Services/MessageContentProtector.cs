using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;

namespace IMApp.EntityFrameworkCore.Services;

public sealed class MessageContentProtector
{
    private const int NonceSize = 12;
    private const int TagSize = 16;
    private const string Prefix = "im:v1:";
    private readonly byte[] _key;

    public MessageContentProtector(IConfiguration configuration)
    {
        var configuredKey = configuration["ChatEncryption:Key"];
        if (string.IsNullOrWhiteSpace(configuredKey))
        {
            throw new InvalidOperationException("请设置 ChatEncryption__Key（Base64 编码的 32 字节随机密钥）");
        }

        _key = Convert.FromBase64String(configuredKey);
        if (_key.Length != 32)
        {
            throw new InvalidOperationException("ChatEncryption__Key 必须是 Base64 编码的 32 字节密钥");
        }
        KeyFingerprint = Convert.ToHexString(SHA256.HashData(_key));
    }

    public string KeyFingerprint { get; }

    public string Protect(string text, string purpose) =>
        Prefix + Convert.ToBase64String(ProtectBytes(Encoding.UTF8.GetBytes(text), Encoding.UTF8.GetBytes(purpose)));

    public string Unprotect(string value, string purpose)
    {
        if (!value.StartsWith(Prefix, StringComparison.Ordinal))
        {
            throw new CryptographicException("聊天字段缺少有效的密文标记");
        }

        var payload = Convert.FromBase64String(value[Prefix.Length..]);
        var plaintext = new byte[payload.Length - NonceSize - TagSize];
        UnprotectBytes(payload, plaintext, Encoding.UTF8.GetBytes(purpose));
        return Encoding.UTF8.GetString(plaintext);
    }

    public const int BlockOverhead = NonceSize + TagSize;

    public byte[] ProtectBytes(ReadOnlySpan<byte> plaintext, ReadOnlySpan<byte> associatedData)
    {
        var result = new byte[plaintext.Length + BlockOverhead];
        var nonce = result.AsSpan(0, NonceSize);
        RandomNumberGenerator.Fill(nonce);
        using var aes = new AesGcm(_key, TagSize);
        aes.Encrypt(nonce, plaintext, result.AsSpan(BlockOverhead), result.AsSpan(NonceSize, TagSize), associatedData);
        return result;
    }

    public void UnprotectBytes(ReadOnlySpan<byte> payload, Span<byte> plaintext, ReadOnlySpan<byte> associatedData)
    {
        using var aes = new AesGcm(_key, TagSize);
        aes.Decrypt(payload[..NonceSize], payload[BlockOverhead..], payload.Slice(NonceSize, TagSize), plaintext, associatedData);
    }
}
