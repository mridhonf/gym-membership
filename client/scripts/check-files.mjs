import fs from 'node:fs';
import path from 'node:path';

const required = [
  'index.html',
  'src/main.jsx',
  'src/App.jsx',
  'src/styles.css',
  'src/api.js'
];
for (const file of required) {
  const full = path.resolve(process.cwd(), file);
  if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
    throw new Error(`File wajib tidak ditemukan/kosong: ${file}`);
  }
}
JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
console.log('Client file check: OK');
