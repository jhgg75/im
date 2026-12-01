using System.Net.Http.Headers;
using System.Text.Json;
using IMApp.Domain.Enums;

namespace IMApp.HttpApi.Host.OAuth;

public sealed class ExternalOAuthClient(IHttpClientFactory clients, IConfiguration configuration, IHostEnvironment environment)
{
    private string Setting(string provider, string key) => configuration[$"OAuth:{ExternalLoginProvider.DisplayName(provider)}:{key}"] ?? string.Empty;

    public Uri? CallbackUri(string provider)
    {
        provider = ExternalLoginProvider.Normalize(provider);
        if (!Uri.TryCreate(Setting(provider, "CallbackUrl"), UriKind.Absolute, out var uri) ||
            uri.AbsolutePath != $"/api/auth/{provider}/callback" || uri.Query.Length != 0 || uri.Fragment.Length != 0 || uri.UserInfo.Length != 0)
        {
            return null;
        }
        var trial = configuration["Networking:InsecureHttpOrigin"]?.TrimEnd('/');
        return uri.Scheme == "https" || uri.Scheme == "http" && (uri.IsLoopback || uri.GetLeftPart(UriPartial.Authority) == trial) ? uri : null;
    }

    public bool IsEnabled(string provider) => Setting(provider, "ClientId").Length > 0 && Setting(provider, "ClientSecret").Length > 0 && CallbackUri(provider) is not null;

    private Uri Endpoint(string provider, string operation)
    {
        var github = provider == ExternalLoginProvider.GitHub;
        var path = (github, operation) switch
        {
            (true, "authorize") => "/login/oauth/authorize",
            (true, "token") => "/login/oauth/access_token",
            (true, _) => "/user",
            (false, "authorize") => "/oauth/authorize",
            (false, "token") => "/oauth/token",
            _ => "/api/v5/user"
        };
        // A local provider is supported only by the isolated integration suite.
        if (environment.IsEnvironment("Testing") && Uri.TryCreate(Setting(provider, "TestProviderUrl"), UriKind.Absolute, out var local) && local.IsLoopback)
        {
            return new Uri(local, path);
        }
        var origin = github ? operation == "user" ? "https://api.github.com" : "https://github.com" : "https://gitee.com";
        return new Uri(origin + path);
    }

    public string AuthorizationUrl(OAuthLoginFlows.Flow flow)
    {
        var provider = flow.Provider;
        var values = new Dictionary<string, string>
        {
            ["client_id"] = Setting(provider, "ClientId"), ["redirect_uri"] = CallbackUri(provider)!.AbsoluteUri,
            ["state"] = flow.Ticket, ["response_type"] = "code"
        };
        if (provider == ExternalLoginProvider.GitHub)
        {
            values["code_challenge"] = OAuthLoginFlows.Challenge(flow.Verifier);
            values["code_challenge_method"] = "S256";
        }
        else
        {
            values["scope"] = "user_info";
        }
        return Endpoint(provider, "authorize").AbsoluteUri + "?" + string.Join("&", values.Select(pair => $"{pair.Key}={Uri.EscapeDataString(pair.Value)}"));
    }

    public async Task<ExternalLoginProfile> ExchangeAsync(string provider, string code, string verifier, CancellationToken cancellationToken)
    {
        var label = ExternalLoginProvider.DisplayName(provider);
        var client = clients.CreateClient("ExternalOAuth");
        var form = new Dictionary<string, string>
        {
            ["grant_type"] = "authorization_code", ["client_id"] = Setting(provider, "ClientId"), ["client_secret"] = Setting(provider, "ClientSecret"),
            ["code"] = code, ["redirect_uri"] = CallbackUri(provider)!.AbsoluteUri
        };
        if (provider == ExternalLoginProvider.GitHub)
        {
            form["code_verifier"] = verifier;
        }
        using var tokenRequest = new HttpRequestMessage(HttpMethod.Post, Endpoint(provider, "token")) { Content = new FormUrlEncodedContent(form) };
        tokenRequest.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using var tokenResponse = await client.SendAsync(tokenRequest, cancellationToken);
        if (!tokenResponse.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"{label} 暂时无法完成授权，请重新尝试");
        }
        using var token = JsonDocument.Parse(await tokenResponse.Content.ReadAsStringAsync(cancellationToken));
        if (!token.RootElement.TryGetProperty("access_token", out var accessToken) || string.IsNullOrEmpty(accessToken.GetString()))
        {
            throw new InvalidOperationException($"{label} 授权码无效或已过期，请重新登录");
        }
        using var profileRequest = new HttpRequestMessage(HttpMethod.Get, Endpoint(provider, "user"));
        profileRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken.GetString());
        profileRequest.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (provider == ExternalLoginProvider.GitHub)
        {
            profileRequest.Headers.Add("X-GitHub-Api-Version", "2022-11-28");
        }
        using var profileResponse = await client.SendAsync(profileRequest, cancellationToken);
        if (!profileResponse.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"无法读取 {label} 账号信息，请重新登录");
        }
        using var profile = JsonDocument.Parse(await profileResponse.Content.ReadAsStringAsync(cancellationToken));
        var value = profile.RootElement;
        if (!value.TryGetProperty("id", out var id) || !id.TryGetInt64(out var providerId) || providerId <= 0 ||
            !value.TryGetProperty("login", out var login) || string.IsNullOrWhiteSpace(login.GetString()))
        {
            throw new InvalidOperationException($"{label} 返回的账号身份无效");
        }
        var name = value.TryGetProperty("name", out var nameValue) ? nameValue.GetString() : null;
        name = string.IsNullOrWhiteSpace(name) ? login.GetString()! : name;
        var avatar = value.TryGetProperty("avatar_url", out var avatarValue) ? avatarValue.GetString() : null;
        if (!Uri.TryCreate(avatar, UriKind.Absolute, out var avatarUri) || avatarUri.Scheme != "https" || avatarUri.UserInfo.Length != 0 ||
            !(provider == ExternalLoginProvider.GitHub ? avatarUri.Host == "avatars.githubusercontent.com" : avatarUri.Host == "gitee.com" || avatarUri.Host.EndsWith(".gitee.com", StringComparison.Ordinal)))
        {
            avatar = null;
        }
        // Provider access/refresh tokens never leave this method or enter persistent storage.
        return new ExternalLoginProfile(providerId, name[..Math.Min(name.Length, 100)], avatar);
    }
}
