FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src

COPY backend/IMApp/Directory.Build.props backend/IMApp/
COPY backend/IMApp/src/IMApp.HttpApi.Host/IMApp.HttpApi.Host.csproj backend/IMApp/src/IMApp.HttpApi.Host/
COPY backend/IMApp/src/IMApp.Application/IMApp.Application.csproj backend/IMApp/src/IMApp.Application/
COPY backend/IMApp/src/IMApp.Domain/IMApp.Domain.csproj backend/IMApp/src/IMApp.Domain/
COPY backend/IMApp/src/IMApp.EntityFrameworkCore/IMApp.EntityFrameworkCore.csproj backend/IMApp/src/IMApp.EntityFrameworkCore/
COPY backend/IMApp/src/IMApp.Domain.Shared/IMApp.Domain.Shared.csproj backend/IMApp/src/IMApp.Domain.Shared/
COPY backend/IMApp/src/IMApp.Application.Contracts/IMApp.Application.Contracts.csproj backend/IMApp/src/IMApp.Application.Contracts/
COPY backend/IMApp/src/IMApp.HttpApi/IMApp.HttpApi.csproj backend/IMApp/src/IMApp.HttpApi/
RUN dotnet restore backend/IMApp/src/IMApp.HttpApi.Host/IMApp.HttpApi.Host.csproj

COPY backend/IMApp/src ./backend/IMApp/src
RUN dotnet publish backend/IMApp/src/IMApp.HttpApi.Host/IMApp.HttpApi.Host.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0-bookworm-slim AS runtime
WORKDIR /app
ARG IM_FFMPEG_VERSION=7:5.1.9-0+deb12u1
RUN apt-get update && apt-get install -y --no-install-recommends "ffmpeg=${IM_FFMPEG_VERSION}" && rm -rf /var/lib/apt/lists/*

ENV ASPNETCORE_URLS=http://+:8080
ENV ASPNETCORE_ENVIRONMENT=Production
ENV DatabaseProvider=SQLite
ENV ConnectionStrings__DefaultConnection="Data Source=/app/data/IMDatabase.db"

COPY --from=build /app/publish .
RUN mkdir -p /app/data /app/logs /app/wwwroot/uploads/avatars

EXPOSE 8080
ENTRYPOINT ["dotnet", "IMApp.HttpApi.Host.dll"]
