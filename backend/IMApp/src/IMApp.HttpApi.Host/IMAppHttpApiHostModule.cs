using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using System.Net;
using IMApp.HttpApi.Host.Extensions;
using IMApp.HttpApi.Filters;
using IMApp.HttpApi.Hubs;
using IMApp.HttpApi.Host.JsonConverters;
using IMApp.HttpApi.Host.Middleware;
using IMApp.HttpApi.Host.Media;
using IMApp.Application.Common.Interfaces;
using IMApp.Application.Administration;
using IMApp.EntityFrameworkCore.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.SignalR;
using Microsoft.IdentityModel.Tokens;
using Serilog;
using IMApp.EntityFrameworkCore;
using System.Text;
using Volo.Abp;
using Volo.Abp.Autofac;
using Volo.Abp.Uow;
using Volo.Abp.Auditing;
using Volo.Abp.Authorization.Permissions;
using IMApp.HttpApi.Host.Services;
using IMApp.Application;
using IMApp.HttpApi.Media;
using Volo.Abp.Modularity;
using Volo.Abp.Swashbuckle;

namespace IMApp;

[DependsOn(
    typeof(IMAppApplicationModule),
    typeof(IMAppEntityFrameworkCoreModule),
    typeof(IMAppHttpApiModule),
    typeof(AbpAutofacModule),
    typeof(AbpSwashbuckleModule))]
