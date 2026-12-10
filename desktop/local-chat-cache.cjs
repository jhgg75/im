const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, createHash, createCipheriv, createDecipheriv } = require('node:crypto');
const { encryptedVideoSize, writeEncryptedVideo, readEncryptedVideo } = require('./encrypted-video.cjs');
const { createVideoPlayback } = require('./video-playback.cjs');
const digest = value => createHash('sha256').update(value).digest('hex');
const guid = value => typeof value === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const day = value => {
    const date = new Date(value || Date.now());
    if (!Number.isFinite(date.getTime())) throw Error('缓存日期无效');
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
};

function webImageSize(bytes, mime) {
    let width = 0, height = 0;
    if (mime === 'image/webp' && bytes.length >= 30 && bytes.toString('ascii',0,4) === 'RIFF' &&
        bytes.readUInt32LE(4) + 8 <= bytes.length && bytes.toString('ascii',8,12) === 'WEBP' && bytes.readUInt32LE(16) <= bytes.length - 20) {
        const chunk = bytes.toString('ascii',12,16);
        if (chunk === 'VP8X' && bytes.readUInt32LE(16) >= 10) {
            width = 1 + bytes.readUIntLE(24,3); height = 1 + bytes.readUIntLE(27,3);
        } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
            const packed = bytes.readUInt32LE(21); width = (packed & 0x3fff) + 1; height = ((packed >>> 14) & 0x3fff) + 1;
        } else if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
            width = bytes.readUInt16LE(26) & 0x3fff; height = bytes.readUInt16LE(28) & 0x3fff;
        }
    } else if (mime === 'image/gif' && bytes.length >= 14 && /^GIF8[79]a$/.test(bytes.toString('ascii',0,6))) {
        width = bytes.readUInt16LE(6); height = bytes.readUInt16LE(8);
    }
    return width > 0 && height > 0 && width <= 12000 && height <= 12000 && width * height <= 40000000 ? { width,height } : { width:0,height:0 };
}

