using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Administration;

public sealed class ChangeAdministratorPasswordRequest
{
    [Required, StringLength(1024)]
    public string CurrentPassword { get; set; } = string.Empty;
    [Required, StringLength(64, MinimumLength = 6)]
    public string NewPassword { get; set; } = string.Empty;
    [Required, Compare(nameof(NewPassword))]
    public string ConfirmPassword { get; set; } = string.Empty;
}
