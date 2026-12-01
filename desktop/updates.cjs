const { createPublicKey, verify, constants, createHash } = require('node:crypto');
const fs = require('node:fs');
const { CancellationToken } = require('builder-util-runtime');

function compareVersions(left, right) {
    const parse = value => {
        if (!/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(value)) throw Error('更新版本号无效');
        return value.split('.').map(Number);
    };
    const a = parse(left), b = parse(right);
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return Math.sign(a[i] - b[i]);
    return 0;
}

function verifyManifest(envelope, publicKey, origin) {
    if (!envelope || typeof envelope.payload !== 'string' || envelope.payload.length > 65536 || typeof envelope.signature !== 'string') throw Error('更新信息无效');
    const bytes = Buffer.from(envelope.payload, 'base64');
    const key = createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048 ||
        !verify('sha256', bytes, { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(envelope.signature, 'base64'))) throw Error('更新签名校验失败，已停止更新');
    const value = JSON.parse(bytes.toString('utf8'));
    compareVersions(value.version, value.version);
    if (value.path !== `IM-Setup-${value.version}-x64.exe` ||
        !/^\/api\/desktop-updates\/windows-x64\/releases\/[a-f0-9-]{36}\/$/i.test(value.feedPath) ||
        !/^[A-Za-z0-9+/]{86}==$/.test(value.sha512) || !/^[A-Za-z0-9+/]{86}==$/.test(value.blockmapSha512) ||
        !Number.isSafeInteger(value.size) || value.size <= 0 || value.size > 300 * 1024 * 1024 ||
        typeof value.releaseNotes !== 'string' || value.releaseNotes.length > 8000) throw Error('更新文件信息无效');
    return { ...value, origin, feedUrl: new URL(value.feedPath, origin).href };
}

function assertUpdateInfo(info, manifest) {
    if (info.packages || info.version !== manifest.version || info.files?.length !== 1 || info.files[0].url !== manifest.path ||
        info.files[0].sha512 !== manifest.sha512 || info.files[0].size !== manifest.size || info.path !== manifest.path || info.sha512 !== manifest.sha512) throw Error('更新文件与签名信息不一致，已停止更新');
}

async function hashFile(file) {
    const hash = createHash('sha512');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('base64');
}

