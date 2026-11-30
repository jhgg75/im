using Microsoft.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Data;

public static class DesktopReleaseMigration
{
    public static async Task RunAsync(IMAppDbContext db, CancellationToken cancellationToken)
    {
        if (db.Database.IsSqlite())
        {
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TABLE IF NOT EXISTS DesktopReleases (
                    Id TEXT NOT NULL PRIMARY KEY, Version TEXT NOT NULL, Major INTEGER NOT NULL, Minor INTEGER NOT NULL, Patch INTEGER NOT NULL,
                    Notes TEXT NOT NULL, CreatedAt TEXT NOT NULL, CreatedBy TEXT NOT NULL,
                    IsPublished INTEGER NOT NULL, WasPublished INTEGER NOT NULL, PublishedAt TEXT NULL,
                    InstallerSha512 TEXT NULL, InstallerSize INTEGER NOT NULL,
                    BlockmapSha512 TEXT NULL, BlockmapSize INTEGER NOT NULL, Revision TEXT NOT NULL);
                CREATE UNIQUE INDEX IF NOT EXISTS IX_DesktopReleases_Version ON DesktopReleases (Version);
                CREATE INDEX IF NOT EXISTS IX_DesktopReleases_IsPublished_Major_Minor_Patch ON DesktopReleases (IsPublished, Major, Minor, Patch);
                """, cancellationToken);
        }
        else if (db.Database.IsSqlServer())
        {
            await db.Database.ExecuteSqlRawAsync("""
                IF OBJECT_ID(N'DesktopReleases', N'U') IS NULL
                BEGIN
                    CREATE TABLE DesktopReleases (
                        Id uniqueidentifier NOT NULL PRIMARY KEY, Version nvarchar(32) NOT NULL,
                        Major int NOT NULL, Minor int NOT NULL, Patch int NOT NULL, Notes nvarchar(max) NOT NULL,
                        CreatedAt datetime2 NOT NULL, CreatedBy uniqueidentifier NOT NULL, IsPublished bit NOT NULL,
                        WasPublished bit NOT NULL, PublishedAt datetime2 NULL, InstallerSha512 nvarchar(88) NULL,
                        InstallerSize bigint NOT NULL, BlockmapSha512 nvarchar(88) NULL, BlockmapSize bigint NOT NULL,
                        Revision uniqueidentifier NOT NULL);
                    CREATE UNIQUE INDEX IX_DesktopReleases_Version ON DesktopReleases (Version);
                    CREATE INDEX IX_DesktopReleases_IsPublished_Major_Minor_Patch ON DesktopReleases (IsPublished, Major, Minor, Patch);
                END
                """, cancellationToken);
        }
    }
}
