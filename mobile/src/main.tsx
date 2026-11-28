import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SplashScreen } from '@capacitor/splash-screen';
import './styles/fonts.css';
import './styles/app.css';
import { installNativeFetch } from './platform/native-fetch';
import { installChromeShim, loadChromeStorage } from './platform/chrome-shim';
import { installLinkRouting } from './platform/links';
import { startBackground } from './platform/background';
import { applyPerformanceMode } from './ui/motion';
import { installSafeAreaInsets } from './platform/native';
import { App } from './App';

// The UI is English: format numbers and dates with Latin digits even when the phone's locale is Arabic.
const UI_LOCALE = 'en-US';
const withLocale = <T extends (...args: never[]) => string>(original: T) => function (this: unknown, locales?: Intl.LocalesArgument, ...rest: unknown[]) { return (original as unknown as (...args: unknown[]) => string).call(this, locales ?? UI_LOCALE, ...rest); };
Number.prototype.toLocaleString = withLocale(Number.prototype.toLocaleString);
Date.prototype.toLocaleString = withLocale(Date.prototype.toLocaleString);
Date.prototype.toLocaleDateString = withLocale(Date.prototype.toLocaleDateString);
Date.prototype.toLocaleTimeString = withLocale(Date.prototype.toLocaleTimeString);
const NativeDateTimeFormat = Intl.DateTimeFormat;
Intl.DateTimeFormat = function (locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) { return new NativeDateTimeFormat(locales ?? UI_LOCALE, options); } as unknown as typeof Intl.DateTimeFormat;
const NativeNumberFormat = Intl.NumberFormat;
Intl.NumberFormat = function (locales?: Intl.LocalesArgument, options?: Intl.NumberFormatOptions) { return new NativeNumberFormat(locales ?? UI_LOCALE, options); } as unknown as typeof Intl.NumberFormat;

// Platform first: the shared feature modules expect `fetch` to reach any origin and `chrome.*` to exist.
installNativeFetch();
installChromeShim();
installLinkRouting();
applyPerformanceMode();
installSafeAreaInsets();
await loadChromeStorage();
startBackground();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
void SplashScreen.hide().catch(() => undefined);

// Dev-only: expose the local database so UI states can be seeded from the browser console / tests.
if (import.meta.env.DEV) void import('../../src/infra/storage/db').then(({ db }) => { (window as unknown as { __db: unknown }).__db = db; });
