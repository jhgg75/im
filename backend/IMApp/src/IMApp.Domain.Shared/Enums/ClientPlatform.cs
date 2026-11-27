namespace IMApp.Domain.Enums;

public static class ClientPlatform
{
    public const string Pc = "pc";
    public const string Mobile = "mobile";

    public static string Normalize(string? value)
    {
        var platform = string.IsNullOrWhiteSpace(value) ? Pc : value.Trim().ToLowerInvariant();
        if (platform != Pc && platform != Mobile)
        {
            throw new ArgumentException("登录端类型只支持 pc 或 mobile");
        }
        return platform;
    }
}
