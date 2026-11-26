namespace IMApp.Application.DTOs.Responses;

public class FaultAnalysisReportResponse
{
    public Guid ReportId { get; set; }
    public string Summary { get; set; } = string.Empty;
    public List<PossibleProblemResponse> PossibleProblems { get; set; } = new();
    public List<CheckStepResponse> CheckPath { get; set; } = new();
    public List<SolutionResponse> Solutions { get; set; } = new();
    public List<string> RiskWarnings { get; set; } = new();
    public List<ReferenceResponse> References { get; set; } = new();
    public bool IsOutOfKnowledgeBase { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class PossibleProblemResponse
{
    public string Id { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Confidence { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public List<ReferenceResponse> Evidence { get; set; } = new();
}

public class CheckStepResponse
{
    public int Order { get; set; }
    public string Step { get; set; } = string.Empty;
    public string ExpectedResult { get; set; } = string.Empty;
}

public class SolutionResponse
{
    public int Priority { get; set; }
    public string Title { get; set; } = string.Empty;
    public List<string> Actions { get; set; } = new();
    public bool NeedConfirm { get; set; }
}

public class ReferenceResponse
{
    public string SourceType { get; set; } = string.Empty;
    public string DocumentName { get; set; } = string.Empty;
    public string Chapter { get; set; } = string.Empty;
    public int? PageNumber { get; set; }
    public string Excerpt { get; set; } = string.Empty;
}

public class KnowledgeItemResponse
{
    public string Id { get; set; } = string.Empty;
    public string DeviceModel { get; set; } = string.Empty;
    public string Component { get; set; } = string.Empty;
    public string? FaultCode { get; set; }
    public string Title { get; set; } = string.Empty;
    public List<string> Keywords { get; set; } = new();
    public ReferenceResponse Reference { get; set; } = new();
}

public class FaultFeedbackResponse
{
    public Guid FeedbackId { get; set; }
    public Guid ReportId { get; set; }
    public string Result { get; set; } = string.Empty;
    public string? Comment { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class ProblemExplanationResponse
{
    public string ProblemId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Explanation { get; set; } = string.Empty;
    public List<ReferenceResponse> Evidence { get; set; } = new();
}
