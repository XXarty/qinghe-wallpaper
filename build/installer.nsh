; Keep the same current-user installation mode as the original one-click installer.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; electron-builder removes its dedicated program folder on uninstall. Never let
; the directory picker adopt an unrelated non-empty folder as that directory.
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Var qhPreviousLogin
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

!define QH_LOGIN_RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define QH_LOGIN_APPROVAL "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"

; Remember the previous installation before electron-builder removes it.
; Only the exact, argument-free command written by Electron is eligible.
!macro customInit
  ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $R0 != ""
  ${AndIf} ${FileExists} "$R0\${APP_EXECUTABLE_FILENAME}"
  ${AndIf} ${FileExists} "$R0\${UNINSTALL_FILENAME}"
    StrCpy $R1 '"$R0\${APP_EXECUTABLE_FILENAME}"'
    ReadRegStr $R2 HKCU "${QH_LOGIN_RUN}" "${APP_ID}"
    ${If} $R2 == $R1
      StrCpy $qhPreviousLogin $R1
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

; The standard installer already registers the uninstall command in Windows
; Settings and creates the launch shortcut. Only add our own menu entry.
!define QH_REMOVE_LINK "$SMPROGRAMS\${MENU_FILENAME}\卸载青禾.lnk"
!macro customInstall
  ; On a directory move, retarget an existing, unchanged entry only.
  ; Keep Task Manager's StartupApproved state, including a user's veto.
  StrCpy $R1 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${If} $qhPreviousLogin != ""
  ${AndIf} $qhPreviousLogin != $R1
  ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ReadRegStr $R0 HKCU "${QH_LOGIN_RUN}" "${APP_ID}"
    ${If} $R0 == $qhPreviousLogin
      WriteRegStr HKCU "${QH_LOGIN_RUN}" "${APP_ID}" $R1
    ${EndIf}
  ${EndIf}
  ClearErrors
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
  ; An in-place update also invokes the old uninstaller. Leave its login
  ; settings in place so a disabled item stays disabled after the update.
  ${IfNot} ${isUpdated}
    ReadRegStr $R0 HKCU "${QH_LOGIN_RUN}" "${APP_ID}"
    StrCpy $R1 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    ${If} $R0 == $R1
      ClearErrors
      DeleteRegValue HKCU "${QH_LOGIN_RUN}" "${APP_ID}"
      ${IfNot} ${Errors}
        DeleteRegValue HKCU "${QH_LOGIN_APPROVAL}" "${APP_ID}"
      ${EndIf}
    ${EndIf}
    ClearErrors
  ${EndIf}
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
