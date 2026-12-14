'use strict';
/* Monta o relatório PDF de uma visita. */

const RELATORIO = (() => {
  const AZUL = '#243956', LARANJA = '#EE7828', AREIA = '#EFEAE4', CINZA = '#5B6B7C', LINHA = '#D8D2C8';
  const M = 40;
  let fontesCache;

  async function fontes() {
    if (!fontesCache) {
      const ler = async f => { const r = await fetch('fonts/' + f); if (!r.ok) throw new Error('Fonte não carregada: ' + f); return new TTF(await r.arrayBuffer()); };
      fontesCache = { r: await ler('Ubuntu-Regular.ttf'), m: await ler('Ubuntu-Medium.ttf'), b: await ler('Ubuntu-Bold.ttf') };
    }
    return fontesCache;
  }
  async function jpeg(blob, max, q = 0.82) {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
    return { bytes: new Uint8Array(await out.arrayBuffer()), w: c.width, h: c.height };
  }

  /* Conteúdo comum ao PDF e ao Word. */
  const NOTA_PLANTA = 'Croqui sem valor de projeto. Cotas em metros, conforme lançadas em campo; conferir as medidas com trena antes de usar em projeto ou laudo.';
  const TIPOS = { vertice: 'Vértice', marco: 'Marco', benfeitoria: 'Benfeitoria', foto: 'Foto', outro: 'Outro' };
  const dataBR = s => s && s.split('-').reverse().join('/');
  function identificacao(visita) {
    const d = visita.dados;
    const l = visita.modo === 'per'
      ? [['Processo nº', d.processo], ['Vara / Comarca', d.vara], ['Autor(es)', d.autor], ['Réu(s)', d.reu], ['Atuação', d.papel], ['Objeto da perícia', d.objeto], ['Endereço do imóvel', d.endereco],
      ['Cidade / UF', d.cidade], ['Matrícula / registro', d.matricula], ['Data da diligência', dataBR(d.data)], ['Horário', d.hora], ['Presentes', d.presentes], ['Instrumentos utilizados', d.instrumentos], ['Condições do local', d.condicoes]]
      : [['Cliente', d.cliente], ['Projeto', d.projeto], ['Serviço', d.servico], ['Endereço', d.endereco], ['Cidade / UF', d.cidade], ['Contato', d.contato], ['Data da visita', dataBR(d.data)], ['Horário', d.hora], ['Presentes', d.presentes], ['Objetivo', d.objeto]];
    return l.filter(([, v]) => String(v || '').trim());
  }
  /* Ponto do imóvel: centro do levantamento ou a primeira foto com coordenada. */
  const localizacao = (visita, fotos) => EXPORTA.centro(visita.pontos) || fotos.find(f => f.lat != null) || null;
  const linhasPontos = g => g.todos.map(p => [p.nome, TIPOS[p.tipo] || p.tipo, br(p.E), br(p.N), `${p.lat.toFixed(7)}, ${p.lon.toFixed(7)}`, p.prec ? '± ' + br(p.prec, 1) + ' m (' + p.leituras + ')' : 'manual']);
  const linhasLados = g => g.segmentos.map(s => [`${s.de} – ${s.para}`, GEO.dms(s.az), br(s.dist), s.confrontante || '—']);
  const notaGPS = g => `Coordenadas UTM, fuso ${g.fuso}${g.sul ? 'S' : 'N'}, elipsoide GRS80 (SIRGAS 2000; o receptor do celular grava em WGS84, diferença desprezível nesta precisão). Azimutes de quadrícula. ${g.precisao ? `Posicionamento com GPS de navegação do celular, precisão informada pelo aparelho (mediana das leituras de cada ponto, quantidade entre parênteses) de até ± ${br(g.precisao, 1)} m.` : ''}${g.vertices.some(p => !p.prec) ? ' Há vértices com coordenadas digitadas manualmente: informar a fonte.' : ''} Não constitui georreferenciamento e não substitui levantamento com GNSS geodésico ou estação total.`;
  function legenda(f, n, per, coordenadas) {
    const l = [[`Foto ${n}${f.titulo ? ' · ' + f.titulo : ''}`, { f: 'b', size: 9, color: AZUL }]];
    const add = (t, o) => t && l.push([t, o]);
    add(f.obs, { size: 8.5 });
    add(f.situacao && (per ? `Fonte da informação: ${f.situacao}${f.relator ? ' (' + f.relator + ')' : ''}` : f.situacao), { f: 'm', size: 8, color: '#C85F16' });
    if (coordenadas) add(f.lat != null ? `${f.lat.toFixed(6)}, ${f.lon.toFixed(6)} (± ${br(f.prec, 0)} m)` : 'Sem coordenada', { size: 7.5, color: CINZA });
    add(f.origem === 'galeria' ? `Importada da galeria · arquivo de ${dataHora(f.quando)}` : dataHora(f.quando), { size: 7.5, color: CINZA });
    return l;
  }

  async function gerar(visita, fotos, config, op) {
    const per = visita.modo === 'per', d = visita.dados;
    const doc = new PDF(await fontes());
    const larg = doc.W - 2 * M, fim = doc.H - 60;
    const logo = await jpeg(await (await fetch('img/logo.png')).blob(), 700, 0.92);
    const titulo = per ? 'RELATÓRIO DE VISTORIA E LEVANTAMENTO' : 'RELATÓRIO DE VISITA TÉCNICA';
    let y;

    const cabecalho = () => {
      const lw = 104;
      doc.image(logo, M, 26, lw, lw * logo.h / logo.w);
      doc.text(titulo, doc.W - M, 46, { f: 'b', size: 12.5, color: AZUL, align: 'right' });
      const sub = per ? (d.processo ? 'Processo nº ' + d.processo : d.objeto || '') : [d.cliente, d.projeto].filter(Boolean).join(' · ');
      doc.text(doc.quebrar(sub, 'r', 9.5, larg - 130)[0], doc.W - M, 62, { size: 9.5, color: CINZA, align: 'right' });
      doc.line(M, 90, doc.W - M, 90, AZUL, 1);
      doc.rect(doc.W - M - 46, 88.5, 46, 3, { fill: LARANJA });
      y = 112;
    };
    const novaPagina = () => { doc.addPage(); cabecalho(); };
    const garantir = h => { if (y + h > fim) novaPagina(); };
    const secao = (t, minimo = 40) => {
      garantir(30 + minimo);
      doc.rect(M, y - 8, 7, 7, { fill: LARANJA });
      doc.text(t.toUpperCase(), M + 13, y - 1, { f: 'b', size: 10.5, color: AZUL });
      doc.line(M, y + 6, doc.W - M, y + 6, LINHA, 0.8);
      y += 22;
    };
    const paragrafo = (t, o = {}) => {
      const { size = 9.5, color = '#14202E', f = 'r', x = M, w = larg } = o;
      doc.quebrar(t, f, size, w).forEach(l => { garantir(size + 4); doc.text(l, x, y, { size, color, f }); y += size + 4; });
    };
    const par = (rotulo, valor) => {
      if (!String(valor || '').trim()) return;
      const linhas = doc.quebrar(valor, 'r', 9.5, larg - 140);
      garantir(15);
      doc.text(rotulo, M, y, { f: 'm', size: 9, color: CINZA });
      linhas.forEach((l, i) => { if (i) garantir(13); doc.text(l, M + 140, y, { size: 9.5 }); y += 13; });
      y += 3;
    };
    const tabela = (colunas, linhas) => {
      const cab = () => {
        doc.rect(M, y - 10, larg, 15, { fill: AZUL });
        let x = M + 4;
        colunas.forEach(([t, w]) => { doc.text(t, x, y, { f: 'm', size: 8, color: '#FFFFFF' }); x += w * larg; });
        y += 16;
      };
      garantir(45); cab();
      linhas.forEach((l, i) => {
        const cel = l.map((v, j) => doc.quebrar(v, 'r', 8, colunas[j][1] * larg - 6));
        const h = Math.max(...cel.map(c => c.length)) * 10 + 4;
        if (y + h > fim) { novaPagina(); cab(); }
        if (i % 2) doc.rect(M, y - 10, larg, h, { fill: AREIA });
        let x = M + 4;
        cel.forEach((c, j) => { c.forEach((t, k) => doc.text(t, x, y + k * 10, { size: 8 })); x += colunas[j][1] * larg; });
        y += h;
      });
      y += 8;
    };

    cabecalho();
    secao('Identificação');
    identificacao(visita).forEach(([r, v]) => par(r, v));
    const onde = localizacao(visita, fotos);
    if (onde) {
      const t = 'Ver a localização no Google Maps';
      garantir(14);
      doc.text(t, M, y, { size: 9, color: '#1155CC', f: 'm' });
      doc.link(M, y - 9, doc.largura(t, 'm', 9), 12, EXPORTA.mapsURL(onde));
      y += 14;
    }
    y += 6;

    if (per && op.quesitos && String(d.quesitos || '').trim()) {
      secao('Quesitos');
      paragrafo(d.quesitos);
      y += 8;
    }

    if (op.anotacoes && visita.anotacoes.length) {
      secao('Anotações de campo');
      visita.anotacoes.forEach(a => { paragrafo(dataHora(a.quando), { size: 8, color: CINZA }); paragrafo(a.texto); y += 6; });
    }

    if (op.equipamentos && visita.equipamentos.length) {
      secao('Equipamentos a providenciar');
      tabela([['Item', 0.78], ['Situação', 0.22]], visita.equipamentos.map(e => [e.nome, e.ok ? 'Providenciado' : 'Pendente']));
    }

    const pl = visita.planta;
    if (op.planta && pl.paredes.length) {
      const l = PLANTA.limites(pl), lw = Math.max(l.x1 - l.x0, 0.5), lh = Math.max(l.y1 - l.y0, 0.5);
      const k = Math.min((larg - 70) / lw, 380 / lh);
      secao('Planta baixa (croqui de levantamento)', lh * k + 90);
      const ox = M + (larg - lw * k) / 2 - l.x0 * k, oy = y + 14 - l.y0 * k;
      const T = p => ({ x: ox + p.x * k, y: oy + p.y * k });
      const seg = (a, b, c, w) => { const p = T(a), q = T(b); doc.line(p.x, p.y, q.x, q.y, c, w); };
      const { prims, areaTotal } = PLANTA.primitivas(pl);
      const esp = Math.max(1.5, Math.min(0.15 * k, 7));
      prims.forEach(p => {
        if (p.k === 'parede') seg(p.a, p.b, AZUL, esp);
        else if (p.k === 'vao') seg(p.a, p.b, '#FFFFFF', esp + 0.6);
        else if (p.k === 'traco') p.pts.slice(1).forEach((q, i) => seg(p.pts[i], q, p.cor, p.lw * 0.5));
        else if (p.k === 'janela') for (const i of [-1, 0, 1]) { const o = esp / 2 / k * i; seg({ x: p.a.x + p.n.x * o, y: p.a.y + p.n.y * o }, { x: p.b.x + p.n.x * o, y: p.b.y + p.n.y * o }, '#4C6971', 0.6); }
      });
      const rotulo = (t, x, yy, o) => { const w = doc.largura(t, o.f, o.size) + 4; doc.rect(x - w / 2, yy - o.size + 1, w, o.size + 1, { fill: '#FFFFFF' }); doc.text(t, x, yy, { ...o, align: 'center' }); };
      if (pl.ver.cotas !== false) pl.paredes.forEach(w => {
        if (PLANTA.dist(w.a, w.b) * k < 26) return;
        const m = T(PLANTA.posCota(pl, w));
        rotulo(br(PLANTA.dist(w.a, w.b)), m.x, m.y + 2.5, { f: 'm', size: 7 });
      });
      prims.filter(p => p.k === 'rotulo').forEach(p => { const q = T(p.p); rotulo(p.texto, q.x, q.y + 2, { f: 'm', size: 6, color: p.cor }); });
      prims.filter(p => p.k === 'marca').forEach(p => {
        const q = T(p.p);
        doc.rect(q.x - 5, q.y - 5, 10, 10, { fill: AZUL });
        doc.text(p.texto, q.x, q.y + 2.5, { f: 'b', size: 7, color: '#FFFFFF', align: 'center' });
      });
      prims.filter(p => p.k === 'nome').forEach(p => {
        const q = T(p.p);
        rotulo(p.texto, q.x, q.y, { f: 'b', size: 8, color: AZUL });
        if (p.sub) rotulo(p.sub, q.x, q.y + 10, { size: 7.5, color: CINZA });
      });
      y += lh * k + 40;
      const barra = [0.5, 1, 2, 5, 10, 20].find(v => v * k >= 45) || 50;
      doc.rect(M, y - 5, barra * k, 4, { fill: AZUL });
      doc.text(`${br(barra, barra < 1 ? 1 : 0)} m`, M + barra * k + 6, y, { size: 8 });
      if (areaTotal) doc.text(`Área desenhada: ${br(areaTotal)} m²`, doc.W - M, y, { f: 'm', size: 9, color: AZUL, align: 'right' });
      y += 14;
      paragrafo(NOTA_PLANTA, { size: 7.5, color: CINZA });
      y += 8;
      for (const q of PLANTA.quadros(pl)) { secao(q.titulo); tabela(q.colunas, q.linhas); }
    }

    const croquis = (visita.croquis || []).filter(c => c.itens.length);
    if (op.croqui && croquis.length) {
      await DESENHOS.fontes(); // sem isso o texto do croqui sai em outra letra
      for (const [n, c] of croquis.entries()) {
        const tela = CROQUI.render(c);
        const im = await jpeg(await DESENHOS.blobDe(tela), 1400, 0.88);
        const k = Math.min(380 / im.w, 260 / im.h, 0.5), h = im.h * k;
        if (!n) secao('Croquis de campo', h + 24);
        garantir(h + 24);
        doc.image(im, M + (larg - im.w * k) / 2, y - 6, im.w * k, h);
        y += h + 6;
        doc.text(c.nome, doc.W / 2, y, { size: 8, color: CINZA, align: 'center' });
        y += 18;
      }
    }

    const g = op.perimetro && GEO.calcular(visita.pontos);
    if (g) {
      const E = g.todos.map(p => p.E), N = g.todos.map(p => p.N);
      const e0 = Math.min(...E), n1 = Math.max(...N), lw = Math.max(Math.max(...E) - e0, 1), lh = Math.max(n1 - Math.min(...N), 1);
      const k = Math.min((larg - 90) / lw, 300 / lh);
      secao('Levantamento por GPS', lh * k + 80);
      const T = p => ({ x: M + (larg - lw * k) / 2 + (p.E - e0) * k, y: y + 16 + (n1 - p.N) * k });
      const centro = k2 => g.todos.reduce((t, p) => t + T(p)[k2], 0) / g.todos.length;
      const meio = { x: centro('x'), y: centro('y') };
      if (g.vertices.length >= 2) g.vertices.forEach((a, i) => {
        if (g.vertices.length < 3 && i) return;
        const b = g.vertices[(i + 1) % g.vertices.length], p = T(a), q = T(b);
        doc.line(p.x, p.y, q.x, q.y, AZUL, 1.5);
        // medida do lado, afastada para fora do polígono
        const t = br(PLANTA.dist({ x: a.E, y: a.N }, { x: b.E, y: b.N })) + ' m';
        const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        let nx = -(q.y - p.y) / L, ny = (q.x - p.x) / L;
        if (nx * (mx - meio.x) + ny * (my - meio.y) < 0) { nx = -nx; ny = -ny; }
        doc.text(t, mx + nx * (doc.largura(t, 'r', 7) / 2 + 4), my + ny * 8 + 2.5, { size: 7, color: CINZA, align: 'center' });
      });
      g.todos.forEach(p => {
        const q = T(p);
        doc.rect(q.x - 2.5, q.y - 2.5, 5, 5, { fill: p.tipo === 'vertice' ? LARANJA : '#4C6971' });
        doc.text(p.nome, q.x + 4, q.y - 4, { f: 'b', size: 8, color: AZUL });
      });
      const nx = doc.W - M - 12;
      doc.line(nx, y + 40, nx, y + 8, AZUL, 1.2); doc.line(nx, y + 8, nx - 4, y + 17, AZUL, 1.2); doc.line(nx, y + 8, nx + 4, y + 17, AZUL, 1.2);
      doc.text('N', nx, y + 4, { f: 'b', size: 9, color: AZUL, align: 'center' });
      y += lh * k + 40;
      if (g.vertices.length >= 3) par('Área / Perímetro', `${br(g.area)} m² (${br(g.area / 10000, 4)} ha) · ${br(g.perimetro)} m`);
      if (g.cruzado) paragrafo('ATENÇÃO: os lados do polígono se cruzam. A ordem dos vértices está incorreta e a área não é válida.', { f: 'b', color: '#A32020' });
      tabela([['Ponto', 0.1], ['Tipo', 0.14], ['E (m)', 0.15], ['N (m)', 0.17], ['Latitude / Longitude', 0.33], ['Prec.', 0.11]], linhasPontos(g));
      if (g.segmentos.length) tabela([['Lado', 0.16], ['Azimute', 0.18], ['Distância (m)', 0.18], ['Confrontante', 0.48]], linhasLados(g));
      paragrafo(notaGPS(g), { size: 7.5, color: CINZA });
      y += 8;
    }

    if (op.fotos && fotos.length) {
      const col = op.grande ? 1 : 2, gap = 12, cw = (larg - gap * (col - 1)) / col, ih = op.grande ? 260 : 186;
      secao(per ? 'Registro fotográfico' : 'Relatório fotográfico', ih + 70);
      for (let i = 0; i < fotos.length; i += col) {
        const linha = [];
        for (const [j, f] of fotos.slice(i, i + col).entries()) {
          const im = await jpeg(f.arquivo, op.grande ? 1600 : 1000);
          const txt = [];
          legenda(f, i + j + 1, per, op.coordenadas).forEach(([t, o]) => doc.quebrar(t, o.f || 'r', o.size, cw - 12).forEach(l => txt.push([l, o])));
          linha.push({ im, txt });
        }
        const hTxt = Math.max(...linha.map(c => c.txt.reduce((s, [, o]) => s + o.size + 3, 0)));
        const h = ih + hTxt + 14;
        // Uma legenda enorme não cabe junto da foto: nesse caso o texto segue na próxima página.
        garantir(Math.min(h, fim - 112));
        linha.forEach((c, j) => {
          const x = M + j * (cw + gap);
          doc.rect(x, y - 8, cw, ih, { fill: AREIA });
          const k = Math.min(cw / c.im.w, ih / c.im.h);
          doc.image(c.im, x + (cw - c.im.w * k) / 2, y - 8 + (ih - c.im.h * k) / 2, c.im.w * k, c.im.h * k);
        });
        y += ih + 4;
        const base = y;
        let maior = y;
        const sobras = [];
        linha.forEach((c, j) => {
          let yy = base;
          for (const [t, o] of c.txt) {
            if (yy > fim) { sobras.push([t, o]); continue; }
            doc.text(t, M + j * (cw + gap) + 2, yy + 3, o); yy += o.size + 3;
          }
          maior = Math.max(maior, yy);
        });
        y = maior + 14;
        if (sobras.length) {
          novaPagina();
          sobras.forEach(([t, o]) => { garantir(o.size + 3); doc.text(t, M, y, o); y += o.size + 3; });
          y += 10;
        }
      }
    }

    if (per && op.fotos && fotos.length) {
      // Leva a assinatura junto com o quadro, para ela não sobrar sozinha.
      garantir(Math.min(130 + fotos.length * 14, 320));
      secao('Integridade dos arquivos fotográficos', 60);
      paragrafo('Resumo criptográfico SHA-256 de cada arquivo original guardado no aplicativo. Qualquer alteração no arquivo muda o resumo.', { size: 8, color: CINZA });
      y += 4;
      tabela([['Foto', 0.08], ['Arquivo', 0.2], ['SHA-256', 0.72]], fotos.map((f, i) => [String(i + 1), f.nome, f.hash || 'não calculado']));
    }

    // A assinatura pode usar um pouco da margem de baixo, para não sobrar sozinha numa página.
    if (y + 58 > doc.H - 46) novaPagina();
    y += 32;
    const cx = doc.W / 2;
    doc.line(cx - 120, y, cx + 120, y, AZUL, 0.8);
    doc.text(config.nome, cx, y + 13, { f: 'b', size: 10, color: AZUL, align: 'center' });
    doc.text(config.registro, cx, y + 26, { size: 8.5, color: CINZA, align: 'center' });

    const total = doc.paginas.length;
    const rodape = [config.nome, config.registro, config.cidade, config.telefone, config.email].filter(Boolean).join(' · ');
    doc.paginas.forEach((p, i) => {
      doc.pg = p;
      doc.line(M, doc.H - 40, doc.W - M, doc.H - 40, AZUL, 0.8);
      doc.text(doc.quebrar(rodape, 'r', 7.5, larg - 70)[0], M, doc.H - 27, { size: 7.5, color: CINZA });
      doc.text(`Página ${i + 1}/${total}`, doc.W - M, doc.H - 27, { f: 'm', size: 7.5, color: AZUL, align: 'right' });
    });
    return doc.output();
  }
  return { gerar, jpeg, identificacao, localizacao, linhasPontos, linhasLados, notaGPS, legenda, NOTA_PLANTA };
})();
