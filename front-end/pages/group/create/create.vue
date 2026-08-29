<template>
    <view class="page-shell safe-bottom">
        <view class="top-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
            <text class="cancel-btn" @tap="goBack">取消</text>
            <text class="headline title">发起群聊</text>
            <button class="done-btn" :disabled="!canCreate" @tap="createGroupConversation">
                完成{{ selectedMemberIds.length ? `（${selectedMemberIds.length}）` : '' }}
            </button>
        </view>

        <view class="search-card">
            <text class="search-icon">⌕</text>
            <input v-model.trim="keyword" class="search-input" placeholder="搜索" confirm-type="search" />
        </view>

        <scroll-view
            class="content-scroll"
            scroll-y
            :scroll-into-view="scrollIntoView"
            scroll-with-animation
        >
            <view class="section-caption">选择联系人</view>

            <view v-if="loading" class="empty-card">正在加载通讯录...</view>
            <view v-else-if="!contactSections.length" class="empty-card">没有可选择的好友</view>
            <block v-else>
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
            </block>
        </scroll-view>

        <view v-if="indexLetters.length" class="alphabet-index">
            <text class="alphabet-item search-index" @tap.stop="scrollToTop">⌕</text>
            <text
                v-for="letter in indexLetters"
                :key="letter"
                class="alphabet-item"
                @tap.stop="jumpToSection(letter)"
            >
                {{ letter }}
            </text>
        </view>
    </view>
</template>

<script>
import { contactApi, conversationApi } from '@/utils/api.js';
import { getUserInfo, showToast } from '@/utils/request.js';

export default {
    data() {
        return {
            statusBarHeight: 24,
            currentUserId: '',
            loading: false,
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
        this.statusBarHeight = uni.getSystemInfoSync().statusBarHeight || 24;
        this.currentUserId = getUserInfo()?.id || getUserInfo()?.userId || '';
        this.loadContacts();
    },
    methods: {
        async loadContacts() {
            this.loading = true;
            try {
                this.contacts = await contactApi.getMine();
            } catch (error) {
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
            return item.alias || item.nickname || item.username || '好友';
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
                ['L', '垃'], ['M', '嘸'], ['N', '拏'], ['O', '噢'], ['P', '妑'],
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
            return (name || '?').slice(0, 1).toUpperCase();
        },
        goBack() {
            uni.navigateBack();
        }
    }
};
</script>

<style lang="scss" scoped>
.page-shell {
    min-height: 100vh;
    background: #ededed;
}

.top-bar {
    height: 96rpx;
    padding: 0 28rpx;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #ededed;
}

.cancel-btn {
    width: 112rpx;
    color: #111;
    font-size: 28rpx;
}

.title {
    flex: 1;
    color: #111;
    text-align: center;
    font-size: 32rpx;
}

.done-btn {
    min-width: 92rpx;
    height: 50rpx;
    padding: 0 14rpx;
    border-radius: 8rpx;
    background: #07c160;
    color: #fff;
    font-size: 24rpx;
    line-height: 50rpx;
}

.done-btn[disabled] {
    background: #b7dcbf;
    color: rgba(255, 255, 255, 0.9);
}

.search-card {
    min-height: 86rpx;
    margin: 12rpx 24rpx 18rpx;
    padding: 9rpx 18rpx;
    border-radius: 8rpx;
    background: #fff;
    display: flex;
    align-items: center;
}

.search-icon {
    margin-right: 14rpx;
    color: #a0a0a0;
    font-size: 30rpx;
}

.search-input {
    flex: 1;
    min-width: 0;
    height: 66rpx;
    color: #111;
    font-size: 29rpx;
}

.content-scroll {
    height: calc(100vh - 212rpx);
    background: #fff;
}

.section-caption {
    padding: 16rpx 28rpx 10rpx;
    background: #ededed;
    color: #8a8a8a;
    font-size: 24rpx;
}

.section-letter {
    padding: 18rpx 28rpx 8rpx;
    background: #fff;
    color: #8a8a8a;
    font-size: 24rpx;
}

.person-row {
    min-height: 96rpx;
    padding: 0 28rpx;
    display: flex;
    align-items: center;
    background: #fff;
    transition: background 0.12s ease;
}

.person-row:active {
    background: #f5f5f5;
}

.person-row + .person-row {
    .person-main {
        border-top: 1rpx solid #eeeeee;
    }
}

.selector {
    width: 42rpx;
    height: 42rpx;
    margin-right: 22rpx;
    border-radius: 50%;
    border: 2rpx solid #c6c6c6;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 25rpx;
    font-weight: 700;
    line-height: 1;
}

.selector.selected {
    border-color: #07c160;
    background: #07c160;
}

.avatar {
    width: 64rpx;
    height: 64rpx;
    margin-right: 20rpx;
    border-radius: 8rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 24rpx;
    overflow: hidden;
}

.avatar-green {
    background: linear-gradient(180deg, #6bd88f, #39c36d);
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.person-main {
    flex: 1;
    min-width: 0;
    min-height: 96rpx;
    display: flex;
    align-items: center;
}

.person-name {
    max-width: 100%;
    overflow: hidden;
    color: #111;
    font-size: 30rpx;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.alphabet-index {
    position: fixed;
    right: 4rpx;
    top: 282rpx;
    bottom: 52rpx;
    z-index: 8;
    width: 34rpx;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
}

.alphabet-item {
    width: 34rpx;
    height: 28rpx;
    color: #555;
    text-align: center;
    font-size: 20rpx;
    font-weight: 600;
    line-height: 28rpx;
}

.search-index {
    font-size: 24rpx;
}

.empty-card {
    padding: 90rpx 24rpx;
    color: #888;
    text-align: center;
    font-size: 26rpx;
}
</style>
