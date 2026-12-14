'use strict';
/* Telas e navegação. */

(() => {
  const MODOS = {
    arq: {
      nome: 'Arquitetura', sub: 'Visitas técnicas e levantamentos',
      titulo: d => d.cliente || d.projeto || 'Visita sem nome',
      campos: [['cliente', 'Cliente'], ['projeto', 'Projeto'], ['servico', 'Serviço', 'select', ['Levantamento cadastral', 'Visita técnica de obra', 'Vistoria', 'Briefing no local', 'Outro']],
        ['endereco', 'Endereço'], ['cidade', 'Cidade / UF'], ['contato', 'Contato'], ['data', 'Data', 'date'], ['hora', 'Horário', 'time'],
        ['presentes', 'Presentes', 'area'], ['objeto', 'Objetivo da visita', 'area']],
      equipamentos: ['Trena a laser', 'Trena de 8 m', 'Trena de fibra 50 m', 'Nível e prumo', 'Prancheta e croqui', 'Celular carregado e power bank', 'Projeto impresso', 'EPI (capacete e botas)'],
      vazioObs: 'Ex.: infiltração na parede do fundo, pé-direito 2,80 m',
    },
    per: {
      nome: 'Perícia Judicial', sub: 'Vistoria de imóveis em litígio',
      titulo: d => d.processo ? 'Proc. ' + d.processo : d.autor ? d.autor + ' × ' + (d.reu || '?') : 'Perícia sem número',
      campos: [['processo', 'Processo nº'], ['vara', 'Vara / Comarca'], ['autor', 'Autor(es)'], ['reu', 'Réu(s)'],
        ['papel', 'Atuação', 'select', ['Perito do juízo', 'Assistente técnico', 'Perícia particular']],
        ['objeto', 'Objeto da perícia', 'area'], ['endereco', 'Endereço do imóvel'], ['cidade', 'Cidade / UF'], ['matricula', 'Matrícula / registro'],
        ['data', 'Data da diligência', 'date'], ['hora', 'Horário', 'time'], ['presentes', 'Presentes (partes, advogados, assistentes)', 'area'],
        ['instrumentos', 'Instrumentos utilizados (marca e modelo)', 'area'], ['condicoes', 'Condições do local (clima, acesso)', 'area']],
      equipamentos: ['Trena a laser', 'Trena de fibra 50 m', 'Receptor GPS / GNSS', 'Drone e baterias', 'Celular carregado e power bank', 'Piquetes e tinta de marcação', 'Prancheta e croqui', 'Cópia dos quesitos e do despacho', 'Matrícula / planta do imóvel', 'EPI (botas e perneira)', 'Água, protetor solar e repelente'],
      vazioObs: 'Descreva o que se vê. Ex.: cerca de arame com 4 fios',
    },
  };
  const PADRAO = { k: 'perfil', nome: 'Jander Canto', registro: 'Arquiteto e Urbanista · CAU/PA A320194-5', cidade: 'Óbidos - PA', telefone: '(93) 99142-8501', email: '' };
  const PONTOS = { vertice: 'Vértice da divisa', marco: 'Marco', benfeitoria: 'Benfeitoria', foto: 'Ponto de foto', outro: 'Outro' };

  const view = $('#view'), barra = $('#barra');
  let visita = null, editorPlanta = null, urls = [], fila = Promise.resolve();

  const salvar = () => {
    if (!visita) return fila;
    visita.atualizado = Date.now();
    const v = structuredClone(visita);
    return fila = fila.then(() => DB.put('visitas', v)).catch(e => avisar('Não foi possível salvar: ' + e.message + '. Exporte um backup e libere espaço.'));
  };
  const perfil = async () => ({ ...PADRAO, ...(await DB.get('config', 'perfil')) });
  const urlDe = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };

  /* ---------- diálogos ---------- */
  function avisar(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(t._id); t._id = setTimeout(() => t.hidden = true, 4500);
  }
  let fecharDialogo = null;
  function perguntar(titulo, campos, apagavel = false, ok = 'Confirmar') {
    return new Promise(res => {
      const d = $('#dialogo');
      d.innerHTML = `<form><h3>${esc(titulo)}</h3>
        ${campos.map(c => `<label>${esc(c.r)}<input name="${c.n}" value="${esc(c.v)}" inputmode="${c.modo || 'text'}" autocomplete="off"></label>`).join('')}
        <div class="linha">${apagavel ? '<button class="b perigo" value="apagar">Apagar</button>' : ''}
        <span class="esp"></span><button class="b" value="cancelar" formnovalidate>Cancelar</button><button class="b forte" value="ok" data-ok>${esc(ok)}</button></div></form>`;
      const form = d.querySelector('form');
      let aberto = true;
      const fim = valor => {
        if (!aberto) return;
        aberto = false; fecharDialogo = null;
        if (d.open) d.close();
        if (valor === 'apagar') return res({ apagar: true });
        if (valor !== 'ok') return res(null);
        res(Object.fromEntries(campos.map(c => [c.n, form.elements[c.n].value])));
      };
      fecharDialogo = () => fim('cancelar');
      // Resolve no próprio envio: o evento "close" do <dialog> pode atrasar ou nem chegar.
      form.onsubmit = e => { e.preventDefault(); fim(e.submitter?.value); };
      form.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); form.querySelector('[data-ok]').click(); } };
      d.oncancel = e => { e.preventDefault(); fim('cancelar'); };
      d.showModal();
      d.querySelector('input')?.select();
    });
  }
  const confirmar = async (titulo, ok = 'Apagar') => !!(await perguntar(titulo, [], false, ok));

  /* ---------- ditado por voz ---------- */
  const Voz = window.SpeechRecognition || window.webkitSpeechRecognition;
  const campoTexto = (nome, rotulo, valor, dica = '') => `<label>${esc(rotulo)}
    <span class="voz"><textarea name="${nome}" rows="3" placeholder="${esc(dica)}">${esc(valor)}</textarea>
    ${Voz ? '<button type="button" class="mic" aria-label="Ditar">🎤</button>' : ''}</span></label>`;
  let reco = null;
  document.addEventListener('click', e => {
    const b = e.target.closest('.mic');
    if (!b) return;
    e.preventDefault();
    if (reco) return reco.stop();
    const ta = b.parentElement.querySelector('textarea');
    reco = new Voz(); reco.lang = 'pt-BR'; reco.continuous = false;
    reco.onresult = ev => {
      ta.value = (ta.value ? ta.value.trimEnd() + ' ' : '') + ev.results[0][0].transcript;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };
    reco.onerror = () => avisar('Ditado indisponível (costuma precisar de internet). Use o microfone do teclado.');
    reco.onend = () => { b.classList.remove('gravando'); reco = null; };
    b.classList.add('gravando'); reco.start();
  });

  /* ---------- moldura ---------- */
  function topo(titulo, voltar, acao = '') {
    barra.innerHTML = `${voltar != null ? `<a class="volta" href="${voltar}" aria-label="Voltar">‹</a>` : '<img src="img/monograma.png" alt="" class="mono">'}
      <strong>${esc(titulo)}</strong>${acao}`;
  }

  /* ---------- início e listas ---------- */
  async function telaInicio() {
    const vs = await DB.all('visitas');
    topo('jcanto campo', null, '<a class="acao" href="#/perfil">Perfil</a>');
    view.innerHTML = `<img class="marca" src="img/logo.png" alt="Jander Canto, Arquiteto">
      ${Object.entries(MODOS).map(([k, m]) => `<a class="modo" href="#/m/${k}">
        <span><b>${m.nome}</b><small>${m.sub}</small></span><em>${vs.filter(v => v.modo === k).length}</em></a>`).join('')}
      <label class="b largo arquivo">Restaurar backup (.zip)<input type="file" accept=".zip,application/zip" id="imp"></label>
      <p class="nota">Os dados ficam somente neste aparelho. Ao fim de cada visita, exporte o backup.</p>
      ${await navigator.storage?.persisted?.() ? '' : '<p class="nota">O navegador ainda não garante a guarda destes dados. Instale o app na tela inicial e não limpe os dados do navegador.</p>'}`;
    $('#imp').onchange = e => e.target.files[0] && importar(e.target.files[0]);
  }

  async function telaLista(modo) {
    const m = MODOS[modo];
    const vs = (await DB.all('visitas')).filter(v => v.modo === modo).sort((a, b) => b.atualizado - a.atualizado);
    topo(m.nome, '#/');
    view.innerHTML = `<button class="b forte largo" id="nova">+ Nova ${modo === 'per' ? 'perícia' : 'visita'}</button>
      ${vs.map(v => `<a class="item" href="#/v/${v.id}"><b>${esc(m.titulo(v.dados))}</b>
        <small>${esc(v.dados.endereco || 'Sem endereço')} · ${esc((v.dados.data || '').split('-').reverse().join('/'))}</small></a>`).join('')
      || '<p class="vazio">Nada registrado ainda.</p>'}`;
    $('#nova').onclick = async () => {
      const agora = new Date(), p2 = n => String(n).padStart(2, '0');
      visita = {
        id: uid(), modo, criado: Date.now(),
        dados: { data: `${agora.getFullYear()}-${p2(agora.getMonth() + 1)}-${p2(agora.getDate())}`, hora: `${p2(agora.getHours())}:${p2(agora.getMinutes())}` },
        equipamentos: m.equipamentos.map(nome => ({ id: uid(), nome, ok: false })),
        anotacoes: [], planta: PLANTA.vazia(), pontos: [],
      };
      await salvar();
      location.hash = `#/v/${visita.id}/dados`;
    };
  }

  /* ---------- painel da visita ---------- */
  async function telaVisita() {
    const m = MODOS[visita.modo], fotos = await DB.fotos(visita.id);
    const feitos = visita.equipamentos.filter(e => e.ok).length;
    const bloco = (rota, t, s) => `<a class="bloco" href="#/v/${visita.id}/${rota}"><b>${t}</b><small>${s}</small></a>`;
    topo(m.titulo(visita.dados), '#/m/' + visita.modo);
    view.innerHTML = `<div class="grade">
      ${bloco('dados', 'Dados', visita.modo === 'per' ? 'Processo e diligência' : 'Cliente e projeto')}
      ${bloco('fotos', 'Fotos', `${fotos.length} registrada(s)`)}
      ${bloco('planta', 'Planta baixa', `${visita.planta.paredes.length} parede(s)`)}
      ${bloco('gps', 'Terreno por GPS', `${visita.pontos.length} ponto(s)`)}
      ${bloco('equipamentos', 'Equipamentos', `${feitos} de ${visita.equipamentos.length} prontos`)}
      ${bloco('notas', 'Anotações', `${visita.anotacoes.length} nota(s)`)}
      ${bloco('relatorio', 'Relatório PDF', 'Gerar e compartilhar')}
      </div>
      <button class="b largo" id="exp">Exportar backup (.zip)</button>
      <button class="b largo perigo" id="apagar">Apagar esta ${visita.modo === 'per' ? 'perícia' : 'visita'}</button>`;
    $('#exp').onclick = () => exportar(fotos);
    $('#apagar').onclick = async () => {
      if (!await confirmar('Apagar os dados e as fotos? Não há como desfazer.')) return;
      for (const f of fotos) await DB.del('fotos', f.id);
      await fila; await DB.del('visitas', visita.id);
      const modo = visita.modo; visita = null; location.hash = '#/m/' + modo;
    };
  }

  function telaDados() {
    const m = MODOS[visita.modo], d = visita.dados;
    topo('Dados', '#/v/' + visita.id);
    view.innerHTML = `<form id="f">${m.campos.map(([n, r, t, ops]) => {
      if (t === 'area') return campoTexto(n, r, d[n] || '');
      if (t === 'select') return `<label>${r}<select name="${n}"><option value=""></option>${ops.map(o => `<option ${d[n] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
      return `<label>${r}<input name="${n}" type="${t || 'text'}" value="${esc(d[n] || '')}"></label>`;
    }).join('')}</form><p class="nota">Salvo automaticamente.</p>`;
    const f = $('#f');
    f.onsubmit = e => e.preventDefault();
    f.oninput = e => { if (e.target.name) { d[e.target.name] = e.target.value; salvar(); } };
  }

  /* ---------- fotos ---------- */
  const posicao = () => new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
  });
  async function sha256(blob) {
    if (!crypto.subtle) return '';
    const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  async function miniatura(blob) {
    const bmp = await createImageBitmap(blob);
    const k = 360 / Math.max(bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.75));
  }
  async function adicionarFotos(arquivos, origem) {
    const atuais = await DB.fotos(visita.id);
    let ordem = atuais.length ? atuais[atuais.length - 1].ordem : 0;
    avisar(origem === 'camera' ? 'Salvando foto e buscando GPS…' : 'Importando fotos…');
    const gps = origem === 'camera' ? posicao() : Promise.resolve(null);
    for (const arq of arquivos) {
      try {
        const id = uid();
        const foto = {
          id, visitaId: visita.id, ordem: ++ordem, origem, arquivo: arq, mini: await miniatura(arq), hash: await sha256(arq),
          nome: `foto-${String(ordem).padStart(3, '0')}.${(arq.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`,
          quando: origem === 'galeria' && arq.lastModified ? arq.lastModified : Date.now(),
          lat: null, lon: null, prec: null, titulo: '', obs: '', situacao: '', relator: '',
        };
        await DB.put('fotos', foto);
        if (origem === 'camera') {
          location.hash = `#/v/${visita.id}/foto/${id}`;
          gps.then(async c => {
            if (!c) return avisar('Foto salva sem coordenada. Verifique o GPS e a permissão de localização.');
            const onde = { lat: c.latitude, lon: c.longitude, prec: c.accuracy };
            await DB.patch('fotos', id, onde);
            const el = $('#coord');
            if (el && el.dataset.id === id) el.textContent = textoCoord(onde);
          }).catch(e => avisar('Não foi possível gravar a coordenada: ' + e.message));
          return;
        }
      } catch (e) { avisar(`Falha ao guardar ${arq.name}: ${e.message}`); }
    }
    rotear();
  }

  const textoCoord = f => f.lat != null ? `${f.lat.toFixed(6)}, ${f.lon.toFixed(6)} (± ${br(f.prec, 0)} m)` : 'Sem coordenada';

  async function telaFotos() {
    const fotos = await DB.fotos(visita.id);
    topo(`Fotos (${fotos.length})`, '#/v/' + visita.id);
    view.innerHTML = `<div class="linha">
        <label class="b forte arquivo cresce">📷 Tirar foto<input type="file" accept="image/*" capture="environment" id="cam"></label>
        <label class="b arquivo">Galeria<input type="file" accept="image/*" multiple id="gal"></label></div>
      <div class="fotos">${fotos.map((f, i) => `<a href="#/v/${visita.id}/foto/${f.id}"><img src="${urlDe(f.mini)}" alt="">
        <span>${i + 1}. ${esc(f.titulo || f.obs || 'Sem legenda')}</span></a>`).join('')}</div>
      ${fotos.length ? '' : '<p class="vazio">Nenhuma foto ainda.</p>'}`;
    $('#cam').onchange = e => e.target.files.length && adicionarFotos([...e.target.files], 'camera');
    $('#gal').onchange = e => e.target.files.length && adicionarFotos([...e.target.files], 'galeria');
  }

  async function telaFoto(id) {
    const f = await DB.get('fotos', id);
    if (!f) return location.replace(`#/v/${visita.id}/fotos`);
    const per = visita.modo === 'per';
    const ops = per ? ['Constatado no local', 'Relato de terceiros'] : ['Conforme', 'Não conforme'];
    topo('Dados da foto', `#/v/${visita.id}/fotos`);
    view.innerHTML = `<img class="grande" src="${urlDe(f.arquivo)}" alt="">
      <p class="nota">${dataHora(f.quando)}<br><span id="coord" data-id="${f.id}">${textoCoord(f)}</span></p>
      <form id="f">
        <label>${per ? 'Ponto / local' : 'Ambiente'}<input name="titulo" value="${esc(f.titulo)}" placeholder="${per ? 'Ex.: P1, cerca dos fundos' : 'Ex.: Cozinha'}"></label>
        ${campoTexto('obs', 'Observações', f.obs, MODOS[visita.modo].vazioObs)}
        <fieldset><legend>${per ? 'Fonte da informação' : 'Situação'}</legend>
          ${['', ...ops].map(o => `<label class="opc"><input type="radio" name="situacao" value="${o}" ${f.situacao === o ? 'checked' : ''}>${o || 'Não marcar'}</label>`).join('')}</fieldset>
        ${per ? `<label>Quem relatou<input name="relator" value="${esc(f.relator)}"></label>` : ''}
      </form>
      <button class="b forte largo" id="ok">Concluir</button>
      <button class="b largo perigo" id="del">Apagar foto</button>`;
    let t;
    const gravar = () => DB.patch('fotos', f.id, { titulo: f.titulo, obs: f.obs, situacao: f.situacao, relator: f.relator }).catch(e => avisar('Não foi possível salvar: ' + e.message));
    $('#f').oninput = e => { if (!e.target.name) return; f[e.target.name] = e.target.value; clearTimeout(t); t = setTimeout(gravar, 250); };
    $('#f').onsubmit = e => e.preventDefault();
    $('#ok').onclick = async () => { clearTimeout(t); await gravar(); location.hash = `#/v/${visita.id}/fotos`; };
    $('#del').onclick = async () => {
      if (!await confirmar('Apagar esta foto? Não há como desfazer.')) return;
      clearTimeout(t); await DB.del('fotos', f.id); location.hash = `#/v/${visita.id}/fotos`;
    };
  }

  /* ---------- planta ---------- */
  async function telaPlanta() {
    topo('Planta baixa', '#/v/' + visita.id);
    const temAR = await AR.disponivel();
    // o canvas não redesenha sozinho quando a fonte chega: carrega antes
    await Promise.all(['400 12px Ubuntu', '500 12px Ubuntu', '700 13px Ubuntu'].map(t => document.fonts.load(t))).catch(() => { });
    view.innerHTML = `<div class="planta">
      <div class="ferramentas" id="ferr">
        ${[['mover', 'Mover / editar'], ['parede', 'Parede'], ['retangulo', 'Ambiente por medida'], ['porta', 'Porta'], ['janela', 'Janela'], ['nome', 'Nome']]
        .map(([m, t], i) => `<button data-m="${m}" class="${i ? '' : 'ativa'}">${t}</button>`).join('')}
      </div>
      <div class="status"><span id="st"></span><span id="dica">Arraste para mover, dois dedos para zoom, toque para editar.</span></div>
      <canvas id="cv"></canvas>
      <div class="ferramentas">
        <button id="ar1">Medir com a câmera (AR)</button><button id="desf">Desfazer</button><button id="enq">Enquadrar</button><button id="dxf">Exportar DXF</button>
      </div></div>`;
    const dicas = {
      mover: 'Toque numa parede para digitar a medida da trena.', parede: 'Toque canto por canto. Toque no último ponto para encerrar.',
      retangulo: 'Toque onde fica o canto superior esquerdo.', porta: 'Toque na parede.', janela: 'Toque na parede.', nome: 'Toque dentro do ambiente.',
    };
    editorPlanta = PLANTA.editor($('#cv'), visita.planta, { perguntar, avisar, salvar, status: t => $('#st').textContent = t });
    $('#ferr').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      $('#ferr .ativa').classList.remove('ativa'); b.classList.add('ativa');
      $('#dica').textContent = dicas[b.dataset.m];
      editorPlanta.modo(b.dataset.m);
    };
    $('#desf').onclick = () => editorPlanta.desfazer();
    $('#enq').onclick = () => editorPlanta.enquadrar();
    $('#dxf').onclick = () => {
      if (!visita.planta.paredes.length) return avisar('Desenhe a planta antes de exportar.');
      baixar(new Blob([PLANTA.dxf(visita.planta)], { type: 'application/dxf' }), `planta-${slug(MODOS[visita.modo].titulo(visita.dados))}.dxf`);
    };
    $('#ar1').onclick = async () => {
      if (!temAR) return avisar('Este aparelho ou navegador não tem medição em AR. É preciso Chrome no Android com ARCore, em endereço https. Desenhe à mão ou use "Ambiente por medida".');
      try {
        const pts = await AR.medir();
        if (!pts) return;
        const r = await perguntar('Ambiente medido', [{ n: 'nome', r: 'Nome do ambiente', v: '' }, { n: 'esq', r: 'Forçar ângulos retos? (s/n)', v: 's' }]);
        if (!r) return;
        editorPlanta.addContorno(PLANTA.regularizar(pts, /^s/i.test(r.esq.trim())), r.nome.trim());
        avisar('Medida em AR é aproximada. Confira cada parede com a trena.');
      } catch (e) { avisar(e.message); }
    };
  }

  /* ---------- terreno por GPS ---------- */
  function mediaGPS(segundos, progresso) {
    return new Promise((res, rej) => {
      const l = [];
      const w = navigator.geolocation.watchPosition(p => { l.push(p.coords); progresso(l.length, p.coords.accuracy); },
        e => { if (e.code === 1) { fim(); rej(new Error('Permita o acesso à localização.')); } }, { enableHighAccuracy: true, maximumAge: 0 });
      const t = setTimeout(() => {
        fim();
        if (!l.length) return rej(new Error('Sem sinal de GPS. Vá para céu aberto e tente de novo.'));
        const peso = c => 1 / Math.max(c.accuracy, 1) ** 2, soma = l.reduce((s, c) => s + peso(c), 0);
        res({
          lat: l.reduce((s, c) => s + c.latitude * peso(c), 0) / soma,
          lon: l.reduce((s, c) => s + c.longitude * peso(c), 0) / soma,
          prec: l.map(c => c.accuracy).sort((a, b) => a - b)[Math.floor(l.length / 2)], leituras: l.length,
        });
      }, segundos * 1000);
      const fim = () => { clearTimeout(t); navigator.geolocation.clearWatch(w); };
    });
  }

  function telaGPS() {
    topo('Terreno por GPS', '#/v/' + visita.id);
    const pts = visita.pontos, g = GEO.calcular(pts);
    view.innerHTML = `<p class="nota">Fique parado em cada ponto. O app faz a média das leituras de 15 segundos. Marque os vértices na ordem do contorno.</p>
      <div class="linha"><select id="tipo">${Object.entries(PONTOS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <button class="b forte cresce" id="marcar">Marcar ponto aqui</button></div>
      <p id="prog" class="nota"></p>
      ${g && g.vertices.length >= 3 ? `<div class="resumo"><b>${br(g.area)} m²</b> (${br(g.area / 10000, 4)} ha) · perímetro ${br(g.perimetro)} m<br>
        <small>${g.precisao ? `Aproximado. Precisão do aparelho: até ± ${br(g.precisao, 1)} m.` : 'Calculado a partir de coordenadas digitadas.'}</small></div>` : ''}
      ${g && g.cruzado ? '<p class="alerta">Os lados se cruzam: corrija a ordem dos vértices.</p>' : ''}
      ${pts.map((p, i) => `<div class="item ponto" data-i="${i}"><button class="abre"><b>${esc(p.nome)}</b> ${PONTOS[p.tipo]}
        <small>${p.lat.toFixed(7)}, ${p.lon.toFixed(7)} · ${p.prec ? '± ' + br(p.prec, 1) + ' m (' + p.leituras + ' leit.)' : 'digitado'}${p.confrontante ? ' · conf. ' + esc(p.confrontante) : ''}</small></button>
        <button class="sobe" ${i ? '' : 'disabled'} aria-label="Subir">↑</button></div>`).join('')}
      <div class="linha"><button class="b cresce" id="manual">Digitar coordenada</button>
      <button class="b" id="csv">CSV</button><button class="b" id="gpx">GPX</button></div>`;
    const proximoNome = tipo => {
      const pre = { vertice: 'P', marco: 'M', benfeitoria: 'B', foto: 'F', outro: 'X' }[tipo];
      let n = 1;
      while (pts.some(p => p.nome === pre + n)) n++;
      return pre + n;
    };
    const novo = (dados, tipo) => { pts.push({ nome: proximoNome(tipo), tipo, confrontante: '', quando: Date.now(), ...dados }); salvar(); rotear(); };
    $('#marcar').onclick = async e => {
      const b = e.target, tipo = $('#tipo').value, rota = location.hash;
      b.disabled = true;
      try {
        const r = await mediaGPS(15, (n, a) => $('#prog') && ($('#prog').textContent = `Lendo… ${n} leitura(s), precisão ± ${br(a, 1)} m`));
        if (location.hash !== rota) return avisar('Ponto descartado: você saiu da tela durante a leitura.');
        novo(r, tipo);
      } catch (err) { avisar(err.message); b.disabled = false; $('#prog').textContent = ''; }
    };
    $('#manual').onclick = async () => {
      const r = await perguntar('Coordenada em graus decimais', [{ n: 'lat', r: 'Latitude (sul é negativo)', v: '-' }, { n: 'lon', r: 'Longitude (oeste é negativo)', v: '-' }]);
      if (!r) return;
      const lat = Number(r.lat.trim().replace(',', '.')), lon = Number(r.lon.trim().replace(',', '.'));
      if (!r.lat.trim() || !r.lon.trim() || !(Math.abs(lat) <= 84 && Math.abs(lon) <= 180) || !lat || !lon) return avisar('Coordenada inválida.');
      novo({ lat, lon, prec: 0 }, $('#tipo').value);
    };
    view.querySelectorAll('.ponto').forEach(el => {
      const i = +el.dataset.i, p = pts[i];
      el.querySelector('.sobe').onclick = () => { [pts[i - 1], pts[i]] = [pts[i], pts[i - 1]]; salvar(); rotear(); };
      el.querySelector('.abre').onclick = async () => {
        const r = await perguntar('Ponto ' + p.nome, [{ n: 'nome', r: 'Nome', v: p.nome }, { n: 'conf', r: 'Confrontante no lado que sai deste ponto', v: p.confrontante }], true);
        if (!r) return;
        if (r.apagar) pts.splice(i, 1); else { p.nome = r.nome.trim() || p.nome; p.confrontante = r.conf.trim(); }
        salvar(); rotear();
      };
    });
    const nomeArq = 'pontos-' + slug(MODOS[visita.modo].titulo(visita.dados));
    $('#csv').onclick = () => pts.length ? baixar(new Blob([GEO.csv(pts)], { type: 'text/csv' }), nomeArq + '.csv') : avisar('Sem pontos.');
    $('#gpx').onclick = () => pts.length ? baixar(new Blob([GEO.gpx(pts)], { type: 'application/gpx+xml' }), nomeArq + '.gpx') : avisar('Sem pontos.');
  }

  /* ---------- equipamentos e anotações ---------- */
  function telaEquipamentos() {
    topo('Equipamentos a providenciar', '#/v/' + visita.id);
    const l = visita.equipamentos;
    view.innerHTML = `${l.map((e, i) => `<div class="check ${e.ok ? 'ok' : ''}"><label><input type="checkbox" data-i="${i}" ${e.ok ? 'checked' : ''}>${esc(e.nome)}</label>
        <button data-del="${i}" aria-label="Remover">×</button></div>`).join('')}
      <form class="linha" id="add"><input name="n" placeholder="Outro equipamento" class="cresce"><button class="b forte">Incluir</button></form>`;
    view.querySelectorAll('[data-i]').forEach(c => c.onchange = () => { l[c.dataset.i].ok = c.checked; salvar(); c.closest('.check').classList.toggle('ok', c.checked); });
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { l.splice(b.dataset.del, 1); salvar(); rotear(); });
    $('#add').onsubmit = e => {
      e.preventDefault();
      const nome = e.target.n.value.trim();
      if (nome) { l.push({ id: uid(), nome, ok: false }); salvar(); rotear(); }
    };
  }

  function telaNotas() {
    topo('Anotações', '#/v/' + visita.id);
    const l = visita.anotacoes;
    view.innerHTML = `<form id="add">${campoTexto('t', 'Nova anotação', '', 'Observações e lembretes diversos')}<button class="b forte largo">Guardar anotação</button></form>
      ${l.map((a, i) => `<div class="item nota-item"><small>${dataHora(a.quando)}</small><p>${esc(a.texto)}</p>
        <div class="linha"><span class="esp"></span><button class="b" data-ed="${i}">Editar</button><button class="b perigo" data-del="${i}">Apagar</button></div></div>`).reverse().join('')}`;
    const ta = view.querySelector('textarea');
    ta.value = visita.rascunho || '';
    ta.oninput = () => { visita.rascunho = ta.value; salvar(); };
    $('#add').onsubmit = e => {
      e.preventDefault();
      if (!ta.value.trim()) return;
      l.push({ id: uid(), texto: ta.value.trim(), quando: Date.now() });
      visita.rascunho = ''; salvar(); rotear();
    };
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (await confirmar('Apagar esta anotação?')) { l.splice(b.dataset.del, 1); salvar(); rotear(); }
    });
    view.querySelectorAll('[data-ed]').forEach(b => b.onclick = async () => {
      const a = l[b.dataset.ed];
      const r = await perguntar('Editar anotação', [{ n: 't', r: 'Texto', v: a.texto }]);
      if (r && r.t.trim()) { a.texto = r.t.trim(); salvar(); rotear(); }
    });
  }

  /* ---------- relatório ---------- */
  function telaRelatorio() {
    const per = visita.modo === 'per';
    topo('Relatório PDF', '#/v/' + visita.id);
    const opc = (n, t, m) => `<label class="opc"><input type="checkbox" name="${n}" ${m ? 'checked' : ''}>${t}</label>`;
    view.innerHTML = `<form id="f"><fieldset><legend>Incluir no relatório</legend>
      ${opc('fotos', 'Fotos', true)}${opc('coordenadas', 'Coordenadas nas fotos', true)}${opc('planta', 'Planta baixa', true)}${opc('perimetro', 'Levantamento por GPS', true)}
      ${opc('anotacoes', 'Anotações de campo', !per)}${opc('equipamentos', 'Lista de equipamentos', false)}${opc('grande', 'Fotos grandes (uma por linha)', false)}
      </fieldset></form>
      ${per ? '<p class="nota">Anotações ficam de fora por padrão: costumam ser de uso interno do perito.</p>' : ''}
      <button class="b forte largo" id="gerar">Gerar PDF</button><div id="saida"></div>`;
    $('#gerar').onclick = async e => {
      const b = e.target, form = $('#f').elements;
      b.disabled = true; b.textContent = 'Gerando…';
      try {
        const op = Object.fromEntries(['fotos', 'coordenadas', 'planta', 'perimetro', 'anotacoes', 'equipamentos', 'grande'].map(k => [k, form[k].checked]));
        await fila;
        const pdf = await RELATORIO.gerar(visita, await DB.fotos(visita.id), await perfil(), op);
        const nome = `relatorio-${slug(MODOS[visita.modo].titulo(visita.dados))}.pdf`;
        const arq = new File([pdf], nome, { type: 'application/pdf' });
        const pode = navigator.canShare && navigator.canShare({ files: [arq] });
        $('#saida').innerHTML = `<div class="resumo">PDF pronto (${br(pdf.size / 1048576, 1)} MB).</div>
          <div class="linha"><button class="b forte cresce" id="bx">Salvar no celular</button>${pode ? '<button class="b cresce" id="sh">Compartilhar</button>' : ''}</div>`;
        $('#bx').onclick = () => baixar(pdf, nome);
        if (pode) $('#sh').onclick = () => navigator.share({ files: [arq], title: nome }).catch(() => { });
        window.ultimoPDF = pdf;
      } catch (err) { console.error(err); avisar('Erro ao gerar o PDF: ' + err.message); }
      b.disabled = false; b.textContent = 'Gerar PDF';
    };
  }

  /* ---------- perfil e backup ---------- */
  async function telaPerfil() {
    const p = await perfil();
    topo('Perfil profissional', '#/');
    view.innerHTML = `<form id="f">${[['nome', 'Nome'], ['registro', 'Título e registro'], ['cidade', 'Cidade'], ['telefone', 'Telefone'], ['email', 'E-mail (aparece no rodapé do PDF)']]
      .map(([n, r]) => `<label>${r}<input name="${n}" value="${esc(p[n])}"></label>`).join('')}</form><p class="nota">Salvo automaticamente.</p>`;
    $('#f').oninput = e => { p[e.target.name] = e.target.value; DB.put('config', p); };
    $('#f').onsubmit = e => e.preventDefault();
  }

  async function exportar(fotos) {
    try {
      avisar('Montando o backup…');
      const meta = fotos.map(({ arquivo, mini, ...m }) => ({ ...m, tipo: arquivo.type }));
      const arqs = [['dados.json', JSON.stringify({ app: 'jcanto-campo', versao: 1, visita, fotos: meta }, null, 2)]];
      fotos.forEach(f => arqs.push(['fotos/' + f.nome, f.arquivo]));
      if (fotos.length) arqs.push(['hashes-sha256.txt', fotos.map(f => `${f.hash}  fotos/${f.nome}`).join('\n') + '\n']);
      if (visita.planta.paredes.length) arqs.push(['planta.dxf', PLANTA.dxf(visita.planta)]);
      if (visita.pontos.length) arqs.push(['pontos.csv', GEO.csv(visita.pontos)], ['pontos.gpx', GEO.gpx(visita.pontos)]);
      baixar(await ZIP.criar(arqs), `backup-${slug(MODOS[visita.modo].titulo(visita.dados))}.zip`);
    } catch (e) { avisar('Falha no backup: ' + e.message); }
  }
  async function importar(zip) {
    try {
      const arqs = await ZIP.ler(zip);
      const j = JSON.parse(new TextDecoder().decode(arqs.get('dados.json') || new Uint8Array()));
      if (j.app !== 'jcanto-campo' || !MODOS[j.visita?.modo] || !/^[a-z0-9]+$/.test(j.visita.id)) throw new Error('não é um backup deste app');
      const existe = await DB.get('visitas', j.visita.id);
      if (existe && !await confirmar('Esta visita já existe no aparelho. Substituir pelos dados do backup?', 'Substituir')) return;
      const novas = [];
      for (const m of j.fotos) {
        const u = arqs.get('fotos/' + m.nome);
        if (!u || !/^[a-z0-9]+$/.test(m.id)) throw new Error('foto ausente no backup: ' + m.nome);
        const { tipo, ...resto } = m;
        const arquivo = new Blob([u], { type: tipo });
        novas.push({ ...resto, visitaId: j.visita.id, arquivo, mini: await miniatura(arquivo) });
      }
      for (const f of await DB.fotos(j.visita.id)) await DB.del('fotos', f.id);
      for (const f of novas) await DB.put('fotos', f);
      await DB.put('visitas', j.visita);
      avisar('Backup restaurado.');
      location.hash = '#/v/' + j.visita.id;
    } catch (e) { avisar('Não foi possível restaurar: ' + e.message); }
  }

  /* ---------- rotas ---------- */
  let vez = 0;
  async function rotear() {
    const minha = ++vez;
    const [, a, id, tela, extra] = location.hash.split('/');
    editorPlanta?.destruir(); editorPlanta = null;
    reco?.stop();
    urls.forEach(URL.revokeObjectURL); urls = [];
    fecharDialogo?.();
    await fila;
    if (a === 'v') {
      if (!visita || visita.id !== id) visita = await DB.get('visitas', id);
      if (minha !== vez) return;
      if (!visita) return location.replace('#/');
    } else visita = null;
    document.body.classList.toggle('tela-planta', tela === 'planta');
    if (a === 'm' && MODOS[id]) await telaLista(id);
    else if (a === 'perfil') await telaPerfil();
    else if (a === 'v') {
      const t = { dados: telaDados, fotos: telaFotos, foto: () => telaFoto(extra), planta: telaPlanta, gps: telaGPS, equipamentos: telaEquipamentos, notas: telaNotas, relatorio: telaRelatorio }[tela] || telaVisita;
      await t();
    } else await telaInicio();
    window.scrollTo(0, 0);
  }
  addEventListener('hashchange', rotear);
  rotear().catch(e => { view.textContent = 'Erro ao abrir o app: ' + e.message; });

  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
})();
