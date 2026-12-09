// Provided by @vite-pwa/sveltekit at build time (v2 ships no typings for it).
declare module 'virtual:pwa-register' {
  export function registerSW(options?: { immediate?: boolean }): (reloadPage?: boolean) => Promise<void>;
}
