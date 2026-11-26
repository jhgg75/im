using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;

namespace IMApp.Domain.Entities;

/// <summary>
/// 联系人实体
/// </summary>
public class Contact : Entity<Guid>, IAuditableEntity, ISoftDeletable
{
    public Guid UserId { get; private set; }
    public Guid ContactUserId { get; private set; }
    public string? Alias { get; private set; }
    public string? ExtraInfo { get; private set; }
    public bool IsBlocked { get; private set; }
    public bool IsMuted { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    
    // 导航属性
    public User User { get; private set; } = null!;
    public User ContactUser { get; private set; } = null!;
    
    private Contact() { }
    
    public static Contact Create(Guid userId, Guid contactUserId, string? alias = null, string? extraInfo = null)
    {
        if (userId == contactUserId)
            throw new InvalidOperationException("不能添加自己为联系人");
        
        return new Contact
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ContactUserId = contactUserId,
            Alias = NormalizeOptionalText(alias),
            ExtraInfo = NormalizeOptionalText(extraInfo),
            CreatedAt = DateTime.UtcNow
        };
    }
    
    public void UpdateAlias(string? alias)
    {
        Alias = NormalizeOptionalText(alias);
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void UpdateExtraInfo(string? extraInfo)
    {
        ExtraInfo = NormalizeOptionalText(extraInfo);
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void Block()
    {
        IsBlocked = true;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void Unblock()
    {
        IsBlocked = false;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SetMuteStatus(bool isMuted)
    {
        IsMuted = isMuted;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
    }

    private static string? NormalizeOptionalText(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }
}
