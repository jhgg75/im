using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DesktopUpdates;

public sealed class CreateDesktopRelease
{
    [Required, StringLength(32)] public string Version { get; init; } = "";
    [Required, StringLength(8000)] public string Notes { get; init; } = "";
}
