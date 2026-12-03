namespace IMApp.Application.DTOs.Responses;

public class MomentPublishContactsResponse
{
    public List<MomentPublishContactResponse> Items { get; set; } = new();
    public bool HasMore { get; set; }
}
