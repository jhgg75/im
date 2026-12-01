namespace IMApp.Application.DTOs.Responses;

public sealed class OAuthLoginPollResponse
{
    public string Status { get; init; } = "pending";
    public string? Message { get; init; }
    public LoginResponse? Login { get; init; }
}
