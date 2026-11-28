import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';

// jsdom has no layout engine; browser tests verify measured virtualized rows.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

if (typeof window !== 'undefined') Object.defineProperty(window, 'scrollTo', { configurable: true, value: () => undefined });
