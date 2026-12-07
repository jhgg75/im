const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('node:http');
const { _electron: electron } = require('playwright');

(async () => {
    const profile = await fs.mkdtemp(path.resolve(__dirname, '../../.dbg/image-viewer-interactions-'));
    const images = new Map(), requests = new Map();
    const fixture = createServer((request, response) => {
        const key = new URL(request.url, 'http://localhost').pathname;
        if (images.has(key)) {
            requests.set(key, (requests.get(key) || 0) + 1);
            response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            response.end(images.get(key));
        } else if (key === '/') {
            response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            response.end('<!doctype html><meta charset="utf-8"><title>IM preview acceptance</title><h1>独立图片预览验收</h1>');
        } else { response.writeHead(404); response.end(); }
    });
    await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + fixture.address().port;
    const env = { ...process.env, IM_DESKTOP_SERVER_URL: origin }; delete env.ELECTRON_RUN_AS_NODE;
    const application = await electron.launch({ executablePath: require('electron'),
        args: [path.resolve(__dirname, '..'), '--user-data-dir=' + profile], env });
    let viewer;
    try {
        const chat = await application.firstWindow();
        await chat.getByRole('heading', { name: '独立图片预览验收' }).waitFor();
        await (await application.browserWindow(chat)).evaluate(window => window.hide());
        for (const [name, width, height] of [['wide', 2560, 720], ['tall', 640, 3200], ['small', 64, 48]]) {
            const encoded = await application.evaluate(({ nativeImage }, size) => {
                const pixels = Buffer.alloc(size.width * size.height * 4);
                for (let offset = 0; offset < pixels.length; offset += 4) {
                    pixels[offset] = 200; pixels[offset + 1] = 90; pixels[offset + 2] = 30; pixels[offset + 3] = 255;
                }
                return nativeImage.createFromBitmap(pixels, size).toPNG().toString('base64');
            }, { width, height });
            images.set('/api/messages/media/' + name, Buffer.from(encoded, 'base64'));
        }
        const opening = application.waitForEvent('window');
        await chat.evaluate(urls => window.imDesktop.previewImages({ urls, current: 0 }), [...images.keys()].map(key => origin + key));
        viewer = await opening;
        const nativeWindow = await application.browserWindow(viewer);
        const picture = viewer.locator('#picture');
        await viewer.waitForFunction(() => !document.querySelector('#picture').hidden && document.querySelector('#picture').naturalWidth === 2560);
        const geometry = () => viewer.evaluate(() => {
            const image = document.querySelector('#picture'), canvas = document.querySelector('#canvas');
            const a = image.getBoundingClientRect(), b = canvas.getBoundingClientRect();
            return { image: { left: a.left, top: a.top, width: a.width, height: a.height, right: a.right, bottom: a.bottom },
                canvas: { left: b.left, top: b.top, width: b.width, height: b.height, right: b.right, bottom: b.bottom },
                source: image.src, hidden: image.hidden, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight };
        });
        async function verifyVisible(label) {
            const value = await geometry();
            assert(!value.hidden && value.image.width > 0 && value.image.height > 0, label + ': image has positive visible dimensions');
            assert(value.image.right > value.canvas.left && value.image.left < value.canvas.right
                && value.image.bottom > value.canvas.top && value.image.top < value.canvas.bottom, label + ': image intersects its viewport');
            const visiblePixel = await nativeWindow.evaluate(window => window.capturePage().then(image => {
                const bitmap = image.toBitmap(), size = image.getSize();
                const pixel = (Math.floor((size.height + 42) / 2) * size.width + Math.floor(size.width / 2)) * 4;
                return [...bitmap.subarray(pixel, pixel + 4)];
            }));
            assert(visiblePixel[0] > 150 && visiblePixel[1] > 50 && visiblePixel[1] < 130 && visiblePixel[2] < 70,
                label + ': actual captured pixels contain the image, got ' + visiblePixel.join(','));
            return value;
        }
        await verifyVisible('initial fit');
        for (let attempt = 0; attempt < 3; attempt++) {
            await nativeWindow.evaluate(window => window.maximize());
            await viewer.waitForFunction(() => innerWidth > 1000);
            await viewer.waitForTimeout(150);
            await verifyVisible('maximized ' + attempt);
            await nativeWindow.evaluate(window => window.unmaximize());
            await viewer.waitForFunction(() => innerWidth < 1100);
            await viewer.waitForTimeout(150);
            await verifyVisible('restored ' + attempt);
        }
        await viewer.screenshot({ path: path.join(profile, 'restored-wide.png') });
        const initial = await geometry();
        const anchor = { x: initial.canvas.left + initial.canvas.width * .6, y: initial.canvas.top + initial.canvas.height * .5 };
        const point = value => ({ x: (anchor.x - value.image.left) / value.image.width, y: (anchor.y - value.image.top) / value.image.height });
        await viewer.mouse.move(anchor.x, anchor.y);
        await viewer.mouse.wheel(0, -240);
        await viewer.waitForTimeout(100);
        const zoomed = await geometry();
        assert(zoomed.image.width > initial.image.width, 'Plain wheel without Ctrl must zoom in');
        assert(Math.abs(point(initial).x - point(zoomed).x) < .01, 'Zoom remains anchored to the mouse image point');
        assert.equal(await nativeWindow.evaluate(window => window.webContents.getZoomFactor()), 1, 'Wheel changes image zoom only');
        await viewer.mouse.wheel(0, 240); await viewer.waitForTimeout(100);
        assert((await geometry()).image.width < zoomed.image.width, 'Plain wheel down zooms out');
        await viewer.getByRole('button', { name: '原始尺寸', exact: true }).click();
        await viewer.waitForTimeout(50);
        const beforeDrag = await geometry();
        const center = { x: beforeDrag.canvas.left + beforeDrag.canvas.width / 2, y: beforeDrag.canvas.top + beforeDrag.canvas.height / 2 };
        await viewer.mouse.move(center.x, center.y); await viewer.mouse.down(); await viewer.mouse.move(center.x + 110, center.y); await viewer.mouse.up();
        await viewer.waitForTimeout(50);
        assert((await geometry()).image.left > beforeDrag.image.left + 90, 'Large images can be dragged after zooming');
        await nativeWindow.evaluate(window => window.maximize()); await viewer.waitForTimeout(150);
        await verifyVisible('zoomed and panned maximized');
        await nativeWindow.evaluate(window => window.unmaximize()); await viewer.waitForTimeout(150);
        await verifyVisible('zoomed and panned restored');
        await nativeWindow.evaluate(window => window.minimize());
        await nativeWindow.evaluate(window => window.restore()); await viewer.waitForTimeout(150);
        await verifyVisible('restored from minimized');
        const sourceBeforeTransient = (await geometry()).source;
        await viewer.evaluate(() => { document.querySelector('#canvas').style.display = 'none'; });
        await viewer.waitForTimeout(40);
        await viewer.evaluate(() => { document.querySelector('#canvas').style.display = ''; });
        await viewer.waitForTimeout(50);
        const afterTransient = await verifyVisible('transient zero viewport restored');
        assert.equal(afterTransient.source, sourceBeforeTransient, 'Zero viewport does not replace or clear the selected image');
        await nativeWindow.evaluate(window => window.setSize(520, 420)); await viewer.waitForTimeout(100);
        await verifyVisible('narrow zoomed viewport');
        await nativeWindow.evaluate(window => window.setSize(1000, 780)); await viewer.waitForTimeout(100);
        await verifyVisible('expanded zoomed viewport');
        await viewer.getByRole('button', { name: '适应窗口', exact: true }).click();
        await viewer.getByRole('button', { name: '下一张', exact: true }).click();
        await viewer.waitForFunction(() => document.querySelector('#picture').naturalHeight === 3200 && !document.querySelector('#picture').hidden);
        await nativeWindow.evaluate(window => window.maximize()); await viewer.waitForTimeout(180);
        await verifyVisible('tall maximized');
        await viewer.screenshot({ path: path.join(profile, 'maximized-tall.png') });
        await viewer.getByRole('button', { name: '下一张', exact: true }).click();
        await viewer.waitForFunction(() => document.querySelector('#picture').naturalWidth === 64 && !document.querySelector('#picture').hidden);
        await verifyVisible('small maximized');
        assert(Math.abs((await geometry()).image.width - 64) < 1, 'Small images are not automatically enlarged');
        assert.equal(requests.get('/api/messages/media/wide'), 1, 'Maximizing, restoring and zooming do not reload the protected image');
        assert.equal(await viewer.evaluate(() => typeof window.require), 'undefined');
        assert.equal(await viewer.getByRole('button', { name: '关闭图片', exact: true }).count(), 0);
        await viewer.getByRole('button', { name: '放大', exact: true }).click(); await viewer.waitForTimeout(50);
        assert((await geometry()).image.width > 64, 'Toolbar zoom still works');
        await viewer.getByRole('button', { name: '原始尺寸', exact: true }).click(); await viewer.waitForTimeout(50);
        assert.equal(Math.round((await geometry()).image.width), 64, 'Actual size resets zoom and pan');
        const saved = path.join(profile, 'saved-original.png');
        await application.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, saved);
        await viewer.getByRole('button', { name: '图片另存为', exact: true }).click();
        await viewer.getByText('图片已保存', { exact: true }).waitFor();
        assert.deepEqual(await fs.readFile(saved), images.get('/api/messages/media/small'), 'Zoom and pan do not modify saved image bytes');
        const closed = viewer.waitForEvent('close'); await viewer.keyboard.press('Escape').catch(() => {}); await closed;
        console.log('PASS: native maximize/restore/minimize, zero-size and narrow viewports preserve rendered pixels; plain wheel anchors to cursor; drag, fit, navigation, actual size, byte-exact save and isolated close; evidence ' + profile);
    } finally {
        await application.close();
        await new Promise(resolve => fixture.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
