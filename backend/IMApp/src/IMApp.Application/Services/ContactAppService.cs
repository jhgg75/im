using Volo.Abp.Application.Services;
using Volo.Abp.Uow;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Repositories;

namespace IMApp.Application.Services;

public class ContactAppService : ApplicationService, IContactService
{
    private readonly IContactRepository _contactRepository;

    public ContactAppService(IContactRepository contactRepository)
    {
        _contactRepository = contactRepository;
    }

    public virtual async Task<List<ContactListItemResponse>> GetContactsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var contacts = await _contactRepository.GetByUserIdAsync(currentUserId, cancellationToken);

        return contacts
            .Where(x => !x.IsBlocked && x.ContactUserId != currentUserId)
            .OrderBy(x => x.Alias ?? x.ContactUser.Nickname ?? x.ContactUser.Username)
            .Select(x => new ContactListItemResponse
            {
                Id = x.Id,
                ContactUserId = x.ContactUserId,
                Username = x.ContactUser.Username,
                Nickname = x.ContactUser.Nickname,
                Avatar = x.ContactUser.Avatar,
                Alias = x.Alias,
                Status = (int)x.ContactUser.Status,
                IsBlocked = x.IsBlocked
            })
            .ToList();
    }

    public virtual async Task<List<BlockedContactResponse>> GetBlockedContactsAsync(Guid currentUserId, CancellationToken cancellationToken = default)
    {
        var contacts = await _contactRepository.GetBlockedContactsAsync(currentUserId, cancellationToken);

        return contacts
            .Select(x => new BlockedContactResponse
            {
                Id = x.Id,
                ContactUserId = x.ContactUserId,
                Username = x.ContactUser.Username,
                Nickname = x.ContactUser.Nickname,
                Avatar = x.ContactUser.Avatar,
                BlockedAt = x.UpdatedAt ?? x.CreatedAt
            })
            .ToList();
    }

    public virtual async Task<ContactListItemResponse> UpdateContactAsync(Guid currentUserId, UpdateContactRequest request, CancellationToken cancellationToken = default)
    {
        var contact = await _contactRepository.GetByIdAsync(request.ContactId, cancellationToken)
            ?? throw new InvalidOperationException("联系人不存在");

        if (contact.UserId != currentUserId)
        {
            throw new InvalidOperationException("无权修改该联系人");
        }

        contact.UpdateAlias(request.Alias);
        contact.UpdateExtraInfo(request.ExtraInfo);
        await _contactRepository.UpdateAsync(contact, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);

        return new ContactListItemResponse
        {
            Id = contact.Id,
            ContactUserId = contact.ContactUserId,
            Username = contact.ContactUser.Username,
            Nickname = contact.ContactUser.Nickname,
            Avatar = contact.ContactUser.Avatar,
            Alias = contact.Alias,
            Status = (int)contact.ContactUser.Status,
            IsBlocked = contact.IsBlocked
        };
    }

    public virtual async Task<OperationResult> BlockContactAsync(Guid currentUserId, BlockContactRequest request, CancellationToken cancellationToken = default)
    {
        var contact = await _contactRepository.GetByIdAsync(request.ContactId, cancellationToken)
            ?? throw new InvalidOperationException("联系人不存在");

        if (contact.UserId != currentUserId)
        {
            throw new InvalidOperationException("无权操作该联系人");
        }

        contact.Block();
        await _contactRepository.UpdateAsync(contact, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("已加入黑名单");
    }

    public virtual async Task<OperationResult> UnblockContactAsync(Guid currentUserId, UnblockContactRequest request, CancellationToken cancellationToken = default)
    {
        var contact = await _contactRepository.GetByIdAsync(request.ContactId, cancellationToken)
            ?? throw new InvalidOperationException("联系人不存在");

        if (contact.UserId != currentUserId)
        {
            throw new InvalidOperationException("无权操作该联系人");
        }

        contact.Unblock();
        await _contactRepository.UpdateAsync(contact, cancellationToken);
        await UnitOfWorkManager.Current!.SaveChangesAsync(cancellationToken);
        return OperationResult.SuccessResult("已移出黑名单");
    }
}
