class Component extends DCLogic {
  constructor(...args) {
    super(...args);
    const props = this.props || args[0] || {};
    const sc = Math.max(1, Math.min(5, Math.round(Number(props.scene) || 1)));
    const p0 = (sc - 1) / 4;
    const hv = props.hoverDemo === 'ctf' || props.hoverDemo === 'hack' ? props.hoverDemo : '';
    const mm = (q) => !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia(q).matches);
    this.reduce = mm('(prefers-reduced-motion: reduce)');
    this.hoverCapable = mm('(hover: hover) and (pointer: fine)');
    const nav = (typeof navigator !== 'undefined' && navigator) || {};
    const conn = nav.connection || {};
    this.lowHint = (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) || (nav.deviceMemory && nav.deviceMemory <= 4) || !!conn.saveData;
    // skip the loader for deep links (#section) and for repeat views in the same browser session
    let seen = false, deep = false;
    try { seen = !!window.sessionStorage.getItem('cf27-loaded'); } catch (e) { seen = false; }
    try { deep = /^#[a-z][a-z0-9-]*$/i.test(window.location.hash || ''); } catch (e) { deep = false; }
    this.deepId = deep ? window.location.hash.slice(1) : '';
    this.state = {
      loaded: seen || deep,
      p: p0, W: Number(props.frameW) || 1440, H: Number(props.frameH) || 900,
      menu: false, nh: '', cta: false, solid: false, act: '', rh: '', intro: true, dockHide: false,
      scene: Math.round(p0 * 4), s4pe: p0 > 0.68 && p0 < 0.84, s5pe: p0 > 0.93, hov: hv, low: false
    };
    this.p = p0; this.target = p0; this.ex = 0; this.m = 0; this.t = 1.6;
    this.hl = hv === 'ctf' ? 1 : 0; this.hr = hv === 'hack' ? 1 : 0; this.mx = 0; this.my = 0;
    this.hoverT = hv; this.mxT = 0; this.myT = 0;
    this.pv = { x: 0, y: 0 }; this.airScrollD = 0; this.airSpawned = 0;
    this.setupPieces();
    this.tick = this.tick.bind(this);
    this.airLoop = this.airLoop.bind(this);
    this.uiLoop = this.uiLoop.bind(this);
    this.mT = 0; this.ppT = 0; this.mood = null; this.released = 0;
    // environment moods: drift (px per frame), wander, brightness and warmth of the dust per scene
    this.MOODS = {
      intro: { dx: 0, dy: -0.035, wa: 0.07, a: 1, warm: 0 }, about: { dx: 0.014, dy: -0.026, wa: 0.08, a: 0.95, warm: 0 },
      event: { dx: 0, dy: 0.018, wa: 0.045, a: 0.8, warm: 0 }, ctf: { dx: -0.022, dy: -0.03, wa: 0.12, a: 1, warm: 0 },
      hackathon: { dx: 0.05, dy: -0.014, wa: 0.06, a: 1, warm: 0 }, sessions: { dx: 0.012, dy: -0.02, wa: 0.05, a: 0.9, warm: 0 },
      schedule: { dx: 0, dy: 0.032, wa: 0.04, a: 0.85, warm: 0 }, venue: { dx: 0, dy: -0.012, wa: 0.05, a: 0.9, warm: 0 },
      partners: { dx: 0.016, dy: -0.02, wa: 0.06, a: 0.85, warm: 0 }, committee: { dx: 0.01, dy: -0.018, wa: 0.05, a: 0.8, warm: 0 },
      contact: { dx: 0, dy: -0.024, wa: 0.05, a: 0.85, warm: 0 }, register: { dx: 0, dy: -0.045, wa: 0.07, a: 1.1, warm: 0 }
    };
    this.scrollFrame = this.scrollFrame.bind(this);
    this.setRoot = (el) => { this.root = el; };
    this.setCanvas = (el) => { this.canvas = el; };
    this.setScroller = (el) => { this.scroller = el; };
    // from the phone menu the opener disappears with the menu, so hand focus to the dock's Sections button first:
    // the terminal returns focus there when it closes
    this.openTerm = () => {
      const fromMenu = !!this.state.menu; this.menuNav = true; this.setState({ menu: false });
      setTimeout(() => { if (fromMenu && this.dockEl) { const b = this.dockEl.querySelector('[aria-haspopup=dialog]'); if (b) b.focus({ preventScroll: true }); } try { window.dispatchEvent(new Event('cf-term')); } catch (e) {} }, 0);
    };
    this.openHunt = () => {
      const fromMenu = !!this.state.menu; if (fromMenu) { this.menuNav = true; this.setState({ menu: false }); }
      setTimeout(() => { if (fromMenu && this.dockEl) { const b = this.dockEl.querySelector('[aria-haspopup=dialog]'); if (b) b.focus({ preventScroll: true }); } try { if (window.CFHunt) window.CFHunt.open(); } catch (e) {} }, 0);
    };
    this.onHuntEv = () => this.setState({ hv: (this.state.hv || 0) + 1 });
    this.setHF = (el) => { this.hfEl = el; };
    this.setStage = (el) => { this.stage = el; };
    this.setAirCanvas = (el) => { this.airCv = el; };
    this.setRail = (el) => { this.railEl = el; };
    this.setDock = (el) => { this.dockEl = el; };
    this.setCue = (el) => { this.cueEl = el; };
    this.setMenuClose = (el) => { this.menuClose = el; if (el && el.focus) el.focus(); };
    this.setToast = (el) => { this.toastEl = el; };
    this.onToast = (e) => {
      const el = this.toastEl; if (!el || !e || !e.detail) return;
      el.textContent = e.detail.msg; el.style.background = e.detail.ok ? '#F0F0EB' : '#D2D1CB';
      el.style.opacity = '1'; el.style.transform = 'translate(-50%, 0)';
      clearTimeout(this.toastT); this.toastT = setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translate(-50%, 16px)'; }, e.detail.ok ? 2600 : 6000);
    };
    this.setCur = (el) => { this.curEl = el; }; this.setCurIn = (el) => { this.curIn = el; };
    this.setLoader = (el) => { this.loaderEl = el; }; this.setLoadN = (el) => { this.loadN = el; }; this.setLoadBar = (el) => { this.loadBar = el; };
    this.curLoop = this.curLoop.bind(this); this.loadLoop = this.loadLoop.bind(this);
    this.pieceEls = {}; this.pr = {};
    this.P.forEach((pc) => { this.pr[pc.id] = (el) => { this.pieceEls[pc.id] = el; }; });
    const pd = (e) => { if (e && e.preventDefault) e.preventDefault(); };
    this.NAV = [['about', 'About'], ['event', 'Event'], ['ctf', 'CTF'], ['hackathon', 'Hackathon'], ['sessions', 'Sessions'], ['schedule', 'Schedule'], ['venue', 'Venue'], ['partners', 'Partners'], ['committee', 'Committee'], ['contact', 'Contact']];
    this.SR = this.NAV.concat([['register', 'Register']]);
    this.go = {}; this.navEnter = {}; this.srEnter = {};
    this.SR.forEach((n) => {
      this.go[n[0]] = (e) => { pd(e); this.menuNav = true; this.scrollToId(n[0]); this.focusSection(n[0]); this.setHash(n[0]); };
      this.navEnter[n[0]] = () => this.setState({ nh: n[0] });
      this.srEnter[n[0]] = () => this.setState({ rh: n[0] });
    });
    this.h = {
      onScroll: () => { this.curRecheck(); if (!this.sPending) { this.sPending = true; this.sRaf = requestAnimationFrame(this.scrollFrame); } },
      onMove: (e) => {
        if (!this.root || !this.hoverCapable) return;
        let x, y; const now = performance.now();
        if (this.isPage()) { x = e.clientX; y = e.clientY; }
        else {
          const r = this.root.getBoundingClientRect();
          const sc2 = r.width / (this.root.offsetWidth || r.width || 1);
          x = (e.clientX - r.left) / sc2; y = (e.clientY - r.top) / sc2;
        }
        if (this.lastPtr) {
          const k = 16.7 / Math.max(8, now - this.lastPtrT);
          this.pv = { x: Math.max(-40, Math.min(40, (x - this.lastPtr.x) * k)), y: Math.max(-40, Math.min(40, (y - this.lastPtr.y) * k)) };
        }
        this.ptr = { x: x, y: y }; this.lastPtr = { x: x, y: y }; this.lastPtrT = now;
        this.curClient = { x: e.clientX, y: e.clientY }; this.curPoint(x, y, e.target);
        this.mxT = (x / (this.state.W || 1)) * 2 - 1;
        this.myT = (y / (this.state.H || 1)) * 2 - 1;
      },
      onLeave: () => { this.ptr = null; this.lastPtr = null; this.mxT = 0; this.myT = 0; this.curPoint(0, 0, null); },
      goTop: (e) => { pd(e); this.scrollTo(0); this.setHash(''); },
      // skip the pinned intro: jump to About and move keyboard focus to its heading
      skipIntro: (e) => { pd(e); this.scrollToId('about'); const h = this.root && this.root.querySelector('#about-h'); if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (x) { h.focus(); } } },
      goAbout: this.go.about, goRegister: this.go.register, goCtf: this.go.ctf, goHack: this.go.hackathon,
      next: () => this.next(),
      toggleMenu: () => { if (!this.state.menu) { this.menuReturn = document.activeElement; this.menuNav = false; } this.setState({ menu: !this.state.menu }); },
      // modal menu: Escape closes, Tab cycles inside the dialog
      menuKey: (e) => {
        if (e.key === 'Escape') { this.setState({ menu: false }); return; }
        if (e.key !== 'Tab') return;
        const d = e.currentTarget, f = Array.prototype.slice.call(d.querySelectorAll('a[href], button:not([disabled])')).filter((x) => x.offsetParent !== null);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      },
      nhRegister: () => this.setState({ nh: 'register' }),
      nhOff: () => this.setState({ nh: '' }),
      rhOff: () => this.setState({ rh: '' }),
      ctaOn: () => this.setState({ cta: true }),
      ctaOff: () => this.setState({ cta: false }),
      hoverCtf: () => { this.hoverT = 'ctf'; this.setState({ hov: 'ctf' }); },
      hoverHack: () => { this.hoverT = 'hack'; this.setState({ hov: 'hack' }); },
      hoverOff: () => { this.hoverT = ''; this.setState({ hov: '' }); },
      railKey: (e) => {
        const k = e.key;
        if (!this.railEl || ['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(k) < 0) return;
        const bs = Array.prototype.slice.call(this.railEl.querySelectorAll('button')).filter((b) => b.tabIndex !== -1);
        if (!bs.length) return;
        let i = bs.indexOf(document.activeElement);
        if (k === 'ArrowDown') i = (i + 1) % bs.length;
        else if (k === 'ArrowUp') i = (i - 1 + bs.length) % bs.length;
        else if (k === 'Home') i = 0; else i = bs.length - 1;
        bs[i].focus(); pd(e);
      }
    };
    this.railGo = [0, 1, 2, 3, 4].map((i) => () => this.goScene(i));
  }

  isStill() { const s = this.props.still; return s === true || s === 'true'; }
  // experiment switches (canvas props, default on)
  xon(k) { const v = this.props[k]; return v === undefined || v === null || v === '' || v === true || v === 'true'; }
  // ---- cursor label: a small pill that follows the pointer and names what a click will do (desktop only)
  curPoint(x, y, target) {
    if (!this.curEl || !this.curIn || !this.hoverCapable || !this.xon('cursorLabel')) return;
    const t = target && target.closest ? target.closest('[data-cursor]') : null, lab = t ? t.getAttribute('data-cursor') : '';
    if (lab !== this.curLab) {
      this.curLab = lab;
      if (lab) this.curIn.textContent = lab;
      this.curIn.style.opacity = lab ? '1' : '0';
      this.curIn.style.transform = lab ? 'translate(14px, 16px) scale(1)' : 'translate(14px, 16px) scale(0.6)';
    }
    if (!target) return;
    this.curT = { x: x, y: y };
    if (!this.curP || this.reduce) this.curP = { x: x, y: y };
    if (!this.curRaf) this.curRaf = requestAnimationFrame(this.curLoop);
  }
  // content moves under a still pointer while scrolling: re-read what is under it so the label never goes stale
  curRecheck() {
    if (!this.curClient || !this.curIn || !this.curLab && this.curLab !== '') return;
    const el = document.elementFromPoint(this.curClient.x, this.curClient.y), t = el && el.closest ? el.closest('[data-cursor]') : null, lab = t ? t.getAttribute('data-cursor') : '';
    if (lab === this.curLab) return;
    this.curLab = lab; if (lab) this.curIn.textContent = lab;
    this.curIn.style.opacity = lab ? '1' : '0';
    this.curIn.style.transform = lab ? 'translate(14px, 16px) scale(1)' : 'translate(14px, 16px) scale(0.6)';
  }
  curLoop() {
    this.curRaf = 0; if (!this.curEl || !this.curT) return;
    const p = this.curP, t = this.curT; p.x += (t.x - p.x) * 0.24; p.y += (t.y - p.y) * 0.24;
    this.curEl.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
    if (Math.abs(t.x - p.x) > 0.3 || Math.abs(t.y - p.y) > 0.3) this.curRaf = requestAnimationFrame(this.curLoop);
  }
  // ---- loader: counts real progress (emblem feathers + fonts), never shorter than 0.9 s or longer than 4 s, then wipes up
  loadLoop(now) {
    this.loadRaf = 0;
    if (!this.loadStart) this.loadStart = now;
    const imgs = Object.keys(this.pieceEls || {}).map((k) => this.pieceEls[k]).filter(Boolean);
    const done = imgs.filter((im) => im.complete && im.naturalWidth > 0).length + (this.fontsOk ? 2 : 0), all = imgs.length + 2;
    const el = now - this.loadStart, real = all ? done / all : 1, minT = this.c01(el / 900);
    const target = Math.min(real, minT, 1), cap = el > 4000 ? 1 : target;
    this.loadV = (this.loadV || 0) + (cap - (this.loadV || 0)) * 0.12;
    if (cap >= 1 && this.loadV > 0.995) this.loadV = 1;
    const n = Math.round(this.loadV * 100);
    if (this.loadN) this.loadN.textContent = String(n).padStart(3, '0');
    if (this.loadBar) this.loadBar.style.transform = 'scaleX(' + this.loadV.toFixed(3) + ')';
    if (this.loadV >= 1) {
      if (this.loaderEl) this.loaderEl.style.clipPath = 'inset(0 0 100% 0)';
      this.setState({ wipe: true }); this.rfShowAt = performance.now() + 2500;
      setTimeout(() => this.setState({ loaded: true }), this.reduce ? 0 : 1000);
      try { window.sessionStorage.setItem('cf27-loaded', '1'); } catch (e) {}
      return;
    }
    this.loadRaf = requestAnimationFrame(this.loadLoop);
  }
  tickClock() {
    if (!this.root) return;
    const els = this.root.querySelectorAll('[data-cf-clock]'); if (!els.length) return;
    let t = '';
    try { t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date()); } catch (e) { t = new Date().toTimeString().slice(0, 8); }
    const v = 'HYDERABAD, IN · ' + t + ' IST';
    els.forEach((x) => { if (!x.closest('[data-cf-own]') && x.textContent !== v) x.textContent = v; });
  }
  isPage() { const v = this.props.pageScroll; return !this.isStill() && (v === true || v === 'true'); }
  getST() { return this.isPage() ? (window.scrollY || document.documentElement.scrollTop || 0) : (this.scroller ? this.scroller.scrollTop : 0); }
  viewTop() { return this.isPage() ? 0 : this.scroller.getBoundingClientRect().top; }
  viewScale() { if (this.isPage()) return 1; const sr = this.scroller.getBoundingClientRect(); return sr.height / (this.scroller.offsetHeight || sr.height || 1); }
  dustOn() { const c = this.props.cursorDust; return c !== false && c !== 'false'; }
  c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  ease(u) { return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }
  tier(W) { return W < 760 ? 'm' : W < 1100 ? 't' : 'd'; }
  isLow() { const q = this.props.quality; if (q === 'light') return true; if (q === 'full') return false; return !!(this.low || this.lowHint); }
  range() { if (this.isStill()) return 0; return this.state.H * (this.state.W < 760 ? 3.0 : 3.8); }

