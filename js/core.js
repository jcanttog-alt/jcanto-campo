'use strict';
/* Utilidades, banco local (IndexedDB), geodésia e arquivos ZIP. */

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const br = (x, d = 2) => Number(x).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const num = s => {
  const t = String(s ?? '').trim();
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : NaN;
};
const dataHora = ts => new Date(ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
const slug = s => String(s || 'visita').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'visita';

function baixar(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- banco local ---------- */
const DB = (() => {
  let db;
  const open = () => db ? Promise.resolve(db) : new Promise((ok, no) => {
    const r = indexedDB.open('jcanto-campo', 2);
    r.onupgradeneeded = () => {
      const d = r.result, tem = n => d.objectStoreNames.contains(n);
      if (!tem('visitas')) d.createObjectStore('visitas', { keyPath: 'id' });
      if (!tem('fotos')) d.createObjectStore('fotos', { keyPath: 'id' }).createIndex('visita', 'visitaId');
      if (!tem('config')) d.createObjectStore('config', { keyPath: 'k' });
      // áudios e documentos anexados
      if (!tem('arquivos')) d.createObjectStore('arquivos', { keyPath: 'id' }).createIndex('visita', 'visitaId');
    };
    r.onblocked = () => no(new Error('Feche as outras abas do app e abra de novo.'));
    r.onsuccess = () => { db = r.result; db.onversionchange = () => { db.close(); db = null; }; ok(db); };
    r.onerror = () => no(r.error);
  });
  const run = async (store, mode, fn) => {
    const d = await open();
    return new Promise((ok, no) => {
      const tx = d.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  };
  return {
    get: (s, k) => run(s, 'readonly', o => o.get(k)),
    all: s => run(s, 'readonly', o => o.getAll()),
    put: (s, v) => run(s, 'readwrite', o => o.put(v)),
    del: (s, k) => run(s, 'readwrite', o => o.delete(k)),
    patch: (s, k, campos) => run(s, 'readwrite', o => {
      const r = o.get(k);
      r.onsuccess = () => r.result && o.put({ ...r.result, ...campos });
      return r;
    }),
    arquivos: async (visitaId, classe) => (await run('arquivos', 'readonly', o => o.index('visita').getAll(visitaId)))
      .filter(a => !classe || a.classe === classe).sort((a, b) => a.quando - b.quando),
    fotos: async visitaId => (await run('fotos', 'readonly', o => o.index('visita').getAll(visitaId)))
      .sort((a, b) => a.ordem - b.ordem),
  };
})();

/* ---------- geodésia: GRS80 (SIRGAS 2000) -> UTM (série de Krüger) ---------- */
const GEO = (() => {
  const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, rad = Math.PI / 180;
  const fuso = lon => Math.floor((lon + 180) / 6) + 1;
  function utm(lat, lon, zone) {
    const lon0 = (-183 + 6 * zone) * rad, phi = lat * rad, lam = lon * rad - lon0;
    const n = F / (2 - F);
    const Ab = A / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64 + n ** 6 / 256);
    const al = [
      n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16 + 41 * n ** 4 / 180 - 127 * n ** 5 / 288 + 7891 * n ** 6 / 37800,
      13 * n ** 2 / 48 - 3 * n ** 3 / 5 + 557 * n ** 4 / 1440 + 281 * n ** 5 / 630 - 1983433 * n ** 6 / 1935360,
      61 * n ** 3 / 240 - 103 * n ** 4 / 140 + 15061 * n ** 5 / 26880 + 167603 * n ** 6 / 181440,
      49561 * n ** 4 / 161280 - 179 * n ** 5 / 168 + 6601661 * n ** 6 / 7257600,
      34729 * n ** 5 / 80640 - 3418889 * n ** 6 / 1995840,
      212378941 * n ** 6 / 319334400,
    ];
    const e = Math.sqrt(F * (2 - F)), tau = Math.tan(phi);
    const sig = Math.sinh(e * Math.atanh(e * tau / Math.sqrt(1 + tau * tau)));
    const taup = tau * Math.sqrt(1 + sig * sig) - sig * Math.sqrt(1 + tau * tau);
    const xp = Math.atan2(taup, Math.cos(lam));
    const ep = Math.asinh(Math.sin(lam) / Math.sqrt(taup * taup + Math.cos(lam) ** 2));
    let xi = xp, eta = ep;
    al.forEach((a, i) => {
      const j = 2 * (i + 1);
      xi += a * Math.sin(j * xp) * Math.cosh(j * ep);
      eta += a * Math.cos(j * xp) * Math.sinh(j * ep);
    });
    return { E: 500000 + K0 * Ab * eta, N: K0 * Ab * xi + (lat < 0 ? 1e7 : 0) };
  }
  const dms = g => {
    g = ((g % 360) + 360) % 360;
    let s = Math.round(g * 3600) % 1296000;
    const d = Math.floor(s / 3600); s -= d * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    return `${String(d).padStart(3, '0')}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"`;
  };
  const cruza = (a, b, c, d) => {
    const o = (p, q, r) => Math.sign((q.E - p.E) * (r.N - p.N) - (q.N - p.N) * (r.E - p.E));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };
  /* Recebe todos os pontos; o polígono usa só os do tipo "vertice", na ordem da lista. */
  function calcular(pontos) {
    if (!pontos.length) return null;
    const zone = fuso(pontos[0].lon), sul = pontos[0].lat < 0;
    const todos = pontos.map(p => ({ ...p, ...utm(p.lat, p.lon, zone) }));
    const v = todos.filter(p => p.tipo === 'vertice');
    const segs = [];
    let area = 0, perim = 0, cruzado = false;
    if (v.length >= 2) {
      const n = v.length >= 3 ? v.length : 1;
      for (let i = 0; i < n; i++) {
        const a = v[i], b = v[(i + 1) % v.length];
        const dE = b.E - a.E, dN = b.N - a.N, dist = Math.hypot(dE, dN);
        segs.push({ de: a.nome, para: b.nome, dist, az: (Math.atan2(dE, dN) / rad + 360) % 360, confrontante: a.confrontante || '' });
        perim += dist;
      }
    }
    if (v.length >= 3) {
      const o = v[0];
      v.forEach((a, i) => {
        const b = v[(i + 1) % v.length];
        area += (a.E - o.E) * (b.N - o.N) - (b.E - o.E) * (a.N - o.N);
      });
      area = Math.abs(area) / 2;
      for (let i = 0; i < v.length; i++)
        for (let j = i + 2; j < v.length; j++)
          if (!(i === 0 && j === v.length - 1) && cruza(v[i], v[i + 1], v[j], v[(j + 1) % v.length])) cruzado = true;
    }
    const precisao = v.length ? Math.max(...v.map(p => p.prec || 0)) : 0;
    return { fuso: zone, sul, todos, vertices: v, segmentos: segs, area, perimetro: perim, cruzado, precisao };
  }
  const csvCampo = s => /[",;\n]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
  const csv = pontos => ['nome,lat,lon,tipo,confrontante']
    .concat(pontos.map(p => [p.nome, p.lat.toFixed(8), p.lon.toFixed(8), p.tipo, p.confrontante || ''].map(csvCampo).join(',')))
    .join('\n') + '\n';
  const gpx = pontos => '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="JC ARQ Levantamentos" xmlns="http://www.topografix.com/GPX/1/1">\n'
    + pontos.map(p => `<wpt lat="${p.lat.toFixed(8)}" lon="${p.lon.toFixed(8)}"><time>${new Date(p.quando).toISOString()}</time><name>${esc(p.nome)}</name><type>${esc(p.tipo)}</type></wpt>`).join('\n')
    + '\n</gpx>\n';
  return { calcular, utm, fuso, dms, csv, gpx };
})();

/* ---------- ZIP sem compressão (backup com as fotos originais) ---------- */
const ZIP = (() => {
  const T = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc = u => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const head = (len, fields) => {
    const b = new Uint8Array(len), d = new DataView(b.buffer);
    for (const [off, val, size] of fields) size === 4 ? d.setUint32(off, val, true) : d.setUint16(off, val, true);
    return b;
  };
  async function criar(arquivos) {
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    for (const [nome, dado] of arquivos) {
      const u = typeof dado === 'string' ? enc.encode(dado)
        : dado instanceof Uint8Array ? dado : new Uint8Array(await dado.arrayBuffer());
      const n = enc.encode(nome), c = crc(u);
      const h = head(30, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [14, c, 4], [18, u.length, 4], [22, u.length, 4], [26, n.length, 2]]);
      central.push(head(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [16, c, 4], [20, u.length, 4], [24, u.length, 4], [28, n.length, 2], [42, off, 4]]), n);
      parts.push(h, n, dado instanceof Blob ? dado : u);
      off += h.length + n.length + u.length;
    }
    const tam = central.reduce((s, x) => s + x.length, 0);
    const fim = head(22, [[0, 0x06054b50, 4], [8, arquivos.length, 2], [10, arquivos.length, 2], [12, tam, 4], [16, off, 4]]);
    return new Blob([...parts, ...central, fim], { type: 'application/zip' });
  }
  async function ler(blob) {
    const buf = await blob.arrayBuffer(), d = new DataView(buf), u = new Uint8Array(buf), dec = new TextDecoder();
    let e = u.length - 22;
    while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Arquivo ZIP inválido');
    const out = new Map();
    let p = d.getUint32(e + 16, true);
    for (let i = 0, n = d.getUint16(e + 10, true); i < n; i++) {
      const metodo = d.getUint16(p + 10, true);
      if (metodo !== 0 && metodo !== 8) throw new Error('ZIP com compressão não reconhecida');
      const size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), local = d.getUint32(p + 42, true);
      const nome = dec.decode(u.subarray(p + 46, p + 46 + nl));
      const ini = local + 30 + d.getUint16(local + 26, true) + d.getUint16(local + 28, true);
      const bruto = u.slice(ini, ini + size);
      out.set(nome, metodo === 8 ? new Uint8Array(await new Response(new Blob([bruto]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : bruto);
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return out;
  }
  return { criar, ler };
})();
