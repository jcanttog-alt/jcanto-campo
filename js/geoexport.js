'use strict';
/* Exportação do levantamento por GPS: KML, Shapefile e links de mapa. Datum SIRGAS 2000. */
const EXPORTA = (() => {
  const xml = s => esc(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
  const TIPOS = { vertice: 'Vértice', marco: 'Marco', benfeitoria: 'Benfeitoria', foto: 'Foto', outro: 'Outro' };

  /* ---------- links ---------- */
  const mapsURL = p => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(7)},${p.lon.toFixed(7)}`;
  /* No Android, "geo:" abre o app de mapas, que mostra o ponto sem internet se a área foi baixada nele. */
  const linkMapa = (p, rotulo) => /android/i.test(navigator.userAgent)
    ? `geo:0,0?q=${p.lat.toFixed(7)},${p.lon.toFixed(7)}(${encodeURIComponent(rotulo || 'Ponto')})`
    : mapsURL(p);
  function centro(pontos) {
    const v = pontos.filter(p => p.tipo === 'vertice'), l = v.length ? v : pontos;
    if (!l.length) return null;
    return { lat: l.reduce((s, p) => s + p.lat, 0) / l.length, lon: l.reduce((s, p) => s + p.lon, 0) / l.length };
  }

  /* ---------- KML ---------- */
  function kml(pontos, titulo) {
    const g = GEO.calcular(pontos);
    const coord = p => `${p.lon.toFixed(8)},${p.lat.toFixed(8)},0`;
    const marcas = pontos.map(p => `<Placemark><name>${xml(p.nome)}</name><description>${xml([TIPOS[p.tipo], p.prec ? `precisão ± ${br(p.prec, 1)} m` : 'coordenada digitada', p.confrontante && 'confrontante: ' + p.confrontante].filter(Boolean).join(' · '))}</description><styleUrl>#ponto</styleUrl><Point><coordinates>${coord(p)}</coordinates></Point></Placemark>`);
    let area = '';
    if (g && g.vertices.length >= 3 && !g.cruzado) {
      const anel = [...g.vertices, g.vertices[0]].map(coord).join(' ');
      area = `<Placemark><name>Perímetro</name><description>${xml(`Área aproximada ${br(g.area)} m² · perímetro ${br(g.perimetro)} m`)}</description><styleUrl>#area</styleUrl><Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${anel}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(titulo)}</name>
<Style id="ponto"><IconStyle><color>ff2878ee</color><Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle></Style>
<Style id="area"><LineStyle><color>ff563924</color><width>3</width></LineStyle><PolyStyle><color>332878ee</color></PolyStyle></Style>
${area}
${marcas.join('\n')}
</Document></kml>
`;
  }

  /* ---------- Shapefile ---------- */
  const geografico = 'GEOGCS["GCS_SIRGAS_2000",DATUM["D_SIRGAS_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  const utmWKT = (fuso, sul) => `PROJCS["SIRGAS_2000_UTM_Zone_${fuso}${sul ? 'S' : 'N'}",${geografico},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${sul ? '10000000.0' : '0.0'}],PARAMETER["Central_Meridian",${(-183 + 6 * fuso).toFixed(1)}],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;

  /* geoms: [{x, y}] para pontos; [[{x, y}, ...]] para polígonos (um anel cada). */
  function shp(tipo, geoms) {
    const aneis = tipo === 5 ? geoms.map(anel => {
      // anel externo no sentido horário e fechado, como a especificação exige
      let a = anel.slice();
      const area = a.reduce((s, p, i) => { const q = a[(i + 1) % a.length]; return s + (p.x - a[0].x) * (q.y - a[0].y) - (q.x - a[0].x) * (p.y - a[0].y); }, 0);
      if (area > 0) a.reverse();
      return [...a, a[0]];
    }) : null;
    const tams = tipo === 1 ? geoms.map(() => 20) : aneis.map(a => 48 + 16 * a.length);
    const total = 100 + tams.reduce((s, t) => s + 8 + t, 0);
    const s = new DataView(new ArrayBuffer(total)), x = new DataView(new ArrayBuffer(100 + 8 * tams.length));
    const todos = tipo === 1 ? geoms : aneis.flat();
    const xs = todos.map(p => p.x), ys = todos.map(p => p.y);
    const caixa = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    for (const [d, len] of [[s, total], [x, x.byteLength]]) {
      d.setInt32(0, 9994); d.setInt32(24, len / 2); d.setInt32(28, 1000, true); d.setInt32(32, tipo, true);
      caixa.forEach((v, i) => d.setFloat64(36 + 8 * i, v, true));
    }
    let o = 100;
    tams.forEach((t, i) => {
      x.setInt32(100 + 8 * i, o / 2); x.setInt32(104 + 8 * i, t / 2);
      s.setInt32(o, i + 1); s.setInt32(o + 4, t / 2); o += 8;
      s.setInt32(o, tipo, true);
      if (tipo === 1) { s.setFloat64(o + 4, geoms[i].x, true); s.setFloat64(o + 12, geoms[i].y, true); }
      else {
        const a = aneis[i], ax = a.map(p => p.x), ay = a.map(p => p.y);
        [Math.min(...ax), Math.min(...ay), Math.max(...ax), Math.max(...ay)].forEach((v, k) => s.setFloat64(o + 4 + 8 * k, v, true));
        s.setInt32(o + 36, 1, true); s.setInt32(o + 40, a.length, true); s.setInt32(o + 44, 0, true);
        a.forEach((p, k) => { s.setFloat64(o + 48 + 16 * k, p.x, true); s.setFloat64(o + 56 + 16 * k, p.y, true); });
      }
      o += t;
    });
    return [new Uint8Array(s.buffer), new Uint8Array(x.buffer)];
  }

  /* campos: [nome(≤10), 'C' | 'N', tamanho, decimais] */
  function dbf(campos, linhas) {
    const enc = new TextEncoder();
    const cab = 33 + 32 * campos.length, reg = 1 + campos.reduce((s, c) => s + c[2], 0);
    const u = new Uint8Array(cab + reg * linhas.length + 1), d = new DataView(u.buffer), hoje = new Date();
    u.set([3, hoje.getFullYear() - 1900, hoje.getMonth() + 1, hoje.getDate()]);
    d.setUint32(4, linhas.length, true); d.setUint16(8, cab, true); d.setUint16(10, reg, true);
    campos.forEach(([nome, tipo, tam, dec], i) => {
      const o = 32 + 32 * i;
      u.set(enc.encode(nome).subarray(0, 10), o);
      u[o + 11] = tipo.charCodeAt(0); u[o + 16] = tam; u[o + 17] = dec || 0;
    });
    u[cab - 1] = 0x0d;
    linhas.forEach((linha, i) => {
      let o = cab + reg * i;
      u.fill(32, o, o + reg);
      o += 1;
      campos.forEach(([, tipo, tam, dec], j) => {
        const v = linha[j];
        let b;
        if (tipo === 'N') {
          b = enc.encode(v == null || v === '' ? '' : Number(v).toFixed(dec || 0)).subarray(0, tam);
          u.set(b, o + tam - b.length);
        } else {
          let t = String(v ?? '');
          while (enc.encode(t).length > tam) t = t.slice(0, -1);
          u.set(enc.encode(t), o);
        }
        o += tam;
      });
    });
    u[u.length - 1] = 0x1a;
    return u;
  }

  /* Devolve [[nome, dados]] com as camadas "pontos" e "perimetro". sistema: 'geo' ou 'utm'. */
  function shapefile(pontos, sistema) {
    const g = GEO.calcular(pontos);
    if (!g) return [];
    const utm = sistema === 'utm';
    const xy = p => utm ? { x: p.E, y: p.N } : { x: p.lon, y: p.lat };
    const prj = utm ? utmWKT(g.fuso, g.sul) : geografico;
    const out = [];
    const camada = (nome, tipo, geoms, campos, linhas) => {
      const [s, x] = shp(tipo, geoms);
      out.push([nome + '.shp', s], [nome + '.shx', x], [nome + '.dbf', dbf(campos, linhas)], [nome + '.prj', prj], [nome + '.cpg', 'UTF-8']);
    };
    camada('pontos', 1, g.todos.map(xy),
      [['nome', 'C', 40], ['tipo', 'C', 20], ['latitude', 'N', 14, 8], ['longitude', 'N', 14, 8], ['este_utm', 'N', 13, 3], ['norte_utm', 'N', 14, 3], ['precisao_m', 'N', 8, 1], ['confront', 'C', 120]],
      g.todos.map(p => [p.nome, TIPOS[p.tipo] || p.tipo, p.lat, p.lon, p.E, p.N, p.prec || null, p.confrontante || '']));
    if (g.vertices.length >= 3 && !g.cruzado) {
      camada('perimetro', 5, [g.vertices.map(xy)],
        [['area_m2', 'N', 16, 2], ['area_ha', 'N', 14, 4], ['perim_m', 'N', 14, 2], ['vertices', 'N', 5, 0], ['obs', 'C', 80]],
        [[g.area, g.area / 10000, g.perimetro, g.vertices.length, 'GPS de navegacao; nao e georreferenciamento']]);
    }
    return out;
  }

  return { kml, shapefile, mapsURL, linkMapa, centro };
})();
