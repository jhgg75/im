using System.Text.RegularExpressions;

namespace IMApp.Domain.ValueObjects;

public static class EmailAddress
{
    private const string Pattern = @"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$";

    public static string? Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var email = value.Trim();
        if (email.Length > 100 || !Regex.IsMatch(email, Pattern, RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)))
        {
            throw new ArgumentException("请输入正确的邮箱地址，例如 name@example.com", nameof(value));
        }

        return email;
    }
}
