using Volo.Abp.Application.Services;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

/// <summary>
/// 会话服务接口
/// </summary>
public interface IConversationService : IApplicationService
{
    Task<ConversationReadPositionResponse> GetReadPositionAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<ConversationResponse> CreatePrivateAsync(Guid currentUserId, CreatePrivateConversationRequest request, CancellationToken cancellationToken = default);
    Task<ConversationResponse> CreateGroupAsync(Guid currentUserId, CreateGroupConversationRequest request, CancellationToken cancellationToken = default);
    Task<ConversationResponse?> GetByIdAsync(Guid conversationId, CancellationToken cancellationToken = default);
    Task<ConversationDetailResponse> GetDetailAsync(Guid currentUserId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<List<ConversationListItemResponse>> GetUserConversationsAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<List<GroupDirectoryItemResponse>> GetUserGroupsAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<ConversationResponse> UpdateAsync(Guid currentUserId, Guid conversationId, UpdateConversationRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> DeleteAsync(Guid currentUserId, Guid conversationId, bool dissolveGroup = false, CancellationToken cancellationToken = default);
    
    Task<bool> IsMemberAsync(Guid conversationId, Guid userId, CancellationToken cancellationToken = default);

    // 成员管理
    Task<OperationResult> AddMemberAsync(Guid currentUserId, Guid conversationId, AddMemberRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> RemoveMemberAsync(Guid currentUserId, Guid conversationId, RemoveMemberRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> SetSpeechRestrictionAsync(Guid currentUserId, Guid conversationId, Guid? memberId, bool restricted, CancellationToken cancellationToken = default);
    Task<OperationResult> ChangeMemberRoleAsync(Guid currentUserId, Guid conversationId, ChangeMemberRoleRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> UpdateGroupNicknameAsync(Guid currentUserId, Guid conversationId, UpdateGroupNicknameRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> LeaveConversationAsync(Guid currentUserId, Guid conversationId, CancellationToken cancellationToken = default);
    
    // 会话设置
    Task<OperationResult> SetMuteAsync(Guid userId, Guid conversationId, SetMuteRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> SetPinAsync(Guid userId, Guid conversationId, SetPinRequest request, CancellationToken cancellationToken = default);
    Task<OperationResult> ArchiveConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
    Task<OperationResult> UnarchiveConversationAsync(Guid userId, Guid conversationId, CancellationToken cancellationToken = default);
}
