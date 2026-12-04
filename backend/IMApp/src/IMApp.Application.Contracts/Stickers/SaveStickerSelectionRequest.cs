using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Stickers;

public sealed class SaveStickerSelectionRequest
{
    [Range(0, long.MaxValue)]
    public long Revision { get; set; }
    [Required, MaxLength(150)]
    public List<StickerGroupDto> Groups { get; set; } = [];
}
