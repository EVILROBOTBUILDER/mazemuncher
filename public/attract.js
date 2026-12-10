/* jumex-attract v1 — shared Jumex AI Arcade attract mode.
 * After ~8s without trusted user input, the cabinet enters a self-running
 * demo: synthetic key/pointer events (isTrusted === false) drive the game
 * exactly like a player at the controls would. Any real input exits attract
 * immediately and the idle timer restarts. Same file in every cabinet repo
 * (public/attract.js); per-cabinet behaviour is the CONFIG table below,
 * keyed by the first URL path segment. Rollback: remove the <script> tag
 * from index.html (or restore the previous dist backup on nest). */
(function () {
  'use strict';
  var IDLE_MS = 8000;
  var START_REPEAT_MS = 7000;

  var slug = (location.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();

  // dirs: movement key pool (codes). holdMs: how long a synthetic key is held.
  // tapOnly: short keydown/keyup taps (grid-hop games act on keydown).
  // fireEvery: hold `fire` for one step every N steps (0 = never).
  // thrustEvery: hold `thrust` every N steps (0 = never).
  // pointerSweep: move a synthetic mouse left/right across the canvas.
  // pointerClickEvery: synthetic canvas click every N steps (0 = never).
  var CONFIGS = {
    mazemuncher:   { dirs: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], holdMs: [140, 220], stepMs: [420, 700] },
    brickbreaker:  { dirs: ['ArrowLeft', 'ArrowRight'], holdMs: [300, 460], stepMs: [260, 420], fire: 'Space', fireEvery: 3, pointerSweep: true },
    barrelclimb:   { dirs: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], holdMs: [240, 400], stepMs: [380, 620], fire: 'Space', fireEvery: 4 },
    starswarm:     { dirs: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], holdMs: [220, 380], stepMs: [340, 560], fire: 'Space', fireEvery: 1 },
    rockdrift:     { dirs: ['ArrowLeft', 'ArrowRight'], holdMs: [200, 380], stepMs: [300, 500], thrust: 'ArrowUp', thrustEvery: 2, fire: 'Space', fireEvery: 2 },
    crossing:      { dirs: ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown'], holdMs: [70, 110], stepMs: [480, 880], tapOnly: true },
    vectorarena:   { dirs: ['ArrowLeft', 'ArrowRight'], holdMs: [260, 440], stepMs: [320, 520], thrust: 'ArrowUp', thrustEvery: 1, fire: 'Space', fireEvery: 2 },
    openbert:      { dirs: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], holdMs: [70, 110], stepMs: [520, 820], tapOnly: true },
    questhall:     { dirs: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'], holdMs: [220, 380], stepMs: [360, 580], pointerClickEvery: 3 },
    strikehall:    { dirs: ['ArrowLeft', 'ArrowRight'], holdMs: [260, 440], stepMs: [340, 560], fire: 'KeyJ', fireEvery: 2, thrust: 'ArrowUp', thrustEvery: 5 }
  };
  var cfg = CONFIGS[slug] || { dirs: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], holdMs: [160, 300], stepMs: [400, 650], fire: 'Space', fireEvery: 3 };

  function keyFor(code) {
    if (code === 'Space') return ' ';
    if (code.indexOf('Arrow') === 0) return code;
    if (code.indexOf('Key') === 0) return code.slice(3).toLowerCase();
    return code;
  }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  var active = false;
  var idleTimer = null;
  var stepTimer = null;
  var startTimer = null;
  var held = {};
  var stepCount = 0;
  var lastMouse = null;
  var badge = null;
  var badgeStyle = null;

  window.__JUMEX_ATTRACT__ = { v: 1, slug: slug, idleMs: IDLE_MS, active: false, enteredAt: null };

  function target() {
    var el = document.activeElement;
    return el && el !== document.body ? el : document.body;
  }
  function press(code, holdMs) {
    release(code);
    var key = keyFor(code);
    var t = target();
    t.dispatchEvent(new KeyboardEvent('keydown', { key: key, code: code, bubbles: true, cancelable: true }));
    held[code] = setTimeout(function () { release(code); }, holdMs);
  }
  function release(code) {
    if (!held[code]) return;
    clearTimeout(held[code]);
    delete held[code];
    var key = keyFor(code);
    var t = target();
    t.dispatchEvent(new KeyboardEvent('keyup', { key: key, code: code, bubbles: true, cancelable: true }));
  }
  function releaseAll() { Object.keys(held).forEach(release); }

  function canvasEl() {
    return document.querySelector('canvas');
  }
  function sweepPointer() {
    var c = canvasEl();
    if (!c) return;
    var r = c.getBoundingClientRect();
    if (!r.width) return;
    var frac = 0.15 + 0.7 * (0.5 + 0.5 * Math.sin(Date.now() / 900));
    var x = r.left + r.width * frac;
    var y = r.top + r.height * 0.5;
    var opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1 };
    c.dispatchEvent(new PointerEvent('pointermove', opts));
    c.dispatchEvent(new MouseEvent('mousemove', opts));
  }
  function clickCanvas() {
    var c = canvasEl();
    if (!c) return;
    var r = c.getBoundingClientRect();
    if (!r.width) return;
    var x = r.left + r.width * rand(0.3, 0.7);
    var y = r.top + r.height * rand(0.3, 0.7);
    var opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1, button: 0 };
    c.dispatchEvent(new PointerEvent('pointerdown', opts));
    c.dispatchEvent(new PointerEvent('pointerup', opts));
  }

  function showBadge() {
    if (badge) return;
    badgeStyle = document.createElement('style');
    badgeStyle.textContent = '@keyframes jumex-attract-blink{50%{opacity:.3}}';
    document.head.appendChild(badgeStyle);
    badge = document.createElement('div');
    badge.id = 'jumex-attract-badge';
    badge.textContent = 'ATTRACT MODE — PRESS ANY KEY / TAP TO PLAY';
    badge.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:99999;pointer-events:none;background:rgba(5,5,12,.82);color:#ffd75e;border:1px solid #ffd75e;border-radius:8px;padding:8px 16px;font:600 13px/1.2 system-ui,sans-serif;letter-spacing:.12em;animation:jumex-attract-blink 1.4s infinite';
    document.body.appendChild(badge);
  }
  function hideBadge() {
    if (badge) { badge.remove(); badge = null; }
    if (badgeStyle) { badgeStyle.remove(); badgeStyle = null; }
  }

  function step() {
    if (!active) return;
    stepCount++;
    if (cfg.thrust && (!cfg.thrustEvery || stepCount % cfg.thrustEvery === 0)) {
      press(cfg.thrust, rand(cfg.holdMs[0], cfg.holdMs[1]) * 1.6);
    }
    if (cfg.fire && cfg.fireEvery && stepCount % cfg.fireEvery === 0) {
      press(cfg.fire, rand(160, 300));
    }
    press(pick(cfg.dirs), cfg.tapOnly ? rand(cfg.holdMs[0], cfg.holdMs[1]) : rand(cfg.holdMs[0], cfg.holdMs[1]));
    if (cfg.pointerSweep) sweepPointer();
    if (cfg.pointerClickEvery && stepCount % cfg.pointerClickEvery === 0) clickCanvas();
    stepTimer = setTimeout(step, rand(cfg.stepMs[0], cfg.stepMs[1]));
  }

  function enterAttract() {
    if (active || document.hidden) { scheduleIdle(1000); return; }
    active = true;
    stepCount = 0;
    window.__JUMEX_ATTRACT__.active = true;
    window.__JUMEX_ATTRACT__.enteredAt = Date.now();
    showBadge();
    press('Enter', 120);
    setTimeout(function () { if (active) press('Enter', 120); }, 650);
    startTimer = setInterval(function () { if (active) press('Enter', 120); }, START_REPEAT_MS);
    stepTimer = setTimeout(step, 900);
  }

  function exitAttract() {
    if (stepTimer) { clearTimeout(stepTimer); stepTimer = null; }
    if (startTimer) { clearInterval(startTimer); startTimer = null; }
    releaseAll();
    active = false;
    window.__JUMEX_ATTRACT__.active = false;
    hideBadge();
  }

  function scheduleIdle(ms) {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(enterAttract, ms || IDLE_MS);
  }

  function onTrustedInput(e) {
    if (!e.isTrusted) return;
    if (active) exitAttract();
    scheduleIdle();
  }
  function onMouseMove(e) {
    if (!e.isTrusted) return;
    if (lastMouse && Math.hypot(e.clientX - lastMouse.x, e.clientY - lastMouse.y) < 6 && !active) return;
    lastMouse = { x: e.clientX, y: e.clientY };
    if (active) exitAttract();
    scheduleIdle();
  }

  window.addEventListener('keydown', onTrustedInput, true);
  window.addEventListener('pointerdown', onTrustedInput, true);
  window.addEventListener('touchstart', onTrustedInput, true);
  window.addEventListener('wheel', onTrustedInput, true);
  window.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { releaseAll(); if (active) { exitAttract(); } }
    scheduleIdle();
  });
  window.addEventListener('blur', function () { releaseAll(); });

  scheduleIdle();
})();
