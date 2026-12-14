'use strict';
/* Ditado por voz (usa o serviço do navegador, que precisa de internet) e gravação de áudio (funciona sem sinal). */
const VOZ = (() => {
  const API = window.SpeechRecognition || window.webkitSpeechRecognition;
  const ERROS = {
    'service-not-allowed': 'Este navegador não libera o ditado. Abra o app pelo Chrome ou use o microfone do teclado.',
    'audio-capture': 'Nenhum microfone disponível. Feche outros apps que estejam usando o microfone.',
    network: 'O ditado precisa de internet. Sem sinal, grave um áudio na tela Anotações ou use o microfone do teclado.',
    'language-not-supported': 'Este aparelho não reconhece português no ditado do navegador. Use o microfone do teclado.',
  };
  let atual = null;
  const parar = () => atual?.encerrar();

  /* O app instalado não tem permissão própria: vale a do site dentro do Chrome e a do Chrome no Android. */
  const passos = () => 'Para liberar o microfone:\n'
    + `1) Abra o Chrome › ⋮ › Configurações › Configurações do site › Microfone e permita ${location.host}.\n`
    + '2) No celular: Configurações › Aplicativos › Chrome › Permissões › Microfone › Permitir.\n'
    + '3) Se o painel de atalhos tiver o botão "Acesso ao microfone", deixe ligado.\n'
    + 'Depois feche o app por completo e abra de novo.';
  const estado = async () => { try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch { return 'desconhecida'; } };
  const codigo = (etapa, nome, perm) => `\n\nCódigo: ${etapa}: ${nome}; permissão do site: ${perm}.`;

  function falhaAoAbrir(e, perm) {
    const fim = codigo('abrir microfone', `${e.name} ${e.message}`.trim(), perm);
    if (e.name === 'NotFoundError') return ERROS['audio-capture'] + fim;
    if (/dismiss/i.test(e.message)) return 'O pedido de permissão foi fechado sem resposta. Toque de novo no microfone e escolha "Permitir".' + fim;
    if (/system/i.test(e.message)) return 'O Android está impedindo o Chrome de usar o microfone.\n' + passos() + fim;
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return passos() + fim;
    return 'O microfone não abriu. Encerre ligações ou gravadores abertos e tente de novo.' + fim;
  }

  async function falhaNoDitado(erro) {
    const perm = await estado(), fim = codigo('ditado', erro, perm);
    if (erro !== 'not-allowed') return (ERROS[erro] || 'Falha no ditado.') + fim;
    if (perm !== 'granted') return passos() + fim;
    return 'O app tem permissão, mas o serviço de voz do Android recusou. No celular: Configurações › Aplicativos › Google › Permissões › Microfone › Permitir.' + fim;
  }

  /* Pede a permissão só se ainda não foi dada: com ela concedida, o ditado abre direto, sem disputar o microfone. */
  async function liberarMicrofone() {
    const perm = await estado();
    if (perm === 'granted' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach(t => t.stop());
    } catch (e) {
      if (e.name === 'NotReadableError' || e.name === 'AbortError') return; // ocupado: o ditado ainda pode funcionar
      throw new Error(falhaAoAbrir(e, perm));
    }
  }

  /* longo = transcrever uma conversa: não para nas pausas, uma fala por linha e a tela fica acesa. */
  async function ditar(botao, area, avisar, { longo = false, aoParar } = {}) {
    if (atual) { const mesmo = atual.botao === botao; parar(); if (mesmo) return; }
    if (!API) return avisar('Este navegador não tem ditado por voz. Abra o app no Chrome, ou use o microfone do teclado.');
    if (navigator.onLine === false) return avisar(ERROS.network);

    const eco = document.createElement('small');
    eco.className = 'eco';
    (longo ? botao : botao.parentElement).after(eco);
    const ouvindo = longo ? 'Transcrevendo… mantenha o app aberto. Toque no botão para parar.' : 'Ouvindo… toque no microfone para parar.';
    let ativo = true, reco = null, parcial = '', silencios = 0, falhas = 0, ultimaFala = Date.now(), tela = null, espera = 0;

    const escrever = t => {
      t = t.trim();
      if (!t) return;
      const antes = area.value.trimEnd();
      area.value = antes ? antes + (longo ? '\n' : ' ') + t : t;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      area.scrollTop = area.scrollHeight;
    };
    /* Guarda o que já foi ouvido e solta o reconhecedor, para nada chegar atrasado depois de parar. */
    const largar = () => {
      escrever(parcial); parcial = '';
      if (!reco) return;
      reco.onresult = reco.onerror = reco.onend = null;
      try { reco.abort(); } catch { /* já parado */ }
      reco = null;
    };
    const telaAcesa = async () => {
      try { tela = await navigator.wakeLock?.request('screen'); if (!ativo) tela?.release(); } catch { /* aparelho sem esse recurso */ }
    };
    const aoMudar = () => {
      if (!longo) { if (document.hidden) fim(); return; }
      clearTimeout(espera);
      if (document.hidden) largar();
      else { ultimaFala = Date.now(); telaAcesa(); if (!reco) ouvir(); }
    };
    const fim = () => {
      if (!ativo) return;
      ativo = false;
      clearTimeout(espera);
      largar();
      document.removeEventListener('visibilitychange', aoMudar);
      tela?.release?.().catch(() => {});
      botao.classList.remove('gravando');
      eco.remove();
      if (atual?.botao === botao) atual = null;
      aoParar?.();
    };

    const ouvir = () => {
      if (!ativo || document.hidden) return;
      if (longo && Date.now() - ultimaFala > 5 * 60000) { fim(); return avisar('Parei a transcrição depois de 5 minutos sem ouvir fala.'); }
      const r = reco = new API();
      r.lang = 'pt-BR';
      r.interimResults = true;
      r.continuous = false;
      r.onresult = ev => {
        let certo = '', provisorio = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const x = ev.results[i];
          if (x.isFinal) certo += x[0].transcript; else provisorio += x[0].transcript;
        }
        parcial = provisorio;
        if (certo.trim() || provisorio) { silencios = 0; falhas = 0; ultimaFala = Date.now(); }
        escrever(certo);
        eco.textContent = provisorio || ouvindo;
      };
      r.onerror = ev => {
        if (ev.error === 'no-speech' || ev.error === 'aborted') return;
        // numa conversa longa, queda de sinal ou microfone ocupado não encerram: tenta de novo por uns 2 minutos
        if (longo && (ev.error === 'network' || ev.error === 'audio-capture') && ++falhas <= 40) {
          eco.textContent = (ev.error === 'network' ? 'Sem internet.' : 'Microfone ocupado.') + ' O que for dito agora não é escrito. Tentando de novo…';
          return;
        }
        fim();
        falhaNoDitado(ev.error).then(avisar);
      };
      // O Android encerra a cada pausa: religa até o usuário tocar de novo.
      r.onend = () => {
        if (!ativo || reco !== r) return;
        escrever(parcial); parcial = ''; reco = null;
        if (!longo && ++silencios > 4) return fim();
        // religa na hora, para perder o mínimo de fala; se caiu logo depois de abrir, espera um pouco
        espera = setTimeout(ouvir, falhas ? 3000 : Date.now() - inicio < 1000 ? 400 : 0);
      };
      const inicio = Date.now();
      try {
        r.start();
        if (!falhas) eco.textContent = ouvindo;
      } catch (e) { fim(); avisar('Não foi possível iniciar o ditado: ' + e.message); }
    };

    atual = { botao, encerrar: fim };
    botao.classList.add('gravando');
    eco.textContent = 'Preparando o microfone…';
    try { await liberarMicrofone(); } catch (e) { if (ativo) { fim(); avisar(e.message); } return; }
    if (!ativo) return;
    document.addEventListener('visibilitychange', aoMudar);
    if (longo) telaAcesa();
    ouvir();
  }

  /* Devolve um gravador em andamento; parar() entrega o áudio. */
  async function gravar() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Este navegador não grava áudio.');
    const perm = await estado();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { throw new Error(falhaAoAbrir(e, perm)); }
    const tipo = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo } : {}), partes = [], ini = Date.now();
    rec.ondataavailable = e => e.data.size && partes.push(e.data);
    rec.start(1000);
    let fim;
    return {
      ini,
      parar: () => fim ||= new Promise(ok => {
        rec.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
          const mime = (rec.mimeType || 'audio/webm').split(';')[0];
          ok({ blob: new Blob(partes, { type: mime }), ext: mime === 'audio/mp4' ? 'm4a' : 'webm', segundos: Math.round((Date.now() - ini) / 1000) });
        };
        rec.stop();
      }),
    };
  }

  return { ditar, parar, gravar };
})();
