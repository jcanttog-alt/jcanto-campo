'use strict';
/* Medição em realidade aumentada (WebXR + ARCore): marca os cantos do piso e devolve o contorno em metros.
   Experimental: só existe no Chrome para Android em aparelhos com suporte a ARCore. */

const AR = (() => {
  async function disponivel() {
    try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); }
    catch { return false; }
  }

  async function medir() {
    const root = document.getElementById('ar');
    root.hidden = false;
    root.innerHTML = `<div class="ar-info" id="arInfo">Mova o celular devagar, apontando para o piso…</div>
      <div class="ar-mira"></div>
      <div class="ar-botoes">
        <button class="b" id="arSair">Cancelar</button>
        <button class="b" id="arDesf">Desfazer</button>
        <button class="b forte" id="arMarcar" disabled>Marcar canto</button>
        <button class="b" id="arFechar" disabled>Fechar</button>
      </div>`;
    let session;
    try {
      session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test', 'dom-overlay'], domOverlay: { root } });
    } catch (e) {
      root.hidden = true;
      throw new Error('Não foi possível iniciar a câmera em AR: ' + e.message);
    }
    const gl = document.createElement('canvas').getContext('webgl', { xrCompatible: true, alpha: true });
    await gl.makeXRCompatible();
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
    const ref = await session.requestReferenceSpace('local');
    const viewer = await session.requestReferenceSpace('viewer');
    const fonte = await session.requestHitTestSource({ space: viewer });

    const prog = gl.createProgram();
    for (const [tipo, src] of [[gl.VERTEX_SHADER, 'attribute vec3 p;uniform mat4 P,V;void main(){gl_Position=P*V*vec4(p,1.);gl_PointSize=18.;}'],
      [gl.FRAGMENT_SHADER, 'precision mediump float;uniform vec3 c;void main(){gl_FragColor=vec4(c,1.);}']]) {
      const sh = gl.createShader(tipo); gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(), aP = gl.getAttribLocation(prog, 'p');
    const uP = gl.getUniformLocation(prog, 'P'), uV = gl.getUniformLocation(prog, 'V'), uC = gl.getUniformLocation(prog, 'c');
    const desenha = (modo, verts, cor) => {
      if (!verts.length) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts.flat()), gl.STREAM_DRAW);
      gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
      gl.uniform3fv(uC, cor); gl.drawArrays(modo, 0, verts.length);
    };

    const pts = [];
    let mira = null;
    const d = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    const info = $('#arInfo'), bM = $('#arMarcar'), bF = $('#arFechar');

    return new Promise(resolve => {
      let resultado = null;
      $('#arMarcar').onclick = () => { if (mira) pts.push([...mira]); };
      $('#arDesf').onclick = () => pts.pop();
      $('#arFechar').onclick = () => { resultado = pts.map(p => ({ x: p[0], y: p[2] })); session.end(); };
      $('#arSair').onclick = () => session.end();
      session.addEventListener('end', () => { root.hidden = true; root.innerHTML = ''; resolve(resultado); });
      const quadro = (_, frame) => {
        session.requestAnimationFrame(quadro);
        const pose = frame.getViewerPose(ref);
        const hit = frame.getHitTestResults(fonte)[0];
        const hp = hit && hit.getPose(ref);
        mira = hp ? [hp.transform.position.x, hp.transform.position.y, hp.transform.position.z] : null;
        bM.disabled = !mira; bF.disabled = pts.length < 3;
        info.textContent = !mira ? 'Procurando o piso… mova o celular devagar'
          : !pts.length ? 'Aponte para o 1º canto e toque em Marcar'
            : `Canto ${pts.length + 1} · trecho atual: ${br(d(pts[pts.length - 1], mira))} m`;
        if (!pose) return;
        const layer = session.renderState.baseLayer;
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        for (const view of pose.views) {
          const vp = layer.getViewport(view);
          gl.viewport(vp.x, vp.y, vp.width, vp.height);
          gl.uniformMatrix4fv(uP, false, view.projectionMatrix);
          gl.uniformMatrix4fv(uV, false, view.transform.inverse.matrix);
          const linha = mira ? [...pts, mira] : pts;
          desenha(gl.LINE_STRIP, linha, [0.93, 0.47, 0.16]);
          desenha(gl.POINTS, pts, [0.14, 0.22, 0.34]);
          if (mira) {
            const anel = Array.from({ length: 33 }, (_, i) => [mira[0] + Math.cos(i / 32 * 6.2832) * 0.07, mira[1], mira[2] + Math.sin(i / 32 * 6.2832) * 0.07]);
            desenha(gl.LINE_STRIP, anel, [1, 1, 1]);
          }
        }
      };
      session.requestAnimationFrame(quadro);
    });
  }
  return { disponivel, medir };
})();
