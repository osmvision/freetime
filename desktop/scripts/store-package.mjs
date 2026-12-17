// Builds the Microsoft Store package (unsigned: the Store signs it). From desktop/: npm run store
// With --layout, stops at the folder that goes in the package, to try it with `winapp run`.

import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (command) => execSync(command, { cwd: desktop, stdio: 'inherit', env: { ...process.env, WINAPP_CLI_TELEMETRY_OPTOUT: '1' } });
const winapp = (args) => run(`npx --yes @microsoft/winappcli@0.8.0 ${args}`);

const config = JSON.parse(readFileSync(join(desktop, 'tauri.conf.json'), 'utf8'));
const manifest = readFileSync(join(desktop, 'windows/store/Package.appxmanifest'), 'utf8');
const layoutOnly = process.argv.includes('--layout');
if (!manifest.includes(`<Application Id="${config.identifier}"`)) throw new Error('The Application Id of the manifest must be the identifier of tauri.conf.json');

run('npx tauri build --no-bundle');
const target = JSON.parse(execSync('cargo metadata --format-version 1 --no-deps', { cwd: desktop, maxBuffer: 1 << 26 })).target_directory;

// The Store refuses a version that starts with 0 and keeps the last number for itself: 0.8.1 goes in as 1.8.1.0, 1.0.0 as 2.0.0.0.
const [major, minor, patch] = config.version.split('.').map(Number);
const version = `${major + 1}.${minor}.${patch}.0`;

const out = join(target, 'store');
const layout = join(out, 'layout');
rmSync(out, { recursive: true, force: true });
mkdirSync(layout, { recursive: true });
writeFileSync(join(layout, 'Package.appxmanifest'), manifest.replace('Version="0.0.0.0"', `Version="${version}"`));
cpSync(join(target, 'release/freetime.exe'), join(layout, 'freetime.exe'));
// Only the GNU toolchain needs it: MSVC builds have it inside.
const loader = join(target, 'release/WebView2Loader.dll');
if (existsSync(loader)) cpSync(loader, join(layout, 'WebView2Loader.dll'));
winapp(`manifest update-assets "${join(desktop, 'icons/icon.png')}" --manifest "${join(layout, 'Package.appxmanifest')}"`);

if (layoutOnly) console.log(`\n${layout}`);
else winapp(`package "${layout}" --no-sign --output "${join(out, `freetime_${version}_x64.msix`)}"`);
