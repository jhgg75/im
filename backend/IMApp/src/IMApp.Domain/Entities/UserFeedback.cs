using Volo.Abp.Domain.Entities;
namespace IMApp.Domain.Entities;

public class UserFeedback : Entity<Guid>
{
    public Guid UserId { get; private set; }
    public string RequestId { get; private set; } = string.Empty;
    public string Content { get; private set; } = string.Empty;
    public string ClientVersion { get; private set; } = string.Empty;
    public int Status { get; private set; }
    public string AdminNote { get; private set; } = string.Empty;
    public DateTime CreatedAt { get; private set; }
    public DateTime? UpdatedAt { get; private set; }
    public Guid? HandledBy { get; private set; }
    public Guid Revision { get; private set; }
    private UserFeedback() { }

    public static UserFeedback Create(Guid userId, string requestId, string content, string? clientVersion)
    {
        var text = content.Trim();
        if (text.Length is < 1 or > 1000) throw new InvalidOperationException("反馈内容应为1至1000个字符");
        if (requestId.Length is < 8 or > 64 || requestId.Any(character => !char.IsAsciiLetterOrDigit(character) && character != '-'))
        {
            throw new InvalidOperationException("反馈请求标识无效");
        }
        if ((clientVersion?.Length ?? 0) > 32) throw new InvalidOperationException("客户端版本无效");
        return new UserFeedback { Id = Guid.NewGuid(), UserId = userId, RequestId = requestId, Content = text,
            ClientVersion = clientVersion ?? string.Empty, CreatedAt = DateTime.UtcNow, Revision = Guid.NewGuid() };
    }

    public void Handle(int status, string? note, Guid administrator, Guid revision)
    {
        if (Revision != revision) throw new IMApp.Domain.Exceptions.DuplicateException("反馈已被更新，请刷新后重试");
        if (status is < 0 or > 2) throw new InvalidOperationException("反馈状态无效");
        if ((note?.Length ?? 0) > 1000) throw new InvalidOperationException("处理说明最多1000个字符");
        Status = status; AdminNote = (note ?? string.Empty).Trim(); HandledBy = administrator;
        UpdatedAt = DateTime.UtcNow; Revision = Guid.NewGuid();
    }
}