function createLocalChatCache({ root, protectKey, unprotectKey, maxBytes = 300 * 1024 * 1024, maxAgeMs = 90 * 86400000 }) {
    const stores = new Map();
    return {
        open(origin, userId) {
            if (!guid(userId)) throw Error('缓存账号无效');
            const serverFolder = path.join(root, digest(new URL(origin).origin).slice(0,24));
            const folder = path.join(root, 'im_' + userId.toLowerCase().replace(/-/g, ''), path.basename(serverFolder));
            if (!stores.has(folder)) stores.set(folder, createStore(folder, path.join(serverFolder, userId.toLowerCase())));
            return stores.get(folder);
        }
    };

    function createStore(folder, legacyFolder) {
        let key, index, queue = Promise.resolve(), epoch = 0;
        const revisions = new Map();
        const pinned = new Map();
        const videosFolder = path.join('FileStorage', 'Video');
        const run = task => {
            const pending = queue.catch(()=>{}).then(async()=>{ await init(); return task(); });
            queue = pending; return pending;
        };
        const seal = (bytes, purpose) => {
            const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm',key,iv);
            if (purpose) cipher.setAAD(purpose);
            return Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
        };
        const open = (bytes, purpose) => {
            const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
            if (purpose) decipher.setAAD(purpose);
            decipher.setAuthTag(bytes.subarray(-16));
            return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]);
        };
        async function atomic(relative, bytes) {
            const target = path.join(folder,relative);
            await fs.mkdir(path.dirname(target),{recursive:true});
            const temporary = target+'.'+randomBytes(6).toString('hex')+'.tmp';
            await fs.writeFile(temporary,bytes,{mode:0o600});
            await fs.rename(temporary,target);
        }
        async function init() {
            if (key && index) return;
            try { await fs.access(folder); }
            catch (error) {
                if (error.code !== 'ENOENT') throw error;
                await fs.mkdir(path.dirname(folder),{recursive:true});
                try { await fs.rename(legacyFolder, folder); await fs.rmdir(path.dirname(legacyFolder)).catch(()=>{}); }
                catch (legacyError) { if (legacyError.code !== 'ENOENT') throw legacyError; }
            }
            await fs.mkdir(folder,{recursive:true});
            try { key=Buffer.from(unprotectKey(await fs.readFile(path.join(folder,'key.protected'))),'base64'); }
            catch(error) {
                if(error.code!=='ENOENT') throw error;
                key=randomBytes(32); await atomic('key.protected',protectKey(key.toString('base64')));
            }
            if(key.length!==32) throw Error('本地缓存密钥无效');
            try { index=JSON.parse(open(await fs.readFile(path.join(folder,'index.enc')))); }
            catch { index={}; }
            const videoFiles = await fs.readdir(path.join(folder, videosFolder), { withFileTypes: true })
                .catch(error => { if (error.code === 'ENOENT') return []; throw error; });
            const tracked = new Set(Object.values(index).filter(item => item.kind === 'video').map(item => item.file));
            for (const file of videoFiles) {
                const relative = path.join(videosFolder, file.name);
                if (file.isFile() && /^Video_[a-f\d]{32}\.enc(?:\.part)?$/.test(file.name) && !tracked.has(relative)) {
                    await fs.rm(path.join(folder, relative), { force: true });
                }
            }
            if (videoFiles.length) { await trim(); await saveIndex(); }
        }
        async function saveIndex() { await atomic('index.enc',seal(Buffer.from(JSON.stringify(index)))); }
        async function remove(name) {
            const entry=index[name];
            if(entry) await fs.rm(path.join(folder,entry.file),{force:true});
            delete index[name];
        }
        async function trim() {
            let total=Object.values(index).reduce((sum,item)=>sum+(item.temporary ? 0 : item.bytes),0);
            for(const [name,item] of Object.entries(index).sort((a,b)=>a[1].used-b[1].used)) {
                if (pinned.has(item.file) || (!item.temporary && Date.now()-item.used<=maxAgeMs && total<=maxBytes)) continue;
                if (!item.temporary) total-=item.bytes;
                await remove(name);
            }
        }
        const pageKey = query => {
            if(!guid(query.conversationId) || !Number.isInteger(query.count) || query.count<1 || query.count>100 ||
                (query.beforeSequence!=null && (!Number.isSafeInteger(query.beforeSequence)||query.beforeSequence<1))) throw Error('缓存分页无效');
            return `page:${query.conversationId.toLowerCase()}:${query.beforeSequence||'latest'}:${query.count}`;
        };
        async function read(name) {
            const entry=index[name]; if(!entry) return null;
            if(Date.now()-entry.used>maxAgeMs){await remove(name);await saveIndex();return null;}
            try { const bytes=open(await fs.readFile(path.join(folder,entry.file))); entry.used=Date.now(); await saveIndex(); return bytes; }
            catch {await remove(name);await saveIndex();return null;}
        }
        async function write(name,kind,date,bytes,conversationId) {
            const dateFolder = day(date), prefix = kind === 'messages' ? 'Msg' : kind === 'images' ? 'Img' : 'File';
            const encrypted=seal(bytes), file=path.join(kind,dateFolder,`${prefix}_${dateFolder.replace(/-/g,'')}_${digest(name).slice(0,32)}.enc`);
            if(index[name]?.file!==file) await remove(name);
            await atomic(file,encrypted);
            index[name]={file,kind,bytes:encrypted.length,used:Date.now(),conversationId};
            await trim(); await saveIndex();
        }
        const videoKey = ({ id, conversationId }) => `video:${conversationId}:${id}`;
        const videoPurpose = (file, block) => Buffer.from(`chat-video:v1:${path.basename(file)}:${block}`);
        function holdVideo(name, record) {
            const file = path.join(folder, record.file);
            pinned.set(record.file, (pinned.get(record.file) || 0) + 1);
            let released = false;
            return {
                size: record.length,
                type: record.type,
                oversized: record.temporary && !!record.tag,
                read(start, end, signal) {
                    return readEncryptedVideo(file, record.length, start, end,
                        (bytes, block) => open(bytes, videoPurpose(record.file, block)), signal,
                        () => { void run(async () => {
                            if (index[name]?.file === record.file) { await remove(name); await saveIndex(); }
                        }).catch(() => {}); });
                },
                release() {
                    if (released) return;
                    released = true;
                    const remaining = pinned.get(record.file) - 1;
                    if (remaining) pinned.set(record.file, remaining);
                    else pinned.delete(record.file);
                    void run(async () => { await trim(); await saveIndex(); }).catch(() => {});
                }
            };
        }
        function acquireVideo(info) {
            return run(async () => {
                const name = videoKey(info), record = index[name];
                if (!record) return null;
                const disk = await fs.lstat(path.join(folder, record.file)).catch(() => null);
                if (!info.tag || record.tag !== info.tag || record.type !== info.type || record.length !== info.size ||
                    Date.now() - record.used > maxAgeMs || !disk?.isFile() || disk.size !== record.bytes) {
                    await remove(name); await saveIndex(); return null;
                }
                record.used = Date.now();
                await saveIndex();
                return holdVideo(name, record);
            });
        }
        async function saveVideo(info, body, expectedRevision, signal, progress) {
            const name = videoKey(info);
            const file = path.join(videosFolder, 'Video_' + randomBytes(16).toString('hex') + '.enc');
            const target = path.join(folder, file), temporary = target + '.part';
            const bytes = encryptedVideoSize(info.size);
            await run(() => fs.mkdir(path.dirname(target), { recursive: true }));
            try {
                await writeEncryptedVideo(temporary, body, info.size,
                    (block, index) => seal(block, videoPurpose(file, index)), signal, progress);
                return await run(async () => {
                    signal.throwIfAborted();
                    if (epoch + (revisions.get(info.conversationId) || 0) !== expectedRevision) throw Error('原消息状态已变化');
                    await remove(name);
                    await fs.rename(temporary, target);
                    const record = { file, kind: 'video', bytes, length: info.size, type: info.type, tag: info.tag,
                        used: Date.now(), conversationId: info.conversationId, temporary: !info.tag || bytes > maxBytes };
                    index[name] = record;
                    const asset = holdVideo(name, record);
                    try { await trim(); await saveIndex(); return asset; }
                    catch (error) { asset.release(); await remove(name); throw error; }
                });
            } finally { await fs.rm(temporary, { force: true }); }
        }
        return {
            getPage: query => run(async()=>({page:JSON.parse((await read(pageKey(query)))?.toString()||'null'),revision:epoch+(revisions.get(query.conversationId)||0)})),
            putPage: (query,page,revision) => run(async()=>{
                if(epoch+(revisions.get(query.conversationId)||0)!==revision) return false;
                if(!/^[A-F\d]{64}$/.test(page.cacheVersion||'')||!Array.isArray(page.messages)||page.messages.length>100) return false;
                const clean=structuredClone(page);
                for(const message of clean.messages) {
                    if(message.conversationId!==query.conversationId) throw Error('缓存会话不匹配');
                    if(message.recalledAt) {message.content='';message.extraData=null;message.mediaReference=null;}
                    else if(message.mediaReference) {message.content='';message.mediaExpiresAt=null;}
                }
                const bytes=Buffer.from(JSON.stringify(clean)); if(bytes.length>2*1024*1024) return false;
                await write(pageKey(query),'messages',clean.messages.at(-1)?.createdAt,bytes,query.conversationId); return true;
            }),
            invalidate(conversationId) {
                if(!guid(conversationId)) return Promise.resolve();
                revisions.set(conversationId,(revisions.get(conversationId)||0)+1);
                return run(async()=>{for(const [name,item] of Object.entries(index)) if(item.conversationId===conversationId) await remove(name); await saveIndex();});
            },
            getImage: name => run(async()=>{const bytes=await read('image:'+name);return bytes?JSON.parse(bytes.toString()):null;}),
            revision: id => epoch+(revisions.get(id) || 0),
            putImage: (name,date,image,conversationId,expectedRevision) => run(async()=>{
                if(expectedRevision!==undefined && epoch+(revisions.get(conversationId)||0)!==expectedRevision)return false;
                await write('image:'+name,'images',date,Buffer.from(JSON.stringify(image)),conversationId);return true;
            }),
            removeImage: name => run(async()=>{await remove('image:'+name);await saveIndex();}),
            getFile: id => run(async()=>read('file:'+id)),
            putFile: (id,date,bytes,conversationId,expectedRevision) => run(async()=>{
                if(epoch+(revisions.get(conversationId)||0)!==expectedRevision) return false;
                await write('file:'+id,'FileStorage/File',date,bytes,conversationId); return true;
            }),
            removeFile: id => run(async()=>{await remove('file:'+id);await saveIndex();}),
            acquireVideo,
            saveVideo,
            removeVideo: info => run(async () => { await remove(videoKey(info)); await saveIndex(); }),
            clear() {epoch+=1000000;revisions.clear();return run(async()=>{for(const name of Object.keys(index))await remove(name);await saveIndex();});},
            flush: () => run(() => {}),
            applyRetention(cutoff) { return run(async () => {
                if (!Number.isFinite(cutoff) || cutoff < 0) throw Error('聊天清理边界无效');
                let previous = 0;
                try { previous = Number(JSON.parse(open(await fs.readFile(path.join(folder, 'retention.enc')))).cutoff); }
                catch (error) { if (error.code !== 'ENOENT') throw Error('无法校验本地聊天清理边界'); }
                if (!Number.isFinite(previous) || previous < 0) throw Error('本地聊天清理边界无效');
                if (cutoff > previous) {
                    epoch += 1000000; revisions.clear();
                    for (const name of Object.keys(index)) await remove(name);
                    await saveIndex();
                    await atomic('retention.enc', seal(Buffer.from(JSON.stringify({ cutoff }))));
                }
                return Math.max(previous, cutoff);
            }); },
            stats: () => run(()=>{
                const categories = { messages: {bytes:0,entries:0}, images: {bytes:0,entries:0}, files: {bytes:0,entries:0} };
                for (const [name,item] of Object.entries(index)) {
                    const category = categories[name.startsWith('file:') || name.startsWith('video:') ? 'files' : name.startsWith('image:') ? 'images' : 'messages'];
                    category.bytes += item.bytes; category.entries++;
                }
                return {bytes:Object.values(index).reduce((sum,item)=>sum+item.bytes,0),entries:Object.keys(index).length,categories,maxBytes,folder};
            }),
            folder
        };
    }
}

