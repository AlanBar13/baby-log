// The installed workbox (generateSW) has no `importScripts` option, and the SW is written after Vite's
// plugin hooks, so prepend the import to build/sw.js here (run right after `vite build`).
// push-sw.js (from static/) holds the push + notificationclick handlers.
import { readFileSync, writeFileSync } from 'node:fs';

const f = new URL('../build/sw.js', import.meta.url);
const line = "importScripts('push-sw.js');\n";
const code = readFileSync(f, 'utf8');
if (!code.startsWith(line)) writeFileSync(f, line + code);
