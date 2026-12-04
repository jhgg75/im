import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
const directory=await mkdtemp(resolve('.dbg/cache-feedback-'));
const socket=createServer();await new Promise(done=>socket.listen(0,'127.0.0.1',done));const base='http://127.0.0.1:'+socket.address().port;await new Promise(done=>socket.close(done));
const env={...process.env,ASPNETCORE_ENVIRONMENT:'Production',ASPNETCORE_URLS:base,DatabaseProvider:'SQLite',ConnectionStrings__DefaultConnection:`Data Source=${directory}/test.db`,ChatEncryption__Key:randomBytes(32).toString('base64'),Jwt__Key:randomBytes(48).toString('base64'),ChatEncryption__MediaPath:directory+'/media',Networking__InsecureHttpOrigin:base};
let host;
async function start(dll){host=spawn('dotnet',[resolve(dll)],{cwd:directory,env,windowsHide:true,stdio:'ignore'});for(let i=0;i<120;i++){if(host.exitCode!==null)throw Error('Isolated API exited');try{await fetch(base,{signal:AbortSignal.timeout(300)});return;}catch{await new Promise(done=>setTimeout(done,250));}}throw Error('API did not start');}
async function stop(){const previous=host;host=null;if(previous?.exitCode===null){const end=new Promise(done=>previous.once('exit',done));previous.kill();await end;}}
async function api(route,body,token,method=body?'POST':'GET',status=200){const response=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});const result=await response.json().catch(()=>null);assert.equal(response.status,status,route+': '+result?.message);if(status===200)assert(result.success);return result?.data;}
async function wire(user,purpose,route,body){user.wire||=await api('/api/messages/session',null,user.token);const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(user.wire.sendKey,'base64'),iv);cipher.setAAD(Buffer.from(purpose));const bytes=Buffer.concat([iv,cipher.update(JSON.stringify(body)),cipher.final(),cipher.getAuthTag()]);const envelope=await api(route,{session:user.wire.id,payload:bytes.toString('base64')},user.token);const sealed=Buffer.from(envelope.payload,'base64'),decipher=createDecipheriv('aes-256-gcm',Buffer.from(user.wire.receiveKey,'base64'),sealed.subarray(0,12));decipher.setAAD(Buffer.from(purpose));decipher.setAuthTag(sealed.subarray(-16));return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(12,-16)),decipher.final()]));}
const password=randomBytes(18).toString('base64url'),username='cachefb_'+randomBytes(5).toString('hex');
try{
    await start(process.env.IM_TEST_LEGACY_DLL||'.dbg/release-1.0.17-api/IMApp.HttpApi.Host.dll');
    const user=await api('/api/auth/register',{username,password,clientType:'mobile'}),other=await api('/api/auth/register',{username:username+'_other',password,clientType:'pc'}),outsider=await api('/api/auth/register',{username:username+'_out',password,clientType:'pc'});
    const group=await api('/api/conversations/group',{title:'缓存权限验收',initialMembers:[other.userId]},user.token);
    const imageBytes=await readFile(resolve('frontend/chat/static/emoji/wechat/000.png'));
    const form=new FormData();form.append('file',new Blob([imageBytes],{type:'image/png'}),'legacy.png');
    const uploaded=await(await fetch(base+'/api/moments/upload',{method:'POST',headers:{Authorization:'Bearer '+user.token},body:form})).json();assert(uploaded.success);
    const legacyMoment=await api('/api/moments',{content:'旧图片尺寸验收',images:[uploaded.data.reference]},user.token);
    const original=await wire(other,'send','/api/messages',{conversationId:group.id,messageType:1,content:'原消息撤回后不得复活'});
    await wire(user,'send','/api/messages',{conversationId:group.id,messageType:1,content:'引用消息',replyToMessageId:original.id});
    await stop();env.Administration__UserIds=user.userId;await start(process.env.IM_TEST_HOST_DLL||'.dbg/release-1.0.18-api/IMApp.HttpApi.Host.dll');user.wire=null;other.wire=null;
    const query={conversationId:group.id,count:30};
    const legacyDetail=await api('/api/moments/'+legacyMoment.id,null,user.token);assert(legacyDetail.imageSizes[0].width>0);assert.equal(legacyDetail.imageSizes[0].width,legacyDetail.imageSizes[0].height);
    const first=await wire(user,'history','/api/messages/history',query);assert(first.messages.length>=2);assert.match(first.cacheVersion,/^[A-F0-9]{64}$/);
    const second=await wire(user,'history','/api/messages/history',{...query,cacheVersion:first.cacheVersion});assert(second.notModified);assert.deepEqual(second.messages,[]);
    await wire(other,'recall','/api/messages/recall',{messageId:original.id});
    const recalled=await wire(user,'history','/api/messages/history',{...query,cacheVersion:first.cacheVersion});assert(!recalled.notModified);assert.notEqual(recalled.cacheVersion,first.cacheVersion);assert(recalled.messages.find(item=>item.id===original.id).recalledAt);assert(recalled.messages.find(item=>item.replyToMessageId===original.id).replyToMessage.recalledAt);
    const strangerWire=await api('/api/messages/session',null,outsider.token);outsider.wire=strangerWire;
    await assert.rejects(wire(outsider,'history','/api/messages/history',{...query,cacheVersion:recalled.cacheVersion}));
    console.log('PASS: existing data upgrade, compact verified history, recall and quoted-message invalidation, unauthorized cached-page rejection');
    const content='feedback-private-'+randomBytes(8).toString('hex');const body={content,requestId:'acceptance-'+randomBytes(8).toString('hex'),clientVersion:'1.0.18'};
    const submission=await api('/api/feedback',body,user.token);assert.equal((await api('/api/feedback',body,user.token)).id,submission.id);
    await api('/api/feedback',body,null,'POST',401);await api('/api/feedback',{...body,requestId:'invalid-whitespace',content:'   '},user.token,'POST',400);await api('/api/feedback',{...body,content:'x'.repeat(1001)},user.token,'POST',400);
    await api('/api/admin/feedback',null,user.token,'GET',401);await api('/api/admin/feedback',null,other.token,'GET',401);
    const admin=await api('/api/admin/auth/login',{username,password});
    const list=await api('/api/admin/feedback?pageNumber=1&pageSize=10&status=0',null,admin.token);assert.equal(list.totalCount,1);assert.equal(list.items[0].content,content);const item=list.items[0];
    await api('/api/admin/feedback/'+item.id,{status:1,adminNote:'正在排查',revision:item.revision},admin.token,'PUT');
    await api('/api/admin/feedback/'+item.id,{status:2,adminNote:'过期请求',revision:item.revision},admin.token,'PUT',409);
    const handled=await api('/api/admin/feedback?status=1',null,admin.token);assert.equal(handled.items[0].adminNote,'正在排查');assert.equal((await api('/api/admin/feedback?status=0',null,admin.token)).totalCount,0);
    await stop();for(const file of await readdir(directory)){if(/^test\.db/.test(file))assert(!(await readFile(resolve(directory,file))).includes(Buffer.from(content)));}
    await start(process.env.IM_TEST_HOST_DLL||'.dbg/release-1.0.18-api/IMApp.HttpApi.Host.dll');assert.equal((await api('/api/admin/feedback?status=1',null,admin.token)).totalCount,1);
    console.log('PASS: feedback submits persistently and idempotently, admin-only listing, status filtering, optimistic concurrency and encrypted-at-rest storage');
}finally{await stop();}
