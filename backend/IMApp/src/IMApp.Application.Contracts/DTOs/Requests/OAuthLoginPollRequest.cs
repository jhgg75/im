using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DTOs.Requests;

public sealed class OAuthLoginPollRequest
{
    [Required, StringLength(43, MinimumLength = 43)]
    public string Ticket { get; set; } = string.Empty;

    [Required, StringLength(43, MinimumLength = 43)]
    public string Secret { get; set; } = string.Empty;
}
