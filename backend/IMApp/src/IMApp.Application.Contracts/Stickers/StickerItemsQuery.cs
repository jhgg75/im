using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Stickers;

public sealed class StickerItemsQuery
{
    [StringLength(64)]
    public string? PackId { get; set; }
    [StringLength(70)]
    public string? Keyword { get; set; }
    [Range(1, 100000)]
    public int PageNumber { get; set; } = 1;
    [Range(1, 100)]
    public int PageSize { get; set; } = 48;
}
