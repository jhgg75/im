const assert=require('node:assert/strict');const fs=require('node:fs/promises');const path=require('node:path');
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');const {_electron:electron}=require('playwright');
(async()=>{
    const base=process.env.IM_TEST_API_URL,password=randomBytes(18).toString('base64url');
    async function api(route,body,actor,method=body?'POST':'GET'){const response=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...(actor?{Authorization:'Bearer '+actor.token}:{})},body:body?JSON.stringify(body):undefined});const result=await response.json();assert(response.ok&&result.success,route+': '+result.message);return result.data;}
    async function actor(name,type='pc'){const username='feature_'+randomBytes(5).toString('hex');return {...await api('/api/auth/register',{username,password,nickname:name,clientType:type}),username};}
    async function session(user){user.wire||=await api('/api/messages/session',null,user);return user.wire;}
    async function open(user,purpose,envelope){const key=await session(user),bytes=Buffer.from(envelope.payload,'base64'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(key.receiveKey,'base64'),bytes.subarray(0,12));cipher.setAAD(Buffer.from(purpose));cipher.setAuthTag(bytes.subarray(-16));return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]));}
    async function wire(user,purpose,route,body){const key=await session(user),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key.sendKey,'base64'),iv);cipher.setAAD(Buffer.from(purpose));const bytes=Buffer.concat([iv,cipher.update(JSON.stringify(body)),cipher.final(),cipher.getAuthTag()]);return open(user,purpose,await api(route,{session:key.id,payload:bytes.toString('base64')},user));}
    const reader=await actor('缓存界面验收','mobile'),sender=await actor('收藏发送人');
    const group=await api('/api/conversations/group',{title:'本地缓存与收藏验收',initialMembers:[sender.userId]},reader),recipient=await api('/api/conversations/group',{title:'收藏转发接收会话',initialMembers:[sender.userId]},reader);
    const messages=[];for(let i=0;i<12;i++)messages.push(await wire(sender,'send','/api/messages',{conversationId:group.id,messageType:1,content:`缓存验收-${i} `+'保留真实消息正文，缓存不能复活撤回。'.repeat(12)}));
    await wire(reader,'read','/api/messages/read',{conversationId:group.id,messageIds:[messages.at(-1).id]});
    const profile=await fs.mkdtemp(path.resolve('.dbg/cache-feature-ui-'));await fs.writeFile(path.join(profile,'connection.json'),JSON.stringify({serverUrl:base}));
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const application=await electron.launch({executablePath:path.resolve(process.env.IM_DESKTOP_TEST_EXECUTABLE||'output/desktop/win-unpacked/IM.exe'),args:['--user-data-dir='+profile],env});
    try{
        const page=await application.firstWindow(),errors=[];page.on('pageerror',error=>errors.push(error.message));
        await page.getByText('欢迎回来',{exact:true}).waitFor();
        await page.addInitScript(base=>{window.__IMAPP_CONFIG__={baseUrl:base,allowInsecureHttp:true};},base);await page.reload();
        const loginResponse=page.waitForResponse(response=>response.url().endsWith('/api/auth/login'));
        await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);await page.locator('uni-input[aria-label="密码"] input').fill(password);await page.locator('.submit-btn').click();const signed=(await(await loginResponse).json()).data;
        await page.locator('.conversation-pane').waitFor();const window=await application.browserWindow(page);await window.evaluate(window=>window.webContents.setBackgroundThrottling(false));
        assert.equal(await window.evaluate(window=>window.getTitle()),'');
        assert(await page.locator('.rail-profile').evaluate(element=>element.getBoundingClientRect().top>=30));
        assert(await page.locator('.conversation-pane').evaluate(element=>element.getBoundingClientRect().top>=30),'Caption overlay never covers the conversation search');
        const historySizes=[];page.on('response',response=>{if(new URL(response.url()).pathname==='/api/messages/history')response.body().then(bytes=>historySizes.push(bytes.length)).catch(()=>{});});
        const choose=()=>page.locator('.conversation-row').filter({hasText:group.title}).click();await choose();await page.locator('.bubble').filter({hasText:'缓存验收-11'}).waitFor();
        while(!historySizes.length)await page.waitForTimeout(50);const cold=historySizes.at(-1);
        await page.reload();await page.locator('.conversation-pane').waitFor();await choose();await page.locator('.bubble').filter({hasText:'缓存验收-11'}).waitFor();
        while(historySizes.length<2)await page.waitForTimeout(50);assert(historySizes.at(-1)<cold/2,'Unchanged history reuses encrypted local bodies after server validation');
        const handle=await page.evaluate(token=>window.imDesktop.chatCache.open(token),signed.token);
        const cacheStats=await page.evaluate(handle=>window.imDesktop.chatCache.stats(handle),handle);assert(cacheStats.entries>0);
        const diskFiles=await fs.readdir(path.join(profile,'chat-cache'),{recursive:true});assert(diskFiles.some(name=>/messages[\\/]\d{4}-\d{2}-\d{2}/.test(name)));
        for(const name of diskFiles){const file=path.join(profile,'chat-cache',name);if((await fs.stat(file)).isFile())assert(!(await fs.readFile(file)).includes(Buffer.from('保留真实消息正文')));}
        await page.locator('.composer-input').fill('发送按钮颜色验收');await page.mouse.move(1,100);
        assert.equal(await page.locator('.send-btn').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(7, 193, 96)');await page.locator('.composer-input').fill('');
        console.log('PASS: blank native caption without app icon, unobscured content, exact green send color, encrypted dated disk pages and compact warm history after reload');

        await page.locator('.native-scroll').evaluate(element => { element.scrollTop = 0; element.dispatchEvent(new Event('scroll')); });
        await page.waitForTimeout(200);
        await wire(sender,'send','/api/messages',{conversationId:group.id,messageType:1,content:'用户停留历史位置时到达的新消息'});
        const newMessages = page.getByRole('button', { name:'查看1条新消息', exact:true });
        await newMessages.waitFor(); assert.equal((await newMessages.innerText()).trim(),'1条新消息');
        assert.equal(await newMessages.locator('.new-message-chevrons').count(),1);
        assert.equal(await newMessages.locator('.new-message-count').evaluate(element=>getComputedStyle(element).backgroundColor),'rgba(0, 0, 0, 0)');
        assert.equal(await newMessages.locator('.new-message-count').evaluate(element=>getComputedStyle(element).color),'rgb(7, 193, 96)');
        assert.equal((await newMessages.boundingBox()).height,30);
        const popup = await newMessages.boundingBox(), composer = await page.locator('.composer').boundingBox();
        assert(Math.abs(composer.y-popup.y-popup.height-10)<=1,'New-message pill sits ten pixels above the composer: '+JSON.stringify({popup,composer}));
        await newMessages.click(); await newMessages.waitFor({state:'detached'});
        await page.waitForFunction(()=>{const element=document.querySelector('.native-scroll'); return element.scrollHeight-element.scrollTop-element.clientHeight<3;});
        console.log('PASS: away-from-bottom incoming message shows a compact green double-chevron pill, no red inner badge, click returns to the latest message');

        for(const message of messages.slice(0,3)){await page.locator('#message-'+message.id+' .bubble').click({button:'right'});await page.getByRole('menuitem',{name:'收藏',exact:true}).click();}
        await page.locator('.favorites-btn').click();await page.locator('.favorite-row').first().waitFor();await page.waitForFunction(()=>!document.querySelector('.collection-empty')?.textContent.includes('正在读取'));
        const row=page.locator(`[data-favorite-id="${messages[0].id}"]`);await row.click({button:'right'});await page.getByRole('menuitem',{name:'编辑标签',exact:true}).click();
        await fs.writeFile(path.resolve('output/desktop/favorite-tags-review.png'),Buffer.from(await window.evaluate(async window=>(await window.webContents.capturePage()).toPNG().toString('base64')),'base64'));
        await page.locator('uni-input[aria-label="收藏标签"] input').fill('开发，排查');await page.getByRole('dialog',{name:'编辑标签',exact:true}).getByText('保存',{exact:true}).click();await row.locator('.collection-tags').getByText('开发',{exact:true}).waitFor();
        assert(await page.locator('.collection-dialog').isVisible(),'Saving tags leaves the collection open');
        await page.getByRole('button',{name:'关闭收藏',exact:true}).click();await page.locator('.favorites-btn').click();await row.locator('.collection-tags').getByText('开发',{exact:true}).waitFor();
        await row.click({button:'right'});await page.getByRole('menuitem',{name:'转发…',exact:true}).click();await page.locator('.recipient-row').filter({hasText:recipient.title}).click();await page.getByRole('dialog',{name:'转发收藏',exact:true}).getByText('发送（1）',{exact:true}).click();await page.getByRole('dialog',{name:'转发收藏',exact:true}).waitFor({state:'detached'});
        const delivered=await wire(reader,'history','/api/messages/history',{conversationId:recipient.id,count:30});assert.equal(delivered.messages.length,1);assert.equal(delivered.messages[0].content,messages[0].content);
        await row.click({button:'right'});await page.getByRole('menuitem',{name:'多选',exact:true}).click();await page.locator(`[data-favorite-id="${messages[1].id}"]`).click();await page.locator('.collection-footer').getByText('删除',{exact:true}).click();await page.locator('.uni-modal__btn_primary').click();await row.waitFor({state:'detached'});assert.equal(await page.locator('.favorite-row').count(),1);
        await page.locator('.collection-footer').getByText('完成',{exact:true}).click();await page.getByRole('button',{name:'关闭收藏',exact:true}).click();
        await wire(sender,'recall','/api/messages/recall',{messageId:messages[2].id});await page.locator('#message-'+messages[2].id+' .bubble.recalled').waitFor();
        await page.locator('.favorites-btn').click();const invalid=page.locator(`[data-favorite-id="${messages[2].id}"]`);await invalid.getByText('原消息已撤回或无法访问',{exact:true}).waitFor();await invalid.click({button:'right'});assert.equal(await page.getByRole('menuitem',{name:'转发…',exact:true}).isDisabled(),true);await page.keyboard.press('Escape');await page.getByRole('button',{name:'关闭收藏',exact:true}).click();
        console.log('PASS: real favorite right-click tags persist, forward delivers the original, multi-delete retains chat messages and recalled sources cannot forward');

        await page.locator('.rail-menu-button').click();await page.getByRole('menuitem',{name:'设置',exact:true}).click();await page.getByRole('tab',{name:'关于 IM',exact:true}).click();await page.getByRole('button',{name:'意见反馈',exact:true}).click();
        const feedbackText='客户端真实反馈验收 '+reader.username;await page.locator('.feedback-input textarea').fill(feedbackText);
        const failure=route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({success:false,message:'反馈服务暂不可用验收'})});await page.route('**/api/feedback',failure);await page.locator('.feedback-submit').click();await page.getByText('反馈服务暂不可用验收',{exact:true}).waitFor();assert.equal(await page.locator('.feedback-input textarea').inputValue(),feedbackText);await page.unroute('**/api/feedback',failure);await page.locator('.feedback-submit').click();await page.getByText('反馈已提交，感谢你的建议。',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.feedback-input textarea')?.value==='');await page.locator('.rail-dialog-close').click();
        const admin=await api('/api/admin/auth/login',{username:env.IM_TEST_ADMIN_USERNAME,password:env.IM_TEST_ADMIN_PASSWORD});const feedback=await api('/api/admin/feedback?keyword='+reader.username,null,admin);assert.equal(feedback.totalCount,1);assert.equal(feedback.items[0].content,feedbackText);
        const opened=application.waitForEvent('window');await application.evaluate(({BrowserWindow},url)=>{const adminWindow=new BrowserWindow({width:1100,height:760,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});adminWindow.loadURL(url);},base+'/admin/');const adminPage=await opened;
        await adminPage.locator('#admin-username').fill(env.IM_TEST_ADMIN_USERNAME);await adminPage.locator('#admin-password').fill(env.IM_TEST_ADMIN_PASSWORD);await adminPage.getByRole('button',{name:'登录管理台',exact:true}).click();await adminPage.getByRole('menuitem',{name:'意见反馈',exact:true}).click();await adminPage.getByText(feedbackText,{exact:true}).waitFor();await adminPage.getByRole('button',{name:'查看处理',exact:true}).click();await adminPage.getByRole('dialog',{name:'处理反馈',exact:true}).getByRole('textbox').fill('已复现，安排处理');await adminPage.getByRole('button',{name:'保存处理结果',exact:true}).click();await adminPage.getByRole('dialog',{name:'处理反馈',exact:true}).waitFor({state:'hidden'});assert.equal((await api('/api/admin/feedback?keyword='+reader.username,null,admin)).items[0].adminNote,'已复现，安排处理');await adminPage.close();
        console.log('PASS: feedback failure preserves draft, retry submits once, actual administrator UI reads the feedback and saves handling notes');

        const png=Buffer.from(await application.evaluate(({nativeImage})=>{const width=600,height=400,pixels=Buffer.alloc(width*height*4);for(let index=0;index<pixels.length;index+=4){pixels[index]=70;pixels[index+1]=180;pixels[index+2]=35;pixels[index+3]=255;}return nativeImage.createFromBitmap(pixels,{width,height}).toPNG().toString('base64');}),'base64');
        const upload=new FormData();upload.append('file',new Blob([png],{type:'image/png'}),'cache-preview.png');const uploadResponse=await(await fetch(base+'/api/messages/upload',{method:'POST',headers:{Authorization:'Bearer '+sender.token},body:upload})).json();const media=await open(sender,'upload',uploadResponse.data);
        const imageMessage=await wire(sender,'send','/api/messages',{conversationId:group.id,messageType:2,content:media.mediaReference,extraData:JSON.stringify({width:600,height:400})});
        const cachedImage={key:`chat:${group.id}:direct:${imageMessage.id}`,url:base+imageMessage.content,createdAt:imageMessage.createdAt,conversationId:group.id};
        const imageResult=await page.evaluate(async({handle,image})=>{const first=await window.imDesktop.chatCache.image(handle,image),second=await window.imDesktop.chatCache.image(handle,image);return {first:first.cacheHit,second:second.cacheHit,width:second.width,height:second.height};},{handle,image:cachedImage});assert.deepEqual(imageResult,{first:false,second:true,width:600,height:400});
        await wire(sender,'recall','/api/messages/recall',{messageId:imageMessage.id});await page.locator('#message-'+imageMessage.id+' .bubble.recalled').waitFor();
        assert(await page.evaluate(async({handle,image})=>{try{await window.imDesktop.chatCache.image(handle,image);return false;}catch{return true;}},{handle,image:cachedImage}));
        const momentUpload=new FormData();momentUpload.append('file',new Blob([png],{type:'image/png'}),'moment-shape.png');const uploadedMoment=await(await fetch(base+'/api/moments/upload',{method:'POST',headers:{Authorization:'Bearer '+reader.token},body:momentUpload})).json();assert(uploadedMoment.success);await api('/api/moments',{content:'用于检查位置的下一条动态',images:[]},reader);const moment=await api('/api/moments',{content:'慢网图片占位验收',images:[uploadedMoment.data.reference]},reader);assert.deepEqual(moment.imageSizes,[{width:600,height:400}]);
        const slow=async route=>{const response=await route.fetch();const body=await response.json();for(const item of body.data)if(item.id===moment.id)item.images=item.images.map(url=>url+'?slow-image-qa=1');await route.fulfill({response,json:body});};await page.route('**/api/moments?*',slow);
        await page.locator('.uni-tabbar__item').nth(2).click();const momentRow=page.locator('#moment-'+moment.id);await momentRow.locator('.progressive-placeholder').waitFor();const before=await momentRow.locator('.moment-image').boundingBox();assert(Math.abs(before.height/before.width-400/600)<.01);await momentRow.locator('.moment-image.is-loaded').waitFor();const after=await momentRow.locator('.moment-image').boundingBox();assert(Math.abs(before.height-after.height)<1,'Slow-image decode never changes the reserved frame');await page.unroute('**/api/moments?*',slow);
        console.log('PASS: real native encrypted image cache hits, revoked media cannot reopen, moment dimensions arrive before bytes and weak-network reveal keeps frame height stable');
        await require('./moment-image-picker-smoke.cjs')({ page, application, png, api, reader, sender, base });
        if (process.env.IM_TEST_NEW_RELEASE_FEATURES === 'true') await require('./preview-update-compression-smoke.cjs')({application,page,api,reader,base});
        assert.deepEqual(errors,[]);
    }finally{await application.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
