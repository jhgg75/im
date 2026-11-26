namespace IMApp.Application.DTOs.Requests;

public class FaultAnalysisRequest
{
    public string DeviceModel { get; set; } = string.Empty;
    public string? FaultCode { get; set; }
    public string? Symptom { get; set; }
    public string? Component { get; set; }
    public string? WorkCondition { get; set; }
    public string? OccurrenceFrequency { get; set; }
    public Dictionary<string, string>? Parameters { get; set; }
    public string? LogText { get; set; }
}

public class KnowledgeImportRequest
{
    public string DocumentName { get; set; } = string.Empty;
    public string SourceType { get; set; } = "调试手册";
    public string Content { get; set; } = string.Empty;
    public string? DeviceModel { get; set; }
    public string? Component { get; set; }
    public string? Chapter { get; set; }
    public int? PageNumber { get; set; }
}

public class FaultFeedbackRequest
{
    public Guid ReportId { get; set; }
    public string Result { get; set; } = string.Empty;
    public string? Comment { get; set; }
}

public class ExplainProblemRequest
{
    public string ProblemId { get; set; } = string.Empty;
}
