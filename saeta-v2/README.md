# SAETA v2 - App de Colectivos en Vivo

Una webapp y app Android para ver en tiempo real por dónde vienen los colectivos SAETA en Salta, con:
- 📍 Ubicación GPS en vivo
- 🗺️ Mapa interactivo con Leaflet
- 🚌 36 líneas de SAETA
- 🔔 Avisos por voz cuando se acerca el colectivo
- 📱 Funciona offline como PWA

## Desarrollo Local

### Requisitos
- Node.js 24+ (para Capacitor 9)
- npm

### Instalar y ejecutar

```bash
npm install
npm run dev
```

Abre http://localhost:5173 en el navegador.

### Generar APK para Android

#### 1. Configurar Android Studio y el SDK

```bash
# Instalar Android SDK (si no lo tienes)
npm run cap-add-android

# Abre el proyecto en Android Studio
npm run cap-open
```

#### 2. Generar la APK desde línea de comandos

```bash
# Build para producción + sync + compile APK
npm run apk
```

La APK se genera en:
```
android/app/build/outputs/apk/debug/app-debug.apk
```

#### 3. O desde Android Studio

1. Abre Android Studio
2. Archivo → Open → selecciona la carpeta `android/`
3. Build → Generate Signed Bundle / APK
4. Sigue el wizard

## Distribución

### Compartir APK
- Descarga `app-debug.apk` del teléfono Android
- Comparte por WhatsApp, Telegram, etc.
- Instala en otro Android (Configuración → Seguridad → permitir apps de fuentes desconocidas)

### Publicar en Google Play
1. Genera APK de release (con certificado de firma)
2. Crea cuenta en Google Play Console
3. Sube la APK
4. Llena los datos de la tienda

## Mantenimiento

### Versiones
- Incrementa `version` en `package.json`
- Actualiza `capacitor.config.json` si cambias `appId` o `appName`

### Actualizaciones automáticas
Modifica `saeta-v2.js` en el service worker (`sw.js`) para cachear nuevas versiones:
```javascript
const CACHE = "saeta-v2-6"; // Incrementa el número
```

### APIs usadas
- `https://fotttmvhpxtvzgykwvly.supabase.co` - Datos de SAETA y posiciones en vivo
- `https://tile.openstreetmap.org` - Mapa base
- `https://fonts.googleapis.com` - Tipografía

## Estructura de carpetas

```
saeta-v2/
├── index.html          # Página principal
├── app.js              # Lógica principal (74 KB)
├── style.css           # Estilos
├── sw.js               # Service Worker (PWA offline)
├── manifest.webmanifest # Configuración PWA
├── logo.png, icons/    # Assets
├── package.json        # Dependencias y scripts
├── capacitor.config.json # Config de Capacitor
├── vite.config.js      # Config de Vite
├── android/            # Proyecto Android (generado)
├── dist/               # Build para producción (generado)
└── README.md           # Este archivo
```

## Solución de problemas

### "npm: command not found"
Instala Node.js desde https://nodejs.org

### "capacitor: command not found"
```bash
npx cap --version
```

### La app no se abre en Android
- Habilita JavaScript en las WebViews de Android
- Revisa que `webDir` en `capacitor.config.json` apunte a `dist`
- Ejecuta `npm run cap-sync` después de cambios

### Los colectivos no aparecen
- Revisa que tengas internet
- Comprueba que las APIs de Supabase estén activas
- Abre la consola del navegador (F12) para ver errores

## Desarrollo futuro

- [ ] Agregar panel de saldo de tarjeta (desde ya-llega)
- [ ] Alertas mejoradas
- [ ] Búsqueda de paradas avanzada
- [ ] Multi-idioma
- [ ] Dark mode

## Licencia

Privado - Uso personal y educativo

## Contribuir

Este es un proyecto en desarrollo. Para cambios, abre un issue o PR.

---

**Versión actual:** 2.0.0  
**Última actualización:** Diciembre 2026
