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
    DeepLinking: {
      schemes: ['https'],
      hosts: [
        {
          host: 'ya-llega.app',
          scheme: 'https',
        },
        {
          host: 'www.ya-llega.app',
          scheme: 'https',
        },
      ],
      deepLinkSchemeName: 'page',
    },
  },
};

export default config;
