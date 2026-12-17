'use strict';
/* Gerador de PDF mínimo, com texto pesquisável na fonte Ubuntu (TrueType embutida). Sem bibliotecas. */

class TTF {
  constructor(buf) {
    this.bytes = new Uint8Array(buf);
    const d = this.d = new DataView(buf);
    const t = {};
    for (let i = 0; i < d.getUint16(4); i++) {
      const o = 12 + i * 16;
      t[String.fromCharCode(...this.bytes.subarray(o, o + 4))] = d.getUint32(o + 8);
    }
    this.upm = d.getUint16(t.head + 18);
    const k = v => Math.round(v * 1000 / this.upm);
    this.bbox = [36, 38, 40, 42].map(o => k(d.getInt16(t.head + o)));
    this.asc = k(d.getInt16(t.hhea + 4));
    this.desc = k(d.getInt16(t.hhea + 6));
    const nh = d.getUint16(t.hhea + 34);
    this.width = g => k(d.getUint16(t.hmtx + 4 * Math.min(g, nh - 1)));
    let sub = null;
    for (let i = 0; i < d.getUint16(t.cmap + 2); i++) {
      const o = t.cmap + 4 + i * 8, plat = d.getUint16(o), at = t.cmap + d.getUint32(o + 4);
      if ((plat === 3 || plat === 0) && d.getUint16(at) === 4) sub = at;
    }
    if (sub === null) throw new Error('Fonte sem tabela cmap compatível');
    this.sub = sub;
    this.cache = new Map();
  }
  glyph(c) {
    if (this.cache.has(c)) return this.cache.get(c);
    const d = this.d, s = this.sub, n = d.getUint16(s + 6);
    let g = 0;
    for (let i = 0; i < n; i += 2) {
      if (d.getUint16(s + 14 + i) < c) continue;
      const ini = d.getUint16(s + 16 + n + i);
      if (ini <= c) {
        const delta = d.getInt16(s + 16 + 2 * n + i), ro = s + 16 + 3 * n + i, off = d.getUint16(ro);
        if (!off) g = (c + delta) & 0xffff;
        else { g = d.getUint16(ro + off + 2 * (c - ini)); if (g) g = (g + delta) & 0xffff; }
      }
      break;
    }
    this.cache.set(c, g);
    return g;
  }
}