function createDesktopUpdater({ app, dialog, net, updater, getOrigin, getPublicKey, getWindow, beforeInstall, ui, onState = () => {} }) {
    let status = 'idle', approved, pendingFile, checking = false, prompting = false, startTimer;
    let state = { status, version: app.getVersion() };
    let activeDownload;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.disableDifferentialDownload = false;
    updater.disableWebInstaller = true;
    // Nginx's ordinary single-range responses work for both full and differential download.
    updater.requestHeaders = { 'Cache-Control': 'no-cache' };
    const setState = next => { state = { ...state, ...next }; status = state.status; onState({ ...state }); ui?.update({ ...state }); };
    const showUI = async () => {
        if (!ui) return false;
        try { await ui.show({ ...state }); return true; }
        catch (error) { console.error('打开更新界面失败', error.message); return false; }
    };
    const message = options => {
        const window = getWindow();
        return window && !window.isDestroyed() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options);
    };
    const fail = async (error, interactive) => {
        setState({ status: 'error', error: error.message || '更新未完成，请稍后重试', percent: undefined });
        getWindow()?.setProgressBar(-1);
        if (interactive && !await showUI()) await message({ type: 'error', title: '客户端更新', message: '更新未完成', detail: state.error, buttons: ['关闭'] });
    };
    updater.on('error', error => { if (!activeDownload?.cancelled && !checking && status !== 'downloading') fail(error, status === 'installing'); });
    updater.on('download-progress', progress => {
        setState({ status: 'downloading', percent: Math.floor(progress.percent) });
        getWindow()?.setProgressBar(progress.percent / 100);
    });

    async function check({ manual = false, prompt = true } = {}) {
        if (checking || status === 'downloading' || prompting) return state;
        if (status === 'downloaded' && approved?.origin === getOrigin()) {
            if (prompt) await offerRestart(); return state;
        }
        const origin = getOrigin(), publicKey = getPublicKey();
        if (!app.isPackaged || !origin || !publicKey) {
            if (manual) await message({ type: 'info', title: '检查更新', message: !publicKey ? '此安装包尚未配置更新验证信息，请安装支持更新的版本' : '连接服务器后可检查更新', buttons: ['确定'] });
            return state;
        }
        checking = true; approved = undefined; pendingFile = undefined; setState({ status: 'checking', error: '' });
        if (manual) await showUI();
        try {
            const response = await net.fetch(new URL('/api/desktop-updates/windows-x64/latest', origin).href,
                { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
            if (!response.ok) throw Error('无法获取版本信息，请检查服务器连接');
            const text = await response.text(); if (text.length > 100000) throw Error('版本信息过大');
            const result = JSON.parse(text); if (!result.success) throw Error('获取版本信息失败');
            if (getOrigin() !== origin) { setState({ status: 'idle' }); return state; }
            if (!result.data) { setState({ status: 'current' }); if (manual) await current(); return state; }
            const manifest = verifyManifest(result.data, publicKey, origin);
            if (compareVersions(manifest.version, app.getVersion()) <= 0) { setState({ status: 'current' }); if (manual) await current(); return state; }
            updater.setFeedURL({ provider: 'generic', url: manifest.feedUrl, useMultipleRangeRequest: false });
            const resultInfo = await updater.checkForUpdates();
            if (!resultInfo) throw Error('无法检查更新');
            assertUpdateInfo(resultInfo.updateInfo, manifest);
            if (getOrigin() !== origin) { setState({ status: 'idle' }); return state; }
            approved = manifest; setState({ status: 'available', availableVersion: manifest.version, notes: manifest.releaseNotes });
            if (prompt) {
                if (await showUI()) return state;
                prompting = true;
                try {
                    const choice = await message({ type: 'info', title: '发现新版本', message: `${app.getName()} ${manifest.version} 可更新`,
                        detail: manifest.releaseNotes + '\n\n点击下载后可继续聊天，下载完成后由你选择重启更新。', buttons: ['下载更新', '稍后'], defaultId: 0, cancelId: 1 });
                    if (choice.response === 0) { checking = false; await download(); }
                } finally { prompting = false; }
            }
        } catch (error) { await fail(error, manual); }
        finally { checking = false; }
        return state;
    }
    async function current() { if (!await showUI()) await message({ type: 'info', title: '检查更新', message: `当前版本 ${app.getVersion()}，暂无可用更新`, buttons: ['确定'] }); }
    async function offerRestart() {
        if (await showUI()) return;
        const choice = await message({ type: 'info', title: '更新已就绪', message: `${approved.version} 已下载`, detail: '聊天记录和登录配置会保留。保存当前工作后，点击重启更新。', buttons: ['重启并更新', '稍后'], defaultId: 0, cancelId: 1 });
        if (choice.response === 0) await install();
    }
    async function download({ prompt = true } = {}) {
        if (status !== 'available' || !approved || checking || approved.origin !== getOrigin()) return state;
        setState({ status: 'downloading', percent: 0 });
        const cancellation = activeDownload = new CancellationToken();
        if (prompt) await showUI();
        try {
            const files = await updater.downloadUpdate(cancellation);
            if (approved.origin !== getOrigin()) throw Error('服务器已切换，请重新检查更新');
            if (files.length !== 1 || await hashFile(files[0]) !== approved.sha512) throw Error('安装包校验失败，请重新下载');
            if (cancellation.cancelled) { getWindow()?.setProgressBar(-1); setState({ status:'available', percent:undefined }); return state; }
            pendingFile = files[0]; getWindow()?.setProgressBar(-1);
            setState({ status: 'downloaded', percent: 100 });
            if (prompt) await offerRestart();
        } catch (error) {
            pendingFile = undefined;
            if (cancellation.cancelled) { getWindow()?.setProgressBar(-1); setState({ status:'available',percent:undefined,error:'' }); }
            else await fail(error, prompt);
        } finally { if (activeDownload === cancellation) activeDownload = undefined; }
        return state;
    }
    async function install() {
        if (status !== 'downloaded' || !approved || approved.origin !== getOrigin() || !pendingFile) return;
        try {
            if (await hashFile(pendingFile) !== approved.sha512) throw Error('安装包校验失败，请重新下载');
            await ui?.recordRelease({ version:approved.version,notes:approved.releaseNotes });
            setState({ status: 'installing' }); beforeInstall();
            updater.quitAndInstall(true, true);
        } catch (error) { await fail(error, true); }
    }
    function schedule() {
        clearTimeout(startTimer);
        startTimer = setTimeout(() => check(), 5000); startTimer.unref();
    }
    return { check, download, install, cancel: () => { activeDownload?.cancel(); return state; }, schedule, state: () => ({ ...state }), dispose: () => clearTimeout(startTimer) };
}

module.exports = { compareVersions, verifyManifest, assertUpdateInfo, createDesktopUpdater };
