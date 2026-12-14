// Guarda o app inteiro no aparelho para funcionar sem sinal.
const VERSAO = 'jcanto-campo-v1';
const ARQUIVOS = ['./', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/core.js', 'js/planta.js', 'js/ar.js', 'js/pdf.js', 'js/report.js', 'js/app.js',
  'fonts/Ubuntu-Regular.ttf', 'fonts/Ubuntu-Medium.ttf', 'fonts/Ubuntu-Bold.ttf',
  'img/logo.png', 'img/monograma.png', 'img/icon-192.png', 'img/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('jcanto-campo-') && k !== VERSAO).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
// Responde na hora com a cópia do aparelho e atualiza em segundo plano: a novidade vale na abertura seguinte.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const copia = caches.open(VERSAO);
  const rede = copia.then(c => fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || rede));
  e.waitUntil(rede.catch(() => { }));
});
