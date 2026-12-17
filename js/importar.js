'use strict';
/* Lê documentos do processo no próprio aparelho e sugere o preenchimento da aba Dados. Nada é enviado para fora. */
const IMPORTAR = (() => {
  /* Nome próprio: palavras iniciadas em maiúscula, com "da", "de", "dos" e "e" no meio. */
  const NOME = "[A-ZÀ-Ý][\\wÀ-ÿ'’\\-]*(?:[ \\t]+(?:(?:d[aeo]s?|D[AEO]S?|e|E)[ \\t]+)?[A-ZÀ-Ý][\\wÀ-ÿ'’\\-]*)*";
  const achar = (texto, fonte, flags = '') => new RegExp(fonte, flags).exec(texto);
  const limpo = s => String(s || '')
    .split(/,\s*(?:brasileir|inscrit|portador|CPF|CNPJ|RG\b|residente|j[áa] qualificad|pessoa jur)/i)[0]
    .replace(/\s+/g, ' ').replace(/^[\s:\-–]+|[\s,;:.\-–]+$/g, '').slice(0, 300);
  const unicos = l => [...new Set(l.map(limpo).filter(Boolean))];

  function partes(texto, papeisPJe, rotulos) {
    const pje = [...texto.matchAll(new RegExp(`^[ \\t]*([^\\n()]{5,120}?)[ \\t]*\\((?:${papeisPJe})\\)`, 'gim'))].map(m => m[1]);
    if (pje.length) return unicos(pje).join('; ');
    const rot = achar(texto, `^[ \\t]*(?:${rotulos})[ \\t]*[:\\-–][ \\t]*([^\\n]{4,160})$`, 'im');
    return rot ? limpo(rot[1]) : '';
  }

  function quesitos(texto) {
    const linhas = texto.split('\n');
    const blocos = [];
    for (let i = 0; i < linhas.length; i++) {
      const cab = linhas[i].trim();
      if (!/quesitos/i.test(cab) || cab.length > 90) continue;
      const itens = [];
      let anterior = '';
      for (let j = i + 1; j < linhas.length; j++) {
        const l = linhas[j].trim();
        if (/^(nestes termos|termos em que|pede\s+(e\s+espera\s+)?deferimento|p\.\s*deferimento|n\.\s*termos)/i.test(l)) break;
        if (/quesitos/i.test(l) && l.length <= 90 && itens.length) break;
        const num = /^(\d{1,2}|[IVX]{1,5}|[a-z])\s*[.)\-–º°]\s*\S/.test(l);
        if (num) itens.push(l);
        else if (itens.length && l && !/^p[áa]gina\s+\d|^\d+\s*\/\s*\d+$/i.test(l)) {
          // um título em maiúsculas, ou uma linha curta que já fechou a frase, encerra a lista
          if (l.length > 8 && l === l.toUpperCase() && /[A-ZÀ-Ý]{4}/.test(l)) break;
          if (/[?.!;]$/.test(anterior) && anterior.length < 60) break;
          itens[itens.length - 1] += ' ' + l;
        } else if (!itens.length && j - i > 6) break;
        if (l) anterior = l;
      }
      if (itens.length) blocos.push([cab, ...itens].join('\n'));
    }
    return blocos.join('\n\n').slice(0, 8000);
  }

  /* Carimbos e numeração que os tribunais repetem em toda página. */
  const CARIMBO = /^\s*(assinado (eletronicamente|digitalmente)|documento assinado|este documento foi (gerado|assinado)|n[úu]mero do documento:|https?:\/\/|num\.\s*\d+\s*-\s*p[áa]g\.|p[áa]g(ina|\.)\s*\d+|fls?\.\s*\d+|\d+\s*\/\s*\d+\s*$)/i;

  /* Devolve só o que encontrou: { processo, vara, autor, reu, objeto, endereco, cidade, matricula, data, quesitos } */
  function analisar(bruto) {
    const texto = String(bruto).split('\n').filter(l => !CARIMBO.test(l)).join('\n').replace(/\r/g, '').replace(/[  ]+/g, ' ');
    const corrido = texto.replace(/\s+/g, ' ');
    const r = {};

    const p = /(?<!\d)(\d{7})-?(\d{2})\.?(\d{4})\.?(\d)\.?(\d{2})\.?(\d{4})(?!\d)/.exec(corrido);
    if (p) r.processo = `${p[1]}-${p[2]}.${p[3]}.${p[4]}.${p[5]}.${p[6]}`;

    const orgao = /[ÓO]rg[ãa]o julgador[ \t]*:[ \t]*([^\n]{4,120})/i.exec(texto);
    const vara = /((?:\d{1,2}\s*[ªaº]\.?\s*)?vara\s+(?:[úu]nica|c[íi]vel(?:\s+e\s+empresarial)?|criminal|federal|agr[áa]ria|da\s+fazenda\s+p[úu]blica))/i.exec(corrido);
    const comarca = achar(texto, `(?:[Cc]omarca|COMARCA)\\s+(?:de|DE)\\s+(${NOME})`);
    const nomeComarca = comarca && limpo(comarca[1].split(/\s+(?:do\s+Estado|Estado)/i)[0]);
    if (orgao) r.vara = limpo(orgao[1]);
    else if (vara || nomeComarca) r.vara = [vara && limpo(vara[1]), nomeComarca && 'Comarca de ' + nomeComarca].filter(Boolean).join(' · ');

    r.autor = partes(texto, 'AUTOR|AUTORA|REQUERENTE|EXEQUENTE|RECLAMANTE', 'AUTOR(?:A|ES)?|REQUERENTES?|EXEQUENTE|RECLAMANTE|PROMOVENTE');
    if (!r.autor) {
      const q = achar(texto, `(${NOME}),\\s*(?:brasileir[oa]|pessoa\\s+jur[íi]dica)`);
      if (q) r.autor = limpo(q[1]);
    }
    r.reu = partes(texto, 'REU|RÉU|RÉ|REQUERIDO|REQUERIDA|EXECUTADO|RECLAMADO', 'R[ÉE]US?|R[ÉE]|REQUERID[OA]S?|EXECUTAD[OA]|RECLAMAD[OA]|PROMOVID[OA]');
    if (!r.reu) {
      const q = achar(corrido, `(?:[Ee]m\\s+(?:face|desfavor)\\s+de|EM\\s+(?:FACE|DESFAVOR)\\s+DE)\\s+(${NOME})`);
      if (q) r.reu = limpo(q[1]);
    }

    const classe = /^[ \t]*Classe[ \t]*:[ \t]*([^\n]{4,120})/im.exec(texto);
    const assunto = /^[ \t]*Assuntos?[ \t]*:[ \t]*([^\n]{3,160})/im.exec(texto);
    if (classe) r.objeto = [limpo(classe[1]), assunto && limpo(assunto[1])].filter(Boolean).join(' · ');
    else {
      const acao = /(A[ÇC][ÃA]O\s+(?:DE\s+|DECLARAT[ÓO]RIA\s+)?[A-ZÀ-Ý][A-ZÀ-Ý\/ ]{4,90})/.exec(corrido)
        || /(a[çc][ãa]o\s+(?:de\s+)?(?:reintegra[çc][ãa]o\s+de\s+posse|manuten[çc][ãa]o\s+de\s+posse|usucapi[ãa]o|demarca[çc][ãa]o|divis[ãa]o|reivindicat[óo]ria|desapropria[çc][ãa]o|interdito\s+proibit[óo]rio|nuncia[çc][ãa]o\s+de\s+obra\s+nova)[^.,;]{0,60})/i.exec(corrido);
      if (acao) r.objeto = limpo(acao[1]);
    }

    // só o rótulo "do imóvel": um "Endereço:" solto costuma ser o da parte ou do advogado
    const rotulo = /^[ \t]*(?:endere[çc]o|localiza[çc][ãa]o)\s+do\s+(?:im[óo]vel|bem)[^:\n]{0,30}:[ \t]*([^\n]{8,220})$/im.exec(texto);
    const end = /(?:situad[oa]|localizad[oa]|sito|sita)\s+(?:à|na|no|em|a)\s+([^;]{8,220})/i.exec(corrido);
    if (rotulo) r.endereco = limpo(rotulo[1]);
    else if (end) r.endereco = limpo(end[1]
      .split(/,\s*(?:registrad|matriculad|com\s+[áa]rea|medindo|neste\s+munic|conforme|objeto|de\s+propriedade|adquirid)/i)[0]
      .split(/(?<!\b(?:Dr|Dra|Prof|Av|R|Pe|Cel|Sr|Sra|Tv|Trav|Gov|Dep|Sen|Mal|Gen|Cap|Ten|km|n))\.\s+(?=[A-ZÀ-Ý])/)[0]);

    const cid = achar(texto, `(?:[Mm]unic[íi]pio|MUNIC[ÍI]PIO|[Cc]idade|CIDADE|[Cc]omarca|COMARCA)\\s+(?:de|DE)\\s+(${NOME})(?:\\s*[-\\/–,]\\s*(PA\\b|Par[áa]|PARÁ|[A-Z]{2}\\b))?`);
    if (cid) r.cidade = limpo(cid[1].split(/\s+(?:do\s+Estado|Estado)/i)[0]) + (cid[2] ? ' - ' + (/^par/i.test(cid[2]) ? 'PA' : cid[2]) : '');

    const mat = /matr[íi]cula\s*(?:sob\s+(?:o\s+)?)?(?:de\s+)?(?:n\.?\s*[º°o]?\.?\s*|n[úu]mero\s+)?(\d[\d.\-\/]{0,14}\d|\d)/i.exec(corrido);
    if (mat) r.matricula = mat[1];

    const dil = /(?:per[íi]cia|vistoria|dilig[êe]ncia)[^.]{0,90}?(\d{2})\/(\d{2})\/(\d{4})/i.exec(corrido);
    if (dil) r.data = `${dil[3]}-${dil[2]}-${dil[1]}`;

    // "VARA ÚNICA" -> "Vara Única"
    const caso = v => v.replace(/[A-ZÀ-Ý]{2,}/g, (p, i) => /^(PA|TJPA)$/.test(p) ? p : /^(DE|DA|DO|DAS|DOS|E)$/.test(p) && i ? p.toLowerCase() : p[0] + p.slice(1).toLowerCase());
    if (r.vara) r.vara = caso(r.vara);
    if (r.cidade) r.cidade = caso(r.cidade);
    r.quesitos = quesitos(texto);
    return Object.fromEntries(Object.entries(r).filter(([, v]) => v));
  }

  async function textoDocx(blob) {
    const arqs = await ZIP.ler(blob);
    const xml = arqs.get('word/document.xml');
    if (!xml) throw new Error('Arquivo Word sem conteúdo legível.');
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml');
    return [...doc.getElementsByTagName('w:p')].map(p => [...p.getElementsByTagName('*')].map(n =>
      n.nodeName === 'w:t' ? n.textContent : n.nodeName === 'w:tab' && n.parentNode.nodeName === 'w:r' ? '\t' : n.nodeName === 'w:br' ? '\n' : '').join('')).join('\n');
  }

  async function textoPdf(blob) {
    let lib;
    try { lib = await import(new URL('lib/pdf.min.mjs', document.baseURI).href); }
    catch { throw new Error('O leitor de PDF não está instalado. Copie o texto do PDF e cole no campo abaixo.'); }
    lib.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.mjs', document.baseURI).href;
    const tarefa = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
    let doc;
    try { doc = await tarefa.promise; }
    catch (e) { throw new Error(e.name === 'PasswordException' ? 'O PDF tem senha.' : 'Não foi possível abrir o PDF: o arquivo está vazio ou danificado.'); }
    const paginas = [];
    for (let n = 1; n <= Math.min(doc.numPages, 200); n++) {
      const c = await (await doc.getPage(n)).getTextContent();
      // agrupa por altura para reconstruir as linhas
      let linha = '', y = null, out = [];
      for (const i of c.items) {
        if (Math.abs(i.transform[1]) > 0.01) continue; // texto girado na margem (carimbo lateral)
        if (y !== null && Math.abs(i.transform[5] - y) > 3) { out.push(linha); linha = ''; }
        y = i.transform[5];
        linha += i.str + (i.hasEOL ? ' ' : '');
      }
      out.push(linha);
      paginas.push(out.map(l => l.trim()).join('\n'));
    }
    await tarefa.destroy();
    return paginas.join('\n');
  }

  async function texto(arquivo) {
    const nome = arquivo.name.toLowerCase();
    if (nome.endsWith('.docx')) return textoDocx(arquivo);
    if (nome.endsWith('.pdf') || arquivo.type === 'application/pdf') return textoPdf(arquivo);
    if (nome.endsWith('.txt') || arquivo.type.startsWith('text/')) return arquivo.text();
    throw new Error('Formato não lido. Use PDF, Word (.docx) ou texto (.txt).');
  }

  return { analisar, texto };
})();
