namespace IMApp.Application.Common.Interfaces;

/// <summary>
/// 身份验证服务接口
/// </summary>
public interface IIdentityService
{
    Task<string> GenerateTokenAsync(Guid userId, string username, string? nickname, IEnumerable<string> roles,
        Guid? sessionStamp, string clientType, Guid clientSessionId, CancellationToken cancellationToken = default);
    Task<bool> ValidateTokenAsync(string token, CancellationToken cancellationToken = default);
    Task<TokenPayload?> GetTokenPayloadAsync(string token, CancellationToken cancellationToken = default);
    string HashPassword(string password, string salt);
    string GenerateSalt();
    bool VerifyPassword(string password, string passwordHash, string salt);
}

public class TokenPayload
{
    public Guid UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public List<string> Roles { get; set; } = new();
}
