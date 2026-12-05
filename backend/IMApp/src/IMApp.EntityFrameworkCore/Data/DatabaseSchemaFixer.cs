using Microsoft.EntityFrameworkCore;

namespace IMApp.EntityFrameworkCore.Data;

public static class DatabaseSchemaFixer
{
    public static async Task EnsureCompatibilityAsync(IMAppDbContext dbContext, CancellationToken cancellationToken = default)
    {
        if (dbContext.Database.IsSqlite())
        {
            await dbContext.Database.ExecuteSqlRawAsync("""
                CREATE TABLE IF NOT EXISTS UserFeedback (
                    Id TEXT NOT NULL PRIMARY KEY, UserId TEXT NOT NULL, RequestId TEXT NOT NULL, Content TEXT NOT NULL,
                    ClientVersion TEXT NOT NULL, Status INTEGER NOT NULL, AdminNote TEXT NOT NULL, CreatedAt TEXT NOT NULL,
                    UpdatedAt TEXT NULL, HandledBy TEXT NULL, Revision TEXT NOT NULL);
                CREATE UNIQUE INDEX IF NOT EXISTS IX_UserFeedback_UserId_RequestId ON UserFeedback (UserId, RequestId);
                CREATE INDEX IF NOT EXISTS IX_UserFeedback_Status_CreatedAt ON UserFeedback (Status, CreatedAt);
                CREATE TABLE IF NOT EXISTS SystemAnnouncements (
                    Id TEXT NOT NULL PRIMARY KEY, Title TEXT NOT NULL, Content TEXT NOT NULL, IsPublished INTEGER NOT NULL,
                    CreatedAt TEXT NOT NULL, UpdatedAt TEXT NOT NULL, PublishedAt TEXT NULL, Revision TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS IX_SystemAnnouncements_IsPublished_UpdatedAt ON SystemAnnouncements (IsPublished, UpdatedAt);
                """, cancellationToken);
        }
        if (dbContext.Database.IsSqlServer())
        {
            await dbContext.Database.ExecuteSqlRawAsync("""
                IF OBJECT_ID(N'UserFeedback', N'U') IS NULL
                BEGIN
                    CREATE TABLE UserFeedback (
                        Id uniqueidentifier NOT NULL PRIMARY KEY, UserId uniqueidentifier NOT NULL, RequestId nvarchar(64) NOT NULL,
                        Content nvarchar(max) NOT NULL, ClientVersion nvarchar(32) NOT NULL, Status int NOT NULL,
                        AdminNote nvarchar(max) NOT NULL, CreatedAt datetime2 NOT NULL, UpdatedAt datetime2 NULL,
                        HandledBy uniqueidentifier NULL, Revision uniqueidentifier NOT NULL);
                    CREATE UNIQUE INDEX IX_UserFeedback_UserId_RequestId ON UserFeedback (UserId, RequestId);
                    CREATE INDEX IX_UserFeedback_Status_CreatedAt ON UserFeedback (Status, CreatedAt);
                END
                IF OBJECT_ID(N'SystemAnnouncements', N'U') IS NULL
                BEGIN
                    CREATE TABLE SystemAnnouncements (
                        Id uniqueidentifier NOT NULL PRIMARY KEY, Title nvarchar(80) NOT NULL, Content nvarchar(2000) NOT NULL,
                        IsPublished bit NOT NULL, CreatedAt datetime2 NOT NULL, UpdatedAt datetime2 NOT NULL,
                        PublishedAt datetime2 NULL, Revision uniqueidentifier NOT NULL);
                    CREATE INDEX IX_SystemAnnouncements_IsPublished_UpdatedAt ON SystemAnnouncements (IsPublished, UpdatedAt);
                END
                IF COL_LENGTH(N'Users', N'SessionStamp') IS NULL ALTER TABLE [Users] ADD [SessionStamp] uniqueidentifier NULL;
                IF COL_LENGTH(N'Users', N'GitHubUserId') IS NULL ALTER TABLE [Users] ADD [GitHubUserId] bigint NULL;
                IF COL_LENGTH(N'Users', N'GiteeUserId') IS NULL ALTER TABLE [Users] ADD [GiteeUserId] bigint NULL;
                IF COL_LENGTH(N'Users', N'Country') IS NULL ALTER TABLE [Users] ADD [Country] nvarchar(64) NULL;
                IF COL_LENGTH(N'Users', N'Region') IS NULL ALTER TABLE [Users] ADD [Region] nvarchar(100) NULL;
                IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Users_GitHubUserId' AND object_id = OBJECT_ID(N'Users'))
                    EXEC(N'CREATE UNIQUE INDEX [IX_Users_GitHubUserId] ON [Users] ([GitHubUserId]) WHERE [GitHubUserId] IS NOT NULL;');
                IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Users_GiteeUserId' AND object_id = OBJECT_ID(N'Users'))
                    EXEC(N'CREATE UNIQUE INDEX [IX_Users_GiteeUserId] ON [Users] ([GiteeUserId]) WHERE [GiteeUserId] IS NOT NULL;');
                IF COL_LENGTH(N'Users', N'MomentsSeenThrough') IS NULL ALTER TABLE [Users] ADD [MomentsSeenThrough] datetime2 NULL;
                IF COL_LENGTH(N'Users', N'PcSessionId') IS NULL ALTER TABLE [Users] ADD [PcSessionId] uniqueidentifier NULL;
                IF COL_LENGTH(N'Users', N'MobileSessionId') IS NULL ALTER TABLE [Users] ADD [MobileSessionId] uniqueidentifier NULL;
                IF COL_LENGTH(N'Users', N'PermanentlySuspended') IS NULL ALTER TABLE [Users] ADD [PermanentlySuspended] bit NOT NULL DEFAULT 0;
                IF COL_LENGTH(N'Users', N'SuspendedUntil') IS NULL ALTER TABLE [Users] ADD [SuspendedUntil] datetime2 NULL;
                IF COL_LENGTH(N'Users', N'SuspensionReason') IS NULL ALTER TABLE [Users] ADD [SuspensionReason] nvarchar(200) NULL;
                IF COL_LENGTH(N'Conversations', N'IsGroupMuted') IS NULL ALTER TABLE [Conversations] ADD [IsGroupMuted] bit NOT NULL DEFAULT 0;
                IF COL_LENGTH(N'Conversations', N'IsAdministrativelyRestricted') IS NULL ALTER TABLE [Conversations] ADD [IsAdministrativelyRestricted] bit NOT NULL DEFAULT 0;
                IF COL_LENGTH(N'Conversations', N'AdministrativeRestrictionUntil') IS NULL ALTER TABLE [Conversations] ADD [AdministrativeRestrictionUntil] datetime2 NULL;
                IF COL_LENGTH(N'Conversations', N'AdministrativeRestrictionReason') IS NULL ALTER TABLE [Conversations] ADD [AdministrativeRestrictionReason] nvarchar(200) NULL;
                IF COL_LENGTH(N'Conversations', N'DissolvedByAdministratorId') IS NULL ALTER TABLE [Conversations] ADD [DissolvedByAdministratorId] uniqueidentifier NULL;
                IF COL_LENGTH(N'Conversations', N'Announcement') IS NULL ALTER TABLE [Conversations] ADD [Announcement] nvarchar(500) NULL;
                IF COL_LENGTH(N'ConversationMembers', N'IsSpeechRestricted') IS NULL ALTER TABLE [ConversationMembers] ADD [IsSpeechRestricted] bit NOT NULL DEFAULT 0;
                IF OBJECT_ID(N'MomentComments', N'U') IS NOT NULL AND COL_LENGTH(N'MomentComments', N'ReplyToCommentId') IS NULL
                    ALTER TABLE [MomentComments] ADD [ReplyToCommentId] uniqueidentifier NULL;
                IF OBJECT_ID(N'MomentComments', N'U') IS NOT NULL AND NOT EXISTS
                    (SELECT 1 FROM sys.indexes WHERE name = N'IX_MomentComments_ReplyToCommentId' AND object_id = OBJECT_ID(N'MomentComments'))
                    EXEC(N'CREATE INDEX [IX_MomentComments_ReplyToCommentId] ON [MomentComments] ([ReplyToCommentId]);');
                """, cancellationToken);
        }

        if (!dbContext.Database.IsSqlite())
        {
            return;
        }

        await AddColumnIfMissingAsync(dbContext, "Users", "SessionStamp", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "Country", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "Region", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "GitHubUserId", "INTEGER NULL", cancellationToken);
        await dbContext.Database.ExecuteSqlRawAsync("CREATE UNIQUE INDEX IF NOT EXISTS IX_Users_GitHubUserId ON Users (GitHubUserId) WHERE GitHubUserId IS NOT NULL;", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "GiteeUserId", "INTEGER NULL", cancellationToken);
        await dbContext.Database.ExecuteSqlRawAsync("CREATE UNIQUE INDEX IF NOT EXISTS IX_Users_GiteeUserId ON Users (GiteeUserId) WHERE GiteeUserId IS NOT NULL;", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "MomentsSeenThrough", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "PcSessionId", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "MobileSessionId", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "PermanentlySuspended", "INTEGER NOT NULL DEFAULT 0", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "SuspendedUntil", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Users", "SuspensionReason", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Conversations", "IsGroupMuted", "INTEGER NOT NULL DEFAULT 0", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Conversations", "IsAdministrativelyRestricted", "INTEGER NOT NULL DEFAULT 0", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Conversations", "AdministrativeRestrictionUntil", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Conversations", "AdministrativeRestrictionReason", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Conversations", "DissolvedByAdministratorId", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "Conversations", "Announcement", "TEXT NULL", cancellationToken);
        await AddColumnIfMissingAsync(dbContext, "ConversationMembers", "IsSpeechRestricted", "INTEGER NOT NULL DEFAULT 0", cancellationToken);

        await AddColumnIfMissingAsync(
            dbContext,
            "UserConversationSummaries",
            "IsDeleted",
            "INTEGER NOT NULL DEFAULT 0",
            cancellationToken);

        await AddColumnIfMissingAsync(
            dbContext,
            "UserConversationSummaries",
            "DeletedAt",
            "TEXT NULL",
            cancellationToken);

        await CreateTableIfMissingAsync(dbContext, "Moments", """
            CREATE TABLE Moments (
                Id TEXT NOT NULL CONSTRAINT PK_Moments PRIMARY KEY,
                UserId TEXT NOT NULL,
                Content TEXT NOT NULL,
                ImagesJson TEXT NULL,
                CreatedAt TEXT NOT NULL,
                UpdatedAt TEXT NULL,
                IsDeleted INTEGER NOT NULL DEFAULT 0,
                DeletedAt TEXT NULL,
                CONSTRAINT FK_Moments_Users_UserId FOREIGN KEY (UserId) REFERENCES Users (Id) ON DELETE CASCADE
            );
            """, cancellationToken);

        await CreateTableIfMissingAsync(dbContext, "MomentLikes", """
            CREATE TABLE MomentLikes (
                Id TEXT NOT NULL CONSTRAINT PK_MomentLikes PRIMARY KEY,
                MomentId TEXT NOT NULL,
                UserId TEXT NOT NULL,
                CreatedAt TEXT NOT NULL,
                CONSTRAINT FK_MomentLikes_Moments_MomentId FOREIGN KEY (MomentId) REFERENCES Moments (Id) ON DELETE CASCADE,
                CONSTRAINT FK_MomentLikes_Users_UserId FOREIGN KEY (UserId) REFERENCES Users (Id) ON DELETE CASCADE
            );
            """, cancellationToken);

        await CreateTableIfMissingAsync(dbContext, "MomentComments", """
            CREATE TABLE MomentComments (
                Id TEXT NOT NULL CONSTRAINT PK_MomentComments PRIMARY KEY,
                MomentId TEXT NOT NULL,
                UserId TEXT NOT NULL,
                Content TEXT NOT NULL,
                CreatedAt TEXT NOT NULL,
                CONSTRAINT FK_MomentComments_Moments_MomentId FOREIGN KEY (MomentId) REFERENCES Moments (Id) ON DELETE CASCADE,
                CONSTRAINT FK_MomentComments_Users_UserId FOREIGN KEY (UserId) REFERENCES Users (Id) ON DELETE CASCADE
            );
            """, cancellationToken);

        await CreateTableIfMissingAsync(dbContext, "MomentNotifications", """
            CREATE TABLE MomentNotifications (
                Id TEXT NOT NULL CONSTRAINT PK_MomentNotifications PRIMARY KEY,
                OwnerUserId TEXT NOT NULL,
                ActorUserId TEXT NOT NULL,
                MomentId TEXT NOT NULL,
                CommentId TEXT NULL,
                Type INTEGER NOT NULL,
                IsRead INTEGER NOT NULL DEFAULT 0,
                CreatedAt TEXT NOT NULL,
                ReadAt TEXT NULL,
                CONSTRAINT FK_MomentNotifications_Users_OwnerUserId FOREIGN KEY (OwnerUserId) REFERENCES Users (Id) ON DELETE CASCADE,
                CONSTRAINT FK_MomentNotifications_Users_ActorUserId FOREIGN KEY (ActorUserId) REFERENCES Users (Id) ON DELETE CASCADE,
                CONSTRAINT FK_MomentNotifications_Moments_MomentId FOREIGN KEY (MomentId) REFERENCES Moments (Id) ON DELETE CASCADE,
                CONSTRAINT FK_MomentNotifications_MomentComments_CommentId FOREIGN KEY (CommentId) REFERENCES MomentComments (Id) ON DELETE SET NULL
            );
            """, cancellationToken);

        await AddColumnIfMissingAsync(dbContext, "MomentComments", "ReplyToCommentId", "TEXT NULL", cancellationToken);
        await CreateIndexIfMissingAsync(dbContext, "IX_MomentComments_ReplyToCommentId", "CREATE INDEX IX_MomentComments_ReplyToCommentId ON MomentComments (ReplyToCommentId);", cancellationToken);

        await CreateIndexIfMissingAsync(dbContext, "IX_Moments_UserId_IsDeleted_CreatedAt", "CREATE INDEX IX_Moments_UserId_IsDeleted_CreatedAt ON Moments (UserId, IsDeleted, CreatedAt);", cancellationToken);
        await CreateIndexIfMissingAsync(dbContext, "IX_Moments_IsDeleted_CreatedAt", "CREATE INDEX IX_Moments_IsDeleted_CreatedAt ON Moments (IsDeleted, CreatedAt);", cancellationToken);
        await CreateIndexIfMissingAsync(dbContext, "IX_MomentLikes_MomentId_UserId", "CREATE UNIQUE INDEX IX_MomentLikes_MomentId_UserId ON MomentLikes (MomentId, UserId);", cancellationToken);
        await CreateIndexIfMissingAsync(dbContext, "IX_MomentComments_MomentId_CreatedAt", "CREATE INDEX IX_MomentComments_MomentId_CreatedAt ON MomentComments (MomentId, CreatedAt);", cancellationToken);
        await CreateIndexIfMissingAsync(dbContext, "IX_MomentNotifications_OwnerUserId_IsRead_CreatedAt", "CREATE INDEX IX_MomentNotifications_OwnerUserId_IsRead_CreatedAt ON MomentNotifications (OwnerUserId, IsRead, CreatedAt);", cancellationToken);
    }

