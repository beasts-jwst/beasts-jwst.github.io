/* Beasts in the Bubbles — cube explorer
 *
 * Steps through an IFU cube one wavelength channel at a time.
 * Currently driven by a TOY two-component model (not data): an older
 * continuum-dominated companion (A) and a young burst with strong
 * Hβ + [O III] (B) at z = 8.2. To show a real system, replace model()
 * with a loader for a pre-rendered cube; the drawing code only needs
 * lam[], sA[], sB[], gA[], gB[] in the same shapes.
 */
(function () {
  const root = document.getElementById('cube-explorer');
  if (!root) return;

  const SVGNS = 'http://www.w3.org/2000/svg';

  function model() {
    const Z = 8.2;                 // toy redshift
    const N = 110;                 // wavelength channels
    const L0 = 0.8, L1 = 5.2;      // um, observed
    const NP = 24;                 // spaxels per side, 0.1 arcsec each
    const lam = [];                // um, observed
    for (let i = 0; i < N; i++) lam.push(L0 + (L1 - L0) * i / (N - 1));
    const obs = (rest) => rest * (1 + Z);   // um, rest -> observed
    const lyaObs = obs(0.12157), balObs = obs(0.3646);   // um
    const cont = (l, amp, beta, bal) => {
      const t = Math.min(1, Math.max(0, (l - lyaObs) / 0.06));   // soft damped edge, 0.06 um wide
      return amp * Math.pow(l / 1.5, beta) * t * (l > balObs ? bal : 1);
    };
    // Gaussian line at R ~ 100; c in um, f in arbitrary f_lambda * um
    const gl = (l, c, f) => { const s = c / (100 * 2.355); return f * Math.exp(-0.5 * ((l - c) / s) ** 2) / (s * 2.5066); };
    const rest = [0.3728, 0.43405, 0.48613, 0.49589, 0.50070];   // um: [O II], Hγ, Hβ, [O III] 4959, 5007
    const lines = (l, k) => rest.reduce((acc, r, j) => acc + gl(l, obs(r), k[j]), 0);
    const kA = [0.003, 0.0015, 0.004, 0.004, 0.012];
    const kB = [0.004, 0.005, 0.012, 0.017, 0.05];
    const sA = lam.map((l) => cont(l, 1.0, -1.6, 1.4) + lines(l, kA));   // f_lambda, arbitrary
    const sB = lam.map((l) => cont(l, 0.6, -2.4, 1.0) + lines(l, kB));
    const g = (x, y, cx, cy) => Math.exp(-0.5 * ((x - cx) ** 2 + (y - cy) ** 2) / (1.4 * 1.4));   // PSF sigma 1.4 pix
    const gA = [], gB = [];
    for (let y = 0; y < NP; y++) for (let x = 0; x < NP; x++) { gA.push(g(x, y, 11.0, 13.0)); gB.push(g(x, y, 13.2, 10.6)); }
    let gmax = 0;
    const cmax = sA.map((a, i) => {
      let m = 0;
      for (let p = 0; p < gA.length; p++) m = Math.max(m, a * gA[p] + sB[i] * gB[p]);
      gmax = Math.max(gmax, m);
      return m;
    });
    return { Z, N, L0, L1, NP, lam, sA, sB, gA, gB, cmax, gmax, obs };
  }

  const m = model();
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = m.NP; canvas.height = m.NP;
  const img = ctx.createImageData(m.NP, m.NP);
  const slider = root.querySelector('input[type=range]');
  const svg = root.querySelector('svg.spectrum');
  const out = {
    obs: root.querySelector('[data-out=obs]'),
    rest: root.querySelector('[data-out=rest]'),
    where: root.querySelector('[data-out=where]'),
  };
  const playBtn = root.querySelector('button.play');

  let chan = Math.round((m.obs(0.5007) - m.L0) / (m.L1 - m.L0) * (m.N - 1));
  let sel = 10 * m.NP + 13;
  let timer = null;
  slider.max = String(m.N - 1);

  // Spectrum axes: x in um -> svg px, y in arbitrary flux -> svg px
  const X = (l) => 40 + (l - m.L0) / (m.L1 - m.L0) * 500;
  const Y = (f) => 180 - Math.min(f, 1.6) / 1.6 * 150;
  const el = (name, attrs, text) => {
    const e = document.createElementNS(SVGNS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text) e.textContent = text;
    svg.appendChild(e);
    return e;
  };
  const pts = (s) => s.map((f, i) => X(m.lam[i]).toFixed(1) + ',' + Y(f).toFixed(1)).join(' ');

  el('line', { x1: 40, y1: 180, x2: 540, y2: 180, stroke: 'rgba(185,167,252,0.35)' });
  [1, 2, 3, 4, 5].forEach((t) => el('text', { x: X(t), y: 198, class: 'tick', 'text-anchor': 'middle' }, String(t)));
  [['Lyα', 0.12157], ['[O II]', 0.3728], ['Hγ', 0.43405], ['Hβ + [O III]', 0.4934]].forEach(([label, r]) => {
    const x = X(m.obs(r));
    el('line', { x1: x, y1: 28, x2: x, y2: 180, stroke: 'rgba(255,255,255,0.12)', 'stroke-dasharray': '2 3' });
    el('text', { x, y: 20, class: 'linelabel', 'text-anchor': 'middle' }, label);
  });
  el('text', { x: 290, y: 208, class: 'tick', 'text-anchor': 'middle' }, 'observed wavelength (μm)');
  el('polyline', { points: pts(m.sA), fill: 'none', stroke: '#4f8cff', 'stroke-width': 1.6 });
  el('polyline', { points: pts(m.sB), fill: 'none', stroke: '#f5a524', 'stroke-width': 1.6 });
  const selLine = el('polyline', { fill: 'none', stroke: '#ffffff', 'stroke-width': 1.2, 'stroke-dasharray': '3 2' });
  const cursor = el('line', { y1: 26, y2: 182, stroke: '#b9a7fc', 'stroke-width': 2 });

  function draw() {
    const fa = m.sA[chan], fb = m.sB[chan];
    const norm = Math.max(m.cmax[chan], 0.08 * m.gmax);
    for (let p = 0; p < m.gA.length; p++) {
      const x = p % m.NP, y = Math.floor(p / m.NP);
      const ia = fa * m.gA[p], ib = fb * m.gB[p];
      const h = Math.sin(x * 12.9898 + y * 78.233 + chan * 37.719) * 43758.5453;
      const n = (h - Math.floor(h) - 0.5) * 0.05;   // faint fixed noise, for texture only
      const v = Math.min(1, Math.sqrt(Math.max(0, (ia + ib) / norm + n)));
      const fr = ib / (ia + ib + 1e-12);            // fraction of light from the burst
      const o = p * 4;
      img.data[o] = v * (79 + fr * (245 - 79));
      img.data[o + 1] = v * (140 + fr * (165 - 140));
      img.data[o + 2] = v * (255 + fr * (36 - 255));
      img.data[o + 3] = 255;
      if (p === sel) { img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; }
    }
    ctx.putImageData(img, 0, 0);

    const l = m.lam[chan];   // um, observed
    cursor.setAttribute('x1', X(l)); cursor.setAttribute('x2', X(l));
    selLine.setAttribute('points', pts(m.sA.map((a, i) => (a * m.gA[sel] + m.sB[i] * m.gB[sel]) * 1.5)));
    slider.value = String(chan);
    out.obs.textContent = l.toFixed(2);
    out.rest.textContent = String(Math.round(l / (1 + m.Z) * 1e4));   // Å, rest frame
    out.where.textContent = l < m.obs(0.12157) ? 'shortward of Lyα: absorbed'
      : Math.abs(l - m.obs(0.4934)) < 0.12 ? 'Hβ + [O III]'
      : Math.abs(l - m.obs(0.3728)) < 0.06 ? '[O II]' : 'continuum';
    canvas.setAttribute('aria-label', 'Model IFU image at ' + l.toFixed(2) +
      ' micron. Blue is the older component, orange the burst.');
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    playBtn.textContent = 'Play sweep';
    playBtn.setAttribute('aria-pressed', 'false');
  }

  slider.addEventListener('input', () => { chan = Number(slider.value); draw(); });
  playBtn.addEventListener('click', () => {
    if (timer) { stop(); return; }
    timer = setInterval(() => { chan = (chan + 1) % m.N; draw(); }, 90);
    playBtn.textContent = 'Pause';
    playBtn.setAttribute('aria-pressed', 'true');
  });
  root.querySelectorAll('button[data-jump]').forEach((b) => {
    b.addEventListener('click', () => {
      const v = b.getAttribute('data-jump');
      const l = v.startsWith('rest:') ? m.obs(Number(v.slice(5))) : Number(v);   // um
      chan = Math.round((l - m.L0) / (m.L1 - m.L0) * (m.N - 1));
      draw();
    });
  });
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / r.width * m.NP);
    const y = Math.floor((e.clientY - r.top) / r.height * m.NP);
    if (x >= 0 && x < m.NP && y >= 0 && y < m.NP) { sel = y * m.NP + x; draw(); }
  });
  draw();
})();
