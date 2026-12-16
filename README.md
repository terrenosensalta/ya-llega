# SAETA Fácil · Salta

Webapp y aplicación Android accesible para consultar las 36 líneas de SAETA (Salta), con preprogramación de **1 a 3 líneas de uso diario**, mapa en vivo de Salta y lectura en voz alta.

## Probar ya mismo en el celular (PWA)
1. Ejecutá `npm run dev -- --host 0.0.0.0` en la PC.
2. En el celular (conectado al mismo Wi-Fi), abrí en Chrome la dirección `http://<IP-DE-TU-PC>:5173/`.
3. Tocá el menú `⋮` → **Agregar a la pantalla principal** (o **Instalar aplicación**).

## Generar y descargar la APK gratis con GitHub Actions
1. Iniciá sesión en GitHub CLI y subí este repositorio:
   ```powershell
   gh auth login
   gh repo create saeta-facil --private --source=. --push
   ```
2. Entrá a tu repositorio en GitHub → pestaña **Actions** → workflow **Build Android APK**.
3. Al finalizar (~2 minutos), descargá el archivo **`saeta-facil-debug-apk`** (`app-debug.apk`) y pasalo al celular Android para instalarlo.
