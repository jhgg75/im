const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomBytes,createCipheriv}=require('node:crypto'),{_electron:electron}=require('playwright');
(async()=>{
 const base=process.env.IM_TEST_API_URL,password=randomBytes(18).toString('base64url');
 async function api(route,body,actor,method=body?'POST':'GET'){const response=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...(actor?{Authorization:'Bearer '+actor.token}:{})},body:body?JSON.stringify(body):undefined});const result=await response.json();assert(response.ok&&result.success,route+': '+result.message);return result.data;}
 async function actor(nickname){const username='fix19_'+randomBytes(5).toString('hex');return {...await api('/api/auth/register',{username,password,nickname,clientType:'mobile'}),username};}
 async function send(actor,id,content,mentions){actor.wire||=await api('/api/messages/session',null,actor);const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(actor.wire.sendKey,'base64'),iv);cipher.setAAD(Buffer.from('send'));const payload=Buffer.concat([iv,cipher.update(JSON.stringify({conversationId:id,messageType:1,content,...(mentions?{extraData:JSON.stringify({mentions})}:{})})),cipher.final(),cipher.getAuthTag()]);return api('/api/messages',{session:actor.wire.id,payload:payload.toString('base64')},actor);}
 const reader=await actor('界面缓存验收'),sender=await actor('消息发送人'),invitee=await actor('邀请新成员');
 const friendship=await api('/api/friend-requests',{receiverId:invitee.userId},reader);await api('/api/friend-requests/accept',{requestId:friendship.id},invitee);
 const group=await api('/api/conversations/group',{title:'快速切换验收',initialMembers:[sender.userId]},reader),other=await api('/api/conversations/group',{title:'另一会话验收',initialMembers:[sender.userId]},reader);
 await send(sender,group.id,'缓存首条');
 const profile=await fs.mkdtemp(path.resolve('.dbg/fixes-1.0.19-'));await fs.writeFile(path.join(profile,'connection.json'),JSON.stringify({serverUrl:base}));
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({executablePath:path.resolve(process.env.IM_DESKTOP_TEST_EXECUTABLE),args:['--user-data-dir='+profile],env});
 try{
  const page=await app.firstWindow(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.getByText('欢迎回来',{exact:true}).waitFor();await page.addInitScript(base=>{window.__IMAPP_CONFIG__={baseUrl:base,allowInsecureHttp:true};},base);await page.reload();
  await page.locator('uni-input[aria-label="用户名"] input').fill(reader.username);await page.locator('uni-input[aria-label="密码"] input').fill(password);await page.locator('.submit-btn').click();await page.locator('.conversation-pane').waitFor();
  const win=await app.browserWindow(page);await win.evaluate(window=>{window.webContents.setBackgroundThrottling(false);window.testOverlay=[];const original=window.setTitleBarOverlay.bind(window);window.setTitleBarOverlay=options=>{window.testOverlay.push(options);return original(options);};});
  await page.locator('.rail-menu-button').click();await page.getByRole('menuitem',{name:'设置',exact:true}).click();
  assert.equal(await page.locator('.rail-logout').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(244, 53, 48)');
  await page.getByRole('tab',{name:'通用',exact:true}).click();
  for(const [mode,color] of [['dark','#252526'],['light','#e0e0e0']]){
   await page.getByLabel('外观',{exact:true}).selectOption(mode);await page.waitForFunction(mode=>document.documentElement.dataset.imTheme===mode,mode);
   await page.waitForTimeout(50);const overlay=await win.evaluate(window=>window.testOverlay.at(-1));assert.equal(overlay.color,color);assert.equal((await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--wx-rail'))).trim(),color);
  }
  await page.locator('.rail-dialog-close').click();await page.locator('.rail-menu-button').click();assert.equal(await page.getByRole('menuitem',{name:'意见反馈',exact:true}).count(),0);await page.getByRole('menuitem',{name:'设置',exact:true}).click();await page.getByRole('tab',{name:'关于 IM',exact:true}).click();await page.getByRole('button',{name:'意见反馈',exact:true}).click();assert.equal(await page.locator('.feedback-submit .ui-icon').count(),0);await page.locator('.rail-dialog-close').click();
  console.log('PASS: native caption buttons match the rail in both themes, logout is red and feedback controls have no icons');
  const choose=title=>page.locator('.conversation-row').filter({hasText:title}).click();await choose(group.title);await page.locator('.bubble').filter({hasText:'缓存首条'}).waitFor();
  await send(sender,group.id,'在线增量缓存');await page.locator('.bubble').filter({hasText:'在线增量缓存'}).waitFor();await choose(other.title);await choose(group.title);await page.locator('.bubble').filter({hasText:'在线增量缓存'}).waitFor();
  await choose(other.title);
  let release;const held=new Promise(resolve=>release=resolve);let historyRequests=0,heldRequests=0;
  const countHistory=request=>{if(new URL(request.url()).pathname==='/api/messages/history')historyRequests++;};page.on('request',countHistory);
  const delay=async route=>{heldRequests++;await held;await route.continue();};
  await page.route('**/api/conversations/'+group.id,delay);await page.route('**/api/conversations/'+group.id+'/read-position',delay);
  await choose(group.title);await page.locator('.message-stack-wrap:not(.initial-positioning) .bubble').filter({hasText:'在线增量缓存'}).waitFor();
  assert(heldRequests>=1);assert.equal(historyRequests,0,'Warm history renders while metadata requests are held, without an HTTP history request');
  release();await page.unroute('**/api/conversations/'+group.id,delay);await page.unroute('**/api/conversations/'+group.id+'/read-position',delay);page.off('request',countHistory);
  console.log('PASS: warm chat renders immediately while detail/read-position responses remain pending; live incoming messages are included');
  await page.locator('[aria-label="聊天详情"]').click();await page.locator('.desktop-detail-overlay [aria-label="添加群成员"]').click();
  const dialog=page.getByRole('dialog',{name:'添加群成员',exact:true});await dialog.waitFor();assert.equal(await dialog.getByText('选择一个已有群',{exact:true}).count(),0);
  await dialog.locator('.group-dialog-search input').fill('邀请新成员');await dialog.getByRole('checkbox').filter({hasText:'邀请新成员'}).click();await dialog.locator('.group-selected-person').filter({hasText:'邀请新成员'}).waitFor();
  const left=await dialog.locator('.group-dialog-directory').boundingBox(),right=await dialog.locator('.group-dialog-selection').boundingBox();assert(Math.abs(left.x+left.width-right.x)<2);assert(right.width>250);
  await fs.writeFile('output/desktop/invite-members-1.0.19.png',Buffer.from(await win.evaluate(async window=>(await window.webContents.capturePage()).toPNG().toString('base64')),'base64'));
  await dialog.getByRole('button',{name:'添加',exact:true}).click();await dialog.waitFor({state:'detached'});assert((await api('/api/conversations/'+group.id,null,reader)).members.some(member=>member.userId===invitee.userId));
  console.log('PASS: two-column invite dialog search/select/selected avatars and real member addition');
  const fresh=await api('/api/conversations/group',{title:'刚加入群的提醒验收',initialMembers:[invitee.userId]},sender);await api('/api/conversations/'+fresh.id+'/members',{userId:reader.userId},sender);await api('/api/conversations/'+fresh.id+'/mute',{isMuted:true},reader);
  await win.evaluate(window=>window.hide());
  let releaseSummaries;const summaryGate=new Promise(resolve=>releaseSummaries=resolve);
  const holdSummaries=async route=>{await summaryGate;await route.continue().catch(error=>{if(!/already handled|closed/i.test(error.message))throw error;});};await page.route('**/api/conversations',holdSummaries);
  const attention=()=>app.evaluate(({app})=>process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json')(app.getAppPath()).isRequestingAttention());
  await send(sender,fresh.id,'免打扰普通消息');await page.waitForTimeout(400);assert.equal(await attention(),false);
  await app.evaluate(({app,nativeImage,screen})=>{app.testFlashes=[];screen.getCursorScreenPoint=()=>({x:-100000,y:-100000});const tray=process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json')(app.getAppPath()).getTray(),original=tray.setImage.bind(tray);tray.setImage=value=>{app.testFlashes.push(typeof value==='string'?'visible':nativeImage.createFromBuffer(value.toPNG()).toBitmap().every(byte=>byte===0)?'empty':'visible');return original(value);};});
  await send(sender,fresh.id,'@界面缓存验收 刚入群的真实提醒',[{userId:reader.userId,name:'界面缓存验收'}]);
  for(let i=0;i<50&&!await attention();i++)await page.waitForTimeout(50);assert(await attention());
  await page.evaluate(()=>{window.imDesktop.setUnreadSummary(0,'','',[]);window.imDesktop.setPendingFriends(0);});
  await page.waitForTimeout(1350);assert(await attention(),'An older zero unread summary cannot cancel a newly arrived mention');
  const flashes=await app.evaluate(({app})=>app.testFlashes);assert(flashes.includes('empty')&&flashes.includes('visible'));
  releaseSummaries();await page.unroute('**/api/conversations',holdSummaries);
  await page.locator('.conversation-row').filter({hasText:fresh.title}).waitFor();
  console.log('PASS: just-joined muted group suppresses ordinary messages, but a real @ starts fully visible/transparent tray blinking and survives an older zero-count refresh');
  assert.deepEqual(errors,[]);
 } finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
