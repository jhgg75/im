using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DTOs.Requests;

public sealed class ChangePasswordRequest
{
    [Required(ErrorMessage = "请输入当前密码"), StringLength(1024, ErrorMessage = "当前密码过长")]
    public string CurrentPassword { get; set; } = string.Empty;

    [Required(ErrorMessage = "请输入新密码"), StringLength(64, MinimumLength = 6, ErrorMessage = "密码长度应为 6–64 位")]
    public string NewPassword { get; set; } = string.Empty;
}
