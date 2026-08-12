using IMApp.Domain.Entities;
using IMApp.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace IMApp.Infrastructure.Data;

public class IMAppDbContext : DbContext
{
    public IMAppDbContext(DbContextOptions<IMAppDbContext> options) : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<Contact> Contacts => Set<Contact>();
    public DbSet<FriendRequest> FriendRequests => Set<FriendRequest>();
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<ConversationMember> ConversationMembers => Set<ConversationMember>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<UserConversationSummary> UserConversationSummaries => Set<UserConversationSummary>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        var phoneNumberConverter = new ValueConverter<PhoneNumber?, string?>(
            value => value == null ? null : value.Value,
            value => string.IsNullOrWhiteSpace(value) ? null : PhoneNumber.Create(value));

        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("Users");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Username).HasMaxLength(50).IsRequired();
            entity.Property(x => x.PasswordHash).HasMaxLength(256).IsRequired();
            entity.Property(x => x.Salt).HasMaxLength(128).IsRequired();
            entity.Property(x => x.Nickname).HasMaxLength(100);
            entity.Property(x => x.Avatar).HasColumnType("TEXT");
            entity.Property(x => x.Email).HasMaxLength(100);
            entity.Property(x => x.PhoneNumber).HasConversion(phoneNumberConverter).HasMaxLength(20);

            entity.HasIndex(x => x.Username).IsUnique();
            entity.HasIndex(x => x.Email);
            entity.HasIndex(x => x.Status);
            entity.HasIndex(x => x.PhoneNumber).IsUnique();
        });

        modelBuilder.Entity<Contact>(entity =>
        {
            entity.ToTable("Contacts");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Alias).HasMaxLength(100);
            entity.Property(x => x.ExtraInfo).HasMaxLength(500);

            entity.HasIndex(x => new { x.UserId, x.ContactUserId }).IsUnique();
            entity.HasIndex(x => new { x.UserId, x.IsDeleted, x.IsBlocked });

            entity.HasOne(x => x.User)
                .WithMany(x => x.Contacts)
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne(x => x.ContactUser)
                .WithMany(x => x.ContactOf)
                .HasForeignKey(x => x.ContactUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<FriendRequest>(entity =>
        {
            entity.ToTable("FriendRequests");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Message).HasMaxLength(300);
            entity.Property(x => x.RemarkAlias).HasMaxLength(100);

            entity.HasIndex(x => new { x.SenderId, x.ReceiverId, x.Status });
            entity.HasIndex(x => new { x.ReceiverId, x.Status, x.CreatedAt });

            entity.HasOne(x => x.Sender)
                .WithMany(x => x.SentFriendRequests)
                .HasForeignKey(x => x.SenderId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne(x => x.Receiver)
                .WithMany(x => x.ReceivedFriendRequests)
                .HasForeignKey(x => x.ReceiverId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Conversation>(entity =>
        {
            entity.ToTable("Conversations");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Title).HasMaxLength(200);
            entity.Property(x => x.Avatar).HasMaxLength(500);

            entity.HasIndex(x => new { x.Type, x.IsDeleted });
            entity.HasIndex(x => x.CreatorId);
            entity.HasIndex(x => new { x.IsDeleted, x.LastMessageAt });
        });

        modelBuilder.Entity<ConversationMember>(entity =>
        {
            entity.ToTable("ConversationMembers");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.NicknameInGroup).HasMaxLength(100);

            entity.HasIndex(x => new { x.ConversationId, x.UserId }).IsUnique();
            entity.HasIndex(x => new { x.UserId, x.IsDeleted, x.LastReadSequence });
            entity.HasIndex(x => new { x.ConversationId, x.IsDeleted, x.Role });
            entity.HasIndex(x => new { x.ConversationId, x.IsDeleted, x.LastReadSequence });

            entity.HasOne(x => x.Conversation)
                .WithMany(x => x.Members)
                .HasForeignKey(x => x.ConversationId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.User)
                .WithMany(x => x.ConversationMembers)
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne(x => x.Inviter)
                .WithMany()
                .HasForeignKey(x => x.InviterId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Message>(entity =>
        {
            entity.ToTable("Messages");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Content).HasMaxLength(4000).IsRequired();
            entity.Property(x => x.ExtraData).HasMaxLength(4000);

            entity.HasIndex(x => new { x.ConversationId, x.Sequence }).IsUnique();
            entity.HasIndex(x => new { x.ConversationId, x.IsDeleted, x.Sequence });
            entity.HasIndex(x => new { x.ConversationId, x.IsDeleted, x.CreatedAt });
            entity.HasIndex(x => new { x.SenderId, x.CreatedAt });

            entity.HasOne(x => x.Conversation)
                .WithMany(x => x.Messages)
                .HasForeignKey(x => x.ConversationId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.Sender)
                .WithMany(x => x.Messages)
                .HasForeignKey(x => x.SenderId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne(x => x.ReplyToMessage)
                .WithMany()
                .HasForeignKey(x => x.ReplyToMessageId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<UserConversationSummary>(entity =>
        {
            entity.ToTable("UserConversationSummaries");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.ConversationTitle).HasMaxLength(200);
            entity.Property(x => x.ConversationAvatar).HasMaxLength(500);
            entity.Property(x => x.LastMessageContent).HasMaxLength(500);

            entity.HasIndex(x => new { x.UserId, x.ConversationId }).IsUnique();
            entity.HasIndex(x => new { x.UserId, x.IsDeleted, x.IsPinned, x.LastMessageTime });
            entity.HasIndex(x => new { x.UserId, x.IsDeleted, x.UnreadCount, x.LastMessageTime });
            entity.HasIndex(x => new { x.UserId, x.LastReadSequence, x.LastMessageSequence });

            entity.HasOne(x => x.User)
                .WithMany(x => x.ConversationSummaries)
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.Conversation)
                .WithMany(x => x.UserSummaries)
                .HasForeignKey(x => x.ConversationId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.LastMessage)
                .WithMany()
                .HasForeignKey(x => x.LastMessageId)
                .OnDelete(DeleteBehavior.Restrict);
        });
    }
}
