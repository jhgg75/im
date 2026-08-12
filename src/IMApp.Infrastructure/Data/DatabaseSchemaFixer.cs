using Microsoft.EntityFrameworkCore;

namespace IMApp.Infrastructure.Data;

public static class DatabaseSchemaFixer
{
    public static async Task EnsureCompatibilityAsync(IMAppDbContext dbContext, CancellationToken cancellationToken = default)
    {
        if (!dbContext.Database.IsSqlite())
        {
            return;
        }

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
}
