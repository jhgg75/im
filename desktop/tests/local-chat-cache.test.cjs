const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');const path=require('node:path');
const {randomUUID,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {createLocalChatCache,createDesktopChatCache}=require('../local-chat-cache.cjs');
const {createVideoPlayback}=require('../video-playback.cjs');
const protector=randomBytes(32);
const protectKey=text=>{const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',protector,iv);return Buffer.concat([iv,cipher.update(text),cipher.final(),cipher.getAuthTag()]);};
const unprotectKey=bytes=>{const cipher=createDecipheriv('aes-256-gcm',protector,bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(-16));return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString();};
const safeStorage={encryptString:protectKey,decryptString:unprotectKey,isEncryptionAvailable:()=>true};

test('an over-quota video completed in the tray survives until the next authorized play', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'im-tray-video-'));
    const origin = 'https://video-cache.test';
    const store = createLocalChatCache({ root, protectKey, unprotectKey, maxBytes: 128 }).open(origin, randomUUID());
    const context = { origin, handle: randomUUID(), store };
    const descriptor = { id: randomUUID(), conversationId: randomUUID(), url: origin + '/api/messages/media/large' };
    const bytes = randomBytes(16384);
    const methods = [];
    const playback = createVideoPlayback({ validate: async () => {}, isActive: () => true,
        fetch: async (url, { method = 'GET' }) => {
            methods.push(method);
            return new Response(method === 'HEAD' ? null : bytes, {
                headers: { 'Content-Length': String(bytes.length), 'Content-Type': 'video/mp4', ETag: '"original"' }
            });
        }
    });
    try {
        const background = randomUUID();
        const first = await playback.prepare(context, background, descriptor, () => {});
        playback.cancel(background, true);
        assert.equal(playback.serve(new Request(first.url)).status, 404);
        const reopened = randomUUID();
        const second = await playback.prepare(context, reopened, descriptor, () => {});
        assert.deepEqual(methods, ['HEAD', 'GET', 'HEAD']);
        assert.deepEqual(Buffer.from(await playback.serve(new Request(second.url)).arrayBuffer()), bytes);
        playback.cancel(reopened);
        await store.stats();
        assert.deepEqual(await fs.readdir(path.join(store.folder, 'FileStorage', 'Video')), []);
    } finally {
        playback.revoke(context);
        await fs.rm(root, { recursive: true, force: true });
    }
});

test('local video playback downloads once, rechecks permission, and reads only the requested encrypted cache blocks', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'im-local-video-'));
    const origin = 'https://video-cache.test', userId = randomUUID();
    const descriptor = { id: randomUUID(), conversationId: randomUUID(), url: origin + '/api/messages/media/qa-video' };
    const payload = randomBytes(600_017);
    const events = [];
    let permitted = true;
    const controller = createDesktopChatCache({ root, safeStorage, getOrigin: () => origin, nativeImage: {},
        fetch: async (url, options = {}) => {
            if (url.endsWith('/api/users/me')) return Response.json({ success: true, data: { id: userId } });
            if (url.endsWith('/api/messages/retention')) {
                return Response.json({ success: true, data: { serverTimeUtc: new Date().toISOString(),
                    cacheValidUntilUtc: new Date(Date.now() + 120000).toISOString() } });
            }
            const method = options.method || 'GET';
            events.push(method);
            if (!permitted) return new Response(null, { status: 404 });
            const headers = { 'Content-Type': 'video/mp4', 'Content-Length': String(payload.length), ETag: '"immutable-video"' };
            return new Response(method === 'HEAD' ? null : payload, { headers });
        } });
    try {
        const handle = await controller.open('local-video-test-token-'.repeat(2));
        const id = randomUUID(), duplicateId = randomUUID();
        const [initial, duplicate] = await Promise.all([
            controller.video(handle, id, descriptor, () => {}),
            controller.video(handle, duplicateId, descriptor, () => {})
        ]);
        assert.deepEqual(events, ['HEAD', 'GET']);
        assert.notEqual(initial.url, duplicate.url);
        const start = 256 * 1024 - 311, end = start + 8500;
        const range = controller.serveVideo(new Request(initial.url, { headers: { Range: `bytes=${start}-${end}` } }));
        assert.equal(range.status, 206);
        assert.equal(range.headers.get('Content-Range'), `bytes ${start}-${end}/${payload.length}`);
        assert.deepEqual(Buffer.from(await range.arrayBuffer()), payload.subarray(start, end + 1));
        const wrongOrigin = new Request(initial.url);
        wrongOrigin.initiatorOrigin = 'https://other.test';
        assert.equal(controller.serveVideo(wrongOrigin).status, 404);
        const disk = await controller.stats(handle);
        const directory = path.join(disk.folder, 'FileStorage', 'Video');
        const [file] = await fs.readdir(directory);
        const encrypted = await fs.readFile(path.join(directory, file));
        assert(encrypted.length > payload.length);
        assert(!encrypted.includes(payload.subarray(0, 64)));
        controller.cancelVideo(id); controller.cancelVideo(duplicateId);
        assert.equal(controller.serveVideo(new Request(initial.url)).status, 404);

        const repeatedId = randomUUID();
        const repeated = await controller.video(handle, repeatedId, descriptor, () => {});
        assert.deepEqual(events, ['HEAD', 'GET', 'HEAD']);
        assert.equal(controller.serveVideo(new Request(repeated.url, { method: 'HEAD' })).headers.get('Content-Length'), String(payload.length));
        await controller.invalidate(handle, descriptor.conversationId);
        assert.equal(controller.serveVideo(new Request(repeated.url)).status, 404);
        permitted = false;
        await assert.rejects(controller.video(handle, randomUUID(), descriptor, () => {}), /视频不可访问/);
        assert.deepEqual(events, ['HEAD', 'GET', 'HEAD', 'HEAD']);
    } finally { controller.reset(); await fs.rm(root, { recursive: true, force: true }); }
});

