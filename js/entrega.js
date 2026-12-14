'use strict';
/* Destino dos arquivos gerados: salvar no aparelho, compartilhar ou enviar ao Google Drive. */
const ENTREGA = (() => {
  /* Tipos que o Chrome aceita na folha de compartilhamento; Word, ZIP, KML e DXF ficam de fora. */
  const PARTILHAVEL = /\.(pdf|csv|txt|png|jpe?g|webp|webm|m4a|mp3)$/i;
  let google_ = null;

  function carregarGoogle() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return google_ ||= new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = () => { google_ = null; s.remove(); no(new Error('Sem conexão com o Google.')); };
      document.head.appendChild(s);
    });
  }
  const autorizar = clientId => new Promise((ok, no) => {
    google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/drive.file', // só enxerga o que o próprio app enviar
      callback: r => r.access_token ? ok(r.access_token) : no(new Error(r.error_description || r.error || 'Acesso não autorizado.')),
      error_callback: e => no(new Error(e.type === 'popup_closed' ? 'A janela do Google foi fechada.' : e.type === 'popup_failed_to_open' ? 'O navegador bloqueou a janela do Google.' : e.message || e.type)),
    }).requestAccessToken();
  });
  /* Envio "resumable": o simples só aceita até 5 MB. */
  async function enviar(token, blob, nome) {
    const falha = async r => new Error('O Drive recusou o envio (' + r.status + '): ' + ((await r.json().catch(() => null))?.error?.message || r.statusText));
    const ini = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' },
      body: JSON.stringify({ name: nome }),
    });
    if (!ini.ok) throw await falha(ini);
    const destino = ini.headers.get('Location');
    if (!destino) throw new Error('O Drive não informou o endereço de envio.');
    const fim = await fetch(destino, { method: 'PUT', body: blob });
    if (!fim.ok) throw await falha(fim);
  }

  const dialogo = () => $('#entrega');
  const fechar = () => dialogo().open && dialogo().close();

  function abrir(blob, nome, pref, avisar) {
    const d = dialogo(), arq = new File([blob], nome, { type: blob.type });
    const pode = PARTILHAVEL.test(nome) && !!navigator.canShare?.({ files: [arq] });
    const direto = !!pref.driveClientId;
    window.ultimoArquivo = arq;
    d.innerHTML = `<h3>${esc(nome)}</h3><p class="nota">${blob.size < 1048576 ? br(blob.size / 1024, 0) + ' KB' : br(blob.size / 1048576, 1) + ' MB'}</p>
      <button class="b forte largo" data-a="salvar">Salvar no celular</button>
      ${pode ? '<button class="b largo" data-a="partilhar">Compartilhar</button>' : ''}
      <button class="b largo" data-a="drive">Enviar para o Google Drive</button>
      <p class="nota" id="entrega-msg"></p>
      <button class="b largo" data-a="fechar">Fechar</button>`;
    const msg = t => { const el = $('#entrega-msg'); if (el) el.textContent = t; };
    const partilhar = () => navigator.share({ files: [arq], title: nome }).catch(e => e.name !== 'AbortError' && msg('Não foi possível compartilhar. Use "Salvar no celular".'));
    // o script do Google precisa estar pronto antes do toque, senão a janela de autorização é bloqueada
    if (direto && navigator.onLine !== false) carregarGoogle().catch(e => msg(e.message));
    d.onclick = async e => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'fechar') return d.close();
      if (a === 'salvar') { baixar(blob, nome); return msg('Salvo na pasta Downloads.'); }
      if (a === 'partilhar') return partilhar();
      if (a !== 'drive') return;
      if (!direto) {
        if (pode) { msg('Escolha "Drive" na lista.'); return partilhar(); }
        baixar(blob, nome);
        return msg('Este tipo de arquivo não passa pelo compartilhamento do Android. Salvei em Downloads: abra o app Drive, toque em + e em Fazer upload. Para enviar direto, configure o Google Drive em Perfil.');
      }
      if (navigator.onLine === false) return msg('Sem internet. Salve no celular e envie depois.');
      if (!window.google?.accounts?.oauth2) {
        msg('Carregando o Google…');
        return carregarGoogle().then(() => msg('Pronto. Toque de novo em "Enviar para o Google Drive".'), err => msg(err.message));
      }
      const b = e.target.closest('button');
      b.disabled = true;
      try {
        const token = await autorizar(pref.driveClientId);
        msg('Enviando…');
        await enviar(token, blob, nome);
        msg('Enviado para o seu Google Drive.');
        avisar('Enviado para o Google Drive.');
      } catch (err) { msg(err.message); }
      b.disabled = false;
    };
    if (!d.open) d.showModal();
  }

  return { abrir, fechar };
})();
