!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh

  Var ShortcutsDialog
  Var DesktopCheckbox
  Var StartMenuCheckbox
  Var CreateDesktopShortcut
  Var CreateStartMenuShortcut

  !macro customInit
    StrCpy $CreateDesktopShortcut "1"
    StrCpy $CreateStartMenuShortcut "1"
  !macroend

  !macro customPageAfterChangeDir
    Page custom ShortcutsPageCreate ShortcutsPageLeave

    Function ShortcutsPageCreate
      ${If} ${isUpdated}
        Abort
      ${EndIf}

      !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose which shortcuts to create for ${PRODUCT_NAME}."

      nsDialogs::Create 1018
      Pop $ShortcutsDialog
      ${If} $ShortcutsDialog == error
        Abort
      ${EndIf}

      ${NSD_CreateCheckbox} 0 12u 100% 12u "Create Desktop shortcut"
      Pop $DesktopCheckbox
      ${If} $CreateDesktopShortcut == "1"
        ${NSD_Check} $DesktopCheckbox
      ${EndIf}

      ${NSD_CreateCheckbox} 0 30u 100% 12u "Create Start Menu shortcut"
      Pop $StartMenuCheckbox
      ${If} $CreateStartMenuShortcut == "1"
        ${NSD_Check} $StartMenuCheckbox
      ${EndIf}

      nsDialogs::Show
    FunctionEnd

    Function ShortcutsPageLeave
      ${NSD_GetState} $DesktopCheckbox $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $CreateDesktopShortcut "1"
      ${Else}
        StrCpy $CreateDesktopShortcut "0"
      ${EndIf}

      ${NSD_GetState} $StartMenuCheckbox $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $CreateStartMenuShortcut "1"
      ${Else}
        StrCpy $CreateStartMenuShortcut "0"
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customInstall
    ${If} $CreateDesktopShortcut == "0"
      Delete "$newDesktopLink"
      System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
    ${EndIf}

    ${If} $CreateStartMenuShortcut == "0"
      Delete "$newStartMenuLink"
      StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${EndIf}
  !macroend
!endif
