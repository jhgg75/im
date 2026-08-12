namespace IMApp.Domain.Exceptions;

/// <summary>
/// 领域异常基类
/// </summary>
public class DomainException : Exception
{
    public DomainException(string message) : base(message)
    {
    }

    public DomainException(string message, Exception innerException) : base(message, innerException)
    {
    }
}

/// <summary>
/// 验证异常
/// </summary>
public class ValidationException : DomainException
{
    public IReadOnlyDictionary<string, string[]> Errors { get; }

    public ValidationException(string message) : base(message)
    {
        Errors = new Dictionary<string, string[]>();
    }

    public ValidationException(IDictionary<string, string[]> errors) : base("验证失败")
    {
        Errors = errors.AsReadOnly();
    }
}

/// <summary>
/// 未找到异常
/// </summary>
public class NotFoundException : DomainException
{
    public NotFoundException(string message) : base(message)
    {
    }

    public NotFoundException(string name, object key) : base($"实体 \"{name}\" ({key}) 未找到。")
    {
    }
}

/// <summary>
/// 未授权异常
/// </summary>
public class UnauthorizedException : DomainException
{
    public UnauthorizedException(string message) : base(message)
    {
    }
}

/// <summary>
/// 禁止访问异常
/// </summary>
public class ForbiddenException : DomainException
{
    public ForbiddenException(string message) : base(message)
    {
    }
}

/// <summary>
/// 重复操作异常
/// </summary>
public class DuplicateException : DomainException
{
    public DuplicateException(string message) : base(message)
    {
    }
}
