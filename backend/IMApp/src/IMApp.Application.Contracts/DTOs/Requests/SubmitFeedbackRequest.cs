using System.ComponentModel.DataAnnotations;
namespace IMApp.Application.DTOs.Requests;
public class SubmitFeedbackRequest
{
    [Required, StringLength(1000, MinimumLength = 1)]
    public string Content { get; set; } = string.Empty;
    [Required, StringLength(64, MinimumLength = 8)]
    public string RequestId { get; set; } = string.Empty;
    [StringLength(32)]
    public string? ClientVersion { get; set; }
}
