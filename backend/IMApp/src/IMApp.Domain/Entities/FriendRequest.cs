using Volo.Abp.Domain.Entities;
using IMApp.Domain.Common.Interfaces;
using IMApp.Domain.Enums;

namespace IMApp.Domain.Entities;

/// <summary>
/// 好友请求实体
/// </summary>
public class FriendRequest : Entity<Guid>, IAuditableEntity, IHasDomainEvents
{
    private readonly List<IDomainEvent> _domainEvents = new();
    
    public Guid SenderId { get; private set; }
    public Guid ReceiverId { get; private set; }
    public string? Message { get; private set; }
    public FriendRequestStatus Status { get; private set; }
    public string? RemarkAlias { get; private set; } // 通过后设置的备注
    public DateTime? RespondedAt { get; private set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    
    public IReadOnlyCollection<IDomainEvent> DomainEvents => _domainEvents.AsReadOnly();
    
    // 导航属性
    public User Sender { get; private set; } = null!;
    public User Receiver { get; private set; } = null!;
    
    private FriendRequest() { }
    
    public static FriendRequest Create(Guid senderId, Guid receiverId, string? message = null)
    {
        if (senderId == receiverId)
            throw new InvalidOperationException("不能向自己发送好友请求");
        
        return new FriendRequest
        {
            Id = Guid.NewGuid(),
            SenderId = senderId,
            ReceiverId = receiverId,
            Message = message,
            Status = FriendRequestStatus.Pending,
            CreatedAt = DateTime.UtcNow
        };
    }
    
    public void Accept(string? alias = null)
    {
        if (Status != FriendRequestStatus.Pending)
            throw new InvalidOperationException("只能处理待处理的好友请求");
        
        Status = FriendRequestStatus.Accepted;
        RemarkAlias = string.IsNullOrWhiteSpace(alias) ? null : alias.Trim();
        RespondedAt = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
        
        AddDomainEvent(new Events.FriendRequestAcceptedEvent(Id, SenderId, ReceiverId));
    }
    
    public void Reject()
    {
        if (Status != FriendRequestStatus.Pending)
            throw new InvalidOperationException("只能处理待处理的好友请求");
        
        Status = FriendRequestStatus.Rejected;
        RespondedAt = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
        
        AddDomainEvent(new Events.FriendRequestRejectedEvent(Id, SenderId, ReceiverId));
    }
    
    public void Ignore()
    {
        if (Status != FriendRequestStatus.Pending)
            throw new InvalidOperationException("只能处理待处理的好友请求");
        
        Status = FriendRequestStatus.Ignored;
        RespondedAt = DateTime.UtcNow;
        UpdatedAt = DateTime.UtcNow;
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
