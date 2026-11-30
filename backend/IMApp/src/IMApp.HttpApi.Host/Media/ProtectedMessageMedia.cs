using IMApp.Application.DTOs.Responses;
using IMApp.Domain.Exceptions;
using IMApp.Domain.Repositories;
using IMApp.HttpApi.Media;
using Volo.Abp.Uow;

namespace IMApp.HttpApi.Host.Media;

public sealed class ProtectedMessageMedia(
    IChatWireProtection wire,
    IMessageMediaStore storage,
    IMessageRepository messages,
    IUnitOfWorkManager units) : IProtectedMessageMedia
{
    private const string FilePrefix = "file1.";
    private const string MessagePrefix = "media1.";
    private static readonly TimeSpan LinkLifetime = TimeSpan.FromMinutes(30);

    public string CreateUploadReference(string category, string name, string? downloadName = null) =>
        FilePrefix + wire.ProtectReference("message-file", new MediaFile(category, name, downloadName));

    public async Task<string> ResolveSendReferenceAsync(Guid userId, int type, string reference, CancellationToken cancellationToken)
    {
        var category = CategoryFor(type);
        if (category is null)
        {
            return reference;
        }
        var asset = ReadFile(reference);
        if (asset is null || !asset.Name.StartsWith(userId.ToString("N") + "_", StringComparison.OrdinalIgnoreCase))
        {
            var source = ReadSource(reference, userId);
            asset = source is null ? null : await ResolveSourceAsync(source, cancellationToken);
        }
        if (asset is null || asset.Category != category)
        {
            throw new ValidationException("附件不可用，请重新选择文件");
        }
        return CreateUploadReference(asset.Category, asset.Name, asset.DownloadName);
    }

    public MessageResponse Project(Guid viewer, MessageResponse message)
    {
        if (message.RecalledAt.HasValue)
        {
            return message with { Content = "", ExtraData = null, ReplyToMessage = null };
        }
        if (CategoryFor(message.Type) is null)
        {
            return message;
        }
        var source = new MediaSource(viewer, message.ConversationId, message.Id);
        var asset = ReadStoredFile(message.Content);
        if (asset is null)
        {
            return message with { Content = "" };
        }
        var link = CreateLink(source);
        return message with { Content = link.Url, MediaExpiresAt = link.ExpiresAt, MediaReference = ProtectSource(source) };
    }

    public OfflineMessageResponse Project(Guid viewer, OfflineMessageResponse message)
    {
        if (CategoryFor(message.Type) is null)
        {
            return message;
        }
        var source = new MediaSource(viewer, message.ConversationId, message.MessageId);
        var asset = ReadStoredFile(message.Content);
        if (asset is null)
        {
            return message with { Content = "" };
        }
        var link = CreateLink(source);
        return message with { Content = link.Url, MediaExpiresAt = link.ExpiresAt, MediaReference = ProtectSource(source) };
    }

    public async Task<MessageMediaLink> RenewAsync(Guid viewer, string reference, CancellationToken cancellationToken)
    {
        var source = ReadSource(reference, viewer);
        if (source is null || await ResolveSourceAsync(source, cancellationToken) is null)
        {
            throw new NotFoundException("附件已撤回或不可用");
        }
        return CreateLink(source);
    }

    public async Task<MessageMediaDownload?> OpenAsync(string ticket, CancellationToken cancellationToken)
    {
        var payload = wire.ReadReference<MediaTicket>("message-download", ticket);
        if (payload is null || payload.ExpiresAt <= DateTime.UtcNow)
        {
            return null;
        }

        if (await ResolveSourceAsync(payload.Source, cancellationToken) is not { } asset ||
            storage.Open(asset.Category, asset.Name) is not { } stream)
        {
            return null;
        }
        return new MessageMediaDownload(stream, asset.Category, asset.Name, asset.DownloadName);
    }

    private async Task<MediaFile?> ResolveSourceAsync(MediaSource source, CancellationToken cancellationToken)
    {
        using var unit = units.Begin(requiresNew: false, isTransactional: false);
        var message = await messages.GetMediaSourceAsync(
            source.Viewer, source.ConversationId, source.MessageId, DateTime.UtcNow, cancellationToken);
        await unit.CompleteAsync(cancellationToken);
        return message is not null && CategoryFor(message.Type) is not null
            ? ReadStoredFile(message.Content)
            : null;
    }

    private MessageMediaLink CreateLink(MediaSource source)
    {
        var expiresAt = DateTime.UtcNow.Add(LinkLifetime);
        var ticket = wire.ProtectReference("message-download", new MediaTicket(source, expiresAt));
        return new MessageMediaLink("/api/messages/media/" + ticket, expiresAt);
    }

    private string ProtectSource(MediaSource source) =>
        MessagePrefix + wire.ProtectReference("message-source", source);

    private MediaSource? ReadSource(string? reference, Guid viewer) =>
        reference?.StartsWith(MessagePrefix, StringComparison.Ordinal) == true &&
        wire.ReadReference<MediaSource>("message-source", reference[MessagePrefix.Length..]) is { } source &&
        source.Viewer == viewer ? source : null;

    private MediaFile? ReadFile(string? reference) =>
        reference?.StartsWith(FilePrefix, StringComparison.Ordinal) == true &&
        wire.ReadReference<MediaFile>("message-file", reference[FilePrefix.Length..]) is { } asset &&
        MessageMediaName.IsValid(asset.Category, asset.Name) ? asset : null;

    private MediaFile? ReadStoredFile(string reference)
    {
        if (ReadFile(reference) is { } file)
        {
            return file;
        }
        var path = Uri.TryCreate(reference, UriKind.Absolute, out var url) && url.Scheme is "http" or "https"
            ? url.AbsolutePath
            : reference;
        var parts = path.Split('/');
        return parts is ["", "uploads", "messages", var category, var name] && MessageMediaName.IsValid(category, name)
            ? new MediaFile(category, name)
            : null;
    }

    private static string? CategoryFor(int type) => type switch { 2 => "images", 3 => "files", 4 => "audios", 5 => "videos", _ => null };

    private sealed record MediaFile(string Category, string Name, string? DownloadName = null);
    private sealed record MediaSource(Guid Viewer, Guid ConversationId, Guid MessageId);
    private sealed record MediaTicket(MediaSource Source, DateTime ExpiresAt);
}
