#!/usr/bin/env node
/**
 * Builds the installable web app:
 *   1. expo export --platform web
 *   2. copies the PWA assets from public/ into dist/
 *   3. points the boot script at the hashed bundle Expo just emitted
 *
 * The generated index.html uses a fixed asset list instead of Expo's hashed
 * script tag so notification registration starts before React mounts.
 */
const {execFileSync} = require('node:child_process');
const {copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');

const root = join(__dirname, '..');
const dist = join(root, 'dist');
const publicDir = join(root, 'public');

console.log('› Building web bundle');
execFileSync(process.execPath, [join(root, 'node_modules', 'expo', 'bin', 'cli'), 'export', '--platform', 'web'], {
  cwd: root,
  stdio: 'inherit',
  env: {...process.env, EXPO_NO_TELEMETRY: '1'},
});

const bundleDir = join(dist, '_expo', 'static', 'js', 'web');
if (!existsSync(bundleDir)) throw new Error('Không tìm thấy bundle web trong dist.');
const bundle = readdirSync(bundleDir).find(name => name.startsWith('entry-') && name.endsWith('.js'));
if (!bundle) throw new Error('Không tìm thấy tệp bundle entry-*.js.');

for (const file of ['manifest.webmanifest', 'service-worker.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) {
  copyFileSync(join(publicDir, file), join(dist, file));
}

const serviceWorkerPath = join(dist, 'service-worker.js');
const serviceWorker = readFileSync(serviceWorkerPath, 'utf8');
if (!serviceWorker.includes('__APP_BUILD_ID__')) throw new Error('Service worker build marker is missing.');
const buildId = `${Date.now()}-${bundle}`;
writeFileSync(serviceWorkerPath, serviceWorker.replace('__APP_BUILD_ID__', buildId), 'utf8');

const boot = readFileSync(join(publicDir, 'service-worker-boot.js'), 'utf8')
  .replace('__BUNDLE__', bundle);
writeFileSync(join(dist, 'service-worker-boot.js'), boot, 'utf8');

console.log(`› Web build ready in dist (bundle: ${bundle})`);
