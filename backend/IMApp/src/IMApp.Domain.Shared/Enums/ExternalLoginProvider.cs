namespace IMApp.Domain.Enums;

public static class ExternalLoginProvider
{
    public const string GitHub = "github";
    public const string Gitee = "gitee";

    public static string Normalize(string provider) => provider switch
    {
        GitHub or Gitee => provider,
        _ => throw new ArgumentException("不支持的第三方登录平台")
    };

    public static string DisplayName(string provider) => Normalize(provider) == GitHub ? "GitHub" : "Gitee";
}
