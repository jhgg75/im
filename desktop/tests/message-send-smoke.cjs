const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright');
module.exports = async ({ base, owner, peer, password, api, wire, work }) => {
    const webRoot = path.resolve('frontend/chat/dist/build/h5'), sockets = new Set();
    const web = http.createServer(async (request, response) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (pathname.startsWith('/api/') || pathname.startsWith('/hubs/')) {
            const upstream = http.request(base + request.url, { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, remote => { response.writeHead(remote.statusCode, remote.headers); remote.pipe(response); });
            upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); }); request.pipe(upstream); return;
        }
        if (pathname === '/static/runtime-config.js') { response.setHeader('Content-Type', 'text/javascript'); response.end('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true}'); return; }
        const file = path.resolve(webRoot, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
        if (!file.startsWith(webRoot + path.sep)) { response.writeHead(403); response.end(); return; }
        try { const bytes = await fs.readFile(file); response.setHeader('Content-Type', ({ '.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml','.json':'application/json' })[path.extname(file)] || 'application/octet-stream'); response.end(bytes); }
        catch { response.writeHead(404); response.end(); }
    });
    web.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    web.on('upgrade', (request, socket, head) => {
        const upstream = http.request(base + request.url, { headers: { ...request.headers, host: new URL(base).host } });
        upstream.on('upgrade', (response, remote, remoteHead) => {
            socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).map(([key,value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
            if (head.length) remote.write(head); if (remoteHead.length) socket.write(remoteHead);
            socket.pipe(remote); remote.pipe(socket); socket.on('error', () => remote.destroy()); remote.on('error', () => socket.destroy());
        }); upstream.on('error', () => socket.destroy()); upstream.on('response', () => socket.destroy()); upstream.end();
    });
    await new Promise(done => web.listen(0, '127.0.0.1', done));
    const webBase = 'http://127.0.0.1:' + web.address().port;
    const group = await api(owner, '/api/conversations/group', { title: '连续发送交互验收', initialMembers: [peer.userId] });
    const alternate = await api(owner, '/api/conversations/group', { title: '切换会话验收', initialMembers: [peer.userId] });
    const entry = path.join(work, 'chat-shell.cjs');
    await fs.writeFile(entry, "const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{const window=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});window.loadURL(process.env.IM_CHAT_TEST_URL);window.showInactive();});");
    const env = { ...process.env, IM_CHAT_TEST_URL: webBase }; delete env.ELECTRON_RUN_AS_NODE;
    let application, page, release;
    async function until(predicate) { for (let i=0;i<160;i++) { if (await predicate()) return; await new Promise(done=>setTimeout(done,50)); } throw Error('Expected send result did not arrive'); }
    const history = () => wire(peer, '/api/messages/history', 'history', { conversationId: group.id, count: 100 });
    try {
        application = await electron.launch({ executablePath: require('electron'), args:[entry,'--user-data-dir='+path.join(work,'chat-profile')], env });
        page = await application.firstWindow(); page.setDefaultTimeout(20000); const errors=[]; page.on('pageerror', error=>errors.push(error.message));
        await page.locator('uni-input[aria-label="用户名"] input').fill(owner.username);
        await page.locator('uni-input[aria-label="密码"] input').fill(password);
        await page.locator('.submit-btn').click();
        await page.locator('.conversation-row').filter({hasText:group.title}).click();
        await page.locator('.message-stack-wrap:not(.initial-positioning)').waitFor();
        await require('./composer-smoke.cjs')({page});
        const input=page.locator('.composer-input[contenteditable="true"]'), value=()=>input.evaluate(element=>element.value);
        await input.fill('[微笑]普通输入');
        await input.locator('img').evaluate(image=>image.dataset.retained='yes');
        await input.pressSequentially('保持原节点');
        assert.equal(await input.locator('img').getAttribute('data-retained'),'yes','Ordinary typing must retain the existing emoji DOM');
        let calls=0; const gate=new Promise(done=>{release=done;});
        await page.route('**/api/messages',async route=>{calls++; if(calls===1) await gate; await route.continue();});
        const texts=['连续消息 A','连续消息 B','连续消息 C','连续消息 D','连续消息 E'];
        for(const text of texts) {
            await input.fill(text); await input.press('Enter');
            assert.equal(await value(),'','Each accepted send clears immediately, without waiting for the network');
            await page.locator('.bubble.mine').filter({hasText:text}).waitFor();
        }
        await until(()=>calls===1);
        assert.equal(calls,1,'Queued text sends must not race requests');
        await input.fill('下一条尚未发送的草稿[微笑]');
        release(); release=null;
        await until(async()=>{const items=(await history()).messages;return texts.every(text=>items.filter(item=>item.content===text).length===1);});
        await page.waitForFunction(()=>document.querySelectorAll('.message-send-pending').length===0);
        assert.equal(calls,texts.length); assert.equal(await value(),'下一条尚未发送的草稿[微笑]');
        console.log('PASS UI: instant draft clearing and local bubbles, five ordered sends, no duplicate rows, next draft and emoji nodes retained');
        await input.fill('文字和图片一起发送');
        await input.evaluate(element=>{
            const raw=atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
            const file=new File([Uint8Array.from(raw,character=>character.charCodeAt(0))],'send-batch.png',{type:'image/png'});
            const clipboardData=new DataTransfer();clipboardData.items.add(file);
            element.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
        });
        await page.locator('.pasted-image').waitFor(); await input.press('Enter');
        assert.equal(await value(),''); await input.fill('图片上传时继续写下一条');
        await page.locator('.pasted-image').waitFor({state:'hidden'});
        await until(async()=>{const items=(await history()).messages;return items.some(item=>item.type===2)&&items.filter(item=>item.content==='文字和图片一起发送').length===1;});
        assert.equal(await value(),'图片上传时继续写下一条');
        console.log('PASS UI: text and pasted-image batch sends preserve the subsequent draft');
        await page.unroute('**/api/messages'); let fail=true,retries=0;
        await page.route('**/api/messages',async route=>{retries++; if(fail){fail=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({success:false,message:'模拟发送失败'})});}else await route.continue();});
        await input.fill('失败后单独重试'); await input.press('Enter'); await input.fill('失败也不能覆盖的新草稿');
        const retry=page.locator('.message-send-retry'); await retry.waitFor();
        const localId=await retry.evaluate(element=>element.closest('.message-row').id.slice('message-'.length));
        await retry.click(); await retry.waitFor({state:'hidden'});
        await until(async()=>(await history()).messages.some(item=>item.id===localId));
        assert.equal(retries,2); assert.equal((await history()).messages.filter(item=>item.content==='失败后单独重试').length,1);
        assert.equal(await value(),'失败也不能覆盖的新草稿');
        console.log('PASS UI: failed send retries its original ID and leaves the newer draft unchanged');
        await page.unroute('**/api/messages'); const switchGate=new Promise(done=>{release=done;}); let held=false;
        await page.route('**/api/messages',async route=>{if(!held){held=true;await switchGate;}await route.continue();});
        for(const text of ['切换前消息一','切换前消息二']){await input.fill(text);await input.press('Enter');}
        await page.locator('.conversation-row').filter({hasText:alternate.title}).click(); release();release=null;
        await until(async()=>(await history()).messages.filter(item=>item.content.startsWith('切换前消息')).length===2);
        await page.locator('.conversation-row').filter({hasText:group.title}).click();
        await page.locator('.bubble.mine').filter({hasText:'切换前消息二'}).waitFor();
        await page.screenshot({path:path.join(work,'message-send-desktop.png'),animations:'disabled',timeout:60000});
        await page.setViewportSize({width:390,height:844});
        await page.locator('.conversation-row').filter({hasText:group.title}).click();
        const mobile=page.locator('textarea.composer-input'); await mobile.waitFor();
        await mobile.fill('移动端连续发送一'); await mobile.press('Enter'); assert.equal(await mobile.inputValue(),'');
        await mobile.fill('移动端连续发送二'); await mobile.press('Enter'); assert.equal(await mobile.inputValue(),'');
        await until(async()=>(await history()).messages.filter(item=>item.content.startsWith('移动端连续发送')).length===2);
        assert.deepEqual(errors,[]);
        console.log('PASS UI: accepted work survives conversation changes; mobile uses the same immediate-clear and ordered-send logic');
    } catch(error) { if(page) await page.screenshot({path:path.join(work,'message-send-failure.png')}).catch(()=>{}); throw error; }
    finally { release?.(); if(application) await application.close(); for(const socket of sockets)socket.destroy();web.closeAllConnections();await new Promise(done=>web.close(done)); }
};
