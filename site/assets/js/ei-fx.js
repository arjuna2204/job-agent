/* Earnings Intel page effects. Each part reads as plain content without this script.
   1. Topic field: Apple's real comparison as squares that fly in, swell under the pointer
      and ripple from a pick; the picked topic's quotes show beside them.
   2. Pull quote: words light up as it scrolls through the screen.
   3. Exploded view: the four layers behind a comparison pull apart with the scroll,
      each joined by a hairline to its step. */
(function () {
  'use strict';
  var doc = document;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function onScroll(fn) {
    var queued = false;
    function q() { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; fn(); }); } }
    window.addEventListener('scroll', q, { passive: true });
    window.addEventListener('resize', q);
    fn();
  }

  /* 1. Topic field */
  (function topics() {
    var body = doc.querySelector('[data-topics]');
    if (!body) return;
    var section = body.closest('.ex');
    var arts = Array.prototype.slice.call(body.querySelectorAll('.et'));
    var wrap = doc.createElement('div');
    wrap.className = 'ex-tiles';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Topics');
    var tiles = arts.map(function (a) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'ex-tile';
      b.setAttribute('data-change', a.getAttribute('data-change'));
      b.setAttribute('aria-controls', a.id);
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = a.querySelector('h3').textContent;
      b.lastChild.textContent = a.querySelector('.et-stamp').textContent;
      wrap.appendChild(b);
      return b;
    });
    body.insertBefore(wrap, body.firstChild);
    section.classList.add('live');

    function pick(i, ripple) {
      tiles.forEach(function (t, j) { t.setAttribute('aria-pressed', i === j ? 'true' : 'false'); });
      arts.forEach(function (a, j) { a.classList.toggle('is-on', i === j); });
      if (!ripple || reduce) return;
      var c = centre(tiles[i]);
      tiles.forEach(function (t, j) {
        if (j === i) return;
        var o = centre(t), d = Math.hypot(o.x - c.x, o.y - c.y);
        t.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }],
          { duration: 420, delay: d * 0.9, easing: 'ease-out' });
      });
    }
    function centre(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    tiles.forEach(function (t, i) { t.addEventListener('click', function () { pick(i, true); }); });
    pick(0, false);

    if (reduce) return;
    // swell around the pointer
    wrap.addEventListener('pointermove', function (e) {
      tiles.forEach(function (t) {
        var c = centre(t), d = Math.hypot(c.x - e.clientX, c.y - e.clientY);
        t.style.transform = 'scale(' + (1 + 0.08 * clamp(1 - d / 220, 0, 1)).toFixed(3) + ')';
      });
    });
    wrap.addEventListener('pointerleave', function () { tiles.forEach(function (t) { t.style.transform = ''; }); });
    // fly in from scattered positions the first time the field is seen
    var io = new IntersectionObserver(function (es) {
      if (!es.some(function (e) { return e.isIntersecting; })) return;
      io.disconnect();
      tiles.forEach(function (t, i) {
        var x = (Math.random() - 0.5) * 420, y = (Math.random() - 0.5) * 300, r = (Math.random() - 0.5) * 40;
        t.animate([
          { transform: 'translate(' + x + 'px,' + y + 'px) rotate(' + r + 'deg) scale(.35)', opacity: 0 },
          { transform: 'none', opacity: 1 }
        ], { duration: 800, delay: i * 55, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
      });
    }, { threshold: 0.25 });
    io.observe(wrap);
  })();

  /* 2. Pull quote */
  (function pullQuote() {
    var el = doc.querySelector('[data-words]');
    if (!el || reduce) return;
    var text = el.textContent.trim();
    el.setAttribute('aria-label', text);
    el.textContent = '';
    var words = text.split(/\s+/).map(function (w, i, all) {
      var s = doc.createElement('span');
      s.className = 'w'; s.setAttribute('aria-hidden', 'true'); s.textContent = w;
      el.appendChild(s);
      if (i < all.length - 1) el.appendChild(doc.createTextNode(' '));
      return s;
    });
    onScroll(function () {
      var r = el.getBoundingClientRect(), vh = window.innerHeight;
      var p = clamp((vh * 0.85 - r.top) / (vh * 0.5), 0, 1);   // starts low on screen, done by the middle
      var lit = Math.round(p * words.length);
      words.forEach(function (w, i) { w.classList.toggle('on', i < lit); });
    });
  })();

  /* 3. Exploded view */
  (function exploded() {
    var root = doc.querySelector('[data-xv]');
    if (!root || reduce) return;
    var fits = window.matchMedia('(min-width: 900px) and (min-height: 640px)');
    var stage = root.querySelector('.xv-stage');
    var stack = root.querySelector('.xv-stack');
    var anchors = Array.prototype.slice.call(root.querySelectorAll('.xv-anchor'));
    var steps = Array.prototype.slice.call(root.querySelectorAll('.xv-steps li'));
    var svg = root.querySelector('.xv-lines');
    var NS = 'http://www.w3.org/2000/svg';
    var paths = anchors.map(function () { var p = doc.createElementNS(NS, 'path'); svg.appendChild(p); return p; });
    var dots = anchors.map(function () { var c = doc.createElementNS(NS, 'circle'); c.setAttribute('r', 3); svg.appendChild(c); return c; });

    function update() {
      var live = fits.matches;
      root.classList.toggle('live', live);
      if (!live) { steps.forEach(function (s) { s.style.opacity = ''; }); return; }
      var total = root.offsetHeight - stage.offsetHeight;
      var raw = clamp(-root.getBoundingClientRect().top / Math.max(1, total), 0, 1);
      var p = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;   // ease in and out
      stack.style.setProperty('--p', p.toFixed(4));
      var box = svg.getBoundingClientRect();
      anchors.forEach(function (a, i) {
        var ar = a.getBoundingClientRect(), sr = steps[i].getBoundingClientRect();
        var ax = ar.left - box.left, ay = ar.top - box.top;
        var lx = sr.left - box.left - 10, ly = sr.top + sr.height / 2 - box.top;
        paths[i].setAttribute('d', 'M' + ax + ' ' + ay + ' L' + (lx - 28) + ' ' + ly + ' L' + lx + ' ' + ly);
        dots[i].setAttribute('cx', ax); dots[i].setAttribute('cy', ay);
        var show = clamp((p - 0.12) * 4 - i * 0.35, 0, 1);    // each line arrives in turn as the layers part
        paths[i].style.opacity = dots[i].style.opacity = show;
        steps[i].style.opacity = (0.35 + 0.65 * show).toFixed(3);
      });
    }
    onScroll(update);
    (fits.addEventListener ? fits.addEventListener('change', update) : fits.addListener(update));
  })();
})();