test('Native cached text requires a live server lease and purge watermarks survive restart and isolate accounts',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-retention-cache-')),user=randomUUID(),other=randomUUID(),conversationId=randomUUID();
    let clock=0,unavailable=false,cutoff=null;
    const origin='https://retention.test',query={conversationId,count:30},old={cacheVersion:'A'.repeat(64),messages:[{id:randomUUID(),conversationId,type:1,content:'expired-native-cache-secret',createdAt:'2026-12-01T00:00:00Z'}]};
    const fetch=async url=>{
        if(url.endsWith('/api/users/me'))return Response.json({success:true,data:{id:user}});
        if(unavailable)return new Response('',{status:503});
        return Response.json({success:true,data:{serverTimeUtc:'2026-12-07T00:00:00Z',cacheValidUntilUtc:'2026-12-07T00:02:00Z',purgedBeforeUtc:cutoff}});
    };
    const factory=()=>createDesktopChatCache({root,safeStorage,fetch,getOrigin:()=>origin,nativeImage:{},now:()=>clock});
    let controller=factory(),handle=await controller.open('retention-test-token-'.repeat(3));
    const otherStore=createLocalChatCache({root,protectKey,unprotectKey}).open(origin,other);
    await otherStore.putPage(query,old,0);
    assert.equal(await controller.putPage(handle,query,old,0),true);assert.equal((await controller.getPage(handle,query)).page.messages[0].content,old.messages[0].content);
    clock=130000;unavailable=true;await assert.rejects(controller.getPage(handle,query),/连接服务器校验/);
    unavailable=false;cutoff='2026-12-04T00:00:00Z';assert.equal((await controller.getPage(handle,query)).page,null);
    assert.equal((await otherStore.getPage(query)).page.messages[0].content,old.messages[0].content);
    controller.reset();controller=factory();handle=await controller.open('retention-restart-token-'.repeat(3));cutoff=null;
    assert.equal(await controller.putPage(handle,query,old,0),false,'an older server watermark cannot restore expired pages');
    assert.equal((await controller.getPage(handle,query)).page,null);
});

test('Clearing the native cache replaces an in-flight lease without exposing stale data or a transient error',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-retention-race-')),user=randomUUID();let release,calls=0;
    const controller=createDesktopChatCache({root,safeStorage,getOrigin:()=> 'https://race.test',nativeImage:{},fetch:async url=>{
        if(url.endsWith('/api/users/me'))return Response.json({success:true,data:{id:user}});
        calls++;
        const response=()=>Response.json({success:true,data:{serverTimeUtc:new Date().toISOString(),cacheValidUntilUtc:new Date(Date.now()+120000).toISOString(),purgedBeforeUtc:calls>1?'2026-12-04T00:00:00Z':null}});
        if(calls>1)return response();
        return new Promise(done=>{release=()=>done(response());});
    }});
    const handle=await controller.open('race-retention-token-'.repeat(3));
    const pending=controller.getPage(handle,{conversationId:randomUUID(),count:30});
    for(let index=0;index<30&&!release;index++)await new Promise(done=>setTimeout(done,5));
    assert(release);await controller.clear(handle);release();
    assert.equal((await pending).page,null);assert.equal(calls,2);
});

