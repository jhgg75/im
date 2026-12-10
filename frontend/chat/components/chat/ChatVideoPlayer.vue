<template>
    <div ref="stage" class="message-video" :class="{ 'video-compact': !hasSource, 'landscape-preview': !hasSource && posterReady && posterRatio >= 1, 'portrait-preview': !hasSource && posterReady && posterRatio < 1 }"
        :style="{ '--poster-ratio': posterRatio }" @fullscreenchange="syncFullscreen">
        <component :is="'video'" v-show="hasSource" ref="player" class="video-stream" preload="none" playsinline
            :controls="hasSource" controlslist="nofullscreen" @loadeddata="mediaReady" @error="handleMediaError" />
        <div v-if="!hasSource" class="video-preview">
            <component :is="'button'" v-show="posterReady || !transferring" type="button" class="video-card"
                :class="{ 'with-poster': posterReady }" :disabled="transferring"
                :aria-label="$ui(failure ? '重试播放视频' : '播放视频')" @click.stop="start">
                <component :is="'img'" v-if="poster" :src="poster" alt="" decoding="async" draggable="false" class="video-poster"
                    @load="posterLoaded" @error="posterFailed" />
                <template v-if="!transferring">
                    <span class="video-glyph" aria-hidden="true"><span class="play-triangle" /></span>
                    <span class="video-card-copy">
                        <span v-if="!posterReady || failure" class="video-title">{{ $ui(failure ? '重试播放' : '视频') }}</span>
                        <span v-if="failure || details" class="video-detail">{{ failure ? $ui(failure) : details }}</span>
                    </span>
                </template>
            </component>
            <VideoTransferProgress v-if="download" :on-poster="posterReady" :label="download.percent == null ? '准备下载视频' : '正在下载视频'"
                :percent="download.percent" :received="download.received" :total="download.total || size" cancel-label="取消下载" @cancel="cancelDownload" />
            <VideoTransferProgress v-else-if="busy" :on-poster="posterReady" label="正在打开视频" />
        </div>
        <component :is="'button'" v-if="hasSource" type="button" class="video-fullscreen" :class="{ expanded: fullscreen }"
            :aria-label="$ui(fullscreen ? '退出全屏' : '全屏')" :title="$ui(fullscreen ? '退出全屏' : '全屏')" @click.stop="toggleFullscreen">
            <span aria-hidden="true" />
        </component>
    </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { showToast } from '@/utils/request.js';
import { formatFileSize } from '@/utils/fileSize.js';
import { cancelDesktopVideoDownload, desktopVideoSupported, getDesktopVideoDownload } from '@/utils/desktopCache.js';
import VideoTransferProgress from './VideoTransferProgress.vue';

const props = defineProps({
    messageId: { type: String, required: true }, active: Boolean, expiresAt: String, duration: Number, size: Number,
    resolvePoster: { type: Function, required: true }, resolveSource: { type: Function, required: true }
});
const stage = ref(null), player = ref(null);
const hasSource = ref(false), busy = ref(false), failure = ref(''), fullscreen = ref(false);
const localDownload = desktopVideoSupported();
const download = computed(() => localDownload ? getDesktopVideoDownload(props.messageId) : null);
const transferring = computed(() => busy.value || !!download.value);
const poster = ref(''), posterReady = ref(false), posterRatio = ref(16 / 9), nearViewport = ref(false);
let posterObserver, posterRevision = 0, renewedPoster = false;
async function loadPoster() {
    const revision = ++posterRevision;
    if (!nearViewport.value || !props.active || poster.value) return;
    try {
        const url = await props.resolvePoster();
        if (revision === posterRevision) poster.value = url || '';
    } catch { /* The video remains playable if the cover is unavailable. */ }
}
function posterLoaded(event) {
    const image = event.target;
    if (!poster.value || !image.naturalWidth || !image.naturalHeight) return;
    posterRatio.value = Math.max(0.56, Math.min(2.15, image.naturalWidth / image.naturalHeight));
    posterReady.value = true;
}
function posterFailed() {
    poster.value = '';
    posterReady.value = false;
    if (!renewedPoster && Date.parse(props.expiresAt) <= Date.now() + 15000) {
        renewedPoster = true;
        void loadPoster();
    }
}
onMounted(() => {
    if (typeof IntersectionObserver === 'undefined') { nearViewport.value = true; return; }
    posterObserver = new IntersectionObserver(entries => { nearViewport.value = entries.some(entry => entry.isIntersecting); },
        { rootMargin: '96px' });
    posterObserver.observe(stage.value);
});
watch([nearViewport, () => props.active, () => props.messageId], ([near, active, id], previous) => {
    if (!active || id !== previous?.[2]) {
        ++posterRevision;
        poster.value = ''; posterReady.value = false; renewedPoster = false;
    }
    if (near && active && !poster.value) void loadPoster();
});
const details = computed(() => {
    const seconds = Math.round(props.duration || 0);
    const time = seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '';
    return [time, props.size > 0 ? formatFileSize(props.size) : ''].filter(Boolean).join(' · ');
});
let attempt = 0, resumeTime = 0, openTimer, preparing, releaseSource;

