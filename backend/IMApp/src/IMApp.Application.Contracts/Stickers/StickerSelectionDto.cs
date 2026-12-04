namespace IMApp.Application.Stickers;

public sealed record StickerSelectionDto(long Revision, IReadOnlyList<StickerGroupDto> Groups);