  // keep the address bar in step with explicit navigation so the current section can be shared (page mode only)
  setHash(id) {
    if (!this.isPage()) return;
    try { window.history.replaceState(null, '', id ? '#' + id : window.location.pathname + window.location.search); } catch (e) {}
  }
  focusSection(id) {
    const sec = this.root && this.root.querySelector('#' + id); if (!sec) return;
    const h = sec.querySelector('h2') || sec; h.setAttribute('tabindex', '-1');
    try { h.focus({ preventScroll: true }); } catch (x) { h.focus(); }
  }
  scrollTo(top) {
    this.setState({ menu: false });
    if (this.isStill()) return;
    const opts = { top: Math.max(0, top), behavior: this.reduce ? 'auto' : 'smooth' };
    if (this.isPage()) window.scrollTo(opts); else if (this.scroller) this.scroller.scrollTo(opts);
  }
  goScene(i, fromNext) {
    if (this.isStill()) { this.target = i / 4; this.setState({ p: i / 4, scene: i }); return; }
    if (fromNext && Math.round(this.target * 4) >= 4) { this.scrollToId('about'); return; }
    this.scrollTo(i / 4 * this.range());
  }
  next() {
    if (this.state.intro) { this.goScene(Math.min(4, Math.round(this.target * 4) + 1), true); return; }
    let i = -1; this.SR.forEach((n, j) => { if (n[0] === this.state.act) i = j; });
    const nx = this.SR[Math.min(this.SR.length - 1, i + 1)];
    if (nx) this.scrollToId(nx[0], true);
  }
  scrollToId(id, soft) {
    const sc = this.scroller; if (!sc) return;
    const el = sc.querySelector('#' + id);
    if (!el) { this.setState({ menu: false }); return; }
    const er = el.getBoundingClientRect();
    const top = (er.top - this.viewTop()) / this.viewScale() + this.getST() - (id === 'register' ? 0 : 56);
    // Long jumps are covered by the destination's own transition (canvas/Shift.dc.html) instead of a long smooth scroll.
    const far = Math.abs(top - this.getST()) > (this.state.H || 800) * 2.2;
    if (!soft && far && this.isPage() && !this.reduce && window.CFShift && !window.CFShift.busy()) {
      this.setState({ menu: false });
      const i = this.SR.findIndex((n) => n[0] === id);
      const names = { about: 'About', event: 'The essentials', sessions: 'Sessions', schedule: 'Schedule', venue: 'Venue', partners: 'Partners', committee: 'Committee', contact: 'Contact', register: 'Register' };
      window.CFShift.go({ id: id, num: i < 0 ? '' : String(i + 1).padStart(2, '0'), name: names[id] || '', jump: () => window.scrollTo({ top: Math.max(0, top), behavior: 'auto' }) });
      return;
    }
    this.scrollTo(top);
  }
  cacheSecs() {
    const sc = this.scroller; if (!sc) return;
    const vt = this.viewTop(), scale = this.viewScale(), st = this.getST();
    this.secs = [];
    this.SR.forEach((n) => { const el = sc.querySelector('#' + n[0]); if (el) this.secs.push({ id: n[0], top: (el.getBoundingClientRect().top - vt) / scale + st }); });
    this.secT = performance.now();
  }
  scrollFrame() {
    this.sPending = false;
    const sc = this.scroller; if (!sc || this.isStill() || !this.root) return;
    const st = this.getST(), H = this.state.H, R = this.range();
    const d = this.lastSt == null ? 0 : st - this.lastSt; this.lastSt = st; this.airScrollD += d;
    if (st > R + H * 2) this.rfAway = true;
    else if (this.rfAway && st < 24 && this.rf && !this.reduce) { this.rfAway = false; const c = this.birdC; if (c) this.rfKick({ x: c.x, y: c.y }, 1100); this.rfDown = performance.now() - 250; clearTimeout(this.rfAuto); this.rfAuto = setTimeout(() => { this.rfDown = 0; }, 320); }
    if (this.rf && !this.reduce && this.p < 0.22 && Math.abs(d) > 2) {
      const k = Math.max(-60, Math.min(60, d));
      this.P.forEach((pc) => { const R = this.rf[pc.id]; if (!R) return; const w = 0.6 + 0.6 * pc.depth; R.vy -= k * 7 * w; R.vx += pc.dx * Math.abs(k) * 4 * w; R.vr += (pc.side === 'L' ? -1 : pc.side === 'R' ? 1 : 0) * Math.abs(k) * 0.5; });
      this.rfQuiet = false; this.kickTick && this.kickTick();
    }
    this.target = R > 0 ? this.c01(st / R) : 0;
    // reduced motion: no tick loop; the bird and captions cut straight to the nearest scene (a re-render, no movement)
    if (this.reduce) {
      const p = Math.round(this.target * 4) / 4;
      if (p !== this.p) { this.p = p; const sc = Math.round(p * 4); this.setState({ scene: sc, s4pe: sc === 3, s5pe: sc === 4 }); }
    }
    this.ex = this.c01((st - R - H * 0.4) / H);
    this.mT = this.c01((st - R - H * 0.3) / (H * 0.7));
    const upd = {}, s = this.state, intro = this.mT < 0.5;
    // the header stays clear while the bird loosens and fades (so it is not cut off by a bar), and turns solid before About reaches it
    const solid = st > R + H * 1.15; if (solid !== s.solid) upd.solid = solid;
    if (intro !== s.intro) upd.intro = intro;
    if (s.W < 1100) {
      let hide = s.dockHide;
      if (intro || st < R + H) hide = false; else if (d > 4) hide = true; else if (d < -4) hide = false;
      if (hide !== s.dockHide) upd.dockHide = hide;
    }
    if (!this.secs || !this.secs.length || performance.now() - (this.secT || 0) > 900) this.cacheSecs();
    const secs = this.secs || [], ref = st + H * 0.4;
    let act = '', ai = -1; secs.forEach((x, j) => { if (x.top <= ref) { act = x.id; ai = j; } });
    if (act !== s.act) upd.act = act;
    let si = -1; this.SR.forEach((n, j) => { if (n[0] === act) si = j; });
    // progress runs continuously through each section instead of stepping
    let frac = 0;
    if (ai >= 0) {
      const top = secs[ai].top, end = ai + 1 < secs.length ? secs[ai + 1].top : Math.max(top + 1, this.docMax() + H * 0.4);
      frac = this.c01((ref - top) / Math.max(1, end - top));
    }
    const pp = intro || si < 0 ? this.target : this.c01((si + frac) / this.SR.length + 0.02);
    if (intro !== this.ppIntro) { this.ppIntro = intro; this.ppV = pp; }
    this.ppT = pp;
    // the environment drifts differently in each section, blending across the boundary
    const ids = ['intro'].concat(this.SR.map((n) => n[0]));
    let mi = 0, mf = 0;
    if (ai >= 0) { mi = this.SR.findIndex((n) => n[0] === secs[ai].id) + 1; mf = this.c01((frac - 0.7) / 0.3); }
    else { mi = 0; mf = this.c01((st - R) / H); }
    this.moodT = this.blendMood(ids[mi], ids[Math.min(ids.length - 1, mi + 1)], mf * mf * (3 - 2 * mf));
    const se = secs.find((x) => x.id === 'sessions'), sc2 = secs.find((x) => x.id === 'schedule');
    this.lightBand = se && sc2 ? [se.top - st, sc2.top - st] : null;
    this.kickUi();
    if (Object.keys(upd).length) this.setState(upd);
  }
  docMax() {
    if (this.isPage()) return (document.documentElement.scrollHeight || 0) - (window.innerHeight || 0);
    return this.scroller ? this.scroller.scrollHeight - this.scroller.clientHeight : 0;
  }
  blendMood(a, b, u) {
    const T = this.MOODS, A = T[a] || T.intro, B = T[b] || A, o = {};
    Object.keys(A).forEach((k) => { o[k] = A[k] + (B[k] - A[k]) * u; });
    return o;
  }
  // rail and dock carry their own variables, so a scroll frame never restyles the whole page
  setVar(k, v) { if (this.railEl) this.railEl.style.setProperty(k, v); if (k === '--pp' && this.dockEl) this.dockEl.style.setProperty(k, v); }
  kickUi() { if (!this.uiRaf) this.uiRaf = requestAnimationFrame(this.uiLoop); }
  uiLoop(now) {
    this.uiRaf = 0;
    const dt = Math.min(0.05, Math.max(0.001, ((now - (this.uiLast || now)) / 1000) || 0.016)); this.uiLast = now;
    const k = this.reduce ? 1 : 1 - Math.pow(1 - 0.14, dt * 60);
    const ppV = this.ppV || 0;
    this.m += (this.mT - this.m) * k; if (Math.abs(this.mT - this.m) < 0.001) this.m = this.mT;
    this.ppV = ppV + (this.ppT - ppV) * k; if (Math.abs(this.ppT - this.ppV) < 0.0008) this.ppV = this.ppT;
    if (this.root) {
      const ms = this.m.toFixed(3), ps = this.ppV.toFixed(3);
      if (ms !== this.mS) { this.mS = ms; this.setVar('--m', ms); }
      if (ps !== this.pS) { this.pS = ps; this.setVar('--pp', ps); }
    }
    if (this.m !== this.mT || this.ppV !== this.ppT) this.uiRaf = requestAnimationFrame(this.uiLoop); else this.uiLast = 0;
  }

