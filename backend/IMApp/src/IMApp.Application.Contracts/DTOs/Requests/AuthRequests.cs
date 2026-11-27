using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 登录请求
/// </summary>
public class LoginRequest
{
    public string ClientType { get; set; } = "pc";
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

/// <summary>
/// 注册请求
/// </summary>
public class RegisterRequest
{
    public string ClientType { get; set; } = "pc";
    [Required(ErrorMessage = "请输入用户名")]
    [StringLength(32, MinimumLength = 3, ErrorMessage = "用户名长度应为 3–32 位")]
    public string Username { get; set; } = string.Empty;
    [Required(ErrorMessage = "请输入密码")]
    [StringLength(64, MinimumLength = 6, ErrorMessage = "密码长度应为 6–64 位")]
    public string Password { get; set; } = string.Empty;
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string? PhoneNumber { get; set; }
    [MaxLength(100, ErrorMessage = "邮箱地址不能超过 100 个字符")]
    public string? Email { get; set; }
}

/// <summary>
/// 修改密码请求
/// </summary>
public class ChangePasswordRequest
{
    public string CurrentPassword { get; set; } = string.Empty;
    public string NewPassword { get; set; } = string.Empty;
}

/// <summary>
/// 刷新Token请求
/// </summary>
public class RefreshTokenRequest
{
    public string RefreshToken { get; set; } = string.Empty;
}
