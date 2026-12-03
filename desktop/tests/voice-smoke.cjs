const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('node:http');

(async () => {
    const work = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/voice-smoke-'));
    const fixture = createServer((_request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end('<!doctype html><title>Voice fixture</title><h1>Voice fixture</h1><iframe src="/frame"></iframe>');
    });
    await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + fixture.address().port;
    const env = { ...process.env, IM_DESKTOP_SERVER_URL: origin };
    delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: require('electron'),
        args: [path.resolve(__dirname, '..'), '--user-data-dir=' + work, '--use-fake-device-for-media-stream'], env });
    try {
        const page = await application.firstWindow();
        await page.getByRole('heading', { name: 'Voice fixture', exact: true }).waitFor();
        await application.evaluate(({ dialog }) => {
            process.voicePromptResponses = [1, 0]; process.voicePromptCount = 0;
            dialog.showMessageBox = async (_window, options) => {
                if (options.title !== '麦克风权限') throw Error('Unexpected permission prompt');
                process.voicePromptCount++;
                return { response: process.voicePromptResponses.shift() ?? 1 };
            };
        });
        const result = await page.evaluate(async () => {
            const request = async options => {
                try { const stream = await navigator.mediaDevices.getUserMedia(options); stream.getTracks().forEach(track => track.stop()); return 'allowed'; }
                catch (error) { return error.name; }
            };
            const denied = await request({ audio: true });
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream);
            const chunks = [];
            recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
            const recorded = new Promise(resolve => { recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType })); });
            recorder.start();
            await new Promise(resolve => setTimeout(resolve, 1200));
            recorder.stop();
            const blob = await recorded;
            stream.getTracks().forEach(track => track.stop());
            const audio = new Audio(URL.createObjectURL(blob));
            await new Promise((resolve, reject) => { audio.onloadeddata = resolve; audio.onerror = reject; });
            await audio.play(); audio.pause();
            return { secure: isSecureContext, denied, bytes: blob.size, mime: blob.type, audioTracks: stream.getAudioTracks().length,
                repeated: await request({ audio: true }), video: await request({ video: true }),
                mixed: await request({ audio: true, video: true }) };
        });
        assert.equal(result.secure, true);
        assert.equal(result.denied, 'NotAllowedError');
        assert(result.bytes > 1000);
        assert.match(result.mime, /audio\/webm/);
        assert.equal(result.audioTracks, 1);
        assert.equal(result.repeated, 'allowed');
        assert.equal(result.video, 'NotAllowedError');
        assert.equal(result.mixed, 'NotAllowedError');
        const frame = page.frames().find(item => item.parentFrame());
        const subframe = await frame.evaluate(async () => {
            try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.getTracks().forEach(track => track.stop()); return 'allowed'; }
            catch (error) { return error.name; }
        });
        assert.equal(subframe, 'NotAllowedError');
        assert.equal(await application.evaluate(() => process.voicePromptCount), 2);
        console.log('PASS: actual Electron audio consent, refusal, synthetic MediaRecorder recording/playback, repeat access; camera, mixed media and iframe denied');
    } finally {
        await application.close();
        await new Promise(resolve => fixture.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
