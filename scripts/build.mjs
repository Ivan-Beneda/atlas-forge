import { build } from 'esbuild';
import { readFile, mkdir, writeFile, copyFile, access } from 'node:fs/promises';
const pkg = JSON.parse(await readFile('./package.json', 'utf8'));
await mkdir('dist', { recursive: true });
await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  loader: { '.cs': 'text' },
  target: ['es2022'],
  outfile: 'dist/app.js',
  minify: true,
  legalComments: 'inline',
});
const page = await readFile('index.html', 'utf8');
await writeFile('dist/index.html', page);
await access('dist/app.css');
if (pkg.dependencies?.three) await copyFile('node_modules/three/LICENSE', 'dist/three-license.txt');
console.log('Built', pkg.name);
