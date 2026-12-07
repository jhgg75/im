using IMApp.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Data;

public static class ChatRetentionMigration
{
    public static async Task RunAsync(IMAppDbContext db, CancellationToken cancellationToken)
    {
        if (db.Database.IsSqlite())
        {
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TABLE IF NOT EXISTS ChatRetentionPolicies (
                    Id TEXT NOT NULL PRIMARY KEY, Enabled INTEGER NOT NULL, RetentionDays INTEGER NOT NULL,
                    BatchSize INTEGER NOT NULL, BatchDelayMilliseconds INTEGER NOT NULL, Revision TEXT NOT NULL,
                    NextRunAtUtc TEXT NOT NULL, PurgedBeforeUtc TEXT NULL, RunId TEXT NULL, LeaseUntilUtc TEXT NULL,
                    LastStartedAtUtc TEXT NULL, LastFinishedAtUtc TEXT NULL, DeletedMessageCount INTEGER NOT NULL,
                    CompletedBatchCount INTEGER NOT NULL, LastError TEXT NULL);
                CREATE INDEX IF NOT EXISTS IX_Messages_CreatedAt_Id ON Messages (CreatedAt, Id);
                """, cancellationToken);
        }
        else if (db.Database.IsSqlServer())
        {
            await db.Database.ExecuteSqlRawAsync("""
                IF OBJECT_ID(N'ChatRetentionPolicies', N'U') IS NULL
                CREATE TABLE ChatRetentionPolicies (
                    Id uniqueidentifier NOT NULL PRIMARY KEY, Enabled bit NOT NULL, RetentionDays int NOT NULL,
                    BatchSize int NOT NULL, BatchDelayMilliseconds int NOT NULL, Revision uniqueidentifier NOT NULL,
                    NextRunAtUtc datetime2 NOT NULL, PurgedBeforeUtc datetime2 NULL, RunId uniqueidentifier NULL, LeaseUntilUtc datetime2 NULL,
                    LastStartedAtUtc datetime2 NULL, LastFinishedAtUtc datetime2 NULL, DeletedMessageCount bigint NOT NULL,
                    CompletedBatchCount int NOT NULL, LastError nvarchar(500) NULL);
                IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Messages_CreatedAt_Id' AND object_id = OBJECT_ID('Messages'))
                CREATE INDEX IX_Messages_CreatedAt_Id ON Messages (CreatedAt, Id);
                """, cancellationToken);
        }
        if (!await db.ChatRetentionPolicies.AnyAsync(cancellationToken))
        {
            db.ChatRetentionPolicies.Add(ChatRetentionPolicy.Create(DateTime.UtcNow));
            await db.SaveChangesAsync(cancellationToken);
        }
    }
}
