<template>
    <view class="page-shell safe-bottom" :class="appThemeClass" :style="{ '--directory-status-top': statusBarHeight + 'px' }">
        <!-- #ifdef H5 -->
        <CreateGroupDialog v-if="desktop" @close="goBack" @open-chat="openDesktopConversation" />
        <!-- #endif -->
        <template v-if="!desktop">
        <view class="top-bar">
            <button class="cancel-btn" @tap="goBack">{{ $ui('取消') }}</button>
            <text class="headline title">{{ $ui('发起群聊') }}</text>
            <button class="done-btn" :disabled="!canCreate" @tap="createGroupConversation">{{ $ui('完成{n0}', { n0: (selectedMemberIds.length ? `（${selectedMemberIds.length}）` : '') }) }}
            </button>
        </view>

        <view class="search-box">
            <view class="search-inner">
                <view class="search-icon" aria-hidden="true"></view>
                <input v-model.trim="keyword" class="search-input" :placeholder="$ui('搜索联系人')" placeholder-class="field-placeholder" confirm-type="search" />
            </view>
        </view>

        <scroll-view
            class="content-scroll"
            scroll-y
            :scroll-into-view="scrollIntoView"
            scroll-with-animation
        >
            <view class="scroll-content member-scroll-content">
                <view class="section-caption">{{ $ui('选择联系人') }}</view>

                <LoadingSkeleton v-if="loading && !contacts.length" :label="$ui('正在加载通讯录')" :rows="6" />
                <view v-else-if="loadError && !contacts.length" class="empty-card" role="alert"><text>{{ $ui(loadError) }}</text><button @tap="loadContacts">{{ $ui('重新加载') }}</button></view>
                <view v-else-if="!contactSections.length" class="empty-card">{{ $ui('没有可选择的好友') }}</view>
                <view v-else class="member-list">
                    <view v-for="section in contactSections" :key="section.letter" class="contact-section">
                        <view class="section-letter" :id="sectionId(section.letter)">{{ section.letter }}</view>
                        <view v-for="item in section.items" :key="item.id" class="person-row" @tap="toggleMember(item)">
                            <view class="selector" :class="{ selected: isSelected(item) }">
                                <text>{{ isSelected(item) ? '✓' : '' }}</text>
                            </view>
                            <view class="avatar avatar-green">
                                <image v-if="item.avatar" class="avatar-image" :src="item.avatar" mode="aspectFill" />
                                <text v-else>{{ getAvatarText(displayContactName(item)) }}</text>
                            </view>
                            <view class="person-main">
                                <text class="person-name">{{ displayContactName(item) }}</text>
                            </view>
                        </view>
                    </view>
                </view>
            </view>
        </scroll-view>

        <view v-if="indexLetters.length" class="alphabet-index">
            <button class="alphabet-item search-index" :aria-label="$ui('跳回联系人列表顶部')" @tap.stop="scrollToTop">⌕</button>
            <button
                v-for="letter in indexLetters"
                :key="letter"
                class="alphabet-item"
                @tap.stop="jumpToSection(letter)"
            >
                {{ letter }}
            </button>
        </view>
        </template>
    </view>
</template>

<script>
import { avatarInitial } from '@/utils/userProfile.js';
import { translateUi } from '@/utils/i18n.js';

