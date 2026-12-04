namespace IMApp.Application.DTOs.Responses;

public sealed class OAuthLoginStartResponse
{
    public string Provider { get; init; } = string.Empty;
    public string AuthorizationUrl { get; init; } = string.Empty;
    public string Ticket { get; init; } = string.Empty;
    public string Secret { get; init; } = string.Empty;
    public DateTime ExpiresAt { get; init; }
}
