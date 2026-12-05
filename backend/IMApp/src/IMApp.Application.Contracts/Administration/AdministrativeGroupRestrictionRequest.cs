using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Administration;

public sealed class AdministrativeGroupRestrictionRequest
{
    [RegularExpression("none|temporary|permanent")]
    public string? Mode { get; init; }

    [Range(1, 8760)]
    public int? Hours { get; init; }

    [StringLength(200)]
    public string? Reason { get; init; }

    // Keep the previous administration client compatible during a rollout.
    public bool? IsRestricted { get; set; }
}
