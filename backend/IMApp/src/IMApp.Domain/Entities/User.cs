using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;
using IMApp.Domain.ValueObjects;

namespace IMApp.Domain.Entities;

/// <summary>
/// 用户实体
/// </summary>
public class User : Entity<Guid>, IAuditableEntity, ISoftDeletable, IHasDomainEvents
{
    private readonly List<IDomainEvent> _domainEvents = new();
    
    public string Username { get; private set; } = string.Empty;
    public string PasswordHash { get; private set; } = string.Empty;
    public string Salt { get; private set; } = string.Empty;
    public long? GitHubUserId { get; private set; }
    public long? GiteeUserId { get; private set; }
    public string? Nickname { get; private set; }
    public string? Avatar { get; private set; }
    public PhoneNumber? PhoneNumber { get; private set; }
    public string? Email { get; private set; }
    public string? Country { get; private set; }
    public string? Region { get; private set; }
    public UserStatus Status { get; private set; } = UserStatus.Offline;
    public DateTime? LastSeenAt { get; private set; }
    public DateTime? MomentsSeenThrough { get; private set; }
    public Guid? SessionStamp { get; private set; }
    public Guid? PcSessionId { get; private set; }
    public Guid? MobileSessionId { get; private set; }
    public bool PermanentlySuspended { get; private set; }
    public DateTime? SuspendedUntil { get; private set; }
    public string? SuspensionReason { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public bool IsDeleted { get; set; }
    public DateTime? DeletedAt { get; set; }
    
    public IReadOnlyCollection<IDomainEvent> DomainEvents => _domainEvents.AsReadOnly();
    
    // 导航属性
    public ICollection<ConversationMember> ConversationMembers { get; private set; } = new List<ConversationMember>();
    public ICollection<Contact> Contacts { get; private set; } = new List<Contact>();
    public ICollection<Contact> ContactOf { get; private set; } = new List<Contact>();
    public ICollection<FriendRequest> SentFriendRequests { get; private set; } = new List<FriendRequest>();
    public ICollection<FriendRequest> ReceivedFriendRequests { get; private set; } = new List<FriendRequest>();
    public ICollection<Message> Messages { get; private set; } = new List<Message>();
    public ICollection<UserConversationSummary> ConversationSummaries { get; private set; } = new List<UserConversationSummary>();
    
    private User() { }

    public bool IsExternalAccount() => GitHubUserId.HasValue || GiteeUserId.HasValue;

    public List<string> GetExternalProviders()
    {
        var providers = new List<string>();
        if (GitHubUserId.HasValue) providers.Add("github");
        if (GiteeUserId.HasValue) providers.Add("gitee");
        return providers;
    }

    public void BindExternalIdentity(string provider, long providerUserId)
    {
        provider = ExternalLoginProvider.Normalize(provider);
        if (providerUserId <= 0 || (provider == ExternalLoginProvider.GitHub ? GitHubUserId : GiteeUserId) is not null)
        {
            throw new InvalidOperationException("第三方身份无效或已绑定");
        }
        if (provider == ExternalLoginProvider.GitHub)
        {
            GitHubUserId = providerUserId;
        }
        else
        {
            GiteeUserId = providerUserId;
        }
    }

    public void MarkMomentsSeen(DateTime publishedAt)
    {
        if (MomentsSeenThrough is null || MomentsSeenThrough < publishedAt)
        {
            MomentsSeenThrough = publishedAt;
        }
    }

    public Guid? GetClientSessionId(string platform) => ClientPlatform.Normalize(platform) == ClientPlatform.Pc ? PcSessionId : MobileSessionId;

    public Guid StartClientSession(string platform)
    {
        var sessionId = Guid.NewGuid();
        if (ClientPlatform.Normalize(platform) == ClientPlatform.Pc)
        {
            PcSessionId = sessionId;
        }
        else
        {
            MobileSessionId = sessionId;
        }
        ChangeStatus(UserStatus.Online);
        return sessionId;
    }

    public bool IsSuspendedAt(DateTime utcNow) =>
        PermanentlySuspended || SuspendedUntil > utcNow;

    public void SetSuspension(bool permanent, DateTime? until, string? reason)
    {
        PermanentlySuspended = permanent;
        SuspendedUntil = until;
        SuspensionReason = reason;
        SessionStamp = Guid.NewGuid();
        ChangeStatus(UserStatus.Offline);
    }
    
    public static User Create(
        string username,
        string passwordHash,
        string salt,
        string? nickname = null,
        string? avatar = null,
        PhoneNumber? phoneNumber = null,
        string? email = null)
    {
        if (string.IsNullOrWhiteSpace(username))
        {
            throw new ArgumentException("用户名不能为空", nameof(username));
        }
        if (username.Length < 3 || username.Length > 32)
        {
            throw new ArgumentException("用户名长度应为 3–32 位", nameof(username));
        }
        var normalizedEmail = EmailAddress.Normalize(email);
        
        var user = new User
        {
            Id = Guid.NewGuid(),
            Username = username,
            PasswordHash = passwordHash,
            Salt = salt,
            Nickname = nickname ?? username,
            Avatar = avatar,
            PhoneNumber = phoneNumber,
            Email = normalizedEmail,
            Status = UserStatus.Offline,
            CreatedAt = DateTime.UtcNow
        };
        
        user.AddDomainEvent(new Events.UserCreatedEvent(user.Id, user.Username));
        
        return user;
    }
    
    public void UpdateProfile(string? nickname, string? avatar, PhoneNumber? phoneNumber, string? email, string? country = null, string? region = null)
    {
        var normalizedEmail = EmailAddress.Normalize(email);
        var normalizedCountry = NormalizeLocation(country, UserProfileLimits.CountryMaxLength, "国家或地区");
        var normalizedRegion = NormalizeLocation(region, UserProfileLimits.RegionMaxLength, "所在地区");
        if (!string.IsNullOrWhiteSpace(nickname))
            Nickname = nickname;
        
        if (avatar != null)
            Avatar = avatar;
        
        if (phoneNumber != null)
            PhoneNumber = phoneNumber;
        
        if (normalizedEmail != null)
            Email = normalizedEmail;

        if (country != null)
        {
            Country = normalizedCountry;
        }
        if (region != null)
        {
            Region = normalizedRegion;
        }
        
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.UserProfileUpdatedEvent(Id));
    }

