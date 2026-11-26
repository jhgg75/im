namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 创建私聊请求
/// </summary>
public class CreatePrivateConversationRequest
{
    public Guid TargetUserId { get; set; }
}

/// <summary>
/// 创建群聊请求
/// </summary>
public class CreateGroupConversationRequest
{
    public string Title { get; set; } = string.Empty;
    public string? Avatar { get; set; }
    public int MaxMembers { get; set; } = 500;
    public List<Guid>? InitialMembers { get; set; }
}

/// <summary>
/// 更新群聊信息请求
/// </summary>
public class UpdateConversationRequest
{
    [System.ComponentModel.DataAnnotations.StringLength(200)]
    public string? Title { get; set; }
    public string? Avatar { get; set; }
    [System.ComponentModel.DataAnnotations.StringLength(500)]
    public string? Announcement { get; set; }
}

/// <summary>
/// 添加成员请求
/// </summary>
public class AddMemberRequest
{
    public Guid UserId { get; set; }
    public string? Role { get; set; }
}

/// <summary>
/// 移除成员请求
/// </summary>
public class RemoveMemberRequest
{
    public Guid UserId { get; set; }
}

/// <summary>
/// 修改成员角色请求
/// </summary>
public class ChangeMemberRoleRequest
{
    public Guid UserId { get; set; }
    public string NewRole { get; set; } = string.Empty;
}

/// <summary>
/// 更新群昵称请求
/// </summary>
public class UpdateGroupNicknameRequest
{
    public string? Nickname { get; set; }
}

/// <summary>
/// 设置会话静音请求
/// </summary>
public class SetMuteRequest
{
    public bool IsMuted { get; set; }
}

public sealed class SetSpeechRestrictionRequest
{
    [System.ComponentModel.DataAnnotations.Required]
    public bool? Restricted { get; init; }
}

/// <summary>
/// 置顶会话请求
/// </summary>
public class SetPinRequest
{
    public bool IsPinned { get; set; }
}
