'use strict';
/* Telas e navegação. */

(() => {
  const VERSAO_APP = '2.4';
  const NOME_APP = 'JC ARQ Levantamentos';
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
        ['instrumentos', 'Instrumentos utilizados (marca e modelo)', 'area'], ['condicoes', 'Condições do local (clima, acesso)', 'area'], ['quesitos', 'Quesitos', 'area']],
      equipamentos: ['Trena a laser', 'Trena de fibra 50 m', 'Receptor GPS / GNSS', 'Drone e baterias', 'Celular carregado e power bank', 'Piquetes e tinta de marcação', 'Prancheta e croqui', 'Cópia dos quesitos e do despacho', 'Matrícula / planta do imóvel', 'EPI (botas e perneira)', 'Água, protetor solar e repelente'],
      vazioObs: 'Descreva o que se vê. Ex.: cerca de arame com 4 fios',
    },
  };
  const PADRAO = { k: 'perfil', nome: 'Jander Canto', registro: 'Arquiteto e Urbanista · CAU/PA A320194-5', cidade: 'Óbidos - PA', telefone: '(93) 99142-8501', email: '' };
  const PREF_PADRAO = { k: 'prefs', coord: 'dec', segundos: 15, tipo: 'vertice', shp: 'geo', confirmar: true, driveClientId: '' };
  const PONTOS = { vertice: 'Vértice da divisa', marco: 'Marco', benfeitoria: 'Benfeitoria', foto: 'Ponto de foto', outro: 'Outro' };

  const view = $('#view'), barra = $('#barra');
  let visita = null, editorPlanta = null, editorCroqui = null, gravacao = null, pref = { ...PREF_PADRAO }, urls = [], fila = Promise.resolve();

  const salvar = () => {
    if (!visita) return fila;
    visita.atualizado = Date.now();
    const v = structuredClone(visita);
    return fila = fila.then(() => DB.put('visitas', v)).catch(e => avisar('Não foi possível salvar: ' + e.message + '. Exporte um backup e libere espaço.'));
  };
  const perfil = async () => ({ ...PADRAO, ...(await DB.get('config', 'perfil')) });
  const salvarPref = () => DB.put('config', pref).catch(e => avisar(e.message));
  const urlDe = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  const entregar = (blob, nome) => ENTREGA.abrir(blob, nome, pref, avisar);
  const nomeBase = () => slug(MODOS[visita.modo].titulo(visita.dados));

  /* ---------- diálogos ---------- */
  function avisar(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(t._id); t._id = setTimeout(() => t.hidden = true, Math.max(4500, msg.length * 70));
  }
  let fecharDialogo = null;
  function perguntar(titulo, campos, apagavel = false, ok = 'Confirmar') {
    return new Promise(res => {
      const d = $('#dialogo');
      d.innerHTML = `<form><h3>${esc(titulo)}</h3>
        ${campos.map(c => `<label>${esc(c.r)}${c.linhas ? `<textarea name="${c.n}" rows="${c.linhas}">${esc(c.v)}</textarea>` : `<input name="${c.n}" value="${esc(c.v)}" inputmode="${c.modo || 'text'}" autocomplete="off">`}</label>`).join('')}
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
      form.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); form.querySelector('[data-ok]').click(); } };
      d.oncancel = e => { e.preventDefault(); fim('cancelar'); };
      d.showModal();
      d.querySelector('input')?.select();
    });
  }
  const confirmar = async (titulo, ok = 'Apagar') => !!(await perguntar(titulo, [], false, ok));

  /* Diálogo preso ao rodapé, para a planta continuar aparecendo em cima. */
  function folha(html, ligar) {
    return new Promise(res => {
      const d = $('#dialogo');
      fecharDialogo?.();
      d.classList.add('folha');
      d.innerHTML = html;
      let aberto = true;
      const fim = valor => {
        if (!aberto) return;
        aberto = false; fecharDialogo = null;
        VOZ.parar(); // encerra um ditado aberto dentro da ficha
        d.classList.remove('folha');
        if (d.open) d.close();
        res(valor);
      };
      fecharDialogo = () => fim(null);
      d.oncancel = e => { e.preventDefault(); fim(null); };
      ligar(d.querySelector('form'), fim);
      d.showModal();
      d.scrollTop = 0;
      document.activeElement?.blur(); // não abrir o teclado antes de a pessoa escolher o campo
    });
  }
  /* campos: {n, r, v, tipo: 'numero' | 'lista' | 'area' | 'marca'}. Devolve {acao, v}, {apagar} ou null. */
  function ficha(titulo, campos, acoes = [], apagavel = true) {
    const campo = c => {
      const v = c.v ?? '';
      if (c.tipo === 'area') return campoTexto(c.n, c.r, v);
      if (c.tipo === 'marca') return `<label class="opc"><input type="checkbox" name="${c.n}" ${c.v ? 'checked' : ''}>${esc(c.r)}</label>`;
      if (c.tipo === 'lista') return `<label>${esc(c.r)}<select name="${c.n}"><option value="">Não informado</option>${
        [...new Set([...c.opcoes, v].filter(Boolean))].map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      return `<label>${esc(c.r)}<input name="${c.n}" value="${esc(v)}" inputmode="${c.tipo === 'numero' ? 'decimal' : 'text'}" autocomplete="off"></label>`;
    };
    return folha(`<form><h3>${esc(titulo)}</h3>
      ${acoes.length ? `<div class="acoes">${acoes.map(([a, r]) => `<button class="b" value="${a}">${r}</button>`).join('')}</div>` : ''}
      ${campos.map(campo).join('')}
      <div class="linha fim">${apagavel ? '<button class="b perigo" value="apagar">Apagar</button>' : ''}<span class="esp"></span>
      <button class="b" value="cancelar" formnovalidate>Cancelar</button><button class="b forte" value="ok" data-ok>OK</button></div></form>`, (form, fim) => {
      form.onsubmit = e => {
        e.preventDefault();
        const acao = e.submitter?.value || 'ok';
        if (acao === 'cancelar') return fim(null);
        if (acao === 'apagar') return fim({ apagar: true });
        VOZ.parar(); // o trecho ainda sendo ditado entra no campo antes da leitura
        fim({ acao, v: Object.fromEntries(campos.map(c => [c.n, c.tipo === 'marca' ? form.elements[c.n].checked : form.elements[c.n].value])) });
      };
      form.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); form.querySelector('[data-ok]').click(); } };
    });
  }
  /* grupos: [[título, [[id, rótulo]]]]. Devolve o id escolhido ou null. */
  const escolher = (titulo, grupos) => folha(`<form><h3>${esc(titulo)}</h3>
    ${grupos.map(([g, itens]) => `${g ? `<h4>${esc(g)}</h4>` : ''}<div class="escolhas">${itens.map(([id, r]) => `<button class="b" value="${id}">${esc(r)}</button>`).join('')}</div>`).join('')}
    <div class="linha fim"><span class="esp"></span><button class="b" value="">Cancelar</button></div></form>`, (form, fim) => {
    form.onsubmit = e => { e.preventDefault(); fim(e.submitter?.value || null); };
  });

  /* menus suspensos: abrir um fecha os outros; tocar fora fecha todos */
  document.addEventListener('click', e => {
    document.querySelectorAll('details.menu[open]').forEach(m => { if (!m.contains(e.target) || e.target.closest('.menu-itens button, .menu-itens a')) m.open = false; });
  });

  /* Aviso com várias linhas, que fica na tela até a pessoa fechar. */
  function explicar(titulo, texto) {
    const d = $('#dialogo');
    fecharDialogo?.();
    d.innerHTML = `<form method="dialog"><h3>${esc(titulo)}</h3><p style="white-space:pre-line">${esc(texto)}</p>
      <div class="linha"><span class="esp"></span><button class="b forte">Entendi</button></div></form>`;
    d.oncancel = null;
    fecharDialogo = () => { fecharDialogo = null; if (d.open) d.close(); };
    d.showModal();
  }
  /* Com uma ficha aberta o aviso fica dentro dela: por baixo não apareceria, e outro diálogo apagaria o que foi digitado. */
  const avisarVoz = msg => {
    const d = $('#dialogo');
    if (!d.open) return msg.includes('\n') ? explicar('Microfone', msg) : avisar(msg);
    let p = d.querySelector('.aviso-ficha');
    if (!p) {
      p = document.createElement('p');
      p.className = 'aviso-ficha';
      const rodape = d.querySelector('form > .linha:last-child');
      rodape ? rodape.before(p) : d.append(p);
    }
    p.textContent = msg;
    p.scrollIntoView({ block: 'center' });
  };
  const gravandoAgora = () => gravacao && (avisar('Pare a gravação antes: o celular não grava e transcreve ao mesmo tempo.'), true);

  /* ---------- ditado por voz ---------- */
  const campoTexto = (nome, rotulo, valor, dica = '') => `<label>${esc(rotulo)}
    <span class="voz"><textarea name="${nome}" rows="3" placeholder="${esc(dica)}">${esc(valor)}</textarea>
    <button type="button" class="mic" aria-label="Ditar por voz">🎤</button></span></label>`;
  document.addEventListener('click', e => {
    const b = e.target.closest('.mic');
    if (!b) return;
    e.preventDefault();
    if (gravandoAgora()) return;
    VOZ.ditar(b, b.parentElement.querySelector('textarea'), avisarVoz);
  });

  /* ---------- moldura ---------- */
  function topo(titulo, voltar, acao = '') {
    barra.className = '';
    barra.innerHTML = `${voltar != null ? `<a class="volta" href="${voltar}" aria-label="Voltar">‹</a>` : '<img src="img/monograma.png" alt="" class="mono">'}
      <strong>${esc(titulo)}</strong>${acao}`;
  }

  /* ---------- início e listas ---------- */
  const ICONES = {
    arq: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m8 12 2 2m1-5 2 2m1-5 2 2"/>',
    per: '<path d="M12 3v18M7 21h10M5 7h14"/><path d="m5 7-3 7h6zm14 0-3 7h6z"/>',
  };
  const icone = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[k]}</svg>`;
  const contar = (n, um, varios) => n ? `${n} ${n === 1 ? um : varios}` : 'Começar';

  async function telaInicio() {
    const vs = await DB.all('visitas'), p = await perfil();
    // a última aberta (tirar foto não muda "atualizado"); sem registro, a alterada por último
    const aberta = (await DB.get('config', 'ultima'))?.id;
    const ultima = vs.find(v => v.id === aberta) || [...vs].sort((a, b) => b.atualizado - a.atualizado)[0];
    const agora = new Date(), h = agora.getHours();
    const saudacao = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
    const hoje = agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    barra.className = 'capa';
    barra.innerHTML = `<a class="acao" href="#/perfil">Perfil</a>
      <img src="img/monograma-claro.png" alt="Jander Canto, Arquiteto">
      <h1>JC ARQ</h1><span>LEVANTAMENTOS</span>`;
    view.innerHTML = `<p class="ola"><b>${saudacao}, ${esc(p.nome.trim().split(/\s+/)[0] || 'arquiteto')}</b><small>${hoje[0].toUpperCase() + hoje.slice(1)}</small></p>
      ${ultima && MODOS[ultima.modo] ? `<a class="continuar" href="#/v/${ultima.id}"><small>Continuar última ${ultima.modo === 'per' ? 'perícia' : 'visita'}</small><b>${esc(MODOS[ultima.modo].titulo(ultima.dados))}</b></a>` : ''}
      ${Object.entries(MODOS).map(([k, m]) => `<a class="modo ${k}" href="#/m/${k}">${icone(k)}<b>${m.nome}</b><small>${m.sub}</small>
        <em>${contar(vs.filter(v => v.modo === k).length, k === 'per' ? 'perícia' : 'visita', k === 'per' ? 'perícias' : 'visitas')}</em></a>`).join('')}
      <label class="b largo arquivo">Restaurar backup (.zip)<input type="file" accept=".zip,application/zip" id="imp"></label>
      <p class="nota">Os dados ficam somente neste aparelho. Ao fim de cada visita, exporte o backup.</p>
      ${await navigator.storage?.persisted?.() ? '' : '<p class="nota">O navegador ainda não garante a guarda destes dados. Instale o app na tela inicial e não limpe os dados do navegador.</p>'}
      <p class="nota versao">${NOME_APP} · Versão ${VERSAO_APP}</p>`;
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
    $('#nova').onclick = async e => {
      e.currentTarget.disabled = true; // dois toques rápidos criavam duas visitas
      const agora = new Date(), p2 = n => String(n).padStart(2, '0');
      visita = {
        id: uid(), modo, criado: Date.now(),
        dados: { data: `${agora.getFullYear()}-${p2(agora.getMonth() + 1)}-${p2(agora.getDate())}`, hora: `${p2(agora.getHours())}:${p2(agora.getMinutes())}` },
        equipamentos: m.equipamentos.map(nome => ({ id: uid(), nome, ok: false })),
        anotacoes: [], planta: PLANTA.vazia(), pontos: [], croquis: [],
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
      ${bloco('croquis', 'Croqui à mão', `${visita.croquis.length} folha(s)`)}
      ${bloco('gps', 'Terreno por GPS', `${visita.pontos.length} ponto(s)`)}
      ${bloco('equipamentos', 'Equipamentos', `${feitos} de ${visita.equipamentos.length} prontos`)}
      ${bloco('notas', 'Anotações', `${visita.anotacoes.length} nota(s) · transcrever`)}
      ${visita.modo === 'per' ? bloco('importar', 'Importar processo', 'Preenche os dados') : ''}
      ${bloco('relatorio', 'Relatório', 'PDF ou Word')}
      </div>
      <button class="b largo" id="exp">Exportar backup (.zip)</button>
      <button class="b largo perigo" id="apagar">Apagar esta ${visita.modo === 'per' ? 'perícia' : 'visita'}</button>`;
    $('#exp').onclick = () => exportar(fotos);
    $('#apagar').onclick = async () => {
      if (!await confirmar('Apagar os dados, as fotos e os anexos? Não há como desfazer.')) return;
      for (const f of fotos) await DB.del('fotos', f.id);
      for (const a of await DB.arquivos(visita.id)) await DB.del('arquivos', a.id);
      await fila; await DB.del('visitas', visita.id);
      const modo = visita.modo; visita = null; location.hash = '#/m/' + modo;
    };
  }

  function telaDados() {
    const m = MODOS[visita.modo], d = visita.dados;
    topo('Dados', '#/v/' + visita.id);
    view.innerHTML = `${visita.modo === 'per' ? `<a class="b largo" href="#/v/${visita.id}/importar">Preencher a partir de documento do processo</a>` : ''}
      <form id="f">${m.campos.map(([n, r, t, ops]) => {
      if (t === 'area') return campoTexto(n, r, d[n] || '');
      if (t === 'select') return `<label>${r}<select name="${n}"><option value=""></option>${ops.map(o => `<option ${d[n] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
      return `<label>${r}<input name="${n}" type="${t || 'text'}" value="${esc(d[n] || '')}"></label>`;
    }).join('')}</form><p class="nota">Salvo automaticamente.</p>`;
    const f = $('#f');
    f.onsubmit = e => e.preventDefault();
    f.oninput = e => { if (e.target.name) { d[e.target.name] = e.target.value; salvar(); } };
  }

  /* ---------- importação de documentos do processo ---------- */
  async function telaImportar() {
    const anexos = await DB.arquivos(visita.id, 'anexo'), id = visita.id;
    topo('Importar processo', `#/v/${id}/dados`);
    view.innerHTML = `<p class="nota">O documento é lido no próprio aparelho: nada é enviado para fora. Folha digitalizada como imagem não tem texto e não pode ser lida.</p>
      <label class="b forte largo arquivo">Escolher documento (PDF, Word ou texto)<input type="file" multiple id="doc" accept=".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label>
      <label>Ou cole aqui o texto copiado do processo<textarea id="colado" rows="4"></textarea></label>
      <button class="b largo" id="ler">Analisar o texto colado</button>
      <div id="achados"></div>
      ${anexos.length ? '<h4>Documentos guardados nesta perícia</h4>' : ''}
      ${anexos.map(a => `<div class="item anexo" data-id="${a.id}"><b>${esc(a.nome)}</b><small>${br(a.blob.size / 1024, 0)} KB · ${dataHora(a.quando)}</small>
        <div class="linha"><button class="b cresce" data-a="abrir">Abrir</button><button class="b" data-a="reler">Analisar</button><button class="b perigo" data-a="apagar">Apagar</button></div></div>`).join('')}`;

    const sugerir = texto => {
      const alvo = $('#achados');
      if (!alvo || visita?.id !== id) return;
      if (texto.replace(/\s/g, '').length < 40) return alvo.innerHTML = '<p class="alerta">Não há texto para ler. Se for um documento escaneado (imagem), digite os dados ou cole o texto de outra fonte.</p>';
      const achados = IMPORTAR.analisar(texto), campos = MODOS.per.campos.filter(([n]) => achados[n]);
      if (!campos.length) return alvo.innerHTML = '<p class="alerta">Li o documento, mas não reconheci nenhum dado. Preencha a aba Dados à mão.</p>';
      alvo.innerHTML = `<h4>Encontrado no documento</h4><p class="nota">Confira cada item. Só o que estiver marcado será gravado.</p>
        <form id="sug">${campos.map(([n, r]) => {
        const atual = String(visita.dados[n] || '').trim(), longo = n === 'quesitos';
        return `<div class="sugestao"><label class="opc"><input type="checkbox" data-n="${n}" ${atual || n === 'data' ? '' : 'checked'}>${r}</label>
            ${atual ? `<small>Atual: ${esc(atual.slice(0, 120))}</small>` : ''}
            <textarea name="${n}" rows="${longo ? 8 : 2}">${esc(achados[n])}</textarea></div>`;
      }).join('')}<button class="b forte largo">Aplicar os marcados</button></form>`;
      $('#sug').onsubmit = e => {
        e.preventDefault();
        const marcados = [...e.target.querySelectorAll('[data-n]:checked')];
        marcados.forEach(c => { visita.dados[c.dataset.n] = e.target.elements[c.dataset.n].value.trim(); });
        salvar(); avisar(`${marcados.length} campo(s) preenchido(s).`);
        location.hash = `#/v/${id}/dados`;
      };
      alvo.scrollIntoView({ behavior: 'smooth' });
    };
    const lerArquivos = async arquivos => {
      $('#achados').innerHTML = '<p class="nota">Lendo…</p>';
      const textos = [], erros = [];
      for (const a of arquivos) {
        try { textos.push(await IMPORTAR.texto(a)); } catch (e) { erros.push(`${a.name}: ${e.message}`); }
      }
      sugerir(textos.join('\n'));
      if (erros.length) avisar(erros.join(' '));
    };

    $('#doc').onchange = async e => {
      const escolhidos = [...e.target.files];
      if (!escolhidos.length) return;
      let novos = 0;
      for (const a of escolhidos) {
        try {
          const hash = await sha256(a);
          if (anexos.some(x => x.hash && x.hash === hash)) continue;
          await DB.put('arquivos', { id: uid(), visitaId: id, classe: 'anexo', nome: a.name, blob: a, hash, quando: Date.now() });
          novos++;
        } catch (err) { avisar('Não foi possível guardar o documento: ' + err.message); }
      }
      if (novos) await telaImportar();
      lerArquivos(escolhidos);
    };
    $('#ler').onclick = () => sugerir($('#colado').value);
    view.querySelectorAll('.anexo').forEach(el => el.onclick = async e => {
      const acao = e.target.closest('button')?.dataset.a, a = anexos.find(x => x.id === el.dataset.id);
      if (acao === 'abrir') entregar(a.blob, a.nome);
      if (acao === 'reler') lerArquivos([new File([a.blob], a.nome, { type: a.blob.type })]);
      if (acao === 'apagar' && await confirmar('Apagar este documento do app?')) { await DB.del('arquivos', a.id); rotear(); }
    });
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
    const bmp = await createImageBitmap(blob).catch(() => { throw new Error('a imagem não abre (arquivo danificado ou formato não aceito; use JPG ou PNG).'); });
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
            if (el && el.dataset.id === id) el.innerHTML = textoCoord(onde);
          }).catch(e => avisar('Não foi possível gravar a coordenada: ' + e.message));
          return;
        }
      } catch (e) { avisar(`Falha ao guardar ${arq.name}: ${e.message}`); }
    }
    rotear();
  }

  /* coordenada no formato escolhido nas preferências */
  function gms(v, pos, neg) {
    const t = Math.round(Math.abs(v) * 360000), d = Math.floor(t / 360000), m = Math.floor(t % 360000 / 6000);
    return `${d}°${String(m).padStart(2, '0')}'${((t % 6000) / 100).toFixed(2).padStart(5, '0')}"${v < 0 ? neg : pos}`;
  }
  function formatar(p) {
    if (pref.coord === 'gms') return `${gms(p.lat, 'N', 'S')} ${gms(p.lon, 'L', 'O')}`;
    if (pref.coord === 'utm') { const z = GEO.fuso(p.lon), u = GEO.utm(p.lat, p.lon, z); return `${z}${p.lat < 0 ? 'S' : 'N'} E ${br(u.E)} N ${br(u.N)}`; }
    return `${p.lat.toFixed(7)}, ${p.lon.toFixed(7)}`;
  }
  const ancora = (p, rotulo, texto, classe = '') => {
    const url = EXPORTA.linkMapa(p, rotulo);
    // "geo:" abre o app de mapas direto; em nova aba sobraria uma página em branco
    return `<a class="${classe}" href="${esc(url)}" ${url.startsWith('geo:') ? '' : 'target="_blank" rel="noopener"'}>${texto}</a>`;
  };
  const textoCoord = f => f.lat != null ? `${esc(formatar(f))} (± ${br(f.prec, 0)} m) · ${ancora(f, 'Foto', 'Abrir no Maps')}` : 'Sem coordenada';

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
    const rota = location.hash, temAR = await AR.disponivel();
    // o canvas não redesenha sozinho quando a fonte chega: carrega antes
    await DESENHOS.fontes();
    if (location.hash !== rota) return;
    view.innerHTML = `<div class="planta">
      <div class="ferramentas" id="ferr">
        ${[['mover', 'Editar'], ['arrastar', 'Arrastar'], ['movel', 'Móveis'], ['porta', 'Porta'], ['janela', 'Janela'], ['linha', 'Linha aux.'], ['nota', 'Nota'], ['mao', 'À mão'], ['parede', 'Parede'], ['retangulo', 'Por medida'], ['vao', 'Vão livre'], ['ponto', 'Pontos'], ['nome', 'Ambiente']]
        .map(([m, t], i) => `<button data-m="${m}" class="${i ? '' : 'ativa'}">${t}</button>`).join('')}
      </div>
      <div class="status"><span id="st"></span><span id="dica"></span></div>
      <canvas id="cv"></canvas>
      <div class="ferramentas acoes-planta">
        <button id="desf">Desfazer</button><button id="esq">Alinhar 90°</button><button id="enq">Enquadrar</button><button id="deq">Decalque</button><button id="maisp">Mais ⋯</button>
      </div></div>`;
    const dicas = {
      mover: 'Toque em qualquer item para editar. Arraste móveis e notas.', arrastar: 'Arraste cantos, paredes, portas, janelas e móveis.',
      mao: 'Desenhe o contorno com um dedo: os traços viram paredes retas. Dois dedos movem.',
      parede: 'Toque canto por canto. Toque no último ponto para encerrar.',
      retangulo: 'Toque onde fica o canto superior esquerdo.', porta: 'Toque na parede. Numa porta já colocada, toque para editar.',
      janela: 'Toque na parede. Numa janela já colocada, toque para editar.', vao: 'Toque na parede.', nome: 'Toque dentro do ambiente.',
      linha: 'Toque no início e no fim da linha tracejada. Toque numa linha para editar.', nota: 'Toque onde fica a observação.',
      escala: 'Toque nas duas pontas de uma parede cuja medida você sabe.', foto: 'Arraste para posicionar a foto do croqui.',
    };
    $('#dica').textContent = dicas.mover;
    editorPlanta = PLANTA.editor($('#cv'), visita.planta, { perguntar, ficha, avisar, salvar, status: t => $('#st').textContent = t, posicionou: () => ativar('mover'),
      escalou: () => ativar('parede', 'Desenhe as paredes por cima. Depois, em Decalque, oculte a foto e digite as medidas.') });
    const ativar = (m, dica, item) => {
      $('#ferr .ativa')?.classList.remove('ativa'); $(`#ferr [data-m="${m}"]`)?.classList.add('ativa'); // escala e foto não têm botão
      $('#dica').textContent = dica || dicas[m];
      editorPlanta.modo(m, item);
    };
    $('#ferr').onclick = async e => {
      const m = e.target.closest('button')?.dataset.m;
      if (!m) return;
      if (m !== 'movel' && m !== 'ponto') return ativar(m);
      const id = await escolher(m === 'movel' ? 'Qual móvel?' : 'Qual ponto?', m === 'movel' ? MOBILIA.moveis() : MOBILIA.pontos());
      if (location.hash !== rota) return;
      if (!id) return ativar('mover');
      ativar(m, `Toque onde fica: ${MOBILIA.de(id).nome}. Arraste para ajustar; toque na peça para editar.`, id);
    };
    $('#esq').onclick = () => editorPlanta.esquadrar();
    $('#desf').onclick = () => editorPlanta.desfazer();
    $('#enq').onclick = () => editorPlanta.enquadrar();
    const exportarDXF = () => {
      if (!visita.planta.paredes.length) return avisar('Desenhe a planta antes de exportar.');
      entregar(new Blob([PLANTA.dxf(visita.planta)], { type: 'application/dxf' }), `planta-${nomeBase()}.dxf`);
    };
    const exportarImagem = async () => {
      if (!visita.planta.paredes.length) return avisar('Desenhe a planta antes de exportar.');
      await DESENHOS.fontes();
      entregar(await DESENHOS.blobDe(DESENHOS.planta(visita.planta, 900)), `planta-${nomeBase()}.png`);
    };
    const camadas = async () => {
      const ver = visita.planta.ver || {};
      const nomes = [['cotas', 'Medidas das paredes'], ['codigos', 'Códigos de portas e janelas'], ['moveis', 'Móveis'], ['pontos', 'Pontos de instalação'], ['linhas', 'Linhas auxiliares'], ['notas', 'Notas']];
      const r = await ficha('Mostrar na planta', nomes.map(([n, t]) => ({ n, r: t, v: ver[n] !== false, tipo: 'marca' })), [], false);
      if (r && location.hash === rota) editorPlanta.camadas(r.v);
    };
    const verQuadros = () => {
      const q = PLANTA.quadros(visita.planta);
      if (!q.length) return avisar('Ainda não há portas, janelas, ambientes, móveis ou notas.');
      explicar('Quadros da planta', q.map(t => t.titulo.toUpperCase() + '\n' + t.linhas.map(l => l.map((v, i) => v === '—' ? '' : t.colunas[i][0] === 'Qtd.' ? v + ' un.' : v).filter(Boolean).join(' · ')).join('\n')).join('\n\n'));
    };
    const medirAR = async () => {
      if (!temAR) return avisar('Este aparelho ou navegador não tem medição em AR. É preciso Chrome no Android com ARCore, em endereço https. Desenhe à mão ou use "Por medida".');
      try {
        const pts = await AR.medir();
        if (!pts) return;
        const r = await perguntar('Ambiente medido', [{ n: 'nome', r: 'Nome do ambiente', v: '' }, { n: 'esq', r: 'Forçar ângulos retos? (s/n)', v: 's' }]);
        if (!r) return;
        editorPlanta.addContorno(PLANTA.regularizar(pts, /^s/i.test(r.esq.trim())), r.nome.trim());
        avisar('Medida em AR é aproximada. Confira cada parede com a trena.');
      } catch (e) { avisar(e.message); }
    };
    /* Decalque: a foto do croqui fica em "arquivos" (entra no backup); a posição, em planta.fundo. */
    const v = visita, editor = editorPlanta, aqui = () => location.hash === rota && editorPlanta === editor;
    const fotosFundo = () => DB.arquivos(v.id, 'fundo');
    const mostrarFundo = async blob => {
      const bmp = await createImageBitmap(blob);
      if (!aqui()) { bmp.close(); return false; }
      editor.fundo(bmp); editor.enquadrar();
      return true;
    };
    const novoFundo = async arq => {
      let bmp;
      try { bmp = await createImageBitmap(arq); } catch { return avisar('Não consegui abrir essa imagem. Use uma foto JPG ou PNG.'); }
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.8));
      try {
        const antigas = await fotosFundo();
        await DB.put('arquivos', { id: uid(), visitaId: v.id, classe: 'fundo', nome: 'croqui-decalque.jpg', blob, hash: await sha256(blob), quando: Date.now() });
        for (const a of antigas) await DB.del('arquivos', a.id);
      } catch (e) { return avisar('Não foi possível guardar a foto: ' + e.message); }
      const l = PLANTA.limites(v.planta);
      // começa com 10 m no lado maior; a escala certa vem dos dois toques
      v.planta.fundo = { x: l ? (l.x0 + l.x1) / 2 : 0, y: l ? (l.y0 + l.y1) / 2 : 0, l: 10 * Math.min(1, c.width / c.height), ang: 0, op: 0.75, ver: true };
      await (visita === v ? salvar() : DB.put('visitas', v));
      if (aqui() && await mostrarFundo(blob)) ativar('escala');
    };
    const escolherFundo = async () => {
      const arq = await folha(`<form><h3>Foto do croqui</h3>
        <p class="nota">Fotografe o papel bem de cima, com boa luz. A foto serve de fundo para desenhar e não sai no relatório.</p>
        <div class="linha"><label class="b forte arquivo cresce">📷 Tirar foto<input type="file" accept="image/*" capture="environment"></label>
        <label class="b arquivo">Galeria<input type="file" accept="image/*"></label></div>
        <div class="linha fim"><span class="esp"></span><button class="b" value="">Cancelar</button></div></form>`, (form, fim) => {
        form.onchange = e => fim(e.target.files[0] || null);
        form.onsubmit = e => { e.preventDefault(); fim(null); };
      });
      if (arq && aqui()) await novoFundo(arq);
    };
    $('#deq').onclick = async () => {
      const tem = v.planta.fundo && (await fotosFundo()).length;
      if (!aqui()) return;
      if (!tem) return escolherFundo();
      const f = v.planta.fundo;
      const a = await escolher('Decalque do croqui', [['', [['ver', f.ver === false ? 'Mostrar a foto' : 'Ocultar a foto'], ['escala', 'Ajustar escala'],
        ['girar', 'Girar 90°'], ['mover', 'Mover a foto'], ['tom', 'Clarear / escurecer'], ['trocar', 'Trocar a foto'], ['tirar', 'Remover a foto']]]]);
      if (!a || !aqui()) return;
      if (a === 'trocar') return escolherFundo();
      if (a === 'tirar') {
        if (!await confirmar('Remover a foto do croqui do app? As paredes desenhadas continuam.', 'Remover') || !aqui()) return;
        for (const x of await fotosFundo()) await DB.del('arquivos', x.id);
        delete v.planta.fundo; editor.fundo(null); salvar();
        return ativar('mover');
      }
      if (a === 'ver') { editor.ajustarFundo({ ver: f.ver === false }); return ativar('mover'); }
      if (a === 'girar') return editor.ajustarFundo({ ang: ((f.ang || 0) + 90) % 360, ver: true });
      if (a === 'tom') return editor.ajustarFundo({ op: f.op < 0.6 ? 0.75 : f.op < 0.9 ? 1 : 0.45, ver: true });
      editor.ajustarFundo({ ver: true });
      ativar(a === 'escala' ? 'escala' : 'foto');
    };
    if (v.planta.fundo) fotosFundo().then(([a]) => a && aqui() && mostrarFundo(a.blob)).catch(() => avisar('Não consegui abrir a foto do decalque.'));
    $('#maisp').onclick = async () => {
      const a = await escolher('Planta', [['', [['camadas', 'Mostrar / ocultar'], ['quadros', 'Ver quadros'], ['img', 'Exportar imagem'], ['dxf', 'Exportar DXF'], ['ar', 'Medir com a câmera (AR)']]]]);
      if (location.hash !== rota) return;
      await ({ camadas, quadros: verQuadros, img: exportarImagem, dxf: exportarDXF, ar: medirAR }[a])?.();
    };
  }

  /* ---------- croqui à mão ---------- */
  async function telaCroquis() {
    await DESENHOS.fontes();
    topo('Croqui à mão', '#/v/' + visita.id);
    const l = visita.croquis;
    view.innerHTML = `<button class="b forte largo" id="novo">+ Nova folha</button>
      <div class="fotos">${l.map(c => `<a href="#/v/${visita.id}/croqui/${c.id}"><img class="folha" src="${CROQUI.render(c, 360).toDataURL()}" alt=""><span>${esc(c.nome)}</span></a>`).join('')}</div>
      ${l.length ? '' : '<p class="vazio">Nenhuma folha ainda.</p>'}`;
    $('#novo').onclick = e => {
      e.currentTarget.disabled = true;
      let n = 1;
      while (l.some(c => c.nome === 'Croqui ' + n)) n++;
      const c = { id: uid(), nome: 'Croqui ' + n, itens: [] };
      l.push(c); salvar();
      location.hash = `#/v/${visita.id}/croqui/${c.id}`;
    };
  }

  async function telaCroqui(id) {
    const c = visita.croquis.find(x => x.id === id);
    if (!c) return location.replace(`#/v/${visita.id}/croquis`);
    topo(c.nome, `#/v/${visita.id}/croquis`, `<details class="menu" id="mais"><summary class="acao" aria-label="Opções da folha">⋮</summary><div class="menu-itens">
      <button data-a="nome">Renomear</button><button data-a="img">Exportar imagem</button><button data-a="limpar">Limpar desenho</button><button data-a="apagar" class="perigo">Apagar folha</button></div></details>`);
    const rota = location.hash;
    await DESENHOS.fontes();
    if (location.hash !== rota) return;
    const botao = (grupo, valor, texto, ativo) => `<button data-${grupo}="${valor}" class="${ativo ? 'ativa' : ''}">${texto}</button>`;
    view.innerHTML = `<div class="planta">
      <div class="ferramentas" id="ferr">${botao('f', 'caneta', 'Caneta', true)}${botao('f', 'reta', 'Reta')}${botao('f', 'texto', 'Medida / texto')}${botao('f', 'borracha', 'Borracha')}</div>
      <div class="status"><span id="st"></span><span>Um dedo desenha, dois movem. Toque numa medida para alterar.</span></div>
      <canvas id="cv"></canvas>
      <div class="ferramentas" id="estilo">
        ${[['#14202E', 'Preto'], ['#243956', 'Azul'], ['#EE7828', 'Laranja']].map(([cor, n], i) => `<button data-c="${cor}" class="cor ${i ? '' : 'ativa'}" aria-label="${n}"><i style="background:${cor}"></i></button>`).join('')}
        <button data-e="2.5" class="ativa">Fino</button><button data-e="6">Grosso</button><button id="desf">Desfazer</button><button id="enq">Enquadrar</button>
      </div></div>`;
    editorCroqui = CROQUI.editor($('#cv'), c, { perguntar, avisar, salvar, status: t => $('#st').textContent = t });
    const marcar = (b, sel) => { document.querySelectorAll(sel).forEach(x => x.classList.remove('ativa')); b.classList.add('ativa'); };
    $('#ferr').onclick = e => { const b = e.target.closest('button'); if (b) { marcar(b, '#ferr button'); editorCroqui.ferramenta(b.dataset.f); } };
    $('#estilo').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.c) { marcar(b, '#estilo [data-c]'); editorCroqui.cor(b.dataset.c); }
      else if (b.dataset.e) { marcar(b, '#estilo [data-e]'); editorCroqui.espessura(+b.dataset.e); }
      else if (b.id === 'desf') editorCroqui.desfazer();
      else if (b.id === 'enq') editorCroqui.enquadrar();
    };
    $('#mais').onclick = async e => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'limpar') editorCroqui.limpar();
      if (a === 'img') {
        if (!c.itens.length) return avisar('A folha está em branco.');
        entregar(await DESENHOS.blobDe(CROQUI.render(c, 2000)), `${slug(c.nome)}-${nomeBase()}.png`);
      }
      if (a === 'nome') {
        const r = await perguntar('Nome da folha', [{ n: 'nome', r: 'Nome', v: c.nome }]);
        if (!r || !r.nome.trim()) return;
        c.nome = r.nome.trim(); barra.querySelector('strong').textContent = c.nome; salvar();
      }
      if (a === 'apagar' && await confirmar('Apagar esta folha?')) {
        visita.croquis.splice(visita.croquis.indexOf(c), 1); salvar();
        location.hash = `#/v/${visita.id}/croquis`;
      }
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

  const opcoes = (lista, atual) => lista.map(([v, t]) => `<option value="${v}" ${String(atual) === String(v) ? 'selected' : ''}>${t}</option>`).join('');
  const formPref = () => `<form class="prefs">
    <label>Mostrar coordenadas em<select name="coord">${opcoes([['dec', 'Graus decimais'], ['gms', 'Graus, minutos e segundos'], ['utm', 'UTM']], pref.coord)}</select></label>
    <label>Tempo de leitura por ponto<select name="segundos">${opcoes([[5, '5 segundos'], [15, '15 segundos'], [30, '30 segundos'], [60, '1 minuto']], pref.segundos)}</select></label>
    <label>Tipo de ponto padrão<select name="tipo">${opcoes(Object.entries(PONTOS), pref.tipo)}</select></label>
    <label>Coordenadas do Shapefile<select name="shp">${opcoes([['geo', 'Geográficas SIRGAS 2000'], ['utm', 'UTM SIRGAS 2000']], pref.shp)}</select></label>
    <label class="opc"><input type="checkbox" name="confirmar" ${pref.confirmar ? 'checked' : ''}>Perguntar antes de excluir ponto</label></form>`;
  function ligarPref(depois) {
    const f = view.querySelector('form.prefs');
    f.onsubmit = e => e.preventDefault();
    f.onchange = async e => {
      const n = e.target.name;
      pref[n] = e.target.type === 'checkbox' ? e.target.checked : n === 'segundos' ? +e.target.value : e.target.value;
      await salvarPref();
      depois?.();
    };
  }

  async function telaGPS() {
    const rota = location.hash;
    await DESENHOS.fontes();
    if (location.hash !== rota) return;
    topo('Terreno por GPS', '#/v/' + visita.id);
    const pts = visita.pontos, g = GEO.calcular(pts), meio = EXPORTA.centro(pts);
    view.innerHTML = `<details class="painel" id="pp"><summary>Preferências do levantamento</summary>${formPref()}</details>
      <p class="nota">Fique parado em cada ponto. O app faz a média das leituras de ${pref.segundos} segundos. Marque os vértices na ordem do contorno.</p>
      <div class="linha"><select id="tipo">${opcoes(Object.entries(PONTOS), pref.tipo)}</select>
      <button class="b forte cresce" id="marcar">Marcar ponto aqui</button></div>
      <p id="prog" class="nota"></p>
      ${g && g.vertices.length >= 3 ? `<div class="resumo"><b>${br(g.area)} m²</b> (${br(g.area / 10000, 4)} ha) · perímetro ${br(g.perimetro)} m<br>
        <small>${g.precisao ? `Aproximado. Precisão do aparelho: até ± ${br(g.precisao, 1)} m.` : 'Calculado a partir de coordenadas digitadas.'}</small></div>` : ''}
      ${g && g.cruzado ? '<p class="alerta">Os lados se cruzam: corrija a ordem dos vértices.</p>' : ''}
      ${g ? `<div id="mapa"></div>
        <div class="linha">${ancora(meio, 'Imóvel', 'Abrir no Google Maps', 'b cresce')}<button class="b" id="copiar">Copiar link</button></div>
        <p class="nota">O desenho acima funciona sem internet. No app Google Maps o local aparece sem sinal se a área tiver sido baixada antes (toque na sua foto › Mapas off-line).</p>` : ''}
      ${pts.map((p, i) => `<div class="item ponto" data-i="${i}"><button class="abre"><b>${esc(p.nome)}</b> ${PONTOS[p.tipo]}
        <small>${esc(formatar(p))}<br>${p.prec ? '± ' + br(p.prec, 1) + ' m (' + p.leituras + ' leit.)' : 'digitado'}${p.confrontante ? ' · conf. ' + esc(p.confrontante) : ''}</small></button>
        <details class="menu"><summary aria-label="Opções do ponto ${esc(p.nome)}">⋮</summary><div class="menu-itens">
          <button data-a="editar">Editar</button>
          ${ancora(p, p.nome, 'Abrir no Google Maps')}
          <button data-a="sobe" ${i ? '' : 'disabled'}>Mover para cima</button>
          <button data-a="desce" ${i < pts.length - 1 ? '' : 'disabled'}>Mover para baixo</button>
          <button data-a="excluir" class="perigo">Excluir ponto</button></div></details></div>`).join('')}
      <div class="linha"><button class="b cresce" id="manual">Digitar coordenada</button>
      <details class="menu"><summary class="b">Exportar ▾</summary><div class="menu-itens" id="exportar">
        <button data-x="kml">KML (Google Earth / Maps)</button><button data-x="shp">Shapefile (.zip)</button><button data-x="gpx">GPX</button><button data-x="csv">CSV</button></div></details></div>
      ${pts.length ? '<button class="b largo perigo" id="limpar">Excluir todos os pontos</button>' : ''}`;
    ligarPref(() => telaGPS().then(() => { const d = $('#pp'); if (d) d.open = true; }));
    if (g) {
      const c = DESENHOS.terreno(g, 360, 3);
      c.className = 'terreno';
      $('#mapa').appendChild(c);
      $('#copiar').onclick = () => navigator.clipboard?.writeText(EXPORTA.mapsURL(meio)).then(() => avisar('Link copiado.'), () => avisar(EXPORTA.mapsURL(meio)));
    }
    const proximoNome = tipo => {
      const pre = { vertice: 'P', marco: 'M', benfeitoria: 'B', foto: 'F', outro: 'X' }[tipo];
      let n = 1;
      while (pts.some(p => p.nome === pre + n)) n++;
      return pre + n;
    };
    const novo = (dados, tipo) => { pts.push({ nome: proximoNome(tipo), tipo, confrontante: '', quando: Date.now(), ...dados }); salvar(); rotear(); };
    $('#marcar').onclick = async e => {
      const b = e.target, tipo = $('#tipo').value;
      b.disabled = true;
      try {
        const r = await mediaGPS(pref.segundos, (n, a) => $('#prog') && ($('#prog').textContent = `Lendo… ${n} leitura(s), precisão ± ${br(a, 1)} m`));
        if (location.hash !== rota) return avisar('Ponto descartado: você saiu da tela durante a leitura.');
        novo(r, tipo);
      } catch (err) { avisar(err.message); b.disabled = false; if ($('#prog')) $('#prog').textContent = ''; }
    };
    $('#manual').onclick = async () => {
      const r = await perguntar('Coordenada em graus decimais', [{ n: 'lat', r: 'Latitude (sul é negativo)', v: '-' }, { n: 'lon', r: 'Longitude (oeste é negativo)', v: '-' }]);
      if (!r) return;
      const lat = Number(r.lat.trim().replace(',', '.')), lon = Number(r.lon.trim().replace(',', '.'));
      if (!r.lat.trim() || !r.lon.trim() || !(Math.abs(lat) <= 84 && Math.abs(lon) <= 180) || !lat || !lon) return avisar('Coordenada inválida.');
      novo({ lat, lon, prec: 0 }, $('#tipo').value);
    };
    const trocar = (i, j) => { [pts[i], pts[j]] = [pts[j], pts[i]]; salvar(); rotear(); };
    const editar = async (p, i) => {
      const r = await perguntar('Ponto ' + p.nome, [{ n: 'nome', r: 'Nome', v: p.nome }, { n: 'conf', r: 'Confrontante no lado que sai deste ponto', v: p.confrontante }], true);
      if (!r) return;
      if (r.apagar) return excluir(p, i);
      p.nome = r.nome.trim() || p.nome; p.confrontante = r.conf.trim(); salvar(); rotear();
    };
    const excluir = async (p, i) => {
      if (pref.confirmar && !await confirmar(`Excluir o ponto ${p.nome}?`, 'Excluir')) return;
      if (pts[i] !== p) return;
      pts.splice(i, 1); salvar(); rotear();
    };
    view.querySelectorAll('.ponto').forEach(el => {
      const i = +el.dataset.i, p = pts[i];
      el.querySelector('.abre').onclick = () => editar(p, i);
      el.querySelector('.menu-itens').onclick = e => {
        const a = e.target.closest('button')?.dataset.a;
        if (a === 'editar') editar(p, i);
        if (a === 'sobe') trocar(i, i - 1);
        if (a === 'desce') trocar(i, i + 1);
        if (a === 'excluir') excluir(p, i);
      };
    });
    if (pts.length) $('#limpar').onclick = async () => {
      if (await confirmar(`Excluir os ${pts.length} pontos deste levantamento?`, 'Excluir todos')) { pts.length = 0; salvar(); rotear(); }
    };
    const nomeArq = 'pontos-' + nomeBase();
    $('#exportar').onclick = async e => {
      const x = e.target.closest('button')?.dataset.x;
      if (!x) return;
      if (!pts.length) return avisar('Sem pontos.');
      try {
        if (x === 'csv') entregar(new Blob([GEO.csv(pts)], { type: 'text/csv' }), nomeArq + '.csv');
        if (x === 'gpx') entregar(new Blob([GEO.gpx(pts)], { type: 'application/gpx+xml' }), nomeArq + '.gpx');
        if (x === 'kml') entregar(new Blob([EXPORTA.kml(pts, MODOS[visita.modo].titulo(visita.dados))], { type: 'application/vnd.google-earth.kml+xml' }), nomeArq + '.kml');
        if (x === 'shp') {
          if (g.vertices.length < 3 || g.cruzado) avisar('Shapefile gerado só com os pontos: o perímetro precisa de 3 vértices sem cruzamento.');
          entregar(await ZIP.criar(EXPORTA.shapefile(pts, pref.shp)), `shapefile-${nomeBase()}.zip`);
        }
      } catch (err) { avisar('Falha ao exportar: ' + err.message); }
    };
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

  async function encerrarGravacao() {
    const g = gravacao;
    if (!g) return;
    gravacao = null;
    clearInterval(g.relogio);
    try {
      const { blob, ext, segundos } = await g.gravador.parar();
      const n = (await DB.arquivos(g.visitaId, 'audio')).length + 1;
      await DB.put('arquivos', { id: uid(), visitaId: g.visitaId, classe: 'audio', nome: `audio-${String(n).padStart(3, '0')}.${ext}`, blob, segundos, hash: await sha256(blob), quando: g.gravador.ini });
    } catch (e) { avisar('Não foi possível guardar o áudio: ' + e.message); }
  }
  const duracao = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  async function telaNotas() {
    const audios = await DB.arquivos(visita.id, 'audio');
    topo('Anotações', '#/v/' + visita.id);
    const l = visita.anotacoes;
    view.innerHTML = `<form id="add">${campoTexto('t', 'Nova anotação', '', 'Observações e lembretes diversos')}
      <button type="button" class="b largo" id="conversa">🗣 Transcrever conversa</button>
      <p class="nota">Escreve o que for dito na caixa acima, para o briefing ou a diligência. Precisa de internet e do app aberto; o celular pode apitar nas pausas. Avise quem está sendo ouvido.</p>
      <button class="b forte largo">Guardar anotação</button></form>
      <button class="b largo" id="rec">⏺ Gravar áudio (funciona sem internet)</button>
      <p class="nota">A gravação guarda só o som: ela não vira texto depois.</p>
      ${audios.map(a => `<div class="item audio" data-id="${a.id}"><small>${dataHora(a.quando)} · ${duracao(a.segundos || 0)}</small><audio controls preload="metadata" src="${urlDe(a.blob)}"></audio>
        <div class="linha"><span class="esp"></span><button class="b" data-a="enviar">Enviar</button><button class="b perigo" data-a="apagar">Apagar</button></div></div>`).reverse().join('')}
      ${l.map((a, i) => `<div class="item nota-item"><small>${dataHora(a.quando)}</small><p>${esc(a.texto)}</p>
        <div class="linha"><span class="esp"></span><button class="b" data-ed="${i}">Editar</button><button class="b perigo" data-del="${i}">Apagar</button></div></div>`).reverse().join('')}
      <button class="b largo" id="txt">Enviar todo o texto (.txt)</button>`;
    const ta = view.querySelector('textarea');
    ta.value = visita.rascunho || '';
    ta.oninput = () => { visita.rascunho = ta.value; salvar(); };
    $('#add').onsubmit = e => {
      e.preventDefault();
      if (!ta.value.trim()) return;
      VOZ.parar();
      l.push({ id: uid(), texto: ta.value.trim(), quando: Date.now() });
      visita.rascunho = ''; salvar(); rotear();
    };
    const conversa = $('#conversa'), rotulo = conversa.textContent;
    conversa.onclick = () => {
      if (gravandoAgora()) return;
      const ligando = !conversa.classList.contains('gravando');
      if (ligando) {
        ta.rows = 12;
        const cabecalho = `[Conversa em ${dataHora(Date.now())}]`;
        ta.value = (ta.value.trim() ? ta.value.trimEnd() + '\n\n' : '') + cabecalho;
        ta.oninput();
      }
      VOZ.ditar(conversa, ta, avisarVoz, { longo: true, aoParar: () => conversa.textContent = rotulo });
      if (ligando && conversa.classList.contains('gravando')) conversa.textContent = '⏹ Parar transcrição';
    };
    $('#txt').onclick = () => {
      VOZ.parar();
      const d = visita.dados, m = MODOS[visita.modo];
      const partes = [m.titulo(d), [d.servico || d.objeto, d.endereco, (d.data || '').split('-').reverse().join('/')].filter(Boolean).join(' · '),
        ...l.map(a => `--- ${dataHora(a.quando)} ---\n${a.texto}`), ta.value.trim() && `--- ainda não guardado ---\n${ta.value.trim()}`];
      if (!l.length && !ta.value.trim()) return avisar('Ainda não há texto para enviar.');
      entregar(new Blob([partes.filter(Boolean).join('\n\n') + '\n'], { type: 'text/plain' }), `anotacoes-${nomeBase()}.txt`);
    };
    const rec = $('#rec');
    rec.onclick = async () => {
      if (gravacao) { rec.disabled = true; await encerrarGravacao(); return rotear(); }
      VOZ.parar();
      rec.disabled = true;
      try {
        const rota = location.hash, gravador = await VOZ.gravar();
        if (location.hash !== rota) return gravador.parar();
        const mostrar = () => rec.textContent = `⏹ Parar e guardar (${duracao(Math.round((Date.now() - gravador.ini) / 1000))})`;
        gravacao = { gravador, visitaId: visita.id, relogio: setInterval(mostrar, 1000) };
        rec.classList.add('gravando'); mostrar();
      } catch (e) { avisarVoz(e.message); }
      rec.disabled = false;
    };
    view.querySelectorAll('.audio').forEach(el => el.onclick = async e => {
      const acao = e.target.closest('button')?.dataset.a, a = audios.find(x => x.id === el.dataset.id);
      if (acao === 'enviar') entregar(a.blob, a.nome);
      if (acao === 'apagar' && await confirmar('Apagar este áudio?')) { await DB.del('arquivos', a.id); rotear(); }
    });
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (await confirmar('Apagar esta anotação?')) { l.splice(b.dataset.del, 1); salvar(); rotear(); }
    });
    view.querySelectorAll('[data-ed]').forEach(b => b.onclick = async () => {
      const a = l[b.dataset.ed];
      const r = await perguntar('Editar anotação', [{ n: 't', r: 'Texto', v: a.texto, linhas: 6 }]);
      if (r && r.t.trim()) { a.texto = r.t.trim(); salvar(); rotear(); }
    });
  }

  /* ---------- relatório ---------- */
  function telaRelatorio() {
    const per = visita.modo === 'per';
    topo('Relatório', '#/v/' + visita.id);
    const opc = (n, t, m) => `<label class="opc"><input type="checkbox" name="${n}" ${m ? 'checked' : ''}>${t}</label>`;
    view.innerHTML = `<form id="f"><fieldset><legend>Incluir no relatório</legend>
      ${per ? opc('quesitos', 'Quesitos', true) : ''}${opc('fotos', 'Fotos', true)}${opc('coordenadas', 'Coordenadas nas fotos', true)}${opc('planta', 'Planta baixa', true)}${opc('croqui', 'Croquis à mão', true)}${opc('perimetro', 'Levantamento por GPS', true)}
      ${opc('anotacoes', 'Anotações de campo', !per)}${opc('equipamentos', 'Lista de equipamentos', false)}${opc('grande', 'Fotos grandes (uma por linha)', false)}
      </fieldset></form>
      ${per ? '<p class="nota">Anotações ficam de fora por padrão: costumam ser de uso interno do perito.</p>' : ''}
      <div class="linha"><button class="b forte cresce" id="gerar">Gerar PDF</button><button class="b cresce" id="word">Gerar Word</button></div>
      <p class="nota">O Word sai editável. Para ficar com a mesma letra, o computador precisa ter a fonte Ubuntu.</p><div id="saida"></div>`;
    const gerar = async (b, formato) => {
      const form = $('#f').elements, texto = b.textContent, rota = location.hash;
      b.disabled = true; b.textContent = 'Gerando…';
      try {
        const op = Object.fromEntries(['quesitos', 'fotos', 'coordenadas', 'planta', 'croqui', 'perimetro', 'anotacoes', 'equipamentos', 'grande'].map(k => [k, !!form[k]?.checked]));
        await fila;
        const motor = formato === 'pdf' ? RELATORIO : WORD;
        PDF.trocados.clear();
        const doc = await motor.gerar(visita, await DB.fotos(visita.id), await perfil(), op);
        if (location.hash !== rota) return;
        const nome = `relatorio-${nomeBase()}.${formato}`;
        if (formato === 'pdf') window.ultimoPDF = doc;
        const troca = formato === 'pdf' && PDF.trocados.size ? `Atenção: a fonte do PDF não tem ${[...PDF.trocados].join(' ')}. Troquei por um equivalente ou por "?": confira o relatório.` : '';
        $('#saida').innerHTML = `${troca ? `<p class="alerta">${esc(troca)}</p>` : ''}<button class="b largo" id="denovo">${esc(nome)}: salvar ou enviar</button>`;
        $('#denovo').onclick = () => entregar(doc, nome);
        entregar(doc, nome);
        if (troca) $('#entrega-msg').textContent = troca; // a janela de salvar cobre o resto da tela
      } catch (err) { console.error(err); avisar('Erro ao gerar o relatório: ' + err.message); }
      b.disabled = false; b.textContent = texto;
    };
    $('#gerar').onclick = e => gerar(e.target, 'pdf');
    $('#word').onclick = e => gerar(e.target, 'docx');
  }

  /* ---------- perfil, preferências e backup ---------- */
  async function telaPerfil() {
    const p = await perfil();
    topo('Perfil e preferências', '#/');
    view.innerHTML = `<form id="f">${[['nome', 'Nome'], ['registro', 'Título e registro'], ['cidade', 'Cidade'], ['telefone', 'Telefone'], ['email', 'E-mail (aparece no rodapé do relatório)']]
      .map(([n, r]) => `<label>${r}<input name="${n}" value="${esc(p[n])}"></label>`).join('')}</form><p class="nota">Salvo automaticamente.</p>
      <h4>Levantamento por GPS</h4>${formPref()}
      <h4>Google Drive</h4>
      <label>ID de cliente OAuth (opcional)<input id="cid" value="${esc(pref.driveClientId)}" placeholder="...apps.googleusercontent.com" autocomplete="off"></label>
      <p class="nota">Com o ID, o botão "Enviar para o Google Drive" sobe qualquer arquivo direto. Sem ele, o envio usa o compartilhamento do Android (só PDF, CSV, imagem e áudio). O passo a passo para criar o ID está no arquivo LEIA-ME do projeto.</p>`;
    $('#f').oninput = e => { p[e.target.name] = e.target.value; DB.put('config', p); };
    $('#f').onsubmit = e => e.preventDefault();
    ligarPref();
    $('#cid').oninput = e => { pref.driveClientId = e.target.value.trim(); salvarPref(); };
  }

  async function exportar(fotos) {
    try {
      avisar('Montando o backup…');
      const meta = fotos.map(({ arquivo, mini, ...m }) => ({ ...m, tipo: arquivo.type }));
      const extras = await DB.arquivos(visita.id);
      const caminho = a => `${a.classe === 'audio' ? 'audios' : a.classe === 'fundo' ? 'decalque' : 'anexos'}/${a.id}-${a.nome.replace(/[\\/:*?"<>|]/g, '_')}`;
      const arquivos = extras.map(({ blob, ...m }) => ({ ...m, tipo: blob.type, caminho: caminho({ ...m }) }));
      const arqs = [['dados.json', JSON.stringify({ app: 'jcanto-campo', versao: 2, visita, fotos: meta, arquivos }, null, 2)]];
      fotos.forEach(f => arqs.push(['fotos/' + f.nome, f.arquivo]));
      extras.forEach(a => arqs.push([caminho(a), a.blob]));
      const hashes = [...fotos.map(f => `${f.hash}  fotos/${f.nome}`), ...extras.map(a => `${a.hash}  ${caminho(a)}`)];
      if (hashes.length) arqs.push(['hashes-sha256.txt', hashes.join('\n') + '\n']);
      if (visita.planta.paredes.length) arqs.push(['planta.dxf', PLANTA.dxf(visita.planta)]);
      await DESENHOS.fontes();
      for (const c of visita.croquis) if (c.itens.length) arqs.push([`croquis/${slug(c.nome)}-${c.id}.png`, await DESENHOS.blobDe(CROQUI.render(c, 2000))]);
      if (visita.pontos.length) {
        arqs.push(['pontos.csv', GEO.csv(visita.pontos)], ['pontos.gpx', GEO.gpx(visita.pontos)], ['pontos.kml', EXPORTA.kml(visita.pontos, MODOS[visita.modo].titulo(visita.dados))]);
        EXPORTA.shapefile(visita.pontos, pref.shp).forEach(([n, d]) => arqs.push(['shapefile/' + n, d]));
      }
      entregar(await ZIP.criar(arqs), `backup-${nomeBase()}.zip`);
    } catch (e) { avisar('Falha no backup: ' + e.message); }
  }
  async function importar(zip) {
    try {
      const arqs = await ZIP.ler(zip);
      let j;
      try { j = JSON.parse(new TextDecoder().decode(arqs.get('dados.json'))); } catch { throw new Error('não é um backup deste app'); }
      const idOk = x => /^[a-z0-9]+$/.test(x);
      if (j.app !== 'jcanto-campo' || !MODOS[j.visita?.modo] || !idOk(j.visita.id)) throw new Error('não é um backup deste app');
      const existe = await DB.get('visitas', j.visita.id);
      if (existe && !await confirmar('Esta visita já existe no aparelho. Substituir pelos dados do backup?', 'Substituir')) return;
      const novas = [], extras = [];
      for (const m of j.fotos) {
        const u = arqs.get('fotos/' + m.nome);
        if (!u || !idOk(m.id)) throw new Error('foto ausente no backup: ' + m.nome);
        const { tipo, ...resto } = m;
        const arquivo = new Blob([u], { type: tipo });
        novas.push({ ...resto, visitaId: j.visita.id, arquivo, mini: await miniatura(arquivo) });
      }
      for (const m of j.arquivos || []) {
        const u = arqs.get(m.caminho);
        if (!u || !idOk(m.id)) throw new Error('arquivo ausente no backup: ' + m.nome);
        const { tipo, caminho, ...resto } = m;
        extras.push({ ...resto, visitaId: j.visita.id, blob: new Blob([u], { type: tipo }) });
      }
      for (const f of await DB.fotos(j.visita.id)) await DB.del('fotos', f.id);
      for (const a of await DB.arquivos(j.visita.id)) await DB.del('arquivos', a.id);
      for (const f of novas) await DB.put('fotos', f);
      for (const a of extras) await DB.put('arquivos', a);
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
    editorCroqui?.destruir(); editorCroqui = null;
    VOZ.parar();
    urls.forEach(URL.revokeObjectURL); urls = [];
    fecharDialogo?.(); ENTREGA.fechar();
    await encerrarGravacao();
    await fila;
    if (a === 'v') {
      if (!visita || visita.id !== id) visita = await DB.get('visitas', id);
      if (minha !== vez) return;
      if (!visita) return location.replace('#/');
      visita.croquis ||= []; // visitas criadas na versão 1
      DB.put('config', { k: 'ultima', id }).catch(() => { });
    } else visita = null;
    document.body.classList.toggle('tela-planta', tela === 'planta' || tela === 'croqui');
    if (a === 'm' && MODOS[id]) await telaLista(id);
    else if (a === 'perfil') await telaPerfil();
    else if (a === 'v') {
      const t = {
        dados: telaDados, importar: telaImportar, fotos: telaFotos, foto: () => telaFoto(extra), planta: telaPlanta, croquis: telaCroquis, croqui: () => telaCroqui(extra),
        gps: telaGPS, equipamentos: telaEquipamentos, notas: telaNotas, relatorio: telaRelatorio,
      }[tela] || telaVisita;
      await t();
    } else await telaInicio();
    window.scrollTo(0, 0);
  }

  (async () => {
    pref = { ...PREF_PADRAO, ...(await DB.get('config', 'prefs')) };
    addEventListener('hashchange', rotear);
    await rotear();
  })().catch(e => { view.textContent = 'Erro ao abrir o app: ' + e.message; });

  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
})();
