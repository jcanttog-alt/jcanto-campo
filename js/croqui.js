'use strict';
/* Croqui à mão livre: um dedo desenha, dois dedos movem e aproximam. Unidade: pixel a 100%. */
const CROQUI = (() => {
  const d2 = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  function distSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
    return d2(px, py, ax + t * dx, ay + t * dy);
  }
  const larguraTexto = (x, i) => { x.font = '700 16px Ubuntu'; return x.measureText(i.texto).width + 10; };

  function limites(croqui, x) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    const ponto = (px, py) => { a = Math.min(a, px); b = Math.min(b, py); c = Math.max(c, px); d = Math.max(d, py); };
    croqui.itens.forEach(i => {
      if (i.t === 'traco') for (let k = 0; k < i.pts.length; k += 2) ponto(i.pts[k], i.pts[k + 1]);
      else { const w = larguraTexto(x, i) / 2; ponto(i.x - w, i.y - 12); ponto(i.x + w, i.y + 12); }
    });
    return a === Infinity ? null : { x0: a, y0: b, x1: c, y1: d };
  }

  function pintar(x, itens) {
    x.lineCap = 'round'; x.lineJoin = 'round';
    itens.forEach(i => {
      if (i.t === 'traco') {
        x.strokeStyle = i.cor; x.lineWidth = i.esp; x.beginPath();
        x.moveTo(i.pts[0], i.pts[1]);
        for (let k = 2; k < i.pts.length; k += 2) x.lineTo(i.pts[k], i.pts[k + 1]);
        if (i.pts.length === 2) x.lineTo(i.pts[0] + 0.1, i.pts[1]);
        x.stroke();
      }
    });
    itens.forEach(i => {
      if (i.t !== 'texto') return;
      const w = larguraTexto(x, i);
      x.fillStyle = 'rgba(255,255,255,.88)'; x.fillRect(i.x - w / 2, i.y - 11, w, 22);
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = i.cor; x.fillText(i.texto, i.x, i.y);
    });
  }

  /* Imagem recortada no desenho, para relatório e compartilhamento. */
  function render(croqui, max = 1400) {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    const l = limites(croqui, x) || { x0: 0, y0: 0, x1: 300, y1: 200 };
    const m = 20, w = l.x1 - l.x0 + 2 * m, h = l.y1 - l.y0 + 2 * m, k = Math.min(3, max / Math.max(w, h));
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.setTransform(k, 0, 0, k, (m - l.x0) * k, (m - l.y0) * k);
    pintar(x, croqui.itens);
    return c;
  }

  function editor(canvas, croqui, ui) {
    const ctx = canvas.getContext('2d');
    let s = 1, ox = 0, oy = 0, ferr = 'caneta', cor = '#14202E', esp = 2.5;
    const hist = [], ptr = new Map();
    let gesto = null;

    const local = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const mundo = p => ({ x: (p.x - ox) / s, y: (p.y - oy) / s });
    const arred = v => Math.round(v * 10) / 10;

    function desenhar() {
      const W = canvas.clientWidth, H = canvas.clientHeight, d = devicePixelRatio || 1;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#d5cfc4';
      const passo = 24 * s;
      if (passo > 9) for (let x = ((ox % passo) + passo) % passo; x < W; x += passo)
        for (let y = ((oy % passo) + passo) % passo; y < H; y += passo) ctx.fillRect(x, y, 1.5, 1.5);
      ctx.setTransform(d * s, 0, 0, d * s, d * ox, d * oy);
      pintar(ctx, gesto?.item ? [...croqui.itens, gesto.item] : croqui.itens);
      ui.status(croqui.itens.length ? `${croqui.itens.length} elemento(s)` : 'Folha em branco: desenhe com o dedo');
    }
    function enquadrar() {
      const W = canvas.clientWidth, H = canvas.clientHeight, l = limites(croqui, ctx);
      if (!l) { s = 1; ox = 0; oy = 0; }
      else {
        s = Math.max(0.15, Math.min((W - 30) / Math.max(l.x1 - l.x0, 1), (H - 30) / Math.max(l.y1 - l.y0, 1), 2));
        ox = W / 2 - (l.x0 + l.x1) / 2 * s; oy = H / 2 - (l.y0 + l.y1) / 2 * s;
      }
      desenhar();
    }
    function ajustar() {
      const d = devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d;
      desenhar();
    }
    function guardar() { hist.push(croqui.itens.slice()); if (hist.length > 100) hist.shift(); }
    function mudou() { desenhar(); ui.salvar(); }

    const textoEm = p => {
      for (let i = croqui.itens.length - 1; i >= 0; i--) {
        const t = croqui.itens[i];
        if (t.t === 'texto' && Math.abs(p.x - t.x) < larguraTexto(ctx, t) / 2 + 8 / s && Math.abs(p.y - t.y) < 11 + 8 / s) return i;
      }
      return -1;
    };
    function apagarEm(p) {
      const tol = 14 / s;
      const resta = croqui.itens.filter(i => {
        if (i.t === 'texto') return !(Math.abs(p.x - i.x) < larguraTexto(ctx, i) / 2 && Math.abs(p.y - i.y) < 14);
        const a = i.pts;
        if (a.length === 2) return d2(p.x, p.y, a[0], a[1]) > tol;
        for (let k = 2; k < a.length; k += 2) if (distSeg(p.x, p.y, a[k - 2], a[k - 1], a[k], a[k + 1]) < tol) return false;
        return true;
      });
      if (resta.length !== croqui.itens.length) {
        if (!gesto.guardado) { guardar(); gesto.guardado = true; }
        croqui.itens = resta; desenhar();
      }
    }
    async function editarTexto(i) {
      const t = croqui.itens[i];
      const r = await ui.perguntar('Medida ou texto', [{ n: 'v', r: 'Conteúdo', v: t.texto }], true);
      if (!r) return;
      guardar();
      if (r.apagar || !r.v.trim()) croqui.itens.splice(i, 1); else croqui.itens[i] = { ...t, texto: r.v.trim() };
      mudou();
    }
    async function novoTexto(p) {
      const r = await ui.perguntar('Medida ou texto', [{ n: 'v', r: 'Ex.: 3,45 ou Cozinha', v: '' }]);
      if (!r || !r.v.trim()) return;
      guardar(); croqui.itens.push({ t: 'texto', x: arred(p.x), y: arred(p.y), texto: r.v.trim(), cor: cor === '#14202E' ? '#243956' : cor }); mudou();
    }

    canvas.onpointerdown = e => {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ponteiro já liberado */ }
      ptr.set(e.pointerId, local(e));
      if (ptr.size > 1) { if (gesto) { gesto.item = null; gesto.zoom = true; } desenhar(); return; }
      const p = mundo(local(e));
      gesto = { ini: local(e), p0: p, andou: false, zoom: false, item: null, guardado: false };
      if (ferr === 'caneta' || ferr === 'reta') gesto.item = { t: 'traco', cor, esp, pts: [arred(p.x), arred(p.y)] };
      if (ferr === 'borracha') apagarEm(p);
    };
    canvas.onpointermove = e => {
      if (!ptr.has(e.pointerId)) return;
      const antes = [...ptr.values()];
      ptr.set(e.pointerId, local(e));
      const agora = [...ptr.values()];
      if (!gesto) return;
      if (ptr.size >= 2) {
        const c0 = { x: (antes[0].x + antes[1].x) / 2, y: (antes[0].y + antes[1].y) / 2 };
        const c1 = { x: (agora[0].x + agora[1].x) / 2, y: (agora[0].y + agora[1].y) / 2 };
        const w = mundo(c0);
        s = Math.max(0.15, Math.min(8, s * d2(agora[0].x, agora[0].y, agora[1].x, agora[1].y) / (d2(antes[0].x, antes[0].y, antes[1].x, antes[1].y) || 1)));
        ox = c1.x - w.x * s; oy = c1.y - w.y * s;
        return desenhar();
      }
      if (gesto.zoom) return;
      const q = local(e), p = mundo(q);
      if (d2(q.x, q.y, gesto.ini.x, gesto.ini.y) > 8) gesto.andou = true;
      if (ferr === 'borracha') return apagarEm(p);
      if (!gesto.item) return;
      const a = gesto.item.pts;
      if (ferr === 'reta') {
        let x = p.x, y = p.y;
        const ang = Math.abs(Math.atan2(y - a[1], x - a[0]));
        if (ang < 0.12 || ang > Math.PI - 0.12) y = a[1];
        else if (Math.abs(ang - Math.PI / 2) < 0.12) x = a[0];
        a.length = 2; a.push(arred(x), arred(y));
      } else if (d2(p.x, p.y, a[a.length - 2], a[a.length - 1]) * s > 2.5) a.push(arred(p.x), arred(p.y));
      desenhar();
    };
    canvas.onpointerup = canvas.onpointercancel = e => {
      ptr.delete(e.pointerId);
      if (ptr.size || !gesto) return;
      const g = gesto; gesto = null;
      if (g.zoom || e.type !== 'pointerup') return desenhar();
      if (!g.andou) {
        const i = textoEm(g.p0);
        if (i >= 0 && ferr !== 'borracha') { desenhar(); return editarTexto(i); }
        if (ferr === 'texto') return novoTexto(g.p0);
      }
      if (ferr === 'borracha') { if (g.guardado) ui.salvar(); return; }
      if (g.item && (ferr === 'caneta' || g.item.pts.length > 2)) { guardar(); croqui.itens.push(g.item); mudou(); }
      else desenhar();
    };
    canvas.onwheel = e => {
      e.preventDefault();
      const c = local(e), w = mundo(c);
      s = Math.max(0.15, Math.min(8, s * (e.deltaY < 0 ? 1.15 : 0.87)));
      ox = c.x - w.x * s; oy = c.y - w.y * s; desenhar();
    };
    const ro = new ResizeObserver(ajustar);
    ro.observe(canvas);
    ajustar(); enquadrar();

    return {
      ferramenta(f) { ferr = f; },
      cor(c) { cor = c; },
      espessura(v) { esp = v; },
      enquadrar,
      desfazer() { const a = hist.pop(); if (a) { croqui.itens = a; mudou(); } },
      limpar() { if (croqui.itens.length) { guardar(); croqui.itens = []; mudou(); } },
      destruir() { ro.disconnect(); },
    };
  }

  return { editor, render };
})();
