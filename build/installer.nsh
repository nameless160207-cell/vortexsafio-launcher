; Personalización del instalador de VortexSafio Launcher.
; GENERADO por "npm run installer-art" a partir de launcher.config.json: no lo edites a mano,
; cambia tools/make-installer-art.js. Las imágenes son build/installerSidebar.bmp y build/installerHeader.bmp.
; electron-builder lo incluye solo por estar en build/.

; Fondo negro y texto claro en la cabecera y en las páginas de bienvenida y final, como el launcher.
!define MUI_BGCOLOR "0A0A0B"
!define MUI_TEXTCOLOR "F5F5F5"
; Sin esto, el texto de la casilla "Abrir VortexSafio Launcher" se quedaría negro sobre el fondo oscuro.
!define MUI_FORCECLASSICCONTROLS

; Texto de abajo a la izquierda en todas las páginas
!macro customHeader
  BrandingText "${PRODUCT_NAME} ${VERSION} · Instalador oficial"
!macroend

; --- Bienvenida ---------------------------------------------------------------------------
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bienvenido a VortexSafio Launcher"
  !define MUI_WELCOMEPAGE_TEXT "Este asistente instalará VortexSafio Launcher, el launcher oficial de VortexSafio 1.$\r$\n$\r$\nInicia sesión con tu cuenta de Microsoft y entra al evento con un solo clic: el launcher descarga Minecraft y Java por su cuenta y se mantiene actualizado solo.$\r$\n$\r$\nPulsa Siguiente para continuar."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; --- Final (la de electron-builder, con textos propios y el enlace al Discord) ---------------
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE "Todo listo"
  !define MUI_FINISHPAGE_TEXT "VortexSafio Launcher ya está instalado. Tienes un acceso directo en el escritorio y en el menú Inicio.$\r$\n$\r$\n¡Nos vemos en el vórtice!"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Abrir VortexSafio Launcher"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_LINK "Únete al Discord del evento"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://discord.gg/q9YVUSZedh"
  !define MUI_FINISHPAGE_LINK_COLOR "F5B833"
  !insertmacro MUI_PAGE_FINISH
!macroend

; --- Desinstalador ------------------------------------------------------------------------
!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Desinstalar VortexSafio Launcher"
  !define MUI_WELCOMEPAGE_TEXT "Se quitará VortexSafio Launcher de este equipo.$\r$\n$\r$\nLos mundos, capturas y ajustes del juego no se borran: siguen en la carpeta .vortexsafio por si vuelves.$\r$\n$\r$\nPulsa Siguiente para continuar."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend
