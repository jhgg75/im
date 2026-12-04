using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Administration;

public sealed class ResetManagedUserPasswordRequest
{
    [Required, StringLength(64, MinimumLength = 6)]
    public string NewPassword { get; set; } = string.Empty;
    [Required, Compare(nameof(NewPassword))]
    public string ConfirmPassword { get; set; } = string.Empty;
}
