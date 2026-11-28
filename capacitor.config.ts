import type { CapacitorConfig } from '@capacitor/cli';

/** Android app shell for the MORPHIOSE mobile build (web assets come from mobile/dist). */
const config: CapacitorConfig = {
  appId: 'com.morphiose.whispers',
  appName: 'MORPHIOSE',
  webDir: 'mobile/dist',
  backgroundColor: '#030806',
  android: { path: 'mobile/android', allowMixedContent: false, captureInput: true, webContentsDebuggingEnabled: process.env.MORPHIOSE_INSPECT === '1' },
  plugins: {
    SplashScreen: { launchShowDuration: 400, launchAutoHide: true, backgroundColor: '#030806', showSpinner: false },
    SystemBars: { insetsHandling: 'css', style: 'DARK' },
    LocalNotifications: { smallIcon: 'ic_stat_morphiose', iconColor: '#00E676' },
    // We call CapacitorHttp explicitly from platform/native-fetch.ts instead of patching window.fetch.
    CapacitorHttp: { enabled: false },
  },
};

export default config;
