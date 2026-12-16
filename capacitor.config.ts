import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ar.salta.saetafacil',
  appName: 'SAETA Facil',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F6F5F0',
  },
};

export default config;
