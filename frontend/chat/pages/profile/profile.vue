<template>
    <view class="page-shell safe-bottom" :class="[appThemeClass, { 'mobile-profile': !desktop }]">
        <template v-if="!desktop">
        <!-- #ifdef H5 -->
        <DesktopRailProfile />
        <!-- #endif -->
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <view class="top-bar-inner">
                <text class="headline title">{{ $ui('我') }}</text>
            </view>
        </view>

        <view class="content">
            <LoadingSkeleton v-if="profileLoading && !profile.username" variant="profile" :rows="1" :label="$ui('正在加载个人资料')" />
            <button v-else class="profile-card" :disabled="avatarUploading" :aria-label="$ui('更换头像')" @click="chooseAvatar">
                <view class="avatar" aria-hidden="true">
                    <image v-if="profile.avatar" class="avatar-image" :src="profile.avatar" mode="aspectFill" />
                    <text v-else>{{ getAvatarText(profile.nickname || profile.username) }}</text>
                </view>
                <view class="user-meta">
                    <text class="user-name ellipsis">{{ profile.nickname || profile.username || $ui('我的资料') }}</text>
                    <text v-if="profile.username" class="user-id ellipsis">{{ $ui('账号 {n0}', { n0: (profile.username) }) }}</text>
                    <AccountProviderBadge :providers="profile.externalProviders || []" />
                </view>
                <text class="edit-label">{{ $ui('更换头像') }}</text>
            </button>

            <view class="menu-section">
                <button class="menu-row" @click="openMoments">
                    <view class="icon-tile" aria-hidden="true">
                        <text class="picture-icon"></text>
                    </view>
                    <text class="menu-title">{{ $ui('朋友圈') }}</text>
                    <text class="chevron" aria-hidden="true"></text>
                </button>
                <button class="menu-row" @click="openSettings">
                    <view class="icon-tile settings-tile" aria-hidden="true">
                        <text class="settings-icon"></text>
                    </view>
                    <text class="menu-title">{{ $ui('设置') }}</text>
                    <text class="chevron" aria-hidden="true"></text>
                </button>
            </view>

        </view>
        </template>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { showLoading } from '@/utils/request.js';
// #ifdef H5
import DesktopRailProfile from '@/components/DesktopRailProfile.vue';
// #endif
import { userApi } from '@/utils/api.js';
import AccountProviderBadge from '@/components/AccountProviderBadge.vue';
import { getToken, getUserInfo, setUserInfo, showToast } from '@/utils/request.js';
import { syncAppearanceChrome } from '@/utils/theme.js';
import { getWebLayout, subscribeWebLayout } from '@/utils/webLayout.js';
import { chooseImage } from '@/utils/mediaPicker.js';

export default {
    components: {
        AccountProviderBadge,
        // #ifdef H5
        DesktopRailProfile
        // #endif
    },
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            desktopRedirecting: false,
            stopWebLayout: null,
            profile: {},
            profileLoading: false,
            avatarUploading: false
        };
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
        this.profile = getUserInfo() || {};
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(({ desktop }) => {
            this.desktop = desktop;
            this.$nextTick(() => this.guardDesktopProfile());
        });
        // #endif
    },
    onShow() {
        if (this.guardDesktopProfile()) return;
        this.$nextTick(syncAppearanceChrome);
        this.bootstrap();
    },
    onUnload() {
        this.avatarPicker?.cancel?.();
        this.stopWebLayout?.();
        this.stopWebLayout = null;
    },
    methods: {
        guardDesktopProfile() {
            // #ifdef H5
            if (!getWebLayout().desktop) return false;
            const browserRoute = (window.location.hash.startsWith('#/')
                ? window.location.hash.slice(1)
                : window.location.pathname).split('?')[0].replace(/^\/+|\/+$/g, '');
            // Device emulation and cached tabs can temporarily disagree with __isActive.
            // The actual browser route is authoritative for Web-only navigation guards.
            if (browserRoute !== 'pages/profile/profile' && !browserRoute.endsWith('/pages/profile/profile')) return true;
            if (this.desktopRedirecting) return true;
            this.desktopRedirecting = true;
            const complete = () => { this.desktopRedirecting = false; };
            if (!getToken()) {
                uni.reLaunch({ url: '/pages/login/login', complete });
            } else {
                uni.switchTab({ url: '/pages/index/index', complete });
            }
            return true;
            // #endif
            return false;
        },

        async bootstrap() {
            this.profileLoading = true;
            try {
                const current = await userApi.getCurrent();
                this.profile = current;
                setUserInfo(current);
            } catch (error) {
                console.error('加载当前用户失败', error);
            } finally {
                this.profileLoading = false;
            }
        },

        chooseAvatar() {
            if (this.avatarUploading) return;
            this.avatarPicker = chooseImage({
                count: 1,
                sizeType: ['compressed'],
                sourceType: ['album', 'camera'],
                success: async (res) => {
                    const filePath = res?.tempFilePaths?.[0];
                    if (!filePath) {
                        showToast('未获取到头像文件');
                        return;
                    }

                    this.avatarUploading = true;
                    showLoading({
                        title: '上传中...'
                    });

                    try {
                        const current = await userApi.uploadAvatar(filePath);
                        this.profile = current;
                        setUserInfo(current);
                        showToast('头像已更新', 'success');
                    } catch (error) {
                        console.error('上传头像失败', error);
                        showToast(error.message || '上传失败');
                    } finally {
                        res.release?.();
                        this.avatarUploading = false;
                        uni.hideLoading();
                    }
                },
                fail: error => { if (!error.errMsg?.includes('cancel')) showToast(error.errMsg || '选择头像失败'); }
            });
        },

        openMoments() {
            uni.navigateTo({
                url: '/pages/moments/moments'
            });
        },

        openSettings() {
            uni.navigateTo({
                url: '/pages/settings/settings'
            });
        },

        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    min-height: 100dvh;
    background: var(--wx-bg);
    color: var(--wx-text);
}

