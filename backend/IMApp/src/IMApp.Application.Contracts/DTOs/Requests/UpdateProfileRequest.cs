namespace IMApp.Application.DTOs.Requests;

public class UpdateProfileRequest
{
    public string? Nickname { get; set; }
    public string? Avatar { get; set; }
    public string? PhoneNumber { get; set; }
    public string? Email { get; set; }
    public string? Country { get; set; }
    public string? Region { get; set; }
}
