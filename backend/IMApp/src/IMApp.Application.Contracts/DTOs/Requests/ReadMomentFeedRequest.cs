using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.DTOs.Requests;

public class ReadMomentFeedRequest
{
    [Required]
    public Guid ThroughMomentId { get; set; }
}
