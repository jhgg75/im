using Volo.Abp.EntityFrameworkCore;
using IMApp.Domain.Entities;
using IMApp.Domain.ValueObjects;
using IMApp.EntityFrameworkCore.Services;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Microsoft.EntityFrameworkCore.Metadata;

namespace IMApp.EntityFrameworkCore.Data;

public class IMAppDbContext : AbpDbContext<IMAppDbContext>
{
    private readonly MessageContentProtector _protector;

    public IMAppDbContext(DbContextOptions<IMAppDbContext> options, MessageContentProtector protector) : base(options)
    {
        _protector = protector;
    }

    internal string EncryptionKeyFingerprint => _protector.KeyFingerprint;

    private ValueConverter EncryptedMessageField(string purpose)
    {
        var protector = _protector;
        return new ValueConverter<string, string>(
            plaintext => protector.Protect(plaintext, purpose),
            ciphertext => protector.Unprotect(ciphertext, purpose));
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<Contact> Contacts => Set<Contact>();
    public DbSet<FriendRequest> FriendRequests => Set<FriendRequest>();
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<ConversationMember> ConversationMembers => Set<ConversationMember>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<UserConversationSummary> UserConversationSummaries => Set<UserConversationSummary>();
    public DbSet<Moment> Moments => Set<Moment>();
    public DbSet<MomentLike> MomentLikes => Set<MomentLike>();
    public DbSet<MomentComment> MomentComments => Set<MomentComment>();
    public DbSet<MomentNotification> MomentNotifications => Set<MomentNotification>();
    public DbSet<UserFeedback> UserFeedback => Set<UserFeedback>();
    public DbSet<SystemAnnouncement> SystemAnnouncements => Set<SystemAnnouncement>();
    public DbSet<ChatRetentionPolicy> ChatRetentionPolicies => Set<ChatRetentionPolicy>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.Entity<SystemAnnouncement>(entity =>
        {
            entity.ToTable("SystemAnnouncements");
            entity.HasKey(notice => notice.Id);
            entity.Property(notice => notice.Title).HasMaxLength(80).IsRequired();
            entity.Property(notice => notice.Content).HasMaxLength(2000).IsRequired();
            entity.Property(notice => notice.Revision).IsConcurrencyToken();
            entity.HasIndex(notice => new { notice.IsPublished, notice.UpdatedAt });
        });
        modelBuilder.Entity<ChatRetentionPolicy>(entity =>
        {
            entity.ToTable("ChatRetentionPolicies");
            entity.HasKey(policy => policy.Id);
            entity.Property(policy => policy.Revision).IsConcurrencyToken();
            entity.Property(policy => policy.LastError).HasMaxLength(500);
        });
        modelBuilder.Entity<UserFeedback>(entity =>
        {
            entity.ToTable("UserFeedback"); entity.HasKey(item => item.Id);
            entity.Property(item => item.RequestId).HasMaxLength(64).IsRequired();
            entity.Property(item => item.Content).HasConversion(EncryptedMessageField("feedback-content"));
            entity.Property(item => item.AdminNote).HasConversion(EncryptedMessageField("feedback-note"));
            entity.Property(item => item.ClientVersion).HasMaxLength(32);
            entity.Property(item => item.Revision).IsConcurrencyToken();
            entity.HasIndex(item => new { item.UserId, item.RequestId }).IsUnique();
            entity.HasIndex(item => new { item.Status, item.CreatedAt });
        });

        modelBuilder.Entity<DesktopRelease>(entity =>
        {
            entity.ToTable("DesktopReleases");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Version).HasMaxLength(32).IsRequired();
            entity.Property(x => x.Notes).HasMaxLength(8000).IsRequired();
            entity.Property(x => x.InstallerSha512).HasMaxLength(88);
            entity.Property(x => x.BlockmapSha512).HasMaxLength(88);
            entity.Property(x => x.Revision).IsConcurrencyToken();
            entity.Ignore(x => x.InstallerName);
            entity.HasIndex(x => x.Version).IsUnique();
            entity.HasIndex(x => new { x.IsPublished, x.Major, x.Minor, x.Patch });
        });

