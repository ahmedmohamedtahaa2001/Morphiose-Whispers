import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'MORPHIOSE',
    description: 'A private, local-first matrix intelligence reader.',
    version: '1.0.0',
    permissions: ['alarms', 'storage', 'unlimitedStorage', 'activeTab', 'contextMenus', 'notifications'],
    omnibox: { keyword: 'mo' },
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self';" },
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    // Product Hunting renders JS-only / bot-walled store pages in a tab; asked for only when such a store is scanned.
    optional_permissions: ['scripting'],
    commands: {
      'open-signal': {
        suggested_key: { default: 'Ctrl+Shift+S', mac: 'Command+Shift+S' },
        description: 'Open MORPHIOSE dashboard',
      },
      'save-page': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Save the current page to MORPHIOSE',
      },
    },
  },
});
