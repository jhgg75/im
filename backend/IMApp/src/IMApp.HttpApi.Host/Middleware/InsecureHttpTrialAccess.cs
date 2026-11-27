namespace IMApp.HttpApi.Host.Middleware;

/// <summary>Explicit HTTP trial access for one configured origin; production defaults remain HTTPS-only.</summary>
public static class InsecureHttpTrialAccess
{
    public static bool IsAllowed(HttpRequest request, IConfiguration configuration)
    {
        var configuredOrigin = configuration["Networking:InsecureHttpOrigin"];
        if (!Uri.TryCreate(configuredOrigin, UriKind.Absolute, out var origin) ||
            origin.Scheme != Uri.UriSchemeHttp || origin.AbsolutePath != "/" ||
            !string.IsNullOrEmpty(origin.UserInfo) || !string.IsNullOrEmpty(origin.Query) ||
            !string.IsNullOrEmpty(origin.Fragment))
        {
            return false;
        }

        return request.Scheme == Uri.UriSchemeHttp &&
            string.Equals(request.Host.Value, origin.Authority, StringComparison.OrdinalIgnoreCase);
    }
}
