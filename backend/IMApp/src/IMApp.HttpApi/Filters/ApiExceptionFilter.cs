using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Exceptions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace IMApp.HttpApi.Filters;

public class ApiExceptionFilter : IExceptionFilter
{
    private readonly ILogger<ApiExceptionFilter> _logger;

    public ApiExceptionFilter(ILogger<ApiExceptionFilter> logger)
    {
        _logger = logger;
    }

    public void OnException(ExceptionContext context)
    {
        var statusCode = GetStatusCode(context.Exception);
        var message = GetMessage(context.Exception, statusCode);
        var errors = GetErrors(context.Exception);

        if (statusCode >= StatusCodes.Status500InternalServerError)
        {
            _logger.LogError(context.Exception, "Unhandled API action exception");
        }
        else
        {
            _logger.LogWarning(context.Exception, "Handled API action exception: {Message}", message);
        }

        context.Result = new ObjectResult(ApiResponse<object>.ErrorResult(message, errors))
        {
            StatusCode = statusCode
        };
        context.ExceptionHandled = true;
    }

    private static int GetStatusCode(Exception exception)
    {
        return exception switch
        {
            IMApp.Domain.Exceptions.ValidationException => StatusCodes.Status400BadRequest,
            UnauthorizedException => StatusCodes.Status401Unauthorized,
            ForbiddenException => StatusCodes.Status403Forbidden,
            NotFoundException => StatusCodes.Status404NotFound,
            DuplicateException => StatusCodes.Status409Conflict,
            InvalidOperationException => StatusCodes.Status400BadRequest,
            ArgumentException => StatusCodes.Status400BadRequest,
            _ => StatusCodes.Status500InternalServerError
        };
    }

    private static string GetMessage(Exception exception, int statusCode)
    {
        if (!string.IsNullOrWhiteSpace(exception.Message) && statusCode < StatusCodes.Status500InternalServerError)
        {
            return exception.Message;
        }

        return statusCode switch
        {
            StatusCodes.Status400BadRequest => "请求参数有误",
            StatusCodes.Status401Unauthorized => "登录已过期，请重新登录",
            StatusCodes.Status403Forbidden => "没有权限执行该操作",
            StatusCodes.Status404NotFound => "资源不存在",
            StatusCodes.Status409Conflict => "操作冲突，请刷新后重试",
            _ => "服务器内部异常，请稍后重试"
        };
    }

    private static List<string>? GetErrors(Exception exception)
    {
        if (exception is not IMApp.Domain.Exceptions.ValidationException validationException || !validationException.Errors.Any())
        {
            return null;
        }

        return validationException.Errors
            .SelectMany(item => item.Value.Select(message => string.IsNullOrWhiteSpace(item.Key) ? message : $"{item.Key}: {message}"))
            .Where(message => !string.IsNullOrWhiteSpace(message))
            .ToList();
    }
}
