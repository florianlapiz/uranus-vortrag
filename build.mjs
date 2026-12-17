// Baut eine einzige, offline lauffähige HTML-Datei: uranus-vortrag.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const res = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  write: false,
});
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/template.html', 'utf8')
  .replace('<!--BUNDLE-->', () => `<script>${js}</script>`);
writeFileSync('uranus-vortrag.html', html);
writeFileSync('index.html', html); // Startseite für GitHub Pages
console.log('uranus-vortrag.html', (html.length / 1024).toFixed(0), 'KB');
