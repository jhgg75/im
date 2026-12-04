using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Stickers;

public sealed class ResolveStickersRequest
{
    [Required, MaxLength(100)]
    public List<string> Ids { get; set; } = [];
}
