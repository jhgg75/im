<template>
    <div ref="stage" class="message-video" @fullscreenchange="syncFullscreen">
        <component :is="'video'" ref="player" class="video-stream" preload="none" playsinline
            :controls="started" controlslist="nofullscreen" @error="handleMediaError" />
        <component :is="'button'" v-if="!started || loading" type="button" class="video-start"
            :disabled="loading" :aria-label="$ui(failed ? '重试播放视频' : '播放视频')" @click.stop="start">
            <span v-if="!loading && !failed" class="video-play-icon" aria-hidden="true" />
            <span v-else>{{ $ui(loading ? '加载中…' : '重试播放') }}</span>
        </component>
        <component :is="'button'" type="button" class="video-fullscreen" @click.stop="toggleFullscreen">
            {{ $ui(fullscreen ? '退出全屏' : '全屏') }}
        </component>
    </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import { showToast } from '@/utils/request.js';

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
let attempt = 0;
let resumeTime = 0;

async function start() {
    const video = player.value;
    if (!props.active || loading.value || !video) return;
    const current = ++attempt;
    const refresh = failed.value;
    loading.value = true;
    failed.value = false;
    try {
        const src = await props.resolveSource(refresh);
        if (current !== attempt || !props.active) return;
        if (!src) throw Error('视频已不可用');
        video.src = src;
        if (resumeTime > 0) video.currentTime = resumeTime;
        await video.play();
        if (current === attempt) started.value = true;
    } catch {
        if (current === attempt) {
            started.value = false;
            failed.value = true;
        }
    } finally {
        if (current === attempt) loading.value = false;
    }
}

function handleMediaError() {
    if (!started.value || loading.value || !props.active) return;
    resumeTime = player.value.currentTime;
    started.value = false;
    failed.value = true;
    if (Date.parse(props.expiresAt) <= Date.now()) void start();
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
    const video = player.value;
    if (video?.hasAttribute('src')) {
        video.pause();
        video.removeAttribute('src');
        video.load();
    }
    if (document.fullscreenElement === stage.value) void document.exitFullscreen().catch(() => {});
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
</style>
