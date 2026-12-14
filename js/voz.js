'use strict';
/* Ditado por voz (usa o serviço do navegador, que precisa de internet) e gravação de áudio (funciona sem sinal). */
const VOZ = (() => {
  const API = window.SpeechRecognition || window.webkitSpeechRecognition;
  const ERROS = {
    'not-allowed': 'O microfone está bloqueado para este app. No Android: segure o ícone do app › Informações › Permissões › Microfone, ou toque no cadeado do Chrome.',
    'service-not-allowed': 'Este navegador não libera o ditado. Abra o app pelo Chrome ou use o microfone do teclado.',
    'audio-capture': 'Nenhum microfone disponível. Feche outros apps que estejam usando o microfone.',
    network: 'O ditado precisa de internet. Sem sinal, grave um áudio na tela Anotações ou use o microfone do teclado.',
    'language-not-supported': 'Este aparelho não reconhece português no ditado do navegador. Use o microfone do teclado.',
  };
  let atual = null;
  const parar = () => atual?.encerrar();

  /* Pede a permissão antes: em apps instalados o ditado às vezes falha sem nunca perguntar. */
  async function liberarMicrofone() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach(t => t.stop());
  }
  const motivo = e => e?.name === 'NotFoundError' ? ERROS['audio-capture'] : ERROS['not-allowed'];

  async function ditar(botao, area, avisar) {
    if (atual) { const mesmo = atual.botao === botao; parar(); if (mesmo) return; }
    if (!API) return avisar('Este navegador não tem ditado por voz. Abra o app no Chrome, ou use o microfone do teclado.');
    if (navigator.onLine === false) return avisar(ERROS.network);

    const eco = document.createElement('small');
    eco.className = 'eco';
    botao.parentElement.after(eco);
    let ativo = true, reco = null, silencios = 0;
    const fim = () => {
      ativo = false;
      botao.classList.remove('gravando');
      eco.remove();
      if (atual?.botao === botao) atual = null;
    };
    atual = { botao, encerrar() { try { reco?.stop(); } catch { /* já parado */ } fim(); } };
    botao.classList.add('gravando');
    eco.textContent = 'Preparando o microfone…';
    try { await liberarMicrofone(); } catch (e) { if (ativo) avisar(motivo(e)); return fim(); }

    const ouvir = () => {
      if (!ativo) return;
      reco = new API();
      reco.lang = 'pt-BR';
      reco.interimResults = true;
      reco.continuous = false;
      reco.onresult = ev => {
        let certo = '', parcial = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) certo += r[0].transcript; else parcial += r[0].transcript;
        }
        if (certo.trim()) {
          silencios = 0;
          area.value = (area.value.trim() ? area.value.trimEnd() + ' ' : '') + certo.trim();
          area.dispatchEvent(new Event('input', { bubbles: true }));
        }
        eco.textContent = parcial || 'Ouvindo… toque no microfone para parar.';
      };
      reco.onerror = ev => {
        if (ev.error === 'no-speech' || ev.error === 'aborted') return;
        fim();
        avisar(ERROS[ev.error] || `Falha no ditado (${ev.error}).`);
      };
      // O Android encerra a cada pausa: religa até o usuário tocar de novo ou ficar em silêncio.
      reco.onend = () => { if (!ativo) return; if (++silencios > 4) return fim(); ouvir(); };
      try {
        reco.start();
        eco.textContent = 'Ouvindo… toque no microfone para parar.';
      } catch (e) { fim(); avisar('Não foi possível iniciar o ditado: ' + e.message); }
    };
    ouvir();
  }

  /* Devolve um gravador em andamento; parar() entrega o áudio. */
  async function gravar() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Este navegador não grava áudio.');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { throw new Error(motivo(e)); }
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
