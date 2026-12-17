'use strict';
/* Planta baixa: geometria, desenho em canvas, editor por toque e exportação DXF. Unidade: metro. */

const PLANTA = (() => {
  const EPS = 0.005, ESP = 0.15; // ESP = espessura de parede usada para encostar as peças
  const LISTAS = ['paredes', 'aberturas', 'ambientes', 'moveis', 'linhas', 'notas'];
  /* Plantas de versões anteriores não têm todas as listas. */
  const completar = pl => { LISTAS.forEach(k => pl[k] ||= []); pl.ver ||= {}; return pl; };
  const vazia = () => completar({});
  /* Tudo que tem posição e acompanha a planta quando uma cota é alterada. */
  const soltos = pl => pl.aberturas.concat(pl.ambientes, pl.moveis, pl.notas, pl.linhas.flatMap(l => [l.a, l.b]));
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
    completar(pl);
    const pts = pl.paredes.flatMap(w => [w.a, w.b]).concat(pl.ambientes, pl.aberturas, pl.notas, pl.linhas.flatMap(l => [l.a, l.b]),
      pl.moveis.flatMap(m => MOBILIA.tracos(m).flat()),
      // a folha aberta pode sair para fora das paredes: entra no enquadramento da tela e do relatório
      pl.aberturas.filter(o => o.t === 'porta' && !desliza(o)).flatMap(o => {
        const g = vao(pl, o);
        if (!g) return [];
        const { H, t, n } = folha(o, g);
        return [0, 1, 2, 3, 4, 5, 6].map(k => soma(H, [t, Math.cos(k * Math.PI / 12) * o.w], [n, Math.sin(k * Math.PI / 12) * o.w]));
      }));
    if (!pts.length) return null;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  /* Define o comprimento de uma parede "esticando" tudo que está além da ponta B. */
  function esticar(pl, i, novo) {
    const { a, b } = pl.paredes[i], L = dist(a, b);
    const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, d = novo - L, ax = a.x, ay = a.y;
    const pontos = pl.paredes.flatMap(w => [w.a, w.b]).concat(soltos(completar(pl)));
    const alem = p => (p.x - ax) * ux + (p.y - ay) * uy;
    const encostadas = new Set(pl.moveis.filter(m => Math.max(...MOBILIA.tracos(m).flat().map(alem)) >= L - ESP / 2 - 0.05));
    const mover = [...new Set(pontos)].filter(p => alem(p) >= L - 0.002 || encostadas.has(p));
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

  const MODELOS = {
    porta: ['De abrir', 'De correr', 'Pivotante', 'Sanfonada', 'Porta-balcão', 'Portão'],
    janela: ['De correr', 'De abrir', 'Basculante', 'Maxim-ar', 'Guilhotina', 'Fixa', 'Veneziana'],
  };
  const MATERIAIS = {
    porta: ['Madeira maciça', 'Madeira semioca', 'MDF', 'Alumínio', 'Ferro / metalon', 'Vidro temperado', 'Alumínio e vidro', 'PVC', 'Outro'],
    janela: ['Alumínio e vidro', 'Madeira', 'Madeira e vidro', 'Vidro temperado', 'Ferro e vidro', 'PVC', 'Outro'],
  };
  const NOMES_ABERTURA = { porta: 'Porta', janela: 'Janela', vao: 'Vão livre' };
  const desliza = o => o.modelo === 'De correr' || o.modelo === 'Porta-balcão';

  /* Esquadrias iguais dividem o mesmo código (P1, J1...), como num quadro de esquadrias. */
  function esquadrias(pl) {
    const grupos = [], cod = [], n = { porta: 0, janela: 0, vao: 0 };
    pl.aberturas.forEach((o, i) => {
      const chave = JSON.stringify([o.t, o.w, o.h, o.peitoril, o.modelo, o.material, o.estado, o.obs]);
      let g = grupos.find(g => g.chave === chave);
      if (!g) grupos.push(g = { chave, o, codigo: { porta: 'P', janela: 'J', vao: 'V' }[o.t] + ++n[o.t], qtd: 0 });
      g.qtd++; cod[i] = g.codigo;
    });
    return { grupos, cod };
  }

  /* Folha, dobradiça e sentido de uma porta. lado e dob são relativos à parede, então giram junto com ela. */
  function folha(o, g) {
    const lado = o.lado || 1, H = o.dob ? g.b : g.a, s = o.dob ? -1 : 1;
    return { H, t: { x: g.ux * s, y: g.uy * s }, n: { x: -g.uy * lado, y: g.ux * lado } };
  }
  const soma = (p, ...v) => v.reduce((r, [d, k]) => ({ x: r.x + d.x * k, y: r.y + d.y * k }), { x: p.x, y: p.y });

  /* Corta uma linha em traços, para sair tracejada igual na tela, no PDF, no Word e no DXF. */
  function tracejar(a, b, traco = 0.16, vazio = 0.1) {
    const L = dist(a, b), out = [];
    if (!L) return out;
    const em = d => ({ x: a.x + (b.x - a.x) * d / L, y: a.y + (b.y - a.y) * d / L });
    for (let d = 0; d < L; d += traco + vazio) out.push([em(d), em(Math.min(d + traco, L))]);
    return out;
  }

  /* A medida da parede sai do meio quando há porta ou janela ali, para as duas poderem ser tocadas. */
  function posCota(pl, w) {
    const em = t => ({ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t });
    const livre = p => !pl.aberturas.some(o => projetar(o, w.a, w.b).d < 0.1 && dist(o, p) < o.w / 2 + 0.3);
    return [0.5, 0.22, 0.78, 0.1, 0.9].map(em).find(livre) || em(0.5);
  }

  /* Lista de primitivas em metros; a tela, o PDF, o Word e o DXF usam a mesma. */
  function primitivas(pl) {
    completar(pl);
    const out = [], fs = faces(pl), ver = pl.ver, { cod } = esquadrias(pl);
    const traco = (camada, pts, cor, lw, ref) => out.push({ k: 'traco', camada, pts, cor, lw, ref });
    const rotulo = (camada, p, texto, cor, ref) => out.push({ k: 'rotulo', camada, p, texto, cor, ref });
    pl.paredes.forEach((w, i) => out.push({ k: 'parede', a: w.a, b: w.b, i }));
    pl.aberturas.forEach((o, i) => {
      const g = vao(pl, o);
      if (!g) return;
      const ref = { tipo: 'abertura', i }, u = { x: g.ux, y: g.uy }, nn = { x: -g.uy, y: g.ux };
      out.push({ k: 'vao', a: g.a, b: g.b, i });
      if (o.t === 'janela') out.push({ k: 'janela', a: g.a, b: g.b, n: nn, i });
      else if (o.t === 'vao') [g.a, g.b].forEach(p => traco('PORTAS', [soma(p, [nn, 0.09]), soma(p, [nn, -0.09])], '#4C6971', 1.5, ref));
      else {
        const { H, t, n } = folha(o, g), w = o.w;
        if (desliza(o)) {
          const meio = soma(g.a, [u, w / 2]);
          traco('PORTAS', [soma(g.a, [n, 0.02]), soma(meio, [u, 0.05], [n, 0.02])], '#4C6971', 2, ref);
          traco('PORTAS', [soma(meio, [u, -0.05], [n, 0.07]), soma(g.b, [n, 0.07])], '#4C6971', 2, ref);
        } else if (o.modelo === 'Sanfonada') {
          traco('PORTAS', [0, 1, 2, 3, 4].map(k => soma(H, [t, w * k / 8], [n, k % 2 ? 0.18 : 0])), '#4C6971', 2, ref);
        } else {
          traco('PORTAS', [H, soma(H, [n, w])], '#4C6971', 2, ref);
          traco('PORTAS', Array.from({ length: 13 }, (_, k) => { const a = k / 12 * Math.PI / 2; return soma(H, [t, Math.cos(a) * w], [n, Math.sin(a) * w]); }), '#4C6971', 1, ref);
        }
      }
      if (ver.codigos !== false) {
        const lado = o.t === 'porta' ? -(o.lado || 1) : -1;
        rotulo('ESQUADRIAS', soma(o, [nn, 0.27 * lado]), cod[i], '#4C6971', ref);
      }
    });
    pl.moveis.forEach((m, i) => {
      const c = MOBILIA.de(m.t), ref = { tipo: 'movel', i };
      if (ver[c.ponto ? 'pontos' : 'moveis'] === false) return;
      const cor = c.ponto ? '#4C6971' : '#EE7828';
      MOBILIA.tracos(m).forEach(l => traco(c.ponto ? 'INSTALACOES' : 'MOVEIS', l, cor, 1.4, ref));
      if (c.sigla) rotulo('INSTALACOES', m, c.sigla, cor, ref);
      else if (m.nome) rotulo('MOVEIS', m, m.nome, '#C85F16', ref);
    });
    if (ver.linhas !== false) pl.linhas.forEach((l, i) => {
      const ref = { tipo: 'linha', i };
      tracejar(l.a, l.b).forEach(p => traco('AUXILIAR', p, '#5B6B7C', 1.2, ref));
      rotulo('AUXILIAR', { x: l.a.x + (l.b.x - l.a.x) * 0.3, y: l.a.y + (l.b.y - l.a.y) * 0.3 }, br(dist(l.a, l.b)) + (l.nota ? ' · ' + l.nota : ''), '#5B6B7C', ref);
    });
    if (ver.notas !== false) pl.notas.forEach((n, i) => out.push({ k: 'marca', p: n, texto: String(i + 1), i }));
    pl.ambientes.forEach((r, i) => {
      const a = areaAmbiente(fs, r);
      out.push({ k: 'nome', p: r, texto: r.nome, sub: a ? br(a) + ' m²' : '', i });
    });
    return { prims: out, faces: fs, areaTotal: fs.reduce((s, f) => s + f.area, 0) };
  }

  /* Tabelas que acompanham a planta no relatório: [{ titulo, colunas: [[nome, fração]], linhas }] */
  function quadros(pl) {
    completar(pl);
    const fs = faces(pl), out = [], m = v => v || v === 0 ? br(v) : '—', t = v => v || '—';
    const onde = p => {
      const f = fs.filter(f => contem(f.pts, p)).sort((a, b) => a.area - b.area)[0];
      return f && pl.ambientes.find(r => contem(f.pts, r))?.nome || '—';
    };
    const agrupar = linhas => {
      const g = new Map();
      linhas.forEach(l => { const k = JSON.stringify(l); g.set(k, (g.get(k) || 0) + 1); });
      return [...g].map(([k, n]) => [...JSON.parse(k), String(n)]);
    };
    const novo = (titulo, colunas, linhas) => linhas.length && out.push({ titulo, colunas, linhas });
    novo('Quadro de esquadrias', [['Cód.', 0.07], ['Item', 0.1], ['Larg. × alt. (m)', 0.15], ['Peitoril', 0.09], ['Tipo', 0.13], ['Material', 0.17], ['Estado', 0.08], ['Anotações', 0.15], ['Qtd.', 0.06]],
      esquadrias(pl).grupos.map(({ o, codigo, qtd }) => [codigo, NOMES_ABERTURA[o.t], `${m(o.w)} × ${m(o.h)}`, o.t === 'janela' ? m(o.peitoril) : '—', t(o.modelo), t(o.material), t(o.estado), t(o.obs), String(qtd)]));
    novo('Quadro de ambientes', [['Ambiente', 0.17], ['Área (m²)', 0.1], ['Pé-direito', 0.11], ['Piso', 0.14], ['Paredes', 0.16], ['Teto', 0.14], ['Anotações', 0.18]],
      pl.ambientes.map(r => [r.nome, m(areaAmbiente(fs, r) || null), m(r.pd), t(r.piso), t(r.parede), t(r.teto), t(r.obs)]));
    novo('Mobiliário', [['Peça', 0.3], ['Ambiente', 0.22], ['Larg. × prof. (m)', 0.18], ['Anotações', 0.22], ['Qtd.', 0.08]],
      agrupar(pl.moveis.filter(x => !MOBILIA.de(x.t).ponto).map(x => [x.nome || MOBILIA.de(x.t).nome, onde(x), `${m(x.w)} × ${m(x.d)}`, t(x.obs)])));
    novo('Pontos de instalação', [['Ponto', 0.28], ['Ambiente', 0.22], ['Altura do piso (m)', 0.18], ['Anotações', 0.24], ['Qtd.', 0.08]],
      agrupar(pl.moveis.filter(x => MOBILIA.de(x.t).ponto).map(x => [x.nome || MOBILIA.de(x.t).nome, onde(x), m(x.alt), t(x.obs)])));
    novo('Notas da planta', [['Nº', 0.07], ['Ambiente', 0.2], ['Anotação', 0.73]], pl.notas.map((n, i) => [String(i + 1), onde(n), n.texto]));
    return out;
  }

  function dxf(pl) {
    const { prims } = primitivas(pl), L = [];
    const COR = { MOVEIS: 30, INSTALACOES: 4, AUXILIAR: 8, ESQUADRIAS: 4, NOTAS: 5 };
    const g = (c, v) => L.push(c, v);
    const cam_ = cam => { g(8, cam); if (COR[cam]) g(62, COR[cam]); };
    const linha = (cam, a, b) => { g(0, 'LINE'); cam_(cam); g(10, a.x.toFixed(4)); g(20, (-a.y).toFixed(4)); g(11, b.x.toFixed(4)); g(21, (-b.y).toFixed(4)); };
    const texto = (cam, p, t, h, dy = 0) => { g(0, 'TEXT'); cam_(cam); g(10, p.x.toFixed(4)); g(20, (-p.y + dy).toFixed(4)); g(40, h); g(1, String(t).replace(/[\r\n]+/g, ' ')); };
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$DWGCODEPAGE'); g(3, 'ANSI_1252'); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    prims.forEach(p => {
      if (p.k === 'parede') {
        linha('PAREDES', p.a, p.b);
        texto('COTAS', posCota(pl, p), br(dist(p.a, p.b)), 0.12, 0.05);
      } else if (p.k === 'traco') p.pts.slice(1).forEach((q, i) => linha(p.camada, p.pts[i], q));
      else if (p.k === 'rotulo') texto(p.camada, p.p, p.texto, 0.11);
      else if (p.k === 'marca') texto('NOTAS', p.p, `(${p.texto}) ${pl.notas[p.i].texto}`, 0.12);
      else if (p.k === 'janela') linha('JANELAS', p.a, p.b);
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
    completar(pl);
    const ctx = canvas.getContext('2d');
    const AZUL_SEL = '#1A73E8';
    let s = 60, ox = 0, oy = 0, modo = 'mover', ultimo = null, inicio = null, sel = null, peca = null;
    const hist = [], ptr = new Map();
    let gesto = null, rotulos = [], guias = [];
    // decalque: foto do croqui em papel, só na tela (não entra em relatório, imagem nem DXF)
    let foto = null, calib = [];
    const fundoVisivel = () => !!(foto && pl.fundo && pl.fundo.ver !== false);
    /* Enquadra a planta junto com a foto de fundo. */
    function area() {
      const l = limites(pl);
      if (!fundoVisivel()) return l;
      const f = pl.fundo, h = f.l * foto.height / foto.width, a = (f.ang || 0) * Math.PI / 180;
      const ps = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({
        x: f.x + i * f.l / 2 * Math.cos(a) - j * h / 2 * Math.sin(a), y: f.y + i * f.l / 2 * Math.sin(a) + j * h / 2 * Math.cos(a) }));
      if (l) ps.push({ x: l.x0, y: l.y0 }, { x: l.x1, y: l.y1 });
      const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    }

    const tela = p => ({ x: p.x * s + ox, y: p.y * s + oy });
    const mundo = p => ({ x: (p.x - ox) / s, y: (p.y - oy) / s });

    function enquadrar() {
      const l = area(), W = canvas.clientWidth, H = canvas.clientHeight;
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
      if (fundoVisivel()) {
        const f = pl.fundo, c = tela(f), w = f.l * s, h = w * foto.height / foto.width;
        ctx.save(); ctx.globalAlpha = f.op || 0.75; ctx.translate(c.x, c.y); ctx.rotate((f.ang || 0) * Math.PI / 180);
        ctx.drawImage(foto, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      const { prims, areaTotal } = primitivas(pl);
      const esp = Math.max(3, Math.min(0.15 * s, 14));
      const marcado = (tipo, i) => sel && sel.tipo === tipo && sel.i === i;
      prims.forEach(p => {
        if (p.k === 'parede') seg(p.a, p.b, marcado('parede', p.i) ? AZUL_SEL : '#243956', esp);
        else if (p.k === 'vao') seg(p.a, p.b, '#fff', esp + 1);
        else if (p.k === 'traco') {
          const eu = p.ref && marcado(p.ref.tipo, p.ref.i);
          p.pts.slice(1).forEach((q, i) => seg(p.pts[i], q, eu ? AZUL_SEL : p.cor, eu ? p.lw + 1 : p.lw));
        } else if (p.k === 'janela') {
          const cor = marcado('abertura', p.i) ? AZUL_SEL : '#4C6971', d = esp / 2 / s;
          for (const k of [-1, 0, 1]) seg({ x: p.a.x + p.n.x * d * k, y: p.a.y + p.n.y * d * k }, { x: p.b.x + p.n.x * d * k, y: p.b.y + p.n.y * d * k }, cor, 1.5);
        }
      });
      rotulos = [];
      if (pl.ver.cotas !== false) pl.paredes.forEach((w, i) => {
        const L = dist(w.a, w.b);
        if (L * s < 34) return;
        const m = tela(posCota(pl, w));
        rotulo(br(L), m.x, m.y, marcado('parede', i) ? AZUL_SEL : '#14202E', '500 12px Ubuntu');
        rotulos.push({ i, x: m.x, y: m.y, w: ctx.measureText(br(L)).width + 16 });
      });
      prims.filter(p => p.k === 'rotulo' && (s > 25 || p.camada === 'INSTALACOES')).forEach(p => {
        const q = tela(p.p);
        rotulo(p.texto, q.x, q.y, p.cor, '500 11px Ubuntu');
      });
      prims.filter(p => p.k === 'marca').forEach(p => {
        const q = tela(p.p);
        ctx.fillStyle = marcado('nota', p.i) ? AZUL_SEL : '#243956';
        ctx.fillRect(q.x - 9, q.y - 9, 18, 18);
        ctx.fillStyle = '#fff'; ctx.font = '700 12px Ubuntu'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.texto, q.x, q.y + 1);
      });
      prims.filter(p => p.k === 'nome').forEach(p => {
        const q = tela(p.p);
        rotulo(p.texto, q.x, q.y - (p.sub ? 8 : 0), marcado('nome', p.i) ? AZUL_SEL : '#243956', '700 13px Ubuntu');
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
      if (calib.length === 2) seg(calib[0], calib[1], '#EE7828', 3);
      calib.forEach(p => { const q = tela(p); ctx.fillStyle = '#EE7828'; ctx.beginPath(); ctx.arc(q.x, q.y, 6, 0, 7); ctx.fill(); });
      const nada = !pl.paredes.length && !pl.moveis.length && !pl.linhas.length;
      ui.status(areaTotal ? `Área desenhada: ${br(areaTotal)} m²` : pl.paredes.length ? 'Feche o contorno para calcular a área' : nada ? 'Planta vazia' : '');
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
      if (ultimo && (modo === 'parede' || modo === 'linha')) {
        const L = dist(ultimo, p), ang = Math.atan2(p.y - ultimo.y, p.x - ultimo.x);
        const alvo = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
        if (Math.abs(ang - alvo) < 9 * Math.PI / 180) {
          const l = Math.round(L / 0.05) * 0.05;
          return P({ x: ultimo.x + Math.cos(alvo) * l, y: ultimo.y + Math.sin(alvo) * l });
        }
      }
      return P({ x: Math.round(q.x / 0.05) * 0.05, y: Math.round(q.y / 0.05) * 0.05 });
    }

    /* Empurra a peça até a face das paredes próximas sem mudar o giro; num canto, encosta nas duas. */
    function rente(m) {
      const a = (m.ang || 0) * Math.PI / 180, ex = { x: Math.cos(a), y: Math.sin(a) }, ey = { x: -ex.y, y: ex.x };
      let primeira = null;
      for (let passo = 0; passo < 2; passo++) {
        let melhor = null;
        pl.paredes.forEach(w => {
          const r = projetar(m, w.a, w.b), c = dist(w.a, w.b);
          if (r.t <= 0 || r.t >= 1 || !c) return;
          let nx = -(w.b.y - w.a.y) / c, ny = (w.b.x - w.a.x) / c;
          if ((m.x - r.q.x) * nx + (m.y - r.q.y) * ny < 0) { nx = -nx; ny = -ny; }
          if (primeira && Math.abs(nx * primeira.x + ny * primeira.y) > 0.5) return; // a segunda tem de fazer canto
          const meia = m.w / 2 * Math.abs(ex.x * nx + ex.y * ny) + m.d / 2 * Math.abs(ey.x * nx + ey.y * ny);
          const falta = meia + ESP / 2 - r.d;
          if (falta > -0.25 && (!melhor || Math.abs(falta) < Math.abs(melhor.falta))) melhor = { falta, x: nx, y: ny };
        });
        if (!melhor) return;
        Object.assign(m, P({ x: m.x + melhor.x * melhor.falta, y: m.y + melhor.y * melhor.falta }));
        primeira = melhor;
      }
    }
    /* Ao colocar a peça, o fundo vira para a parede mais próxima; depois disso o giro é de quem editou. */
    function encostar(m, girar = false) {
      if (!MOBILIA.de(m.t).encosta) return;
      if (girar) {
        const w = paredeProxima(pl, m, m.d / 2 + ESP / 2 + 0.25);
        if (w) {
          let nx = m.x - w.q.x, ny = m.y - w.q.y, L = Math.hypot(nx, ny);
          if (L < 1e-6) { const c = dist(w.w.a, w.w.b); nx = -(w.w.b.y - w.w.a.y) / c; ny = (w.w.b.x - w.w.a.x) / c; L = 1; }
          nx /= L; ny /= L;
          m.ang = (Math.round((Math.atan2(ny, nx) * 180 / Math.PI - 90) * 10) / 10 + 360) % 360;
          Object.assign(m, P({ x: w.q.x + nx * (m.d / 2 + ESP / 2), y: w.q.y + ny * (m.d / 2 + ESP / 2) }));
        }
      }
      rente(m);
    }

    /* O que está sob o dedo, na ordem em que faz sentido selecionar. */
    function achar(p, comParedes = true) {
      const tol = 20 / s;
      const nota = pl.ver.notas === false ? -1 : pl.notas.findIndex(n => dist(n, p) < tol);
      if (nota >= 0) return { tipo: 'nota', i: nota };
      const nome = pl.ambientes.findIndex(a => dist(a, p) < 14 / s);
      if (nome >= 0) return { tipo: 'nome', i: nome };
      const noVao = pl.aberturas.findIndex(o => { const g = vao(pl, o); return g && projetar(p, g.a, g.b).d < 11 / s; });
      let movel = null;
      pl.moveis.forEach((m, i) => {
        const c = MOBILIA.de(m.t);
        if (pl.ver[c.ponto ? 'pontos' : 'moveis'] === false) return;
        const a = -(m.ang || 0) * Math.PI / 180, dx = p.x - m.x, dy = p.y - m.y;
        const x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a), folga = 6 / s;
        const sobre = c.ponto ? Math.hypot(dx, dy) < tol : Math.abs(x) <= m.w / 2 + folga && Math.abs(y) <= m.d / 2 + folga;
        if (sobre && (!movel || m.w * m.d < movel.area)) movel = { i, area: m.w * m.d };
      });
      if (noVao >= 0 && !(movel && MOBILIA.de(pl.moveis[movel.i].t).ponto)) return { tipo: 'abertura', i: noVao };
      if (movel) return { tipo: 'movel', i: movel.i };
      let abre = pl.aberturas.findIndex(o => dist(o, p) < Math.max(tol, o.w / 2));
      if (abre < 0) abre = pl.aberturas.findIndex(o => { // o dedo sobre a folha aberta também seleciona a porta
        const g = o.t === 'porta' && !desliza(o) && vao(pl, o);
        if (!g) return false;
        const { H, t, n } = folha(o, g), dx = p.x - H.x, dy = p.y - H.y, f = 8 / s;
        return Math.hypot(dx, dy) <= o.w + f && dx * t.x + dy * t.y >= -f && dx * n.x + dy * n.y >= -f;
      });
      if (abre >= 0) return { tipo: 'abertura', i: abre };
      const linha = pl.ver.linhas === false ? -1 : pl.linhas.findIndex(l => projetar(p, l.a, l.b).d < 14 / s);
      if (linha >= 0) return { tipo: 'linha', i: linha };
      const nome2 = pl.ambientes.findIndex(a => dist(a, p) < 32 / s);
      if (nome2 >= 0) return { tipo: 'nome', i: nome2 };
      const w = comParedes && paredeProxima(pl, p, 22 / s);
      return w ? { tipo: 'parede', i: w.i } : null;
    }
    const abrirSelecao = alvo => { sel = alvo; desenhar(); return editarSelecao(); };

    async function toque(t) {
      const p = mundo(t);
      if (modo === 'mover' || modo === 'arrastar' || modo === 'mao') {
        const r = rotulos.find(r => Math.abs(t.x - r.x) <= Math.max(r.w / 2, 22) && Math.abs(t.y - r.y) <= 18);
        if (r) return abrirSelecao({ tipo: 'parede', i: r.i });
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
      } else if (modo === 'linha') {
        const alvo = !ultimo && achar(p, false);
        if (alvo?.tipo === 'linha') return abrirSelecao(alvo);
        const q = encaixar(p);
        if (!ultimo) ultimo = q;
        else {
          const de = ultimo;
          ultimo = null;
          if (!mesmo(q, de)) { guardar(); pl.linhas.push({ a: { ...de }, b: { ...q }, nota: '' }); pl.ver.linhas = true; mudou(); }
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
      } else if (modo === 'porta' || modo === 'janela' || modo === 'vao') {
        const alvo = achar(p, false);
        if (alvo?.tipo === 'abertura') return abrirSelecao(alvo);
        const m = paredeProxima(pl, p, 28 / s);
        if (!m) return ui.avisar('Toque sobre uma parede.');
        guardar();
        pl.aberturas.push({ t: modo, ...P(m.q), w: modo === 'janela' ? 1.2 : 0.8 });
        mudou();
        return abrirSelecao({ tipo: 'abertura', i: pl.aberturas.length - 1 });
      } else if (modo === 'movel' || modo === 'ponto') {
        const alvo = achar(p, false);
        if (alvo?.tipo === 'movel' && (modo === 'movel' || MOBILIA.de(pl.moveis[alvo.i].t).ponto)) return abrirSelecao(alvo);
        if (!peca) return;
        const c = MOBILIA.de(peca);
        guardar();
        const novo = { t: c.id, ...P(p), w: c.l, d: c.p, ang: 0 };
        encostar(novo, true);
        pl.moveis.push(novo); pl.ver[c.ponto ? 'pontos' : 'moveis'] = true;
        sel = { tipo: 'movel', i: pl.moveis.length - 1 };
        mudou();
        if (c.id === 'livre') return editarSelecao();
      } else if (modo === 'nota') {
        const alvo = achar(p, false);
        if (alvo?.tipo === 'nota') return abrirSelecao(alvo);
        const r = await ui.ficha('Nota na planta', [{ n: 'texto', r: 'Anotação', v: '', tipo: 'area' }], [], false);
        if (!r || !r.v.texto.trim()) return;
        guardar(); pl.notas.push({ ...P(p), texto: r.v.texto.trim() }); pl.ver.notas = true; mudou();
      } else if (modo === 'nome') {
        const alvo = achar(p, false);
        if (alvo?.tipo === 'nome') return abrirSelecao(alvo);
        const r = await ui.ficha('Novo ambiente', camposAmbiente({ nome: '' }), [], false);
        if (!r || !r.v.nome.trim()) return;
        guardar(); const a = { ...P(p) }; aplicarAmbiente(a, r.v); pl.ambientes.push(a); mudou();
      } else if (modo === 'escala') {
        return medirEscala(p);
      } else if (modo === 'foto') {
        return;
      } else {
        const alvo = achar(p);
        sel = null; desenhar();
        if (alvo) return abrirSelecao(alvo);
      }
    }

    /* Dois toques numa medida conhecida dão a escala da foto; a linha quase reta também a endireita. */
    async function medirEscala(p) {
      if (!fundoVisivel() || calib.length > 1) return;
      if (!calib.length) { calib = [p]; return desenhar(); }
      const a = calib[0], d = dist(a, p);
      if (d * s < 30) return ui.avisar('Toque num ponto mais distante.');
      calib = [a, p]; desenhar();
      const r = await ui.ficha('Medida de referência', [{ n: 'v', r: 'Quanto mede, na realidade, entre os dois pontos (m)', v: '', tipo: 'numero' }], [], false);
      calib = [];
      const v = r ? num(r.v.v) : 0;
      if (!(v > 0) || !pl.fundo) return desenhar();
      const f = pl.fundo, k = v / d, ang = Math.atan2(p.y - a.y, p.x - a.x) * 180 / Math.PI;
      let giro = Math.round(ang / 90) * 90 - ang;
      if (Math.abs(giro) > 20) giro = 0;
      const t = giro * Math.PI / 180, dx = (f.x - a.x) * k, dy = (f.y - a.y) * k;
      f.x = a.x + dx * Math.cos(t) - dy * Math.sin(t);
      f.y = a.y + dx * Math.sin(t) + dy * Math.cos(t);
      f.l *= k; f.ang = ((f.ang || 0) + giro + 360) % 360;
      enquadrar(); ui.salvar(); ui.escalou();
    }

    const medida = v => v || v === 0 ? br(v) : '';
    const lido = v => String(v).trim() && num(v) >= 0 ? num(v) : null;
    const camposAmbiente = a => [
      { n: 'nome', r: 'Nome do ambiente (ex.: Sala, Quarto 1)', v: a.nome },
      { n: 'pd', r: 'Pé-direito (m)', v: medida(a.pd), tipo: 'numero' },
      { n: 'piso', r: 'Piso', v: a.piso, tipo: 'lista', opcoes: ['Cerâmica', 'Porcelanato', 'Cimentado', 'Madeira', 'Vinílico', 'Laminado', 'Pedra', 'Terra batida', 'Outro'] },
      { n: 'parede', r: 'Paredes', v: a.parede, tipo: 'lista', opcoes: ['Pintura', 'Cerâmica até meia altura', 'Cerâmica até o teto', 'Reboco sem pintura', 'Tijolo aparente', 'Madeira', 'Textura', 'Outro'] },
      { n: 'teto', r: 'Teto', v: a.teto, tipo: 'lista', opcoes: ['Laje pintada', 'Forro de gesso', 'Forro de PVC', 'Forro de madeira', 'Telhado aparente', 'Outro'] },
      { n: 'obs', r: 'Anotações', v: a.obs, tipo: 'area' }];
    function aplicarAmbiente(a, v) {
      a.nome = v.nome.trim() || a.nome;
      a.pd = lido(v.pd);
      for (const k of ['piso', 'parede', 'teto', 'obs']) a[k] = v[k].trim();
    }

    async function editarSelecao() {
      const { tipo, i } = sel;
      let r;
      if (tipo === 'parede') {
        r = await ui.perguntar('Parede', [{ n: 'v', r: 'Comprimento medido (m)', v: br(dist(pl.paredes[i].a, pl.paredes[i].b)), modo: 'decimal' }], true);
        if (r && !r.apagar) {
          const v = num(r.v);
          if (v > 0) { guardar(); esticar(pl, i, v); mudou(); }
          else ui.avisar('Medida inválida. A parede não mudou: digite um número maior que zero, como 3,50.');
        } else if (r) { guardar(); pl.paredes.splice(i, 1); mudou(); }
      } else if (tipo === 'abertura') {
        const o = pl.aberturas[i];
        const campos = [{ n: 'w', r: 'Largura (m)', v: br(o.w), tipo: 'numero' }, { n: 'h', r: 'Altura (m)', v: medida(o.h), tipo: 'numero' }];
        if (o.t === 'janela') campos.push({ n: 'peitoril', r: 'Peitoril, do piso até a janela (m)', v: medida(o.peitoril), tipo: 'numero' });
        if (o.t !== 'vao') campos.push({ n: 'modelo', r: 'Tipo', v: o.modelo, tipo: 'lista', opcoes: MODELOS[o.t] },
          { n: 'material', r: 'Material', v: o.material, tipo: 'lista', opcoes: MATERIAIS[o.t] },
          { n: 'estado', r: 'Estado de conservação', v: o.estado, tipo: 'lista', opcoes: ['Bom', 'Regular', 'Ruim'] });
        campos.push({ n: 'obs', r: 'Anotações', v: o.obs, tipo: 'area' });
        const gira = o.t !== 'porta' ? [] : desliza(o) ? [['lado', '⇅ Folha no outro lado']]
          : [['lado', '⇅ Abrir para o outro lado'], ['dob', '⇄ Trocar a dobradiça']];
        r = await ui.ficha(NOMES_ABERTURA[o.t], campos, gira);
        if (r?.apagar) { guardar(); pl.aberturas.splice(i, 1); mudou(); }
        else if (r) {
          guardar();
          const v = r.v;
          if (num(v.w) > 0) o.w = num(v.w);
          else ui.avisar('Largura inválida. Mantive a anterior.');
          o.h = lido(v.h);
          if ('peitoril' in v) o.peitoril = lido(v.peitoril);
          for (const k of ['modelo', 'material', 'estado', 'obs']) if (k in v) o[k] = v[k].trim();
          if (r.acao === 'lado') o.lado = -(o.lado || 1);
          if (r.acao === 'dob') o.dob = o.dob ? 0 : 1;
          mudou();
        }
      } else if (tipo === 'movel') {
        const m = pl.moveis[i], c = MOBILIA.de(m.t);
        const campos = c.ponto
          ? [{ n: 'nome', r: 'Identificação (opcional)', v: m.nome }, { n: 'alt', r: 'Altura do piso (m)', v: medida(m.alt), tipo: 'numero' }]
          : [{ n: 'nome', r: 'Nome (opcional)', v: m.nome }, { n: 'w', r: 'Largura (m)', v: br(m.w), tipo: 'numero' },
            { n: 'd', r: 'Profundidade (m)', v: br(m.d), tipo: 'numero' }, { n: 'ang', r: 'Rotação (graus)', v: br(m.ang || 0, 0), tipo: 'numero' }];
        campos.push({ n: 'obs', r: 'Anotações', v: m.obs, tipo: 'area' });
        r = await ui.ficha(c.nome, campos, c.ponto ? [['copiar', 'Duplicar']] : [['girar', '↻ Girar 90°'], ['copiar', 'Duplicar']]);
        if (r?.apagar) { guardar(); pl.moveis.splice(i, 1); mudou(); }
        else if (r) {
          guardar();
          const v = r.v;
          m.nome = v.nome.trim(); m.obs = v.obs.trim();
          if (c.ponto) m.alt = lido(v.alt);
          else {
            if (num(v.w) > 0) m.w = num(v.w);
            if (num(v.d) > 0) m.d = num(v.d);
            // o ângulo só muda se o campo foi editado, para não arredondar o que a parede definiu
            if (v.ang !== br(m.ang || 0, 0) && Number.isFinite(num(v.ang))) m.ang = ((num(v.ang) % 360) + 360) % 360;
          }
          if (r.acao === 'girar') m.ang = ((m.ang || 0) + 90) % 360;
          encostar(m);
          if (r.acao === 'copiar') pl.moveis.push({ ...m, ...P({ x: m.x + 0.3, y: m.y + 0.3 }) });
          mudou();
        }
      } else if (tipo === 'linha') {
        const l = pl.linhas[i];
        r = await ui.ficha('Linha auxiliar', [{ n: 'v', r: 'Comprimento (m)', v: br(dist(l.a, l.b)), tipo: 'numero' }, { n: 'nota', r: 'Anotação (ex.: diagonal, viga, projeção)', v: l.nota }]);
        if (r?.apagar) { guardar(); pl.linhas.splice(i, 1); mudou(); }
        else if (r) {
          guardar();
          l.nota = r.v.nota.trim();
          const v = num(r.v.v), L = dist(l.a, l.b);
          if (v > 0 && L && r.v.v !== br(L)) l.b = P({ x: l.a.x + (l.b.x - l.a.x) * v / L, y: l.a.y + (l.b.y - l.a.y) * v / L });
          mudou();
        }
      } else if (tipo === 'nota') {
        r = await ui.ficha('Nota na planta', [{ n: 'texto', r: 'Anotação', v: pl.notas[i].texto, tipo: 'area' }]);
        if (r?.apagar) { guardar(); pl.notas.splice(i, 1); mudou(); }
        else if (r && r.v.texto.trim()) { guardar(); pl.notas[i].texto = r.v.texto.trim(); mudou(); }
      } else {
        r = await ui.ficha('Ambiente', camposAmbiente(pl.ambientes[i]));
        if (r?.apagar) { guardar(); pl.ambientes.splice(i, 1); mudou(); }
        else if (r) { guardar(); aplicarAmbiente(pl.ambientes[i], r.v); mudou(); }
      }
      sel = null; desenhar();
    }

    const local = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const vertices = () => pl.paredes.flatMap(w => [w.a, w.b]);
    /* Móveis, notas e linhas se arrastam ao editar; portas, janelas e nomes só no modo Arrastar. */
    function pegarItem(p, tudo) {
      const alvo = achar(p, false);
      // linhas, portas, janelas e nomes só se movem no modo Arrastar, para a navegação não os tirar do lugar
      if (!alvo || (!tudo && ['abertura', 'nome', 'linha'].includes(alvo.tipo))) return null;
      if (modo === 'ponto' && !(alvo.tipo === 'movel' && MOBILIA.de(pl.moveis[alvo.i].t).ponto)) return null;
      const lista = { movel: 'moveis', nota: 'notas', nome: 'ambientes', abertura: 'aberturas', linha: 'linhas' }[alvo.tipo];
      const obj = pl[lista][alvo.i];
      let ponta = null;
      if (alvo.tipo === 'linha') ponta = dist(p, obj.a) < 24 / s ? 'a' : dist(p, obj.b) < 24 / s ? 'b' : null;
      return { item: alvo, obj, ponta, ini: p, orig: JSON.stringify(obj), antes: JSON.stringify(pl) };
    }
    function arrastarItem(a, p) {
      const o = JSON.parse(a.orig), dx = p.x - a.ini.x, dy = p.y - a.ini.y, mais = q => P({ x: q.x + dx, y: q.y + dy });
      sel = a.item;
      if (a.item.tipo === 'abertura') {
        const m = paredeProxima(pl, mais(o), 40 / s);
        if (m) Object.assign(a.obj, P(m.q));
      } else if (a.item.tipo === 'linha') {
        if (a.ponta) a.obj[a.ponta] = encaixar(p);
        else { a.obj.a = mais(o.a); a.obj.b = mais(o.b); }
      } else {
        Object.assign(a.obj, mais(o));
        if (a.item.tipo === 'movel') encostar(a.obj);
      }
    }
    function pegar(p) {
      let canto = null;
      vertices().forEach(v => { if (dist(p, v) < 24 / s && (!canto || dist(p, v) < dist(p, canto))) canto = v; });
      if (!canto) { const item = pegarItem(p, true); if (item) return item; }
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
      if (a.foto) { pl.fundo.x = a.x + p.x - a.ini.x; pl.fundo.y = a.y + p.y - a.ini.y; return; }
      if (a.item) return arrastarItem(a, p);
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
      if (a.foto) { mudou(); return ui.posicionou(); }
      hist.push(a.antes); if (hist.length > 60) hist.shift();
      if (a.item) sel = null;
      else { reporAmbientes(a.amb); refazer(pl); }
      mudou();
    }
    function cancelarArrasto(a) {
      if (a.foto) { pl.fundo.x = a.x; pl.fundo.y = a.y; return; }
      if (a.item) { Object.assign(a.obj, JSON.parse(a.orig)); sel = null; return; }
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
        else if (modo === 'mover' || modo === 'movel' || modo === 'ponto') gesto.pego = pegarItem(mundo(gesto.ini), false);
        if (modo === 'mao') gesto.traco = [mundo(gesto.ini)];
        if (modo === 'foto' && fundoVisivel()) gesto.pego = { foto: true, ini: mundo(gesto.ini), x: pl.fundo.x, y: pl.fundo.y };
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
      modo(m, item = null) { modo = m; peca = item; ultimo = inicio = null; sel = null; guias = []; calib = []; desenhar(); },
      /* Imagem já carregada (ImageBitmap) ou null; a posição fica em pl.fundo. */
      fundo(img) { foto?.close(); foto = img; calib = []; desenhar(); },
      ajustarFundo(mudancas) { Object.assign(pl.fundo, mudancas); calib = []; mudou(); },
      camadas(ver) { pl.ver = ver; sel = null; mudou(); },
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
        LISTAS.forEach(k => pl[k] = v[k] || []); pl.ver = v.ver || {};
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
      destruir() { ro.disconnect(); foto?.close(); foto = null; },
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

  return { vazia, completar, editor, primitivas, posCota, quadros, limites, dxf, regularizar, addParede, faces, esticar, dist, esquadrar, contornoDoTraco };
})();
