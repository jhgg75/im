using System.ComponentModel.DataAnnotations;
namespace IMApp.Application.DTOs.Requests;
public class HandleFeedbackRequest
{
    [Range(0, 2)]
    public int Status { get; set; }
    [StringLength(1000)]
    public string? AdminNote { get; set; }
    public Guid Revision { get; set; }
}