    private static async Task AddColumnIfMissingAsync(
        IMAppDbContext dbContext,
        string tableName,
        string columnName,
        string columnDefinition,
        CancellationToken cancellationToken)
    {
        var connection = dbContext.Database.GetDbConnection();
        var shouldClose = connection.State != System.Data.ConnectionState.Open;
        if (shouldClose)
        {
            await connection.OpenAsync(cancellationToken);
        }

        try
        {
            await using var checkCommand = connection.CreateCommand();
            checkCommand.CommandText = $"PRAGMA table_info({tableName});";
            await using var reader = await checkCommand.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                if (string.Equals(reader.GetString(1), columnName, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }
            }

            await using var alterCommand = connection.CreateCommand();
            alterCommand.CommandText = $"ALTER TABLE {tableName} ADD COLUMN {columnName} {columnDefinition};";
            await alterCommand.ExecuteNonQueryAsync(cancellationToken);
        }
        finally
        {
            if (shouldClose)
            {
                await connection.CloseAsync();
            }
        }
    }

    private static async Task CreateTableIfMissingAsync(
        IMAppDbContext dbContext,
        string tableName,
        string createSql,
        CancellationToken cancellationToken)
    {
        var connection = dbContext.Database.GetDbConnection();
        var shouldClose = connection.State != System.Data.ConnectionState.Open;
        if (shouldClose)
        {
            await connection.OpenAsync(cancellationToken);
        }

        try
        {
            await using var checkCommand = connection.CreateCommand();
            checkCommand.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = $tableName;";
            var parameter = checkCommand.CreateParameter();
            parameter.ParameterName = "$tableName";
            parameter.Value = tableName;
            checkCommand.Parameters.Add(parameter);

            var exists = await checkCommand.ExecuteScalarAsync(cancellationToken);
            if (exists != null)
            {
                return;
            }

            await using var createCommand = connection.CreateCommand();
            createCommand.CommandText = createSql;
            await createCommand.ExecuteNonQueryAsync(cancellationToken);
        }
        finally
        {
            if (shouldClose)
            {
                await connection.CloseAsync();
            }
        }
    }

    private static async Task CreateIndexIfMissingAsync(
        IMAppDbContext dbContext,
        string indexName,
        string createSql,
        CancellationToken cancellationToken)
    {
        var connection = dbContext.Database.GetDbConnection();
        var shouldClose = connection.State != System.Data.ConnectionState.Open;
        if (shouldClose)
        {
            await connection.OpenAsync(cancellationToken);
        }

        try
        {
            await using var checkCommand = connection.CreateCommand();
            checkCommand.CommandText = "SELECT name FROM sqlite_master WHERE type = 'index' AND name = $indexName;";
            var parameter = checkCommand.CreateParameter();
            parameter.ParameterName = "$indexName";
            parameter.Value = indexName;
            checkCommand.Parameters.Add(parameter);

            var exists = await checkCommand.ExecuteScalarAsync(cancellationToken);
            if (exists != null)
            {
                return;
            }

            await using var createCommand = connection.CreateCommand();
            createCommand.CommandText = createSql;
            await createCommand.ExecuteNonQueryAsync(cancellationToken);
        }
        finally
        {
            if (shouldClose)
            {
                await connection.CloseAsync();
            }
        }
    }
}
