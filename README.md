# Ya Llega! · Colectivos SAETA en vivo (Salta)

Webapp y aplicación Android accesible para saber **cuándo llega tu colectivo de SAETA**, con preprogramación de **1 a 3 líneas de uso diario**, mapa en vivo y lectura en voz alta.

## Datos en tiempo real
- **Posiciones GPS reales** de los colectivos: se consultan cada 10 segundos al mismo servicio que usa el *Mapa de buses* de Redbus Salta (`https://salta.miredbus.com.ar/rest/posicionesBuses/{codLinea}`).
- **88 líneas con recorridos y paradas oficiales** (urbanas, troncales, enlaces y metropolitanas) en `src/data/saetaNetwork.json`, descargadas de `/rest/gruposLineas` y `/rest/rutaLinea/{codLinea}`.
- La app ubica cada colectivo sobre el recorrido, elige el próximo que va hacia tu parada y calcula minutos y paradas que faltan.
- Si una línea no tiene colectivos con GPS en ese momento, la app lo dice ("Sin GPS") en lugar de inventar un horario.
- Para actualizar recorridos y paradas: `npm run sync:saeta`.
- En la APK las consultas salen por HTTP nativo (`CapacitorHttp`), sin problemas de CORS. En `npm run dev` se usa el proxy `/redbus` de Vite.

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
3. Al finalizar (~3 minutos), la APK queda en la sección **Releases** del repositorio (`ya-llega.apk`, descargable directo desde el celular) y también como artefacto **`ya-llega-debug-apk`** del workflow.
