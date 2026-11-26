using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

public interface IContactService : IApplicationService
{
    Task<List<ContactListItemResponse>> GetContactsAsync(Guid currentUserId, CancellationToken cancellationToken = default);
    Task<List<BlockedContactResponse>> GetBlockedContactsAsync(Guid currentUserId, CancellationToken cancellationToken = default);
    Task<ContactListItemResponse> UpdateContactAsync(Guid currentUserId, UpdateContactRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> BlockContactAsync(Guid currentUserId, BlockContactRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> UnblockContactAsync(Guid currentUserId, UnblockContactRequest request, CancellationToken cancellationToken = default);
}
