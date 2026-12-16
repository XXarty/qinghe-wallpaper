; Keep the same current-user installation mode as the original one-click installer.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; electron-builder removes its dedicated program folder on uninstall. Never let
; the directory picker adopt an unrelated non-empty folder as that directory.
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Function .onVerifyInstDir
      StrCpy $R0 "$INSTDIR"
      ${StrContains} $R1 "${APP_FILENAME}" $R0
      ${If} $R1 == ""
        StrCpy $R0 "$R0\${APP_FILENAME}"
      ${EndIf}
      ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
      ${If} $R0 == $R1
      ${AndIf} ${FileExists} "$R0\${UNINSTALL_FILENAME}"
        Return
      ${EndIf}
      FindFirst $R1 $R2 "$R0\*.*"
      ${DoWhile} $R2 != ""
        ${If} $R2 != "."
        ${AndIf} $R2 != ".."
          FindClose $R1
          Abort
        ${EndIf}
        FindNext $R1 $R2
      ${Loop}
      FindClose $R1
      ClearErrors
    FunctionEnd
  !endif
!macroend

; The standard installer already registers the uninstall command in Windows
; Settings and creates the launch shortcut. Only add our own menu entry.
!define QH_REMOVE_LINK "$SMPROGRAMS\${MENU_FILENAME}\卸载青禾.lnk"
!macro customInstall
  ${IfNot} ${FileExists} "${QH_REMOVE_LINK}"
    CreateDirectory "$SMPROGRAMS\${MENU_FILENAME}"
    ClearErrors
    CreateShortCut "${QH_REMOVE_LINK}" "$INSTDIR\${UNINSTALL_FILENAME}" "/currentuser"
    ${IfNot} ${Errors}
      ${StdUtils.HashFile} $R0 "SHA2-256" "${QH_REMOVE_LINK}"
      WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "QingheUninstallLinkHash" "$R0"
    ${EndIf}
    ClearErrors
  ${EndIf}
!macroend

; A same-named shortcut that predates installation or was replaced by the
; user must stay intact. The template handles the empty menu folder itself.
!macro customUnInstall
  ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "QingheUninstallLinkHash"
  StrLen $R1 $R0
  ${If} $R1 == 64
  ${AndIf} ${FileExists} "${QH_REMOVE_LINK}"
    ${StdUtils.HashFile} $R1 "SHA2-256" "${QH_REMOVE_LINK}"
    ${If} $R0 == $R1
      Delete "${QH_REMOVE_LINK}"
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend
