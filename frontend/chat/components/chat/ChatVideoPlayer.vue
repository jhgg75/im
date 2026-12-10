<template>
    <div ref="stage" class="message-video" @fullscreenchange="syncFullscreen">
        <component :is="'video'" ref="player" class="video-stream" preload="none" playsinline
            :controls="started" controlslist="nofullscreen" @error="handleMediaError" />
        <div v-if="loading" class="video-loading">
            <span role="status">{{ $ui(localDownload ? '下载中 {n0}%' : '加载中…', { n0: percent }) }}</span>
            <component :is="'button'" v-if="localDownload" type="button" class="video-cancel" @click.stop="stop">
                {{ $ui('取消下载') }}
            </component>
        </div>
        <component :is="'button'" v-else-if="!started" type="button" class="video-start"
            :aria-label="$ui(failed ? '重试播放视频' : '播放视频')" @click.stop="start">
            <span v-if="!failed" class="video-play-icon" aria-hidden="true" />
            <span v-else>{{ $ui('重试播放') }}</span>
        </component>
        <component :is="'button'" type="button" class="video-fullscreen" @click.stop="toggleFullscreen">
            {{ $ui(fullscreen ? '退出全屏' : '全屏') }}
        </component>
    </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import { showToast } from '@/utils/request.js';
import { desktopVideoSupported } from '@/utils/desktopCache.js';

const props = defineProps({
    active: Boolean,
    expiresAt: String,
    resolveSource: { type: Function, required: true }
});
const stage = ref(null);
const player = ref(null);
const started = ref(false);
const loading = ref(false);
const failed = ref(false);
const fullscreen = ref(false);
const percent = ref(0);
const localDownload = desktopVideoSupported();
let attempt = 0;
let resumeTime = 0;
let preparing, releaseSource;

async function start() {
    const video = player.value;
    if (!props.active || loading.value || !video) return;
    const current = ++attempt;
    const refresh = failed.value;
    const controller = new AbortController();
    preparing = controller;
    percent.value = 0;
    loading.value = true;
    failed.value = false;
    try {
        const source = await props.resolveSource(refresh, controller.signal, progress => {
            if (current === attempt) percent.value = progress;
        });
        if (current !== attempt || !props.active) { source?.release?.(); return; }
        if (!source) throw Error('视频已不可用');
        releaseSource?.();
        releaseSource = source.release;
        video.src = source.url;
        if (resumeTime > 0) video.currentTime = resumeTime;
        try { await video.play(); }
        catch (error) {
            if (error.name !== 'AbortError' || video.error) throw error;
        }
        if (current === attempt) started.value = true;
    } catch (error) {
        if (current === attempt) {
            releaseSource?.();
            releaseSource = undefined;
            started.value = false;
            failed.value = true;
            if (localDownload) showToast(error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''));
        }
    } finally {
        if (current === attempt) { preparing = undefined; loading.value = false; }
    }
}

function handleMediaError() {
    if (!started.value || loading.value || !props.active) return;
    resumeTime = player.value.currentTime;
    started.value = false;
    failed.value = true;
    if (localDownload) { releaseSource?.(); releaseSource = undefined; }
    else if (Date.parse(props.expiresAt) <= Date.now()) void start();
}

function syncFullscreen() {
    fullscreen.value = document.fullscreenElement === stage.value;
}

async function toggleFullscreen() {
    try {
        if (document.fullscreenElement === stage.value) await document.exitFullscreen();
        else if (document.fullscreenEnabled && stage.value.requestFullscreen) await stage.value.requestFullscreen();
        else if (player.value.webkitEnterFullscreen) player.value.webkitEnterFullscreen();
        else showToast('当前设备无法进入视频全屏');
    } catch { showToast('当前设备无法进入视频全屏'); }
}

function stop() {
    ++attempt;
    preparing?.abort();
    preparing = undefined;
    const video = player.value;
    if (video?.hasAttribute('src')) {
        video.pause();
        video.removeAttribute('src');
        video.load();
    }
    if (document.fullscreenElement === stage.value) void document.exitFullscreen().catch(() => {});
    releaseSource?.();
    releaseSource = undefined;
    resumeTime = 0;
    loading.value = false;
    failed.value = false;
    started.value = false;
}
watch(() => props.active, active => { if (!active) stop(); });
onBeforeUnmount(stop);
</script>

<style scoped>
.message-video { position: relative; }
.message-video:fullscreen { width: 100vw !important; height: 100vh !important; border-radius: 0; }
.video-stream { display: block; width: 100%; height: 100%; object-fit: contain; }
.video-start, .video-fullscreen {
    position: absolute;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 0 10px;
    border: 0;
    color: #fff;
    background: rgb(0 0 0 / 64%);
    font-size: 12px;
    line-height: 1;
    cursor: pointer;
}
.video-start { inset: 50% auto auto 50%; min-width: 46px; height: 46px; border-radius: 24px; transform: translate(-50%, -50%); }
.video-fullscreen { top: 8px; right: 8px; height: 28px; border-radius: 4px; }
.video-play-icon { margin-left: 3px; border: solid transparent; border-width: 8px 0 8px 12px; border-left-color: #fff; }
.video-loading {
    position: absolute;
    inset: 50% auto auto 50%;
    display: flex;
    align-items: center;
    gap: 10px;
    transform: translate(-50%, -50%);
    white-space: nowrap;
    color: #fff;
    font-size: 12px;
}
.video-cancel { padding: 5px 8px; border: 1px solid #656565; border-radius: 4px; color: #fff; background: #272727; cursor: pointer; }
</style>
