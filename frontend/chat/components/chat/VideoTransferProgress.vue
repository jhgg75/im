<template>
    <view class="video-transfer" :class="{ 'on-poster': onPoster }">
        <view class="transfer-heading">
            <text class="transfer-label">{{ $ui(label) }}</text>
            <text v-if="percent != null" class="transfer-percent">{{ percent }}%</text>
        </view>
        <view class="transfer-track" role="progressbar" :aria-label="$ui(label)" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent ?? undefined">
            <view class="transfer-fill" :class="{ pending: percent == null }" :style="percent == null ? undefined : { width: percent + '%' }" />
        </view>
        <view v-if="total > 0 || cancelLabel" class="transfer-footer">
            <text v-if="total > 0" class="transfer-bytes"><template v-if="received != null"><text class="transfer-size">{{ formatFileSize(received) }}</text> / </template><text class="transfer-size">{{ formatFileSize(total) }}</text></text>
            <button v-if="cancelLabel" class="transfer-cancel" role="button" tabindex="0" :aria-label="$ui(cancelLabel)"
                @click.stop="$emit('cancel')" @keydown.enter.stop.prevent="$emit('cancel')" @keydown.space.stop.prevent="$emit('cancel')">{{ $ui(onPoster ? '取消' : cancelLabel) }}</button>
        </view>
    </view>
</template>

<script setup>
import { formatFileSize } from '@/utils/fileSize.js';

defineProps({ label: { type: String, required: true }, percent: Number, received: Number, total: Number, cancelLabel: String, onPoster: Boolean });
defineEmits(['cancel']);
</script>

<style scoped>
.video-transfer {
    box-sizing: border-box;
    width: min(222px, 61vw);
    max-width: 100%;
    padding: 12px 14px 8px;
    border: 1px solid var(--wx-line);
    border-radius: 9px;
    background: var(--wx-card);
    color: var(--wx-text);
    text-align: start;
    font-variant-numeric: tabular-nums;
}
.transfer-heading, .transfer-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.transfer-heading { line-height: 19px; }
.transfer-label { font-size: 13px; font-weight: 500; }
.transfer-percent, .transfer-bytes { color: var(--wx-text-2); font-size: 11px; }
.transfer-track { height: 4px; margin: 8px 0 4px; overflow: hidden; border-radius: 2px; background: var(--wx-line); }
.transfer-fill { height: 100%; border-radius: inherit; background: var(--wx-brand); }
.transfer-fill.pending { width: 32%; animation: transfer-wait 1.3s ease-in-out infinite alternate; }
.transfer-footer { min-height: 22px; line-height: 16px; }
.transfer-bytes { min-width: 0; overflow-wrap: anywhere; }
.transfer-size { white-space: nowrap; }
.transfer-cancel { flex: none; margin: 0 -4px 0 auto; padding: 3px 4px; border: 0; border-radius: 3px; color: var(--wx-text-2); background: transparent; font-size: 12px; line-height: 18px; cursor: pointer; }
.transfer-cancel::after { border: 0; }
.transfer-cancel:hover, .transfer-cancel:focus-visible { background: var(--wx-card-muted); color: var(--wx-text); }
.video-transfer.on-poster {
    z-index: 1;
    align-self: end;
    width: 100%;
    padding: 18px 10px 5px;
    border: 0;
    border-radius: 0;
    background: linear-gradient(to bottom, transparent, rgb(0 0 0 / 74%) 25%, rgb(0 0 0 / 86%));
    color: #fff;
}
.on-poster .transfer-percent, .on-poster .transfer-bytes, .on-poster .transfer-cancel { color: #fff; }
.on-poster .transfer-track { background: rgb(255 255 255 / 38%); }
.on-poster .transfer-cancel:hover, .on-poster .transfer-cancel:focus-visible { background: rgb(255 255 255 / 18%); }
@keyframes transfer-wait { to { transform: translateX(205%); } }
@media (prefers-reduced-motion: reduce) { .transfer-fill.pending { animation: none; } }
</style>