test('Retired native waiters join the replacement lease without clearing its in-flight task',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-native-policy-overlap-')),user=randomUUID(),requests=[];
    const controller=createDesktopChatCache({root,safeStorage,getOrigin:()=> 'https://overlap.test',nativeImage:{},fetch:async url=>{
        if(url.endsWith('/api/users/me'))return Response.json({success:true,data:{id:user}});
        return new Promise((resolve,reject)=>requests.push({resolve,reject}));
    }});
    const handle=await controller.open('overlap-policy-token-'.repeat(3)),query={conversationId:randomUUID(),count:30};
    const first=controller.getPage(handle,query);
    for(let index=0;index<30&&!requests.length;index++)await new Promise(done=>setTimeout(done,5));
    await controller.clear(handle);const second=controller.getPage(handle,query);
    for(let index=0;index<30&&requests.length<2;index++)await new Promise(done=>setTimeout(done,5));
    assert.equal(requests.length,2);requests[0].reject(Error('retired network failure'));
    await new Promise(setImmediate);assert.equal(requests.length,2);
    requests[1].resolve(Response.json({success:true,data:{serverTimeUtc:new Date().toISOString(),cacheValidUntilUtc:new Date(Date.now()+120000).toISOString(),purgedBeforeUtc:'2026-12-04T00:00:00Z'}}));
    for(const result of await Promise.all([first,second]))assert.equal(result.page,null);
    assert.equal(requests.length,2);
});
test('Date folders persist encrypted pages, isolate server/account, and reject stale recall writes and traversal',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-cache-unit-'));
    const user=randomUUID(),conversationId=randomUUID(),query={conversationId,beforeSequence:null,count:30};
    const page={cacheVersion:'A'.repeat(64),messages:[{id:randomUUID(),conversationId,sequence:1,type:1,content:'private-cache-secret-测试',createdAt:'2026-11-30T12:00:00Z'}],hasMore:false};
    const factory=()=>createLocalChatCache({root,protectKey,unprotectKey});
    const disk=factory(),store=disk.open('https://one.test',user);
    assert.equal(await store.putPage(query,page,0),true);
    assert.equal((await factory().open('https://one.test',user).getPage(query)).page.messages[0].content,page.messages[0].content);
    assert.equal((await disk.open('https://two.test',user).getPage(query)).page,null);
    assert.equal((await disk.open('https://one.test',randomUUID()).getPage(query)).page,null);
    const files=await fs.readdir(store.folder,{recursive:true});assert(files.some(name=>name.includes('2026-11-30')));
    for(const file of files){const target=path.join(store.folder,file);if((await fs.stat(target)).isFile())assert(!(await fs.readFile(target)).includes(Buffer.from(page.messages[0].content)));}
    await store.invalidate(conversationId);assert.equal(await store.putPage(query,page,0),false);assert.equal((await store.getPage(query)).page,null);
    await assert.rejects(store.getPage({...query,conversationId:'../../other'}));
    await store.putPage(query,{...page,messages:[{...page.messages[0],recalledAt:new Date().toISOString(),mediaReference:'secret-ref'}]},1);
    const recalled=(await store.getPage(query)).page.messages[0];assert.equal(recalled.content,'');assert.equal(recalled.mediaReference,null);
    const entry=(await fs.readdir(path.join(store.folder,'messages','2026-11-30')))[0];await fs.writeFile(path.join(store.folder,'messages','2026-11-30',entry),'corrupt');
    assert.equal((await store.getPage(query)).page,null);
});
test('Protected image cache revalidates every hit and rejects revocation, wrong origin and old account handles',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-image-cache-unit-'));const user=randomUUID();let allowed=true,full=0,ranges=0;
    const token='test-'.repeat(10),url='https://one.test/api/messages/media/protected_ticket';
    const controller=createDesktopChatCache({root,safeStorage,getOrigin:()=> 'https://one.test',nativeImage:{createFromBuffer:()=>({getSize:()=>({width:2,height:1})})},fetch:async(url,options)=>{
        if(url.endsWith('/api/users/me'))return Response.json({success:true,data:{id:user}});
        if(!allowed)return new Response('',{status:403});
        if(options.headers.Range){ranges++;return new Response(Buffer.from([1]),{status:206,headers:{'content-type':'image/png'}});}
        full++;return new Response(Buffer.from([1,2,3,4]),{headers:{'content-type':'image/png'}});
    }});
    const handle=await controller.open(token),image={key:'chat:sample',url,createdAt:'2026-12-01'};
    assert.equal((await controller.image(handle,image)).cacheHit,false);assert.equal((await controller.image(handle,image)).cacheHit,true);assert.equal(full,1);assert.equal(ranges,1);
    await assert.rejects(controller.image(handle,{...image,url:'https://other.test/api/messages/media/ticket'}));
    allowed=false;await assert.rejects(controller.image(handle,image),/撤回/);
    controller.reset();await assert.rejects(controller.image(handle,image),/失效/);
});
test('Cache quota evicts data and a clear removes stored bodies',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-cache-quota-'));
    const store=createLocalChatCache({root,protectKey,unprotectKey,maxBytes:80}).open('https://one.test',randomUUID());
    const query={conversationId:randomUUID(),count:30,beforeSequence:null};
    await store.putPage(query,{cacheVersion:'B'.repeat(64),messages:[]},0);assert.equal((await store.stats()).entries,0);
    await store.clear();assert.equal((await store.stats()).bytes,0);
});

