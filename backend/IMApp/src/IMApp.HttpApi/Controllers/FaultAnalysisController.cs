using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;
using IMApp.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace IMApp.HttpApi.Controllers;

[ApiController]
[AllowAnonymous]
[Route("api/fault-analysis")]
public class FaultAnalysisController : ControllerBase
{
    private readonly IFaultAnalysisService _faultAnalysisService;

    public FaultAnalysisController(IFaultAnalysisService faultAnalysisService)
    {
        _faultAnalysisService = faultAnalysisService;
    }

    [HttpGet("knowledge")]
    public async Task<ActionResult<ApiResponse<List<KnowledgeItemResponse>>>> GetKnowledge(CancellationToken cancellationToken)
    {
        var result = await _faultAnalysisService.GetKnowledgeAsync(cancellationToken);
        return Ok(ApiResponse<List<KnowledgeItemResponse>>.SuccessResult(result));
    }

    [HttpPost("knowledge")]
    public async Task<ActionResult<ApiResponse<KnowledgeItemResponse>>> ImportKnowledge([FromBody] KnowledgeImportRequest request, CancellationToken cancellationToken)
    {
        var result = await _faultAnalysisService.ImportKnowledgeAsync(request, cancellationToken);
        return Ok(ApiResponse<KnowledgeItemResponse>.SuccessResult(result, "知识已导入"));
    }

    [HttpPost("analyze")]
    public async Task<ActionResult<ApiResponse<FaultAnalysisReportResponse>>> Analyze([FromBody] FaultAnalysisRequest request, CancellationToken cancellationToken)
    {
        var result = await _faultAnalysisService.AnalyzeAsync(request, cancellationToken);
        return Ok(ApiResponse<FaultAnalysisReportResponse>.SuccessResult(result, "分析完成"));
    }

    [HttpGet("reports/{reportId:guid}")]
    public async Task<ActionResult<ApiResponse<FaultAnalysisReportResponse>>> GetReport(Guid reportId, CancellationToken cancellationToken)
    {
        var result = await _faultAnalysisService.GetReportAsync(reportId, cancellationToken);
        if (result == null)
        {
            return NotFound(ApiResponse<FaultAnalysisReportResponse>.ErrorResult("分析报告不存在"));
        }

        return Ok(ApiResponse<FaultAnalysisReportResponse>.SuccessResult(result));
    }

    [HttpPost("reports/{reportId:guid}/explain")]
    public async Task<ActionResult<ApiResponse<ProblemExplanationResponse>>> ExplainProblem(Guid reportId, [FromBody] ExplainProblemRequest request, CancellationToken cancellationToken)
    {
        var result = await _faultAnalysisService.ExplainProblemAsync(reportId, request, cancellationToken);
        return Ok(ApiResponse<ProblemExplanationResponse>.SuccessResult(result));
    }

    [HttpPost("feedback")]
    public async Task<ActionResult<ApiResponse<FaultFeedbackResponse>>> SubmitFeedback([FromBody] FaultFeedbackRequest request, CancellationToken cancellationToken)
    {
        var result = await _faultAnalysisService.SubmitFeedbackAsync(request, cancellationToken);
        return Ok(ApiResponse<FaultFeedbackResponse>.SuccessResult(result, "反馈已记录"));
    }
}
