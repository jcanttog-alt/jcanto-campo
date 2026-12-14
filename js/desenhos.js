'use strict';
/* Planta e terreno desenhados em canvas, para a tela e para o relatório em Word. */
const DESENHOS = (() => {
  const AZUL = '#243956', LARANJA = '#EE7828', CINZA = '#5B6B7C', PETROLEO = '#4C6971';

  function tela(w, h, escala) {
    const c = document.createElement('canvas');
    c.width = Math.round(w * escala); c.height = Math.round(h * escala);
    const x = c.getContext('2d');
    x.scale(escala, escala);
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    x.lineCap = 'square'; x.textBaseline = 'middle'; x.textAlign = 'center';
    return { c, x };
  }
  function linha(x, p, q, cor, lw) { x.strokeStyle = cor; x.lineWidth = lw; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(q.x, q.y); x.stroke(); }
  function rotulo(x, t, px, py, cor, fonte) {
    x.font = fonte;
    const w = x.measureText(t).width + 6;
    x.fillStyle = 'rgba(255,255,255,.88)'; x.fillRect(px - w / 2, py - 8, w, 16);
    x.fillStyle = cor; x.fillText(t, px, py);
  }

  /* g = GEO.calcular(pontos) */
  function terreno(g, W = 600, escala = 2) {
    const E = g.todos.map(p => p.E), N = g.todos.map(p => p.N);
    const e0 = Math.min(...E), n1 = Math.max(...N), lw = Math.max(Math.max(...E) - e0, 1), lh = Math.max(n1 - Math.min(...N), 1);
    const k = Math.min((W - 120) / lw, (W * 0.75 - 90) / lh);
    const H = Math.max(220, lh * k + 90);
    const { c, x } = tela(W, H, escala);
    const T = p => ({ x: (W - lw * k) / 2 + (p.E - e0) * k, y: (H - lh * k) / 2 + (n1 - p.N) * k });
    const meio = g.todos.reduce((s, p) => ({ x: s.x + T(p).x / g.todos.length, y: s.y + T(p).y / g.todos.length }), { x: 0, y: 0 });
    const v = g.vertices;
    if (v.length >= 3) {
      x.fillStyle = 'rgba(238,120,40,.1)';
      x.beginPath(); v.forEach((p, i) => { const q = T(p); i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y); }); x.closePath(); x.fill();
    }
    if (v.length >= 2) v.forEach((a, i) => {
      if (v.length < 3 && i) return;
      const b = v[(i + 1) % v.length], p = T(a), q = T(b);
      linha(x, p, q, AZUL, 2);
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      let nx = -(q.y - p.y) / L, ny = (q.x - p.x) / L;
      if (nx * (mx - meio.x) + ny * (my - meio.y) < 0) { nx = -nx; ny = -ny; }
      x.font = '400 12px Ubuntu';
      const t = br(Math.hypot(b.E - a.E, b.N - a.N)) + ' m';
      rotulo(x, t, mx + nx * (x.measureText(t).width / 2 + 5), my + ny * 13, CINZA, '400 12px Ubuntu');
    });
    g.todos.forEach(p => {
      const q = T(p);
      x.fillStyle = p.tipo === 'vertice' ? LARANJA : PETROLEO;
      x.fillRect(q.x - 4, q.y - 4, 8, 8);
      x.font = '700 13px Ubuntu'; x.fillStyle = AZUL; x.textAlign = 'left';
      x.fillText(p.nome, q.x + 6, q.y - 8);
      x.textAlign = 'center';
    });
    linha(x, { x: W - 22, y: 52 }, { x: W - 22, y: 22 }, AZUL, 2);
    linha(x, { x: W - 22, y: 22 }, { x: W - 27, y: 32 }, AZUL, 2);
    linha(x, { x: W - 22, y: 22 }, { x: W - 17, y: 32 }, AZUL, 2);
    rotulo(x, 'N', W - 22, 12, AZUL, '700 13px Ubuntu');
    const barra = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(m => m * k >= 60) || 1000;
    x.fillStyle = AZUL; x.fillRect(14, H - 18, barra * k, 4);
    x.textAlign = 'left'; x.font = '400 12px Ubuntu'; x.fillText(barra + ' m', 14 + barra * k + 6, H - 16);
    return c;
  }

  function planta(pl, W = 600, escala = 2) {
    const l = PLANTA.limites(pl), lw = Math.max(l.x1 - l.x0, 0.5), lh = Math.max(l.y1 - l.y0, 0.5);
    const k = Math.min((W - 80) / lw, 520 / lh);
    const H = lh * k + 90;
    const { c, x } = tela(W, H, escala);
    const T = p => ({ x: (W - lw * k) / 2 + (p.x - l.x0) * k, y: 36 + (p.y - l.y0) * k });
    const seg = (a, b, cor, w) => linha(x, T(a), T(b), cor, w);
    const { prims, areaTotal } = PLANTA.primitivas(pl);
    const esp = Math.max(2.5, Math.min(0.15 * k, 11));
    prims.forEach(p => {
      if (p.k === 'parede') seg(p.a, p.b, AZUL, esp);
      else if (p.k === 'vao') seg(p.a, p.b, '#fff', esp + 1);
      else if (p.k === 'traco') p.pts.slice(1).forEach((q, i) => seg(p.pts[i], q, p.cor, p.lw * 0.8));
      else if (p.k === 'janela') for (const i of [-1, 0, 1]) { const o = esp / 2 / k * i; seg({ x: p.a.x + p.n.x * o, y: p.a.y + p.n.y * o }, { x: p.b.x + p.n.x * o, y: p.b.y + p.n.y * o }, PETROLEO, 1); }
    });
    if (pl.ver.cotas !== false) pl.paredes.forEach(w => {
      const L = PLANTA.dist(w.a, w.b);
      if (L * k < 34) return;
      const m = T(PLANTA.posCota(pl, w));
      rotulo(x, br(L), m.x, m.y, '#14202E', '500 12px Ubuntu');
    });
    prims.filter(p => p.k === 'rotulo').forEach(p => { const q = T(p.p); rotulo(x, p.texto, q.x, q.y, p.cor, '500 11px Ubuntu'); });
    prims.filter(p => p.k === 'marca').forEach(p => {
      const q = T(p.p);
      x.fillStyle = AZUL; x.fillRect(q.x - 8, q.y - 8, 16, 16);
      x.fillStyle = '#fff'; x.font = '700 12px Ubuntu'; x.fillText(p.texto, q.x, q.y + 1);
    });
    prims.filter(p => p.k === 'nome').forEach(p => {
      const q = T(p.p);
      rotulo(x, p.texto, q.x, q.y - (p.sub ? 8 : 0), AZUL, '700 13px Ubuntu');
      if (p.sub) rotulo(x, p.sub, q.x, q.y + 9, CINZA, '400 12px Ubuntu');
    });
    const barra = [0.5, 1, 2, 5, 10, 20].find(v => v * k >= 60) || 50;
    x.fillStyle = AZUL; x.fillRect(14, H - 18, barra * k, 4);
    x.textAlign = 'left'; x.font = '400 12px Ubuntu'; x.fillText(`${br(barra, barra < 1 ? 1 : 0)} m`, 14 + barra * k + 6, H - 16);
    if (areaTotal) { x.textAlign = 'right'; x.font = '500 13px Ubuntu'; x.fillText(`Área desenhada: ${br(areaTotal)} m²`, W - 14, H - 16); }
    return c;
  }

  const blobDe = (canvas, tipo = 'image/png', q) => new Promise(ok => canvas.toBlob(ok, tipo, q));
  const fontes = () => Promise.all(['400 12px Ubuntu', '500 12px Ubuntu', '700 13px Ubuntu'].map(t => document.fonts.load(t))).catch(() => { });

  return { terreno, planta, blobDe, fontes };
})();
