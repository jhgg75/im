using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using IMApp.HttpApi.Media;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.Caching.Memory;

namespace IMApp.HttpApi.Host.Media;

public sealed class VideoPosterStore(IMessageMediaStore media, IConfiguration configuration,
    ILogger<VideoPosterStore> logger) : IVideoPosterStore, IDisposable
{
    private const int MaxPosterBytes = 128 * 1024;
    private readonly SemaphoreSlim _decoder = new(1);
    private readonly MemoryCache _failures = new(new MemoryCacheOptions { SizeLimit = 256 });
    private IWebHost? _loopback;
    private string? _address;
    private volatile DecoderInput? _input;
    private sealed record DecoderInput(string Path, string VideoName);

    public Stream? Open(string videoName) => MessageMediaName.IsValid("videos", videoName)
        ? media.Open("video-posters", Path.ChangeExtension(videoName, ".jpg")) : null;

    public async Task<bool> GenerateAsync(string videoName, CancellationToken cancellationToken)
    {
        if (!MessageMediaName.IsValid("videos", videoName) || _failures.TryGetValue(videoName, out _)) return false;
        await _decoder.WaitAsync(cancellationToken);
        try
        {
            // Concurrent recipients and forwarded messages share one immutable encrypted thumbnail.
            using (var cached = Open(videoName)) { if (cached != null) return true; }
            if (_failures.TryGetValue(videoName, out _)) return false;
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(12));
            try
            {
                var address = await DecoderAddressAsync(timeout.Token);
                var input = new DecoderInput("/" + Guid.NewGuid().ToString("N"), videoName);
                _input = input;
                using var jpeg = await ExtractAsync(address + input.Path, Path.GetExtension(videoName), timeout.Token);
                await media.SaveAsync("video-posters", Path.ChangeExtension(videoName, ".jpg"), jpeg, MaxPosterBytes, cancellationToken);
                return true;
            }
            catch (Exception error) when (error is InvalidDataException or Win32Exception or IOException ||
                (error is OperationCanceledException && !cancellationToken.IsCancellationRequested))
            {
                // Do not include a media name, capability URL or decoder output in logs.
                logger.LogWarning("Video poster unavailable ({Reason})", error.GetType().Name);
                _failures.Set(videoName, true, new MemoryCacheEntryOptions().SetSize(1).SetAbsoluteExpiration(TimeSpan.FromMinutes(2)));
                return false;
            }
            finally { _input = null; }
        }
        finally { _decoder.Release(); }
    }

    // Give the decoder seekable byte ranges from the encrypted source, including MP4 files
    // with their index at the end. No public route, plaintext temporary file or user URL is needed.
    private async Task<string> DecoderAddressAsync(CancellationToken cancellationToken)
    {
        if (_address is not null) return _address;
        var host = new WebHostBuilder().UseKestrel(options => options.Listen(IPAddress.Loopback, 0))
            .Configure(app => app.Run(async http =>
            {
                var input = _input;
                if (input is null || http.Request.Path != input.Path ||
                    !(HttpMethods.IsGet(http.Request.Method) || HttpMethods.IsHead(http.Request.Method)) ||
                    media.Open("videos", input.VideoName) is not { } stream)
                {
                    http.Response.StatusCode = StatusCodes.Status404NotFound;
                    return;
                }
                await Results.File(stream, "application/octet-stream", enableRangeProcessing: true).ExecuteAsync(http);
            })).Build();
        try
        {
            await host.StartAsync(cancellationToken);
            _address = host.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
            _loopback = host;
            return _address;
        }
        catch { host.Dispose(); throw; }
    }

    private async Task<MemoryStream> ExtractAsync(string url, string extension, CancellationToken cancellationToken)
    {
        var options = new ProcessStartInfo(configuration["VideoPosters:FfmpegPath"] ?? "ffmpeg")
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        options.Environment["no_proxy"] = "127.0.0.1";
        foreach (var arg in new[] {
            "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "http,tcp", "-threads", "1",
            "-max_pixels", "36000000", "-f", extension == ".webm" ? "matroska" : "mov", "-i", url,
            "-map", "0:V:0", "-an", "-sn", "-dn", "-filter_threads", "1",
            "-vf", "scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,thumbnail=8",
            "-frames:v", "1", "-threads", "1", "-c:v", "mjpeg", "-q:v", "6", "-f", "image2pipe", "pipe:1"
        }) options.ArgumentList.Add(arg);
        using var process = Process.Start(options) ?? throw new IOException("Video decoder unavailable");
        var errors = process.StandardError.BaseStream.CopyToAsync(Stream.Null);
        try
        {
            var bytes = new byte[MaxPosterBytes + 1];
            var length = await process.StandardOutput.BaseStream.ReadAtLeastAsync(bytes, bytes.Length, false, cancellationToken);
            if (length is < 4 or > MaxPosterBytes || bytes[0] != 0xff || bytes[1] != 0xd8 ||
                bytes[length - 2] != 0xff || bytes[length - 1] != 0xd9) throw new InvalidDataException("Invalid video poster");
            await process.WaitForExitAsync(cancellationToken);
            if (process.ExitCode != 0) throw new InvalidDataException("Video decoder failed");
            return new MemoryStream(bytes, 0, length, writable: false);
        }
        finally
        {
            if (!process.HasExited)
            {
                try { process.Kill(entireProcessTree: true); }
                catch (InvalidOperationException) when (process.HasExited) { }
                await process.WaitForExitAsync();
            }
            await errors;
        }
    }

    public void Dispose()
    {
        _input = null;
        _loopback?.Dispose();
        _decoder.Dispose();
        _failures.Dispose();
    }
}