function mediaReady() { clearTimeout(openTimer); }

function clearMedia() {
    mediaReady();
    hasSource.value = false;
    const video = player.value;
    if (video?.hasAttribute('src')) {
        video.pause();
        video.removeAttribute('src');
        video.load();
    }
    releaseSource?.();
    releaseSource = undefined;
    if (document.fullscreenElement === stage.value && stage.value) void document.exitFullscreen().catch(() => {});
}

function describeFailure(error) {
    const message = String(error?.message || '').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
    if (/ENOSPC/.test(message)) return '磁盘空间不足，请清理后重试';
    if (/EACCES|EPERM|EROFS/.test(message)) return '无法写入视频缓存，请检查存储目录';
    if (error?.name === 'TimeoutError' || /timeout/i.test(message)) return '视频下载超时，请重试';
    if (/[\u3400-\u9fff]/.test(message)) return message;
    return hasSource.value ? '视频无法播放，请重试' : '视频下载中断，请重试';
}

async function start() {
    if (!props.active || busy.value || download.value || !player.value) return;
    const current = ++attempt;
    const refresh = !!failure.value;
    const controller = new AbortController();
    preparing = controller;
    busy.value = true;
    failure.value = '';
    try {
        const source = await props.resolveSource(refresh, controller.signal);
        if (current !== attempt || !props.active || document.hidden) { source?.release?.(true); return; }
        if (!source?.url) throw Error('视频已撤回或不可用');
        releaseSource = source.release;
        hasSource.value = true;
        await nextTick();
        if (current !== attempt) return;
        const video = player.value;
        video.src = source.url;
        if (resumeTime > 0) video.currentTime = resumeTime;
        if (localDownload) openTimer = setTimeout(() => {
            if (current === attempt && video.readyState < 2) handleMediaError();
        }, 15000);
        try { await video.play(); }
        catch (error) {
            if (video.error || !['AbortError', 'NotAllowedError'].includes(error.name)) throw error;
        }
    } catch (error) {
        if (current === attempt) {
            if (error.name !== 'AbortError') failure.value = describeFailure(error);
            clearMedia();
        }
    } finally {
        if (current === attempt) { preparing = undefined; busy.value = false; }
    }
}

function handleMediaError() {
    if (!hasSource.value || !props.active || !player.value?.hasAttribute('src')) return;
    resumeTime = player.value.currentTime || 0;
    ++attempt;
    busy.value = false;
    failure.value = '视频无法播放，请重试';
    clearMedia();
    if (!localDownload && Date.parse(props.expiresAt) <= Date.now()) void start();
}

function syncFullscreen() { fullscreen.value = document.fullscreenElement === stage.value; }
async function toggleFullscreen() {
    try {
        if (fullscreen.value) await document.exitFullscreen();
        else if (document.fullscreenEnabled && stage.value.requestFullscreen) await stage.value.requestFullscreen();
        else if (player.value.webkitEnterFullscreen) player.value.webkitEnterFullscreen();
        else showToast('当前设备无法进入视频全屏');
    } catch { showToast('当前设备无法进入视频全屏'); }
}

