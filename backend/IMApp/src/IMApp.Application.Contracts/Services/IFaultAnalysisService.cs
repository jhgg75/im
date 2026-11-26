using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

public interface IFaultAnalysisService
{
    Task<List<KnowledgeItemResponse>> GetKnowledgeAsync(CancellationToken cancellationToken = default);
    Task<KnowledgeItemResponse> ImportKnowledgeAsync(KnowledgeImportRequest request, CancellationToken cancellationToken = default);
    Task<FaultAnalysisReportResponse> AnalyzeAsync(FaultAnalysisRequest request, CancellationToken cancellationToken = default);
    Task<FaultAnalysisReportResponse?> GetReportAsync(Guid reportId, CancellationToken cancellationToken = default);
    Task<ProblemExplanationResponse> ExplainProblemAsync(Guid reportId, ExplainProblemRequest request, CancellationToken cancellationToken = default);
    Task<FaultFeedbackResponse> SubmitFeedbackAsync(FaultFeedbackRequest request, CancellationToken cancellationToken = default);
}
