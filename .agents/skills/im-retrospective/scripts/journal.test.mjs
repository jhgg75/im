import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

function fixture(t) {
    const temp = realpathSync(tmpdir());
    const root = mkdtempSync(join(temp, 'im-journal-'));
    t.after(() => {
        assert.equal(realpathSync(root), root);
        assert.equal(dirname(root), temp);
        rmSync(root, { recursive: true, maxRetries: 3 });
    });
    const file = join(root, '.agents/skills/im-retrospective/scripts/journal.mjs');
    const journal = join(root, '.codex/journal');
    mkdirSync(dirname(file), { recursive: true });
    mkdirSync(dirname(journal));
    copyFileSync(new URL('./journal.mjs', import.meta.url), file);
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    const options = { cwd: root, encoding: 'utf8', windowsHide: true, env };
    const git = (...args) => execFileSync('git', args, options).trim();
    git('init', '-qb', 'dev');
    function commit(days) {
        const date = new Date(Date.now() - days * 86400000).toISOString();
        writeFileSync(join(root, 'evidence.md'), date);
        git('add', 'evidence.md');
        execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=fixture@example.invalid',
            '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=.no-hooks', 'commit', '-qm', 'PRIVATE_SUBJECT'],
            { ...options, env: { ...env, GIT_COMMITTER_DATE: date } });
        return git('rev-parse', 'HEAD');
    }
    const run = (...args) => spawnSync(process.execPath, [file, ...args], options);
    const ok = (...args) => {
        const result = run(...args);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout;
    };
    return { run, ok, commit, journal, scan: () => JSON.parse(ok('scan')) };
}

test('初次空扫后补查旧日期提交，拒绝过期批次和重复完成', t => {
    const { commit, ok, scan, run, journal } = fixture(t);
    commit(5);
    assert.equal(scan().empty, true);
    const hashes = [commit(2), commit(0)];
    const first = scan();
    assert.deepEqual(first.commits, hashes);
    assert.doesNotMatch(JSON.stringify(first), /PRIVATE_SUBJECT/);
    const note = ['note', '已验证', 'evidence.md', '普通角标与托盘入口不同'];
    ok(...note);
    ok(...note);
    assert.notEqual(run('finish', first.key, '旧结果').status, 0);
    const second = scan();
    assert.equal(second.notes.length, 1);
    assert.deepEqual(second.commits, hashes);
    ok('finish', second.key, '检查完成');
    assert.notEqual(run('finish', second.key, '重复').status, 0);
    const day = join(journal, readdirSync(journal).find(x => x.endsWith('.md')));
    const content = readFileSync(day, 'utf8');
    assert.doesNotMatch(content, /PRIVATE_SUBJECT|旧结果|重复/);
    writeFileSync(day, content.replaceAll('\n', '\r\n'));
    assert.equal(scan().empty, true);
    ok('note', '待核实', 'evidence.md', '稍后到达的另一条记录');
    assert.equal(scan().notes.length, 1);
    assert.equal(scan().commits.length, 0);
});

test('拒绝越界和不合规记录，失败后仍可复盘', t => {
    const { commit, run, scan } = fixture(t);
    const hash = commit(0);
    for (const [file, text] of [['../outside.md', '越界'], ['missing.md', '无证据'],
        ['evidence.md', '两行\n伪造'], ['evidence.md', 'token=example'], ['evidence.md', 'x'.repeat(361)]]) {
        const result = run('note', '已验证', file, text);
        assert.equal(result.status, 1);
        assert.doesNotMatch(result.stderr, /token=example/);
    }
    const batch = scan();
    assert.deepEqual(batch.commits, [hash]);
    assert.deepEqual(batch.notes, []);
    assert.equal(run('finish', batch.key, '密码：示例').status, 1);
    assert.deepEqual(scan(), batch);
});
