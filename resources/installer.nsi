; Cliqzen per-user installer (built with makensis; no admin rights needed)
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!ifndef SRCDIR
  !define SRCDIR "..\dist\win-unpacked"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\dist\Cliqzen-Setup-${VERSION}.exe"
!endif

Name "Cliqzen"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\Cliqzen"
InstallDirRegKey HKCU "Software\Cliqzen" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
BrandingText "Cliqzen ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Cliqzen"
VIAddVersionKey "FileDescription" "Cliqzen Setup"
VIAddVersionKey "CompanyName" "Bonna"
VIAddVersionKey "LegalCopyright" "(c) 2026-2027 Bonna"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Cliqzen.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Cliqzen"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "LICENSE.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInstSuccess
  ; in-built update runs the installer silently (/S): reopen Cliqzen when done
  IfSilent 0 +2
    Exec '"$INSTDIR\Cliqzen.exe"'
FunctionEnd

Function .onInit
  ; close a running copy so files can be replaced
  nsExec::Exec 'taskkill /IM Cliqzen.exe /F'
FunctionEnd

Section "Cliqzen" SecMain
  SetOutPath "$INSTDIR"
  File /r "${SRCDIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall Cliqzen.exe"
  CreateDirectory "$SMPROGRAMS\Cliqzen"
  CreateShortcut "$SMPROGRAMS\Cliqzen\Cliqzen.lnk" "$INSTDIR\Cliqzen.exe" "" "$INSTDIR\Cliqzen.exe" 0
  CreateShortcut "$SMPROGRAMS\Cliqzen\Uninstall Cliqzen.lnk" "$INSTDIR\Uninstall Cliqzen.exe"
  CreateShortcut "$DESKTOP\Cliqzen.lnk" "$INSTDIR\Cliqzen.exe" "" "$INSTDIR\Cliqzen.exe" 0
  WriteRegStr HKCU "Software\Cliqzen" "InstallDir" "$INSTDIR"
  !define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Cliqzen"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "Cliqzen"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "Bonna"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\Cliqzen.exe"
  WriteRegStr HKCU "${UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall Cliqzen.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINST}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Cliqzen.exe /F'
  Delete "$DESKTOP\Cliqzen.lnk"
  RMDir /r "$SMPROGRAMS\Cliqzen"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Cliqzen"
  DeleteRegKey HKCU "Software\Cliqzen"
SectionEnd
