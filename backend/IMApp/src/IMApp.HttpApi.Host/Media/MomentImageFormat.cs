using System.Buffers.Binary;
using IMApp.Domain.Exceptions;

namespace IMApp.HttpApi.Host.Media;

internal static class MomentImageFormat
{
    public static (int Width, int Height) ReadSize(ReadOnlySpan<byte> bytes)
    {
        uint width = 0, height = 0;
        if (bytes.Length >= 24 && bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }))
        {
            width = BinaryPrimitives.ReadUInt32BigEndian(bytes[16..]); height = BinaryPrimitives.ReadUInt32BigEndian(bytes[20..]);
        }
        else if (bytes.Length >= 10 && (bytes[..6].SequenceEqual("GIF87a"u8) || bytes[..6].SequenceEqual("GIF89a"u8)))
        {
            width = BinaryPrimitives.ReadUInt16LittleEndian(bytes[6..]); height = BinaryPrimitives.ReadUInt16LittleEndian(bytes[8..]);
        }
        else if (bytes.Length >= 30 && bytes[..4].SequenceEqual("RIFF"u8) && bytes.Slice(8, 4).SequenceEqual("WEBP"u8))
        {
            if (bytes.Slice(12, 4).SequenceEqual("VP8X"u8))
            {
                width = 1u + bytes[24] + ((uint)bytes[25] << 8) + ((uint)bytes[26] << 16);
                height = 1u + bytes[27] + ((uint)bytes[28] << 8) + ((uint)bytes[29] << 16);
            }
            else if (bytes.Slice(12, 4).SequenceEqual("VP8L"u8) && bytes[20] == 0x2f)
            {
                var packed = BinaryPrimitives.ReadUInt32LittleEndian(bytes[21..]); width = (packed & 0x3fff) + 1; height = ((packed >> 14) & 0x3fff) + 1;
            }
            else if (bytes.Slice(12, 4).SequenceEqual("VP8 "u8))
            {
                width = (uint)(BinaryPrimitives.ReadUInt16LittleEndian(bytes[26..]) & 0x3fff); height = (uint)(BinaryPrimitives.ReadUInt16LittleEndian(bytes[28..]) & 0x3fff);
            }
        }
        else if (bytes.Length > 4 && bytes[0] == 0xff && bytes[1] == 0xd8)
        {
            var offset = 2;
            while (offset < bytes.Length - 4)
            {
                if (bytes[offset++] != 0xff) break;
                while (offset < bytes.Length && bytes[offset] == 0xff) offset++;
                if (offset >= bytes.Length - 2) break;
                var marker = bytes[offset++]; if (marker is 0xda or 0xd9) break;
                var length = BinaryPrimitives.ReadUInt16BigEndian(bytes[offset..]);
                if (length < 2 || offset + length > bytes.Length) break;
                if (length >= 7 && marker is 0xc0 or 0xc1 or 0xc2 or 0xc3 or 0xc5 or 0xc6 or 0xc7 or 0xc9 or 0xca or 0xcb or 0xcd or 0xce or 0xcf)
                {
                    height = BinaryPrimitives.ReadUInt16BigEndian(bytes[(offset + 3)..]); width = BinaryPrimitives.ReadUInt16BigEndian(bytes[(offset + 5)..]); break;
                }
                offset += length;
            }
        }
        return DimensionsValid(width, height) ? ((int)width, (int)height) : (0, 0);
    }

    public static string Validate(string fileName, string contentType, ReadOnlySpan<byte> bytes)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        var valid = extension switch
        {
            ".jpg" or ".jpeg" => contentType.Equals("image/jpeg", StringComparison.OrdinalIgnoreCase) && IsJpeg(bytes),
            ".png" => contentType.Equals("image/png", StringComparison.OrdinalIgnoreCase) && IsPng(bytes),
            ".gif" => contentType.Equals("image/gif", StringComparison.OrdinalIgnoreCase) && IsGif(bytes),
            ".webp" => contentType.Equals("image/webp", StringComparison.OrdinalIgnoreCase) && IsWebP(bytes),
            _ => false
        };
        if (!valid)
        {
            throw new ValidationException("请选择格式有效的 JPG、PNG、GIF 或 WebP 图片");
        }
        return extension == ".jpeg" ? ".jpg" : extension;
    }

    public static string ContentType(string extension) => extension.ToLowerInvariant() switch
    {
        ".jpg" or ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        _ => throw new InvalidDataException("朋友圈图片格式无效")
    };

    private static bool DimensionsValid(uint width, uint height) =>
        width is > 0 and <= 12000 && height is > 0 and <= 12000 && (ulong)width * height <= 40_000_000;

    private static bool IsPng(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 45 || !bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ||
            !bytes.Slice(8, 8).SequenceEqual(new byte[] { 0, 0, 0, 13, 73, 72, 68, 82 }) ||
            !DimensionsValid(BinaryPrimitives.ReadUInt32BigEndian(bytes[16..]), BinaryPrimitives.ReadUInt32BigEndian(bytes[20..])))
        {
            return false;
        }
        var offset = 8;
        var hasData = false;
        while (offset <= bytes.Length - 12)
        {
            var length = BinaryPrimitives.ReadUInt32BigEndian(bytes[offset..]);
            if (length > bytes.Length - offset - 12)
            {
                return false;
            }
            var type = bytes.Slice(offset + 4, 4);
            hasData |= type.SequenceEqual("IDAT"u8) && length > 0;
            offset += (int)length + 12;
            if (type.SequenceEqual("IEND"u8))
            {
                return length == 0 && offset == bytes.Length && hasData;
            }
        }
        return false;
    }

    private static bool IsJpeg(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 20 || bytes[0] != 0xff || bytes[1] != 0xd8 || bytes[^2] != 0xff || bytes[^1] != 0xd9)
        {
            return false;
        }
        var offset = 2;
        var hasDimensions = false;
        while (offset < bytes.Length - 2)
        {
            if (bytes[offset++] != 0xff)
            {
                return false;
            }
            while (offset < bytes.Length && bytes[offset] == 0xff)
            {
                offset++;
            }
            if (offset >= bytes.Length)
            {
                return false;
            }
            var marker = bytes[offset++];
            if (marker == 0xda)
            {
                return hasDimensions && offset + 2 < bytes.Length;
            }
            if (marker is 0x01 or >= 0xd0 and <= 0xd7)
            {
                continue;
            }
            if (offset + 2 > bytes.Length)
            {
                return false;
            }
            var length = BinaryPrimitives.ReadUInt16BigEndian(bytes[offset..]);
            if (length < 2 || offset + length > bytes.Length)
            {
                return false;
            }
            if (marker is >= 0xc0 and <= 0xcf && marker is not (0xc4 or 0xc8 or 0xcc))
            {
                if (length < 8 || !DimensionsValid(BinaryPrimitives.ReadUInt16BigEndian(bytes[(offset + 5)..]),
                    BinaryPrimitives.ReadUInt16BigEndian(bytes[(offset + 3)..])))
                {
                    return false;
                }
                hasDimensions = true;
            }
            offset += length;
        }
        return false;
    }

    private static bool IsGif(ReadOnlySpan<byte> bytes) =>
        bytes.Length >= 14 && (bytes[..6].SequenceEqual("GIF87a"u8) || bytes[..6].SequenceEqual("GIF89a"u8)) &&
        bytes[^1] == 0x3b && DimensionsValid(BinaryPrimitives.ReadUInt16LittleEndian(bytes[6..]),
            BinaryPrimitives.ReadUInt16LittleEndian(bytes[8..]));

    private static bool IsWebP(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 30 || !bytes[..4].SequenceEqual("RIFF"u8) || !bytes.Slice(8, 4).SequenceEqual("WEBP"u8) ||
            BinaryPrimitives.ReadUInt32LittleEndian(bytes[4..]) != bytes.Length - 8)
        {
            return false;
        }
        var chunkType = bytes.Slice(12, 4);
        var length = BinaryPrimitives.ReadUInt32LittleEndian(bytes[16..]);
        if (length > bytes.Length - 20)
        {
            return false;
        }
        if (chunkType.SequenceEqual("VP8X"u8) && length >= 10)
        {
            var width = (uint)(bytes[24] | bytes[25] << 8 | bytes[26] << 16) + 1;
            var height = (uint)(bytes[27] | bytes[28] << 8 | bytes[29] << 16) + 1;
            return DimensionsValid(width, height);
        }
        if (chunkType.SequenceEqual("VP8L"u8) && length >= 5 && bytes[20] == 0x2f)
        {
            var bits = BinaryPrimitives.ReadUInt32LittleEndian(bytes[21..]);
            return DimensionsValid((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
        }
        if (chunkType.SequenceEqual("VP8 "u8) && length >= 10 && bytes.Slice(23, 3).SequenceEqual(new byte[] { 0x9d, 0x01, 0x2a }))
        {
            return DimensionsValid((uint)(BinaryPrimitives.ReadUInt16LittleEndian(bytes[26..]) & 0x3fff),
                (uint)(BinaryPrimitives.ReadUInt16LittleEndian(bytes[28..]) & 0x3fff));
        }
        return false;
    }
}
