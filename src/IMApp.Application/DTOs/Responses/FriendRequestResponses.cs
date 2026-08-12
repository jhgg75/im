namespace IMApp.Application.DTOs.Responses;

/// <summary>
/// 好友请求响应
/// </summary>
public class FriendRequestResponse
{
    public Guid Id { get; set; }
    public Guid SenderId { get; set; }
    public string SenderUsername { get; set; } = string.Empty;
    public string? SenderNickname { get; set; }
    public string? SenderAvatar { get; set; }
    public Guid ReceiverId { get; set; }
    public string ReceiverUsername { get; set; } = string.Empty;
    public string? ReceiverNickname { get; set; }
    public string? ReceiverAvatar { get; set; }
    public string? Message { get; set; }
    public int Status { get; set; }
    public string? RemarkAlias { get; set; }
    public DateTime? RespondedAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>
/// 好友请求列表响应
/// </summary>
public class FriendRequestListResponse
{
    public List<FriendRequestResponse> SentRequests { get; set; } = new();
    public List<FriendRequestResponse> ReceivedRequests { get; set; } = new();
    public int TotalPendingReceived { get; set; }
}

/// <summary>
/// 好友请求统计响应
/// </summary>
public class FriendRequestStatsResponse
{
    public int PendingReceivedCount { get; set; }
    public int TotalSent { get; set; }
    public int TotalReceived { get; set; }
    public int AcceptedCount { get; set; }
    public int RejectedCount { get; set; }
}
