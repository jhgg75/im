<template>
    <view class="collection-overlay" @tap="close">
        <view class="collection-dialog" role="dialog" :aria-label="$ui('发送收藏')" aria-modal="true" @tap.stop>
            <view class="collection-sidebar"><view class="collection-search"><UiIcon name="search" /><input v-model="keyword" :aria-label="$ui('搜索收藏')" :placeholder="$ui('搜索收藏')" /></view><button role="button" v-for="entry in categories" :key="entry.id" class="favorite-category" :class="{ selected: category === entry.id }" @tap="category = entry.id"><UiIcon :name="entry.icon" /><text>{{ $ui(entry.name) }}</text></button></view>
            <view class="collection-main"><view class="collection-heading"><text>{{ $ui(categories.find(item => item.id === category).name) }}</text><button role="button" :aria-label="$ui('关闭收藏')" :disabled="busy" @tap="close"><UiIcon name="close" /></button></view>
                <scroll-view class="collection-list" scroll-y @scroll="menu = null"><LoadingSkeleton v-if="loading && !items.length" :label="$ui('正在加载收藏')" :rows="5" /><text v-else-if="!filtered.length" class="collection-empty">{{ keyword ? $ui('没有匹配的收藏') : $ui('暂无收藏，在消息上右键选择“收藏”即可添加') }}</text>
                    <button role="button" v-for="item in filtered" :key="item.id" class="favorite-row" :data-favorite-id="item.id" :class="{ selected: selected.includes(item.id) }" :aria-pressed="selected.includes(item.id)" @tap="select(item)" @contextmenu.prevent="openMenu($event, item)">
                        <view v-if="multi" class="collection-check" :class="{ checked: selected.includes(item.id) }">{{ selected.includes(item.id) ? '✓' : '' }}</view>
                        <view class="favorite-card"><view class="collection-content"><image v-if="item.type === 2 && item.content" :src="item.content" mode="aspectFit" class="collection-image" /><UiIcon v-else-if="item.type === 3" name="file" /><text class="collection-text">{{ item.available ? preview(item) : $ui('原消息已撤回或无法访问') }}</text></view><view v-if="item.tags?.length" class="collection-tags"><text v-for="tag in item.tags" :key="tag">{{ tag }}</text></view><view class="collection-meta"><text>{{ item.sourceName || $ui('聊天记录') }}</text><text>{{ $ui(formatDate(item.savedAt)) }}</text></view></view>
                    </button>
                </scroll-view>
                <view class="collection-footer"><text v-if="multi">{{ $ui('已选 {n0} 项', { n0: (selected.length) }) }}</text><button role="button" v-if="multi" class="collection-danger" :disabled="busy || !selected.length" @tap="removeSelected"><UiIcon name="trash" /><text>{{ $ui('删除') }}</text></button><button role="button" v-if="multi" :disabled="busy || !selected.length" @tap="openForward(selected)"><UiIcon name="group-chat" /><text>{{ $ui('转发') }}</text></button><button role="button" v-else class="favorite-send collection-primary" :disabled="busy || !canSend" @tap="$emit('send', selected[0])">{{ busy ? $ui('发送中…') : $ui('发送') }}</button><button role="button" :disabled="busy" @tap="multi ? endMulti() : close()">{{ multi ? $ui('完成') : $ui('取消') }}</button></view>
            </view>
        </view>
        <view v-if="menu" class="collection-menu-layer" @tap.stop><ContextMenu :menu="menu" :label="$ui('收藏操作')" @close="menu = null" @select="menuAction" /></view>
        <view v-if="tagItem" class="collection-sub-overlay" @tap.stop><view class="collection-sub-dialog" role="dialog" :aria-label="$ui('编辑标签')"><text class="collection-sub-title">{{ $ui('编辑标签') }}</text><input v-model="tagDraft" :aria-label="$ui('收藏标签')" :placeholder="$ui('输入标签，用逗号分隔')" maxlength="210" :disabled="busy" /><text class="collection-hint">{{ $ui('最多10个标签，每个最多20个字符。') }}</text><text v-if="formError" class="collection-error" role="alert">{{ $ui(formError) }}</text><view class="collection-sub-actions"><button role="button" class="collection-primary" @tap="saveTags">{{ $ui('保存') }}</button><button role="button" @tap="tagItem = null">{{ $ui('取消') }}</button></view></view></view>
        <view v-if="forwardOpen" class="collection-sub-overlay" @tap.stop><view class="collection-sub-dialog collection-forward" role="dialog" :aria-label="$ui('转发收藏')"><text class="collection-sub-title">{{ $ui('转发给') }}</text><input v-model="recipientKeyword" :aria-label="$ui('搜索转发会话')" :placeholder="$ui('搜索会话')" :disabled="forwarding" /><LoadingSkeleton v-if="recipientLoading && !conversations.length" :label="$ui('正在加载转发会话')" :rows="4" dense /><scroll-view scroll-y class="recipient-list"><button role="button" v-for="conversation in filteredRecipients" :key="conversation.id" class="recipient-row" :disabled="forwarding" :aria-pressed="recipients.includes(conversation.id)" @tap="toggleRecipient(conversation.id)"><view class="collection-check" :class="{ checked: recipients.includes(conversation.id) }">{{ recipients.includes(conversation.id) ? '✓' : '' }}</view><text>{{ conversation.title }}</text></button><text v-if="!recipientLoading && !filteredRecipients.length" class="collection-hint">{{ $ui('没有匹配的会话，请先添加好友或创建群聊。') }}</text></scroll-view><text v-if="formError" class="collection-error" role="alert">{{ $ui(formError) }}</text><view class="collection-sub-actions"><button role="button" v-if="recipientError" @tap="loadRecipients">{{ $ui('重新加载') }}</button><button role="button" class="collection-primary" :disabled="forwarding || !recipients.length" @tap="forward">{{ forwarding ? $ui('转发中…') : $ui('发送（{n0}）', { n0: (recipients.length) }) }}</button><button role="button" :disabled="forwarding" @tap="forwardOpen = false">{{ $ui('取消') }}</button></view></view></view>
    </view>
