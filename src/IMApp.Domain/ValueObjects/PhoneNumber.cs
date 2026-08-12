using System.Text.RegularExpressions;

namespace IMApp.Domain.ValueObjects;

/// <summary>
/// 手机号码值对象
/// </summary>
public record PhoneNumber
{
    private static readonly Regex PhoneRegex = new Regex("^1[3-9]\\d{9}$");
    
    public string Value { get; }
    
    private PhoneNumber(string value)
    {
        Value = value;
    }
    
    public static PhoneNumber Create(string phoneNumber)
    {
        if (string.IsNullOrWhiteSpace(phoneNumber))
            throw new ArgumentException("手机号不能为空", nameof(phoneNumber));
        
        if (!PhoneRegex.IsMatch(phoneNumber))
            throw new ArgumentException("手机号格式不正确", nameof(phoneNumber));
        
        return new PhoneNumber(phoneNumber);
    }
    
    public override string ToString() => Value;
}
