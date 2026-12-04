using System.Security.Cryptography;
using System.Text;
using IMApp.Domain.Exceptions;

namespace IMApp.HttpApi.Host.OAuth;

// Short-lived authorization handoffs, bounded independently of the chat cache.
// A callback's public state can never redeem an IM session without the caller's secret.
public sealed class OAuthLoginFlows
{
    private readonly Dictionary<string, Flow> _flows = new();
    private readonly object _gate = new();
    public SemaphoreSlim RedemptionGate { get; } = new(1, 1);

    public Flow Create(string provider, string platform, string returnTarget)
    {
        lock (_gate)
        {
            foreach (var key in _flows.Where(pair => pair.Value.ExpiresAt <= DateTime.UtcNow).Select(pair => pair.Key).ToList())
            {
                _flows.Remove(key);
            }
            if (_flows.Count >= 512)
            {
                throw new InvalidOperationException("登录请求较多，请稍后再试");
            }
            var flow = new Flow(provider, platform, returnTarget);
            _flows.Add(flow.Ticket, flow);
            return flow;
        }
    }

    public Flow? Find(string provider, string? ticket)
    {
        if (ticket is null || ticket.Length != 43)
        {
            return null;
        }
        lock (_gate)
        {
            return _flows.TryGetValue(ticket, out var flow) && flow.Provider == provider && flow.ExpiresAt > DateTime.UtcNow ? flow : null;
        }
    }

    public Flow Authenticate(string provider, string ticket, string secret)
    {
        var flow = Find(provider, ticket);
        if (flow is null || secret.Length != 43 || !CryptographicOperations.FixedTimeEquals(Hash(secret), flow.SecretHash))
        {
            throw new ForbiddenException("授权已失效，请重新发起第三方登录");
        }
        return flow;
    }

    public static string RandomToken() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    public static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));
    public static string Challenge(string value) => Convert.ToBase64String(Hash(value)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public sealed class Flow(string provider, string platform, string returnTarget)
    {
        public string ReturnTarget { get; } = returnTarget;
        public string Provider { get; } = provider;
        public string Ticket { get; } = RandomToken();
        public string Secret { get; private set; } = RandomToken();
        public byte[] SecretHash { get; private set; } = [];
        public string Verifier { get; } = RandomToken();
        public string? Correlation { get; set; }
        public string Platform { get; } = platform;
        public DateTime ExpiresAt { get; } = DateTime.UtcNow.AddMinutes(10);
        public string Status { get; set; } = "pending";
        public string? Error { get; set; }
        public ExternalLoginProfile? Profile { get; set; }
        public object Gate { get; } = new();

        public string TakeSecret()
        {
            var value = Secret;
            SecretHash = Hash(value);
            Secret = string.Empty;
            return value;
        }
    }
}

public sealed record ExternalLoginProfile(long Id, string Nickname, string? Avatar);