</template>

<script>
import { showModal } from '@/utils/request.js';
import { translateUi } from '@/utils/i18n.js';

import UiIcon from './UiIcon.vue';
import ContextMenu from './ContextMenu.vue';
import { locateContextMenu } from '@/utils/contextMenu.js';
import { messageApi, conversationApi } from '@/utils/api.js';
import { showToast } from '@/utils/request.js';
export default {
    components: { UiIcon, ContextMenu },
    props: { items: { type: Array, default: () => [] }, loading: Boolean, busy: Boolean, targetTitle: String },
    emits: ['close', 'send', 'tags', 'delete', 'used'],
    data() { return { keyword: '', category: 'all', selected: [], multi: false, menu: null, menuItem: null, tagItem: null, tagDraft: '', formError: '', forwardOpen: false, forwardIds: [], recipients: [], conversations: [], recipientKeyword: '', recipientLoading: false, recipientError: false, forwarding: false, completed: [],
        categories: [{ id: 'all', name: '全部收藏', icon: 'favorites' }, { id: 'recent', name: '最近使用', icon: 'clock' }, { id: 'media', name: '图片与视频', icon: 'image' }, { id: 'files', name: '文件', icon: 'folder' }] }; },
    computed: {
        filtered() { const word = this.keyword.trim().toLowerCase(); const items = this.items.filter(item => (this.category !== 'recent' || item.lastUsedAt) && (this.category !== 'media' || [2,5].includes(item.type)) && (this.category !== 'files' || item.type === 3) && (!word || [this.preview(item), item.sourceName, ...(item.tags || [])].some(text => String(text || '').toLowerCase().includes(word)))); return this.category === 'recent' ? [...items].sort((a,b)=>Date.parse(b.lastUsedAt)-Date.parse(a.lastUsedAt)) : items; },
        filteredRecipients() { const word=this.recipientKeyword.trim().toLowerCase();return this.conversations.filter(item=>String(item.title||'').toLowerCase().includes(word)); },
        canSend() { return this.selected.length === 1 && this.items.some(item => item.id === this.selected[0] && item.available); }
    },
    mounted() { this.keyHandler = event => { if(event.key !== 'Escape') return; event.preventDefault(); if(this.forwarding)return; if(this.menu)this.menu=null;else if(this.tagItem)this.tagItem=null;else if(this.forwardOpen)this.forwardOpen=false;else if(this.multi)this.endMulti();else this.close(); }; if(typeof window!=='undefined')window.addEventListener('keydown',this.keyHandler); },
    beforeUnmount() { this.disposed = true; if(typeof window!=='undefined')window.removeEventListener('keydown',this.keyHandler); },
    methods: {
        preview(item) { if(item.type===5)return translateUi('[视频]');if(item.type===2)return translateUi('[图片]');if(item.type===3){try{return JSON.parse(item.extraData||'{}').fileName||translateUi('[文件]');}catch{return translateUi('[文件]');}}return item.content||''; },
        formatDate(value) { const date=new Date(value);return Number.isFinite(date.getTime())?translateUi('{n0}月{n1}日', { n0: (date.getMonth()+1), n1: (date.getDate()) }):''; },
        select(item) { if(this.busy||this.forwarding)return;this.menu=null;if(!this.multi){this.selected=[item.id];return;}this.selected=this.selected.includes(item.id)?this.selected.filter(id=>id!==item.id):[...this.selected,item.id]; },
        endMulti() { this.multi=false;this.selected=[]; },
        close() { if(!this.busy&&!this.forwarding)this.$emit('close'); },
        async openMenu(event,item) { if(this.busy||this.forwarding)return;this.menuItem=item;if(!this.multi)this.selected=[item.id];this.menu=await locateContextMenu(this,`[data-favorite-id="${item.id}"]`,[{id:'tags',label:'编辑标签',icon:'at-sign'},{id:'forward',label:'转发…',icon:'group-chat',disabled:!item.available},{id:'multi',label:'多选',icon:'check'},{id:'delete',label:'删除',icon:'trash',danger:true}],{point:{x:event.clientX,y:event.clientY}}); },
        menuAction(action) { const item=this.menuItem;this.menu=null;if(!item)return;if(action==='tags'){this.tagItem=item;this.tagDraft=(item.tags||[]).join('，');this.formError='';}else if(action==='forward')this.openForward([item.id]);else if(action==='multi'){this.multi=true;this.selected=[item.id];}else if(action==='delete')this.remove([item.id]); },
        saveTags() { const tags=[...new Set(this.tagDraft.split(/[,，\n]/).map(tag=>tag.trim()).filter(Boolean))];if(tags.length>10||tags.some(tag=>tag.length>20)){this.formError='最多10个标签，每个最多20个字符';return;}this.$emit('tags',{ids:[this.tagItem.id],tags});this.tagItem=null; },
        removeSelected() { this.remove(this.selected.slice()); },
        remove(ids) { showModal({title:'删除收藏',content:`确定删除这${ids.length}项收藏？原聊天消息会保留。`,success:({confirm})=>{if(confirm&&!this.disposed){this.$emit('delete',ids);this.selected=this.selected.filter(id=>!ids.includes(id));}}}); },
        async openForward(ids) { if(ids.length>20){showToast('单次最多转发20项收藏');return;}if(ids.some(id=>!this.items.find(item=>item.id===id)?.available)){showToast('所选收藏包含已失效的原消息');return;}this.forwardIds=ids.slice();this.recipients=[];this.completed=[];this.formError='';this.recipientKeyword='';this.forwardOpen=true;await this.loadRecipients(); },
        async loadRecipients() { if(this.recipientLoading)return;this.recipientLoading=true;this.recipientError=false;this.formError='';try{const items=await conversationApi.getMine();if(!this.disposed)this.conversations=items||[];}catch(error){this.recipientError=true;this.formError=error.message||'加载会话失败';}finally{this.recipientLoading=false;} },
        toggleRecipient(id) { if(this.completed.length){this.formError='部分内容已发送，请先重试完成本次转发或取消。';return;}if(this.recipients.includes(id))this.recipients=this.recipients.filter(value=>value!==id);else if(this.recipients.length<9)this.recipients.push(id);else this.formError='一次最多选择9个会话'; },
        async source(item) { if(item.conversationId){const result=await messageApi.getHistory(item.conversationId,Number(item.sequence)+1,1);const source=result.messages.find(message=>message.id===item.messageId);if(!source||source.recalledAt)throw Error('原消息已撤回或无法访问');return source;}await messageApi.renewMedia(item.reference);return {type:2,mediaReference:item.reference}; },
        async forward() { if(this.forwarding||!this.recipients.length)return;this.forwarding=true;this.formError='';try{const sources=[];for(const id of this.forwardIds){const item=this.items.find(value=>value.id===id);if(!item)throw Error('收藏已被删除');sources.push({id,source:await this.source(item)});}for(const conversationId of this.recipients)for(const {id,source} of sources){const marker=conversationId+':'+id;if(this.completed.includes(marker))continue;await messageApi.send({conversationId,messageType:source.type,content:source.type===1?source.content:source.mediaReference,extraData:source.extraData});this.completed.push(marker);}this.$emit('used',this.forwardIds.slice());this.forwardOpen=false;showToast('已转发','success');}catch(error){this.formError=(this.completed.length?'部分内容已发送，重试会跳过成功项。':'')+(error.message||'转发失败，请重试');}finally{this.forwarding=false;} }
    }
};
</script>

