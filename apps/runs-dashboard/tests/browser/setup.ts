// Browser-mode setup: runs inside Chromium before each test file.
//
// SvelteKit's dev `$app/env/public` module reads `globalThis.__sveltekit_dev`,
// which the app runtime defines when a real request boots it. Component tests
// mount pages directly, so stub it before any module that imports `$app/*`.
declare global {
  var __sveltekit_dev: { env: Record<string, string> } | undefined;
}

globalThis.__sveltekit_dev ??= { env: {} };

export {};
