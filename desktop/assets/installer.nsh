!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"

!ifndef IM_OAUTH_PROTOCOL
  !define IM_OAUTH_PROTOCOL "imapp"
!endif

!macro customInstall
  WriteRegStr SHCTX "Software\Classes\${IM_OAUTH_PROTOCOL}" "" "URL:IM OAuth"
  WriteRegStr SHCTX "Software\Classes\${IM_OAUTH_PROTOCOL}" "URL Protocol" ""
  WriteRegStr SHCTX "Software\Classes\${IM_OAUTH_PROTOCOL}\DefaultIcon" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr SHCTX "Software\Classes\${IM_OAUTH_PROTOCOL}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customUnInstall
  ; Remove only our own association; a different installed client may now own it.
  ReadRegStr $0 SHCTX "Software\Classes\${IM_OAUTH_PROTOCOL}\shell\open\command" ""
  ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
    DeleteRegKey SHCTX "Software\Classes\${IM_OAUTH_PROTOCOL}"
  ${EndIf}
  ; A machine installation may have corrected this user's association on launch.
  ReadRegStr $0 HKCU "Software\Classes\${IM_OAUTH_PROTOCOL}\shell\open\command" ""
  ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
    DeleteRegKey HKCU "Software\Classes\${IM_OAUTH_PROTOCOL}"
  ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER
Var ImDirectoryInput
Var ImDirectoryPage

; Replace the stock directory page: compare the final component, never a substring
; (a parent such as D:\im-downloads must still receive an IM subdirectory).
!macro customPageAfterChangeDir
  Page custom ImDirectoryCreate ImDirectoryLeave
!macroend

Function ImNormalizeDirectory
  Exch $0
  Push $1
  Push $2
  ; NSIS GetFullPathName returns empty for a not-yet-created directory.
  System::Call 'kernel32::GetFullPathNameW(w r0, i ${NSIS_MAX_STRLEN}, w .r2, p 0) i .r1'
  ${If} $1 == 0
  ${OrIf} $1 >= ${NSIS_MAX_STRLEN}
    StrCpy $0 ""
    Goto imNormalizeDone
  ${EndIf}
  StrCpy $0 "$2"
  ${Do}
    StrLen $1 "$0"
    ${If} $1 <= 3
      ${ExitDo}
    ${EndIf}
    StrCpy $1 "$0" 1 -1
    ${If} $1 != "\"
      ${ExitDo}
    ${EndIf}
    StrCpy $0 "$0" -1
  ${Loop}
  ${GetFileName} "$0" $1
  ${If} $1 != "${APP_FILENAME}"
    StrCpy $1 "$0" 1 -1
    ${If} $1 == "\"
      StrCpy $0 "$0${APP_FILENAME}"
    ${Else}
      StrCpy $0 "$0\${APP_FILENAME}"
    ${EndIf}
  ${EndIf}
  imNormalizeDone:
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

Function ImDirectoryCreate
  !insertmacro MUI_HEADER_TEXT "选择安装位置" "${PRODUCT_NAME} 将安装到所选位置下的 ${APP_FILENAME} 文件夹。"
  nsDialogs::Create 1018
  Pop $ImDirectoryPage
  ${If} $ImDirectoryPage == error
    Abort
  ${EndIf}
  Push $INSTDIR
  Call ImNormalizeDirectory
  Pop $INSTDIR
  ${NSD_CreateLabel} 0 0 100% 30u "请选择安装位置。选择磁盘或父文件夹后，会自动添加 ${APP_FILENAME} 子目录。"
  Pop $0
  ${NSD_CreateText} 0 42u 76% 14u "$INSTDIR"
  Pop $ImDirectoryInput
  ${NSD_CreateBrowseButton} 79% 41u 21% 16u "浏览…"
  Pop $0
  ${NSD_OnClick} $0 ImDirectoryBrowse
  nsDialogs::Show
FunctionEnd

Function ImDirectoryBrowse
  Pop $0
  ${NSD_GetText} $ImDirectoryInput $0
  nsDialogs::SelectFolderDialog "选择安装位置" "$0"
  Pop $0
  ${If} $0 != error
    Push $0
    Call ImNormalizeDirectory
    Pop $0
    ${NSD_SetText} $ImDirectoryInput "$0"
  ${EndIf}
FunctionEnd

Function ImDirectoryLeave
  ${NSD_GetText} $ImDirectoryInput $0
  ${GetRoot} "$0" $1
  ${If} $1 == ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "请选择完整的安装路径，例如 D:\Programs。"
    Abort
  ${EndIf}
  Push $0
  Call ImNormalizeDirectory
  Pop $INSTDIR
  ${If} $INSTDIR == ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "安装路径无效或过长，请重新选择。"
    Abort
  ${EndIf}
  IfFileExists "$INSTDIR\.git\*.*" 0 +3
    MessageBox MB_OK|MB_ICONEXCLAMATION "请为 IM 选择独立的安装目录，不要与源代码目录混用。"
    Abort
  ${NSD_SetText} $ImDirectoryInput "$INSTDIR"
FunctionEnd

!macro customInit
  Push $0
  Push $1
  StrCpy $0 "$perUserInstallationFolder"
  Call ImCheckPreviousDirectory
  StrCpy $0 "$perMachineInstallationFolder"
  Call ImCheckPreviousDirectory
  Pop $1
  Pop $0
!macroend

Function ImCheckPreviousDirectory
  ${If} $0 == ""
    Return
  ${EndIf}
  IfFileExists "$0\.git\*.*" imUnsafePrevious 0
  ${GetRoot} "$0" $1
  ${If} $0 == "$1"
  ${OrIf} $0 == "$1\"
    Goto imUnsafePrevious
  ${EndIf}
  Return
  imUnsafePrevious:
    MessageBox MB_OK|MB_ICONSTOP "旧版本安装在磁盘根目录或源代码目录中。请先将旧程序迁移到独立目录，再安装新版；安装器不会清理这个目录。"
    Abort
FunctionEnd
!endif
