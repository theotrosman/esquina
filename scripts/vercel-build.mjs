// Build de Vercel: encuentra la carpeta del sitio (web/) sin importar el "Root Directory" del proyecto
// y la copia a public/. Imprime dónde está parado para poder diagnosticar desde los logs.
import fs from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
console.log('cwd:', cwd);
console.log('contenido:', fs.readdirSync(cwd).join(' '));

const esSitio = (d) => fs.existsSync(path.join(d, 'index.html')) && fs.existsSync(path.join(d, 'app', 'main.js'));
const candidatos = [path.join(cwd, 'web'), cwd, path.join(cwd, '..', 'web'), path.join(cwd, '..')];
const sitio = candidatos.find(esSitio);
if (!sitio) {
  console.error('No encontré la carpeta del sitio (web/ con index.html y app/main.js). Revisá el Root Directory del proyecto en Vercel: tiene que quedar vacío.');
  process.exit(1);
}
const destino = path.join(cwd, 'public');
fs.rmSync(destino, { recursive: true, force: true });
fs.mkdirSync(destino);
for (const nombre of fs.readdirSync(sitio)) {
  if (['public', 'node_modules', '.git'].includes(nombre)) continue;
  fs.cpSync(path.join(sitio, nombre), path.join(destino, nombre), { recursive: true });
}
console.log('sitio:', sitio, '→ public/:', fs.readdirSync(destino).join(' '));
