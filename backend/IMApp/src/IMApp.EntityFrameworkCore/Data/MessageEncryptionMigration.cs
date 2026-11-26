using System.Data.Common;
using IMApp.EntityFrameworkCore.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace IMApp.EntityFrameworkCore.Data;

public static class MessageEncryptionMigration
{
    public static async Task RunAsync(
        IMAppDbContext db, MessageContentProtector protector, CancellationToken cancellationToken = default)
    {
        var sqlite = db.Database.IsSqlite();
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var connection = db.Database.GetDbConnection();
        var dbTransaction = transaction.GetDbTransaction();

        await using var command = connection.CreateCommand();
        command.Transaction = dbTransaction;
        command.CommandText = sqlite
            ? "CREATE TABLE IF NOT EXISTS IMMessageEncryption (Id INTEGER PRIMARY KEY, KeyCheck TEXT NOT NULL)"
            : """
              IF OBJECT_ID(N'IMMessageEncryption', N'U') IS NULL
              CREATE TABLE IMMessageEncryption (Id INT PRIMARY KEY, KeyCheck NVARCHAR(MAX) NOT NULL)
              """;
        await command.ExecuteNonQueryAsync(cancellationToken);

        command.CommandText = "SELECT KeyCheck FROM IMMessageEncryption WHERE Id = 1";
        if (await command.ExecuteScalarAsync(cancellationToken) is string keyCheck)
        {
            if (protector.Unprotect(keyCheck, "schema") != "IMMessageEncryption:v1")
            {
                throw new InvalidOperationException("聊天密文校验失败");
            }
            await transaction.CommitAsync(cancellationToken);
            return;
        }

        if (sqlite)
        {
            command.CommandText = "PRAGMA secure_delete = ON";
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        else
        {
            command.CommandText = """
                ALTER TABLE Messages ALTER COLUMN Content NVARCHAR(MAX) NOT NULL;
                ALTER TABLE Messages ALTER COLUMN ExtraData NVARCHAR(MAX) NULL;
                ALTER TABLE UserConversationSummaries ALTER COLUMN LastMessageContent NVARCHAR(MAX) NULL;
                """;
            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        await EncryptFieldAsync(command, sqlite, protector, "Messages", "Content", cancellationToken);
        await EncryptFieldAsync(command, sqlite, protector, "Messages", "ExtraData", cancellationToken);
        await EncryptFieldAsync(command, sqlite, protector, "UserConversationSummaries", "LastMessageContent", cancellationToken);

        command.CommandText = "INSERT INTO IMMessageEncryption (Id, KeyCheck) VALUES (1, @check)";
        AddParameter(command, "@check", protector.Protect("IMMessageEncryption:v1", "schema"));
        await command.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    private static async Task EncryptFieldAsync(DbCommand command, bool sqlite, MessageContentProtector protector,
        string table, string column, CancellationToken cancellationToken)
    {
        const int batchSize = 256;
        object? cursor = null;
        var purpose = $"{table}.{column}";

        // Table and column names come from the migration above. Values are always parameters.
        while (true)
        {
            command.Parameters.Clear();
            var limitPrefix = sqlite ? "" : $"TOP ({batchSize}) ";
            var limitSuffix = sqlite ? $" LIMIT {batchSize}" : "";
            var cursorClause = cursor == null ? "" : " AND Id > @cursor";
            command.CommandText = $"SELECT {limitPrefix}Id, {column} FROM {table} WHERE {column} IS NOT NULL{cursorClause} ORDER BY Id{limitSuffix}";
            if (cursor != null)
            {
                AddParameter(command, "@cursor", cursor);
            }

            var batch = new List<(object Id, string Ciphertext)>(batchSize);
            await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
            {
                while (await reader.ReadAsync(cancellationToken))
                {
                    batch.Add((reader.GetValue(0), protector.Protect(reader.GetString(1), purpose)));
                }
            }

            if (batch.Count == 0)
            {
                return;
            }

            command.Parameters.Clear();
            command.CommandText = $"UPDATE {table} SET {column} = @ciphertext WHERE Id = @id";
            var id = AddParameter(command, "@id", batch[0].Id);
            var ciphertext = AddParameter(command, "@ciphertext", batch[0].Ciphertext);
            foreach (var item in batch)
            {
                id.Value = item.Id;
                ciphertext.Value = item.Ciphertext;
                await command.ExecuteNonQueryAsync(cancellationToken);
            }

            cursor = batch[^1].Id;
        }
    }

    private static DbParameter AddParameter(DbCommand command, string name, object value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value;
        command.Parameters.Add(parameter);
        return parameter;
    }
}
