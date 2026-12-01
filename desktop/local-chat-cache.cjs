const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, createHash, createCipheriv, createDecipheriv } = require('node:crypto');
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
        bytes.readUInt32LE(4) + 8 === bytes.length && bytes.toString('ascii',8,12) === 'WEBP' && bytes.readUInt32LE(16) <= bytes.length - 20) {
        const chunk = bytes.toString('ascii',12,16);
        if (chunk === 'VP8X' && bytes.readUInt32LE(16) >= 10) {
            width = 1 + bytes.readUIntLE(24,3); height = 1 + bytes.readUIntLE(27,3);
        } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
            const packed = bytes.readUInt32LE(21); width = (packed & 0x3fff) + 1; height = ((packed >>> 14) & 0x3fff) + 1;
        } else if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
            width = bytes.readUInt16LE(26) & 0x3fff; height = bytes.readUInt16LE(28) & 0x3fff;
        }
    } else if (mime === 'image/gif' && bytes.length >= 14 && /^GIF8[79]a$/.test(bytes.toString('ascii',0,6)) && bytes.at(-1) === 0x3b) {
        width = bytes.readUInt16LE(6); height = bytes.readUInt16LE(8);
    }
    return width > 0 && height > 0 && width <= 12000 && height <= 12000 && width * height <= 40000000 ? { width,height } : { width:0,height:0 };
}

function createLocalChatCache({ root, protectKey, unprotectKey, maxBytes = 300 * 1024 * 1024, maxAgeMs = 90 * 86400000 }) {
    const stores = new Map();
    return {
        open(origin, userId) {
            if (!guid(userId)) throw Error('缓存账号无效');
            const folder = path.join(root, digest(new URL(origin).origin).slice(0,24), userId.toLowerCase());
            if (!stores.has(folder)) stores.set(folder, createStore(folder));
            return stores.get(folder);
        }
    };

    function createStore(folder) {
        let key, index, queue = Promise.resolve(), epoch = 0;
        const revisions = new Map();
        const run = task => {
            const pending = queue.catch(()=>{}).then(async()=>{ await init(); return task(); });
            queue = pending; return pending;
        };
        const seal = bytes => {
            const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm',key,iv);
            return Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
        };
        const open = bytes => {
            const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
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
            if (key) return;
            await fs.mkdir(folder,{recursive:true});
            try { key=Buffer.from(unprotectKey(await fs.readFile(path.join(folder,'key.protected'))),'base64'); }
            catch(error) {
                if(error.code!=='ENOENT') throw error;
                key=randomBytes(32); await atomic('key.protected',protectKey(key.toString('base64')));
            }
            if(key.length!==32) throw Error('本地缓存密钥无效');
            try { index=JSON.parse(open(await fs.readFile(path.join(folder,'index.enc')))); }
            catch { index={}; }
        }
        async function saveIndex() { await atomic('index.enc',seal(Buffer.from(JSON.stringify(index)))); }
        async function remove(name) {
            const entry=index[name];
            if(entry) await fs.rm(path.join(folder,entry.file),{force:true});
            delete index[name];
        }
        async function trim() {
            let total=Object.values(index).reduce((sum,item)=>sum+item.bytes,0);
            for(const [name,item] of Object.entries(index).sort((a,b)=>a[1].used-b[1].used)) {
                if(Date.now()-item.used<=maxAgeMs && total<=maxBytes) continue;
                total-=item.bytes; await remove(name);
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
            const encrypted=seal(bytes), file=path.join(kind,day(date),digest(name)+'.enc');
            if(index[name]?.file!==file) await remove(name);
            await atomic(file,encrypted);
            index[name]={file,bytes:encrypted.length,used:Date.now(),conversationId};
            await trim(); await saveIndex();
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
            clear() {epoch+=1000000;revisions.clear();return run(async()=>{for(const name of Object.keys(index))await remove(name);await saveIndex();});},
            stats: () => run(()=>({bytes:Object.values(index).reduce((sum,item)=>sum+item.bytes,0),entries:Object.keys(index).length})),
            folder
        };
    }
}

function createDesktopChatCache({ root, safeStorage, fetch, getOrigin, nativeImage }) {
    const disk=createLocalChatCache({root,protectKey:value=>safeStorage.encryptString(value),unprotectKey:value=>safeStorage.decryptString(value)});
    let current, revision=0;
    const active = handle => {if(!current||current.handle!==handle||current.origin!==getOrigin())throw Error('缓存会话已失效');return current;};
    const stillActive = context => {if(context!==current)throw Error('缓存会话已切换');};
    const imageJobs=new Map();
    let imageCount=0;const imageWaiting=[];
    async function imageSlot(){if(imageCount<2)imageCount++;else await new Promise(resolve=>imageWaiting.push(resolve));return()=>{const next=imageWaiting.shift();if(next)next();else imageCount--;};}
    return {
        async open(token) {
            if(!safeStorage.isEncryptionAvailable()) return null;
            if(typeof token!=='string'||token.length<20||token.length>16000) throw Error('缓存登录无效');
            const origin=getOrigin(); if(current?.token===token&&current.origin===origin) return current.handle;
            const requestRevision=++revision; current=null;
            const response=await fetch(new URL('/api/users/me',origin).href,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
            if(!response.ok) throw Error('无法验证本地缓存账号');
            const result=await response.json(); if(!result.success||!guid(result.data?.id)) throw Error('缓存账号无效');
            if(requestRevision!==revision||origin!==getOrigin())throw Error('缓存登录已切换');
            current={handle:randomBytes(24).toString('hex'),token,origin,store:disk.open(origin,result.data.id)};
            return current.handle;
        },
        reset(){revision++;current=null;},
        async getPage(handle,query){const context=active(handle),value=await context.store.getPage(query);stillActive(context);return value;},
        async putPage(handle,query,page,version){const context=active(handle);return context.store.putPage(query,page,version);},
        invalidate(handle,id){return active(handle).store.invalidate(id);},
        clear(handle){return active(handle).store.clear();},
        stats(handle){return active(handle).store.stats();},
        async image(handle,{key,url,createdAt,conversationId}) {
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
                const mime=(response.headers.get('content-type')||'').split(';')[0];
                if(!['image/png','image/jpeg','image/gif','image/webp'].includes(mime)) {await response.body?.cancel();throw Error('图片格式无效');}
                const reader=response.body.getReader(),parts=[];let length=0;
                while(true){const {done,value}=await reader.read();if(done)break; length+=value.length;if(length>20*1024*1024){await reader.cancel();throw Error('图片超过缓存上限');}parts.push(Buffer.from(value));}
                stillActive(context);
                const bytes=Buffer.concat(parts);
                let size=nativeImage.createFromBuffer(bytes).getSize();
                if(!size.width||!size.height)size=webImageSize(bytes,mime);
                if(!size.width||!size.height)throw Error('图片无法解析');
                cached={dataUrl:`data:${mime};base64,${bytes.toString('base64')}`,width:size.width,height:size.height};
                const saved=await context.store.putImage(key,createdAt,cached,conversationId,imageRevision);stillActive(context);if(!saved)throw Error('原消息状态已变化');return {...cached,cacheHit:false};
                } finally {release();}
            })().finally(()=>imageJobs.delete(jobKey));
            imageJobs.set(jobKey,job);return job;
        }
    };
}
module.exports={createLocalChatCache,createDesktopChatCache};
