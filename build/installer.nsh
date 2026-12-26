; Picked up by electron-builder (build/installer.nsh).
; 1. Close a running copy ourselves. Closing its window only hides it in the tray, so it is ended outright, with no question asked.
; 2. Draw the one-click installer's progress bar in the app's colours. This runs right after the installer's window is shown.
!macro customCheckAppRunning
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
      Push $0
      Push $1
      FindWindow $0 "#32770" "" $hwndparent
      FindWindow $0 "#32770" "" $hwndparent $0
      FindWindow $1 "msctls_progress32" "" $0
      ${If} $1 <> 0
        System::Call 'uxtheme::SetWindowTheme(p r1, w " ", w " ")' ; the Windows theme ignores custom colours
        SendMessage $1 0x0409 0 0x00006FFF ; PBM_SETBARCOLOR: the app's orange #ff6f00, written blue-green-red
        SendMessage $1 0x2001 0 0x00181414 ; PBM_SETBKCOLOR: dark track
        ; Rounded ends: take off the sunken border, then clip the bar to a pill shape as tall as itself
        System::Call 'user32::SetWindowLong(p r1, i -20, i 0)'
        System::Call 'user32::SetWindowPos(p r1, p 0, i 0, i 0, i 0, i 0, i 0x27)' ; redraw the frame, same place and size
        Push $2
        Push $3
        Push $4
        System::Call '*(i 0, i 0, i 0, i 0) p .r2'
        System::Call 'user32::GetClientRect(p r1, p r2)'
        System::Call '*$2(i, i, i .r3, i .r4)'
        System::Free $2
        IntOp $3 $3 + 1
        IntOp $4 $4 + 1
        System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i r3, i r4, i r4, i r4) p .r2'
        System::Call 'user32::SetWindowRgn(p r1, p r2, i 1)' ; Windows owns the shape from here
        Pop $4
        Pop $3
        Pop $2
      ${EndIf}
      Pop $1
      Pop $0
    ${EndIf}
  !endif

  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /T /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $R0
  ${If} $R0 == 0
    Sleep 1200 ; let Windows release the files
  ${EndIf}
!macroend
