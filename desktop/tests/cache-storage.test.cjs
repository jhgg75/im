const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, randomBytes } = require('node:crypto');
const { createCacheStorage } = require('../cache-storage.cjs');
const { createDesktopChatCache } = require('../local-chat-cache.cjs');

async function setup() {
    const work = await fs.mkdtemp(path.join(os.tmpdir(), 'im-storage-'));
    const root = path.join(work, 'old-cache'), settingsFile = path.join(work, 'profile', 'cache-settings.json');
    const storage = createCacheStorage({ defaultRoot: root, settingsFile }); await storage.ready;
    return { work, root, settingsFile, storage };
}

test('Storage preferences persist, reject invalid limits, and migrate complete account folders with verified bytes', async () => {
    const f = await setup();
    assert.equal((await f.storage.settings()).autoDownloadMB, 20);
    await assert.rejects(f.storage.configure({ autoDownload: true, autoDownloadMB: 0 }));
    await assert.rejects(f.storage.configure({ autoDownload: 'yes', autoDownloadMB: 20 }));
    await f.storage.configure({ autoDownload: false, autoDownloadMB: 10 });
    const directory = path.join(f.root, 'server', 'im_' + randomUUID().replace(/-/g, ''), 'FileStorage', 'File', '2026-12-03');
    await fs.mkdir(directory, { recursive: true }); const bytes = randomBytes(5000);
    await fs.writeFile(path.join(directory, 'File_20261203_sample.enc'), bytes);
    const moved = await f.storage.move(path.join(f.work, 'new-parent'));
    assert.equal(moved.directory, path.join(f.work, 'new-parent', 'IM Files'));
    assert((await fs.readFile(path.join(moved.directory, path.relative(f.root, directory), 'File_20261203_sample.enc'))).equals(bytes));
    await assert.rejects(fs.access(f.root));
    const restarted = createCacheStorage({ defaultRoot: f.root, settingsFile: f.settingsFile });
    assert.deepEqual(await restarted.settings(), moved);
    assert.equal((await restarted.move(moved.directory)).directory, moved.directory);
    if (process.platform === 'win32') assert.equal((await restarted.move(moved.directory.toLowerCase())).directory, moved.directory);
});

test('Cancel/no change, overlapping roots, occupied targets and failed persistence never discard the source cache', async () => {
    const f = await setup(); await fs.mkdir(f.root, { recursive: true }); await fs.writeFile(path.join(f.root, 'keep.enc'), 'keep');
    const occupied = path.join(f.work, 'occupied', 'IM Files'); await fs.mkdir(occupied, { recursive: true }); await fs.writeFile(path.join(occupied, 'unrelated.txt'), 'untouched');
    await assert.rejects(f.storage.move(path.join(f.root, 'nested')), /互相包含/);
    await assert.rejects(f.storage.move(occupied), /不是空目录/);
    await fs.rename(f.settingsFile, f.settingsFile + '.backup'); await fs.mkdir(f.settingsFile);
    await assert.rejects(f.storage.move(path.join(f.work, 'no-commit')));
    assert.equal(await fs.readFile(path.join(f.root, 'keep.enc'), 'utf8'), 'keep');
    assert.equal(await fs.readFile(path.join(occupied, 'unrelated.txt'), 'utf8'), 'untouched');
    await assert.rejects(fs.access(path.join(f.work, 'no-commit', 'IM Files')));
});

test('Links inside a cache cannot cause an outside folder to be copied or deleted', async () => {
    const f = await setup(), outside = path.join(f.work, 'outside');
    await fs.mkdir(f.root, { recursive: true }); await fs.mkdir(outside); await fs.writeFile(path.join(outside, 'private.txt'), 'outside');
    await fs.symlink(outside, path.join(f.root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(f.storage.move(path.join(f.work, 'new')), /链接/);
    assert.equal(await fs.readFile(path.join(outside, 'private.txt'), 'utf8'), 'outside');
});

test('An unavailable previous cache location can be replaced without deleting anything at that location', async () => {
    const f=await setup();
    const value=await f.storage.move(path.join(f.work,'available-drive'));
    assert.equal(value.directory,path.join(f.work,'available-drive','IM Files'));
    assert(value.notice.includes('不可访问'));
    await assert.rejects(fs.access(f.root));
});

async function controllerFixture() {
    const f = await setup(), userId = randomUUID(); let allowed = true, full = 0, ranges = 0, held;
    const data = Buffer.from('authorized file bytes');
    const safeStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value), decryptString: value => value.toString() };
    const controller = createDesktopChatCache({ root: f.root, storage: f.storage, safeStorage, getOrigin: () => 'https://cache.test', nativeImage: {}, fetch: async (url, options) => {
        if (url.endsWith('/api/users/me')) return Response.json({ success: true, data: { id: userId } });
        if (!allowed) return new Response('', { status: 404 });
        if (options.headers.Range) { ranges++; return new Response(data.subarray(0, 1), { status: 206 }); }
        full++; if (held) await held;
        return new Response(data);
    } });
    const handle = await controller.open('valid-token-'.repeat(8));
    const file = { id: randomUUID(), conversationId: randomUUID(), size: data.length, createdAt: '2026-12-03T12:00:00Z', url: '/api/messages/media/protected_file' };
    return { ...f, controller, handle, file, data, counts: () => ({ full, ranges }), revoke: () => { allowed = false; }, hold: value => { held = value; } };
}

