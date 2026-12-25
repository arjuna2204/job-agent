/* Pipeline Scout field: every company from the latest run as one square, in rank order,
   shaded by score. Squares fly in from scattered positions the first time the card is
   seen, swell around the pointer, ripple out from a tap, and the score chips filter.
   It sleeps while off screen or hidden; with reduced motion it draws still frames only.
   Without JS, or if the data can't load, the card keeps its top-five bars. */
(function () {
  'use strict';
  var face = document.querySelector('[data-ps-field]');
  if (!face || !window.HTMLCanvasElement) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var box = face.querySelector('.pf');
  var canvas = box.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  var readEl = face.querySelector('[data-pf-read]');
  var countEl = face.querySelector('[data-pf-count]');
  var chips = Array.prototype.slice.call(face.querySelectorAll('[data-band]'));

  var BAND = [ // lowest score in band, colour
    { min: 70, c: '#3A57F5' }, { min: 60, c: '#8DA2FA' }, { min: 50, c: '#C9D8FF' }, { min: -1, c: '#E2E2DA' }
  ];
  var TOP = '#FF6A4D', DIM = '#F1F1EC';
  function band(score) { for (var i = 0; i < BAND.length; i++) if (score >= BAND[i].min) return i; return 3; }

  var sq = [], cols = 0, cell = 0, gap = 2, W = 0, H = 0, dpr = 1;
  var filter = 'all', pointer = null, hover = -1, ripple = null, born = 0, visible = false, raf = 0;

  function layout() {
    var cs = getComputedStyle(box);
    var w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (!w || !sq.length) return;
    var maxH = Math.max(120, Math.min(260, face.clientHeight - 120 || 220));
    var n = sq.length;
    cols = Math.ceil(Math.sqrt(n * w / maxH));
    cell = Math.floor(w / cols);
    var rows = Math.ceil(n / cols);
    while (rows * cell > maxH && cell > 5) { cols++; cell = Math.floor(w / cols); rows = Math.ceil(n / cols); }
    W = cols * cell; H = rows * cell;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    sq.forEach(function (s, i) { s.tx = (i % cols) * cell; s.ty = Math.floor(i / cols) * cell; });
    draw(performance.now());
  }

  function shown(s) {
    if (filter === 'all') return true;
    var b = band(s.score);
    return (filter === '70' && b === 0) || (filter === '60' && b === 1) || (filter === '50' && b === 2) || (filter === '0' && b === 3);
  }

  // Returns true while something is still moving, so the loop can stop when settled.
  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var moving = false, size = cell - gap, swell = gap / size; // grow until neighbours touch, never merge
    for (var i = 0; i < sq.length; i++) {
      var s = sq[i];
      // arrival: fly in from a scattered start, staggered by rank
      var t = reduce ? 1 : Math.min(1, Math.max(0, (now - born - s.delay) / 700));
      var e = 1 - Math.pow(1 - t, 3);
      if (t < 1) moving = true;
      var x = s.sx + (s.tx - s.sx) * e, y = s.sy + (s.ty - s.sy) * e;
      // swell near the pointer, ripple from a tap
      var goal = 1;
      if (!reduce && pointer) {
        var dx = s.tx + size / 2 - pointer.x, dy = s.ty + size / 2 - pointer.y, d = Math.sqrt(dx * dx + dy * dy);
        goal += Math.max(0, 1 - d / (cell * 4)) * swell;
      }
      if (!reduce && ripple) {
        var rx = s.tx + size / 2 - ripple.x, ry = s.ty + size / 2 - ripple.y;
        var rd = Math.sqrt(rx * rx + ry * ry), front = (now - ripple.t) * 0.35;
        var k = Math.max(0, 1 - Math.abs(rd - front) / (cell * 2));
        goal += k * swell * Math.max(0, 1 - front / (Math.max(W, H) * 1.2));
      }
      s.k += (goal - s.k) * (reduce ? 1 : 0.22);
      if (Math.abs(goal - s.k) > 0.01) moving = true;
      var z = size * s.k * e;
      ctx.fillStyle = !shown(s) ? DIM : (s.rank === 1 ? TOP : BAND[band(s.score)].c);
      ctx.fillRect(x + (size - z) / 2, y + (size - z) / 2, z, z);
    }
    if (hover >= 0 && shown(sq[hover])) {   // the square under the pointer, raised and outlined
      var h = sq[hover], hz = size * 1.9, hx = h.tx + (size - hz) / 2, hy = h.ty + (size - hz) / 2;
      ctx.fillStyle = h.rank === 1 ? TOP : BAND[band(h.score)].c;
      ctx.fillRect(hx, hy, hz, hz);
      ctx.lineWidth = 2; ctx.strokeStyle = '#131313';
      ctx.strokeRect(hx - 1, hy - 1, hz + 2, hz + 2);
    }
    if (ripple && (now - ripple.t) * 0.35 > Math.max(W, H) * 1.3) ripple = null;
    if (ripple || pointer) moving = moving || !reduce;
    return moving;
  }

  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    if (draw(now)) raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && visible) raf = requestAnimationFrame(frame); }

  function read(i) {
    var s = sq[i] || sq[0];
    readEl.textContent = '#' + s.rank + ' ' + s.name + ' · ' + s.score + '/100';
  }
  function at(ev) {
    var r = canvas.getBoundingClientRect();
    var x = ev.clientX - r.left, y = ev.clientY - r.top;
    var c = Math.floor(x / cell), row = Math.floor(y / cell), i = row * cols + c;
    return { x: x, y: y, i: (c >= 0 && c < cols && i >= 0 && i < sq.length) ? i : -1 };
  }
  canvas.addEventListener('pointermove', function (ev) {
    var p = at(ev);
    pointer = { x: p.x, y: p.y };
    hover = p.i >= 0 && shown(sq[p.i]) ? p.i : -1;
    if (hover >= 0) read(hover);
    wake();
  });
  canvas.addEventListener('pointerleave', function () { pointer = null; hover = -1; read(0); wake(); });
  canvas.addEventListener('pointerdown', function (ev) {
    var p = at(ev);
    ripple = { x: p.x, y: p.y, t: performance.now() };
    if (p.i >= 0) { hover = p.i; read(p.i); }
    wake();
  });

  chips.forEach(function (b) {
    b.addEventListener('click', function () {
      filter = b.getAttribute('data-band');
      chips.forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
      var n = sq.filter(shown).length;
      countEl.textContent = n.toLocaleString('en-US');
      var first = sq.findIndex(shown);
      if (first >= 0) read(first);
      ripple = { x: W / 2, y: H / 2, t: performance.now() };
      wake();
    });
  });

  function start(companies) {
    var ranked = companies
      .filter(function (c) { return c && c.demo && typeof c.demo.rank === 'number' && typeof c.demo.score === 'number' && typeof c.name === 'string'; })
      .sort(function (a, b) { return a.demo.rank - b.demo.rank; });
    if (!ranked.length) return;
    sq = ranked.map(function (c, i) {
      return { name: c.name, rank: c.demo.rank, score: Math.round(c.demo.score), k: 1, delay: reduce ? 0 : i * 1.6 + Math.random() * 120, sx: 0, sy: 0, tx: 0, ty: 0 };
    });
    box.hidden = false;
    document.documentElement.classList.add('has-field');
    countEl.textContent = sq.length.toLocaleString('en-US');
    read(0);
    layout();
    sq.forEach(function (s) { s.sx = Math.random() * W; s.sy = Math.random() * H; });
    if ('ResizeObserver' in window) new ResizeObserver(layout).observe(box);
    else window.addEventListener('resize', layout);
    new IntersectionObserver(function (es) {
      visible = es.some(function (e) { return e.isIntersecting; });
      if (visible && !born) born = performance.now();
      wake();
    }).observe(canvas);
    document.addEventListener('visibilitychange', wake);
    if (reduce) { born = 1; draw(2); }
  }

  window.__psData = window.__psData || fetch('/gtm/data/app.json', { headers: { Accept: 'application/json' } })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  window.__psData.then(function (d) { if (d && Array.isArray(d.companies)) start(d.companies); }).catch(function () {});
})();