function leavePlayer() {
    ++attempt;
    preparing?.abort();
    preparing = undefined;
    busy.value = false;
    failure.value = '';
    resumeTime = 0;
    clearMedia();
}

function cancelDownload() {
    cancelDesktopVideoDownload(props.messageId);
    leavePlayer();
}

watch(() => props.active, active => { if (!active) leavePlayer(); });
onBeforeUnmount(() => { ++posterRevision; posterObserver?.disconnect(); leavePlayer(); });
</script>

<style scoped>
.message-video { position: relative; }
.message-video.video-compact { width: min(222px, 61vw); max-width: 100%; }
.desktop-chat .video-compact.landscape-preview { width: min(360px, 40vw); }
.message-video.video-compact.portrait-preview { width: min(154px, 48vw); }
.video-preview { display: grid; grid-template-columns: minmax(0, 1fr); overflow: hidden; border-radius: 9px; isolation: isolate; }
.video-preview > * { grid-area: 1 / 1; }
.message-video:fullscreen { width: 100vw !important; height: 100vh !important; border-radius: 0; background: #111; }
.video-stream { display: block; width: 100%; height: 100%; object-fit: contain; }
.video-card { position: relative; overflow: hidden; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; min-height: 66px; margin: 0; padding: 12px 14px; border: 1px solid var(--wx-line); border-radius: 9px; background: var(--wx-card); color: var(--wx-text); font: inherit; text-align: start; cursor: pointer; }
.video-card:hover { background: var(--wx-card-muted); }
.video-card:focus-visible, .video-fullscreen:focus-visible { outline: 2px solid var(--wx-brand); outline-offset: -2px; }
.video-glyph { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border: 1px solid var(--wx-line); border-radius: 50%; background: var(--wx-card-muted); color: var(--wx-text-2); }
.play-triangle { width: 0; height: 0; margin-inline-start: 2px; border-style: solid; border-width: 5px 0 5px 8px; border-color: transparent transparent transparent currentColor; }
.video-card-copy { display: grid; gap: 3px; min-width: 0; }
.video-title { font-size: 14px; font-weight: 500; line-height: 20px; }
.video-detail { color: var(--wx-text-2); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.video-poster { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; }
.video-card.with-poster { aspect-ratio: var(--poster-ratio); min-height: 0; justify-content: center; padding: 0; border: 0; background: #202322; }
.with-poster .video-poster { opacity: 1; }
.with-poster .video-glyph { position: relative; width: 38px; height: 38px; border: 1px solid rgb(255 255 255 / 76%); background: rgb(0 0 0 / 43%); color: #fff; }
.with-poster .play-triangle { border-width: 6px 0 6px 10px; }
.with-poster .video-card-copy { position: absolute; inset: auto 0 0; justify-items: end; padding: 18px 9px 6px; background: linear-gradient(transparent, rgb(0 0 0 / 58%)); color: #fff; }
.with-poster .video-detail { color: #fff; text-shadow: 0 1px 2px rgb(0 0 0 / 60%); }
.video-card:disabled { cursor: default; }
.video-fullscreen { display: grid; place-items: center; position: absolute; top: 6px; right: 6px; width: 30px; height: 30px; margin: 0; padding: 0; border: 0; border-radius: 6px; color: white; background: rgb(0 0 0 / 55%); cursor: pointer; }
.video-fullscreen span { position: relative; display: block; width: 14px; height: 14px; }
.video-fullscreen span::before, .video-fullscreen span::after { position: absolute; width: 6px; height: 6px; content: ''; }
.video-fullscreen span::before { top: 0; left: 0; border-top: 2px solid; border-left: 2px solid; }
.video-fullscreen span::after { bottom: 0; right: 0; border-bottom: 2px solid; border-right: 2px solid; }
.video-fullscreen.expanded span::before, .video-fullscreen.expanded span::after { transform: rotate(180deg); }
</style>