public class IMAppHttpApiHostModule : AbpModule
{
    public override void ConfigureServices(ServiceConfigurationContext context)
    {
        var services = context.Services;
        var configuration = services.GetConfiguration();
        services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedProto;
            if (IPAddress.TryParse(configuration["Networking:TrustedProxy"], out var proxy))
            {
                options.KnownProxies.Add(proxy);
            }
        });

        Configure<AbpAuditingOptions>(options => options.IsEnabled = false);
        services.AddDataProtection().UseEphemeralDataProtectionProvider();
        services.AddMemoryCache();
        services.AddSingleton<JwtIdentityService>();
        services.AddSingleton<IIdentityService>(provider => provider.GetRequiredService<JwtIdentityService>());
        services.AddSingleton<IAdministrationTokenIssuer>(provider => provider.GetRequiredService<JwtIdentityService>());
        services.AddSingleton<ICacheService, MemoryCacheService>();
        services.AddSingleton<IMApp.HttpApi.Host.OAuth.OAuthLoginFlows>();
        services.AddSingleton<IMApp.HttpApi.Host.OAuth.ExternalOAuthClient>();
        services.AddTransient<IMApp.Application.Services.IExternalLoginService, IMApp.HttpApi.Host.OAuth.ExternalLoginService>();
        services.AddHttpClient("ExternalOAuth", client =>
        {
            client.Timeout = TimeSpan.FromSeconds(20);
            client.MaxResponseContentBufferSize = 256 * 1024;
            client.DefaultRequestHeaders.UserAgent.ParseAdd("IMApp-OAuth/1.0");
        }).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
        services.AddScoped<ApiExceptionFilter>();
        services.AddControllers(options =>
            {
                options.Filters.AddService<ApiExceptionFilter>();
            })
            .AddJsonOptions(options =>
            {
                options.JsonSerializerOptions.Converters.Add(new UtcDateTimeJsonConverter());
                options.JsonSerializerOptions.Converters.Add(new NullableUtcDateTimeJsonConverter());
            });
        services.AddEndpointsApiExplorer();
        services.AddAbpSwaggerGen();
        services.AddSingleton<ChatConnections>();
        services.AddSingleton<IMApp.Domain.Repositories.IOnlineUserPresence>(provider => provider.GetRequiredService<ChatConnections>());
        services.AddHostedService<ChatRetentionWorker>();
        services.AddTransient<ChatSessionGuard>();
        services.AddTransient<AdministrationSessionGuard>();
        services.AddTransient<ChatSessionHubFilter>();
        services.AddSignalR(options => options.AddFilter<ChatSessionHubFilter>());
        services.AddSingleton<MessageMediaStore>();
        services.AddSingleton<IVideoPosterStore, VideoPosterStore>();
        services.AddSingleton<StickerLibraryStore>();
        services.AddSingleton<IStickerAssetStore, StickerAssetStore>();
        services.AddHttpClient("StickerSource", client => client.Timeout = TimeSpan.FromSeconds(45))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
        services.AddSingleton<IMApp.Application.Stickers.IStickerCatalog>(provider => provider.GetRequiredService<StickerLibraryStore>());
        services.AddSingleton<IMApp.Domain.Repositories.IStickerSelectionStore>(provider => provider.GetRequiredService<StickerLibraryStore>());
        services.AddSingleton<IMApp.Application.DesktopUpdates.IDesktopReleaseStore, DesktopReleaseStore>();
        services.AddSingleton<IMessageMediaStore>(provider => provider.GetRequiredService<MessageMediaStore>());
        services.AddSingleton<IChunkedMessageUploadStore>(provider => provider.GetRequiredService<MessageMediaStore>());
        services.AddHostedService<MessageChunkUploadCleanup>();
        services.AddSingleton<IChatWireProtection, ChatWireProtection>();
        services.AddScoped<IProtectedMessageMedia, ProtectedMessageMedia>();
        services.AddScoped<ProtectedMomentMedia>();
        services.AddScoped<IMomentMedia>(provider => provider.GetRequiredService<ProtectedMomentMedia>());
        services.AddScoped<IMomentImageProtection>(provider => provider.GetRequiredService<ProtectedMomentMedia>());
        services.AddSingleton<IUserIdProvider, NameIdentifierUserIdProvider>();
        services.AddCors(options =>
        {
            options.AddPolicy("Default", policy =>
            {
                policy.AllowAnyHeader()
                    .AllowAnyMethod()
                    .AllowCredentials()
                    .SetIsOriginAllowed(_ => true);
            });
        });

        services.AddSingleton<IRealtimeNotifier, SignalRRealtimeNotifier>();

        var jwtKey = JwtIdentityService.GetSigningKey(configuration);
        var jwtIssuer = configuration["Jwt:Issuer"] ?? "IMApp";
        var jwtAudience = configuration["Jwt:Audience"] ?? "IMAppClient";

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidateAudience = true,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    ValidIssuer = jwtIssuer,
                    ValidAudience = jwtAudience,
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
                };

                options.Events = new JwtBearerEvents
                {
                    OnTokenValidated = async context =>
                    {
                        var guard = context.HttpContext.RequestServices.GetRequiredService<ChatSessionGuard>();
                        if (await guard.GetDenialAsync(context.Principal, context.HttpContext.RequestAborted) is { } denial)
                        {
                            context.HttpContext.Items[typeof(ChatSessionGuard)] = denial;
                            context.Fail(denial);
                        }
                    },
                    OnChallenge = async context =>
                    {
                        if (context.HttpContext.Items[typeof(ChatSessionGuard)] is not string denial)
                        {
                            return;
                        }
                        context.HandleResponse();
                        context.Response.StatusCode = StatusCodes.Status403Forbidden;
                        await context.Response.WriteAsJsonAsync(new
                        {
                            success = false,
                            code = denial,
                            message = denial == ChatSessionGuard.Suspended ? "账号已被封禁" : denial == ChatSessionGuard.Replaced
                                ? "账号已在其他同类型设备登录，当前端已退出" : "会话已失效，请重新登录"
                        });
                    },
                    OnMessageReceived = context =>
                    {
                        var accessToken = context.Request.Query["access_token"];
                        var path = context.HttpContext.Request.Path;
                        if (!string.IsNullOrWhiteSpace(accessToken) && path.StartsWithSegments("/hubs/chat"))
                        {
                            context.Token = accessToken;
                        }

                        return Task.CompletedTask;
                    }
                };
            })
            .AddJwtBearer(AdministrationAuthentication.Scheme, options =>
            {
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidateAudience = true,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    ValidIssuer = jwtIssuer,
                    ValidAudience = JwtIdentityService.GetAdministrationAudience(configuration),
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
                    ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
                    ClockSkew = TimeSpan.Zero
                };
                options.Events = new JwtBearerEvents
                {
                    OnTokenValidated = async context =>
                    {
                        var guard = context.HttpContext.RequestServices.GetRequiredService<AdministrationSessionGuard>();
                        if (!await guard.IsValidAsync(context.Principal, context.HttpContext.RequestAborted))
                        {
                            context.Fail("administrator_session_revoked");
                        }
                    }
                };
            });

        services.AddAuthorization();
        services.AddSingleton<IAdministrationAccess>(AdministrationAccess.FromConfiguration(configuration));
        Configure<AbpPermissionOptions>(options => options.ValueProviders.Add<AdministrationPermissionValueProvider>());
    }

    public override async Task OnApplicationInitializationAsync(ApplicationInitializationContext context)
    {
        var app = context.GetApplicationBuilder();
        var environment = context.GetEnvironment();
        var configuration = context.ServiceProvider.GetRequiredService<IConfiguration>();

        app.UseForwardedHeaders();
        app.UseMiddleware<ExceptionHandlingMiddleware>();
        if (!environment.IsDevelopment())
        {
            app.UseHsts();
        }
        app.Use(async (http, next) =>
        {
            var localDevelopment = environment.IsDevelopment() && http.Connection.RemoteIpAddress is { } address &&
                IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address);
            if (!http.Request.IsHttps && !localDevelopment && !InsecureHttpTrialAccess.IsAllowed(http.Request, configuration))
            {
                http.Response.StatusCode = StatusCodes.Status403Forbidden;
                await http.Response.WriteAsJsonAsync(new { success = false, message = "请使用 HTTPS 访问" });
                return;
            }
            await next(http);
        });

        if (environment.IsDevelopment())
        {
            app.UseSwagger();
            app.UseSwaggerUI();
        }

        app.UseRouting();
        app.UseCors("Default");
        app.UseWhen(request => !request.Request.Path.StartsWithSegments("/uploads/messages"),
            branch => branch.UseStaticFiles());
        app.UseWhen(request => !request.Request.Path.StartsWithSegments("/api/messages/media") &&
            !request.Request.Path.StartsWithSegments("/api/moments/media"),
            branch => branch.UseSerilogRequestLogging());
        app.UseAuthentication();
        app.UseAuthorization();
        app.UseUnitOfWork();

        app.UseConfiguredEndpoints(endpoints =>
        {
            endpoints.MapHub<ChatHub>("/hubs/chat");
        });

        using (var scope = context.ServiceProvider.CreateScope())
        {
            await scope.ServiceProvider.GetRequiredService<IMAppDatabaseMigrator>().MigrateAsync();
            await scope.ServiceProvider.GetRequiredService<MessageMediaStore>().MigrateLegacyUploadsAsync();
        }
    }
}
