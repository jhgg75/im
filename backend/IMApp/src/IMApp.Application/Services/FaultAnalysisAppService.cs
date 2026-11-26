using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using IMApp.Application.DTOs.Requests;
using IMApp.Application.DTOs.Responses;

namespace IMApp.Application.Services;

public class FaultAnalysisAppService : IFaultAnalysisService
{
    private readonly List<KnowledgeItem> _knowledge = SeedKnowledge();
    private readonly ConcurrentDictionary<Guid, FaultAnalysisReportResponse> _reports = new();
    private readonly ConcurrentBag<FaultFeedbackResponse> _feedbacks = new();

    public Task<List<KnowledgeItemResponse>> GetKnowledgeAsync(CancellationToken cancellationToken = default)
    {
        var result = _knowledge.Select(ToResponse).ToList();
        return Task.FromResult(result);
    }

    public Task<KnowledgeItemResponse> ImportKnowledgeAsync(KnowledgeImportRequest request, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.DocumentName))
        {
            throw new ArgumentException("文档名称不能为空");
        }

        if (string.IsNullOrWhiteSpace(request.Content))
        {
            throw new ArgumentException("知识内容不能为空");
        }

        var item = new KnowledgeItem
        {
            Id = $"K{_knowledge.Count + 1:000}",
            DeviceModel = string.IsNullOrWhiteSpace(request.DeviceModel) ? "通用设备" : request.DeviceModel.Trim(),
            Component = string.IsNullOrWhiteSpace(request.Component) ? "通用" : request.Component.Trim(),
            Title = GuessTitle(request.Content),
            FaultCode = FindFaultCode(request.Content),
            Keywords = ExtractKeywords(request.Content),
            PossibleCause = "根据补充资料，需要结合现场参数进一步确认。",
            CheckSteps = new List<string>
            {
                "核对设备型号、报警代码和当前工况是否与资料一致",
                "检查相关参数、接线端子和最近一次调试改动",
                "按资料建议逐项复测，记录每一步结果"
            },
            Solutions = new List<string>
            {
                "按资料修正异常项后重新上电测试",
                "若故障复现，保留日志并升级给技术专家复核"
            },
            RiskWarnings = new List<string>
            {
                "涉及接线、拆机、强电测量前必须断电并确认无残压。"
            },
            Reference = new ReferenceInfo
            {
                SourceType = request.SourceType,
                DocumentName = request.DocumentName,
                Chapter = request.Chapter ?? "人工补充",
                PageNumber = request.PageNumber,
                Excerpt = TrimExcerpt(request.Content)
            }
        };

        _knowledge.Add(item);
        return Task.FromResult(ToResponse(item));
    }

    public Task<FaultAnalysisReportResponse> AnalyzeAsync(FaultAnalysisRequest request, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(request.DeviceModel))
        {
            throw new ArgumentException("设备型号不能为空");
        }

        if (string.IsNullOrWhiteSpace(request.FaultCode) && string.IsNullOrWhiteSpace(request.Symptom))
        {
            throw new ArgumentException("故障代码和现象描述至少填写一项");
        }

        var matched = MatchKnowledge(request)
            .OrderByDescending(x => x.Score)
            .ThenBy(x => x.Item.Id)
            .Take(5)
            .ToList();

        var report = matched.Count == 0
            ? BuildUnknownReport(request)
            : BuildReport(request, matched);

        _reports[report.ReportId] = report;
        return Task.FromResult(report);
    }

    public Task<FaultAnalysisReportResponse?> GetReportAsync(Guid reportId, CancellationToken cancellationToken = default)
    {
        _reports.TryGetValue(reportId, out var report);
        return Task.FromResult(report);
    }

    public Task<ProblemExplanationResponse> ExplainProblemAsync(Guid reportId, ExplainProblemRequest request, CancellationToken cancellationToken = default)
    {
        if (!_reports.TryGetValue(reportId, out var report))
        {
            throw new KeyNotFoundException("分析报告不存在");
        }

        var problem = report.PossibleProblems.FirstOrDefault(x => string.Equals(x.Id, request.ProblemId, StringComparison.OrdinalIgnoreCase));
        if (problem == null)
        {
            throw new KeyNotFoundException("问题点不存在");
        }

        var evidenceText = string.Join("；", problem.Evidence.Select(x => $"{x.DocumentName}{x.Chapter}"));
        var response = new ProblemExplanationResponse
        {
            ProblemId = problem.Id,
            Title = problem.Title,
            Explanation = $"{problem.Reason}。当前判断主要来自 {evidenceText}，建议先按排查路径验证低成本项目，再处理需要停机或改参的步骤。",
            Evidence = problem.Evidence
        };

        return Task.FromResult(response);
    }

    public Task<FaultFeedbackResponse> SubmitFeedbackAsync(FaultFeedbackRequest request, CancellationToken cancellationToken = default)
    {
        if (!_reports.ContainsKey(request.ReportId))
        {
            throw new KeyNotFoundException("分析报告不存在");
        }

        var result = request.Result.Trim();
        var allowed = new[] { "准确", "不准确", "已解决" };
        if (!allowed.Contains(result))
        {
            throw new ArgumentException("反馈结果仅支持：准确、不准确、已解决");
        }

        var feedback = new FaultFeedbackResponse
        {
            FeedbackId = Guid.NewGuid(),
            ReportId = request.ReportId,
            Result = result,
            Comment = request.Comment,
            CreatedAt = DateTime.UtcNow
        };
        _feedbacks.Add(feedback);

        return Task.FromResult(feedback);
    }

    private static FaultAnalysisReportResponse BuildReport(FaultAnalysisRequest request, List<KnowledgeMatch> matched)
    {
        var reportId = Guid.NewGuid();
        var problems = matched.Select((match, index) => new PossibleProblemResponse
        {
            Id = $"P{index + 1}",
            Title = match.Item.Title,
            Confidence = ToConfidence(match.Score),
            Reason = match.Item.PossibleCause,
            Evidence = new List<ReferenceResponse> { ToReference(match.Item.Reference) }
        }).ToList();

        var steps = matched
            .SelectMany(x => x.Item.CheckSteps)
            .Distinct()
            .Take(8)
            .Select((step, index) => new CheckStepResponse
            {
                Order = index + 1,
                Step = step,
                ExpectedResult = "若该项异常，优先按对应解决方案处理；若正常，继续下一步。"
            })
            .ToList();

        var solutions = matched
            .SelectMany(x => x.Item.Solutions.Select(solution => new { x.Item.Title, Action = solution }))
            .GroupBy(x => x.Action)
            .Select((group, index) => new SolutionResponse
            {
                Priority = index + 1,
                Title = group.First().Title,
                Actions = new List<string> { group.Key },
                NeedConfirm = NeedConfirm(group.Key)
            })
            .Take(8)
            .ToList();

        var risks = matched
            .SelectMany(x => x.Item.RiskWarnings)
            .Append("本报告为辅助分析建议，最终处置由现场工程师结合安全规程确认。")
            .Distinct()
            .ToList();

        return new FaultAnalysisReportResponse
        {
            ReportId = reportId,
            Summary = BuildSummary(request, matched.First().Item),
            PossibleProblems = problems,
            CheckPath = steps,
            Solutions = solutions,
            RiskWarnings = risks,
            References = matched.Select(x => ToReference(x.Item.Reference)).DistinctBy(x => $"{x.DocumentName}-{x.Chapter}-{x.PageNumber}").ToList(),
            CreatedAt = DateTime.UtcNow
        };
    }

    private static FaultAnalysisReportResponse BuildUnknownReport(FaultAnalysisRequest request)
    {
        return new FaultAnalysisReportResponse
        {
            ReportId = Guid.NewGuid(),
            Summary = $"型号 {request.DeviceModel} 的输入未命中当前知识库，建议补充故障代码、报警截图或完整运行日志。",
            IsOutOfKnowledgeBase = true,
            CheckPath = new List<CheckStepResponse>
            {
                new() { Order = 1, Step = "确认设备型号、驱动/PLC/伺服部件型号和固件版本", ExpectedResult = "排除型号不匹配导致的资料误用" },
                new() { Order = 2, Step = "导出最近一次报警记录、关键参数和运行日志", ExpectedResult = "形成可追溯的分析依据" },
                new() { Order = 3, Step = "补充对应手册章节后重新分析", ExpectedResult = "避免无出处结论" }
            },
            RiskWarnings = new List<string>
            {
                "当前结论超出知识库范围，不建议直接改写参数或拆机处理。"
            },
            CreatedAt = DateTime.UtcNow
        };
    }

    private IEnumerable<KnowledgeMatch> MatchKnowledge(FaultAnalysisRequest request)
    {
        var code = NormalizeCode(request.FaultCode);
        var text = BuildSearchText(request);

        foreach (var item in _knowledge)
        {
            var score = 0;
            if (!string.IsNullOrWhiteSpace(code) && string.Equals(NormalizeCode(item.FaultCode), code, StringComparison.OrdinalIgnoreCase))
            {
                score += 100;
            }

            if (ModelMatches(request.DeviceModel, item.DeviceModel))
            {
                score += 12;
            }

            if (!string.IsNullOrWhiteSpace(request.Component) && item.Component.Contains(request.Component.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                score += 8;
            }

            score += item.Keywords.Count(keyword => text.Contains(keyword, StringComparison.OrdinalIgnoreCase)) * 10;

            if (score >= 18)
            {
                yield return new KnowledgeMatch(item, score);
            }
        }
    }

    private static string BuildSearchText(FaultAnalysisRequest request)
    {
        var parameters = request.Parameters == null
            ? string.Empty
            : string.Join(' ', request.Parameters.Select(x => $"{x.Key} {x.Value}"));

        return string.Join(' ', request.Symptom, request.WorkCondition, request.OccurrenceFrequency, request.LogText, parameters);
    }

    private static bool ModelMatches(string requested, string knowledgeModel)
    {
        return knowledgeModel == "通用设备"
            || requested.Contains(knowledgeModel, StringComparison.OrdinalIgnoreCase)
            || knowledgeModel.Contains(requested, StringComparison.OrdinalIgnoreCase);
    }

    private static string NormalizeCode(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        return Regex.Replace(value.ToUpperInvariant(), @"[^A-Z0-9]", string.Empty);
    }

    private static string? FindFaultCode(string content)
    {
        var match = Regex.Match(content, @"\b(?:E|ERR|ALM)[\.\- ]?\d{2,4}\b", RegexOptions.IgnoreCase);
        return match.Success ? match.Value.ToUpperInvariant() : null;
    }

    private static string GuessTitle(string content)
    {
        var firstLine = content.Split(new[] { '\r', '\n', '。' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        return string.IsNullOrWhiteSpace(firstLine) ? "人工补充知识" : firstLine.Trim();
    }

    private static List<string> ExtractKeywords(string content)
    {
        var candidates = new[] { "过流", "过压", "欠压", "超温", "编码器", "抖动", "通讯", "转矩", "跟随误差", "参数", "接线", "异响", "输出不稳", "停机" };
        return candidates.Where(content.Contains).Distinct().ToList();
    }

    private static string TrimExcerpt(string content)
    {
        var text = Regex.Replace(content.Trim(), @"\s+", " ");
        return text.Length <= 120 ? text : text[..120];
    }

    private static string ToConfidence(int score)
    {
        if (score >= 100) return "高";
        if (score >= 40) return "中";
        return "低";
    }

    private static bool NeedConfirm(string action)
    {
        var riskyWords = new[] { "断电", "拆", "更换", "改写", "恢复出厂", "强电" };
        return riskyWords.Any(action.Contains);
    }

    private static string BuildSummary(FaultAnalysisRequest request, KnowledgeItem firstHit)
    {
        var code = string.IsNullOrWhiteSpace(request.FaultCode) ? "未提供故障码" : $"故障码 {request.FaultCode}";
        var symptom = string.IsNullOrWhiteSpace(request.Symptom) ? "未提供现象描述" : request.Symptom;
        return $"型号 {request.DeviceModel}，{code}，现象：{symptom}。当前最相关的问题方向是：{firstHit.Title}。";
    }

    private static KnowledgeItemResponse ToResponse(KnowledgeItem item)
    {
        return new KnowledgeItemResponse
        {
            Id = item.Id,
            DeviceModel = item.DeviceModel,
            Component = item.Component,
            FaultCode = item.FaultCode,
            Title = item.Title,
            Keywords = item.Keywords,
            Reference = ToReference(item.Reference)
        };
    }

    private static ReferenceResponse ToReference(ReferenceInfo reference)
    {
        return new ReferenceResponse
        {
            SourceType = reference.SourceType,
            DocumentName = reference.DocumentName,
            Chapter = reference.Chapter,
            PageNumber = reference.PageNumber,
            Excerpt = reference.Excerpt
        };
    }

    private static List<KnowledgeItem> SeedKnowledge()
    {
        return new List<KnowledgeItem>
        {
            new()
            {
                Id = "K001",
                DeviceModel = "通用设备",
                Component = "汇川变频器",
                FaultCode = "E001",
                Title = "变频器过流",
                Keywords = new List<string> { "过流", "电流", "加速", "负载", "短路" },
                PossibleCause = "报警代码和电流相关描述指向过流，常见原因是加速时间过短、负载卡滞、电机线短路或驱动参数不匹配。",
                CheckSteps = new List<string>
                {
                    "查看报警发生在加速、恒速还是减速阶段",
                    "检查电机线缆和 U/V/W 输出端是否短路或接地",
                    "核对电机额定电流、功率和驱动器参数是否一致",
                    "空载试运行，判断故障是否由机械负载引起"
                },
                Solutions = new List<string>
                {
                    "适当延长加速时间，降低启动冲击电流",
                    "断电后检查并紧固电机输出端接线",
                    "按电机铭牌重新设置额定电流、功率和保护参数",
                    "若空载正常，重点检查传动机构是否卡滞"
                },
                RiskWarnings = new List<string>
                {
                    "检查 U/V/W 输出端前必须断电，并确认母线电压已释放。"
                },
                Reference = new ReferenceInfo
                {
                    SourceType = "汇川资料",
                    DocumentName = "汇川变频器故障处理资料",
                    Chapter = "报警代码表/过流",
                    PageNumber = 12,
                    Excerpt = "过流故障通常与加减速时间、负载突变、电机短路、参数设置不当有关。"
                }
            },
            new()
            {
                Id = "K002",
                DeviceModel = "通用设备",
                Component = "伺服驱动",
                FaultCode = "ERR730",
                Title = "编码器反馈异常",
                Keywords = new List<string> { "编码器", "反馈", "抖动", "跟随误差", "报警" },
                PossibleCause = "输入包含编码器、抖动或跟随误差特征，优先怀疑编码器线缆、屏蔽接地、接口松动或反馈方向配置异常。",
                CheckSteps = new List<string>
                {
                    "检查编码器线缆插头是否松动、破皮或受强电干扰",
                    "确认编码器屏蔽层单端接地，避免与动力线并行过长",
                    "查看驱动器反馈计数是否连续变化",
                    "核对编码器类型、分辨率和方向参数"
                },
                Solutions = new List<string>
                {
                    "重新插拔并锁紧编码器接头",
                    "调整编码器线缆走线，远离动力线和制动电阻线",
                    "按电机型号恢复编码器相关参数",
                    "仍异常时更换编码器线缆进行交叉验证"
                },
                RiskWarnings = new List<string>
                {
                    "更换编码器线缆前需断电，避免热插拔损坏接口。"
                },
                Reference = new ReferenceInfo
                {
                    SourceType = "汇川资料",
                    DocumentName = "伺服驱动调试手册",
                    Chapter = "编码器报警与反馈检查",
                    PageNumber = 35,
                    Excerpt = "编码器反馈异常需检查线缆连接、屏蔽接地、编码器参数及反馈计数。"
                }
            },
            new()
            {
                Id = "K003",
                DeviceModel = "通用设备",
                Component = "PLC/控制器",
                FaultCode = null,
                Title = "通讯中断",
                Keywords = new List<string> { "通讯", "通信", "总线", "超时", "掉线", "寄存器" },
                PossibleCause = "通讯类关键词命中，可能与站号冲突、波特率不一致、终端电阻、网线/总线接线或通讯周期过短有关。",
                CheckSteps = new List<string>
                {
                    "确认 PLC、变频器或伺服站号没有重复",
                    "核对波特率、校验位、数据位和协议类型",
                    "检查总线 A/B 或网线连接状态",
                    "查看通讯超时参数是否过小"
                },
                Solutions = new List<string>
                {
                    "统一主站和从站通讯参数后重新下载",
                    "补接终端电阻或更换通讯线缆测试",
                    "适当放宽通讯超时时间，降低轮询压力",
                    "保留通讯报文日志用于进一步定位"
                },
                RiskWarnings = new List<string>
                {
                    "修改 PLC 通讯参数前需备份原程序和参数。"
                },
                Reference = new ReferenceInfo
                {
                    SourceType = "调试手册",
                    DocumentName = "产品调试手册",
                    Chapter = "通讯调试/异常处理",
                    PageNumber = 58,
                    Excerpt = "通讯异常排查应从站号、协议参数、接线、终端电阻和超时设置逐项确认。"
                }
            },
            new()
            {
                Id = "K004",
                DeviceModel = "通用设备",
                Component = "伺服系统",
                FaultCode = null,
                Title = "机械抖动或跟随误差偏大",
                Keywords = new List<string> { "抖动", "振动", "跟随误差", "增益", "惯量", "异响" },
                PossibleCause = "现象与伺服整定问题吻合，常见原因是增益过高、惯量辨识偏差、机械间隙或负载刚性不足。",
                CheckSteps = new List<string>
                {
                    "观察抖动发生在启动、停止还是稳态保持",
                    "检查联轴器、丝杆、皮带等机械连接是否松动",
                    "查看惯量比和速度环、位置环增益设置",
                    "降低增益后试运行，判断振动是否减轻"
                },
                Solutions = new List<string>
                {
                    "重新执行惯量辨识或自动整定",
                    "适当降低速度环/位置环增益，增加滤波",
                    "紧固机械连接并检查传动间隙",
                    "对异响部位做低速空载验证"
                },
                RiskWarnings = new List<string>
                {
                    "调参时应小步调整并记录原参数，避免设备突然动作。"
                },
                Reference = new ReferenceInfo
                {
                    SourceType = "调试手册",
                    DocumentName = "产品调试手册",
                    Chapter = "伺服整定/振动抑制",
                    PageNumber = 74,
                    Excerpt = "伺服抖动通常与增益、滤波、惯量匹配及机械刚性有关，应先低风险调参再检查机构。"
                }
            },
            new()
            {
                Id = "K005",
                DeviceModel = "通用设备",
                Component = "驱动器",
                FaultCode = "E020",
                Title = "驱动器过温",
                Keywords = new List<string> { "超温", "过温", "温度", "风扇", "散热" },
                PossibleCause = "温度类报警通常由散热风道堵塞、风扇损坏、环境温度过高或长期过载运行引起。",
                CheckSteps = new List<string>
                {
                    "读取当前散热器温度和报警前负载率",
                    "检查风扇是否转动、风道是否积尘",
                    "确认控制柜环境温度和通风条件",
                    "复核载波频率和过载运行时间"
                },
                Solutions = new List<string>
                {
                    "清理风道和滤网，恢复柜内通风",
                    "更换异常风扇或改善柜体散热",
                    "降低载波频率或负载率后观察温升",
                    "长期高温场景需评估驱动器容量余量"
                },
                RiskWarnings = new List<string>
                {
                    "打开电柜检查散热前需遵守现场电气安全规程。"
                },
                Reference = new ReferenceInfo
                {
                    SourceType = "汇川资料",
                    DocumentName = "驱动器维护手册",
                    Chapter = "过温保护",
                    PageNumber = 21,
                    Excerpt = "过温应检查风扇、风道、环境温度、载波频率及负载状态。"
                }
            }
        };
    }

    private sealed record KnowledgeMatch(KnowledgeItem Item, int Score);

    private sealed class KnowledgeItem
    {
        public string Id { get; set; } = string.Empty;
        public string DeviceModel { get; set; } = string.Empty;
        public string Component { get; set; } = string.Empty;
        public string? FaultCode { get; set; }
        public string Title { get; set; } = string.Empty;
        public List<string> Keywords { get; set; } = new();
        public string PossibleCause { get; set; } = string.Empty;
        public List<string> CheckSteps { get; set; } = new();
        public List<string> Solutions { get; set; } = new();
        public List<string> RiskWarnings { get; set; } = new();
        public ReferenceInfo Reference { get; set; } = new();
    }

    private sealed class ReferenceInfo
    {
        public string SourceType { get; set; } = string.Empty;
        public string DocumentName { get; set; } = string.Empty;
        public string Chapter { get; set; } = string.Empty;
        public int? PageNumber { get; set; }
        public string Excerpt { get; set; } = string.Empty;
    }
}
