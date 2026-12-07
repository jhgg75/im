const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const {_electron:electron}=require('playwright');

module.exports=async({base,manager,peer,password,admin,api,wire,sql,taskRoute,work})=>{
    const sockets=new Set(),chatRoot=path.resolve('frontend/chat/dist/build/h5'),adminRoot=path.resolve('frontend/admin/dist');
    const web=http.createServer(async(request,response)=>{
        const pathname=new URL(request.url,'http://localhost').pathname;
        if(pathname.startsWith('/api/')||pathname.startsWith('/hubs/')){
            const upstream=http.request(base+request.url,{method:request.method,headers:{...request.headers,host:new URL(base).host}},remote=>{response.writeHead(remote.statusCode,remote.headers);remote.pipe(response);});
            upstream.on('error',()=>{if(!response.headersSent)response.writeHead(502);response.end();});request.pipe(upstream);return;
        }
        if(pathname==='/static/runtime-config.js'){response.setHeader('Content-Type','text/javascript');response.end('window.__IMAPP_CONFIG__={baseUrl:"",allowInsecureHttp:true}');return;}
        const isAdmin=pathname.startsWith('/admin'),root=isAdmin?adminRoot:chatRoot;
        let relative=decodeURIComponent(isAdmin?pathname.replace(/^\/admin\/?/,''):pathname.slice(1));if(!relative||!path.extname(relative))relative='index.html';
        const file=path.resolve(root,relative);if(!file.startsWith(root+path.sep)){response.writeHead(403);response.end();return;}
        try{const bytes=await fs.readFile(file);response.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');response.end(bytes);}catch{response.writeHead(404);response.end();}
    });
    web.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
    web.on('upgrade',(request,socket,head)=>{
        const upstream=http.request(base+request.url,{headers:{...request.headers,host:new URL(base).host}});
        upstream.on('upgrade',(response,remote,remoteHead)=>{socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(response.headers).map(([key,value])=>key+': '+value).join('\r\n')+'\r\n\r\n');if(head.length)remote.write(head);if(remoteHead.length)socket.write(remoteHead);socket.pipe(remote);remote.pipe(socket);socket.on('error',()=>remote.destroy());remote.on('error',()=>socket.destroy());});
        upstream.on('error',()=>socket.destroy());upstream.on('response',()=>socket.destroy());upstream.end();
    });
    await new Promise(done=>web.listen(0,'127.0.0.1',done));const webBase='http://127.0.0.1:'+web.address().port;
    let application,adminApplication;const errors=[];
    try{
        const adminEntry=path.join(work,'retention-admin-shell.cjs');
        await fs.writeFile(adminEntry,"const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{const window=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,offscreen:true}});window.loadURL(process.env.IM_ADMIN_TEST_URL);});");
        const adminEnv={...process.env,IM_ADMIN_TEST_URL:webBase+'/admin/login'};delete adminEnv.ELECTRON_RUN_AS_NODE;
        adminApplication=await electron.launch({executablePath:require('electron'),args:[adminEntry,'--user-data-dir='+path.join(work,'admin-profile')],env:adminEnv});
        const adminPage=await adminApplication.firstWindow();adminPage.setDefaultTimeout(20000);adminPage.on('pageerror',error=>errors.push({surface:'admin',message:error.message,stack:error.stack}));
        await adminPage.evaluate(()=>window.addEventListener('unhandledrejection',event=>console.error('RETENTION QA unhandled rejection',JSON.stringify(event.reason))));
        adminPage.on('console',event=>{if(event.text().includes('RETENTION QA'))console.log(event.text());});
        await adminPage.getByLabel('管理员账号',{exact:true}).fill(manager.username);await adminPage.getByLabel('密码',{exact:true}).fill(password);
        await adminPage.getByRole('button',{name:'login',exact:true}).click();await adminPage.getByRole('heading',{name:'近期趋势',exact:true}).waitFor();
        await adminPage.goto(webBase+'/admin/background-tasks');await adminPage.getByLabel('消息保留天数',{exact:true}).waitFor();
        assert.equal(await adminPage.getByLabel('消息保留天数',{exact:true}).inputValue(),'3');
        await adminPage.getByLabel('消息保留天数',{exact:true}).fill('5');
        await adminPage.getByRole('button',{name:'保存配置',exact:true}).click();await adminPage.getByText('任务配置已保存',{exact:true}).waitFor();
        assert.equal((await api(admin,taskRoute)).retentionDays,5);
        await adminPage.reload();assert.equal(await adminPage.getByLabel('消息保留天数',{exact:true}).inputValue(),'5');
        await adminPage.screenshot({path:path.join(work,'admin-retention-desktop.png'),animations:'disabled',timeout:45000});
        console.log('PASS UI: task settings save and persist after reload at 1440px');
        const adminWindow=await adminApplication.browserWindow(adminPage);
        await adminWindow.evaluate(window=>window.setContentSize(390,844));
        await adminPage.setViewportSize({width:390,height:844});assert(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await adminPage.screenshot({path:path.join(work,'admin-retention-mobile.png'),animations:'disabled',timeout:45000});
        console.log('PASS UI: task settings fit and render at 390px without horizontal overflow');
        await adminWindow.evaluate(window=>window.setContentSize(1440,1000));await adminPage.setViewportSize({width:1440,height:1000});
        await adminPage.getByLabel('消息保留天数',{exact:true}).fill('3');await adminPage.getByRole('button',{name:'保存配置',exact:true}).click();
        const confirmation=adminPage.getByRole('dialog');await confirmation.getByText('确认调整聊天记录保留规则？',{exact:true}).waitFor();
        await confirmation.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await api(admin,taskRoute)).retentionDays,5);
        await adminPage.getByRole('button',{name:'保存配置',exact:true}).click();await adminPage.getByRole('button',{name:'确认保存',exact:true}).click();
        await adminPage.getByText('任务配置已保存',{exact:true}).waitFor();assert.equal((await api(admin,taskRoute)).retentionDays,3);
        console.log('PASS UI: Vben task configuration saves, reloads and fits desktop/390px layouts');

        const group=await api(manager,'/api/conversations/group',{title:'缓存清理与间距验收',initialMembers:[peer.userId]});
        const secret='cached-private-source-'+randomUUID();
        const old=await wire(manager,'/api/messages','send',{conversationId:group.id,messageType:1,content:secret});
        await wire(peer,'/api/messages','send',{conversationId:group.id,messageType:1,content:'保留的近期消息'});
        const env={...process.env,IM_DESKTOP_SERVER_URL:webBase};delete env.ELECTRON_RUN_AS_NODE;
        application=await electron.launch({executablePath:require('electron'),args:[path.resolve('desktop'),'--user-data-dir='+path.join(work,'chat-profile'),'--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'],env});
        // Keep functional-test screenshots rendering while the developer uses another window.
        await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.webContents.setBackgroundThrottling(false)));
        const page=await application.firstWindow();page.setDefaultTimeout(25000);page.on('pageerror',error=>errors.push({surface:'chat',message:error.message,stack:error.stack}));
        await page.evaluate(()=>window.addEventListener('unhandledrejection',event=>console.error('RETENTION QA unhandled rejection',JSON.stringify(event.reason))));
        page.on('console',event=>{if(event.text().includes('RETENTION QA'))console.log(event.text());});
        await page.locator('uni-input[aria-label="用户名"] input').fill(manager.username);await page.locator('uni-input[aria-label="密码"] input').fill(password);await page.locator('.submit-btn').click();
        await page.locator('.conversation-row').filter({hasText:group.title}).click();await page.locator('.bubble').filter({hasText:secret}).waitFor();
        manager.token=await page.evaluate(()=>localStorage.getItem('token'));
        const searchBox=await page.locator('.conversation-search-row .search-entry').boundingBox(),firstRow=await page.locator('.conversation-row').first().boundingBox();
        const gap=firstRow.y-searchBox.y-searchBox.height;assert(gap>=10&&gap<=14,'Search-to-conversation gap: '+gap);
        await page.screenshot({path:path.join(work,'chat-search-spacing.png'),animations:'disabled',timeout:45000});
        const query={conversationId:group.id,beforeSequence:null,count:30};
        const cached=()=>page.evaluate(async query=>{const api=window.imDesktop.chatCache,handle=await api.open(localStorage.getItem('token'));return (await api.getPage(handle,query)).page;},query);
        await page.waitForFunction(async ({query,secret})=>{const api=window.imDesktop.chatCache,handle=await api.open(localStorage.getItem('token'));return (await api.getPage(handle,query)).page?.messages.some(message=>message.content===secret);},{query,secret});
        assert(JSON.stringify(await cached()).includes(secret));
        console.log('PASS UI: real chat cache is populated and desktop search/list spacing is '+gap+'px');
        await require('./emoji-assets-smoke.cjs')({page,application,work,returnTitle:group.title});
        await require('./chat-retention-race-smoke.cjs')({page,manager,peer,api,wire,work,returnTitle:group.title});
        await page.locator('.bubble').filter({hasText:secret}).waitFor();
        await page.waitForFunction(async query=>{const api=window.imDesktop.chatCache,handle=await api.open(localStorage.getItem('token'));return !!(await api.getPage(handle,query)).page;},query);
        // Backdate only this isolated fixture after its actual desktop cache was warmed.
        sql(db=>{db.prepare('UPDATE Messages SET CreatedAt = ? WHERE Id = ?').run(new Date(Date.now()-4*86400000).toISOString().replace('T',' ').replace('Z',''),old.id.toUpperCase());db.prepare('UPDATE ChatRetentionPolicies SET NextRunAtUtc = ?, LeaseUntilUtc = NULL, RunId = NULL').run(new Date(Date.now()-60000).toISOString().replace('T',' ').replace('Z',''));});
        await page.locator('.bubble').filter({hasText:secret}).waitFor({state:'hidden',timeout:30000});
        await page.locator('.bubble').filter({hasText:'保留的近期消息'}).waitFor();
        const currentCache=await cached();assert(!JSON.stringify(currentCache).includes(secret));
        await page.locator('.conversation-row').filter({hasText:group.title}).locator('.preview .emoji-asset').waitFor();
        await page.screenshot({path:path.join(work,'chat-cache-after-retention.png'),animations:'disabled',timeout:45000});
        console.log('PASS UI: retention push removes the visible cached message and persisted native page while retaining recent chat');
        await adminPage.goto(webBase+'/admin/users');await adminPage.getByLabel('用户名 / 昵称').fill(manager.username);await adminPage.getByRole('button',{name:'查询',exact:true}).click();
        const userRow=adminPage.locator('.ant-table-tbody > tr.ant-table-row').filter({hasText:manager.username});await userRow.getByText('在线',{exact:true}).waitFor();
        await adminPage.screenshot({path:path.join(work,'admin-online-users.png'),animations:'disabled',timeout:45000});
        await application.close();application=null;
        await adminPage.getByRole('button',{name:'刷新',exact:true}).click();await userRow.getByText('未在线',{exact:true}).waitFor();
        assert.deepEqual(errors,[]);console.log('PASS UI: actual desktop connection and close update the online status column');
    }catch(error){
        if(application)try{
            const failedPage=await application.firstWindow();
            await failedPage.screenshot({path:path.join(work,'chat-failure.png'),timeout:10000});
            await fs.writeFile(path.join(work,'chat-failure.txt'),await failedPage.locator('body').innerText());
            console.error('Chat UI failure evidence: '+work);
        }catch{}
        throw error;
    }finally{
        await application?.close();await adminApplication?.close();for(const socket of sockets)socket.destroy();await new Promise(done=>web.close(done));
    }
};
