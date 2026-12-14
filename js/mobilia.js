'use strict';
/* Catálogo de móveis e pontos de instalação, com os símbolos vistos de cima.
   Medidas em metros, centradas em (0,0). O fundo da peça (lado que encosta na parede) é y = -p/2. */
const MOBILIA = (() => {
  const R = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  const L = (x0, y0, x1, y1) => [[x0, y0], [x1, y1]];
  const E = (cx, cy, rx, ry = rx, n = 20) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos(i / n * 2 * Math.PI) * rx, cy + Math.sin(i / n * 2 * Math.PI) * ry]);
  const caixa = (l, p) => R(-l / 2, -p / 2, l / 2, p / 2);

  const sofa = lugares => (l, p) => [caixa(l, p), R(-l / 2 + 0.15, -p / 2 + 0.22, l / 2 - 0.15, p / 2),
    ...Array.from({ length: lugares - 1 }, (_, i) => { const x = -l / 2 + 0.15 + (i + 1) * (l - 0.3) / lugares; return L(x, -p / 2 + 0.22, x, p / 2); })];
  const cama = travesseiros => (l, p) => [caixa(l, p), L(-l / 2, -p / 2 + 0.55, l / 2, -p / 2 + 0.55),
    ...(travesseiros === 2 ? [R(-l / 2 + 0.1, -p / 2 + 0.1, -0.05, -p / 2 + 0.45), R(0.05, -p / 2 + 0.1, l / 2 - 0.1, -p / 2 + 0.45)] : [R(-l / 2 + 0.12, -p / 2 + 0.1, l / 2 - 0.12, -p / 2 + 0.45)])];
  const cadeira = (x, y) => R(x - 0.2, y - 0.2, x + 0.2, y + 0.2);
  const mesa = porLado => (l, p) => [caixa(l, p), ...Array.from({ length: porLado }, (_, i) => {
    const x = -l / 2 + (i + 0.5) * l / porLado;
    return [cadeira(x, -p / 2 - 0.25), cadeira(x, p / 2 + 0.25)];
  }).flat()];
  const armario = (l, p) => [caixa(l, p), L(-l / 2, -p / 2, l / 2, p / 2), L(-l / 2, p / 2, l / 2, -p / 2)];
  const simples = (l, p) => [caixa(l, p)];
  const comFrente = (l, p) => [caixa(l, p), L(-l / 2, p / 2 - 0.07, l / 2, p / 2 - 0.07)];
  const tambor = (l, p) => [caixa(l, p), E(0, 0.03, Math.min(l, p) * 0.33)];
  const bocas = (l, p) => [caixa(l, p), ...[-1, 1].flatMap(i => [-1, 1].map(j => E(i * l * 0.23, j * p * 0.23, Math.min(l, p) * 0.14)))];
  const cuba = (l, p) => [caixa(l, p), R(-0.25, -p / 2 + 0.1, 0.25, p / 2 - 0.08), E(0, -p / 2 + 0.06, 0.03)];

  /* [id, nome, largura, profundidade, encosta na parede, desenho] */
  const GRUPOS = [
    ['Sala', [
      ['sofa2', 'Sofá 2 lugares', 1.6, 0.9, true, sofa(2)], ['sofa3', 'Sofá 3 lugares', 2.1, 0.9, true, sofa(3)],
      ['poltrona', 'Poltrona', 0.8, 0.85, false, sofa(1)], ['centro', 'Mesa de centro', 1, 0.6, false, simples],
      ['rack', 'Rack / TV', 1.6, 0.45, true, (l, p) => [caixa(l, p), L(-l * 0.35, -p / 2 + 0.08, l * 0.35, -p / 2 + 0.08)]],
      ['estante', 'Estante', 1.2, 0.35, true, armario]]],
    ['Jantar', [
      ['mesa4', 'Mesa 4 lugares', 1.2, 0.8, false, mesa(2)], ['mesa6', 'Mesa 6 lugares', 1.8, 0.9, false, mesa(3)],
      ['mesar', 'Mesa redonda', 1.1, 1.1, false, (l, p) => [E(0, 0, l / 2, p / 2), cadeira(0, -p / 2 - 0.22), cadeira(0, p / 2 + 0.22), cadeira(-l / 2 - 0.22, 0), cadeira(l / 2 + 0.22, 0)]],
      ['aparador', 'Aparador', 1.2, 0.4, true, simples], ['cadeira', 'Cadeira', 0.45, 0.5, false, comFrente]]],
    ['Cozinha', [
      ['geladeira', 'Geladeira', 0.7, 0.7, true, comFrente], ['fogao', 'Fogão', 0.6, 0.65, true, bocas], ['cooktop', 'Cooktop', 0.6, 0.5, true, bocas],
      ['pia', 'Pia com bancada', 1.2, 0.6, true, cuba], ['bancada', 'Bancada', 1.5, 0.6, true, simples], ['armcoz', 'Armário de cozinha', 1.2, 0.6, true, armario],
      ['ilha', 'Ilha', 1.6, 0.9, false, simples], ['lavalouca', 'Lava-louças', 0.6, 0.6, true, comFrente]]],
    ['Quarto', [
      ['casal', 'Cama de casal', 1.38, 1.88, true, cama(2)], ['queen', 'Cama queen', 1.58, 1.98, true, cama(2)], ['king', 'Cama king', 1.93, 2.03, true, cama(2)],
      ['solteiro', 'Cama de solteiro', 0.88, 1.88, true, cama(1)], ['berco', 'Berço', 0.7, 1.3, true, cama(1)],
      ['rede', 'Rede', 0.9, 2.4, false, (l, p) => [L(0, -p / 2, -l / 2, -p / 4), L(0, -p / 2, l / 2, -p / 4), R(-l / 2, -p / 4, l / 2, p / 4), L(-l / 2, p / 4, 0, p / 2), L(l / 2, p / 4, 0, p / 2)]],
      ['roupeiro', 'Guarda-roupa', 1.8, 0.6, true, armario], ['criado', 'Criado-mudo', 0.45, 0.4, true, comFrente],
      ['comoda', 'Cômoda', 1, 0.45, true, comFrente], ['escrivaninha', 'Escrivaninha', 1.2, 0.6, true, (l, p) => [caixa(l, p), cadeira(0, p / 2 + 0.15)]]]],
    ['Banheiro', [
      ['vaso', 'Vaso sanitário', 0.4, 0.65, true, (l, p) => [R(-l / 2, -p / 2, l / 2, -p / 2 + 0.18), E(0, 0.08, l * 0.42, (p - 0.18) / 2)]],
      ['lavatorio', 'Lavatório', 0.5, 0.42, true, (l, p) => [caixa(l, p), E(0, 0.02, l * 0.36, p * 0.32)]],
      ['bancban', 'Bancada com cuba', 1, 0.5, true, (l, p) => [caixa(l, p), E(0, 0.02, 0.2, 0.15)]],
      ['box', 'Box com chuveiro', 0.9, 0.9, true, (l, p) => [caixa(l, p), L(-l / 2, -p / 2, l / 2, p / 2), L(-l / 2, p / 2, l / 2, -p / 2), E(0, 0, 0.06)]],
      ['banheira', 'Banheira', 1.7, 0.75, true, (l, p) => [caixa(l, p), E(0, 0, l / 2 - 0.1, p / 2 - 0.1)]]]],
    ['Serviço', [
      ['tanque', 'Tanque', 0.6, 0.55, true, cuba], ['lavadora', 'Máquina de lavar', 0.65, 0.65, true, tambor], ['secadora', 'Secadora', 0.6, 0.6, true, tambor],
      ['armserv', 'Armário de serviço', 0.8, 0.4, true, armario]]],
    ['Externo e geral', [
      ['carro', 'Carro', 1.8, 4.4, false, (l, p) => [caixa(l, p), R(-l / 2 + 0.15, -p * 0.18, l / 2 - 0.15, p * 0.25)]],
      ['moto', 'Moto', 0.7, 2, false, (l, p) => [E(0, -p / 2 + 0.3, 0.1, 0.3), E(0, p / 2 - 0.3, 0.1, 0.3), L(0, -p / 2 + 0.6, 0, p / 2 - 0.6), L(-l / 2, p / 4, l / 2, p / 4)]],
      ['churrasqueira', 'Churrasqueira', 0.8, 0.6, true, armario],
      ['escada', 'Escada', 0.9, 2.7, false, (l, p) => [caixa(l, p), ...Array.from({ length: Math.max(Math.round(p / 0.28) - 1, 1) }, (_, i) => { const y = -p / 2 + (i + 1) * p / Math.max(Math.round(p / 0.28), 2); return L(-l / 2, y, l / 2, y); }), [[0, p / 2 - 0.1], [0, -p / 2 + 0.15], [-0.1, -p / 2 + 0.35]], L(0, -p / 2 + 0.15, 0.1, -p / 2 + 0.35)]],
      ['pilar', 'Pilar', 0.2, 0.2, false, armario],
      ['split', 'Ar-condicionado split', 0.9, 0.22, true, comFrente],
      ['vasoplanta', 'Vaso de planta', 0.45, 0.45, false, (l) => [E(0, 0, l / 2), E(0, 0, l / 5)]],
      ['livre', 'Outra peça (dê um nome)', 1, 0.5, false, simples]]],
  ];

  /* Pontos de instalação: círculo com a sigla. */
  const PONTOS = [['tomada', 'Tomada', 'T'], ['interruptor', 'Interruptor', 'S'], ['luz', 'Ponto de luz', 'L'], ['agua', 'Ponto de água', 'AF'],
    ['esgoto', 'Esgoto / ralo', 'E'], ['gas', 'Ponto de gás', 'G'], ['quadro', 'Quadro de energia', 'QD'], ['dados', 'TV / internet', 'D']];

  const POR_ID = {};
  GRUPOS.forEach(([, itens]) => itens.forEach(([id, nome, l, p, encosta, desenho]) => { POR_ID[id] = { id, nome, l, p, encosta, desenho, ponto: false }; }));
  PONTOS.forEach(([id, nome, sigla]) => { POR_ID[id] = { id, nome, l: 0.24, p: 0.24, encosta: true, sigla, ponto: true, desenho: l => [E(0, 0, l / 2, l / 2, 16)] }; });

  const de = id => POR_ID[id] || POR_ID.livre;
  /* Linhas do símbolo já giradas e posicionadas na planta. */
  function tracos(m) {
    const a = (m.ang || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return de(m.t).desenho(m.w, m.d).map(l => l.map(([x, y]) => ({ x: m.x + x * c - y * s, y: m.y + x * s + y * c })));
  }

  return {
    de, tracos,
    moveis: () => GRUPOS.map(([g, itens]) => [g, itens.map(i => [i[0], i[1]])]),
    pontos: () => [['Pontos de instalação', PONTOS.map(p => [p[0], `${p[2]} · ${p[1]}`])]],
  };
})();
