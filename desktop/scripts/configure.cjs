const fs = require('node:fs');
const path = require('node:path');
const { normalizeServerUrl } = require('../server-url.cjs');
const allowInsecureHttp = process.env.IM_DESKTOP_ALLOW_HTTP === 'true';
const serverUrl = process.env.IM_DESKTOP_SERVER_URL ? normalizeServerUrl(process.env.IM_DESKTOP_SERVER_URL, false, allowInsecureHttp) : '';
fs.writeFileSync(path.join(__dirname, '..', 'build-config.json'), JSON.stringify({ serverUrl, allowInsecureHttp }, null, 2));
