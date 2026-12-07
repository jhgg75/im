const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const compiler = process.env.IM_NSIS_COMPILER;
assert(compiler, 'Set IM_NSIS_COMPILER to the bundled makensis.exe');
const plugins = process.env.IM_NSIS_PLUGIN_DIR;
assert(plugins, 'Set IM_NSIS_PLUGIN_DIR to the bundled NSIS x86-unicode plugins');
const work = fs.mkdtempSync(path.resolve(__dirname, '../../.dbg/installer-temp-'));
const key = 'Software\\IM Installer Temp QA\\' + randomUUID();
const old = path.join(work, '旧版本带空格', 'IM'), target = path.join(work, '自选 新位置', 'IM');
fs.mkdirSync(old, { recursive: true });
const include = path.resolve(__dirname, '../assets/installer.nsh');
const source = `Unicode true
SilentInstall silent
RequestExecutionLevel user
InstallDir "$EXEDIR\\default"
OutFile "${work}\\probe.exe"
!include LogicLib.nsh
!include x64.nsh
!addplugindir /x86-unicode "${plugins}"
!include "${path.resolve(__dirname, '../node_modules/app-builder-lib/templates/nsis/include/StdUtils.nsh')}"
!include "${path.resolve(__dirname, '../node_modules/app-builder-lib/templates/nsis/include/UAC.nsh')}"
!define APP_GUID "temp-qa-${path.basename(work)}"
!define APP_FILENAME "IM"
!define APP_EXECUTABLE_FILENAME "IM.exe"
!define PRODUCT_NAME "IM Temp QA"
!define INSTALL_REGISTRY_KEY "${key}"
!include "${include}"
!insertmacro customHeader
Function .onInit
!insertmacro preInit
FunctionEnd
Section
FileOpen $0 "$EXEDIR\\result.txt" w
FileWriteUTF16LE $0 "temp=$TEMP$\\r$\\ninstall=$INSTDIR$\\r$\\ncommand=$CMDLINE$\\r$\\n"
FileClose $0
\${GetParameters} $0
\${GetOptions} "$0" "--qa-fail" $1
\${IfNot} \${Errors}
SetErrorLevel 7
\${EndIf}
SectionEnd
`;
fs.writeFileSync(path.join(work, 'probe.nsi'), source);
execFileSync(compiler, ['/V2', path.join(work, 'probe.nsi')], { windowsHide: true });
const ps = text => execFileSync('powershell.exe', ['-NoProfile', '-Command', text], { windowsHide: true, encoding: 'utf8' });
const quote = value => "'" + value.replace(/'/g, "''") + "'";
try {
    ps(`New-Item -Path ${quote('HKCU:\\' + key)} -Force | Out-Null; Set-ItemProperty -Path ${quote('HKCU:\\' + key)} -Name InstallLocation -Value ${quote(old)}`);
    const environment = { ...process.env, TEMP: path.join(process.env.SystemRoot, 'Temp'), TMP: path.join(process.env.SystemRoot, 'Temp') };
    // Use the existing writable user temp on C, not a system directory requiring elevation.
    environment.TEMP = process.env.TEMP; environment.TMP = process.env.TMP || process.env.TEMP;
    assert.notEqual(path.parse(old).root.toLowerCase(), path.parse(environment.TEMP).root.toLowerCase(), 'This regression requires D install / C temp');
    execFileSync(path.join(work, 'probe.exe'), ['/S', '--updated', '--force-run', '/D=' + target], { env: environment, windowsHide: true, windowsVerbatimArguments: true, timeout: 20000 });
    const result = fs.readFileSync(path.join(work, 'result.txt'), 'utf16le');
    assert.match(result, /temp=D:/i);
    assert(result.includes('install=' + target), 'Re-execution must preserve the final /D= path, including Chinese and spaces: ' + result);
    assert(result.includes('--updated') && result.includes('--force-run'), 'Restart/update flags must survive');
    assert.equal(fs.existsSync(path.join(work, '旧版本带空格', '.im-installer-temp-qa-' + path.basename(work))), false, 'Empty owned scratch directories are removed');
    assert.throws(() => execFileSync(path.join(work, 'probe.exe'), ['/S', '--qa-fail', '/D=' + target],
        { env: environment, windowsHide: true, windowsVerbatimArguments: true, timeout: 20000 }), error => error.status === 7,
        'The parent must propagate a failing child exit code');
    const sameVolume = path.join(work, 'same-volume-temp'); fs.mkdirSync(sameVolume);
    fs.writeFileSync(path.join(sameVolume, 'keep.txt'), 'unrelated temp content');
    execFileSync(path.join(work, 'probe.exe'), ['/S', '/D=' + target], { env: { ...environment, TEMP: sameVolume, TMP: sameVolume }, windowsHide: true, windowsVerbatimArguments: true, timeout: 20000 });
    assert(fs.readFileSync(path.join(work, 'result.txt'), 'utf16le').includes('temp=' + sameVolume));
    assert.equal(fs.readFileSync(path.join(sameVolume, 'keep.txt'), 'utf8'), 'unrelated temp content');
    console.log('PASS: compiled installer uses D replacement staging, forwards silent/update/restart/custom-path arguments and cleans only its empty scratch folders');
} finally { ps(`Remove-Item -LiteralPath ${quote('HKCU:\\' + key)} -Force -ErrorAction SilentlyContinue`); }
