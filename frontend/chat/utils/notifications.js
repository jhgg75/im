const NOTIFICATION_PERMISSION_KEY = 'messageNotificationEnabled';
const MEDIA_PREVIEWS = { 2: '[图片]', 3: '[文件]', 4: '[语音]', 5: '[视频]' };
const SOUND_KEY = 'im-message-sound';
const TONE_KEY = 'im-message-sound-tone';
export const messageSoundChoices = [
    { value: 'clear', label: '清脆', frequencies: [880, 1174], duration: 0.16, interval: 0.12, waveform: 'sine' },
    { value: 'soft', label: '轻柔', frequencies: [523], duration: 0.34, interval: 0, waveform: 'sine' },
    { value: 'bell', label: '双音铃声', frequencies: [1318, 1046], duration: 0.24, interval: 0.18, waveform: 'triangle' }
];
let soundContext;
let lastSoundAt = 0;

export function isMessageSoundEnabled() {
    return uni.getStorageSync?.(SOUND_KEY) !== false;
}

export function getMessageSoundTone() {
    const saved = uni.getStorageSync?.(TONE_KEY);
    return messageSoundChoices.some(choice => choice.value === saved) ? saved : 'clear';
}

export function setMessageSoundTone(tone) {
    if (messageSoundChoices.some(choice => choice.value === tone)) uni.setStorageSync(TONE_KEY, tone);
}

function unlockMessageSound() {
    if (!isMessageSoundEnabled() || typeof window === 'undefined') return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    soundContext ||= new AudioContext();
    if (soundContext.state === 'suspended') soundContext.resume().catch(() => {});
}

export function initializeMessageSound() {
    // #ifdef H5
    window.addEventListener('pointerdown', unlockMessageSound, true);
    window.addEventListener('keydown', unlockMessageSound, true);
    if (window.imDesktop) unlockMessageSound();
    // #endif
}

export function disposeMessageSound() {
    // #ifdef H5
    window.removeEventListener('pointerdown', unlockMessageSound, true);
    window.removeEventListener('keydown', unlockMessageSound, true);
    // #endif
    soundContext?.close().catch(() => {});
    soundContext = undefined;
}

export function setMessageSoundEnabled(enabled) {
    uni.setStorageSync(SOUND_KEY, enabled === true);
    if (enabled) unlockMessageSound();
    else {
        soundContext?.close().catch(() => {});
        soundContext = undefined;
    }
}

export function playMessageSound(preview = false) {
    if (!isMessageSoundEnabled()) return false;
    unlockMessageSound();
    if (!soundContext || soundContext.state !== 'running' || (!preview && Date.now() - lastSoundAt < 1000)) return false;
    lastSoundAt = Date.now();
    const start = soundContext.currentTime;
    const tone = messageSoundChoices.find(choice => choice.value === getMessageSoundTone());
    tone.frequencies.forEach((frequency, index) => {
        const oscillator = soundContext.createOscillator();
        const gain = soundContext.createGain();
        const at = start + index * tone.interval;
        oscillator.type = tone.waveform;
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.12, at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, at + tone.duration - 0.01);
        oscillator.connect(gain);
        gain.connect(soundContext.destination);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(at);
        oscillator.stop(at + tone.duration);
    });
    return true;
}

export function formatMessagePreview(type, content) {
    return MEDIA_PREVIEWS[Number(type)] || (typeof content === 'string' ? content.replace(/\s+/g, ' ').trim() : '');
}

export function notifyIncomingFriendRequest(payload) {
    if (payload?.isNewRequest !== true) return Promise.resolve();
    return notifyIncomingMessage({ shouldNotify: true, senderName: '新的好友申请', content: '你收到了一条新的好友申请' }, '');
}

export async function ensureNotificationPermission() {
    // #ifdef H5
    // PC/Web reminders stay inside IM; do not request permission for OS message toasts.
    return false;
    // #endif

    // #ifdef APP-PLUS
    uni.setStorageSync(NOTIFICATION_PERMISSION_KEY, true);
    return true;
    // #endif

    return false;
}

export async function notifyIncomingMessage(payload, desktopSender = payload?.senderName) {
    // The server evaluates mute preferences for each recipient. All clients share this gate.
    if (payload?.shouldNotify !== true) return;
    const title = payload.senderName || '新消息';
    const body = formatMessagePreview(payload.type, payload.content) || '收到一条新消息';

    // #ifdef H5
    // The desktop host owns taskbar/tray attention, including on the HTTP trial site.
    if (typeof window !== 'undefined') window.imDesktop?.notifyIncomingMessage(desktopSender, desktopSender ? body : '');
    if (typeof window !== 'undefined' && (window.imDesktop || window.matchMedia?.('(min-width: 860px)').matches)) {
        playMessageSound();
    }
    return;
    // #endif

    // #ifdef APP-PLUS
    if (typeof plus !== 'undefined' && plus.push) {
        plus.push.createMessage(body, JSON.stringify(payload), {
            title,
            cover: false
        });
    }
    // #endif
}