function createDesktopChatCache({ root, safeStorage, fetch, getOrigin, nativeImage, storage, now = () => performance.now() }) {
    let disk;
    const diskReady = async () => {
        if (!disk) {
            const directory = storage ? (await storage.settings()).directory : root;
            if (!disk) disk = createLocalChatCache({root:directory,protectKey:value=>safeStorage.encryptString(value),unprotectKey:value=>safeStorage.decryptString(value)});
        }
        return disk;
    };
    let current, revision=0;
    const active = handle => {if(!current||current.handle!==handle||current.origin!==getOrigin())throw Error('缓存会话已失效');return current;};
    const stillActive = context => {if(context!==current)throw Error('缓存会话已切换');};
    const expiredPage = (page, cutoff) => cutoff > 0 && page?.messages?.some(message => {
        const time = value => Date.parse(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value + 'Z' : value);
        return !Number.isFinite(time(message.createdAt)) || time(message.createdAt) < cutoff ||
            (message.replyToMessage && (!Number.isFinite(time(message.replyToMessage.createdAt)) || time(message.replyToMessage.createdAt) < cutoff));
    });
    const superseded = Symbol('chat-retention-superseded');
    async function requireRetention(context) {
        for (let attempt = 0; attempt < 3; attempt++) {
            stillActive(context);
            if (context.retention?.deadline > now()) return context.retention;
            const policyEpoch = context.policyEpoch || 0;
            if (!context.retentionTask || context.retentionTask.epoch !== policyEpoch) {
                const currentTask = { epoch: policyEpoch, task: null };
                currentTask.task = (async () => {
                    const startedAt = now();
                    const response = await fetch(new URL('/api/messages/retention', context.origin).href, {
                        headers: { Authorization: 'Bearer ' + context.token }, redirect: 'error', signal: AbortSignal.timeout(15000)
                    });
                    if (!response.ok) throw Error('需要连接服务器校验聊天缓存');
                    const result = await response.json(), state = result.data;
                    const serverTime = Date.parse(state?.serverTimeUtc), deadline = Date.parse(state?.cacheValidUntilUtc);
                    const cutoff = state?.purgedBeforeUtc ? Date.parse(state.purgedBeforeUtc) : 0;
                    if (!result.success || !Number.isFinite(serverTime) || !Number.isFinite(deadline) || !Number.isFinite(cutoff) ||
                        cutoff > serverTime || deadline <= serverTime || deadline - serverTime > 130000) throw Error('服务器聊天缓存规则无效');
                    stillActive(context);
                    if (policyEpoch !== (context.policyEpoch || 0)) throw superseded;
                    const effectiveCutoff = await context.store.applyRetention(cutoff);
                    stillActive(context);
                    if (policyEpoch !== (context.policyEpoch || 0)) throw superseded;
                    const expiresAt = startedAt + Math.max(1, deadline - serverTime - 1000);
                    if (expiresAt <= now()) throw superseded;
                    context.retention = { cutoff: effectiveCutoff, deadline: expiresAt };
                    return context.retention;
                })().catch(error => {
                    stillActive(context);
                    if (policyEpoch !== (context.policyEpoch || 0)) throw superseded;
                    throw error;
                }).finally(() => { if (context.retentionTask === currentTask) context.retentionTask = null; });
                context.retentionTask = currentTask;
            }
            try { return await context.retentionTask.task; }
            catch (error) { if (error !== superseded) throw error; }
        }
        throw Error('需要连接服务器校验聊天缓存');
    }
    const imageJobs=new Map();
    const fileJobs=new Map(), pending = new Set();
    const videos = createVideoPlayback({ fetch, validate: requireRetention, isActive: context => current === context && context.origin === getOrigin() });
    let moving;
    const operation = async action => {
        if (moving) await moving;
        const job = Promise.resolve().then(action); pending.add(job);
        try { return await job; } finally { pending.delete(job); }
    };
    const describeStorage = async context => {
        const value = await storage.settings(); stillActive(context);
        try { const stats = await context.store.stats(); stillActive(context); return {...value,...stats,available:true}; }
        catch (error) {
            stillActive(context);
            return {...value,bytes:0,entries:0,maxBytes:300*1024*1024,categories:{},available:false,notice:value.notice||'无法读取缓存目录，请检查磁盘和访问权限'};
        }
    };
    let imageCount=0;const imageWaiting=[];
    async function imageSlot(){if(imageCount<2)imageCount++;else await new Promise(resolve=>imageWaiting.push(resolve));return()=>{const next=imageWaiting.shift();if(next)next();else imageCount--;};}
    return {
        open(token) { return operation(async () => {
            if(!safeStorage.isEncryptionAvailable()) return null;
            if(typeof token!=='string'||token.length<20||token.length>16000) throw Error('缓存登录无效');
            const origin=getOrigin(); if(current?.token===token&&current.origin===origin) return current.handle;
            const requestRevision=++revision; videos.revoke(current); current=null;
            const response=await fetch(new URL('/api/users/me',origin).href,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
            if(!response.ok) throw Error('无法验证本地缓存账号');
            const result=await response.json(); if(!result.success||!guid(result.data?.id)) throw Error('缓存账号无效');
            if(requestRevision!==revision||origin!==getOrigin())throw Error('缓存登录已切换');
            const cache = await diskReady();
            if(requestRevision!==revision||origin!==getOrigin())throw Error('缓存登录已切换');
            current={handle:randomBytes(24).toString('hex'),token,origin,userId:result.data.id,store:cache.open(origin,result.data.id)};
            return current.handle;
        }); },
        reset(){revision++;videos.revoke(current);current=null;},
        getPage(handle,query){return operation(async()=>{
            const context=active(handle), policy=await requireRetention(context), epoch=context.policyEpoch || 0;
            const value=await context.store.getPage(query);stillActive(context);
            if (policy.deadline <= now() || epoch !== (context.policyEpoch || 0)) throw Error('聊天缓存需要重新校验');
            if (expiredPage(value.page, policy.cutoff)) { await context.store.invalidate(query.conversationId); return { page:null, revision:context.store.revision(query.conversationId) }; }
            return value;
        });},
        putPage(handle,query,page,version){return operation(async()=>{
            const context=active(handle),policy=await requireRetention(context);
            if (expiredPage(page,policy.cutoff)) return false;
            return context.store.putPage(query,page,version);
        });},
        invalidate(handle,id){return operation(()=>{const context=active(handle);videos.revoke(context,id);return context.store.invalidate(id);});},
        clear(handle){return operation(()=>{const context=active(handle);videos.revoke(context);context.policyEpoch=(context.policyEpoch||0)+1;context.retention=null;return context.store.clear();});},
        stats(handle){return operation(()=>active(handle).store.stats());},
        storage(handle){return operation(()=>describeStorage(active(handle)));},
        configureStorage(handle,value) { return operation(async()=>{
            active(handle);
            const result = await storage.configure(value);
            for (const job of fileJobs.values()) if(job.automatic && (!result.autoDownload || job.size >= result.autoDownloadMB*1024*1024)) job.controller.abort();
            return result;
        }); },
        async moveStorage(handle,parent) {
            if (moving) throw Error('正在迁移缓存，请稍候');
            active(handle);
            let unlock; moving = new Promise(resolve => {unlock=resolve;});
            videos.revoke(current);
            for(const job of fileJobs.values()) if(job.automatic)job.controller.abort();
            try {
                await Promise.allSettled([...pending]); await active(handle).store.flush();
                await storage.move(parent); disk=null; const cache=await diskReady();
                if(current)current.store=cache.open(current.origin,current.userId);
                return describeStorage(active(handle));
            } finally {moving=null;unlock();}
        },
        video(handle, id, descriptor, progress) {
            if (moving) throw Error('正在迁移缓存，请稍候');
            return operation(() => videos.prepare(active(handle), id, descriptor, progress));
        },
        cancelVideo: (id, keepForPlayback) => videos.cancel(id, keepForPlayback),
        serveVideo: request => videos.serve(request),
        image(handle,image) { return operation(async()=>{
            const {key,url,createdAt,conversationId}=image;
            const context=active(handle), target=new URL(url,context.origin);
            if(target.origin!==context.origin||target.username||target.password||!/^\/api\/(?:messages|moments)\/media\/[a-zA-Z\d_.~-]+$/.test(target.pathname)||
                typeof key!=='string'||key.length>160||!key.startsWith('moment:')&&!key.startsWith('chat:'))throw Error('图片缓存来源无效');
            if(conversationId&&!guid(conversationId))throw Error('图片缓存会话无效');
            const jobKey=context.handle+key+target.href;
            if(imageJobs.has(jobKey)) return imageJobs.get(jobKey);
            const job=(async()=>{
                const release=await imageSlot();
                try {
                stillActive(context);
                const imageRevision=context.store.revision(conversationId);
                let cached=await context.store.getImage(key); stillActive(context);
                // Even a local hit must pass the current signed-media permission and
                // recall check. Offline/unavailable servers never expose stale bytes.
                const response=await fetch(target.href,{headers:cached?{Range:'bytes=0-0'}:{},redirect:'error',signal:AbortSignal.timeout(120000)});
                if(!response.ok){await context.store.removeImage(key);throw Error('图片不可访问或已撤回');}
                if(cached){await response.body?.cancel();stillActive(context);if(context.store.revision(conversationId)!==imageRevision)throw Error('原消息状态已变化');return {...cached,cacheHit:true};}
                const mime=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
                if(!['image/png','image/jpeg','image/gif','image/webp'].includes(mime)) {await response.body?.cancel();return null;}
                const reader=response.body.getReader(),parts=[];let length=0;
                while(true){const {done,value}=await reader.read();if(done)break; length+=value.length;if(length>20*1024*1024){await reader.cancel();throw Error('图片超过缓存上限');}parts.push(Buffer.from(value));}
                stillActive(context);
                const bytes=Buffer.concat(parts);
                let size={width:0,height:0};
                try { size=nativeImage.createFromBuffer(bytes).getSize(); } catch { /* The renderer has additional animated/image decoders. */ }
                if(!size.width||!size.height)size=webImageSize(bytes,mime);
                if(!size.width||!size.height)return null;
                cached={dataUrl:`data:${mime};base64,${bytes.toString('base64')}`,width:size.width,height:size.height};
                const saved=await context.store.putImage(key,createdAt,cached,conversationId,imageRevision);stillActive(context);if(!saved)throw Error('原消息状态已变化');return {...cached,cacheHit:false};
                } finally {release();}
            })().finally(()=>imageJobs.delete(jobKey));
            imageJobs.set(jobKey,job);return job;
        }); },
        file(handle,descriptor) { return operation(async()=>{
            const context=active(handle), {id,url,createdAt,conversationId,size,automatic=false}=descriptor||{};
            if(!guid(id)||!guid(conversationId)||!Number.isSafeInteger(size)||size<0||size>100*1024*1024||typeof automatic!=='boolean')throw Error('文件缓存参数无效');
            const target=new URL(url,context.origin);
            if(target.origin!==context.origin||target.username||target.password||!/^\/api\/messages\/media\/[a-zA-Z\d_.~-]+$/.test(target.pathname))throw Error('文件缓存来源无效');
            const settings=storage?await storage.settings():{autoDownload:true,autoDownloadMB:20};
            if(automatic&&(!size||!settings.autoDownload||size>=settings.autoDownloadMB*1024*1024))return {skipped:true};
            const jobKey=context.handle+':'+id;
            const resultForCaller = value => automatic ? {...value,bytes:undefined} : value;
            if(fileJobs.has(jobKey))return resultForCaller(await fileJobs.get(jobKey).task);
            const controller=new AbortController();
            const task=(async()=>{
                const release=await imageSlot();
                try {
                    stillActive(context); controller.signal.throwIfAborted();
                    const fileRevision=context.store.revision(conversationId);
                    let bytes=await context.store.getFile(id);stillActive(context);
                    const response=await fetch(target.href,{headers:bytes?{Range:'bytes=0-0'}:{},redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
                    if(!response.ok){await context.store.removeFile(id);throw Error('文件不可访问或已撤回');}
                    if(bytes){await response.body?.cancel();stillActive(context);if(context.store.revision(conversationId)!==fileRevision)throw Error('原消息状态已变化');return {bytes,cacheHit:true,size:bytes.length};}
                    const maximum=automatic?Math.min(100*1024*1024,settings.autoDownloadMB*1024*1024-1):100*1024*1024;
                    const length=Number(response.headers.get('content-length'));
                    if(Number.isFinite(length)&&length>maximum){await response.body?.cancel();throw Error('文件超过自动下载或缓存上限');}
                    const reader=response.body.getReader(),parts=[];let total=0;
                    while(true){const value=await reader.read();if(value.done)break;total+=value.value.length;if(total>maximum){await reader.cancel();throw Error('文件超过自动下载或缓存上限');}parts.push(Buffer.from(value.value));}
                    if(!total)throw Error('文件内容为空');
                    bytes=Buffer.concat(parts);stillActive(context);controller.signal.throwIfAborted();
                    if(!await context.store.putFile(id,createdAt,bytes,conversationId,fileRevision))throw Error('原消息状态已变化');
                    return {bytes,cacheHit:false,size:bytes.length};
                } finally {release();}
            })().finally(()=>fileJobs.delete(jobKey));
            fileJobs.set(jobKey,{task,controller,automatic,size});return resultForCaller(await task);
        }); }
    };
}
module.exports={createLocalChatCache,createDesktopChatCache};