<style scoped>
.collection-overlay,.collection-sub-overlay { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.08); z-index: 80; padding: 24px; }
.collection-menu-layer { position: absolute; inset: 0; z-index: 81; }
.collection-dialog { display: flex; width: min(850px,100%); height: min(640px,calc(100dvh - 70px)); background: var(--wx-card); border: 1px solid var(--wx-line); border-radius: 8px; overflow: hidden; box-shadow: var(--wx-shadow); }
.collection-sidebar { width: 220px; flex: 0 0 220px; padding-top: 12px; background: var(--wx-nav); border-right: 1px solid var(--wx-line-soft); }
.collection-search { display: flex; align-items: center; gap: 6px; margin: 0 12px 18px; padding: 7px 9px; border-radius: 5px; background: var(--wx-input); --ui-icon-size: 14px; }
.collection-search input { width: 100%; min-width: 0; font-size: 12px; }
.favorite-category { display: flex; align-items: center; gap: 10px; width: 100%; height: 42px; padding: 0 18px; margin: 0; border-radius: 0; font-size: 14px; text-align: left; --ui-icon-size: 18px; }
.favorite-category.selected { background: var(--wx-conversation-selected); color: var(--wx-conversation-selected-title); }
.favorite-category.selected :deep(.ui-icon) { filter: var(--wx-conversation-selected-icon-filter); }
.collection-main { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.collection-heading { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid var(--wx-line-soft); font-size: 14px; }
.collection-heading button { --ui-icon-size: 16px; padding: 4px; }
.collection-list { flex: 1; min-height: 0; }
.favorite-row { display: flex; align-items: center; gap: 10px; width: calc(100% - 48px); padding: 15px 16px; margin: 12px 24px; border-radius: 8px; background: var(--wx-card-muted); text-align: left; }
.favorite-row.selected { background: #d8d8d8; }.im-theme-dark .favorite-row.selected { background: #3c3c3d; }
.favorite-card { flex: 1; min-width: 0; }.collection-content { display: flex; align-items: center; gap: 12px; --ui-icon-size: 36px; }
.collection-text { font-size: 13px; line-height: 1.6; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.collection-image { width: 100px; height: 76px; flex: 0 0 100px; }
.collection-meta { display: flex; justify-content: space-between; gap: 12px; margin-top: 12px; color: var(--wx-text-3); font-size: 12px; }
.collection-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }.collection-tags text { background: var(--wx-input); color: var(--wx-text-2); font-size: 11px; padding: 2px 6px; border-radius: 3px; }
.collection-footer { display: flex; align-items: center; justify-content: flex-end; gap: 12px; min-height: 60px; padding: 10px 20px; border-top: 1px solid var(--wx-line-soft); font-size: 13px; }
.collection-footer button,.collection-sub-actions button { box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 5px; height: 32px; min-height: 32px; padding: 0 14px; margin: 0; border: 1px solid var(--wx-line); border-radius: 4px; font-size: 13px; line-height: 30px; --ui-icon-size: 15px; }
.collection-primary { background: var(--wx-brand)!important; color: #fff!important; border-color: transparent!important; }.collection-danger { color: var(--wx-danger); }
.collection-empty { display: block; padding: 36px 24px; font-size: 13px; color: var(--wx-text-3); }
.collection-check { width: 17px; height: 17px; border: 1px solid var(--wx-line); flex: 0 0 17px; display: grid; place-items: center; font-size: 12px; border-radius: 3px; }.collection-check.checked { background: var(--wx-brand); color: #fff; }
.collection-sub-overlay { z-index: 82; }.collection-sub-dialog { width: 360px; max-width: 100%; padding: 22px; background: var(--wx-card); border: 1px solid var(--wx-line); border-radius: 7px; box-shadow: var(--wx-shadow); }
.collection-sub-title { display: block; font-size: 15px; margin-bottom: 18px; }.collection-sub-dialog input { box-sizing: border-box; height: 40px; min-height: 40px; padding: 9px; font-size: 13px; background: var(--wx-input); border: 1px solid var(--wx-line); border-radius: 4px; }
.collection-hint,.collection-error { display: block; margin: 10px 0; font-size: 12px; line-height: 1.6; color: var(--wx-text-3); }.collection-error { color: var(--wx-danger); }.collection-sub-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 18px; }
.recipient-list { height: 260px; margin-top: 12px; }.recipient-row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 6px; font-size: 13px; text-align: left; }
button[disabled] { opacity: .45; }
@media(max-width:700px){.collection-overlay{padding:10px;}.collection-sidebar{width:150px;flex-basis:150px;}.favorite-row{width:calc(100% - 24px);margin:10px 12px;}.collection-footer{flex-wrap:wrap;}}
</style>
