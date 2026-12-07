<template>
    <ChatPanel
        v-if="conversationId"
        :key="conversationId"
        :conversation-id="conversationId"
        :route-title="title"
        :active="active"
        @close="goBack"
    />
</template>

<script>
import ChatPanel from '@/components/chat/ChatPanel.vue';

export default {
    components: { ChatPanel },
    data() {
        return { conversationId: '', title: '', active: true };
    },
    onLoad(options) {
        this.conversationId = options.id || '';
        this.title = decodeURIComponent(options.title || '');
    },
    onShow() {
        this.active = true;
    },
    onHide() {
        this.active = false;
    },
    methods: {
        goBack() {
            uni.navigateBack();
        }
    }
};
</script>
