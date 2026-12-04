using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.Administration;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using IMApp.Domain.Security;

namespace IMApp.HttpApi.Host.Services;

public class JwtIdentityService : IIdentityService, IAdministrationTokenIssuer
{
    private readonly IConfiguration _configuration;

    public JwtIdentityService(IConfiguration configuration)
    {
        _configuration = configuration;
    }

    public Task<string> GenerateTokenAsync(Guid userId, string username, string? nickname, IEnumerable<string> roles,
        Guid? sessionStamp, string clientType, Guid clientSessionId, CancellationToken cancellationToken = default)
    {
        var audience = _configuration["Jwt:Audience"] ?? "IMAppClient";
        var expires = DateTime.UtcNow.AddHours(int.TryParse(_configuration["Jwt:ExpireHours"], out var expireHours) ? expireHours : 24);
        return Task.FromResult(WriteToken(userId, username, nickname, roles, audience, expires,
            sessionStamp: sessionStamp, clientType: clientType, clientSessionId: clientSessionId));
    }

    public AdministrationSession Issue(Guid userId, string username, string? nickname, Guid? sessionStamp)
    {
        var expires = DateTime.UtcNow.AddHours(2);
        var token = WriteToken(userId, username, nickname, [], GetAdministrationAudience(_configuration), expires, administration: true, sessionStamp: sessionStamp);
        return new AdministrationSession(userId, username, nickname, token, expires);
    }

    internal static string GetAdministrationAudience(IConfiguration configuration) =>
        (configuration["Jwt:Audience"] ?? "IMAppClient") + ".Administration";

    private string WriteToken(Guid userId, string username, string? nickname, IEnumerable<string> roles,
        string audience, DateTime expires, bool administration = false, Guid? sessionStamp = null, string? clientType = null, Guid? clientSessionId = null)
    {
        var key = GetSigningKey(_configuration);
        var issuer = _configuration["Jwt:Issuer"] ?? "IMApp";

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, userId.ToString()),
            new(ClaimTypes.Name, username)
        };
        if (sessionStamp.HasValue)
        {
            claims.Add(new Claim(ChatSessionGuard.StampClaim, sessionStamp.Value.ToString("N")));
        }
        if (clientSessionId.HasValue)
        {
            claims.Add(new Claim(ClientSessionClaims.Platform, clientType!));
            claims.Add(new Claim(ClientSessionClaims.SessionId, clientSessionId.Value.ToString("N")));
        }

        if (!string.IsNullOrWhiteSpace(nickname))
        {
            claims.Add(new Claim(ClaimTypes.GivenName, nickname));
        }

        foreach (var role in roles)
        {
            claims.Add(new Claim(ClaimTypes.Role, role));
        }

        if (administration)
        {
            claims.Add(new Claim(AdministrationAuthentication.SessionClaim, "true"));
        }

        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key));
        var token = new JwtSecurityToken(
            issuer,
            audience,
            claims,
            expires: expires,
            signingCredentials: new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256));

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public Task<bool> ValidateTokenAsync(string token, CancellationToken cancellationToken = default)
    {
        try
        {
            var handler = new JwtSecurityTokenHandler();
            handler.ValidateToken(token, BuildValidationParameters(), out _);
            return Task.FromResult(true);
        }
        catch
        {
            return Task.FromResult(false);
        }
    }

    public Task<TokenPayload?> GetTokenPayloadAsync(string token, CancellationToken cancellationToken = default)
    {
        try
        {
            var handler = new JwtSecurityTokenHandler();
            handler.ValidateToken(token, BuildValidationParameters(), out var validatedToken);
            var jwt = (JwtSecurityToken)validatedToken;

            var payload = new TokenPayload
            {
                UserId = Guid.Parse(jwt.Claims.First(x => x.Type == ClaimTypes.NameIdentifier).Value),
                Username = jwt.Claims.FirstOrDefault(x => x.Type == ClaimTypes.Name)?.Value ?? string.Empty,
                Nickname = jwt.Claims.FirstOrDefault(x => x.Type == ClaimTypes.GivenName)?.Value,
                Roles = jwt.Claims.Where(x => x.Type == ClaimTypes.Role).Select(x => x.Value).ToList()
            };

            return Task.FromResult<TokenPayload?>(payload);
        }
        catch
        {
            return Task.FromResult<TokenPayload?>(null);
        }
    }

    public string HashPassword(string password, string salt)
    {
        using var sha256 = SHA256.Create();
        var bytes = Encoding.UTF8.GetBytes(password + salt);
        return Convert.ToHexString(sha256.ComputeHash(bytes));
    }

    public string GenerateSalt()
    {
        var bytes = RandomNumberGenerator.GetBytes(16);
        return Convert.ToHexString(bytes);
    }

    public bool VerifyPassword(string password, string passwordHash, string salt)
    {
        return HashPassword(password, salt) == passwordHash;
    }

    internal static string GetSigningKey(IConfiguration configuration)
    {
        var key = configuration["Jwt:Key"];
        if (string.IsNullOrWhiteSpace(key) || Encoding.UTF8.GetByteCount(key) < 32 ||
            key is "your-super-secret-key-here-at-least-32-characters" or "change-this-secret-key-to-at-least-32-characters")
        {
            throw new InvalidOperationException("请设置长度至少 32 字节的独立 JWT 签名密钥 Jwt__Key");
        }

        return key;
    }

    private TokenValidationParameters BuildValidationParameters()
    {
        var key = GetSigningKey(_configuration);
        var issuer = _configuration["Jwt:Issuer"] ?? "IMApp";
        var audience = _configuration["Jwt:Audience"] ?? "IMAppClient";

        return new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateIssuerSigningKey = true,
            ValidateLifetime = true,
            ValidIssuer = issuer,
            ValidAudience = audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key))
        };
    }
}

public class CurrentUserService : ICurrentUserService
{
    private readonly IHttpContextAccessor _httpContextAccessor;

    public CurrentUserService(IHttpContextAccessor httpContextAccessor)
    {
        _httpContextAccessor = httpContextAccessor;
    }

    public Guid? UserId
    {
        get
        {
            var value = _httpContextAccessor.HttpContext?.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            return Guid.TryParse(value, out var userId) ? userId : null;
        }
    }

    public string? Username => _httpContextAccessor.HttpContext?.User.FindFirst(ClaimTypes.Name)?.Value;
    public string? Nickname => _httpContextAccessor.HttpContext?.User.FindFirst(ClaimTypes.GivenName)?.Value;
    public bool IsAuthenticated => _httpContextAccessor.HttpContext?.User.Identity?.IsAuthenticated ?? false;
    public IReadOnlyList<string> Roles => _httpContextAccessor.HttpContext?.User.FindAll(ClaimTypes.Role).Select(x => x.Value).ToList() ?? [];
    public bool IsInRole(string role) => Roles.Contains(role);
}

public class MemoryCacheService : ICacheService
{
    private readonly IMemoryCache _memoryCache;

    public MemoryCacheService(IMemoryCache memoryCache)
    {
        _memoryCache = memoryCache;
    }

    public Task<T?> GetAsync<T>(string key, CancellationToken cancellationToken = default)
    {
        _memoryCache.TryGetValue(key, out T? value);
        return Task.FromResult(value);
    }

    public Task SetAsync<T>(string key, T value, TimeSpan? expiration = null, CancellationToken cancellationToken = default)
    {
        _memoryCache.Set(key, value, expiration ?? TimeSpan.FromHours(1));
        return Task.CompletedTask;
    }

    public Task RemoveAsync(string key, CancellationToken cancellationToken = default)
    {
        _memoryCache.Remove(key);
        return Task.CompletedTask;
    }

    public Task<bool> ExistsAsync(string key, CancellationToken cancellationToken = default)
    {
        return Task.FromResult(_memoryCache.TryGetValue(key, out _));
    }

    public async Task<T?> GetOrCreateAsync<T>(string key, Func<Task<T>> factory, TimeSpan? expiration = null, CancellationToken cancellationToken = default)
    {
        if (_memoryCache.TryGetValue(key, out T? cached))
        {
            return cached;
        }

        var value = await factory();
        _memoryCache.Set(key, value, expiration ?? TimeSpan.FromHours(1));
        return value;
    }
}

public class SystemDateTimeService : IDateTime
{
    public DateTime Now => DateTime.Now;
    public DateTime UtcNow => DateTime.UtcNow;
}
