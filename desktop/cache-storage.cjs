const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, randomBytes, createHash } = require('node:crypto');

const folderName = 'IM Files';
const markerName = '.im-cache-root.json';
const comparable = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const managedName = value => path.basename(value).toLowerCase() === folderName.toLowerCase();
const within = (parent, child) => comparable(child) === comparable(parent) || comparable(child).startsWith(comparable(parent) + path.sep);

function createCacheStorage({ defaultRoot, settingsFile }) {
    defaultRoot = path.resolve(defaultRoot);
    let configuration = { directory: defaultRoot, autoDownload: true, autoDownloadMB: 20, cacheId: randomUUID() };
    let notice = '';
    const ready = (async () => {
        try {
            const saved = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
            if (!path.isAbsolute(saved.directory) || !validRoot(saved.directory) || typeof saved.autoDownload !== 'boolean' ||
                !Number.isInteger(saved.autoDownloadMB) || saved.autoDownloadMB < 1 || saved.autoDownloadMB > 100 ||
                typeof saved.cacheId !== 'string' || !/^[a-f\d-]{36}$/i.test(saved.cacheId)) throw Error('Invalid storage settings');
            configuration = saved;
        } catch (error) {
            const damaged = error.code !== 'ENOENT';
            try {
                const previous = JSON.parse(await fs.readFile(path.join(defaultRoot, markerName), 'utf8'));
                if (/^[a-f\d-]{36}$/i.test(previous.cacheId)) configuration.cacheId = previous.cacheId;
            } catch { /* Existing caches from older clients have no owner marker. */ }
            if (!damaged) { try { await persist(configuration); } catch { notice = '存储设置无法保存，请检查磁盘空间和目录权限'; } }
            else notice = '存储设置无法读取，当前使用默认目录，请重新设置';
        }
    })();

    function validRoot(value) {
        const resolved = path.resolve(value);
        return resolved !== path.parse(resolved).root && (comparable(resolved) === comparable(defaultRoot) || managedName(resolved));
    }
    async function persist(next) {
        await fs.mkdir(path.dirname(settingsFile), { recursive: true });
        const temporary = settingsFile + '.' + randomBytes(6).toString('hex') + '.tmp';
        try { await fs.writeFile(temporary, JSON.stringify(next), { mode: 0o600 }); await fs.rename(temporary, settingsFile); }
        finally { await fs.rm(temporary, { force: true }); }
        configuration = next; notice = '';
    }
    async function mark(root) {
        await fs.mkdir(root, { recursive: true });
        const marker = path.join(root, markerName);
        try {
            const owner = JSON.parse(await fs.readFile(marker, 'utf8'));
            if (owner.cacheId !== configuration.cacheId) throw Error('此目录已被其他 IM 缓存使用');
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            await fs.writeFile(marker, JSON.stringify({ cacheId: configuration.cacheId }), { mode: 0o600, flag: 'wx' });
        }
    }
    async function files(root) {
        const list = [];
        async function visit(directory) {
            for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
                const file = path.join(directory, entry.name);
                if (entry.isSymbolicLink()) throw Error('缓存目录包含链接，无法安全迁移');
                if (entry.isDirectory()) await visit(file);
                else if (entry.isFile()) list.push(path.relative(root, file));
                else throw Error('缓存目录包含不支持的文件');
            }
        }
        await visit(root); return list.sort();
    }
    async function removeOwned(root) {
        const resolved = path.resolve(root);
        if (!validRoot(resolved) || resolved === path.parse(resolved).root) throw Error('缓存清理路径无效');
        const owner = JSON.parse(await fs.readFile(path.join(resolved, markerName), 'utf8'));
        if (owner.cacheId !== configuration.cacheId) throw Error('缓存目录归属无效');
        await fs.rm(resolved, { recursive: true, force: true });
    }

    return {
        ready,
        async settings() { await ready; return { directory: configuration.directory, autoDownload: configuration.autoDownload, autoDownloadMB: configuration.autoDownloadMB, notice }; },
        async configure(value) {
            await ready;
            if (!value || typeof value.autoDownload !== 'boolean' || !Number.isInteger(value.autoDownloadMB) || value.autoDownloadMB < 1 || value.autoDownloadMB > 100) throw Error('自动下载大小须为 1 至 100 MB 的整数');
            await persist({ ...configuration, autoDownload: value.autoDownload, autoDownloadMB: value.autoDownloadMB });
            return this.settings();
        },
        async move(parent) {
            await ready;
            if (typeof parent !== 'string' || !path.isAbsolute(parent)) throw Error('请选择有效的存储目录');
            const source = path.resolve(configuration.directory);
            const destination = path.resolve(managedName(parent) ? parent : path.join(parent, folderName));
            if (comparable(source) === comparable(destination)) return this.settings();
            if (!validRoot(destination) || within(source, destination) || within(destination, source)) throw Error('新目录不能与当前缓存目录互相包含');
            let sourceMissing = false;
            for (const directory of [source, destination]) {
                try { if ((await fs.lstat(directory)).isSymbolicLink()) throw Error('缓存目录包含链接，无法安全迁移'); }
                catch (error) { if (error.code !== 'ENOENT') throw error; if (directory === source) sourceMissing = true; }
            }
            let existing = false;
            try { existing = true; if ((await fs.readdir(destination)).length) throw Error('目标 IM Files 目录不是空目录，请选择其他位置'); }
            catch (error) { if (error.code !== 'ENOENT') throw error; existing = false; }
            if (sourceMissing) {
                await mark(destination);
                try { await persist({ ...configuration, directory: destination }); }
                catch (error) { await removeOwned(destination).catch(() => {}); throw error; }
                notice = '原缓存目录当前不可访问，新目录已启用。';
                return this.settings();
            }
            await mark(source);
            const sourceFiles = await files(source);
            await fs.mkdir(path.dirname(destination), { recursive: true });
            const staging = path.join(path.dirname(destination), '.im-cache-moving-' + randomBytes(12).toString('hex'));
            let installed = false;
            try {
                await fs.cp(source, staging, { recursive: true, force: false, errorOnExist: true, preserveTimestamps: true });
                for (const name of sourceFiles) {
                    const checksum = async file => {
                        const hash = createHash('sha256');
                        const handle = await fs.open(file, 'r');
                        try { for await (const bytes of handle.createReadStream()) hash.update(bytes); } finally { await handle.close(); }
                        return hash.digest('hex');
                    };
                    if (await checksum(path.join(source, name)) !== await checksum(path.join(staging, name))) throw Error('缓存迁移校验失败，原目录已保留');
                }
                if (existing) await fs.rmdir(destination);
                await fs.rename(staging, destination); installed = true;
                await persist({ ...configuration, directory: destination });
            } catch (error) {
                if (installed) await removeOwned(destination).catch(() => {});
                throw error;
            } finally {
                // Only this call's random staging directory may be removed.
                if (path.dirname(staging) === path.dirname(destination) && path.basename(staging).startsWith('.im-cache-moving-')) await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
            }
            try { await removeOwned(source); }
            catch { notice = '新目录已启用，旧目录未能自动清理，请稍后检查'; }
            return this.settings();
        }
    };
}
module.exports = { createCacheStorage };
