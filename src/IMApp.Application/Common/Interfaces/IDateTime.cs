namespace IMApp.Application.Common.Interfaces;

/// <summary>
/// 日期时间服务接口
/// </summary>
public interface IDateTime
{
    DateTime Now { get; }
    DateTime UtcNow { get; }
}
