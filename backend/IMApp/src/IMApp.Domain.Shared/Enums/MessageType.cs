namespace IMApp.Domain.Enums;

/// <summary>
/// 消息类型
/// </summary>
public enum MessageType
{
    /// <summary>
    /// 文本消息
    /// </summary>
    Text = 1,
    
    /// <summary>
    /// 图片消息
    /// </summary>
    Image = 2,
    
    /// <summary>
    /// 文件消息
    /// </summary>
    File = 3,
    
    /// <summary>
    /// 语音消息
    /// </summary>
    Voice = 4,
    
    /// <summary>
    /// 视频消息
    /// </summary>
    Video = 5,
    
    /// <summary>
    /// 系统消息
    /// </summary>
    System = 99
}
