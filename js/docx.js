'use strict';
/* Relatório em Word (.docx) editável, com o mesmo conteúdo do PDF. */
const WORD = (() => {
  const AZUL = '243956', LARANJA = 'EE7828', AREIA = 'EFEAE4', CINZA = '5B6B7C', LINHA = 'D8D2C8';
  const LARG = 10306; // área útil em twips (A4 com margens de 800)
  const x = s => esc(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, ''));
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

  const run = (t, o = {}) => {
    const rpr = [o.estilo && `<w:rStyle w:val="${o.estilo}"/>`, o.b && '<w:b/><w:bCs/>', o.cor && `<w:color w:val="${o.cor}"/>`, o.sz && `<w:sz w:val="${o.sz * 2}"/><w:szCs w:val="${o.sz * 2}"/>`].filter(Boolean).join('');
    return String(t ?? '').split('\n').map((l, i) => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${x(l)}</w:t></w:r>`).join('');
  };
  const par = (conteudo, o = {}) => {
    const ppr = [o.estilo && `<w:pStyle w:val="${o.estilo}"/>`, o.junto && '<w:keepNext/>',
      (o.antes != null || o.depois != null) && `<w:spacing w:before="${o.antes || 0}" w:after="${o.depois || 0}"/>`,
      o.jc && `<w:jc w:val="${o.jc}"/>`].filter(Boolean).join('');
    return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${conteudo}</w:p>`;
  };
  const texto = (t, o = {}) => par(run(t, o), o);
  const titulo = t => par(run(t.toUpperCase()), { estilo: 'Ttulo1' });

  const celula = (w, conteudo, fundo) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${fundo ? `<w:shd w:val="clear" w:color="auto" w:fill="${fundo}"/>` : ''}</w:tcPr>${conteudo || '<w:p/>'}</w:tc>`;
  function tabela(larguras, linhas, bordas = true) {
    const b = lado => bordas ? `<w:${lado} w:val="single" w:sz="4" w:space="0" w:color="${LINHA}"/>` : `<w:${lado} w:val="nil"/>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${larguras.reduce((s, w) => s + w, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>
<w:tblGrid>${larguras.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${linhas.join('')}</w:tbl>`;
  }
  /* colunas: [[título, fração]] */
  function grade(colunas, linhas, junto = false) {
    const w = colunas.map(([, f]) => Math.round(f * LARG));
    const cab = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${colunas.map(([t], i) => celula(w[i], texto(t, { b: true, cor: 'FFFFFF', sz: 8, junto }), AZUL)).join('')}</w:tr>`;
    const corpo = linhas.map((l, n) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${l.map((v, i) => celula(w[i], texto(v, { sz: 8, junto }), n % 2 ? AREIA : null)).join('')}</w:tr>`);
    return tabela(w, [cab, ...corpo]) + par('', { junto });
  }

  async function gerar(visita, fotos, config, op) {
    const per = visita.modo === 'per', d = visita.dados;
    const midias = [], rels = [], cab = [];
    let desenho = 0;

    /* Registra a imagem e devolve o desenho em linha, com largura máxima em pontos. */
    function imagem(alvo, bytes, ext, w, h, maxW, maxH = 1e9) {
      const nome = `media/img${midias.length + 1}.${ext}`;
      midias.push(['word/' + nome, bytes]);
      const rId = 'rId' + (alvo.length + 10);
      alvo.push(`<Relationship Id="${rId}" Type="${REL}image" Target="${nome}"/>`);
      const k = Math.min(maxW / w, maxH / h), cx = Math.round(w * k * 12700), cy = Math.round(h * k * 12700), id = ++desenho;
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Imagem ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="img${id}.${ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }
    const bytesDe = async blob => new Uint8Array(await blob.arrayBuffer());
    const figura = async (canvas, maxW, maxH) => par(imagem(rels, await bytesDe(await DESENHOS.blobDe(canvas)), 'png', canvas.width, canvas.height, maxW, maxH), { jc: 'center' });
    const link = (rotulo, url) => {
      const rId = 'rId' + (rels.length + 10);
      rels.push(`<Relationship Id="${rId}" Type="${REL}hyperlink" Target="${x(url)}" TargetMode="External"/>`);
      return par(`<w:hyperlink r:id="${rId}">${run(rotulo, { estilo: 'Hyperlink' })}</w:hyperlink>`);
    };

    await DESENHOS.fontes();
    const c = [];
    c.push(titulo('Identificação'));
    const ident = RELATORIO.identificacao(visita);
    if (ident.length) c.push(tabela([2800, LARG - 2800], ident.map(([r, v]) => `<w:tr>${celula(2800, texto(r, { b: true, cor: CINZA, sz: 9 }))}${celula(LARG - 2800, texto(v))}</w:tr>`), false));
    const onde = RELATORIO.localizacao(visita, fotos);
    if (onde) c.push(link('Ver a localização no Google Maps', EXPORTA.mapsURL(onde)));

    if (per && op.quesitos && String(d.quesitos || '').trim()) c.push(titulo('Quesitos'), ...d.quesitos.split('\n').map(l => texto(l)));
    if (op.anotacoes && visita.anotacoes.length) {
      c.push(titulo('Anotações de campo'));
      visita.anotacoes.forEach(a => c.push(texto(dataHora(a.quando), { sz: 8, cor: CINZA, junto: true }), texto(a.texto, { depois: 160 })));
    }
    if (op.equipamentos && visita.equipamentos.length)
      c.push(titulo('Equipamentos a providenciar'), grade([['Item', 0.78], ['Situação', 0.22]], visita.equipamentos.map(e => [e.nome, e.ok ? 'Providenciado' : 'Pendente'])));

    if (op.planta && visita.planta.paredes.length)
    {
      c.push(titulo('Planta baixa (croqui de levantamento)'), await figura(DESENHOS.planta(visita.planta, 640), 515, 480), texto(RELATORIO.NOTA_PLANTA, { sz: 7.5, cor: CINZA }));
      for (const q of PLANTA.quadros(visita.planta)) c.push(titulo(q.titulo), grade(q.colunas, q.linhas));
    }

    const croquis = (visita.croquis || []).filter(k => k.itens.length);
    if (op.croqui && croquis.length) {
      c.push(titulo('Croquis de campo'));
      for (const k of croquis) c.push(await figura(CROQUI.render(k), 380, 280), texto(k.nome, { sz: 8, cor: CINZA, jc: 'center', depois: 160 }));
    }

    const g = op.perimetro && GEO.calcular(visita.pontos);
    if (g) {
      c.push(titulo('Levantamento por GPS'), await figura(DESENHOS.terreno(g, 640), 515, 420));
      if (g.vertices.length >= 3) c.push(texto(`Área: ${br(g.area)} m² (${br(g.area / 10000, 4)} ha) · Perímetro: ${br(g.perimetro)} m`, { b: true, cor: AZUL }));
      if (g.cruzado) c.push(texto('ATENÇÃO: os lados do polígono se cruzam. A ordem dos vértices está incorreta e a área não é válida.', { b: true, cor: 'A32020' }));
      c.push(grade([['Ponto', 0.1], ['Tipo', 0.14], ['E (m)', 0.15], ['N (m)', 0.17], ['Latitude / Longitude', 0.33], ['Prec.', 0.11]], RELATORIO.linhasPontos(g)));
      if (g.segmentos.length) c.push(grade([['Lado', 0.16], ['Azimute', 0.18], ['Distância (m)', 0.18], ['Confrontante', 0.48]], RELATORIO.linhasLados(g)));
      c.push(texto(RELATORIO.notaGPS(g), { sz: 7.5, cor: CINZA }));
    }

    if (op.fotos && fotos.length) {
      c.push(titulo(per ? 'Registro fotográfico' : 'Relatório fotográfico'));
      const col = op.grande ? 1 : 2, w = Math.floor(LARG / col), maxW = w / 20 - 10, maxH = op.grande ? 300 : 200;
      const celulas = [];
      for (const [i, f] of fotos.entries()) {
        const im = await RELATORIO.jpeg(f.arquivo, op.grande ? 1600 : 1000);
        const legenda = RELATORIO.legenda(f, i + 1, per, op.coordenadas)
          .map(([t, o]) => texto(t, { b: o.f === 'b', sz: o.size, cor: o.color?.slice(1) })).join('');
        celulas.push(celula(w, par(imagem(rels, im.bytes, 'jpeg', im.w, im.h, maxW, maxH), { jc: 'center', junto: true }) + legenda + '<w:p/>'));
      }
      const linhas = [];
      for (let i = 0; i < celulas.length; i += col) {
        const l = celulas.slice(i, i + col);
        while (l.length < col) l.push(celula(w));
        linhas.push(`<w:tr><w:trPr><w:cantSplit/></w:trPr>${l.join('')}</w:tr>`);
      }
      c.push(tabela(Array(col).fill(w), linhas, false), '<w:p/>');
      if (per) c.push(titulo('Integridade dos arquivos fotográficos'),
        texto('Resumo criptográfico SHA-256 de cada arquivo original guardado no aplicativo. Qualquer alteração no arquivo muda o resumo.', { sz: 8, cor: CINZA, junto: true }),
        grade([['Foto', 0.08], ['Arquivo', 0.2], ['SHA-256', 0.72]], fotos.map((f, i) => [String(i + 1), f.nome, f.hash || 'não calculado']), true));
    }

    c.push(par('', { antes: 720, junto: true }), texto('_____________________________________', { jc: 'center', cor: AZUL, junto: true }),
      texto(config.nome, { jc: 'center', b: true, cor: AZUL, sz: 10, junto: true }), texto(config.registro, { jc: 'center', cor: CINZA, sz: 8.5 }));

    /* ---------- cabeçalho e rodapé ---------- */
    const logo = await RELATORIO.jpeg(await (await fetch('img/logo.png')).blob(), 700, 0.92);
    const sub = per ? (d.processo ? 'Processo nº ' + d.processo : d.objeto || '') : [d.cliente, d.projeto].filter(Boolean).join(' · ');
    const tituloDoc = per ? 'RELATÓRIO DE VISTORIA E LEVANTAMENTO' : 'RELATÓRIO DE VISITA TÉCNICA';
    const header = `${CAB}<w:hdr ${NS}>${tabela([3200, LARG - 3200], [`<w:tr>${celula(3200, par(imagem(cab, logo.bytes, 'jpeg', logo.w, logo.h, 110)))}${celula(LARG - 3200,
      texto(tituloDoc, { b: true, cor: AZUL, sz: 12.5, jc: 'right' }) + texto(sub.slice(0, 110), { cor: CINZA, jc: 'right' }))}</w:tr>`], false)}<w:p><w:pPr><w:pStyle w:val="Filete"/></w:pPr></w:p></w:hdr>`;
    const rodape = [config.nome, config.registro, config.cidade, config.telefone, config.email].filter(Boolean).join(' · ');
    const campo = n => `<w:fldSimple w:instr=" ${n} ">${run('1', { sz: 7.5, cor: AZUL })}</w:fldSimple>`;
    const footer = `${CAB}<w:ftr ${NS}>${par(run(rodape, { sz: 7.5, cor: CINZA }), { jc: 'center' })}${par(run('Página ', { sz: 7.5, cor: AZUL }) + campo('PAGE') + run('/', { sz: 7.5, cor: AZUL }) + campo('NUMPAGES'), { jc: 'right' })}</w:ftr>`;

    const documento = `${CAB}<w:document ${NS}><w:body>${c.join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="2100" w:right="800" w:bottom="1200" w:left="800" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;

    const fonte = '<w:rFonts w:ascii="Ubuntu" w:hAnsi="Ubuntu" w:cs="Ubuntu" w:eastAsia="Ubuntu"/>';
    const styles = `${CAB}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${fonte}<w:color w:val="14202E"/><w:sz w:val="19"/><w:szCs w:val="19"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="40" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Ttulo1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pBdr><w:left w:val="single" w:sz="24" w:space="6" w:color="${LARANJA}"/><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${LINHA}"/></w:pBdr><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="${AZUL}"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Filete"><w:name w:val="Filete do cabecalho"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:top w:val="single" w:sz="8" w:space="1" w:color="${AZUL}"/></w:pBdr><w:spacing w:before="60" w:after="0"/></w:pPr><w:rPr><w:sz w:val="8"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1155CC"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;

    const rel = l => `${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.join('')}</Relationships>`;
    const tipo = (parte, t) => `<Override PartName="/word/${parte}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${t}+xml"/>`;
    const arquivos = [
      ['[Content_Types].xml', `${CAB}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${tipo('document', 'document.main')}${tipo('styles', 'styles')}${tipo('header1', 'header')}${tipo('footer1', 'footer')}</Types>`],
      ['_rels/.rels', rel([`<Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/>`])],
      ['word/document.xml', documento],
      ['word/styles.xml', styles],
      ['word/header1.xml', header],
      ['word/footer1.xml', footer],
      ['word/_rels/document.xml.rels', rel([`<Relationship Id="rId1" Type="${REL}styles" Target="styles.xml"/>`, `<Relationship Id="rId2" Type="${REL}header" Target="header1.xml"/>`, `<Relationship Id="rId3" Type="${REL}footer" Target="footer1.xml"/>`, ...rels])],
      ['word/_rels/header1.xml.rels', rel(cab)],
      ...midias,
    ];
    const zip = await ZIP.criar(arquivos);
    return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  return { gerar };
})();
