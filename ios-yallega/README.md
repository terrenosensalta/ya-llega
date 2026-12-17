# Ya llega para iPhone

App nativa de iOS que abre https://floresalejandroar-mi-colectivo-b8f37b8a.static.hf.space
y le suma avisos del sistema, vibración y pantalla siempre encendida.

## Cómo se genera la IPA
GitHub Actions (workflow **Build iOS IPA (Ya llega)**) la compila en una Mac cada vez que cambia esta carpeta.
También se puede correr a mano desde la pestaña **Actions**. La IPA queda en **Releases**.

La IPA sale **sin firmar** (no hay cuenta de Apple Developer). Para instalarla:
- **Sideloadly** o **AltStore** desde una PC con Windows o Mac: firman la IPA con tu Apple ID gratis.
  Dura 7 días; después hay que volver a instalarla (AltStore lo renueva solo).
- **TrollStore**, si tu iPhone es compatible: queda instalada para siempre.

Como la app carga la web en vivo, los cambios de la web le llegan sin reinstalar.
