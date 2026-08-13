using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using IMApp.Application.Common.Interfaces;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Repositories;
using IMApp.Infrastructure.Data;
using IMApp.Infrastructure.Repositories;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

namespace IMApp.Infrastructure.Services;

public class JwtIdentityService : IIdentityService
{
    private readonly IConfiguration _configuration;

    public JwtIdentityService(IConfiguration configuration)
    {
        _configuration = configuration;
    }

    public Task<string> GenerateTokenAsync(Guid userId, string username, string? nickname, IEnumerable<string> roles, CancellationToken cancellationToken = default)
    {
        var key = _configuration["Jwt:Key"] ?? "your-super-secret-key-here-at-least-32-characters";
        var issuer = _configuration["Jwt:Issuer"] ?? "IMApp";
        var audience = _configuration["Jwt:Audience"] ?? "IMAppClient";
        var expires = DateTime.UtcNow.AddHours(int.TryParse(_configuration["Jwt:ExpireHours"], out var expireHours) ? expireHours : 24);

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, userId.ToString()),
            new(ClaimTypes.Name, username)
        };

        if (!string.IsNullOrWhiteSpace(nickname))
        {
            claims.Add(new Claim(ClaimTypes.GivenName, nickname));
        }

        foreach (var role in roles)
        {
            claims.Add(new Claim(ClaimTypes.Role, role));
        }

        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key));
        var token = new JwtSecurityToken(
            issuer,
            audience,
            claims,
            expires: expires,
            signingCredentials: new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256));

        return Task.FromResult(new JwtSecurityTokenHandler().WriteToken(token));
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

    private TokenValidationParameters BuildValidationParameters()
    {
        var key = _configuration["Jwt:Key"] ?? "your-super-secret-key-here-at-least-32-characters";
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

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var provider = configuration["DatabaseProvider"] ?? "SQLite";
        var connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? "Data Source=imapp.db";

        services.AddDbContext<IMAppDbContext>(options =>
        {
            if (string.Equals(provider, "SQLServer", StringComparison.OrdinalIgnoreCase))
            {
                options.UseSqlServer(connectionString);
            }
            else
            {
                options.UseSqlite(connectionString);
            }
        });

        services.AddSingleton<IHttpContextAccessor, HttpContextAccessor>();
        services.AddMemoryCache();

        services.AddScoped<IUnitOfWork, EfUnitOfWork>();
        services.AddScoped<IUserRepository, UserRepository>();
        services.AddScoped<IContactRepository, ContactRepository>();
        services.AddScoped<IFriendRequestRepository, FriendRequestRepository>();
        services.AddScoped<IConversationRepository, ConversationRepository>();
        services.AddScoped<IMessageRepository, MessageRepository>();
        services.AddScoped<IUserConversationSummaryRepository, UserConversationSummaryRepository>();
        services.AddScoped<IMomentRepository, MomentRepository>();

        services.AddSingleton<IIdentityService, JwtIdentityService>();
        services.AddScoped<ICurrentUserService, CurrentUserService>();
        services.AddSingleton<IDateTime, SystemDateTimeService>();
        services.AddSingleton<ICacheService, MemoryCacheService>();

        return services;
    }
}
