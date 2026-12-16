import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ar.salta.saetafacil',
  appName: 'Ya Llega!',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F6F5F0',
  },
  plugins: {
    // Usa HTTP nativo para fetch(): permite consultar el GPS de SAETA
    // (salta.miredbus.com.ar) sin restricciones de CORS dentro de la APK.
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
