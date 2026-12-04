using IMApp.Domain.Exceptions;

namespace IMApp.Domain.ValueObjects;

public sealed record StickerSelection(long Revision, IReadOnlyList<StickerGroup> Groups)
{
    public static IReadOnlyList<StickerGroup> Validate(IReadOnlyList<StickerGroup>? groups, IReadOnlySet<string> availableIds)
    {
        if (groups == null || groups.Count > 20 || groups.Sum(group => group?.StickerIds?.Count ?? 0) > 1000)
        {
            throw new ValidationException("最多20个表情分组、共1000张表情");
        }
        var result = new List<StickerGroup>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var group in groups)
        {
            if (group == null || string.IsNullOrWhiteSpace(group.Id) || group.Id.Length > 64 ||
                !group.Id.All(character => char.IsAsciiLetterOrDigit(character) || character is '-' or '_') || !ids.Add(group.Id) ||
                string.IsNullOrWhiteSpace(group.Name) || group.Name.Trim().Length > 24 || group.Name.Any(char.IsControl) ||
                group.StickerIds == null || group.StickerIds.Count > 120 || group.StickerIds.Distinct(StringComparer.Ordinal).Count() != group.StickerIds.Count ||
                group.StickerIds.Any(id => id == null || !availableIds.Contains(id)))
            {
                throw new ValidationException("表情分组无效，每组最多120张，请刷新后重试");
            }
            result.Add(new StickerGroup(group.Id, group.Name.Trim(), group.StickerIds.ToArray()));
        }
        return result;
    }
}
