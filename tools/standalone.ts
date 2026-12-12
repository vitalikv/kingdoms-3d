import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Помимо обычной сборки Vite создаём автономную HTML-версию.
let html = await readFile('dist/index.html', 'utf8');
for (const match of html.matchAll(
  /<(?:script|link)\b[^>]*?(?:src|href)="(\.\/assets\/[^"]+\.(css|js))"[^>]*>(?:<\/script>)?/g
)) {
  const [, file, ext] = match;
  let code = await readFile(join('dist', file), 'utf8');
  // При открытии через file:// воркер запускается из Blob, ресурсы читаются из data URL.
  if (ext === 'js') {
    for (const name of await readdir('dist/assets')) {
      const url = `new URL("${name}",import.meta.url).href`;
      if (name.startsWith('RenderWorker-') && name.endsWith('.js')) {
        if (!code.includes(url)) throw new Error('Unpacked worker ' + name);
        const worker = await readFile(join('dist/assets', name), 'utf8');
        code = code.replaceAll(
          url,
          () => `URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' }))`
        );
        continue;
      }
      const mime = name.endsWith('.glb') ? 'model/gltf-binary' : name.endsWith('.jpg') ? 'image/jpeg' : null;
      if (!mime) continue;
      if (!code.includes(url)) throw new Error('Unpacked asset ' + name);
      const base64 = await readFile(join('dist/assets', name), 'base64');
      code = code.replaceAll(url, `"data:${mime};base64,${base64}"`);
    }
  }
  const embedded =
    ext === 'js'
      ? '<script type="module">' + code.replaceAll('</script', '<\\/script') + '</script>'
      : '<style>' + code + '</style>';
  html = html.replace(match[0], () => embedded);
}
if (/\b(src|href)="\.\/assets\//.test(html)) throw new Error('Unpacked asset');
await writeFile('dist/kingdoms.html', html);