        var phoneNumberConverter = new ValueConverter<PhoneNumber?, string?>(
            value => value == null ? null : value.Value,
            value => string.IsNullOrWhiteSpace(value) ? null : PhoneNumber.Create(value));

        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("Users");
            entity.Property(x => x.SessionStamp).IsConcurrencyToken();
            // Only the atomic feed-read update may advance this watermark. A concurrent
            // profile/session write must not persist an older tracked value over it.
            entity.Property(x => x.MomentsSeenThrough).Metadata.SetAfterSaveBehavior(PropertySaveBehavior.Ignore);
            entity.Property(x => x.SuspensionReason).HasMaxLength(200);
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Username).HasMaxLength(50).IsRequired();
            entity.Property(x => x.PasswordHash).HasMaxLength(256).IsRequired();
            entity.Property(x => x.Salt).HasMaxLength(128).IsRequired();
            entity.Property(x => x.Nickname).HasMaxLength(100);
            entity.Property(x => x.Avatar).HasColumnType("TEXT");
            entity.Property(x => x.Email).HasMaxLength(100);
            entity.Property(x => x.Country).HasMaxLength(IMApp.Domain.UserProfileLimits.CountryMaxLength);
            entity.Property(x => x.Region).HasMaxLength(IMApp.Domain.UserProfileLimits.RegionMaxLength);
            entity.Property(x => x.PhoneNumber).HasConversion(phoneNumberConverter).HasMaxLength(20);

            entity.HasIndex(x => x.Username).IsUnique();
            entity.HasIndex(x => x.GitHubUserId).IsUnique().HasFilter("[GitHubUserId] IS NOT NULL");
            entity.HasIndex(x => x.GiteeUserId).IsUnique().HasFilter("[GiteeUserId] IS NOT NULL");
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
            entity.Property(x => x.IsPermanentlyRestricted).HasColumnName("IsAdministrativelyRestricted");
            entity.Property(x => x.AdministrativeRestrictionReason).HasMaxLength(200);
            entity.Property(x => x.Announcement).HasMaxLength(500);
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
            entity.Property(x => x.IsSpeechRestricted).HasDefaultValue(false);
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
            entity.HasIndex(message => new { message.CreatedAt, message.Id });
            entity.HasQueryFilter(message => !ChatRetentionPolicies.Any(policy => policy.PurgedBeforeUtc != null && message.CreatedAt < policy.PurgedBeforeUtc));
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Content).HasConversion(EncryptedMessageField("Messages.Content")).IsRequired();
            entity.Property(x => x.ExtraData).HasConversion(EncryptedMessageField("Messages.ExtraData"));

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
            entity.Property(x => x.LastMessageContent).HasConversion(EncryptedMessageField("UserConversationSummaries.LastMessageContent"));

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

        modelBuilder.Entity<Moment>(entity =>
        {
            entity.ToTable("Moments");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Content).HasMaxLength(2000).IsRequired();
            entity.Property(x => x.ImagesJson).HasMaxLength(4000);

            entity.HasIndex(x => new { x.UserId, x.IsDeleted, x.CreatedAt });
            entity.HasIndex(x => new { x.IsDeleted, x.CreatedAt });

            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MomentRecipient>(entity =>
        {
            entity.ToTable("MomentRecipients");
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.MomentId, x.UserId, x.IsMention }).IsUnique();
            entity.HasOne(x => x.Moment).WithMany(x => x.Recipients).HasForeignKey(x => x.MomentId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MomentLike>(entity =>
        {
            entity.ToTable("MomentLikes");
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.MomentId, x.UserId }).IsUnique();
            entity.HasIndex(x => new { x.UserId, x.CreatedAt });

            entity.HasOne(x => x.Moment)
                .WithMany(x => x.Likes)
                .HasForeignKey(x => x.MomentId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MomentComment>(entity =>
        {
            entity.ToTable("MomentComments");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Content).HasMaxLength(500).IsRequired();
            entity.HasIndex(x => new { x.MomentId, x.CreatedAt });
            entity.HasIndex(x => x.ReplyToCommentId);
            entity.HasOne(x => x.ReplyToComment)
                .WithMany()
                .HasForeignKey(x => x.ReplyToCommentId)
                .OnDelete(DeleteBehavior.NoAction);
            entity.HasIndex(x => new { x.UserId, x.CreatedAt });

            entity.HasOne(x => x.Moment)
                .WithMany(x => x.Comments)
                .HasForeignKey(x => x.MomentId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.User)
                .WithMany()
                .HasForeignKey(x => x.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MomentNotification>(entity =>
        {
            entity.ToTable("MomentNotifications");
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => new { x.OwnerUserId, x.IsRead, x.CreatedAt });
            entity.HasIndex(x => new { x.MomentId, x.CreatedAt });

            entity.HasOne(x => x.OwnerUser)
                .WithMany()
                .HasForeignKey(x => x.OwnerUserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.ActorUser)
                .WithMany()
                .HasForeignKey(x => x.ActorUserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.Moment)
                .WithMany()
                .HasForeignKey(x => x.MomentId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.Comment)
                .WithMany()
                .HasForeignKey(x => x.CommentId)
                .OnDelete(DeleteBehavior.SetNull);
        });
    }
}

internal sealed class MessageModelCacheKeyFactory : ModelCacheKeyFactory
{
    public MessageModelCacheKeyFactory(ModelCacheKeyFactoryDependencies dependencies) : base(dependencies)
    {
    }

    public override object Create(DbContext context, bool designTime) =>
        (base.Create(context, designTime), ((IMAppDbContext)context).EncryptionKeyFingerprint);
}
