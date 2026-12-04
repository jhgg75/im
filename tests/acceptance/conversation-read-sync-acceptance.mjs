import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const requireChat=createRequire(new URL('../../frontend/chat/package.json',import.meta.url));
const {HubConnectionBuilder,LogLevel}=requireChat('@microsoft/signalr');
const base=(process.env.IM_TEST_API_URL||'http://localhost:58034').replace(/\/+$/,'');
const url=new URL(base); if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error('Invalid API URL');
const report={checks:[],users:[]}, connections=[];
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
async function api(actor,path,method='GET',body){const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(actor?{Authorization:`Bearer ${actor.token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000),redirect:'error'});const value=await response.json();if(!response.ok||!value.success)throw new Error(`API ${response.status}: ${value.message}`);return value.data;}
function open(actor,purpose,envelope){const bytes=Buffer.from(envelope.payload,'base64'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(actor.wire.receiveKey,'base64'),bytes.subarray(0,12));cipher.setAAD(Buffer.from(purpose));cipher.setAuthTag(bytes.subarray(-16));return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString());}
function seal(actor,purpose,body){const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(actor.wire.sendKey,'base64'),nonce);cipher.setAAD(Buffer.from(purpose));const encrypted=Buffer.concat([cipher.update(JSON.stringify(body)),cipher.final()]);return {session:actor.wire.id,payload:Buffer.concat([nonce,encrypted,cipher.getAuthTag()]).toString('base64')};}
async function encrypted(actor,path,purpose,body){return open(actor,purpose,await api(actor,path,'POST',seal(actor,purpose,body)));}
async function check(name,action){try{await action();report.checks.push({name,passed:true});}catch(error){report.checks.push({name,passed:false,reason:error.message});}}
async function connect(actor){actor.reads=[];actor.messages=[];const connection=new HubConnectionBuilder().withUrl(`${base}/hubs/chat`,{accessTokenFactory:()=>actor.token}).configureLogging(LogLevel.None).build();connection.on('ConversationRead',event=>{actor.reads.push(event);});connection.on('ReceiveMessage',envelope=>{actor.messages.push(open(actor,'realtime',envelope));});await connection.start();connections.push(connection);actor.connection=connection;}
async function until(condition){const end=Date.now()+6000;while(Date.now()<end){if(condition())return;await new Promise(resolve=>setTimeout(resolve,30));}throw new Error('Read event timed out');}
const list=async actor=>open(actor,'conversations',await api(actor,'/api/conversations'));
async function main(){
 const password=process.env.IM_TEST_READ_SYNC_PASSWORD||`Qa_${randomBytes(18).toString('base64url')}!7`;delete process.env.IM_TEST_READ_SYNC_PASSWORD;
 const suffix=Date.now().toString(36),users=[];
 for(const [key,nickname] of [['reader','跨端已读验收'],['sender','跨端消息发送者'],['outsider','未读权限验收']]){
  const username=`read_sync_${key}_${suffix}`;
  const actor=await api(null,'/api/auth/register','POST',{username,password,nickname,clientType:'pc'});
  actor.wire=await api(actor,'/api/messages/session');users.push(actor);report.users.push({username,id:actor.userId});
 }
 const [pc,sender,outsider]=users;
 const mobile=await api(null,'/api/auth/login','POST',{username:report.users[0].username,password,clientType:'mobile'});mobile.wire=await api(mobile,'/api/messages/session');
 await connect(pc);await connect(mobile);await connect(sender);await connect(outsider);
 const group=await api(pc,'/api/conversations/group','POST',{title:'PC 与移动端已读同步验收',initialMembers:[sender.userId]});report.conversationId=group.id;
 const state=actor=>list(actor).then(items=>items.find(item=>item.id===group.id));
 const send=()=>encrypted(sender,'/api/messages','send',{conversationId:group.id,messageType:1,content:'跨端已读同步验收消息'});
 const read=(actor,ids)=>encrypted(actor,'/api/messages/read','read',{conversationId:group.id,...(ids===undefined?{}:{messageIds:ids})});
 const messages=[await send(),await send(),await send()];
 await check('Single-conversation read position matches the full summary without returning other conversations',async()=>{
  const position=await api(pc,`/api/conversations/${group.id}/read-position`),summary=await state(pc);
  assert(position.id===group.id&&position.lastReadSequence===summary.lastReadSequence&&position.lastMessageSequence===summary.lastMessageSequence&&position.unreadCount===summary.unreadCount,'Single boundary differs from summary');
 });
 await check('Read-position endpoint rejects anonymous callers and non-members',async()=>{
  for(const actor of [null,outsider]){const response=await fetch(base+`/api/conversations/${group.id}/read-position`,{headers:actor?{Authorization:`Bearer ${actor.token}`}:{}});assert(response.status===(actor?403:401),'Unauthorized boundary disclosed');}
 });
 await check('Both device sessions initially see the same unread messages',async()=>{assert((await state(pc)).unreadCount===3&&(await state(mobile)).unreadCount===3,'Initial unread counts differ');});
 await check('PC partial read is pushed to both sessions with the committed remaining count',async()=>{
  await read(pc,[messages[0].id]);await until(()=>mobile.reads.some(event=>event.lastReadSequence===messages[0].sequence));
  const event=mobile.reads.find(event=>event.lastReadSequence===messages[0].sequence);
  assert(event.conversationId===group.id&&event.unreadCount===2&&event.lastMessageSequence===3,'Wrong read snapshot');
  assert(pc.reads.some(event=>event.lastReadSequence===1)&&(await state(mobile)).unreadCount===2,'PC acknowledgement was not shared');
 });
 await check('Mobile Hub acknowledgement synchronises back to PC',async()=>{
  const result=open(mobile,'read',await mobile.connection.invoke('MarkAsRead',seal(mobile,'read',{conversationId:group.id,messageIds:[messages[1].id]})));
  assert(result.success,'Hub acknowledgement failed');await until(()=>pc.reads.some(event=>event.lastReadSequence===2));
  assert((await state(pc)).unreadCount===1,'PC retained mobile-read unread');
 });
 await check('Reading the displayed last message clears the other device unread count',async()=>{
  await read(pc,[messages[2].id]);await until(()=>mobile.reads.some(event=>event.lastReadSequence===3));
  assert((await state(mobile)).unreadCount===0,'Other device unread was not cleared');
 });
 await check('Read metadata is never sent to the sender or strangers',async()=>{assert(sender.reads.length===0&&outsider.reads.length===0,'Read progress leaked to another user');});
 await check('Duplicate acknowledgements do not emit repeated read notifications',async()=>{
  const count=mobile.reads.length;await read(pc,[messages[2].id]);await new Promise(resolve=>setTimeout(resolve,120));
  assert(mobile.reads.length===count,'No-op acknowledgement emitted another event');
 });
 await check('New arrivals after a read acknowledgement remain unread',async()=>{
  const latest=await send();await read(mobile,[messages[2].id]);const current=await state(pc);
  assert(current.lastReadSequence===3&&current.lastMessageSequence===latest.sequence&&current.unreadCount===1,'New arrival was accidentally acknowledged');
  messages.push(latest);
 });
 await check('An older acknowledgement cannot regress either device’s stored read progress',async()=>{
  await read(pc,[messages[3].id]);await read(mobile,[messages[0].id]);
  assert((await state(pc)).lastReadSequence===4&&(await state(mobile)).unreadCount===0,'Stale request rolled back progress');
 });
 await check('Normal simultaneous device acknowledgements keep the highest read position',async()=>{
  messages.push(await send(),await send());
  await Promise.all([read(pc,[messages[5].id]),read(mobile,[messages[4].id])]);
  const current=await state(pc);assert(current.lastReadSequence===6&&current.unreadCount===0,'Concurrent read progress regressed');
 });
 await check('Invalid message IDs do not clear newer unread messages',async()=>{
  messages.push(await send());const result=await read(mobile,[randomUUID()]);
  assert(result.success&&(await state(pc)).lastReadSequence===6&&(await state(pc)).unreadCount===1,'Invalid IDs consumed unseen messages');
 });
 await check('A non-member cannot acknowledge the conversation or emit an owner read update',async()=>{
  const before=pc.reads.length,result=await read(outsider,[messages.at(-1).id]);
  assert(result.success===false,'Non-member acknowledgement succeeded');await new Promise(resolve=>setTimeout(resolve,100));assert(pc.reads.length===before,'Unauthorised read emitted an event');
 });
 await check('Muted conversations share read progress while retaining their mute preference',async()=>{
  await api(pc,`/api/conversations/${group.id}/mute`,'POST',{isMuted:true});
  await read(pc,[messages.at(-1).id]);await until(()=>mobile.reads.some(event=>event.lastReadSequence===7));
  const current=await state(mobile);assert(current.isMuted&&current.unreadCount===0,'Mute preference or read sync was lost');
 });
 await check('A device that reconnects after the other device reads gets the current server boundary',async()=>{
  await mobile.connection.stop();messages.push(await send());await read(pc,[messages.at(-1).id]);
  await connect(mobile);const current=await state(mobile);assert(current.lastReadSequence===8&&current.unreadCount===0,'Reconnect restored stale unread');
 });
 await check('Hub message sending still commits and publishes to both devices with the new invocation boundary',async()=>{
  const sent=open(sender,'send',await sender.connection.invoke('SendMessage',seal(sender,'send',{conversationId:group.id,messageType:1,content:'实时发送与已读事务验收'})));
  await until(()=>pc.messages.some(message=>message.id===sent.id)&&mobile.messages.some(message=>message.id===sent.id));
  assert((await state(pc)).lastMessageId===sent.id,'Hub send did not persist its summary');
  await read(pc,[sent.id]);await until(()=>mobile.reads.some(event=>event.lastReadSequence===sent.sequence));
 });
 await api(pc,`/api/conversations/${group.id}/mute`,'POST',{isMuted:false});
 await send(); // A real unread fixture for optional browser acceptance, isolated from demo users.
}
try{await main();}catch(error){report.checks.push({name:'Fixture and execution',passed:false,reason:error.message});}
finally{await Promise.allSettled(connections.map(connection=>connection.stop()));const output=resolve(dirname(fileURLToPath(import.meta.url)),'../../TestResults/acceptance');await mkdir(output,{recursive:true});await writeFile(resolve(output,'conversation-read-sync-acceptance.json'),JSON.stringify(report,null,2));const failed=report.checks.filter(item=>!item.passed);console.log(`${report.checks.length-failed.length}/${report.checks.length} read-sync checks passed`);for(const item of failed)console.error(`FAIL ${item.name}: ${item.reason}`);process.exitCode=failed.length?1:0;}
