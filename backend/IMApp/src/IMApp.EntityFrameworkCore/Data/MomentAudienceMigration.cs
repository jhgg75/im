using Microsoft.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Data;

public static class MomentAudienceMigration
{
    public static async Task RunAsync(IMAppDbContext db, CancellationToken cancellationToken)
    {
        if (db.Database.IsSqlite())
        {
            var connection = db.Database.GetDbConnection();
            var shouldClose = connection.State != System.Data.ConnectionState.Open;
            if (shouldClose)
            {
                await connection.OpenAsync(cancellationToken);
            }
            try
            {
                await using var check = connection.CreateCommand();
                check.CommandText = "SELECT COUNT(*) FROM pragma_table_info('Moments') WHERE name = 'Visibility';";
                if (Convert.ToInt32(await check.ExecuteScalarAsync(cancellationToken)) == 0)
                {
                    await db.Database.ExecuteSqlRawAsync("ALTER TABLE Moments ADD Visibility INTEGER NOT NULL DEFAULT 0;", cancellationToken);
                }
                await db.Database.ExecuteSqlRawAsync("""
                    CREATE TABLE IF NOT EXISTS MomentRecipients (
                        Id TEXT NOT NULL PRIMARY KEY, MomentId TEXT NOT NULL, UserId TEXT NOT NULL, IsMention INTEGER NOT NULL,
                        CONSTRAINT FK_MomentRecipients_Moments_MomentId FOREIGN KEY (MomentId) REFERENCES Moments (Id) ON DELETE CASCADE);
                    CREATE UNIQUE INDEX IF NOT EXISTS IX_MomentRecipients_MomentId_UserId_IsMention ON MomentRecipients (MomentId, UserId, IsMention);
                    """, cancellationToken);
            }
            finally
            {
                if (shouldClose)
                {
                    await connection.CloseAsync();
                }
            }
        }
        else if (db.Database.IsSqlServer())
        {
            await db.Database.ExecuteSqlRawAsync("""
                IF COL_LENGTH(N'Moments', N'Visibility') IS NULL
                    ALTER TABLE [Moments] ADD [Visibility] int NOT NULL CONSTRAINT DF_Moments_Visibility DEFAULT 0;
                IF OBJECT_ID(N'MomentRecipients', N'U') IS NULL
                BEGIN
                    CREATE TABLE MomentRecipients (
                        Id uniqueidentifier NOT NULL PRIMARY KEY, MomentId uniqueidentifier NOT NULL, UserId uniqueidentifier NOT NULL, IsMention bit NOT NULL,
                        CONSTRAINT FK_MomentRecipients_Moments_MomentId FOREIGN KEY (MomentId) REFERENCES Moments (Id) ON DELETE CASCADE);
                END
                IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_MomentRecipients_MomentId_UserId_IsMention' AND object_id = OBJECT_ID(N'MomentRecipients'))
                    CREATE UNIQUE INDEX IX_MomentRecipients_MomentId_UserId_IsMention ON MomentRecipients (MomentId, UserId, IsMention);
                """, cancellationToken);
        }
    }
}
