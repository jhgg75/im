namespace IMApp.Application.DTOs.Responses;

public sealed class OAuthLoginCallbackResponse
{
    public bool Completed { get; init; }
    public string? Message { get; init; }
}
