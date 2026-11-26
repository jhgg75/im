using Microsoft.AspNetCore.DataProtection;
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

        Configure<AbpAuditingOptions>(options => options.IsEnabled = false);
        services.AddDataProtection().UseEphemeralDataProtectionProvider();
        services.AddMemoryCache();
        services.AddSingleton<JwtIdentityService>();
        services.AddSingleton<IIdentityService>(provider => provider.GetRequiredService<JwtIdentityService>());
        services.AddSingleton<IAdministrationTokenIssuer>(provider => provider.GetRequiredService<JwtIdentityService>());
        services.AddSingleton<ICacheService, MemoryCacheService>();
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
        services.AddSignalR();
        services.AddSingleton<MessageMediaStore>();
        services.AddSingleton<IMessageMediaStore>(provider => provider.GetRequiredService<MessageMediaStore>());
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
            });

        services.AddAuthorization();
        services.AddSingleton<IAdministrationAccess>(AdministrationAccess.FromConfiguration(configuration));
        Configure<AbpPermissionOptions>(options => options.ValueProviders.Add<AdministrationPermissionValueProvider>());
    }

    public override async Task OnApplicationInitializationAsync(ApplicationInitializationContext context)
    {
        var app = context.GetApplicationBuilder();
        var environment = context.GetEnvironment();

        app.UseMiddleware<ExceptionHandlingMiddleware>();

        if (environment.IsDevelopment())
        {
            app.UseSwagger();
            app.UseSwaggerUI();
        }

        app.UseRouting();
        app.UseCors("Default");
        app.UseWhen(request => !request.Request.Path.StartsWithSegments("/uploads/messages"),
            branch => branch.UseStaticFiles());
        app.UseSerilogRequestLogging();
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