    private static string? NormalizeLocation(string? value, int maxLength, string label)
    {
        if (value == null)
        {
            return null;
        }
        if (value.Any(char.IsControl))
        {
            throw new ArgumentException($"{label}不能包含换行或控制字符");
        }
        var normalized = value.Trim();
        if (normalized.Length > maxLength)
        {
            throw new ArgumentException($"{label}不能超过 {maxLength} 个字符");
        }
        return normalized.Length == 0 ? null : normalized;
    }
    
    public void UpdatePassword(string newPasswordHash, string newSalt)
    {
        if (string.IsNullOrWhiteSpace(newPasswordHash) || string.IsNullOrWhiteSpace(newSalt))
        {
            throw new ArgumentException("密码凭据无效");
        }
        PasswordHash = newPasswordHash;
        Salt = newSalt;
        SessionStamp = Guid.NewGuid();
        PcSessionId = null;
        MobileSessionId = null;
        UpdatedAt = DateTime.UtcNow;
    }
    
    public void ChangeStatus(UserStatus status)
    {
        if (Status == status) return;
        
        Status = status;
        if (status == UserStatus.Online)
            LastSeenAt = DateTime.UtcNow;
        
        UpdatedAt = DateTime.UtcNow;
        AddDomainEvent(new Events.UserStatusChangedEvent(Id, status));
    }
    
    public void SoftDelete()
    {
        IsDeleted = true;
        DeletedAt = DateTime.UtcNow;
        Status = UserStatus.Offline;
        AddDomainEvent(new Events.UserDeletedEvent(Id));
    }
    
    public void AddDomainEvent(IDomainEvent domainEvent)
    {
        _domainEvents.Add(domainEvent);
    }
    
    public void ClearDomainEvents()
    {
        _domainEvents.Clear();
    }
}

/// <summary>
/// 用户状态
/// </summary>
public enum UserStatus
{
    Offline = 0,
    Online = 1,
    Busy = 2,
    Away = 3
}
