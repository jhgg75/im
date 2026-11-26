using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Exceptions;
using System.Net;
using System.Text.Json;

namespace IMApp.HttpApi.Host.Middleware;

public class ExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;

    public ExceptionHandlingMiddleware(RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (Exception exception)
        {
            await HandleExceptionAsync(context, exception);
        }
    }

    private async Task HandleExceptionAsync(HttpContext context, Exception exception)
    {
        var statusCode = GetStatusCode(exception);
        var errors = GetErrors(exception);
        var message = GetMessage(exception, statusCode);

        if (statusCode >= StatusCodes.Status500InternalServerError)
        {
            _logger.LogError(exception, "Unhandled API exception");
        }
        else
        {
            _logger.LogWarning(exception, "Handled API exception: {Message}", message);
        }

        if (context.Response.HasStarted)
        {
            throw exception;
        }

        context.Response.Clear();
        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/json; charset=utf-8";

        var response = ApiResponse<object>.ErrorResult(message, errors);
        var json = JsonSerializer.Serialize(response, new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        });

        await context.Response.WriteAsync(json);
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
