import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// Keep the regular Vite output and a portable version next to it.
let html = await readFile('dist/index.html', 'utf8');
for (const match of html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(\.\/assets\/[^"]+\.(css|js))"[^>]*>(?:<\/script>)?/g)) {
  const [, file, ext] = match;
  let code = await readFile(join('dist', file), 'utf8');
  // Keep site assets cacheable, but embed them in the offline edition.
  if (ext === 'js') {
    for (const name of await readdir('dist/assets')) {
      const mime = name.endsWith('.glb') ? 'model/gltf-binary' : name.endsWith('.jpg') ? 'image/jpeg' : null;
      if (!mime) continue;
      const url = `new URL("${name}",import.meta.url).href`;
      if (!code.includes(url)) throw new Error('Unpacked asset ' + name);
      const base64 = await readFile(join('dist/assets', name), 'base64');
      code = code.replaceAll(url, `"data:${mime};base64,${base64}"`);
    }
  }
  const embedded = ext === 'js'
    ? '<script type="module">' + code.replaceAll('</script', '<\\/script') + '</script>'
    : '<style>' + code + '</style>';
  html = html.replace(match[0], () => embedded);
}
if (/\b(src|href)="\.\/assets\//.test(html)) throw new Error('Unpacked asset');
await writeFile('dist/kingdoms.html', html);