  setupPieces() {
    const raw = [
      ['L1', 88, 0, 282, 331, 'L', -9, 0.40, 1.3], ['L2', 344, 211, 244, 286, 'L', -6, 0.18, 1.0],
      ['L3', 194, 299, 278, 177, 'L', -11, 0.32, 1.2], ['L4', 533, 209, 311, 378, 'L', -4, 0.07, 0.8],
      ['L5', 203, 459, 465, 214, 'L', -7, 0.25, 1.1], ['L6', 378, 563, 509, 300, 'L', -3, 0.12, 0.9],
      ['R1', 1406, 15, 312, 324, 'R', 9, 0.43, 1.3], ['R2', 1186, 31, 249, 465, 'R', 6, 0.20, 1.0],
      ['R3', 1305, 300, 390, 169, 'R', 11, 0.34, 1.2], ['R4', 927, 176, 316, 411, 'R', 4, 0.09, 0.8],
      ['R5', 1105, 457, 486, 233, 'R', 7, 0.27, 1.1], ['R6', 887, 563, 403, 284, 'R', 3, 0.14, 0.9],
      ['CT', 711, 69, 337, 521, 'C', 0, 0.0, 0.6], ['CB', 721, 595, 370, 292, 'C', 0, 0.03, 0.6]
    ];
    const cent = { L: [0, 0, 0], R: [0, 0, 0], C: [0, 0, 0] };
    this.P = raw.map((r, i) => {
      const pc = { id: r[0], x: r[1], y: r[2], w: r[3], h: r[4], side: r[5], srot: r[6], lag: r[7], depth: r[8], ph: i * 1.7 };
      pc.ox = pc.x + pc.w / 2 - 887; pc.oy = pc.y + pc.h / 2 - 443.5;
      pc.dist = Math.hypot(pc.ox, pc.oy) || 1; pc.dx = pc.ox / pc.dist; pc.dy = pc.oy / pc.dist;
      const c = cent[pc.side]; c[0] += pc.ox; c[1] += pc.oy; c[2] += 1;
      return pc;
    });
    this.cent = {};
    Object.keys(cent).forEach((k) => { const c = cent[k]; this.cent[k] = [c[0] / c[2], c[1] / c[2]]; });
    this.P.forEach((pc) => {
      const c = this.cent[pc.side]; const ex = pc.ox - c[0], ey = pc.oy - c[1];
      pc.cdist = Math.hypot(ex, ey) || 1; pc.cdx = ex / pc.cdist; pc.cdy = ey / pc.cdist;
    });
  }

  compactArena(W, H, k) {
    const sW = Math.min(0.82, (W * 0.36) / (799 * k)), wL = 799 * k * sW, ctfTop = Math.max(84, Math.round(0.1 * H));
    return { sW: sW, wL: wL, ctfTop: ctfTop, ctfMidY: ctfTop + 0.5 * (H * 0.5 - 12 - ctfTop) };
  }
  geo(W, H) {
    const c = W < 760;
    const EW = c ? W * 0.94 : Math.min(W * 0.6, H * 1.0), k = EW / 1774;
    if (c) {
      const short = H < 700, ca = this.compactArena(W, H, k);
      // the arrival emblem rests below the hero copy and its Skip intro pill (estimated block height ≈ 165 px),
      // a little smaller on short screens so it still clears the CYBERFEST wordmark
      const s0 = short ? 0.86 : 1, metaBottom = Math.max(84, Math.round(0.12 * H)) + 165;
      const y0 = Math.max((short ? 0.4 : 0.42) * H, metaBottom + 14 + EW * 0.25 * s0);
      return {
        c: true, W: W, H: H, k: k,
        G0: { x: 0.5 * W, y: y0, s: s0 }, G1: { x: 0.5 * W, y: 0.4 * H, s: 0.92 },
        G4: short ? { x: 0.5 * W, y: 0.23 * H, s: 0.74 } : { x: 0.5 * W, y: 0.31 * H, s: 0.92 },
        path: [[0.5, 0.40], [0.0, 0.78], [0.18, 0.12], [0.98, 0.16]], sF: 0.62,
        A: { L: { x: W - ca.wL * 0.25, y: ca.ctfMidY, s: ca.sW, r: -6 }, R: { x: ca.wL * 0.25, y: 0.62 * H, s: ca.sW, r: 6 }, C: { x: 0.5 * W, y: 0.5 * H, s: 0.4, r: 0 } }
      };
    }
    return {
      c: false, W: W, H: H, k: k,
      G0: { x: 0.54 * W, y: 0.41 * H, s: 1 }, G1: { x: 0.5 * W, y: 0.45 * H, s: 0.94 }, G4: { x: 0.5 * W, y: 0.34 * H, s: 0.74 },
      path: [[0.5, 0.45], [0.2, 0.82], [0.3, 0.2], [1.0, 0.28]], sF: 0.5,
      A: { L: { x: 0.24 * W, y: 0.72 * H, s: 0.8, r: -6 }, R: { x: 0.76 * W, y: 0.30 * H, s: 0.8, r: 6 }, C: { x: 0.5 * W, y: 0.5 * H, s: 0.5, r: 0 } }
    };
  }

