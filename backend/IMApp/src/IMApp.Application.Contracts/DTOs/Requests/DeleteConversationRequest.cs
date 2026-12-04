namespace IMApp.Application.DTOs.Requests;

/// <summary>
/// 兼容旧客户端在 DELETE 请求体中提交的解散标志。
/// </summary>
public sealed class DeleteConversationRequest
{
    public bool? DissolveGroup { get; set; }
}
