// Packages dist/ into an .ipk, installs it on the TV, and launches it.
// Usage: npm run tv            (build + package + install + launch)
//        npm run tv:launch     (just relaunch)
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tools = resolve(root, '..', 'webos-tools', 'node_modules', '@webos-tools', 'cli', 'bin');
const device = process.env.TV_DEVICE || 'lgtv';
const appId = JSON.parse(readFileSync(join(root, 'public', 'appinfo.json'), 'utf8')).id;

const ares = (cmd, args) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(process.execPath, [join(tools, `${cmd}.js`), ...args], { stdio: 'inherit', cwd: root });
};

if (!process.argv.includes('--launch-only')) {
  const out = join(root, 'ipk');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  ares('ares-package', ['dist', '-o', out, '--no-minify']);
  const ipk = readdirSync(out).find((f) => f.endsWith('.ipk'));
  ares('ares-install', ['-d', device, join(out, ipk)]);
}
ares('ares-launch', ['-d', device, appId]);