  bez(P, u) {
    const a = (1 - u) * (1 - u) * (1 - u), b = 3 * (1 - u) * (1 - u) * u, c = 3 * (1 - u) * u * u, d = u * u * u;
    return [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0], a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]];
  }
  bezD(P, u) {
    const a = 3 * (1 - u) * (1 - u), b = 6 * (1 - u) * u, c = 3 * u * u;
    return [a * (P[1][0] - P[0][0]) + b * (P[2][0] - P[1][0]) + c * (P[3][0] - P[2][0]), a * (P[1][1] - P[0][1]) + b * (P[2][1] - P[1][1]) + c * (P[3][1] - P[2][1])];
  }
  mix(a, b, u) { return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, r: a.r + (b.r - a.r) * u, s: a.s + (b.s - a.s) * u, o: a.o + (b.o - a.o) * u }; }
  rest(pc, g, G, sp, flap, t) {
    const k = g.k * G.s; let ox = pc.ox * k, oy = pc.oy * k;
    const sd = pc.side === 'L' ? 1 : pc.side === 'R' ? -1 : 0;
    const fd = sd * flap * Math.sin(t * 0.9);
    if (fd) { const fa = fd * Math.PI / 180, cs = Math.cos(fa), sn = Math.sin(fa); const nx = ox * cs - oy * sn, ny = ox * sn + oy * cs; ox = nx; oy = ny; }
    const m = (pc.dist * k * 0.2 + 12) * sp;
    return { x: G.x + ox + pc.dx * m, y: G.y + oy + pc.dy * m + Math.sin(t * 0.6) * 4, r: pc.srot * sp + fd, s: G.s, o: 1 };
  }
  fly(pc, g, f, t) {
    const u = this.c01(f - pc.lag), P = g.path, W = g.W, H = g.H;
    const b = this.bez(P, u), d = this.bezD(P, u);
    let ang = Math.atan2(d[1] * H, d[0] * W) * 180 / Math.PI;
    if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
    const bank = Math.max(-28, Math.min(28, ang)) * 0.4;
    const br = bank * Math.PI / 180, cs = Math.cos(br), sn = Math.sin(br);
    const k = g.k * g.sF * 0.62, ox = pc.ox * k, oy = pc.oy * k;
    const len = Math.hypot(d[0] * W, d[1] * H) || 1, nx = -d[1] * H / len, ny = d[0] * W / len;
    const wob = Math.sin(u * 9 + pc.ph) * 10 * Math.sin(Math.PI * u);
    return { x: b[0] * W + ox * cs - oy * sn + nx * wob, y: b[1] * H + ox * sn + oy * cs + ny * wob, r: bank + pc.srot * 0.8 + Math.sin(t * 1.2 + pc.ph) * 2.5, s: g.sF, o: 1 };
  }
  arena(pc, g, st, t) {
    const A = g.A[pc.side], k = g.k * A.s, ce = this.cent[pc.side];
    const self = pc.side === 'L' ? st.hl : pc.side === 'R' ? st.hr : 0;
    const other = pc.side === 'L' ? st.hr : pc.side === 'R' ? st.hl : 0;
    const sd = pc.side === 'L' ? 1 : pc.side === 'R' ? -1 : 0;
    const ra = (A.r + sd * Math.sin(t * 0.9) * 1.2) * Math.PI / 180, cs = Math.cos(ra), sn = Math.sin(ra);
    const ex = (pc.ox - ce[0]) * k, ey = (pc.oy - ce[1]) * k;
    const sp = 0.1 + 0.9 * self, m = (pc.cdist * k * 0.26 + 8) * sp;
    const o = pc.side === 'C' ? 0.55 * (1 - 0.4 * Math.max(st.hl, st.hr)) : (0.9 + 0.1 * self) * (1 - 0.72 * other);
    return { x: A.x + ex * cs - ey * sn + pc.cdx * m, y: A.y + ex * sn + ey * cs + pc.cdy * m + Math.sin(t * 0.7 + pc.ph) * 3, r: A.r + pc.srot * sp * 0.9, s: A.s, o: o };
  }
  poses(st) {
    const g = this.geo(st.W, st.H), p = st.p, t = st.t, out = {};
    const ex = st.ex || 0, exY = ex * st.H * 0.3;
    for (let i = 0; i < this.P.length; i++) {
      const pc = this.P[i]; let a;
      if (p <= 0.25) {
        const u = this.c01((p - 0.02) / 0.21), ui = this.ease(this.c01((u - pc.lag * 0.5) / 0.78));
        a = this.mix(this.rest(pc, g, g.G0, 0, 0.8, t), this.rest(pc, g, g.G1, 1, 2.4, t), ui);
      } else if (p <= 0.5) {
        const f = (p - 0.25) / 0.25 * 0.82, w = this.ease(this.c01((f - pc.lag) / 0.16));
        a = this.mix(this.rest(pc, g, g.G1, 1, 2.4, t), this.fly(pc, g, f, t), w);
      } else if (p <= 0.75) {
        const f = 0.82 + (p - 0.5) / 0.25 * 0.7, w = this.ease(this.c01((p - 0.53 - pc.lag * 0.12) / 0.15));
        a = this.mix(this.fly(pc, g, f, t), this.arena(pc, g, st, t), w);
      } else {
        const w = this.ease(this.c01((p - 0.78 - pc.lag * 0.08) / 0.14));
        a = this.mix(this.arena(pc, g, st, t), this.rest(pc, g, g.G4, 0, 0.6, t), w);
      }
      if (ex > 0) {
        const e2 = this.ease(this.c01((ex - pc.lag * 0.35) / 0.75)), kk = g.k * a.s, sd = pc.side === 'L' ? -1 : pc.side === 'R' ? 1 : 0;
        a.x += pc.dx * e2 * (36 + pc.dist * kk * 0.32); a.y += pc.dy * e2 * (24 + pc.dist * kk * 0.22) - e2 * 34 * pc.depth;
        a.r += pc.srot * e2 * 1.5 + sd * e2 * 6; a.s *= 1 - 0.06 * e2; a.o *= 1 - 0.9 * e2;
      }
      const rfF = this.rfFade(p), R = this.rf && this.rf[pc.id];
      if (R && !this.reduce) { a.x += R.x; a.y += R.y; a.r += R.r; }
      a.x += (st.mx || 0) * 14 * pc.depth * (1 - rfF); a.y += (st.my || 0) * 9 * pc.depth * (1 - rfF) + exY;
      out[pc.id] = a;
    }
    out._g = g;
    return out;
  }
  rfFade(p) { return this.reduce ? 0 : 1 - this.c01(((p || 0) - 0.04) / 0.11); }
  // pointer/finger in stage coordinates
  rfPoint(e) { const r = this.stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  // a burst from point q: each feather gets velocity away from q, falling off with distance
  rfKick(q, power) {
    const ps = this.lastPs; if (!ps || !this.rf) return;
    const g = ps._g, reach = Math.max(260, Math.min(this.state.W, this.state.H) * 0.62);
    this.P.forEach((pc) => {
      const a = ps[pc.id], R = this.rf[pc.id]; if (!a || !R) return;
      let dx = a.x - q.x, dy = a.y - q.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      const fall = Math.max(0.25, 1 - d / reach), v = power * fall * (0.8 + 0.4 * pc.depth);
      R.vx += dx * v; R.vy += dy * v; R.vr += (pc.side === 'L' ? -1 : pc.side === 'R' ? 1 : 0) * v * 0.09 + (pc.srot || 0) * 0.02 * v;
    });
    this.rfQuiet = false;
  }
  ruffleStep(dt, now) {
    if (!this.rf || this.reduce) return;
    const fade = this.rfFade(this.p);
    // the idle shiver: once, ~2.5 s after the page is on screen, if nobody has touched the bird yet
    if (!this.rfTouched && this.rfShowAt && now > this.rfShowAt && (this.rfShivered || 0) < 2 && fade > 0.9 && this.lastPs) {
      this.rfShivered = (this.rfShivered || 0) + 1; this.rfShowAt = this.rfShivered < 2 ? now + 8000 : 0; this.rfDown = now - 200; this.rfAuto = setTimeout(() => { if (!this.rfTouched) this.rfDown = 0; }, 260);
    }
    const ps = this.lastPs, pt = this.rfPtr, hold = this.rfDown ? this.c01((now - this.rfDown) / 700) : 0;
    const reach = Math.max(200, Math.min(this.state.W, this.state.H) * 0.4);
    let moving = false;
    this.P.forEach((pc) => {
      const R = this.rf[pc.id], a = ps && ps[pc.id]; if (!R) return;
      let tx = 0, ty = 0;
      if (a && fade > 0) {
        // a held press flares every feather outward along its own direction from the body
        if (hold > 0) { const m = hold * (40 + (pc.dist || 0) * 0.05) * (0.7 + 0.5 * pc.depth); tx += pc.dx * m; ty += pc.dy * m; }
        // a pointer/finger nearby parts the feathers around it
        if (pt) { let dx = a.x - pt.x, dy = a.y - pt.y; const d = Math.hypot(dx, dy) || 1, k = Math.max(0, 1 - d / reach); if (k > 0) { const m = k * k * 70 * (0.6 + 0.6 * pc.depth); tx += dx / d * m; ty += dy / d * m; } }
      }
      if (a) { const hw = pc.w * ((ps._g && ps._g.k) || 1) * (a.s || 1) * 0.55, bx = a.x - R.x, W = this.state.W, lo = Math.min(0, W * 0.02 + hw - bx), hi = Math.max(0, W * 0.98 - hw - bx); tx = Math.min(Math.max(tx, lo), hi); }
      const tr = tx * 0.12 * (pc.side === 'R' ? -1 : 1);
      // underdamped spring (ζ ≈ 0.5): visible overshoot on the way back, settles in well under a second
      const K = 150 + 40 * (pc.lag || 0), D = 2 * 0.5 * Math.sqrt(K);
      R.vx += ((tx - R.x) * K - R.vx * D) * dt; R.vy += ((ty - R.y) * K - R.vy * D) * dt; R.vr += ((tr - R.r) * K - R.vr * D) * dt;
      R.x += R.vx * dt; R.y += R.vy * dt; R.r += R.vr * dt;
      if (Math.abs(R.x - tx) + Math.abs(R.y - ty) + Math.abs(R.vx) + Math.abs(R.vy) > 0.05) moving = true; else { R.x = tx; R.y = ty; R.vx = R.vy = 0; }
    });
    this.rfQuiet = !moving;
    const lvl = Math.max(hold, this.rfLvl ? this.rfLvl * Math.pow(0.02, dt) : 0); this.rfLvl = lvl;
    const ls = lvl.toFixed(2); if (this.stage && ls !== this.rfLs) { this.rfLs = ls; this.stage.style.setProperty('--rfl', ls); }
  }
  rfBind() {
    const sg = this.stage; if (!sg || this.rfOn || this.isStill()) return;
    this.rfOn = true; this.rf = {}; this.P.forEach((pc) => { this.rf[pc.id] = { x: 0, y: 0, r: 0, vx: 0, vy: 0, vr: 0 }; });
    const live = () => (this.reduce ? (this.p || 0) < 0.15 : this.rfFade(this.p) > 0.05);
    this.rfH = {
      down: (e) => {
        if (!live() || e.button > 0) return; this.rfTouched = true; this.hfHold(true);
        if (this.reduce) { const box = this.pieceEls && this.pieceEls.CT && this.pieceEls.CT.parentElement; if (box && box.animate) box.animate([{ filter: 'brightness(1.6)' }, { filter: 'brightness(1)' }], { duration: 150 }); return; }
        const q = this.rfPoint(e); this.rfDown = performance.now(); this.rfKick(q, e.pointerType === 'touch' ? 900 : 700);
        if (e.pointerType === 'touch') this.rfPtr = q;
      },
      move: (e) => { if (!live() || this.reduce) return; this.rfPtr = this.rfPoint(e); if (e.pointerType !== 'touch') this.rfTouched = true; },
      up: (e) => { this.hfHold(false); this.rfDown = 0; if (e.pointerType === 'touch') this.rfPtr = null; },
      leave: () => { this.hfHold(false); this.rfDown = 0; this.rfPtr = null; }
    };
    sg.addEventListener('pointerdown', this.rfH.down, { passive: true });
    sg.addEventListener('pointermove', this.rfH.move, { passive: true });
    window.addEventListener('pointerup', this.rfH.up, { passive: true });
    sg.addEventListener('pointercancel', this.rfH.leave, { passive: true });
    sg.addEventListener('pointerleave', this.rfH.leave, { passive: true });
  }
  huntN() { try { return window.CFHunt ? window.CFHunt.count() : 0; } catch (e) { return 0; } }
  // forensics flag: printed under the feathers, shown only while a press is held on the emblem (works with reduced motion too)
  hfHold(on) {
    clearTimeout(this.hfT); const el = this.hfEl; if (!el) return;
    if (!on) { this.hfOn = false; el.style.opacity = '0'; el.setAttribute('aria-hidden', 'true'); this.hfT = setTimeout(() => { if (!this.hfOn) el.textContent = ''; }, 320); return; }
    this.hfT = setTimeout(() => { if (!window.CFHunt) return; this.hfOn = true; el.textContent = window.CFHunt.flag('forensics'); el.removeAttribute('aria-hidden'); el.style.opacity = '1'; }, 600);
  }
  rfUnbind() {
    const sg = this.stage, H = this.rfH; if (!H) return;
    if (sg) { sg.removeEventListener('pointerdown', H.down); sg.removeEventListener('pointermove', H.move); sg.removeEventListener('pointercancel', H.leave); sg.removeEventListener('pointerleave', H.leave); }
    window.removeEventListener("pointerup", H.up); clearTimeout(this.rfAuto); this.rfH = null; this.rfOn = false;
  }
  pieceTf(pc, a, k) {
    const pw = pc.w * k, ph = pc.h * k;
    return 'translate3d(' + (a.x - pw / 2).toFixed(1) + 'px,' + (a.y - ph / 2).toFixed(1) + 'px,0) rotate(' + a.r.toFixed(2) + 'deg) scale(' + a.s.toFixed(4) + ')';
  }
  writeFrame(st, ps) {
    if (!ps) return;
    const k = ps._g.k;
    for (let i = 0; i < this.P.length; i++) {
      const pc = this.P[i], el = this.pieceEls[pc.id], a = ps[pc.id]; if (!el || !a) continue;
      el.style.transform = this.pieceTf(pc, a, k); el.style.opacity = a.o.toFixed(3);
    }
    const sg = this.stage;
    if (sg) {
      sg.style.setProperty('--p', st.p.toFixed(4)); sg.style.setProperty('--hl', st.hl.toFixed(3)); sg.style.setProperty('--hr', st.hr.toFixed(3));
      sg.style.setProperty('--ex', (st.ex || 0).toFixed(3));
      if (ps.CT) { sg.style.setProperty('--ax', ps.CT.x.toFixed(0) + 'px'); sg.style.setProperty('--ay', ps.CT.y.toFixed(0) + 'px'); }
    }
    if (this.cueEl && this.m < 0.5) this.cueEl.style.transform = 'translateY(' + (((st.t * 30) % 74) - 18).toFixed(1) + 'px)';
  }

  rng() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  dens() { const d = Number(this.props.dust); return isFinite(d) && this.props.dust !== undefined && this.props.dust !== null && this.props.dust !== '' ? Math.max(0, Math.min(2, d)) : 1; }
  tierMul() { const t = this.tier(this.state.W); return (t === 'd' ? 1 : t === 't' ? 0.7 : 0.45) * (this.isLow() ? 0.55 : 1); }
  iceRGB() { return '172,171,167'; }
  initDust() {
    this.seed = 7; const n = Math.round(130 * this.dens() * this.tierMul()); this.amb = [];
    for (let i = 0; i < n; i++) {
      this.amb.push({ x: this.rng(), y: this.rng(), z: 0.25 + this.rng() * 0.75, sz: 0.35 + this.rng() * 1.05, a: 0.1 + this.rng() * 0.38, ice: this.rng() < 0.22, ph: this.rng() * 6.283, ox: 0, oy: 0 });
    }
    this.trail = []; this.prev = null; this.trailCap = Math.round(1800 * this.tierMul());
  }
  ambPos(q, st) {
    let y = (q.y - st.p * 0.55 * q.z) % 1; if (y < 0) y += 1;
    return [q.x * st.W + Math.sin(st.t * 0.15 + q.ph) * 8 * q.z + q.ox, y * st.H + Math.cos(st.t * 0.11 + q.ph) * 6 * q.z + q.oy];
  }
  stepDust(dt, poses, st) {
    if (!this.amb) this.initDust();
    const g = poses._g, prev = this.prev, dens = this.dens() * this.tierMul(), movers = [], fr = dt * 60;
    if (prev) {
      for (let i = 0; i < this.P.length; i++) {
        const pc = this.P[i], a = poses[pc.id], b = prev[pc.id]; if (!b) continue;
        const dx = (a.x - b.x) / fr, dy = (a.y - b.y) / fr, sp = Math.hypot(dx, dy);
        const R = Math.min(pc.w, pc.h) * g.k * a.s * 0.34;
        if (sp > 0.4) movers.push({ x: a.x, y: a.y, dx: dx, dy: dy, R: R });
        if (sp > 0.7 && dens > 0 && (st.ex || 0) < 0.3 && this.trail.length < this.trailCap) {
          let n = Math.min(7, sp * 0.22 * dens);
          while (n > 0) {
            if (n < 1 && this.rng() > n) break; n -= 1;
            const an = this.rng() * 6.283, rr = Math.sqrt(this.rng()) * R;
            this.trail.push({ x: a.x + Math.cos(an) * rr, y: a.y + Math.sin(an) * rr, vx: -dx * 0.05 + (this.rng() - 0.5) * 0.35, vy: -dy * 0.05 + (this.rng() - 0.5) * 0.35, life: 0, max: 1.1 + this.rng() * 1.8, sz: 0.45 + this.rng() * 1.1, ice: this.rng() < 0.3 });
          }
        }
      }
    }
    this.prev = poses; this.movers = movers;
    const damp = Math.pow(0.97, fr);
    let w = 0;
    for (let i = 0; i < this.trail.length; i++) {
      const q = this.trail[i]; q.x += q.vx * fr; q.y += q.vy * fr; q.vx *= damp; q.vy *= damp; q.vy -= 0.004 * fr; q.life += dt;
      if (q.life < q.max) this.trail[w++] = q;
    }
    this.trail.length = w;
    const ptr = this.dustOn() ? this.ptr : null, dd = Math.pow(0.965, fr), pv = this.pv || { x: 0, y: 0 }, mv = Math.min(1, Math.hypot(pv.x, pv.y) / 6);
    for (let i = 0; i < this.amb.length; i++) {
      const q = this.amb[i], pos = this.ambPos(q, st);
      for (let j = 0; j < movers.length; j++) {
        const m = movers[j], ex = pos[0] - m.x, ey = pos[1] - m.y, rad = m.R * 1.6 + 30;
        if (ex * ex + ey * ey < rad * rad) { q.ox += m.dx * 0.25 * fr; q.oy += m.dy * 0.25 * fr; }
      }
      if (ptr) {
        const ex = pos[0] - ptr.x, ey = pos[1] - ptr.y, d2 = ex * ex + ey * ey;
        if (d2 < 19600 && d2 > 0.0001) {
          const d = Math.sqrt(d2), f = 1 - d / 140, f2 = f * f * fr;
          q.ox += (ex / d * (0.5 + 1.1 * mv) + pv.x * 0.16) * f2; q.oy += (ey / d * (0.5 + 1.1 * mv) + pv.y * 0.16) * f2;
        }
      }
      q.ox *= dd; q.oy *= dd;
    }
  }
  draw(st) {
    const cv = this.canvas; if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d'), dpr = this.dpr || 1, ice = this.iceRGB();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, st.W, st.H);
    const white = 'rgba(240,240,235,', blue = 'rgba(' + ice + ',';
    const fk = this.c01((st.ex || 0) * 4), fy = st.H * 0.62, fh = st.H - fy;
    for (let i = 0; i < this.amb.length; i++) {
      const q = this.amb[i], pos = this.ambPos(q, st), r = q.sz * q.z + 0.2;
      let al = q.a * 0.72; if (fk && pos[1] > fy) { al *= 1 - fk * this.c01((pos[1] - fy) / fh); if (al < 0.01) continue; }
      ctx.fillStyle = (q.ice ? blue : white) + al.toFixed(3) + ')';
      if (r < 0.9) ctx.fillRect(pos[0] - r, pos[1] - r, r * 2, r * 2); else { ctx.beginPath(); ctx.arc(pos[0], pos[1], r, 0, 6.283); ctx.fill(); }
    }
    for (let i = 0; i < this.trail.length; i++) {
      const q = this.trail[i], l = 1 - q.life / q.max, r = q.sz * (0.55 + 0.45 * l);
      let a = Math.pow(l, 1.4) * 0.5; if (fk && q.y > fy) { a *= 1 - fk * this.c01((q.y - fy) / fh); if (a < 0.01) continue; }
      ctx.fillStyle = (q.ice ? blue : 'rgba(240,240,235,') + a.toFixed(3) + ')';
      if (r < 0.9) ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2); else { ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.283); ctx.fill(); }
    }
  }

  initAir(W, H) {
    const t = this.tier(W);
    this.airInteractive = this.hoverCapable && W >= 760;
    let seed = 29; this.airR = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const r = this.airR, n = Math.round((t === 'd' ? 92 : t === 't' ? 56 : 28) * (this.isLow() ? 0.5 : 1));
    this.air = []; this.airSpawned = 0; this.released = 0;
    for (let i = 0; i < n; i++) this.air.push({ x: r() * W, y: r() * H, vx: 0, vy: 0, z: 0.3 + r() * 0.7, sz: 0.35 + r() * 0.85, a: (this.airInteractive ? 0.07 : 0.05) + r() * 0.22, ice: r() < 0.3, w: r() < 0.08, ph: r() * 6.283, life: -1, max: 0 });
  }
  airGain(x, y) {
    let g = 0.55; const bc = this.birdC, ex = this.ex || 0;
    if (bc && ex < 1) { const d2 = (x - bc.x) * (x - bc.x) + (y - bc.y) * (y - bc.y); g += 1.15 * Math.exp(-d2 / (2 * bc.r * bc.r)) * (1 - ex); }
    return g;
  }
  airLoop(now) {
    this.airRaf = requestAnimationFrame(this.airLoop);
    const step = this.airInteractive && !this.isLow() ? 1 : 2;
    this.airFrame = ((this.airFrame || 0) + 1) % step; if (this.airFrame) return;
    const dt = Math.min(0.06, Math.max(0.001, ((now - (this.airLast || now)) / 1000) || 0.016)); this.airLast = now;
    if (this.air) { this.airStep(dt); this.airDraw(); }
  }
  // one continuous field of dust over the whole page: it drifts with the current scene's mood,
  // parts around the pointer and the bird, and carries the motes the bird sheds as it leaves
  airStep(dt) {
    const W = this.state.W, H = this.state.H, fr = dt * 60, t = performance.now() / 1000;
    const ptr = this.ptr, pv = this.pv || { x: 0, y: 0 }, sp = Math.hypot(pv.x, pv.y), live = !!(ptr && this.airInteractive);
    const sd = this.airScrollD || 0; this.airScrollD = 0;
    const mT = this.moodT || this.MOODS.intro; if (!this.mood) this.mood = Object.assign({}, mT);
    const M = this.mood, mk = 1 - Math.pow(1 - 0.03, fr);
    for (const k in mT) M[k] += (mT[k] - M[k]) * mk;
    const g = live ? this.airGain(ptr.x, ptr.y) : 0.55;
    if (live && sp > 2.5 && this.airSpawned < 16 && this.airR() < Math.min(0.5, sp * 0.012 * g)) {
      const an = this.airR() * 6.283, rr = 8 + this.airR() * 22 * g;
      this.air.push({ x: ptr.x + Math.cos(an) * rr, y: ptr.y + Math.sin(an) * rr, vx: pv.x * 0.03 + Math.cos(an) * 0.2, vy: pv.y * 0.03 + Math.sin(an) * 0.2, z: 0.5 + this.airR() * 0.5, sz: 0.3 + this.airR() * 0.5, a: 0.14 + this.airR() * 0.14, ice: this.airR() < 0.45, w: false, ph: this.airR() * 6.283, life: 0, max: 1.4 + this.airR() * 1.2 });
      this.airSpawned++;
    }
    const ex = this.ex || 0, mov = ex < 1 && this.movers && this.movers.length ? this.movers : null, off = -ex * H;
    const damp = Math.pow(0.935, fr), R = 120 * g, R2 = R * R, mv = Math.min(1, sp / 8);
    let w = 0;
    for (let i = 0; i < this.air.length; i++) {
      const q = this.air[i];
      if (live && mv > 0.02) {
        const dx = q.x - ptr.x, dy = q.y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < R2 && d2 > 0.0001) { const d = Math.sqrt(d2), f = (1 - d / R) * (1 - d / R) * mv * g * fr; q.vx += (pv.x * 0.022 + dx / d * 0.2) * f; q.vy += (pv.y * 0.022 + dy / d * 0.2) * f; }
      }
      if (mov) {
        for (let j = 0; j < mov.length; j++) {
          const m = mov[j], dx = q.x - m.x, dy = q.y - m.y - off, rr = m.R * 1.5 + 36;
          if (dx * dx + dy * dy < rr * rr) { q.vx += m.dx * 0.02 * fr; q.vy += m.dy * 0.02 * fr; }
        }
      }
      q.vx *= damp; q.vy *= damp;
      q.x += (q.vx + M.dx * q.z + Math.sin(t * 0.13 + q.ph) * M.wa * q.z) * fr;
      q.y += (q.vy + M.dy * q.z + Math.cos(t * 0.11 + q.ph) * M.wa * 0.4 * q.z) * fr - sd * q.z * 0.22;
      if (q.life >= 0) { q.life += dt; if (q.life >= q.max) { if (!q.rel) this.airSpawned--; continue; } }
      else {
        if (q.x < -12) q.x += W + 24; else if (q.x > W + 12) q.x -= W + 24;
        if (q.y < -12) q.y += H + 24; else if (q.y > H + 12) q.y -= H + 24;
      }
      this.air[w++] = q;
    }
    this.air.length = w;
    const k = Math.pow(0.82, fr); this.pv = { x: pv.x * k, y: pv.y * k };
  }
  release(ps, st) {
    const ex = st.ex || 0, prev = this.exPrev || 0; this.exPrev = ex;
    if (ex <= 0.001) { this.released = 0; return; }
    if (!this.air || !this.airR || this.isLow() || ex <= prev + 0.0005 || ex > 0.9 || this.released >= 26) return;
    const r = this.airR; if (r() > Math.min(1, (ex - prev) * 40)) return;
    const pc = this.P[Math.floor(r() * this.P.length)], a = ps[pc.id]; if (!a) return;
    this.air.push({ x: a.x + (r() - 0.5) * 40, y: a.y - ex * st.H + (r() - 0.5) * 30, vx: pc.dx * 0.5 + (r() - 0.5) * 0.4, vy: -0.25 - r() * 0.35, z: 0.5 + r() * 0.5, sz: 0.4 + r() * 0.7, a: 0.2 + r() * 0.2, ice: r() < 0.5, w: false, ph: r() * 6.283, life: 0, max: 2.4 + r() * 2.2, rel: true });
    this.released++;
  }
  airDraw() {
    const cv = this.airCv; if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d'), dpr = this.airDpr || 1, W = this.state.W, H = this.state.H, ice = 'rgba(' + this.iceRGB() + ',', t = performance.now() / 1000;
    const M = this.mood || this.MOODS.intro, warm = M.warm, band = this.lightBand;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < this.air.length; i++) {
      const q = this.air[i];
      let a = q.a * (0.75 + 0.25 * Math.sin(t * 0.8 + q.ph)) * M.a;
      if (q.life >= 0) { const l = q.life / q.max; a *= l < 0.15 ? l / 0.15 : Math.pow(1 - (l - 0.15) / 0.85, 1.5); }
      a = Math.min(0.5, a * 0.8 * (1 + Math.hypot(q.vx, q.vy) * 0.2));
      if (a < 0.01) continue;
      const r = q.sz * (0.6 + 0.4 * q.z), x0 = q.x - r, y0 = q.y - r, d = r * 2;
      if (band && q.y > band[0] && q.y < band[1]) { ctx.fillStyle = 'rgba(6,7,9,' + (a * 0.5).toFixed(3) + ')'; ctx.fillRect(x0, y0, d, d); continue; }
      if (q.w && warm > 0.02) {
        ctx.fillStyle = 'rgba(240,240,235,' + (a * warm).toFixed(3) + ')'; ctx.fillRect(x0, y0, d, d);
        if (warm > 0.98) continue;
        a *= 1 - warm;
      }
      ctx.fillStyle = (q.ice ? ice : 'rgba(240,240,235,') + a.toFixed(3) + ')';
      if (r < 0.9) ctx.fillRect(x0, y0, d, d); else { ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.283); ctx.fill(); }
    }
  }
  startAir() {
    if (this.isStill() || this.reduce || !this.dustOn() || this.airRaf) return;
    this.airLast = 0; this.airRaf = requestAnimationFrame(this.airLoop);
  }
  stopAir() {
    cancelAnimationFrame(this.airRaf); this.airRaf = 0;
    if (this.airCv && this.airCv.getContext) { const c = this.airCv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.airCv.width, this.airCv.height); }
  }

  sizeCanvases(W, H) {
    const dev = Math.max(1, window.devicePixelRatio || 1), t = this.tier(W), low = this.isLow();
    this.dpr = Math.min(dev, low ? 1 : t === 'd' ? 2 : 1.5);
    this.airDpr = Math.min(dev, low ? 1 : t === 'd' ? 1.5 : 1);
    if (this.canvas) { this.canvas.width = Math.round(W * this.dpr); this.canvas.height = Math.round(H * this.dpr); }
    if (this.airCv) { this.airCv.width = Math.round(W * this.airDpr); this.airCv.height = Math.round(H * this.airDpr); }
  }
  measure() {
    const el = this.root; if (!el) return;
    let W = el.offsetWidth, H = el.offsetHeight;
    if (this.isPage()) {
      W = document.documentElement.clientWidth || window.innerWidth; H = window.innerHeight;
      // keep the stage height steady while a mobile browser's address bar shows and hides
      if (!this.hoverCapable && W === this.state.W && this.measuredOnce && Math.abs(H - this.state.H) < 160) H = this.state.H;
      this.measuredOnce = true;
    }
    if (!W || !H) return;
    const changed = W !== this.state.W || H !== this.state.H, tierChanged = this.tier(W) !== this.tier(this.state.W) || !this.amb;
    if (changed) { this.state.W = W; this.state.H = H; this.setState({ W: W, H: H }); }
    this.sizeCanvases(W, H);
    if (tierChanged || !this.air) { this.initDust(); this.initAir(W, H); }
    this.secs = null;
    if (this.isStill()) { this.simulate({ p: this.state.p, t: 1.6, W: W, H: H, hl: this.hl, hr: this.hr, mx: 0, my: 0, ex: 0 }); return; }
    if (this.reduce) { this.drawStatic(); }
    this.scrollFrame();
  }
  drawStatic() {
    const st = { p: 0, t: 1.6, W: this.state.W, H: this.state.H, hl: 0, hr: 0, mx: 0, my: 0, ex: 0 };
    if (!this.amb) this.initDust();
    this.trail = []; this.draw(st);
  }
  simulate(st0) {
    this.initDust();
    const pT = st0.p, p0 = Math.max(0, pT - 0.12), N = 110;
    for (let i = 0; i <= N; i++) {
      const u = i / N, e = 1 - Math.pow(1 - u, 3);
      const ns = Object.assign({}, st0, { p: p0 + (pT - p0) * e, t: st0.t - (N - i) / 60 });
      this.stepDust(1 / 60, this.poses(ns), ns);
    }
    this.draw(st0);
  }
  becomeLow() {
    if (this.low || this.props.quality === 'full') return;
    this.low = true; this.sizeCanvases(this.state.W, this.state.H); this.initDust(); this.initAir(this.state.W, this.state.H);
    this.setState({ low: true });
  }
  tick(now) {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - (this.last || now)) / 1000)); this.last = now;
    const settled = Math.abs(this.target - this.p) < 0.0003;
    if (this.ex >= 1 && this.exDrawn >= 1 && settled && this.rfQuiet !== false) { this.movers = null; return; }
    const fr = dt * 60;
    if (!this.lowChecked && !document.hidden) {
      this.fsum = (this.fsum || 0) + dt; this.fn = (this.fn || 0) + 1;
      if (this.fn >= 90) { this.lowChecked = true; if (this.fsum / this.fn > 1 / 42) this.becomeLow(); }
    }
    this.p += (this.target - this.p) * (1 - Math.pow(1 - 0.085, fr)); if (Math.abs(this.target - this.p) < 0.0003) this.p = this.target;
    const hf = 1 - Math.pow(1 - 0.12, fr), mf = 1 - Math.pow(1 - 0.06, fr);
    this.hl += ((this.hoverT === 'ctf' ? 1 : 0) - this.hl) * hf; this.hr += ((this.hoverT === 'hack' ? 1 : 0) - this.hr) * hf;
    this.mx += (this.mxT - this.mx) * mf; this.my += (this.myT - this.my) * mf;
    this.t += dt;
    this.ruffleStep(dt, now);
    const st = { p: this.p, t: this.t, W: this.state.W, H: this.state.H, hl: this.hl, hr: this.hr, mx: this.mx, my: this.my, ex: this.ex };
    const ps = this.poses(st);
    if (ps.CT && ps.CB) this.birdC = { x: (ps.CT.x + ps.CB.x) / 2, y: (ps.CT.y + ps.CB.y) / 2, r: Math.max(80, ps._g.k * 887 * ps.CT.s * 0.6) };
    this.lastSt2 = st; this.lastPs = ps; this.exDrawn = this.ex;
    this.writeFrame(st, ps);
    this.stepDust(dt, ps, st); this.draw(st); this.release(ps, st);
    const p = this.p, scene = Math.round(p * 4);
    const s4pe = p > 0.68 && p < 0.84, s5pe = p > 0.92 && this.ex < 0.5;
    const s = this.state;
    if (scene !== s.scene || s4pe !== s.s4pe || s5pe !== s.s5pe) this.setState({ scene: scene, s4pe: s4pe, s5pe: s5pe });
  }
  componentDidMount() {
    window.addEventListener('cf-hunt', this.onHuntEv);
    if (this.isPage()) {
      this.onWinResize = () => this.measure();
      window.addEventListener('resize', this.onWinResize);
      window.addEventListener('scroll', this.h.onScroll, { passive: true });
    } else if (this.root && window.ResizeObserver) { this.ro = new ResizeObserver(() => this.measure()); this.ro.observe(this.root); }
    this.measure();
    if (this.isStill()) return;
    this.syncInert();
    if (this.xon('loader') && !this.state.loaded) { if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.fontsOk = true; }); else this.fontsOk = true; this.loadRaf = requestAnimationFrame(this.loadLoop); }
    this.clockT = setInterval(() => this.tickClock(), 1000);
    // deep links: the sections render after the browser tried to scroll to the hash, so jump once layout and fonts settle
    if (this.deepId && this.isPage()) {
      const id = this.deepId, go = () => { const el = document.getElementById(id); if (el) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - (id === 'register' ? 0 : 56)), behavior: 'auto' }); };
      requestAnimationFrame(() => requestAnimationFrame(go));
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(go, 60));
    }
    window.addEventListener('cf-toast', this.onToast);
    this.rfBind(); if (this.state.loaded) this.rfShowAt = performance.now() + 2500;
    if (!this.reduce) { this.raf = requestAnimationFrame(this.tick); this.startAir(); }
    this.onVis = () => { this.last = 0; this.airLast = 0; };
    document.addEventListener('visibilitychange', this.onVis);
  }
  // while the loader or the phone menu covers the page, what is underneath can't take focus, and the menu stops page scroll
  syncInert() {
    if (this.isStill() || !this.root) return;
    const cover = (this.xon('loader') && !this.state.loaded) || !!this.state.menu;
    const header = this.root.querySelector('header');
    [this.scroller, header, this.railEl, this.state.menu ? this.dockEl : null].forEach((el) => { if (el) { if (cover) el.setAttribute('inert', ''); else el.removeAttribute('inert'); } });
    if (this.dockEl && !this.state.menu) this.dockEl.removeAttribute('inert');
    if (this.isPage()) document.documentElement.style.overflow = this.state.menu ? 'hidden' : '';
  }
  componentDidUpdate(prev, prevState) {
    this.syncInert();
    if (this.lastPs && !this.isStill()) this.writeFrame(this.lastSt2, this.lastPs);
    if (this.root && !this.isStill()) { this.mS = null; this.pS = null; this.setVar('--m', this.m.toFixed(3)); if (this.ppV != null) this.setVar('--pp', this.ppV.toFixed(3)); }
    if (prev && prev.scene !== this.props.scene) {
      const v = (Math.max(1, Math.min(5, Math.round(Number(this.props.scene) || 1))) - 1) / 4;
      if (this.isStill()) { this.target = v; this.setState({ p: v, scene: Math.round(v * 4) }); this.simulate({ p: v, t: 1.6, W: this.state.W, H: this.state.H, hl: this.hl, hr: this.hr, mx: 0, my: 0, ex: 0 }); }
      else this.goScene(Math.round(v * 4));
    }
    if (prev && (prev.dust !== this.props.dust || prev.quality !== this.props.quality)) { this.sizeCanvases(this.state.W, this.state.H); this.initDust(); this.initAir(this.state.W, this.state.H); }
    if (prev && prev.cursorDust !== this.props.cursorDust) { if (this.dustOn()) this.startAir(); else this.stopAir(); }
    if (prev && prev.hoverDemo !== this.props.hoverDemo) this.hoverT = this.props.hoverDemo === 'ctf' || this.props.hoverDemo === 'hack' ? this.props.hoverDemo : '';
    if (prevState && !prevState.menu && this.state.menu && this.menuClose) { this.menuClose.focus(); this.tickClock(); }
    // closing without navigating returns focus to whatever opened the menu
    if (prevState && prevState.menu && !this.state.menu && !this.menuNav && this.menuReturn && document.contains(this.menuReturn)) { try { this.menuReturn.focus({ preventScroll: true }); } catch (x) { this.menuReturn.focus(); } }
  }
  componentWillUnmount() {
    window.removeEventListener('cf-hunt', this.onHuntEv); clearTimeout(this.hfT);
    cancelAnimationFrame(this.raf); cancelAnimationFrame(this.airRaf); cancelAnimationFrame(this.sRaf); cancelAnimationFrame(this.uiRaf); cancelAnimationFrame(this.curRaf); cancelAnimationFrame(this.loadRaf); clearInterval(this.clockT); window.removeEventListener('cf-toast', this.onToast); clearTimeout(this.toastT);
    if (this.ro) this.ro.disconnect();
    if (this.onWinResize) { window.removeEventListener('resize', this.onWinResize); window.removeEventListener('scroll', this.h.onScroll); }
    if (this.onVis) document.removeEventListener('visibilitychange', this.onVis);
    this.rfUnbind();
  }

  layout(W, H) {
    const t = this.tier(W), rail = t === 'd';
    if (t === 'm') {
      const k = (W * 0.94) / 1774, ca = this.compactArena(W, H, k), short = H < 700, xs = W < 360;
      const verbs = H >= 740;
      const avail = H * 0.5 - 12 - ca.ctfTop - 28 - 10 - 25 - 10 - 36 - 20 - (verbs ? 32 : 0);
      const ctf = Math.max(64, Math.min(108, (W - 32 - 0.75 * ca.wL) / 1.95, avail / 0.8));
      return {
        tier: t, lift: 36, pad: 20, padR: 20, navPad: 'calc(10px + env(safe-area-inset-top, 0px)) max(18px, env(safe-area-inset-right, 0px)) 10px max(18px, env(safe-area-inset-left, 0px))',
        brandW: xs ? 40 : 46, brandSize: xs ? 16 : 17, brandGap: xs ? 9 : 11,
        metaTop: Math.max(84, Math.round(0.12 * H)), metaMax: W - 40, meta1: xs ? 15 : 16, meta2: 14,
        wm: Math.round(W * 0.15), wmLeft: 16, wmBottom: Math.round(0.14 * H) + 58,
        yr: xs ? 28 : 34, yrLeft: '20px', yrRight: 'auto', yrBottom: Math.round(0.06 * H) + 64, yrDir: 'row', yrAlign: 'baseline',
        s2: xs ? 25 : 28, s2Bottom: Math.round(0.08 * H) + 72, s2Max: W - 40, s3: xs ? 30 : 34, s3Left: 20, s3Bottom: Math.round(0.08 * H) + 72, s3Max: W - 40,
        ctf: Math.round(ctf), ctfTop: ca.ctfTop, hack: Math.round(Math.min(W * 0.12, 52)), hackBottom: Math.round(0.04 * H) + 76,
        verbs: 19, verbsDisp: verbs ? 'flex' : 'none', arSub: 16, arGap: 10, arX: 4, arenaDir: 'column',
        divL: '20px', divT: '50%', divW: (W - 40) + 'px', divH: '1px', divAxis: 'scaleX',
        s5Top: 'auto', s5Bottom: (short ? 76 : 92) + 'px', s5Gap: short ? 12 : 16, s5h: short ? 32 : 38, s5p: 15, s5SecPad: 10, s5SecBorder: '0',
        menuSize: H < 700 ? 22 : 32
      };
    }
    const padR = rail ? 120 : 56;
    const wm = Math.round(Math.min(W * 0.125, H * 0.2));
    const s3Left = t === 'd' ? Math.round(0.58 * W) : 56;
    return {
      tier: t, lift: 70, pad: t === 'd' ? 56 : 40, padR: padR, navPad: t === 'd' ? '18px 40px 18px 56px' : '16px 32px 16px 40px',
      brandW: 50, brandSize: 18, brandGap: 12,
      metaTop: Math.round(0.15 * H), metaMax: 340, meta1: 17, meta2: 15,
      wm: wm, wmLeft: t === 'd' ? 44 : 30, wmBottom: Math.round(0.065 * H) + (t === 't' ? 64 : 0),
      yr: Math.round(wm * 0.4), yrLeft: 'auto', yrRight: padR + 'px', yrBottom: Math.round(0.065 * H) + (t === 't' ? 64 : 0), yrDir: 'column-reverse', yrAlign: 'flex-end',
      s2: t === 'd' ? 46 : 36, s2Bottom: Math.round(0.12 * H) + (t === 't' ? 56 : 0), s2Max: t === 'd' ? 620 : Math.min(560, W - 80),
      s3: t === 'd' ? 58 : 44, s3Left: s3Left, s3Bottom: Math.round(0.12 * H) + (t === 't' ? 56 : 0), s3Max: Math.min(540, W - s3Left - padR),
      ctf: Math.round(Math.min(W * 0.15, H * 0.25)), ctfTop: Math.round(0.14 * H), hack: Math.round(Math.min(W * 0.075, H * 0.125, (W * 0.5 - padR - 10) / 5.7)), hackBottom: Math.round(0.1 * H) + (t === 't' ? 56 : 0),
      verbs: t === 'd' ? 28 : 22, verbsDisp: 'flex', arSub: 18, arGap: 14, arX: 10, arenaDir: 'row',
      divL: '50%', divT: '14%', divW: '1px', divH: '72%', divAxis: 'scaleY',
      s5Top: Math.round(0.575 * H) + 'px', s5Bottom: 'auto', s5Gap: 20, s5h: t === 'd' ? 72 : 56, s5p: 17, s5SecPad: 26, s5SecBorder: '1px solid rgba(240,240,235,0.32)',
      menuSize: 34
    };
  }

  renderVals() {
    const st = this.state, W = st.W, H = st.H, still = this.isStill(), accent = this.props.accent ?? '#F0F0EB', blue = /^#[0-9a-fA-F]{6}$/.test(String(this.props.blue)) ? this.props.blue : '#86BECE';
    const t = this.tier(W), wideNav = t === 'd';
    const pI = still ? st.p : this.p;
    const stR = { p: pI, t: this.t, W: W, H: H, hl: this.hl, hr: this.hr, mx: this.mx, my: this.my, ex: this.reduce ? 0 : this.ex };
    const poses = this.lastPs && !still && this.lastPs._g.W === W && this.lastPs._g.H === H ? this.lastPs : this.poses(stR);
    const g = poses._g, P = {};
    this.P.forEach((pc) => { const a = poses[pc.id]; P[pc.id] = { w: (pc.w * g.k).toFixed(2), h: (pc.h * g.k).toFixed(2), o: a.o.toFixed(3), tf: this.pieceTf(pc, a, g.k) }; });
    const L = this.layout(W, H);
    const letters = 'CYBERFEST'.split('').map((ch, i) => ({ ch: ch, d: (0.005 + i * 0.007).toFixed(3), ad: 120 + i * 55 }));
    const wmOn = !still && (st.wipe || st.loaded);
    const hov = st.hov, active = still ? Math.round(st.p * 4) : st.scene;
    const names = ['Arrival', 'Awakening', 'Flight', 'Two arenas', 'Reunion'];
    const intro = still ? true : st.intro;
    const rail = names.map((nm, i) => ({
      n: '0' + (i + 1), label: nm, aria: 'Intro scene ' + (i + 1) + ': ' + nm, current: i === active ? 'step' : 'false', d: (i * 0.07).toFixed(2),
      color: i === active ? accent : '#999895', w: i === active ? 1 : 0.375, lo: i === active ? 1 : 0, go: this.railGo[i], tab: intro ? 0 : -1
    }));
    const act = st.act;
    // over the ivory #sessions band the rail sits on a dark capsule, or its active row would vanish (ivory on ivory)
    const onLight = act === 'sessions';
    const srail = this.SR.map((n, j) => {
      const on = act === n[0], h = st.rh === n[0];
      return { n: String(j + 1).padStart(2, '0'), label: n[1], aria: 'Section ' + (j + 1) + ': ' + n[1], current: on ? 'location' : 'false', d: (0.22 + j * 0.032).toFixed(3),
        go: this.go[n[0]], enter: this.srEnter[n[0]], color: on ? accent : (h ? '#F0F0EB' : '#999895'), w: on ? 1 : (h ? 0.64 : 0.36), tab: intro ? -1 : 0 };
    });
    let si = -1; this.SR.forEach((n, j) => { if (n[0] === act) si = j; });
    const inSec = !intro && si >= 0;
    const navItems = this.NAV.map((n, i) => ({
      href: '#' + n[0], label: n[1], num: String(i + 1).padStart(2, '0'), hdr: n[0] !== 'committee' || W >= 1600, go: this.go[n[0]], enter: this.navEnter[n[0]],
      color: act === n[0] || st.nh === n[0] ? '#F0F0EB' : '#999895', menuColor: act === n[0] ? accent : '#F0F0EB', delay: (0.06 + i * 0.03).toFixed(3), line: act === n[0] ? 1 : 0, current: act === n[0] ? 'location' : 'false'
    }));
    const solid = st.solid || !!st.menu;
    const R = this.range();
    const arenaSide = (on) => ({ link: on ? accent : '#999895', line: on ? blue : 'rgba(240,240,235,0.22)' });
    return Object.assign({}, this.h, {
      huntHead: W >= 380, huntMenu: W < 380, huntOpen: this.openHunt, setHF: this.setHF, huntColor: '#86BECE',
      huntLabel: this.huntN() > 0 ? this.huntN() + ' / 6 flags' : '6 flags hidden', huntShort: this.huntN() + '/6',
      huntHero: this.huntN() > 0 ? this.huntN() + (W < 700 ? ' of 6 flags found' : ' of 6 practice flags found') : (W < 700 ? '6 flags hidden here' : '6 practice flags are hidden in this page'),
      huntAria: 'Practice flags: ' + (this.huntN() > 0 ? this.huntN() + ' of 6 captured' : 'six hidden') + '. Open the board.',
      setToast: this.setToast, toastBottom: !wideNav && !still ? 92 : 28,
      setCur: this.setCur, setCurIn: this.setCurIn, setLoader: this.setLoader, setLoadN: this.setLoadN, setLoadBar: this.setLoadBar,
      openTerm: this.openTerm, setRoot: this.setRoot, setCanvas: this.setCanvas, setScroller: this.setScroller, setStage: this.setStage, setAirCanvas: this.setAirCanvas, setRail: this.setRail, setDock: this.setDock, setCue: this.setCue, setMenuClose: this.setMenuClose, pr: this.pr,
      rootH: this.isPage() ? 'auto' : (this.props.frameH ? Number(this.props.frameH) + 'px' : '100dvh'),
      rootOx: this.isPage() ? 'clip' : 'hidden', rootOy: this.isPage() ? 'visible' : 'hidden',
      scPos: this.isPage() ? 'relative' : 'absolute', scInset: this.isPage() ? 'auto' : '0', scOx: this.isPage() ? 'visible' : 'hidden',
      fx: this.isPage() ? 'fixed' : 'absolute',
      scrollY: this.isPage() ? 'visible' : (still ? 'hidden' : 'auto'),
      introH: Math.round(still ? H : R + H * 1.4), stageH: H,
      pI: pI.toFixed(4), hlI: this.hl.toFixed(3), hrI: this.hr.toFixed(3), axI: poses.CT ? poses.CT.x.toFixed(0) : W / 2, ayI: poses.CT ? poses.CT.y.toFixed(0) : H / 2,
      mI: still ? '0' : this.m.toFixed(3), ppI: (this.ppV || 0).toFixed(3),
      showSections: !still, gutter: wideNav ? 120 : 0, dockFlag: wideNav ? 'false' : 'true', lowStr: this.isLow() ? 'true' : 'false',
      airDisplay: still || this.reduce || !this.dustOn() ? 'none' : 'block',
      accent: accent, blue: blue, wideNav: wideNav,
      menuCols: !wideNav && st.H < 700 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
      menuNum: !wideNav && st.H < 700 ? 'none' : 'inline',
      skipTab: !still && intro && active === 0 ? 0 : -1, skipPe: !still && intro && active === 0 ? 'auto' : 'none', skipDisp: still ? 'none' : 'inline-flex', huntHeroD: (still || W >= 760) ? 'none' : 'inline-flex',
      xFrames: this.xon('frames') ? 'true' : 'false', xStmt: this.xon('statement') ? 'true' : 'false', xClock: this.xon('clock') ? 'true' : 'false', xClockD: this.xon('clock') ? 'block' : 'none',
      curDisp: this.hoverCapable && !still && this.xon('cursorLabel') ? 'block' : 'none', loaderOn: !still && this.xon('loader') && !st.loaded, headReg: !wideNav && W >= 360, showDock: !wideNav, menuOpen: !!st.menu && !wideNav,
      railIntroVis: intro || this.m < 0.95 ? 'visible' : 'hidden', railSecVis: !intro || this.m > 0.05 ? 'visible' : 'hidden', railLabel: inSec ? this.SR[si][1] : '',
      P: P, L: L, letters: letters, wmAnim: wmOn ? 'cfWm' : 'none', wmYr: wmOn ? 'cfWmY' : 'none',
      s4pe: st.s4pe ? 'auto' : 'none', s4tab: st.s4pe ? 0 : -1, s5pe: st.s5pe ? 'auto' : 'none', s5tab: st.s5pe ? 0 : -1,
      ctf: arenaSide(hov === 'ctf'), hack: arenaSide(hov === 'hack'),
      railBg: onLight ? 'rgba(6,7,9,0.92)' : 'rgba(6,7,9,0)', rail: rail, srail: srail, navItems: navItems, headItems: navItems.filter((x) => x.hdr), railTrack: this.SR.length * 40 - 16, navPadX: W >= 1440 ? 11 : 8, loginHead: W >= 1360,
      cue: { label: active === 0 ? 'Scroll' : (active === 4 ? 'Continue' : 'Next'), tab: intro ? 0 : -1 },
      dock: { n: inSec ? (String(si + 1).padStart(2, '0') + ' / ' + String(this.SR.length).padStart(2, '0')) : ('0' + (active + 1) + ' / 05'), label: inSec ? this.SR[si][1] : names[active], aria: (inSec ? (String(si + 1).padStart(2, '0') + ' / ' + String(this.SR.length).padStart(2, '0') + ' ' + this.SR[si][1]) : ('0' + (active + 1) + ' / 05 ' + names[active])) + ', go to the next ' + (inSec ? 'section' : 'scene') },
      dockY: st.dockHide ? 'calc(100% + 40px)' : '0px', dockVis: st.dockHide ? 'hidden' : 'visible', dockVisDelay: st.dockHide ? '.55s' : '0s',
      head: { bg: solid ? 'rgba(6,7,9,1)' : 'rgba(6,7,9,0)', line: solid ? 'rgba(240,240,235,0.08)' : 'rgba(240,240,235,0)' },
      reg: { bg: st.nh === 'register' || act === 'register' ? '#F0F0EB' : 'transparent', color: st.nh === 'register' || act === 'register' ? '#060709' : '#F0F0EB' },
      cta: { bg: st.cta ? '#FAFAF6' : '#F0F0EB', gap: st.cta ? 16 : 12 }
    });
  }
}