.top-bar {
    background: var(--wx-nav);
    border-bottom: 1rpx solid var(--wx-line-soft);
}

.top-bar-inner,
.content {
    max-width: 620px;
    margin: 0 auto;
    padding-inline: 32rpx;
}

.top-bar-inner {
    min-height: 108rpx;
    display: flex;
    align-items: center;
}

.title {
    font-size: 44rpx;
    line-height: 1.18;
}

.content {
    padding-top: 24rpx;
    padding-bottom: 42rpx;
}

.profile-card,
.menu-section,
.logout-btn {
    border: 1rpx solid var(--wx-line-soft);
    border-radius: 22rpx;
    background: var(--wx-card);
}

.profile-card {
    width: 100%;
    min-height: 176rpx;
    padding: 28rpx;
    display: flex;
    align-items: center;
    gap: 22rpx;
    text-align: left;
    line-height: 1.3;
}

.avatar {
    width: 104rpx;
    height: 104rpx;
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: 20rpx;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
    font-size: 44rpx;
    font-weight: 600;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.user-meta {
    flex: 1;
    min-width: 0;
}

.user-name,
.user-id {
    display: block;
}

.user-name {
    color: var(--wx-text);
    font-size: 37rpx;
    font-weight: 650;
}

.user-id {
    margin-top: 9rpx;
    color: var(--wx-text-2);
    font-size: 25rpx;
}

.edit-label {
    flex: 0 0 auto;
    padding: 9rpx 13rpx;
    border-radius: 10rpx;
    background: var(--wx-card-muted);
    color: var(--wx-link);
    font-size: 23rpx;
}

.menu-section {
    margin-top: 24rpx;
    overflow: hidden;
}

.menu-row {
    position: relative;
    width: 100%;
    min-height: 108rpx;
    padding: 18rpx 28rpx;
    display: flex;
    align-items: center;
    gap: 22rpx;
    text-align: left;
    line-height: 1.3;
}

.menu-row + .menu-row {
    border-top: 1rpx solid var(--wx-line-soft);
}

.profile-card:active,
.menu-row:active,
.logout-btn:active {
    background: var(--wx-pressed);
}

.profile-card:focus-visible,
.menu-row:focus-visible,
.logout-btn:focus-visible {
    outline: 2px solid var(--wx-brand);
    outline-offset: -3px;
}

.icon-tile {
    width: 62rpx;
    height: 62rpx;
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 16rpx;
    background: var(--wx-accent-muted);
    color: var(--wx-brand-deep);
}

.settings-tile {
    background: var(--wx-card-muted);
    color: var(--wx-text-2);
}

.picture-icon,
.settings-icon {
    position: relative;
    display: block;
}

.picture-icon {
    width: 33rpx;
    height: 28rpx;
    border: 3rpx solid currentColor;
    border-radius: 5rpx;
}

.picture-icon::before {
    content: '';
    position: absolute;
    top: 4rpx;
    left: 4rpx;
    width: 5rpx;
    height: 5rpx;
    border-radius: 50%;
    background: currentColor;
}

.picture-icon::after {
    content: '';
    position: absolute;
    right: 3rpx;
    bottom: 3rpx;
    width: 12rpx;
    height: 12rpx;
    border-top: 3rpx solid currentColor;
    border-left: 3rpx solid currentColor;
    transform: translateY(3rpx) rotate(45deg);
}

.settings-icon {
    width: 30rpx;
    height: 30rpx;
    border: 4rpx dotted currentColor;
    border-radius: 50%;
}

.settings-icon::after {
    content: '';
    position: absolute;
    inset: 4rpx;
    border: 3rpx solid currentColor;
    border-radius: 50%;
}

.menu-title {
    flex: 1;
    color: var(--wx-text);
    font-size: 31rpx;
}

.chevron {
    width: 13rpx;
    height: 13rpx;
    flex: 0 0 auto;
    margin-right: 4rpx;
    border-right: 3rpx solid var(--wx-text-3);
    border-top: 3rpx solid var(--wx-text-3);
    transform: rotate(45deg);
}

.logout-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 96rpx;
    margin-top: 26rpx;
    padding: 12rpx 24rpx;
    color: var(--wx-danger);
    font-size: 29rpx;
    line-height: 1.3;
}
</style>