import { contactApi, conversationApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';
// #ifdef H5
import CreateGroupDialog from '@/components/CreateGroupDialog.vue';
import { subscribeWebLayout } from '@/utils/webLayout.js';
// #endif

export default {
    // #ifdef H5
    components: { CreateGroupDialog },
    // #endif
    data() {
        return {
            statusBarHeight: 0,
            desktop: false,
            stopWebLayout: null,
            currentUserId: '',
            loading: false,
            loadError: '',
            creating: false,
            contacts: [],
            keyword: '',
            selectedMemberIds: [],
            scrollIntoView: ''
        };
    },
    computed: {
        visibleContacts() {
            return this.contacts.filter((item) => {
                const userId = item.contactUserId || item.id;
                return userId && userId !== this.currentUserId;
            });
        },
        candidateContacts() {
            const keyword = this.keyword.trim().toLowerCase();
            return this.visibleContacts
                .filter((item) => {
                    if (!keyword) {
                        return true;
                    }

                    return [item.alias, item.nickname, item.username]
                        .filter(Boolean)
                        .join(' ')
                        .toLowerCase()
                        .includes(keyword);
                })
                .sort((left, right) => this.displayContactName(left).localeCompare(
                    this.displayContactName(right),
                    'zh-Hans-u-co-pinyin',
                    { sensitivity: 'base' }
                ));
        },
        contactSections() {
            const grouped = {};
            this.candidateContacts.forEach((item) => {
                const letter = this.getInitialLetter(this.displayContactName(item));
                if (!grouped[letter]) {
                    grouped[letter] = [];
                }
                grouped[letter].push(item);
            });

            return Object.keys(grouped)
                .sort((left, right) => {
                    if (left === '#') return 1;
                    if (right === '#') return -1;
                    return left.localeCompare(right);
                })
                .map((letter) => ({
                    letter,
                    items: grouped[letter]
                }));
        },
        indexLetters() {
            return this.contactSections.map((section) => section.letter);
        },
        selectedContacts() {
            return this.visibleContacts.filter((item) => this.selectedMemberIds.includes(item.contactUserId || item.id));
        },
        canCreate() {
            return this.selectedMemberIds.length >= 1 && !this.creating;
        }
    },
    onLoad() {
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 0;
        this.currentUserId = getUserInfo()?.id || getUserInfo()?.userId || '';
        // #ifdef H5
        this.stopWebLayout = subscribeWebLayout(({ desktop }) => {
            this.desktop = desktop;
            if (!desktop && !this.contacts.length && !this.loading) this.loadContacts();
        });
        // #endif
        if (!this.desktop) this.loadContacts();
    },
    onUnload() {
        this.stopWebLayout?.();
    },
    methods: {
        async loadContacts() {
            if (this.loading) return;
            this.loading = true;
            this.loadError = '';
            try {
                this.contacts = await contactApi.getMine();
            } catch (error) {
                this.loadError = error.message || '加载联系人失败';
                showToast(error.message || '加载联系人失败');
            } finally {
                this.loading = false;
            }
        },
        toggleMember(item) {
            const userId = item.contactUserId || item.id;
            if (this.selectedMemberIds.includes(userId)) {
                this.selectedMemberIds = this.selectedMemberIds.filter((id) => id !== userId);
                return;
            }
            this.selectedMemberIds = [...this.selectedMemberIds, userId];
        },
        isSelected(item) {
            return this.selectedMemberIds.includes(item.contactUserId || item.id);
        },
        async createGroupConversation() {
            if (!this.canCreate) {
                showToast('至少选择一位好友');
                return;
            }

            this.creating = true;
            const title = `群聊(${this.selectedMemberIds.length + 1})`;
            try {
                const conversation = await conversationApi.createGroup({ title, initialMembers: this.selectedMemberIds });
                uni.$emit('conversation-refresh');
                uni.$emit('contacts-refresh');
                uni.redirectTo({ url: `/pages/chat/chat?id=${conversation.id}&title=${encodeURIComponent(title)}` });
            } catch (error) {
                showToast(error.message || '创建群聊失败');
            } finally {
                this.creating = false;
            }
        },
        sectionId(letter) {
            return `group-contact-${letter === '#' ? 'other' : letter}`;
        },
        jumpToSection(letter) {
            this.scrollIntoView = '';
            this.$nextTick(() => {
                this.scrollIntoView = this.sectionId(letter);
            });
        },
        scrollToTop() {
            this.scrollIntoView = '';
            this.$nextTick(() => {
                this.scrollIntoView = this.contactSections.length ? this.sectionId(this.contactSections[0].letter) : '';
            });
        },
        displayContactName(item) {
            return item.alias || item.nickname || item.username || translateUi('好友');
        },
        getInitialLetter(value) {
            const firstChar = (value || '').trim().charAt(0);
            if (!firstChar) {
                return '#';
            }

            const directLetter = firstChar.toUpperCase();
            if (/^[A-Z]$/.test(directLetter)) {
                return directLetter;
            }

            const code = firstChar.charCodeAt(0);
            if (code < 0x4e00 || code > 0x9fa5) {
                return '#';
            }

            const pinyinBoundaries = [
                ['A', '阿'], ['B', '芭'], ['C', '嚓'], ['D', '咑'], ['E', '妸'],
                ['F', '发'], ['G', '旮'], ['H', '铪'], ['J', '丌'], ['K', '咔'],
                ['L', '垃'], ['M', '妈'], ['N', '拏'], ['O', '噢'], ['P', '妑'],
                ['Q', '七'], ['R', '呥'], ['S', '仨'], ['T', '他'], ['W', '屲'],
                ['X', '夕'], ['Y', '丫'], ['Z', '帀']
            ];

            for (let index = pinyinBoundaries.length - 1; index >= 0; index -= 1) {
                const [letter, boundary] = pinyinBoundaries[index];
                if (firstChar.localeCompare(boundary, 'zh-Hans-u-co-pinyin') >= 0) {
                    return letter;
                }
            }

            return '#';
        },
        getAvatarText(name) {
            return avatarInitial(name).toUpperCase();
        },
        goBack() {
            uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/index/index' }) });
        },
        openDesktopConversation(conversation) {
            uni.setStorageSync('desktopOpenConversation', conversation);
            uni.switchTab({ url: '/pages/index/index' });
        }
    }
};
</script>

<style lang="scss" scoped>
@use "../../contacts/directory" as directory;

@include directory.canvas;
@include directory.navigation;
@include directory.scroller;
@include directory.search;

.cancel-btn,
.done-btn {
    min-height: 60rpx;
    margin: 0;
    border-radius: 10rpx;
    font-size: 25rpx;
    font-weight: 600;
    line-height: 60rpx;
}

.cancel-btn {
    justify-self: start;
    padding: 0 8rpx;
    color: var(--wx-text-2);
}

.done-btn {
    justify-self: end;
    min-width: 96rpx;
    padding: 0 12rpx;
    background: var(--wx-brand);
    color: var(--wx-on-brand);
    white-space: nowrap;
}

.done-btn[disabled] {
    background: var(--wx-card-muted);
    color: var(--wx-text-3);
}

.member-scroll-content {
    padding-right: 48rpx;
}

.section-caption {
    padding: 4rpx 1rpx 13rpx;
    color: var(--wx-text-2);
    font-size: 25rpx;
    font-weight: 600;
}

.member-list {
    @include directory.card;
}

.section-letter {
    padding: 9rpx 19rpx;
    background: var(--wx-card-muted);
    color: var(--wx-text-2);
    font-size: 23rpx;
    font-weight: 600;
}

.person-row {
    min-height: 98rpx;
    padding: 0 18rpx;
    display: flex;
    align-items: center;
    gap: 14rpx;
}

.person-row:active {
    background: var(--wx-pressed);
}

.person-row + .person-row .person-main {
    border-top: 1rpx solid var(--wx-line-soft);
}

.selector {
    width: 38rpx;
    height: 38rpx;
    flex: 0 0 38rpx;
    display: grid;
    place-items: center;
    border: 2rpx solid var(--wx-text-3);
    border-radius: 50%;
    color: var(--wx-on-brand);
    font-size: 23rpx;
    line-height: 1;
}

.selector.selected {
    border-color: var(--wx-brand);
    background: var(--wx-brand);
}

.avatar {
    @include directory.avatar(64rpx);
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.person-main {
    min-width: 0;
    min-height: inherit;
    display: flex;
    flex: 1;
    align-items: center;
}

.person-name {
    @include directory.ellipsis;
    font-size: 28rpx;
}

.alphabet-index {
    position: absolute;
    right: max(4rpx, calc((100% - 760px) / 2 + 4rpx));
    top: calc(230rpx + var(--directory-status-top));
    bottom: 14rpx;
    z-index: 8;
    width: 40rpx;
    height: max-content;
    max-height: calc(100% - 244rpx - var(--directory-status-top));
    margin: auto 0;
    overflow: hidden auto;
    scrollbar-width: none;
}

.alphabet-index::-webkit-scrollbar {
    display: none;
}

.alphabet-item {
    display: block;
    width: 100%;
    min-height: 36rpx;
    margin: 0;
    border-radius: 8rpx;
    color: var(--wx-text-2);
    font-size: 20rpx;
    font-weight: 600;
    line-height: 36rpx;
}

.alphabet-item:active,
.cancel-btn:active {
    background: var(--wx-pressed);
}

.search-index {
    font-size: 26rpx;
}

.empty-card {
    padding: 55rpx 22rpx;
    color: var(--wx-text-2);
    text-align: center;
    font-size: 26rpx;
}
</style>
