const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const compiler = process.env.IM_NSIS_COMPILER;
assert(compiler, 'Set IM_NSIS_COMPILER');
const directory = fs.mkdtempSync(path.resolve(__dirname, '../../.dbg/oauth-protocol-'));
const protocol = 'imapp-review-' + Date.now();
const include = fs.readFileSync(path.resolve(__dirname, '../assets/installer.nsh'), 'utf8');
const macros = ['customInstall', 'customUnInstall'].map(name => include.match(new RegExp('!macro ' + name + '[\\s\\S]+?!macroend'))[0]).join('\n');
const source = `Unicode true
SilentInstall silent
RequestExecutionLevel user
OutFile "${directory}\\check.exe"
!include LogicLib.nsh
!define APP_EXECUTABLE_FILENAME "IM.exe"
!define IM_OAUTH_PROTOCOL "${protocol}"
${macros}
; This component test exercises registry ownership; staging cleanup is covered separately.
Function ImCleanupInstallerTemp
FunctionEnd
Section
SetShellVarContext current
StrCpy $INSTDIR "$EXEDIR\\Review Programs\\IM"
!insertmacro customInstall
ReadRegStr $0 HKCU "Software\\Classes\\${protocol}\\shell\\open\\command" ""
StrCmp $0 '"$INSTDIR\\IM.exe" "%1"' 0 failed
ClearErrors
ReadRegStr $0 HKCU "Software\\Classes\\${protocol}" "URL Protocol"
IfErrors failed
!insertmacro customUnInstall
ClearErrors
ReadRegStr $0 HKCU "Software\\Classes\\${protocol}\\shell\\open\\command" ""
IfErrors removed failed
removed:
WriteRegStr HKCU "Software\\Classes\\${protocol}\\shell\\open\\command" "" '"D:\\Another Client\\IM.exe" "%1"'
!insertmacro customUnInstall
ReadRegStr $0 HKCU "Software\\Classes\\${protocol}\\shell\\open\\command" ""
StrCmp $0 '"D:\\Another Client\\IM.exe" "%1"' 0 failed
DeleteRegKey HKCU "Software\\Classes\\${protocol}"
FileOpen $0 "$EXEDIR\\results.txt" w
FileWrite $0 "PASS"
FileClose $0
Goto done
failed:
DeleteRegKey HKCU "Software\\Classes\\${protocol}"
SetErrorLevel 1
done:
SectionEnd
`;
const script = path.join(directory, 'check.nsi'); fs.writeFileSync(script, source);
execFileSync(compiler, ['/V2', script], { windowsHide: true });
execFileSync(path.join(directory, 'check.exe'), [], { windowsHide: true });
assert.equal(fs.readFileSync(path.join(directory, 'results.txt'), 'utf8'), 'PASS');
console.log('PASS: compiled NSIS registers the Windows protocol with quoted executable/URI arguments and removes only an association it owns');
