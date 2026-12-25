/* Draft D motion: split-flap name and sliding nav pill.
   The page reads the same without JS. Both are skipped under prefers-reduced-motion. */
(function () {
  'use strict';
  var doc = document;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* 1. Split-flap name: each letter flips through characters, then lands, left to right. */
  function splitFlap() {
    var el = doc.querySelector('[data-flap]');
    if (!el || reduce) return;
    var text = el.textContent;
    var LOWER = 'abcdefghijklmnopqrstuvwxyz';
    var UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    el.textContent = '';
    var cells = [];
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var s = doc.createElement('span');
      if (ch === ' ') { s.className = 'flap-sp'; s.textContent = ' '; el.appendChild(s); continue; }
      s.className = 'flap';
      s.textContent = ch;
      el.appendChild(s);
      cells.push({ el: s, ch: ch, pool: ch === ch.toUpperCase() ? UPPER : LOWER });
    }
    // Lock each cell to its final glyph's width so cycling never shifts the line.
    cells.forEach(function (c) { c.el.style.width = c.el.getBoundingClientRect().width + 'px'; });

    var running = false;
    function run(base, step, tick) {
      if (running) return;
      running = true;
      var start = performance.now();
      cells.forEach(function (c, i) { c.settle = base + i * step; c.last = 0; c.done = false; c.el.classList.add('is-flipping'); });
      function frame(now) {
        var t = now - start, left = 0;
        cells.forEach(function (c) {
          if (c.done) return;
          if (t >= c.settle) {
            c.el.textContent = c.ch; c.done = true; c.el.classList.remove('is-flipping');
            flip(c.el, 220);
            return;
          }
          left++;
          if (t - c.last > tick) {
            c.last = t;
            c.el.textContent = c.pool.charAt(Math.floor(Math.random() * c.pool.length));
            flip(c.el, tick - 10);
          }
        });
        if (left) requestAnimationFrame(frame); else running = false;
      }
      requestAnimationFrame(frame);
    }
    function flip(node, ms) {
      if (node.animate) node.animate([{ transform: 'perspective(400px) rotateX(-80deg)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: ms, easing: 'ease-out' });
    }
    run(500, 120, 110);
    if (finePointer) el.addEventListener('pointerenter', function () { run(200, 60, 90); });
  }

  /* 2. Nav pill: slides to the hovered or focused link, and rests on the section in view. */
  function navPill() {
    var nav = doc.querySelector('[data-pill-nav]');
    if (!nav) return;
    var links = Array.prototype.slice.call(nav.querySelectorAll('a'));
    var pill = doc.createElement('span');
    pill.className = 'pill-bg';
    pill.setAttribute('aria-hidden', 'true');
    nav.insertBefore(pill, nav.firstChild);
    var hovering = null;
    function moveTo(a) {
      if (!a || a.offsetParent === null) { pill.style.opacity = '0'; return; }
      pill.style.opacity = '1';
      pill.style.width = a.offsetWidth + 'px';
      pill.style.transform = 'translateX(' + a.offsetLeft + 'px)';
    }
    function rest() { moveTo(hovering || nav.querySelector('[aria-current]')); }
    links.forEach(function (a) {
      a.addEventListener('pointerenter', function () { hovering = a; rest(); });
      a.addEventListener('focus', function () { hovering = a; rest(); });
      a.addEventListener('blur', function () { hovering = null; rest(); });
    });
    nav.addEventListener('pointerleave', function () { hovering = null; rest(); });
    new MutationObserver(rest).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-current'] });
    window.addEventListener('resize', rest);
    rest();
  }

  /* 3. Stacked website cards: the work list pins while you scroll, and each tool's card
     files forward from a drawer of cards behind it. The copy beside it follows. */
  /* Stacked deck: pins on screens big enough to hold a whole tool; elsewhere the tools
     simply follow one another, which is also the no-JS and reduced-motion layout.
     One controller per deck; a deck in a hidden tab sleeps. */
  var fits = window.matchMedia('(min-width: 901px) and (min-height: 680px)');
  function makeDeck(root) {
    var items = Array.prototype.slice.call(root.querySelectorAll('.ditem'));
    var cards = items.map(function (it) { return it.querySelector('.dcard'); });
    var copies = items.map(function (it) { return it.querySelector('.dcopy'); });
    var stage = root.querySelector('.deck-stage');
    var n = items.length;
    var queued = false, active = -1, live = false;
    root.style.setProperty('--n', n);

    function refresh() {
      var on = !reduce && n > 1 && fits.matches && root.offsetParent !== null;
      if (on === live) { queue(); return; }
      live = on;
      root.classList.toggle('is-live', on);
      active = -1;
      if (!on) {
        cards.forEach(function (c) { c.style.cssText = ''; c.inert = false; c.lastElementChild.style.opacity = ''; });
        copies.forEach(function (el) { el.classList.remove('is-on'); el.inert = false; });
      }
      queue();
    }
    function update() {
      queued = false;
      if (!live) return;
      var total = root.offsetHeight - stage.offsetHeight;
      var p = Math.min(1, Math.max(0, -root.getBoundingClientRect().top / Math.max(1, total)));
      var pos = p * (n - 1);                 // 0 = first card in front, n-1 = last
      cards.forEach(function (c, i) {
        var d = i - pos;                     // > 0: still filed behind; < 0: already passed
        var shade = c.lastElementChild, t;
        if (d >= 0) {
          t = 'perspective(1600px) translate3d(0,' + (-d * 48) + 'px,' + (-d * 110) + 'px)';
          shade.style.opacity = Math.min(0.55, d * 0.22);
          c.style.opacity = d > 2.6 ? Math.max(0, 3.6 - d) : 1;
        } else {
          var k = -d;                        // drops forward and out of the drawer
          t = 'perspective(1600px) translate3d(0,' + (k * 50) + '%,' + (k * 80) + 'px) rotateX(' + (-k * 14) + 'deg)';
          shade.style.opacity = 0;
          c.style.opacity = Math.max(0, 1 - k * 3.2);
        }
        c.style.transform = t;
        c.style.zIndex = String(100 - Math.round(d * 10));
      });
      var a = Math.min(n - 1, Math.round(pos));
      if (a !== active) {
        active = a;
        copies.forEach(function (el, i) { el.classList.toggle('is-on', i === a); el.inert = i !== a; });
        cards.forEach(function (c, i) { c.inert = i !== a; c.style.pointerEvents = i === a ? 'auto' : 'none'; });
      }
    }
    function queue() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    // Scroll position at which item i is in front (null when the deck isn't pinned).
    function offsetFor(i) {
      if (!live) return null;
      var total = root.offsetHeight - stage.offsetHeight;
      return root.getBoundingClientRect().top + window.scrollY + total * (i / (n - 1));
    }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    return { root: root, items: items, refresh: refresh, offsetFor: offsetFor };
  }
  var decks = Array.prototype.slice.call(doc.querySelectorAll('[data-deck]')).map(makeDeck);
  function refreshDecks() { decks.forEach(function (d) { d.refresh(); }); }
  (fits.addEventListener ? fits.addEventListener('change', refreshDecks) : fits.addListener(refreshDecks));

  /* Work tabs. Without JS every panel shows, one after another. */
  var selectTab = function () {};
  function tabs() {
    var list = doc.querySelector('[data-tabs]');
    if (!list) return;
    var btns = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    var panels = btns.map(function (b) { return doc.getElementById(b.getAttribute('aria-controls')); });
    list.hidden = false;
    doc.documentElement.classList.add('has-tabs');
    selectTab = function (i, focus) {
      btns.forEach(function (b, j) {
        var on = i === j;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
        panels[j].hidden = !on;
      });
      if (focus) btns[i].focus();
      refreshDecks();
      moveInk();
    };
    var ink = doc.createElement('span');
    ink.className = 'tab-ink'; ink.setAttribute('aria-hidden', 'true');
    list.appendChild(ink);
    function moveInk() {
      var b = list.querySelector('[aria-selected="true"]');
      ink.style.width = b.offsetWidth + 'px';
      ink.style.transform = 'translateX(' + b.offsetLeft + 'px)';
    }
    window.addEventListener('resize', moveInk);
    btns.forEach(function (b, i) {
      b.addEventListener('click', function () {
        selectTab(i, false);
        history.replaceState(null, '', '#' + panels[i].id);
        var work = doc.getElementById('work');
        if (work.getBoundingClientRect().top < 0) window.scrollTo({ top: work.getBoundingClientRect().top + window.scrollY - 10, behavior: 'instant' });
      });
      b.addEventListener('keydown', function (e) {
        var k = e.key, j = i;
        if (k === 'ArrowRight') j = (i + 1) % btns.length;
        else if (k === 'ArrowLeft') j = (i - 1 + btns.length) % btns.length;
        else if (k === 'Home') j = 0;
        else if (k === 'End') j = btns.length - 1;
        else return;
        e.preventDefault();
        selectTab(j, true);
        history.replaceState(null, '', '#' + panels[j].id);
      });
    });
    selectTab(0, false);
  }

  /* In-page links to a tab (#music) or a tool (#ei): open its tab, then bring it into view
     (for a pinned deck, the point where that tool's card is in front). */
  function goTo(id, smooth) {
    var el = id && doc.getElementById(id);
    if (!el) return false;
    var panel = el.closest && el.closest('[role="tabpanel"]');
    if (!panel || !doc.documentElement.classList.contains('has-tabs')) return false;
    var btn = doc.querySelector('[aria-controls="' + panel.id + '"]');
    var btns = Array.prototype.slice.call(doc.querySelectorAll('[data-tabs] [role="tab"]'));
    selectTab(btns.indexOf(btn), false);
    var top = null;
    decks.forEach(function (d) {
      var i = d.items.indexOf(el);
      if (i >= 0) top = d.offsetFor(i);
    });
    if (top === null) {
      var target = el === panel ? doc.getElementById('work') : el;
      top = target.getBoundingClientRect().top + window.scrollY - 70;
    }
    window.scrollTo({ top: top, behavior: smooth ? 'smooth' : 'instant' });
    return true;
  }
  doc.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var id = a.getAttribute('href').slice(1);
    if (goTo(id, true)) { e.preventDefault(); history.pushState(null, '', '#' + id); }
  });

  tabs();
  refreshDecks();
  function fromHash() { if (location.hash) goTo(decodeURIComponent(location.hash.slice(1)), false); }
  // After everything has loaded, so images above don't move the target afterwards.
  // The browser's own jump to the anchor runs around load too, so go just after it.
  function fromHashSoon() { fromHash(); setTimeout(fromHash, 60); }
  if (doc.readyState === 'complete') fromHashSoon();
  else window.addEventListener('load', fromHashSoon);
  window.addEventListener('hashchange', fromHash);   // typed URLs, back and forward
  /* Nav colour: light on light sections, dark glass over the dark ones (data-nav="dark"). */
  function navTheme() {
    var top = doc.querySelector('.top');
    var darks = Array.prototype.slice.call(doc.querySelectorAll('[data-nav="dark"]'));
    if (!top || !darks.length) return;
    var queued = false;
    function update() {
      queued = false;
      var line = top.offsetHeight / 2;
      top.classList.toggle('on-dark', darks.some(function (el) {
        var r = el.getBoundingClientRect();
        return r.top <= line && r.bottom >= line;
      }));
    }
    function queue() { if (!queued) { queued = true; setTimeout(update, 0); } }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    update();
  }

  /* Each tool's headline lights up word by word when it comes forward. */
  function wordReveal() {
    var lines = Array.prototype.slice.call(doc.querySelectorAll('.dcopy .d'));
    if (reduce || !lines.length) return;
    lines.forEach(function (p) {
      if (p.querySelector('.todo')) return;      // leave placeholders alone
      var words = p.textContent.trim().split(/\s+/);
      p.setAttribute('aria-label', p.textContent.trim());
      p.textContent = '';
      words.forEach(function (w, i) {
        var s = doc.createElement('span');
        s.className = 'w'; s.style.setProperty('--i', i); s.setAttribute('aria-hidden', 'true');
        s.textContent = w;
        p.appendChild(s);
        if (i < words.length - 1) p.appendChild(doc.createTextNode(' '));
      });
      p.classList.add('words');
    });
    // Pinned decks light the active copy; elsewhere a line lights when it scrolls into view.
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) e.target.classList.add('lit'); });
    }, { rootMargin: '0px 0px -15% 0px' });
    lines.forEach(function (p) { if (p.classList.contains('words')) io.observe(p); });
  }

  navTheme();
  wordReveal();
  if (!reduce) navPill();
  // Wait for the display font so the split-flap measures real letter widths.
  (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(splitFlap);
})();