test('Older GUID account folders retain their keys and cached messages when promoted to IM account folders',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-cache-legacy-')),user=randomUUID();
    const factory=()=>createLocalChatCache({root,protectKey,unprotectKey});
    const store=factory().open('https://one.test',user),conversationId=randomUUID(),query={conversationId,count:30};
    const page={cacheVersion:'D'.repeat(64),messages:[{id:randomUUID(),conversationId,type:1,content:'Preserve older encrypted history',createdAt:'2026-12-01'}]};
    await store.putPage(query,page,0);
    const legacy=path.join(root,path.basename(store.folder),user.toLowerCase());await fs.mkdir(path.dirname(legacy),{recursive:true});await fs.rename(store.folder,legacy);
    const promoted=factory().open('https://one.test',user);
    assert.equal((await promoted.getPage(query)).page.messages[0].content,page.messages[0].content);
    assert.equal(path.basename(path.dirname(promoted.folder)),'im_'+user.replace(/-/g,''));await assert.rejects(fs.access(legacy));
});

test('WebP cache reads bounded container dimensions when nativeImage cannot decode it',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-webp-cache-')),user=randomUUID();
    const bytes=Buffer.alloc(30);bytes.write('RIFF');bytes.writeUInt32LE(22,4);bytes.write('WEBPVP8X',8);bytes.writeUInt32LE(10,16);bytes.writeUIntLE(31,24,3);bytes.writeUIntLE(23,27,3);
    const controller=createDesktopChatCache({root,safeStorage,getOrigin:()=> 'https://one.test',nativeImage:{createFromBuffer:()=>({getSize:()=>({width:0,height:0})})},fetch:async url=>url.endsWith('/api/users/me')?Response.json({success:true,data:{id:user}}):new Response(bytes,{headers:{'content-type':'image/webp'}})});
    const handle=await controller.open('webp-token-'.repeat(5)),image={key:'moment:sample',url:'https://one.test/api/moments/media/ticket'};
    const cached=await controller.image(handle,image);assert.equal(cached.width,32);assert.equal(cached.height,24);assert(cached.dataUrl.startsWith('data:image/webp;base64,'));
    assert.equal((await controller.image(handle,image)).cacheHit,true);
});

test('Browser-readable GIFs with trailing metadata retain original bytes when nativeImage cannot decode animation',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-gif-cache-')),user=randomUUID();
    const bytes=Buffer.concat([Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64'),Buffer.from([0,0])]);
    const controller=createDesktopChatCache({root,safeStorage,getOrigin:()=> 'https://one.test',
        nativeImage:{createFromBuffer:()=>({getSize:()=>({width:0,height:0})})},fetch:async url=>url.endsWith('/api/users/me')
            ?Response.json({success:true,data:{id:user}}):new Response(bytes,{headers:{'content-type':'image/gif'}})});
    const handle=await controller.open('gif-token-'.repeat(5));
    const result=await controller.image(handle,{key:'moment:gif',url:'https://one.test/api/moments/media/gif'});
    assert.equal(result.width,1);assert.equal(result.height,1);
    assert.deepEqual(Buffer.from(result.dataUrl.split(',')[1],'base64'),bytes,'GIF frames and trailing data must remain unchanged');
});

test('A cache decoder limitation returns a remote-render fallback while revoked media remains rejected',async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'im-decoder-cache-')),user=randomUUID();let denied=false;
    const controller=createDesktopChatCache({root,safeStorage,getOrigin:()=> 'https://one.test',
        nativeImage:{createFromBuffer:()=>{throw Error('unsupported decoder');}},fetch:async url=>url.endsWith('/api/users/me')
            ?Response.json({success:true,data:{id:user}}):new Response(Buffer.from('browser image fixture'),{status:denied?403:200,headers:{'content-type':'image/png'}})});
    const handle=await controller.open('fallback-token-'.repeat(5));
    const descriptor={key:'moment:fallback',url:'https://one.test/api/moments/media/fallback'};
    assert.equal(await controller.image(handle,descriptor),null);
    denied=true;await assert.rejects(controller.image(handle,descriptor),/不可访问或已撤回/);
});