class PDF {
  constructor(fontes) {
    this.fontes = Object.entries(fontes).map(([nome, ttf], i) => ({ nome, ttf, id: 'F' + (i + 1), usados: new Map() }));
    this.paginas = [];
    this.imagens = [];
    this.W = 595.28; this.H = 841.89;
    this.addPage();
  }
  addPage() { this.pg = { ops: [] }; this.paginas.push(this.pg); }
  fonte(n) { return this.fontes.find(f => f.nome === n) || this.fontes[0]; }
  static rgb(hex) { return [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '); }
  static limpar(s) { return String(s ?? '').replace(/[ \t]/g, ' ').replace(/[\u0000-\u001f\u200d\ufe0f]/g, ''); }
  /* O que a fonte não tem sairia como quadrado: troca por um equivalente e anota para avisar. */
  static TROCAS = { '⌀': 'Ø', '∅': 'Ø', '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '✓': '(ok)', '✔': '(ok)', '✗': '(x)', '✘': '(x)' };
  static trocados = new Set();
  legivel(s, F) {
    let out = '';
    for (const ch of PDF.limpar(s)) {
      if (F.glyph(ch.codePointAt(0))) { out += ch; continue; }
      PDF.trocados.add(ch);
      out += PDF.TROCAS[ch] ?? '?';
    }
    return out;
  }
  largura(s, f = 'r', tam = 10) {
    const F = this.fonte(f).ttf;
    let w = 0;
    for (const ch of this.legivel(s, F)) w += F.width(F.glyph(ch.codePointAt(0)));
    return w * tam / 1000;
  }
  quebrar(s, f, tam, max) {
    const out = [];
    for (const par of String(s ?? '').split(/\r?\n/)) {
      let linha = '';
      for (let pal of par.split(/ +/)) {
        const teste = linha ? linha + ' ' + pal : pal;
        if (this.largura(teste, f, tam) <= max) { linha = teste; continue; }
        if (linha) out.push(linha);
        while (this.largura(pal, f, tam) > max && pal.length > 1) {
          let n = pal.length - 1;
          while (n > 1 && this.largura(pal.slice(0, n), f, tam) > max) n--;
          out.push(pal.slice(0, n)); pal = pal.slice(n);
        }
        linha = pal;
      }
      out.push(linha);
    }
    return out;
  }
  text(s, x, y, o = {}) {
    const { f = 'r', size = 10, color = '#14202E', align = 'left' } = o;
    const F = this.fonte(f);
    s = this.legivel(s, F.ttf);
    if (!s) return;
    if (align !== 'left') x -= this.largura(s, f, size) / (align === 'center' ? 2 : 1);
    let hex = '';
    for (const ch of s) {
      const c = ch.codePointAt(0), g = F.ttf.glyph(c);
      F.usados.set(g, c);
      hex += g.toString(16).padStart(4, '0');
    }
    this.pg.ops.push(`BT /${F.id} ${size} Tf ${PDF.rgb(color)} rg ${x.toFixed(2)} ${(this.H - y).toFixed(2)} Td <${hex}> Tj ET`);
  }
  line(x1, y1, x2, y2, color = '#243956', w = 1) {
    this.pg.ops.push(`${PDF.rgb(color)} RG ${w} w ${x1.toFixed(2)} ${(this.H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(this.H - y2).toFixed(2)} l S`);
  }
  rect(x, y, w, h, { fill, stroke, lw = 1 } = {}) {
    let s = '';
    if (fill) s += `${PDF.rgb(fill)} rg `;
    if (stroke) s += `${PDF.rgb(stroke)} RG ${lw} w `;
    s += `${x.toFixed(2)} ${(this.H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`;
    this.pg.ops.push(s);
  }
  image(img, x, y, w, h) {
    let i = this.imagens.indexOf(img);
    if (i < 0) i = this.imagens.push(img) - 1;
    this.pg.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.H - y - h).toFixed(2)} cm /I${i} Do Q`);
  }

  /* Área clicável que abre um endereço. */
  link(x, y, w, h, url) {
    (this.pg.links ||= []).push({ r: [x, this.H - y - h, x + w, this.H - y], url });
  }

  async output() {
    const enc = new TextEncoder(), partes = [], offs = [];
    let len = 0, n = 2;
    const push = u => { partes.push(u); len += u.length; };
    const str = s => push(enc.encode(s));
    const obj = (id, corpo) => { offs[id] = len; str(`${id} 0 obj\n${corpo}\nendobj\n`); };
    const stream = (id, dict, dados) => {
      offs[id] = len; str(`${id} 0 obj\n<< ${dict} /Length ${dados.length} >>\nstream\n`); push(dados); str('\nendstream\nendobj\n');
    };
    const deflate = async u => typeof CompressionStream === 'undefined' ? null
      : new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const comprimido = async (id, dict, u) => {
      const z = await deflate(u);
      stream(id, dict + (z ? ' /Filter /FlateDecode' : ''), z || u);
    };
    str('%PDF-1.6\n%âãÏÓ\n');

    const fontRefs = [];
    for (const F of this.fontes) {
      if (!F.usados.size) continue;
      const [t0, cid, desc, file, uni] = [++n, ++n, ++n, ++n, ++n];
      const nome = 'Ubuntu-' + F.nome.toUpperCase();
      const gl = [...F.usados.keys()].sort((a, b) => a - b);
      obj(t0, `<< /Type /Font /Subtype /Type0 /BaseFont /${nome} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${uni} 0 R >>`);
      obj(cid, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${nome} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /CIDToGIDMap /Identity /W [${gl.map(g => `${g} [${F.ttf.width(g)}]`).join(' ')}] >>`);
      obj(desc, `<< /Type /FontDescriptor /FontName /${nome} /Flags 32 /FontBBox [${F.ttf.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${F.ttf.asc} /Descent ${F.ttf.desc} /CapHeight 700 /StemV 80 /FontFile2 ${file} 0 R >>`);
      await comprimido(file, `/Length1 ${F.ttf.bytes.length}`, F.ttf.bytes);
      const h = v => v.toString(16).padStart(4, '0');
      const u16 = c => c > 0xffff ? h(0xd800 + ((c - 0x10000) >> 10)) + h(0xdc00 + ((c - 0x10000) & 1023)) : h(c);
      let cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n';
      for (let i = 0; i < gl.length; i += 100) {
        const bloco = gl.slice(i, i + 100);
        cmap += `${bloco.length} beginbfchar\n${bloco.map(g => `<${h(g)}> <${u16(F.usados.get(g))}>`).join('\n')}\nendbfchar\n`;
      }
      cmap += 'endcmap CMapName currentdict /CMap defineresource pop end end';
      await comprimido(uni, '', enc.encode(cmap));
      fontRefs.push(`/${F.id} ${t0} 0 R`);
    }
    const imgRefs = [];
    this.imagens.forEach((im, i) => {
      const id = ++n;
      stream(id, `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, im.bytes);
      imgRefs.push(`/I${i} ${id} 0 R`);
    });
    const kids = [];
    for (const p of this.paginas) {
      const id = ++n, cont = ++n;
      const escPdf = u => String(u).replace(/[\\()]/g, '\\$&');
      const notas = (p.links || []).map(l => `<< /Type /Annot /Subtype /Link /Rect [${l.r.map(v => v.toFixed(2)).join(' ')}] /Border [0 0 0] /A << /S /URI /URI (${escPdf(l.url)}) >> >>`);
      obj(id, `<< /Type /Page${notas.length ? ` /Annots [${notas.join(' ')}]` : ''} /Parent 2 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << ${fontRefs.join(' ')} >> /XObject << ${imgRefs.join(' ')} >> >> /Contents ${cont} 0 R >>`);
      await comprimido(cont, '', enc.encode(p.ops.join('\n')));
      kids.push(`${id} 0 R`);
    }
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`);
    const xref = len;
    let x = `xref\n0 ${n + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= n; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    str(`${x}trailer\n<< /Size ${n + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(partes, { type: 'application/pdf' });
  }
}
