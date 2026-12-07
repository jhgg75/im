const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// Included only by the isolated installer acceptance build, never production.
// NSIS starts the updated app through Explorer, which does not inherit test env.
const metadata = require('../package.json');
const root = metadata.installerQaRoot;
if (!app.isPackaged || metadata.productName !== 'IM Update QA'
    || !/^com\.imapp\.updateqa\.[a-z0-9]+$/.test(metadata.desktopAppId || '')
    || !root || !path.isAbsolute(root) || path.basename(path.dirname(root)) !== '.dbg'
    || !/^update-install-[a-z0-9]+$/i.test(path.basename(root))
    || path.resolve(process.execPath) !== path.join(root, '中文 安装位置', 'IM', 'IM Update QA.exe')) {
    throw Error('An explicitly built isolated installer QA package is required');
}
const profile = path.join(root, 'profile');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
process.argv.push('--user-data-dir=' + profile);
module.exports = require('../main.cjs');
