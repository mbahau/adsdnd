// Cross-browser WebExtension API namespace (Chromium, Firefox, Safari).
// Uses `browser` (Promise-native on Firefox/Safari) when available, falling back to `chrome`.
export const ext = globalThis.browser ?? globalThis.chrome;