test('Small files cache automatically and reuse encrypted bytes only after live permission validation, including after relocation', async () => {
    const f = await controllerFixture();
    const automatic = await f.controller.file(f.handle, { ...f.file, automatic: true }); assert.equal(automatic.bytes, undefined);
    const first = await f.controller.file(f.handle, f.file); assert(first.bytes.equals(f.data)); assert(first.cacheHit);
    assert.deepEqual(f.counts(), { full: 1, ranges: 1 });
    const moved = await f.controller.moveStorage(f.handle, path.join(f.work, 'target'));
    assert.equal(moved.categories.files.entries, 1); assert(path.basename(path.dirname(moved.folder)).startsWith('im_'));
    assert((await f.controller.file(f.handle, f.file)).bytes.equals(f.data)); assert.equal(f.counts().full, 1);
    const entries = await fs.readdir(moved.directory, { recursive: true });
    const body = entries.find(name => name.includes('File_20261203_') && name.endsWith('.enc')); assert(body);
    assert(!(await fs.readFile(path.join(moved.directory, body))).includes(f.data));
    f.revoke(); await assert.rejects(f.controller.file(f.handle, f.file), /撤回/); assert.equal((await f.controller.stats(f.handle)).categories.files.entries, 0);
});

test('Automatic download switch, exact threshold, stale recalls, hostile URLs and old account handles are enforced in the host', async () => {
    const f = await controllerFixture();
    await f.controller.configureStorage(f.handle, { autoDownload: false, autoDownloadMB: 20 });
    assert((await f.controller.file(f.handle, { ...f.file, automatic: true })).skipped); assert.equal(f.counts().full, 0);
    await f.controller.configureStorage(f.handle, { autoDownload: true, autoDownloadMB: 1 });
    assert((await f.controller.file(f.handle, { ...f.file, size: 1024*1024, automatic: true })).skipped);
    await assert.rejects(f.controller.file(f.handle, { ...f.file, url: 'https://other.test/api/messages/media/ticket' }));
    await assert.rejects(f.controller.file(f.handle, { ...f.file, id: '../bad' }));
    let release; f.hold(new Promise(resolve => { release = resolve; }));
    const pending = f.controller.file(f.handle, f.file); await new Promise(resolve => setTimeout(resolve, 15));
    await f.controller.invalidate(f.handle, f.file.conversationId); release();
    await assert.rejects(pending, /状态已变化/); assert.equal((await f.controller.stats(f.handle)).categories.files.entries, 0);
    f.controller.reset(); await assert.rejects(f.controller.file(f.handle, f.file), /失效/);
});

test('A file lying about its size cannot exceed the automatic limit, and queued reads resume against the relocated store', async () => {
    const f=await setup(),userId=randomUUID(),conversationId=randomUUID(),data=Buffer.alloc(2*1024*1024,7);
    const safeStorage={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value),decryptString:value=>value.toString()};
    const controller=createDesktopChatCache({root:f.root,storage:f.storage,safeStorage,getOrigin:()=> 'https://size.test',nativeImage:{},fetch:async url=>{
        if(url.endsWith('/api/users/me'))return Response.json({success:true,data:{id:userId}});
        if(url.endsWith('/api/messages/retention'))return Response.json({success:true,data:{serverTimeUtc:new Date().toISOString(),cacheValidUntilUtc:new Date(Date.now()+120000).toISOString(),purgedBeforeUtc:null}});
        return new Response(data);
    }});
    const handle=await controller.open('size-test-token-'.repeat(4));await controller.configureStorage(handle,{autoDownload:true,autoDownloadMB:1});
    await assert.rejects(controller.file(handle,{id:randomUUID(),conversationId,size:1,url:'/api/messages/media/size_ticket',automatic:true}),/上限/);
    assert.equal((await controller.stats(handle)).categories.files.entries,0);
    const query={conversationId,count:30},page={cacheVersion:'F'.repeat(64),messages:[{conversationId,id:randomUUID(),content:'Keep this page',createdAt:'2026-12-03'}]};
    await controller.putPage(handle,query,page,0);
    const move=controller.moveStorage(handle,path.join(f.work,'new-root'));
    const read=controller.getPage(handle,query);
    await move;assert.equal((await read).page.messages[0].content,'Keep this page');
});
