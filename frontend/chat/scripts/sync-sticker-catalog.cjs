// Fixed-source catalog import. Network metadata is data only; upstream scripts are never executed.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const catalogPath = 'backend/IMApp/src/IMApp.HttpApi.Host/Resources/sticker-catalog.json';
const source = read(process.argv[2] || '.dbg/chinesebqb-tree.json');
const index = read(process.argv[3] || '.dbg/chinesebqb-catalog-index.json');
const entries = read(process.argv[4] || '.dbg/chinesebqb-search.json');
if (!/^[a-f0-9]{40}$/.test(source.sha) || index.total !== entries.length || index.categories.length !== 115) throw Error('Incomplete upstream index');
const previous = read(catalogPath), legacy = new Map(previous.packs.flatMap(pack => pack.items).map(item => [item.sourcePath, item]));
const originalFiles = new Map(source.tree.map(item => [item.path, item]));
const preferred = new Map([['010', ['bqb-cats', '喵星人']], ['011', ['bqb-dogs', '汪星人']], ['024', ['bqb-work', '打工日常']], ['057', ['bqb-ducks', '开心鸭']], ['012', ['bqb-parrots', '鹦鹉兄弟']], ['049', ['bqb-catdaily', '猫咪日常']]]);
const assets = new Map(), packs = [];
for (const category of index.categories) {
    const [id, name] = preferred.get(category.number) || [category.slug, category.title];
    const rows = entries.filter(item => item.category === category.slug);
    if (rows.length !== category.count) throw Error('Category count mismatch: ' + category.slug);
    const items = rows.map(item => {
        const sourcePath = category.folder + '/' + item.path, original = originalFiles.get(sourcePath), old = legacy.get(sourcePath);
        if (!original || original.size !== item.bytes || !/^media\/[a-f0-9]{64}\.(jpg|gif|png|webp)$/.test(item.src) || !/^thumbs\/[a-f0-9]{64}\.webp$/.test(item.thumb) || item.width < 1 || item.height < 1) throw Error('Invalid source metadata: ' + sourcePath);
        const sha256 = item.src.match(/[a-f0-9]{64}/)[0], assetName = item.src.slice(6), thumbnailName = 'thumb-' + item.thumb.slice(7);
        if (old && old.sha256 !== sha256) throw Error('Existing sticker bytes changed: ' + old.id);
        assets.set(assetName, { name: assetName, sourcePath: item.src, sha256, gitBlob: original.sha, size: item.bytes, width: item.width, height: item.height, thumbnail: false });
        assets.set(thumbnailName, { name: thumbnailName, sourcePath: item.thumb, sha256: '', gitBlob: '', size: 0, width: item.width, height: item.height, thumbnail: true });
        return { id: old?.id || id + '-' + createHash('sha256').update(sourcePath).digest('hex').slice(0,16), name: old?.name || item.label.slice(0,100),
            url: old?.url || '/api/stickers/assets/' + assetName, thumbnailUrl: '/api/stickers/assets/' + thumbnailName,
            width: item.width, height: item.height, size: item.bytes, sha256, sourcePath, gitBlob: original.sha };
    });
    packs.push({ id, name, items });
}
const order = [...preferred.values()].map(value => value[0]);
packs.sort((a,b) => { const ai=order.indexOf(a.id),bi=order.indexOf(b.id); return ai >= 0 || bi >= 0 ? (ai<0?999:ai)-(bi<0?999:bi) : a.id.localeCompare(b.id); });
const itemIds = packs.flatMap(pack=>pack.items.map(item=>item.id));
if (new Set(itemIds).size !== entries.length) throw Error('Duplicate sticker IDs');
for (const [sourcePath, old] of legacy) if (!packs.some(pack => pack.items.some(item=>item.sourcePath === sourcePath && item.id === old.id))) throw Error('Existing collection compatibility lost: ' + old.id);
fs.writeFileSync(path.join(root,catalogPath), JSON.stringify({ version: '2026-12-04-full', source: previous.source, sourceCommit: source.sha, packs },null,2)+'\n');
fs.writeFileSync(path.join(root,'backend/IMApp/src/IMApp.HttpApi.Host/Resources/sticker-assets.json'),JSON.stringify([...assets.values()],null,2)+'\n');
console.log(JSON.stringify({packs:packs.length,stickers:entries.length,assets:assets.size,existingIdsPreserved:legacy.size,sourceCommit:source.sha}));
