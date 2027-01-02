const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const project = path.resolve(__dirname, '..');
const output = path.join(project, 'dist-ios-web');

async function filesIn(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(entries.map(async entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file) : [file];
  }));
  return paths.flat();
}

async function prepare() {
  const iconSizes = [180, 192, 512];
  for (const size of iconSizes) {
    await sharp(path.join(project, 'assets', 'icon.png'))
      .resize(size, size).flatten({ background: '#F6F7F3' })
      .png().toFile(path.join(output, `icon-${size}.png`));
  }
  const manifest = {
    id: './', name: 'Finora', short_name: 'Finora',
    start_url: './', scope: './', display: 'standalone',
    background_color: '#F6F7F3', theme_color: '#185a43',
    icons: [192, 512].map(size => ({ src: `./icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png' })),
  };
  await fs.writeFile(path.join(output, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

  const indexPath = path.join(output, 'index.html');
  let index = await fs.readFile(indexPath, 'utf8');
  index = index.replace(/(src|href)="\/_expo\//g, '$1="./_expo/')
    .replace('shrink-to-fit=no', 'shrink-to-fit=no, viewport-fit=cover')
    .replace('</head>', `  <meta name="referrer" content="no-referrer" />
  <meta name="theme-color" content="#185a43" />
  <style>input, textarea { font-size: 16px !important } #root { height: 100dvh; }</style>
  <link rel="manifest" href="./manifest.webmanifest" />
  <link rel="apple-touch-icon" href="./icon-180.png" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-title" content="Finora" />
</head>`)
    .replace('</body>', `  <script>
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js', {updateViaCache: 'none'}).catch(console.error);
  </script>
</body>`);
  await fs.writeFile(indexPath, index);

  const allFiles = (await filesIn(output)).filter(file => !['service-worker.js', '.nojekyll'].includes(path.basename(file))).sort();
  const hash = createHash('sha256');
  for (const file of allFiles) hash.update(await fs.readFile(file));
  const assets = allFiles.map(file => './' + path.relative(output, file).split(path.sep).join('/'));
  const version = hash.digest('hex').slice(0, 16);
  const worker = `const scope = self.registration.scope;
const prefix = 'finora-pwa:' + scope + ':';
const version = prefix + ${JSON.stringify(version)};
const assets = ${JSON.stringify(assets)}.map(file => new URL(file, scope).href);
const shell = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(version).then(cache => cache.match(shell)).then(response => response || fetch(request)));
  } else if (assets.includes(request.url)) {
    event.respondWith(caches.open(version).then(cache => cache.match(request)).then(response => response || fetch(request)));
  }
});
`;
  await fs.writeFile(path.join(output, 'service-worker.js'), worker);
  await fs.writeFile(path.join(output, '.nojekyll'), '');
  console.log(`Prepared ${assets.length} offline assets for Finora.`);
}

prepare().catch(error => { console.error(error); process.exitCode = 1; });
