/* Beasts in the Bubbles — cube viewer
 *
 * Shows the NIRSpec IFU cubes of the three systems one wavelength bin at a time, next to the
 * deblended component spectra of the overview paper. Data: data/cubes/beasts-N.png (greyscale sprite, one
 * tile per bin) and beasts-N.json (bin wavelengths, geometry, component positions, compass,
 * spectra), written by tools/export_cube_previews.py.
 */
(function () {
  const root = document.getElementById('cube-explorer');
  if (!root) return;

  const NS = 'http://www.w3.org/2000/svg';
  const COL = { A: '#6896ff', B: '#ff8c00', C: '#4cb86a', total: '#c3c7cd' };
  // rest-frame vacuum wavelengths [Å]
  const MARKS = [['Lyα', 1215.67], ['C III]', 1908.7], ['[O II]', 3728.5], ['Hγ', 4341.7], ['Hβ+[O III]', 4935]];
  const LINES = [['C III] λ1909', 1908.7], ['[O II] λ3727', 3728.5], ['[Ne III] λ3869', 3869.9], ['Hδ', 4102.9],
                 ['Hγ', 4341.7], ['Hβ', 4862.7], ['[O III] λ4959', 4960.3], ['[O III] λ5007', 5008.2]];

  const tabs = Array.from(root.querySelectorAll('[role=tab]'));
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const overlay = root.querySelector('svg.overlay');
  const plot = root.querySelector('svg.spectrum');
  const key = root.querySelector('.key');
  const slider = root.querySelector('input[type=range]');
  const playBtn = root.querySelector('button.play');
  const out = { obs: root.querySelector('[data-out=obs]'), rest: root.querySelector('[data-out=rest]'),
                line: root.querySelector('[data-out=line]') };

  const cache = {};
  let S = null;         // current system: meta + decoded sprite
  let bin = 0;
  let timer = null;
  let img = null;

  function el(parent, name, attrs, text) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent.appendChild(e);
    return e;
  }

  function load(n) {
    if (cache[n]) return cache[n];
    const meta = fetch('data/cubes/beasts-' + n + '.json').then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
    const sprite = new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth; c.height = im.naturalHeight;
        const cx = c.getContext('2d');
        cx.drawImage(im, 0, 0);
        const d = cx.getImageData(0, 0, c.width, c.height).data;
        const g = new Uint8Array(c.width * c.height);
        for (let i = 0; i < g.length; i++) g[i] = d[4 * i];
        resolve({ grey: g, width: c.width });
      };
      im.onerror = reject;
      im.src = 'data/cubes/beasts-' + n + '.png';
    });
    cache[n] = Promise.all([meta, sprite]).then(([m, s]) => Object.assign(m, s));
    return cache[n];
  }

  // ── spectrum panel ──
  const P = { x0: 52, x1: 592, y0: 22, y1: 214, l0: 0.75, l1: 5.25 };   // svg px; um
  let X, Y, cursor;

  function drawPlot() {
    plot.textContent = '';
    X = (l) => P.x0 + (l - P.l0) / (P.l1 - P.l0) * (P.x1 - P.x0);
    // y range from the rest-UV continuum of the total (as in Fig. 1): strong lines run off the top
    const lya = 0.12157 * (1 + S.z);                                // um, observed
    const uv = S.spec.total.filter((v, i) => v != null && S.spec_wave[i] > 1.03 * lya && S.spec_wave[i] < 3.0)
      .sort((a, b) => a - b);
    const top = 1.6 * uv[Math.floor(0.95 * (uv.length - 1))];
    const bot = -0.08 * top;
    Y = (f) => P.y1 - (Math.max(bot - top, Math.min(3 * top, f)) - bot) / (top - bot) * (P.y1 - P.y0);
    const clip = 'clip-' + S.name;
    el(el(plot, 'clipPath', { id: clip }), 'rect', { x: P.x0, y: P.y0, width: P.x1 - P.x0, height: P.y1 - P.y0 });

    el(plot, 'line', { x1: P.x0, x2: P.x1, y1: Y(0), y2: Y(0), stroke: '#3a3f48', 'stroke-dasharray': '3 3' });
    el(plot, 'line', { x1: P.x0, x2: P.x1, y1: P.y1, y2: P.y1, stroke: '#5a606b' });
    el(plot, 'line', { x1: P.x0, x2: P.x0, y1: P.y0, y2: P.y1, stroke: '#5a606b' });
    for (let t = 1; t <= 5; t++) {
      el(plot, 'line', { x1: X(t), x2: X(t), y1: P.y1, y2: P.y1 + 4, stroke: '#5a606b' });
      el(plot, 'text', { x: X(t), y: P.y1 + 17, 'text-anchor': 'middle' }, String(t));
    }
    el(plot, 'text', { x: (P.x0 + P.x1) / 2, y: P.y1 + 34, 'text-anchor': 'middle' }, 'Observed wavelength (μm)');
    const step = niceStep(top / 4);
    for (let v = step; v < top; v += step) {
      el(plot, 'line', { x1: P.x0 - 4, x2: P.x0, y1: Y(v), y2: Y(v), stroke: '#5a606b' });
      el(plot, 'text', { x: P.x0 - 7, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v));
    }
    el(plot, 'text', { x: 12, y: (P.y0 + P.y1) / 2, 'text-anchor': 'middle',
                       transform: 'rotate(-90 12 ' + (P.y0 + P.y1) / 2 + ')' }, 'fλ');

    for (const [name, rest] of MARKS) {
      const x = X(rest * (1 + S.z) / 1e4);   // um, observed
      if (x < P.x0 || x > P.x1) continue;
      el(plot, 'line', { x1: x, x2: x, y1: P.y0 + 4, y2: P.y1, stroke: '#3a3f48', 'stroke-dasharray': '1 3' });
      el(plot, 'text', { x, y: P.y0 - 4, 'text-anchor': 'middle', class: 'lbl' }, name);
    }

    cursor = el(plot, 'rect', { y: P.y0, height: P.y1 - P.y0, fill: 'rgba(185,167,252,0.2)' });
    const labs = Object.keys(S.spec);
    for (const lab of ['total', ...labs.filter((l) => l !== 'total')]) {
      el(plot, 'path', { d: path(S.spec_wave, S.spec[lab]), fill: 'none', stroke: COL[lab], 'clip-path': 'url(#' + clip + ')',
                         'stroke-width': lab === 'total' ? 1 : 1.4, 'stroke-linejoin': 'round' });
    }

    key.textContent = '';
    for (const lab of [...labs.filter((l) => l !== 'total'), 'total']) {
      const s = document.createElement('span');
      const i = document.createElement('i');
      i.style.background = COL[lab];
      s.appendChild(i);
      s.appendChild(document.createTextNode(lab === 'total' ? 'total' : S.name + lab));
      key.appendChild(s);
    }
  }

  function path(w, f) {
    let d = '', pen = false;
    for (let i = 0; i < w.length; i++) {
      if (f[i] == null || w[i] == null || w[i] < P.l0 || w[i] > P.l1) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + X(w[i]).toFixed(1) + ',' + Y(f[i]).toFixed(1);
      pen = true;
    }
    return d;
  }

  function niceStep(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= x);
  }
  function fmt(v) { return Math.abs(v) >= 10 ? v.toFixed(0) : v.toPrecision(2).replace(/\.?0+$/, ''); }

  // ── image panel ──
  function drawOverlay() {
    overlay.textContent = '';
    const c = Object.values(S.components);
    const mx = c.reduce((a, p) => a + p[0], 0) / c.length, my = c.reduce((a, p) => a + p[1], 0) / c.length;
    for (const lab in S.components) {
      const [x, y] = S.components[lab].map((v) => v + 0.5);   // pixel centre
      let dx = x - (mx + 0.5), dy = y - (my + 0.5);
      const r = Math.hypot(dx, dy);
      if (r < 1.5) { dx = -1; dy = 0; } else { dx /= r; dy /= r; }   // a central component: label to the side
      el(overlay, 'line', { x1: x + 2 * dx, y1: y + 2 * dy, x2: x + 4 * dx, y2: y + 4 * dy,
                            stroke: COL[lab], 'stroke-width': 0.45 });
      el(overlay, 'text', { x: x + 5.6 * dx, y: y + 5.6 * dy + 0.8, 'text-anchor': 'middle', fill: COL[lab],
                            'font-size': 2.6, 'font-weight': 600, stroke: '#000', 'stroke-width': 0.5,
                            'paint-order': 'stroke' }, lab);
    }
    const o = [35.5, 35.5], L = 3.2;
    for (const k of ['N', 'E']) {
      const [ux, uy] = S.compass[k];
      el(overlay, 'line', { x1: o[0], y1: o[1], x2: o[0] + L * ux, y2: o[1] + L * uy, stroke: '#c3c7cd', 'stroke-width': 0.3 });
      el(overlay, 'text', { x: o[0] + (L + 1.4) * ux, y: o[1] + (L + 1.4) * uy + 0.6, 'text-anchor': 'middle',
                            fill: '#c3c7cd', 'font-size': 1.8 }, k);
    }
    // 0.5 arcsec scale bar
    const px = 0.5 / S.pixscale_arcsec;
    el(overlay, 'line', { x1: 2, x2: 2 + px, y1: 37.5, y2: 37.5, stroke: '#c3c7cd', 'stroke-width': 0.3 });
    el(overlay, 'text', { x: 2 + px / 2, y: 36.4, 'text-anchor': 'middle', fill: '#c3c7cd', 'font-size': 1.8 }, '0.5″');
  }

  function draw() {
    const n = S.side, r = Math.floor(bin / S.ncol), c = bin % S.ncol;
    for (let y = 0; y < n; y++) {
      const row = (r * n + y) * S.width + c * n;
      for (let x = 0; x < n; x++) {
        const v = S.grey[row + x], o = 4 * (y * n + x);
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const lam = S.lam[bin];                                         // um, observed
    const lo = bin > 0 ? (S.lam[bin - 1] + lam) / 2 : lam - (S.lam[1] - lam) / 2;
    const hi = bin < S.nbins - 1 ? (S.lam[bin + 1] + lam) / 2 : lam + (lam - S.lam[bin - 1]) / 2;
    cursor.setAttribute('x', X(lo).toFixed(1));
    cursor.setAttribute('width', Math.max(1.5, X(hi) - X(lo)).toFixed(1));
    slider.value = String(bin);

    const rest = lam / (1 + S.z) * 1e4;                             // Å
    out.obs.textContent = lam.toFixed(3);
    out.rest.textContent = String(Math.round(rest));
    const tol = Math.max(15, 0.6 * (hi - lo) / (1 + S.z) * 1e4);    // Å, rest
    const hit = LINES.find(([, l]) => Math.abs(rest - l) < tol);
    out.line.textContent = rest < 1215.67 ? 'below Lyα' : hit ? hit[0] : '';
    out.line.hidden = !out.line.textContent;
    canvas.setAttribute('aria-label', S.name + ' IFU image at ' + lam.toFixed(2) + ' micron observed, ' +
                        Math.round(rest) + ' Å rest frame');
  }

  function nearestBin(restA) {
    const l = restA * (1 + S.z) / 1e4;
    let best = 0;
    S.lam.forEach((v, i) => { if (Math.abs(v - l) < Math.abs(S.lam[best] - l)) best = i; });
    return best;
  }

  function show(n) {
    const keepRest = S ? S.lam[bin] / (1 + S.z) * 1e4 : 5008.2;
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.sys === n)));
    load(n).then((s) => {
      S = s;
      canvas.width = canvas.height = S.side;
      img = ctx.createImageData(S.side, S.side);
      slider.max = String(S.nbins - 1);
      bin = nearestBin(keepRest);
      drawPlot();
      drawOverlay();
      draw();
    }).catch(() => {
      root.querySelector('.explorer-grid').innerHTML =
        '<p class="small">The cube data could not be loaded.</p>';
    });
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    playBtn.textContent = 'Play';
    playBtn.setAttribute('aria-pressed', 'false');
  }

  tabs.forEach((t) => t.addEventListener('click', () => show(t.dataset.sys)));
  slider.addEventListener('input', () => { if (S) { bin = Number(slider.value); draw(); } });
  playBtn.addEventListener('click', () => {
    if (timer) { stop(); return; }
    if (!S) return;
    timer = setInterval(() => { bin = (bin + 1) % S.nbins; draw(); }, 70);
    playBtn.textContent = 'Pause';
    playBtn.setAttribute('aria-pressed', 'true');
  });

  show('1');
})();
