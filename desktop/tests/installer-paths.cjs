const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const compiler = process.env.IM_NSIS_COMPILER;
assert(compiler, 'Set IM_NSIS_COMPILER to the bundled makensis.exe');
const directory = fs.mkdtempSync(path.resolve(__dirname, '../../.dbg/installer-paths-'));
let implementation = fs.readFileSync(path.resolve(__dirname, '../assets/installer.nsh'), 'utf8').match(/Function ImNormalizeDirectory[\s\S]+?FunctionEnd/)[0];
if (process.env.IM_DEBUG_INSTALLER_PATHS) {
    implementation = implementation.replace('  Push $1', '  FileWrite $DebugFile "input=$0$\\r$\\n"\n  Push $1')
        .replace('${GetFileName} "$0" $1', 'FileWrite $DebugFile "full=$0$\\r$\\n"\n  ${GetFileName} "$0" $1\n  FileWrite $DebugFile "leaf=$1 path=$0$\\r$\\n"');
}
const cases = [
    ['C:\\', 'C:\\IM'], ['D:\\', 'D:\\IM'], ['D:\\Programs', 'D:\\Programs\\IM'],
    ['D:\\im-downloads', 'D:\\im-downloads\\IM'], ['D:\\Programs\\IM', 'D:\\Programs\\IM'],
    ['D:\\Programs\\IM\\', 'D:\\Programs\\IM']
];
const statements = cases.map(([input]) => `Push "${input}"\nCall ImNormalizeDirectory\nPop $0\nFileWrite $1 "$0$\\r$\\n"`).join('\n');
const source = `Unicode true\nSilentInstall silent\nRequestExecutionLevel user\nOutFile "${directory}\\check.exe"\n!include LogicLib.nsh\n!include FileFunc.nsh\n!define APP_FILENAME "IM"\nVar DebugFile\n${implementation}\nSection\nFileOpen $DebugFile "$EXEDIR\\trace.txt" w\nFileOpen $1 "$EXEDIR\\results.txt" w\n${statements}\nFileClose $1\nFileClose $DebugFile\nSectionEnd\n`;
const script = path.join(directory, 'check.nsi'); fs.writeFileSync(script, source);
execFileSync(compiler, ['/V2', script]); execFileSync(path.join(directory, 'check.exe'), [], { windowsHide: true });
const results = fs.readFileSync(path.join(directory, 'results.txt'), 'utf8').trim().split(/\r?\n/);
if (process.env.IM_DEBUG_INSTALLER_PATHS) console.log(fs.readFileSync(path.join(directory, 'trace.txt'), 'utf8'));
assert.deepEqual(results, cases.map(item => item[1]));
console.log('PASS: compiled NSIS normalizes drive roots, parent paths, IM-containing parents, existing IM folders and trailing separators');
