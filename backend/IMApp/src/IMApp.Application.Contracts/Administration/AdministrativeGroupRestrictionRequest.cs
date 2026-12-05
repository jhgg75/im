using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Administration;

public sealed class AdministrativeGroupRestrictionRequest
{
    [Required]
    public bool? IsRestricted { get; set; }
}
