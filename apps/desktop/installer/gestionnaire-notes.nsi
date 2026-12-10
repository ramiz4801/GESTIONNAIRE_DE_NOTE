; Installateur Windows du Gestionnaire de Notes.
; Compilé avec makensis (NSIS 3). Les chemins sont fournis par build-installer.sh.

Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "1.3.0"
!endif
!ifndef SOURCE_DIR
  !error "SOURCE_DIR manquant"
!endif
!ifndef OUTFILE
  !error "OUTFILE manquant"
!endif
!ifndef ICON
  !define ICON "${SOURCE_DIR}\resources\app\icon.ico"
!endif

Name "Gestionnaire de Notes"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\Gestionnaire de Notes"
InstallDirRegKey HKCU "Software\GestionnaireDeNotes" "InstallDir"
RequestExecutionLevel user
SetCompressor zlib
BrandingText "Gestionnaire de Notes ${APP_VERSION}"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Gestionnaire-de-Notes.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer Gestionnaire de Notes"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\LISEZ-MOI.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Lire le fichier LISEZ-MOI"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "French"

Section "Application" SecApplication
  SetOutPath "$INSTDIR"
  File /r "${SOURCE_DIR}/*"

  WriteUninstaller "$INSTDIR\Desinstaller.exe"

  CreateDirectory "$SMPROGRAMS\Gestionnaire de Notes"
  CreateShortCut "$SMPROGRAMS\Gestionnaire de Notes\Gestionnaire de Notes.lnk" "$INSTDIR\Gestionnaire-de-Notes.exe"
  CreateShortCut "$SMPROGRAMS\Gestionnaire de Notes\Désinstaller.lnk" "$INSTDIR\Desinstaller.exe"
  CreateShortCut "$DESKTOP\Gestionnaire de Notes.lnk" "$INSTDIR\Gestionnaire-de-Notes.exe"

  WriteRegStr HKCU "Software\GestionnaireDeNotes" "InstallDir" "$INSTDIR"

  !define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\GestionnaireDeNotes"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "Gestionnaire de Notes"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Ramiz"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\Gestionnaire-de-Notes.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Desinstaller.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Gestionnaire de Notes.lnk"
  Delete "$SMPROGRAMS\Gestionnaire de Notes\Gestionnaire de Notes.lnk"
  Delete "$SMPROGRAMS\Gestionnaire de Notes\Désinstaller.lnk"
  RMDir "$SMPROGRAMS\Gestionnaire de Notes"

  RMDir /r "$INSTDIR"

  DeleteRegKey HKCU "Software\GestionnaireDeNotes"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GestionnaireDeNotes"

  ; Les données de l'utilisateur (%APPDATA%\Gestionnaire de Notes) sont conservées.
SectionEnd
