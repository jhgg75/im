namespace IMApp.Application.DTOs.Requests;

public sealed class OAuthLoginStartRequest
{
    public string ClientType { get; set; } = "pc";
    public string ReturnTarget { get; set; } = "web";
}
