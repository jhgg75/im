import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const dir = join(root, '.codex/journal');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
const file = join(dir, today + '.md');
const [action, ...args] = process.argv.slice(2);

function git(...argv) {
    return execFileSync('git', ['-C', root, ...argv], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000, windowsHide: true
    }).trim();
}

function checkText(text) {
    if (!text?.trim() || text.length > 360 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(text) ||
        /:\/\/|bearer\s|(?:password|secret|token|api[-_]?key|密码|密钥|令牌)\s*[:：=]|[a-z0-9_-]{36,}|[\w.+-]+@[\w.-]+\.\w+/i.test(text)) {
        throw Error('请用不超过 360 字的脱敏单行摘要，去掉链接、凭据和个人信息。');
    }
}

function read(path) {
    if (!existsSync(path)) return '';
    if (!lstatSync(path).isFile()) throw Error('日志必须是本机普通文件。');
    return readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
}

function append(line) {
    const content = read(file);
    if (content.split('\n').includes(line)) return;
    appendFileSync(file, (content ? '\n' : '# IM 开发记录 ' + today + '\n\n') + line + '\n', 'utf8');
}

function note([kind, path, summary]) {
    if (args.length !== 3 || !['已验证', '待核实', '用户纠正'].includes(kind)) {
        throw Error('note 需要记录类型、仓库证据路径和摘要。');
    }
    checkText(summary);
    if (!/^[\p{L}\d._/-]+\.(?:cs|vue|[cm]?js|ts|md|toml|sh)$/u.test(path) ||
        path.startsWith('/') || path.includes('..') || !existsSync(join(root, path)) ||
        !git('--literal-pathspecs', 'ls-files', '--', path)) {
        throw Error('请提供实际存在、已纳入版本控制的仓库相对证据文件。');
    }
    append('- 【' + kind + '】' + summary.trim() + ' （' + path + '）');
}

// Only store hashes. Never interpolate commit messages, raw diffs or session transcripts.
function pending() {
    const days = readdirSync(dir).filter(name => /^\d{4}-\d\d-\d\d\.md$/.test(name)).sort().reverse();
    const notes = [];
    let last;
    for (const day of days) {
        const lines = read(join(dir, day)).split('\n');
        const i = lines.findLastIndex(line => /^<!-- im-reviewed [0-9a-f]{40} -->$/.test(line));
        notes.unshift(...lines.slice(i + 1).filter(line => line.startsWith('- 【')).map(line => day.slice(0, 10) + ' ' + line));
        if (i >= 0) {
            last = lines[i].split(' ')[2];
            break;
        }
    }
    const head = git('rev-parse', '--verify', 'refs/heads/dev^{commit}');
    // Anchor the very first scan to a commit, even on an idle day. A later merge
    // may introduce changes with commit timestamps older than that day.
    if (!last) {
        const start = join(dir, '.start');
        if (!existsSync(start)) {
            const base = git('rev-list', '-1', '--first-parent', '--before=24 hours ago', head);
            appendFileSync(start, base || 'all', { flag: 'wx' });
        }
        last = read(start);
    }
    if (last !== 'all') {
        if (!/^[a-f0-9]{40}$/.test(last)) throw Error('复盘起点无效，请核对 .start 文件。');
        git('merge-base', '--is-ancestor', last, head);
    }
    const commits = git('rev-list', '--reverse', last === 'all' ? head : last + '..' + head).split('\n').filter(Boolean);
    const key = createHash('sha256').update(JSON.stringify([last, head, commits, notes])).digest('hex').slice(0, 16);
    return { key, head, commits, notes, empty: !commits.length && !notes.length };
}

function main() {
    if (action === 'note') return note(args);
    const batch = pending();
    if (action === 'scan') {
        console.log(JSON.stringify(batch, null, 2));
        return;
    }
    if (action !== 'finish' || args.length !== 2) throw Error('可用命令为 note、scan 或 finish 批次号 摘要。');
    if (args[0] !== batch.key || batch.empty) throw Error('批次已变化或没有新记录，请重新 scan。');
    checkText(args[1]);
    const refs = batch.commits.map(hash => hash.slice(0, 12)).join('、') || '仅本机记录';
    append('## 复盘 ' + batch.key + '\n\n' + args[1].trim() + '\n\n依据 ' + refs + '\n<!-- im-reviewed ' + batch.head + ' -->');
}

try {
    if (lstatSync(join(root, '.codex')).isSymbolicLink()) throw Error('拒绝使用重定向的 .codex。');
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir).isDirectory()) throw Error('拒绝使用重定向的日志目录。');
    const lock = join(dir, '.writing');
    mkdirSync(lock);
    try { main(); } finally { rmdirSync(lock); }
} catch (error) {
    console.error(error.code === 'EEXIST' ? '日志正在使用，请稍后重试。' :
        error.status != null ? 'Git 检查失败，请核对证据路径、dev 分支及复盘基线，日志未推进。' : error.message);
    process.exitCode = 1;
}
