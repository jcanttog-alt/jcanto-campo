'use strict';
/* Planta baixa: geometria, desenho em canvas, editor por toque e exportação DXF. Unidade: metro. */

const PLANTA = (() => {
  const EPS = 0.005;
  const vazia = () => ({ paredes: [], aberturas: [], ambientes: [] });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mesmo = (a, b) => dist(a, b) < EPS;
  const P = p => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 });

  function projetar(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    return { q, t, d: dist(p, q) };
  }
  const dentro = (p, w) => { const r = projetar(p, w.a, w.b); return r.d < EPS && !mesmo(p, w.a) && !mesmo(p, w.b); };

  function dividirEm(pl, p) {
    const novas = [];
    pl.paredes.forEach(w => {
      if (dentro(p, w)) { novas.push({ a: P(p), b: w.b }); w.b = P(p); }
    });
    pl.paredes.push(...novas);
  }
  /* Insere uma parede quebrando-a nos encontros, para os ambientes fecharem. */
  function addParede(pl, a, b) {
    a = P(a); b = P(b);
    if (mesmo(a, b)) return;
    const nos = [a, b];
    pl.paredes.forEach(w => [w.a, w.b].forEach(v => {
      if (dentro(v, { a, b }) && !nos.some(n => mesmo(n, v))) nos.push(P(v));
    }));
    nos.sort((m, n) => dist(a, m) - dist(a, n));
    for (let i = 0; i < nos.length - 1; i++) {
      const m = nos[i], n = nos[i + 1];
      dividirEm(pl, m); dividirEm(pl, n);
      if (!pl.paredes.some(w => (mesmo(w.a, m) && mesmo(w.b, n)) || (mesmo(w.a, n) && mesmo(w.b, m))))
        pl.paredes.push({ a: P(m), b: P(n) });
    }
  }

  /* Ambientes fechados = faces do grafo de paredes. */
  function faces(pl) {
    const v = [], idx = p => { let i = v.findIndex(q => mesmo(p, q)); if (i < 0) i = v.push(p) - 1; return i; };
    const adj = [];
    pl.paredes.forEach(w => {
      const i = idx(w.a), j = idx(w.b);
      (adj[i] ||= new Set()).add(j); (adj[j] ||= new Set()).add(i);
    });
    const ord = adj.map((s, i) => [...s || []].sort((a, b) =>
      Math.atan2(v[a].y - v[i].y, v[a].x - v[i].x) - Math.atan2(v[b].y - v[i].y, v[b].x - v[i].x)));
    const visto = new Set(), out = [];
    ord.forEach((ns, i) => ns.forEach(j => {
      let u = i, w = j; const pts = [];
      while (!visto.has(u + '>' + w)) {
        visto.add(u + '>' + w); pts.push(v[u]);
        const l = ord[w], k = l.indexOf(u);
        [u, w] = [w, l[(k - 1 + l.length) % l.length]];
      }
      if (pts.length >= 3) {
        const area = areaDe(pts);
        if (area > 0.05) out.push({ pts, area });
      }
    }));
    return out;
  }
  const areaDe = pts => pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a.x * b.y - b.x * a.y; }, 0) / 2;
  const contem = (pts, p) => pts.reduce((c, a, i) => {
    const b = pts[(i + 1) % pts.length];
    return (a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x ? !c : c;
  }, false);
  const areaAmbiente = (fs, p) => {
    const c = fs.filter(f => contem(f.pts, p)).sort((a, b) => a.area - b.area)[0];
    return c ? c.area : 0;
  };

  function limites(pl) {
    const pts = pl.paredes.flatMap(w => [w.a, w.b]).concat(pl.ambientes, pl.aberturas);
    if (!pts.length) return null;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  /* Define o comprimento de uma parede "esticando" tudo que está além da ponta B. */
  function esticar(pl, i, novo) {
    const { a, b } = pl.paredes[i], L = dist(a, b);
    const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, d = novo - L, ax = a.x, ay = a.y;
    const pontos = pl.paredes.flatMap(w => [w.a, w.b]).concat(pl.aberturas, pl.ambientes);
    const mover = [...new Set(pontos)].filter(p => (p.x - ax) * ux + (p.y - ay) * uy >= L - 0.002);
    mover.forEach(p => { p.x += ux * d; p.y += uy * d; Object.assign(p, P(p)); });
  }

  const paredeProxima = (pl, p, max = 1e9) => {
    let m = null;
    pl.paredes.forEach((w, i) => { const r = projetar(p, w.a, w.b); if (r.d <= max && (!m || r.d < m.d)) m = { ...r, i, w }; });
    return m;
  };
  /* Geometria de porta/janela sobre a parede mais próxima. */
  function vao(pl, o) {
    const m = paredeProxima(pl, o, 0.5);
    if (!m) return null;
    const L = dist(m.w.a, m.w.b), ux = (m.w.b.x - m.w.a.x) / L, uy = (m.w.b.y - m.w.a.y) / L, h = o.w / 2;
    return { a: { x: m.q.x - ux * h, y: m.q.y - uy * h }, b: { x: m.q.x + ux * h, y: m.q.y + uy * h }, ux, uy };
  }

  /* Lista de primitivas em metros; o canvas, o PDF e o DXF usam a mesma. */
  function primitivas(pl) {
    const out = [], fs = faces(pl);
    pl.paredes.forEach((w, i) => out.push({ k: 'parede', a: w.a, b: w.b, i }));
    pl.aberturas.forEach((o, i) => {
      const g = vao(pl, o);
      if (!g) return;
      if (o.t === 'porta') {
        const fim = { x: g.a.x - g.uy * o.w, y: g.a.y + g.ux * o.w };
        const arco = [];
        const a0 = Math.atan2(g.uy, g.ux);
        for (let k = 0; k <= 12; k++) { const t = a0 + k / 12 * Math.PI / 2; arco.push({ x: g.a.x + Math.cos(t) * o.w, y: g.a.y + Math.sin(t) * o.w }); }
        out.push({ k: 'vao', a: g.a, b: g.b, i }, { k: 'porta', a: g.a, b: fim, arco, i });
      } else out.push({ k: 'vao', a: g.a, b: g.b, i }, { k: 'janela', a: g.a, b: g.b, n: { x: -g.uy, y: g.ux }, i });
    });
    pl.ambientes.forEach((r, i) => {
      const a = areaAmbiente(fs, r);
      out.push({ k: 'nome', p: r, texto: r.nome, sub: a ? br(a) + ' m²' : '', i });
    });
    return { prims: out, faces: fs, areaTotal: fs.reduce((s, f) => s + f.area, 0) };
  }

  function dxf(pl) {
    const { prims } = primitivas(pl), L = [];
    const g = (c, v) => L.push(c, v);
    const linha = (cam, a, b) => { g(0, 'LINE'); g(8, cam); g(10, a.x.toFixed(4)); g(20, (-a.y).toFixed(4)); g(11, b.x.toFixed(4)); g(21, (-b.y).toFixed(4)); };
    const texto = (cam, p, t, h, dy = 0) => { g(0, 'TEXT'); g(8, cam); g(10, p.x.toFixed(4)); g(20, (-p.y + dy).toFixed(4)); g(40, h); g(1, t); };
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$DWGCODEPAGE'); g(3, 'ANSI_1252'); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    prims.forEach(p => {
      if (p.k === 'parede') {
        linha('PAREDES', p.a, p.b);
        texto('COTAS', { x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 }, br(dist(p.a, p.b)), 0.12, 0.05);
      } else if (p.k === 'porta') {
        linha('PORTAS', p.a, p.b);
        p.arco.slice(1).forEach((q, i) => linha('PORTAS', p.arco[i], q));
      } else if (p.k === 'janela') linha('JANELAS', p.a, p.b);
      else if (p.k === 'nome') { texto('AMBIENTES', p.p, p.texto, 0.2); if (p.sub) texto('AMBIENTES', p.p, p.sub, 0.15, -0.3); }
    });
    g(0, 'ENDSEC'); g(0, 'EOF');
    const s = L.join('\r\n') + '\r\n';
    return Uint8Array.from(s, c => { const n = c.charCodeAt(0); return n < 256 ? n : 63; });
  }

  /* Portas e janelas acompanham a parede quando os cantos mudam de lugar. */
  const prender = pl => pl.aberturas.map(o => { const m = paredeProxima(pl, o, 0.5); return m && { o, w: m.w, t: m.t }; }).filter(Boolean);
  const soltar = presas => presas.forEach(({ o, w, t }) => Object.assign(o, P({ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t })));
  /* Nome de ambiente que ficaria de fora do seu contorno vai para o meio dele. */
  const guardarAmbientes = pl => { const fs = faces(pl); return pl.ambientes.map(r => ({ r, f: fs.filter(f => contem(f.pts, r)).sort((a, b) => a.area - b.area)[0] })).filter(x => x.f); };
  const reporAmbientes = lista => lista.forEach(({ r, f }) => {
    if (contem(f.pts, r)) return;
    const media = k => f.pts.reduce((t, p) => t + p[k], 0) / f.pts.length;
    Object.assign(r, P({ x: media('x'), y: media('y') }));
  });
  /* Refaz os encontros depois de mover cantos (divide, une e descarta paredes sem comprimento). */
  function refazer(pl) { const ws = pl.paredes; pl.paredes = []; ws.forEach(w => addParede(pl, w.a, w.b)); }

  const nosDe = segs => {
    const nos = [];
    const no = p => { let n = nos.find(n => mesmo(n.p, p)); if (!n) nos.push(n = { p: { x: p.x, y: p.y }, refs: [] }); if (!n.refs.includes(p)) n.refs.push(p); return n; };
    return { nos, segs: segs.map(([a, b]) => [no(a), no(b)]) };
  };
  /* Deixa em prumo os lados que estão a menos de "graus" da horizontal ou da vertical.
     Devolve quantos lados continuam inclinados. Pontos em "fixos" não saem do lugar. */
  function alinhar(pares, graus, fixos = new Set()) {
    const { nos, segs } = nosDe(pares), lim = Math.tan(graus * Math.PI / 180);
    let inclinados = 0;
    const grupos = { x: new Map(), y: new Map() };
    const raiz = (m, n) => { while (m.has(n)) n = m.get(n); return n; };
    const unir = (m, a, b) => { const ra = raiz(m, a), rb = raiz(m, b); if (ra !== rb) m.set(ra, rb); };
    segs.forEach(([a, b]) => {
      const dx = Math.abs(b.p.x - a.p.x), dy = Math.abs(b.p.y - a.p.y);
      if (dy <= dx * lim) unir(grupos.y, a, b);
      else if (dx <= dy * lim) unir(grupos.x, a, b);
      else inclinados++;
    });
    for (const k of ['x', 'y']) {
      const conj = new Map();
      nos.forEach(n => { const r = raiz(grupos[k], n); if (!conj.has(r)) conj.set(r, []); conj.get(r).push(n); });
      conj.forEach(l => {
        const presos = l.filter(n => n.refs.some(p => fixos.has(p))), base = presos.length ? presos : l;
        const v = base.reduce((t, n) => t + n.p[k], 0) / base.length;
        l.forEach(n => n.refs.forEach(p => { p[k] = Math.round(v * 1000) / 1000; }));
      });
    }
    return inclinados;
  }
  function esquadrar(pl, graus = 15) {
    const presas = prender(pl), amb = guardarAmbientes(pl);
    const inclinados = alinhar(pl.paredes.map(w => [w.a, w.b]), graus);
    soltar(presas); reporAmbientes(amb); refazer(pl);
    return inclinados;
  }

  /* Traço do dedo -> poucos vértices (Douglas-Peucker + junção de lados quase em linha). */
  function simplificar(pts, tol) {
    if (pts.length < 3) return pts.slice();
    let max = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = projetar(pts[i], pts[0], pts[pts.length - 1]).d; if (d > max) { max = d; idx = i; } }
    if (max <= tol) return [pts[0], pts[pts.length - 1]];
    return simplificar(pts.slice(0, idx + 1), tol).slice(0, -1).concat(simplificar(pts.slice(idx), tol));
  }
  function contornoDoTraco(traco, tol) {
    let v = simplificar(traco, tol);
    const fechado = v.length > 3 && dist(v[0], v[v.length - 1]) < tol * 2.5;
    if (fechado) v.pop();
    for (let mudou = true; mudou;) {
      mudou = false;
      for (let i = fechado ? 0 : 1; i < (fechado ? v.length : v.length - 1) && v.length > (fechado ? 3 : 2); i++) {
        const a = v[(i - 1 + v.length) % v.length], b = v[i], c = v[(i + 1) % v.length];
        let giro = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
        if (giro > Math.PI) giro = 2 * Math.PI - giro;
        if (giro < 0.38 || dist(a, b) < tol * 1.2) { v.splice(i, 1); mudou = true; break; }
      }
    }
    return { v: v.map(p => ({ x: p.x, y: p.y })), fechado };
  }

  /* ---------- editor por toque ---------- */
  function editor(canvas, pl, ui) {
    const ctx = canvas.getContext('2d');
    let s = 60, ox = 0, oy = 0, modo = 'mover', ultimo = null, inicio = null, sel = null;
    const hist = [], ptr = new Map();
    let gesto = null, rotulos = [], guias = [];

    const tela = p => ({ x: p.x * s + ox, y: p.y * s + oy });
    const mundo = p => ({ x: (p.x - ox) / s, y: (p.y - oy) / s });

    function enquadrar() {
      const l = limites(pl), W = canvas.clientWidth, H = canvas.clientHeight;
      if (!l) { s = Math.min(W, H) / 8; ox = W / 2 - 3 * s; oy = H / 2 - 3 * s; }
      else {
        s = Math.max(8, Math.min((W - 70) / Math.max(l.x1 - l.x0, 1), (H - 90) / Math.max(l.y1 - l.y0, 1), 140));
        ox = W / 2 - (l.x0 + l.x1) / 2 * s; oy = H / 2 - (l.y0 + l.y1) / 2 * s;
      }
      desenhar();
    }
    function ajustarTamanho() {
      const d = devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      desenhar();
    }
    function seg(a, b, cor, lw) {
      const p = tela(a), q = tela(b);
      ctx.strokeStyle = cor; ctx.lineWidth = lw; ctx.lineCap = 'square';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    function rotulo(txt, x, y, cor, fonte) {
      ctx.font = fonte; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const w = ctx.measureText(txt).width + 6;
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(x - w / 2, y - 8, w, 16);
      ctx.fillStyle = cor; ctx.fillText(txt, x, y);
    }
    function desenhar() {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      const passo = s >= 30 ? 0.5 : s >= 12 ? 1 : 5;
      ctx.lineWidth = 1;
      for (const eixo of [0, 1]) {
        const o = eixo ? oy : ox, fim = eixo ? H : W;
        for (let k = Math.ceil(-o / s / passo); k * passo * s + o < fim; k++) {
          const c = k * passo * s + o;
          ctx.strokeStyle = Number.isInteger(k * passo) ? '#e3ded6' : '#f2efea';
          ctx.beginPath();
          if (eixo) { ctx.moveTo(0, c); ctx.lineTo(W, c); } else { ctx.moveTo(c, 0); ctx.lineTo(c, H); }
          ctx.stroke();
        }
      }
      const { prims, areaTotal } = primitivas(pl);
      const esp = Math.max(3, Math.min(0.15 * s, 14));
      prims.forEach(p => {
        const marcado = sel && sel.tipo === (p.k === 'parede' ? 'parede' : p.k === 'nome' ? 'nome' : 'abertura') && sel.i === p.i;
        if (p.k === 'parede') seg(p.a, p.b, marcado ? '#EE7828' : '#243956', esp);
        else if (p.k === 'vao') seg(p.a, p.b, '#fff', esp + 1);
        else if (p.k === 'porta') {
          const cor = marcado ? '#EE7828' : '#4C6971';
          seg(p.a, p.b, cor, 2);
          p.arco.slice(1).forEach((q, i) => seg(p.arco[i], q, cor, 1));
        } else if (p.k === 'janela') {
          const cor = marcado ? '#EE7828' : '#4C6971', d = esp / 2 / s;
          for (const k of [-1, 0, 1]) seg({ x: p.a.x + p.n.x * d * k, y: p.a.y + p.n.y * d * k }, { x: p.b.x + p.n.x * d * k, y: p.b.y + p.n.y * d * k }, cor, 1.5);
        }
      });
      rotulos = [];
      pl.paredes.forEach((w, i) => {
        const L = dist(w.a, w.b);
        if (L * s < 34) return;
        const m = tela({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 });
        rotulo(br(L), m.x, m.y, sel?.tipo === 'parede' && sel.i === i ? '#C85F16' : '#14202E', '500 12px Ubuntu');
        rotulos.push({ i, x: m.x, y: m.y, w: ctx.measureText(br(L)).width + 16 });
      });
      prims.filter(p => p.k === 'nome').forEach(p => {
        const q = tela(p.p);
        rotulo(p.texto, q.x, q.y - (p.sub ? 8 : 0), sel && sel.tipo === 'nome' && sel.i === p.i ? '#C85F16' : '#243956', '700 13px Ubuntu');
        if (p.sub) rotulo(p.sub, q.x, q.y + 9, '#5B6B7C', '400 12px Ubuntu');
      });
      if (modo === 'arrastar') pl.paredes.forEach(w => [w.a, w.b].forEach(p => {
        const q = tela(p);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#EE7828'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, 7); ctx.fill(); ctx.stroke();
      }));
      if (guias.length) {
        ctx.setLineDash([6, 5]);
        guias.forEach(([a, b]) => seg(a, b, '#EE7828', 1));
        ctx.setLineDash([]);
      }
      if (gesto?.canto) {
        const c = gesto.canto, o = tela(c);
        const viz = pl.paredes.flatMap(w => mesmo(w.a, c) ? [w.b] : mesmo(w.b, c) ? [w.a] : [])
          .map(p => Math.atan2(p.y - c.y, p.x - c.x)).sort((a, b) => a - b);
        viz.forEach((a, k) => {
          if (viz.length < 2 || (viz.length === 2 && k)) return;
          let d = (viz[(k + 1) % viz.length] - a + 2 * Math.PI) % (2 * Math.PI), meio = a + d / 2;
          if (d > Math.PI) { d = 2 * Math.PI - d; meio += Math.PI; }
          rotulo(br(d * 180 / Math.PI, 0) + '°', o.x + Math.cos(meio) * 30, o.y + Math.sin(meio) * 30, '#C85F16', '700 13px Ubuntu');
        });
      }
      if (gesto?.traco?.length > 1) gesto.traco.slice(1).forEach((q, i) => seg(gesto.traco[i], q, '#EE7828', 3));
      if (ultimo) { const q = tela(ultimo); ctx.fillStyle = '#EE7828'; ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, 7); ctx.fill(); }
      ui.status(areaTotal ? `Área desenhada: ${br(areaTotal)} m²` : pl.paredes.length ? 'Feche o contorno para calcular a área' : 'Planta vazia');
    }

    function guardar() { hist.push(JSON.stringify(pl)); if (hist.length > 60) hist.shift(); }
    function mudou() { desenhar(); ui.salvar(); }

    function encaixar(p) {
      const tol = 18 / s;
      let v = null;
      pl.paredes.forEach(w => [w.a, w.b].forEach(q => { if (dist(p, q) < tol && (!v || dist(p, q) < dist(p, v))) v = q; }));
      if (v) return P(v);
      const m = paredeProxima(pl, p, tol);
      if (m) return P(m.q);
      let q = p;
      if (ultimo && modo === 'parede') {
        const L = dist(ultimo, p), ang = Math.atan2(p.y - ultimo.y, p.x - ultimo.x);
        const alvo = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
        if (Math.abs(ang - alvo) < 9 * Math.PI / 180) {
          const l = Math.round(L / 0.05) * 0.05;
          return P({ x: ultimo.x + Math.cos(alvo) * l, y: ultimo.y + Math.sin(alvo) * l });
        }
      }
      return P({ x: Math.round(q.x / 0.05) * 0.05, y: Math.round(q.y / 0.05) * 0.05 });
    }

    async function toque(t) {
      const p = mundo(t);
      if (modo === 'mover' || modo === 'arrastar' || modo === 'mao') {
        const r = rotulos.find(r => Math.abs(t.x - r.x) <= Math.max(r.w / 2, 22) && Math.abs(t.y - r.y) <= 18);
        if (r) { sel = { tipo: 'parede', i: r.i }; desenhar(); return editarSelecao(); }
        if (modo === 'mao') return;
      }
      if (modo === 'parede') {
        const q = encaixar(p);
        if (!ultimo) { ultimo = inicio = q; }
        else if (mesmo(q, ultimo)) { ultimo = inicio = null; }
        else {
          const fecha = mesmo(q, inicio) || pl.paredes.some(w => projetar(q, w.a, w.b).d < EPS);
          guardar(); addParede(pl, ultimo, q);
          ultimo = fecha ? null : q;
          mudou();
        }
        desenhar();
      } else if (modo === 'retangulo') {
        const q = encaixar(p);
        const r = await ui.perguntar('Novo ambiente', [
          { n: 'nome', r: 'Nome do ambiente', v: '' },
          { n: 'l', r: 'Largura (m)', v: '', modo: 'decimal' },
          { n: 'c', r: 'Comprimento (m)', v: '', modo: 'decimal' }]);
        if (!r) return;
        const l = num(r.l), c = num(r.c);
        if (!(l > 0 && c > 0)) return ui.avisar('Informe largura e comprimento maiores que zero.');
        guardar();
        const a = q, b = { x: q.x + l, y: q.y }, d = { x: q.x + l, y: q.y + c }, e = { x: q.x, y: q.y + c };
        addParede(pl, a, b); addParede(pl, b, d); addParede(pl, d, e); addParede(pl, e, a);
        if (r.nome.trim()) pl.ambientes.push({ x: q.x + l / 2, y: q.y + c / 2, nome: r.nome.trim() });
        mudou(); enquadrar();
      } else if (modo === 'porta' || modo === 'janela') {
        const m = paredeProxima(pl, p, 28 / s);
        if (!m) return ui.avisar('Toque sobre uma parede.');
        guardar();
        pl.aberturas.push({ t: modo, ...P(m.q), w: modo === 'porta' ? 0.8 : 1.2 });
        sel = { tipo: 'abertura', i: pl.aberturas.length - 1 };
        mudou(); editarSelecao();
      } else if (modo === 'nome') {
        const r = await ui.perguntar('Nome do ambiente', [{ n: 'nome', r: 'Ex.: Sala, Quarto 1', v: '' }]);
        if (!r || !r.nome.trim()) return;
        guardar(); pl.ambientes.push({ ...P(p), nome: r.nome.trim() }); mudou();
      } else {
        sel = null;
        const tol = 22 / s;
        const n = pl.ambientes.findIndex(a => dist(a, p) < tol * 1.4);
        const a = pl.aberturas.findIndex(o => dist(o, p) < Math.max(tol, o.w / 2));
        const m = paredeProxima(pl, p, tol);
        if (n >= 0) sel = { tipo: 'nome', i: n };
        else if (a >= 0) sel = { tipo: 'abertura', i: a };
        else if (m) sel = { tipo: 'parede', i: m.i };
        desenhar();
        if (sel) editarSelecao();
      }
    }

    async function editarSelecao() {
      const { tipo, i } = sel;
      let r;
      if (tipo === 'parede') {
        r = await ui.perguntar('Parede', [{ n: 'v', r: 'Comprimento medido (m)', v: br(dist(pl.paredes[i].a, pl.paredes[i].b)), modo: 'decimal' }], true);
        if (r && !r.apagar) {
          const v = num(r.v);
          if (v > 0) { guardar(); esticar(pl, i, v); mudou(); }
        } else if (r) { guardar(); pl.paredes.splice(i, 1); mudou(); }
      } else if (tipo === 'abertura') {
        const o = pl.aberturas[i];
        r = await ui.perguntar(o.t === 'porta' ? 'Porta' : 'Janela', [{ n: 'v', r: 'Largura (m)', v: br(o.w), modo: 'decimal' }], true);
        if (r && !r.apagar) { const v = num(r.v); if (v > 0) { guardar(); o.w = v; mudou(); } }
        else if (r) { guardar(); pl.aberturas.splice(i, 1); mudou(); }
      } else {
        r = await ui.perguntar('Ambiente', [{ n: 'v', r: 'Nome', v: pl.ambientes[i].nome }], true);
        if (r && !r.apagar) { if (r.v.trim()) { guardar(); pl.ambientes[i].nome = r.v.trim(); mudou(); } }
        else if (r) { guardar(); pl.ambientes.splice(i, 1); mudou(); }
      }
      sel = null; desenhar();
    }

    const local = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const vertices = () => pl.paredes.flatMap(w => [w.a, w.b]);
    function pegar(p) {
      let canto = null;
      vertices().forEach(v => { if (dist(p, v) < 24 / s && (!canto || dist(p, v) < dist(p, canto))) canto = v; });
      let alvos;
      if (canto) alvos = [P(canto)];
      else {
        const m = paredeProxima(pl, p, 16 / s);
        if (!m) return null;
        alvos = [P(m.w.a), P(m.w.b)];
      }
      const refs = [...new Set(vertices())].filter(v => alvos.some(a => mesmo(a, v)));
      return { canto: canto && refs[0], refs: refs.map(r => ({ r, x: r.x, y: r.y })), ini: p, presas: prender(pl), amb: guardarAmbientes(pl), antes: JSON.stringify(pl) };
    }
    function arrastar(a, p) {
      let dx = p.x - a.ini.x, dy = p.y - a.ini.y;
      const movidos = new Set(a.refs.map(m => m.r)), parados = vertices().filter(v => !movidos.has(v)), tol = 12 / s;
      guias = [];
      // encosta num canto existente
      let junto = null;
      a.refs.forEach(m => parados.forEach(v => {
        const d = Math.hypot(m.x + dx - v.x, m.y + dy - v.y);
        if (d < 14 / s && (!junto || d < junto.d)) junto = { d, dx: v.x - m.x, dy: v.y - m.y };
      }));
      if (junto) ({ dx, dy } = junto);
      else {
        // alinha na horizontal/vertical com os outros cantos
        const ajuste = (k, d) => {
          let melhor = null;
          a.refs.forEach(m => parados.forEach(v => {
            const e = v[k] - (m[k] + d);
            if (Math.abs(e) < tol && (!melhor || Math.abs(e) < Math.abs(melhor.e))) melhor = { e, v, m };
          }));
          return melhor;
        };
        const ax = ajuste('x', dx), ay = ajuste('y', dy);
        if (ax) dx += ax.e; else dx = Math.round(dx * 100) / 100;
        if (ay) dy += ay.e; else dy = Math.round(dy * 100) / 100;
        for (const g of [ax, ay]) if (g) guias.push([{ x: g.v.x, y: g.v.y }, { x: g.m.x + dx, y: g.m.y + dy }]);
      }
      a.refs.forEach(m => { m.r.x = Math.round((m.x + dx) * 1000) / 1000; m.r.y = Math.round((m.y + dy) * 1000) / 1000; });
      soltar(a.presas);
    }
    function concluirArrasto(a) {
      guias = [];
      hist.push(a.antes); if (hist.length > 60) hist.shift();
      reporAmbientes(a.amb); refazer(pl); mudou();
    }
    function cancelarArrasto(a) {
      a.refs.forEach(m => { m.r.x = m.x; m.r.y = m.y; });
      guias = []; soltar(a.presas);
    }
    function concluirTraco(traco) {
      const { v, fechado } = contornoDoTraco(traco, 16 / s);
      if (v.length < 2 || (v.length === 2 && dist(v[0], v[1]) * s < 30)) return desenhar();
      // pontas encostam no que já existe
      const fixos = new Set();
      v.forEach(p => {
        let q = null;
        vertices().forEach(c => { if (dist(p, c) < 20 / s && (!q || dist(p, c) < dist(p, q))) q = c; });
        q ||= paredeProxima(pl, p, 16 / s)?.q;
        if (q) { Object.assign(p, P(q)); fixos.add(p); }
      });
      const lados = v.slice(1).map((p, i) => [v[i], p]);
      if (fechado) lados.push([v[v.length - 1], v[0]]);
      alinhar(lados, 18, fixos);
      v.forEach(p => { if (!fixos.has(p)) { p.x = Math.round(p.x / 0.05) * 0.05; p.y = Math.round(p.y / 0.05) * 0.05; } });
      guardar();
      lados.forEach(([a, b]) => addParede(pl, a, b));
      mudou();
    }

    canvas.onpointerdown = e => {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ponteiro já liberado */ }
      ptr.set(e.pointerId, local(e));
      if (ptr.size === 1) {
        gesto = { ini: local(e), ant: local(e), andou: false };
        if (modo === 'arrastar') gesto.pego = pegar(mundo(gesto.ini));
        if (modo === 'mao') gesto.traco = [mundo(gesto.ini)];
      } else if (gesto) {
        // segundo dedo: é zoom, então desfaz o arrasto ou o traço começado
        if (gesto.pego && gesto.andou) cancelarArrasto(gesto.pego);
        gesto.pego = gesto.canto = gesto.traco = null;
        gesto.andou = true;
        desenhar();
      }
    };
    canvas.onpointermove = e => {
      if (!ptr.has(e.pointerId)) return;
      const antes = [...ptr.values()];
      ptr.set(e.pointerId, local(e));
      const agora = [...ptr.values()];
      if (ptr.size === 2) {
        const c0 = { x: (antes[0].x + antes[1].x) / 2, y: (antes[0].y + antes[1].y) / 2 };
        const c1 = { x: (agora[0].x + agora[1].x) / 2, y: (agora[0].y + agora[1].y) / 2 };
        const w = mundo(c0);
        s = Math.max(5, Math.min(400, s * dist(agora[0], agora[1]) / (dist(antes[0], antes[1]) || 1)));
        ox = c1.x - w.x * s; oy = c1.y - w.y * s;
        desenhar();
      } else if (gesto) {
        const q = local(e);
        if (dist(q, gesto.ini) > 12) gesto.andou = true;
        if (gesto.andou) {
          if (gesto.pego) { arrastar(gesto.pego, mundo(q)); gesto.canto = gesto.pego.canto; }
          else if (gesto.traco) gesto.traco.push(mundo(q));
          else { ox += q.x - gesto.ant.x; oy += q.y - gesto.ant.y; }
          desenhar();
        }
        gesto.ant = q;
      }
    };
    canvas.onpointerup = canvas.onpointercancel = e => {
      ptr.delete(e.pointerId);
      if (!ptr.size && gesto) {
        const g = gesto; gesto = null;
        if (g.andou && g.pego) concluirArrasto(g.pego);
        else if (g.andou && g.traco) concluirTraco(g.traco);
        else if (!g.andou && e.type === 'pointerup') toque(g.ini);
        else desenhar();
      }
    };
    canvas.onwheel = e => {
      e.preventDefault();
      const c = local(e), w = mundo(c);
      s = Math.max(5, Math.min(400, s * (e.deltaY < 0 ? 1.15 : 0.87)));
      ox = c.x - w.x * s; oy = c.y - w.y * s; desenhar();
    };
    const ro = new ResizeObserver(ajustarTamanho);
    ro.observe(canvas);
    ajustarTamanho(); enquadrar();

    return {
      modo(m) { modo = m; ultimo = inicio = null; sel = null; guias = []; desenhar(); },
      enquadrar,
      esquadrar() {
        if (!pl.paredes.length) return ui.avisar('Desenhe as paredes primeiro.');
        guardar();
        const n = esquadrar(pl);
        mudou();
        ui.avisar(n ? `Paredes alinhadas. ${n} continuam inclinadas (mais de 15°): arraste os cantos se precisar.` : 'Paredes alinhadas em ângulo reto.');
      },
      desfazer() {
        const a = hist.pop();
        if (!a) return;
        const v = JSON.parse(a);
        pl.paredes = v.paredes; pl.aberturas = v.aberturas; pl.ambientes = v.ambientes;
        ultimo = inicio = null; sel = null; mudou();
      },
      /* Acrescenta um contorno medido em AR, ao lado do que já existe. */
      addContorno(pts, nome) {
        guardar();
        const l = limites(pl);
        const mx = Math.min(...pts.map(p => p.x)), my = Math.min(...pts.map(p => p.y));
        const dx = (l ? l.x1 + 1 : 0) - mx, dy = (l ? l.y0 : 0) - my;
        const q = pts.map(p => P({ x: p.x + dx, y: p.y + dy }));
        q.forEach((a, i) => addParede(pl, a, q[(i + 1) % q.length]));
        if (nome) {
          const media = k => q.reduce((t, p) => t + p[k], 0) / q.length;
          pl.ambientes.push({ ...P({ x: media('x'), y: media('y') }), nome });
        }
        mudou(); enquadrar();
      },
      destruir() { ro.disconnect(); },
    };
  }

  /* Gira o contorno para a primeira parede ficar horizontal e, se pedido, força ângulos retos. */
  function regularizar(pts, esquadro) {
    const a = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
    const c = Math.cos(-a), s = Math.sin(-a);
    const q = pts.map(p => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
    if (!esquadro || q.length < 4) return q;
    const n = q.length;
    const horiz = q.map((p, i) => { const r = q[(i + 1) % n]; return Math.abs(r.x - p.x) >= Math.abs(r.y - p.y); });
    if (n % 2 || horiz.some((h, i) => h === horiz[(i + 1) % n])) return q;
    const out = q.map(p => ({ ...p }));
    horiz.forEach((h, i) => {
      const j = (i + 1) % n, k = h ? 'y' : 'x', m = (q[i][k] + q[j][k]) / 2;
      out[i][k] = out[j][k] = m;
    });
    return out;
  }

  return { vazia, editor, primitivas, limites, dxf, regularizar, addParede, faces, esticar, dist, esquadrar, contornoDoTraco };
})();
