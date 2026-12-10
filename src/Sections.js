class Component extends DCLogic {
  constructor(...args) {
    super(...args);
    this.state = { arena: 'ctf', wu: { st: '', msg: '', hints: 0 }, day: 1, open: -1, sh: '', ph: -1, bp: 'l', hc: 0, cta: false, probe: false };
    this.setRoot = (el) => { this.root = el; };
    this.setNet = (el) => { this.netEl = el; };
    this.setNetCanvas = (el) => { this.netCv = el; };
    this.onScroll = this.onScroll.bind(this);
    this.frame = this.frame.bind(this);
    this.smooth = this.smooth.bind(this); this.tg = []; this.cur = [];
    this.netLoop = this.netLoop.bind(this);
    this.netE = 1; this.netPtr = null; this.netP = { x: 0, y: 0 }; this.netHover = 0;
    const mm = (q) => !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia(q).matches);
    this.reduce = mm('(prefers-reduced-motion: reduce)');
    this.hoverCapable = mm('(hover: hover) and (pointer: fine)');
    this.measure = () => {
      const w = this.root ? this.root.offsetWidth : 1440;
      const bp = !w ? 'l' : w < 480 ? 'xs' : w < 768 ? 's' : w < 1100 ? 'm' : 'l';
      if (bp !== this.state.bp) this.setState({ bp: bp });
      this.dirty = true; this.sizeNet(); this.frame(); this.drawNet(); this.partSetup();
    };
    this.scheduleLayoutChange = () => {
      this.collect();
      if (this.live) this.onScroll();
    };
    // Triangulate + parting word
    this.tri = { x: 0, y: 0 };
    const tset = (k) => (el) => { this.tri[k] = el; };
    this.triCue = (el) => {
      if (!el || this.reduce || !window.IntersectionObserver || this.triIO) return;
      this.triIO = new IntersectionObserver((en) => {
        if (!en[0].isIntersecting) return; this.triIO.disconnect();
        setTimeout(() => { if (this.tri.active || !el.animate) return;
          el.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(7px,-4px)' }, { transform: 'translate(-6px,3px)' }, { transform: 'translate(3px,-1px)' }, { transform: 'translate(0,0)' }], { duration: 900, easing: 'cubic-bezier(.33,1,.68,1)' });
          const d = this.tri.dot; if (d && d.animate) d.animate([{ boxShadow: '0 0 0 10px rgba(134,190,206,0.2)' }, { boxShadow: '0 0 0 30px rgba(134,190,206,0)' }], { duration: 900, delay: 250 }); }, 900);
      }, { threshold: 0.8 });
      this.triIO.observe(el);
    };
    this.triRefs = { setPin: (el) => { const T = this.tri; this.triCue(el); if (T.pin && T.pin !== el && T.down) { T.pin.removeEventListener('pointerdown', T.down); } T.pin = el; if (el && !el.__tri) { el.__tri = true;
        T.down = (e) => { if (e.button > 0) return; try { el.setPointerCapture(e.pointerId); } catch (x) {} this.triGrab(); T.sx = e.clientX - (T.x || 0); T.sy = e.clientY - (T.y || 0);
          const mv = (ev) => { const B = this.triBounds(); this.triSet(Math.max(-B.w, Math.min(B.w, ev.clientX - T.sx)), Math.max(-B.h, Math.min(B.h, ev.clientY - T.sy))); };
          const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); this.triHome(); };
          el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); };
        el.addEventListener('pointerdown', T.down); } },
      setDot: tset('dot'), setH: tset('h'), setV: tset('v'), setLat: tset('lat'), setLon: tset('lon'), setLbl: tset('lbl'),
      key: (e) => {
        const m = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] }[e.key];
        if (m) { e.preventDefault(); if (!this.tri.active) this.triGrab(); const B = this.triBounds(); this.triSet(Math.max(-B.w, Math.min(B.w, (this.tri.x || 0) + m[0])), Math.max(-B.h, Math.min(B.h, (this.tri.y || 0) + m[1]))); }
        else if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') { e.preventDefault(); this.triHome(); }
      },
      release: () => this.triHome() };
    this.pw = { el: null, tg: [], cur: [], raf: 0 };
    this.pwTick = this.pwTick.bind(this);
    this.pwSetEl = (el) => { this.pw.el = el; if (el) this.pwBind(); };
    // Badge maker
    this.bdHandle = '';
    this.bdSetIn = (el) => { this.bdIn = el; };
    this.bdSetCv = (el) => { this.bdCv = el; if (el) this.badgeDraw(); };
    this.bdInput = (ev) => {
      const el = ev.target, v = el.value.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 18);
      if (v !== el.value) el.value = v;
      this.bdHandle = v; this.badgeDraw();
      try { window.dispatchEvent(new CustomEvent('cf-handle', { detail: { handle: v } })); } catch (e) {}
    };
    this.bdPick = { ctf: () => this.setState({ arena: 'ctf' }), hack: () => this.setState({ arena: 'hack' }) };
    this.bdKey = (ev) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(ev.key) < 0) return;
      ev.preventDefault(); const next = this.state.arena === 'ctf' ? 'hack' : 'ctf';
      this.setState({ arena: next }, () => { const b = this.root && this.root.querySelector('[role=radio][aria-checked=true]'); if (b) b.focus(); });
    };
    this.bdBlob = (cb) => { if (!this.bdCv) return; this.badgeDraw(); this.bdCv.toBlob((b) => cb(b), 'image/png'); };
    this.bdName = () => 'cyberfest27-' + (this.bdHandle || 'badge').toLowerCase() + '.png';
    this.bdSave = () => this.bdBlob((b) => {
      if (!b) { this.toast('Could not create the image on this device.', false); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = this.bdName();
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this.toast('Badge saved. Share it with your team.');
    });
    this.bdShare = () => this.bdBlob((b) => {
      if (!b) return;
      const file = new File([b], this.bdName(), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: 'CyberFest 2027' }).catch(() => {});
      else this.bdSave();
    });
    // CTF warm-up (practice flag)
    this.wuSetIn = (el) => { this.wuIn = el; };
    this.wuSetDone = (el) => { this.wuDone = el; if (el && this.wuFocus) { this.wuFocus = false; try { el.focus({ preventScroll: true }); } catch (x) {} } };
    this.wuSubmit = (ev) => {
      ev.preventDefault();
      const v = String(this.wuIn ? this.wuIn.value : '').trim().toLowerCase().replace(/\s+/g, '');
      const w = this.state.wu || {};
      const hs = window.CFHunt, hr = hs && v ? hs.submit(v) : null;
      if (hr && hr.id === 'crypto') { this.wuFocus = true; this.setState({ wu: { st: 'solved', msg: '', hints: w.hints || 0 } }); return; }
      if (hr && hr.ok) { this.setState({ wu: { st: '', msg: 'A real flag, but for another focus area. It is on your board.', hints: w.hints || 0 } }); return; }
      const msg = !v ? 'Type the flag you found, then submit.' : v.indexOf('flag{') !== 0 ? 'Flags here look like flag{…}. Decode the string first.' : 'Not that one. Check the decoding and try again.';
      this.setState({ wu: { st: 'wrong', msg: msg, hints: w.hints || 0 } });
    };
    this.wuHint = () => { const w = this.state.wu || {}; this.setState({ wu: Object.assign({}, w, { hints: Math.min(2, (w.hints || 0) + 1) }) }); };
    this.wuReset = () => this.setState({ wu: { st: '', msg: '', hints: 0, again: true } });
    this.sessEnter = ['A', 'B', 'C'].map((k) => () => { if (this.hoverCapable) this.setState({ sh: k }); });
    this.sessOff = () => this.setState({ sh: '' });
    this.catEnter = [1, 2, 3, 4, 5, 6].map((i) => () => { this.netHover = i; this.setState({ hc: i }); this.kickNet(); });
    this.netOff = () => { this.netHover = 0; this.setState({ hc: 0 }); this.kickNet(); };
    this.netMove = (e) => {
      if (!this.netEl || !this.hoverCapable) return;
      const r = this.netEl.getBoundingClientRect(), s = r.width / (this.netEl.offsetWidth || r.width || 1);
      this.netPtr = { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s, w: this.netEl.offsetWidth, h: this.netEl.offsetHeight };
      this.kickNet();
    };
    this.netLeave = () => { this.netPtr = null; this.kickNet(); };
    // PRACTICE FLAG (network): tap a node to probe it; the blue route 13, 01, 14 and then the flag node answers
    this.netSeq = 0; this.netCur = 13;
    this.netClick = (e) => {
      if (!this.netEl || !this.netPts || (e.target.closest && e.target.closest('button'))) return;
      const r = this.netEl.getBoundingClientRect(), s = r.width / (this.netEl.offsetWidth || r.width || 1), x = (e.clientX - r.left) / s, y = (e.clientY - r.top) / s;
      let best = 30, hit = -1; this.netPts.forEach((p, i) => { const d = Math.hypot(p.x - x, p.y - y); if (p.v > 0.5 && d < best) { best = d; hit = i; } });
      if (hit >= 0) this.netProbe(hit);
    };
    this.netKeyProbe = () => { const i = this.netCur; this.netCur = (i + 1) % 17; this.netProbe(i); };
    this.netKey = (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; e.preventDefault();
      this.netCur = (this.netCur + (e.key === 'ArrowRight' ? 1 : 16)) % 17; this.netSay('node ' + String(this.netCur).padStart(2, '0') + ' · selected', 2600);
    };
    this.netFocusOn = () => this.setState({ nf: true }); this.netFocusOff = () => this.setState({ nf: false });
    this.ctaOn = () => this.setState({ cta: true });
    this.probeOn = () => { if (this.hoverCapable && !this.low()) this.setState({ probe: true }); };
    this.probeOff = () => { if (this.state.probe) this.setState({ probe: false }); };
    this.ctaOff = () => this.setState({ cta: false });
    this.copyFns = {};
    this.copyMail = () => this.copyText('ccc@cbit.ac.in', 'the email address');
    this.faqT = [0, 1, 2, 3, 4, 5].map((i) => () => { const f = Object.assign({}, this.state.faq); f[i] = !f[i]; this.setState({ faq: f }); });
    this.setCtfCv = (el) => { this.ctfCv = el; };
    this.setHkCv = (el) => { this.hkCv = el; };
    this.setupNet();
  }
  anim() { const a = this.props.animate; return a === true || a === 'true'; }
  low() { const l = this.props.low; return l === true || l === 'true'; }
  c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  // one flat editorial blue, set from Main (falls back to ultramarine on the standalone board)
  blueHex() { const b = String(this.props.blue || '#86BECE'); return /^#[0-9a-fA-F]{6}$/.test(b) ? b : '#86BECE'; }
  // the same blue, deepened for text and fills on the ivory band (a pale blue would not read there)
  blueInk() { const c = this.blueRGB().split(',').map(Number), lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; return lum > 0.45 ? 'rgb(' + c.map((v) => Math.round(v * 0.5)).join(',') + ')' : 'rgb(' + c.join(',') + ')'; }
  blueRGB() { const n = parseInt(this.blueHex().slice(1), 16); return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255); }

  // ---------- particle headlines ----------
  // CTF: each letter's two bands are point clouds (a halftone of the glyph) that condense, slide into register and turn
  // blue as they lock; the solid fill then rises through them. Hackathon: the word is printed from dust; motes are
  // pulled from a sparse field above-right onto each letter's rising build line and land as the glyph appears.
  // Both read the same eased --g as the CSS, draw only when it changes, and are skipped on light devices and with
  // reduced motion (the CSS outline / wipe versions take over).
  // experiment switches passed down from Main (default on)
  xon(k) { const v = this.props[k]; return v === undefined || v === null || v === '' || v === true || v === 'true'; }
  partOn() { return !this.low() && !this.reduce && typeof document !== 'undefined'; }
  sampleGlyph(ch, S, bl, step) {
    const key = ch + '|' + S.toFixed(1) + '|' + step.toFixed(2);
    this.glyphs = this.glyphs || {}; if (this.glyphs[key]) return this.glyphs[key];
    const w = Math.ceil(S * 1.1), h = Math.ceil(S * 1.05), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.font = "700 " + S + "px 'Space Grotesk', 'Helvetica Neue', Arial, sans-serif"; x.textBaseline = 'alphabetic';
    x.fillText(ch, 0, bl);
    const d = x.getImageData(0, 0, w, h).data, pts = [];
    let seed = ch.charCodeAt(0) * 977 + Math.round(S); const r = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let yy = step / 2; yy < h; yy += step) for (let xx = step / 2; xx < w; xx += step) {
      const jx = xx + (r() - 0.5) * step * 0.5, jy = yy + (r() - 0.5) * step * 0.5;
      const ix = Math.min(w - 1, Math.max(0, Math.round(jx))), iy = Math.min(h - 1, Math.max(0, Math.round(jy)));
      if (d[(iy * w + ix) * 4 + 3] > 128) pts.push({ x: jx, y: jy, r1: r(), r2: r(), r3: r() });
    }
    return (this.glyphs[key] = pts);
  }
  partSetup() {
    if (!this.partOn()) { this.ctfP = null; this.hkP = null; return; }
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const size = (cv, l, t, w, h) => {
      cv.style.left = l + 'px'; cv.style.top = t + 'px'; cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const W = Math.round(w * dpr), H = Math.round(h * dpr); if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    };
    const ctf = this.ctfCv, hk = this.hkCv;
    if (ctf && ctf.parentElement) {
      const h2 = ctf.parentElement, S = parseFloat(getComputedStyle(h2).fontSize) || 0, els = h2.querySelectorAll('.cf-cl');
      if (S > 0 && els.length) {
        const L = [], step = Math.max(2.5, S / 50);
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        els.forEach((el) => { const m = el.querySelector('.cf-bl'); L.push({ x: el.offsetLeft, y: el.offsetTop, bl: m ? m.offsetTop : S * 0.74 }); x0 = Math.min(x0, el.offsetLeft); x1 = Math.max(x1, el.offsetLeft + el.offsetWidth); y0 = Math.min(y0, el.offsetTop); y1 = Math.max(y1, el.offsetTop + S); });
        const ml = 0.45 * S, mr = 0.5 * S, mt = 0.25 * S, mb = 0.25 * S, cl = x0 - ml, ct = y0 - mt;
        size(ctf, cl, ct, x1 - x0 + ml + mr, y1 - y0 + mt + mb);
        this.ctfP = { S: S, dpr: dpr, L: 'CTF'.split('').map((ch, i) => ({ ch: ch, ox: L[i].x - cl, oy: L[i].y - ct, pts: this.sampleGlyph(ch, S, L[i].bl, step) })) };
      }
    }
    if (hk && hk.parentElement) {
      const row = hk.parentElement, S = parseFloat(getComputedStyle(row).fontSize) || 0, els = row.querySelectorAll('.cf-hk');
      if (S > 0 && els.length) {
        const step = Math.max(2.2, S / 42), mt = 0.75 * S, H = S * 0.8;
        size(hk, 0, -mt, row.offsetWidth, row.offsetHeight + mt);
        this.hkP = { S: S, dpr: dpr, H: H, L: Array.prototype.map.call(els, (el, i) => {
          const m = el.querySelector('.cf-bl'), pts = this.sampleGlyph('HACKATHON'.charAt(i), S, m ? m.offsetTop : S * 0.74, step);
          pts.forEach((p) => { if (p.rp === undefined) { p.rp = 1 - Math.cbrt(Math.min(1, Math.max(0, p.y / H))); const ang = -0.35 + (p.r2 - 0.5) * 1.6, dist = 0.18 + p.r3 * 0.55; p.sx = Math.cos(ang) * dist; p.sy = Math.sin(ang) * dist - 0.1; } });
          return { ox: el.offsetLeft, oy: el.offsetTop + mt, pts: pts };
        }) };
      }
    }
    this.ctfDrawn = this.hkDrawn = null;
    this.drawParts();
  }
  drawParts() {
    const c01 = this.c01, e3 = (t) => 1 - (1 - t) * (1 - t) * (1 - t), B = this.blueRGB().split(',').map(Number);
    const cg = this.ctfG == null ? 1 : this.ctfG, hg = this.hackG == null ? 1 : this.hackG;
    const P = this.ctfP, cv = this.ctfCv;
    if (P && cv && cg !== this.ctfDrawn) {
      this.ctfDrawn = cg;
      const x = cv.getContext('2d'), S = P.S, OFF = { C: [0.34, -0.08], T: [-0.3, 0.26], F: [0.24, -0.38] }, H = 0.8 * S;
      x.setTransform(P.dpr, 0, 0, P.dpr, 0, 0); x.clearRect(0, 0, cv.width, cv.height);
      P.L.forEach((Lt, i) => {
        const u = c01((cg - i * 0.05) * 3), f = c01((cg - (0.56 + i * 0.135)) * 6), fillY = f > 0 ? (1 - f) * (1 - f) * H : 1e9;
        if (f >= 1) return;
        for (let j = 0; j < 2; j++) {
          const k = c01((cg - (0.4 + i * 0.135 + j * 0.025)) * 5), ik = 1 - k, side = OFF[Lt.ch][j] > 0 ? 1 : -1;
          const dx = OFF[Lt.ch][j] * S * ik * ik * ik, dy = (j ? 0.035 : -0.035) * S * ik * ik, bl = k * k * k;
          x.fillStyle = 'rgb(' + Math.round(240 + (B[0] - 240) * bl) + ',' + Math.round(240 + (B[1] - 240) * bl) + ',' + Math.round(235 + (B[2] - 235) * bl) + ')';
          for (let n = 0; n < Lt.pts.length; n++) {
            const p = Lt.pts[n]; if ((p.y < 0.42 * S) !== (j === 0)) continue;
            if (p.y > fillY) continue;
            const up = e3(c01(u * 1.3 - p.r1 * 0.3)); if (up <= 0) continue;
            const X = Lt.ox + p.x + dx + side * (0.05 + p.r2 * 0.32) * S * (1 - up), Y = Lt.oy + p.y + dy + (p.r3 - 0.5) * 0.16 * S * (1 - up);
            const sz = 1.6 + p.r1 * 1.1;
            x.globalAlpha = 0.3 + 0.65 * up; x.fillRect(X - sz / 2, Y - sz / 2, sz, sz);
          }
        }
      });
      x.globalAlpha = 1;
    }
    const Q = this.hkP, hv = this.hkCv;
    if (Q && hv && hg !== this.hkDrawn) {
      this.hkDrawn = hg;
      const x = hv.getContext('2d'), S = Q.S, BS = 'rgb(' + B.join(',') + ')';
      x.setTransform(Q.dpr, 0, 0, Q.dpr, 0, 0); x.clearRect(0, 0, hv.width, hv.height);
      for (let pass = 0; pass < 2; pass++) {
        x.fillStyle = pass ? BS : '#F0F0EB';
        Q.L.forEach((Lt, i) => {
          const r = c01((hg - (0.38 + i * 0.03)) * 3.5);
          if (r >= 1) return;
          for (let n = 0; n < Lt.pts.length; n++) {
            const p = Lt.pts[n]; if ((p.r2 < 0.12) !== (pass === 1)) continue;
            const q = c01((r - p.rp + 0.16) / 0.16); if (q >= 1) continue;
            if (q <= 0 && p.r1 > 0.45) continue;
            const pre = c01((hg - 0.02 - p.r1 * 0.2 - i * 0.02) * 4), a = pre * (0.16 + 0.8 * q); if (a < 0.02) continue;
            const qq = q * q * (3 - 2 * q), w = Math.sin(p.r1 * 40 + hg * 9) * S * 0.015 * (1 - q), sz = 1 + p.r1 * 1.4;
            x.globalAlpha = a; x.fillRect(Lt.ox + p.x + p.sx * S * (1 - qq) - sz / 2, Lt.oy + p.y + p.sy * S * (1 - qq) + w - sz / 2, sz, sz);
          }
        });
      }
      x.globalAlpha = 1;
    }
  }

  // copy with visible + announced feedback (toast lives in Main so it can sit above the dock); falls back to execCommand
  // Badge: 1080×1350 poster in the site's language. Redrawn on every keystroke / arena change (cheap: one canvas).
  badgeDraw() {
    const cv = this.bdCv; if (!cv) return;
    const g = cv.getContext('2d'); if (!g) return;
    const W = 1080, H = 1350, ctf = (this.state.arena || 'ctf') === 'ctf', blue = this.blueHex(), handle = this.bdHandle || 'your_handle';
    const SG = "'Space Grotesk', 'Helvetica Neue', Arial, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, Menlo, monospace";
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    g.fillStyle = '#060709'; g.fillRect(0, 0, W, H);
    const rg = g.createRadialGradient(W / 2, 420, 40, W / 2, 420, 760); rg.addColorStop(0, 'rgba(240,240,235,0.07)'); rg.addColorStop(1, 'rgba(6,7,9,0)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
    // frame + header
    g.strokeStyle = '#28292B'; g.lineWidth = 2; g.strokeRect(48, 48, W - 96, H - 96);
    g.fillStyle = '#999895'; g.font = '400 26px ' + MONO; g.textBaseline = 'alphabetic';
    g.textAlign = 'left'; g.fillText('CYBERFEST 2027', 96, 124);
    g.textAlign = 'right'; g.fillText(ctf ? 'ARENA 01' : 'ARENA 02', W - 96, 124);
    const hn = window.CFHunt ? window.CFHunt.count() : 0; if (hn > 0) { g.textAlign = 'center'; g.fillStyle = blue; g.font = '400 22px ' + MONO; g.fillText(hn + '/6 practice flags', W / 2, 124); g.fillStyle = '#999895'; g.font = '400 26px ' + MONO; }
    // emblem
    const em = this.bdEm || (this.bdEm = Object.assign(new Image(), { src: '/assets/emblem-480.webp' }));
    if (em.complete && em.naturalWidth) { const ew = 400, eh = ew * em.naturalHeight / em.naturalWidth; g.drawImage(em, (W - ew) / 2, 210, ew, eh); }
    else em.onload = () => this.badgeDraw();
    // statement
    g.textAlign = 'center'; g.fillStyle = '#999895'; g.font = '400 28px ' + MONO; g.fillText('GETTING READY FOR', W / 2, 520);
    g.font = '700 96px ' + SG; const t1 = 'CyberFest ', w1 = g.measureText(t1).width, w2 = g.measureText('2027').width, x0 = (W - w1 - w2) / 2;
    g.textAlign = 'left'; g.fillStyle = '#F0F0EB'; g.fillText(t1, x0, 620); g.fillStyle = blue; g.fillText('2027', x0 + w1, 620);
    // handle, sized to fit
    let fs = 150; g.font = '600 ' + fs + 'px ' + SG; while (g.measureText(handle).width > W - 360 && fs > 56) { fs -= 4; g.font = '600 ' + fs + 'px ' + SG; }
    const hw = g.measureText(handle).width, hx = (W - hw) / 2, hy = 860;
    g.fillStyle = this.bdHandle ? '#F0F0EB' : '#3A3A37';
    if (ctf) {
      // out of register: top half nudged right, bottom half left, ivory ghost outline, blue guide through the cut
      const cut = hy - fs * 0.36;
      g.save(); g.beginPath(); g.rect(0, 0, W, cut); g.clip(); g.fillText(handle, hx + fs * 0.08, hy - fs * 0.02); g.restore();
      g.save(); g.beginPath(); g.rect(0, cut, W, H); g.clip(); g.fillText(handle, hx - fs * 0.05, hy + fs * 0.015); g.restore();
      g.strokeStyle = 'rgba(240,240,235,0.3)'; g.lineWidth = 2; g.strokeText(handle, hx, hy);
      // registration ticks either side of the cut (not through the name)
      g.fillStyle = blue; g.fillRect(hx - 92, cut - 2, 56, 4); g.fillRect(hx + hw + 36, cut - 2, 56, 4);
    } else {
      g.fillText(handle, hx, hy);
      // modules built under the handle, blue keystone
      const n = Math.max(5, Math.min(9, Math.round(hw / 110))), gap = 10, mw = (hw + 40 - gap * (n - 1)) / n, my = hy + 40;
      for (let i = 0; i < n; i++) { g.fillStyle = i === Math.floor(n / 2) ? blue : 'rgba(240,240,235,' + (0.35 + ((i * 37) % 5) * 0.12).toFixed(2) + ')'; g.fillRect(hx - 20 + i * (mw + gap), my, mw, 26); }
    }
    // arena line
    g.textAlign = 'center'; g.fillStyle = '#F0F0EB'; g.font = '500 44px ' + SG;
    g.fillText(ctf ? 'Capture The Flag' : 'Hackathon', W / 2, 1010);
    g.fillStyle = '#999895'; g.font = '500 34px ' + SG; g.fillText(ctf ? 'Think. Break. Solve.' : 'Ideate. Build. Impact.', W / 2, 1066);
    // footer
    g.fillStyle = '#28292B'; g.fillRect(96, 1206, W - 192, 2);
    g.fillStyle = '#999895'; g.font = '400 24px ' + MONO; g.textAlign = 'left'; g.fillText('DDC · CBIT Hyderabad', 96, 1256);
    g.textAlign = 'right'; g.fillText('Registrations open soon', W - 96, 1256);
  }
  // TRIANGULATE: drag the venue pin (or arrow keys) to scrub a drifting reading; release springs it home and locks
  triSet(x, y) {
    const T = this.tri, dot = T.pin;
    if (dot) dot.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    if (T.h) T.h.style.transform = 'translateY(' + y.toFixed(1) + 'px)'; if (T.v) T.v.style.transform = 'translateX(' + x.toFixed(1) + 'px)';
    const B = this.triBounds(), lat = 17.392 - (y / Math.max(1, B.h)) * 0.05, lon = 78.317 + (x / Math.max(1, B.w)) * 0.05;
    if (T.lat) T.lat.textContent = lat.toFixed(3) + '° N'; if (T.lon) T.lon.textContent = lon.toFixed(3) + '° E';
    T.x = x; T.y = y;
  }
  triBounds() { const pl = this.tri.pin && this.tri.pin.closest('.cf-framed'); if (!pl) return { w: 120, h: 120 }; return { w: pl.clientWidth * 0.42, h: pl.clientHeight * 0.36 }; }
  triGrab() { const T = this.tri; cancelAnimationFrame(T.raf); T.active = true; if (T.h) T.h.style.opacity = '1'; if (T.v) T.v.style.opacity = '1'; if (T.lbl) T.lbl.textContent = 'Reading drifting…'; if (T.pin) T.pin.style.cursor = 'grabbing'; }
  triHome() {
    const T = this.tri; if (!T.active) return; T.active = false; if (T.pin) T.pin.style.cursor = 'grab';
    const x0 = T.x || 0, y0 = T.y || 0, t0 = performance.now(), dur = this.reduce ? 0 : 620;
    const done = () => {
      this.triSet(0, 0); if (T.h) T.h.style.opacity = '0'; if (T.v) T.v.style.opacity = '0';
      if (T.lbl) T.lbl.textContent = 'Locked · CBIT, Gandipet';
      const d = T.dot; if (d && d.animate && !this.reduce) d.animate([{ boxShadow: '0 0 0 10px rgba(134,190,206,0.2)' }, { boxShadow: '0 0 0 34px rgba(134,190,206,0)' }], { duration: 700, easing: 'cubic-bezier(.22,1,.36,1)' });
      clearTimeout(T.lt); T.lt = setTimeout(() => { if (T.lbl && !T.active) T.lbl.textContent = 'Telangana'; }, 2200);
    };
    if (!dur) { done(); return; }
    const step = (now) => {
      const u = Math.min(1, (now - t0) / dur), c = 1.7, e = 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); // easeOutBack
      this.triSet(x0 * (1 - e), y0 * (1 - e));
      if (u < 1) T.raf = requestAnimationFrame(step); else done();
    };
    T.raf = requestAnimationFrame(step);
  }
  // PARTING WORD: per-letter lift + fill, eased; the loop sleeps when settled
  pwTick() {
    const P = this.pw; P.raf = 0; if (!P.el) return;
    const kids = P.el.children; let busy = false, best = -1, bv = 0;
    for (let i = 0; i < kids.length; i++) { const t = P.tg[i] || 0; if (t > bv) { bv = t; best = i; } }
    for (let i = 0; i < kids.length; i++) {
      const t = P.tg[i] || 0, c = P.cur[i] || 0, n = c + (t - c) * 0.16, v = Math.abs(t - n) < 0.004 ? t : n; P.cur[i] = v; if (v !== t) busy = true;
      const el = kids[i], blue = i === best && bv > 0.55;
      el.style.transform = 'translateY(' + (-v * 0.14).toFixed(3) + 'em)';
      el.style.color = blue ? 'rgba(' + this.blueRGB() + ',' + (0.35 + v * 0.65).toFixed(3) + ')' : 'rgba(240,240,235,' + (v * 0.78).toFixed(3) + ')';
      el.style.webkitTextStroke = '1px rgba(240,240,235,' + (0.2 + v * 0.3).toFixed(3) + ')';
    }
    if (busy) P.raf = requestAnimationFrame(this.pwTick);
  }
  pwBind() {
    const P = this.pw; if (!P.el || P.bound || this.reduce) return;
    const foot = P.el.closest('footer'); if (!foot) return; P.bound = foot;
    P.move = (e) => {
      const kids = P.el.children, r = P.el.getBoundingClientRect(), reach = Math.max(90, r.width * 0.16);
      const near = 1 - Math.min(1, Math.max(0, (Math.abs(e.clientY - (r.top + r.height / 2)) - r.height * 0.5) / (r.height * 2.2)));
      for (let i = 0; i < kids.length; i++) { const q = kids[i].getBoundingClientRect(), d = Math.abs(e.clientX - (q.left + q.width / 2)); P.tg[i] = Math.max(0, 1 - d / reach) * near; }
      if (!P.raf) P.raf = requestAnimationFrame(this.pwTick);
    };
    // a touch ends right after the tap, so keep the letters lit for a moment before they settle back
    P.leave = (e) => { clearTimeout(P.lt); const go = () => { P.tg = []; if (!P.raf) P.raf = requestAnimationFrame(this.pwTick); }; if (e && e.pointerType === 'touch') P.lt = setTimeout(go, 1100); else go(); };
    foot.addEventListener('pointermove', P.move, { passive: true });
    foot.addEventListener('pointerdown', P.move, { passive: true });
    foot.addEventListener('pointerleave', P.leave, { passive: true });
    foot.addEventListener('pointercancel', P.leave, { passive: true });
    if (window.IntersectionObserver) {
      P.io = new IntersectionObserver((en) => { if (!en[0].isIntersecting || P.cued) return; P.cued = true; P.io.disconnect();
        const kids = P.el.children; for (let i = 0; i < kids.length; i++) P.tg[i] = Math.max(0, 1 - Math.abs(i - 5) / 2.2);
        if (!P.raf) P.raf = requestAnimationFrame(this.pwTick); clearTimeout(P.lt); P.lt = setTimeout(() => P.leave(), 1300); }, { threshold: 0.9 });
      P.io.observe(P.el);
    }
  }
  toast(msg, ok) { try { window.dispatchEvent(new CustomEvent('cf-toast', { detail: { msg: msg, ok: ok !== false } })); } catch (e) {} }
  copyText(text, label) {
    const done = () => this.toast('Copied ' + label + ' · ' + text, true);
    const fallback = () => {
      let ok = false;
      try { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); document.body.removeChild(t); } catch (e) { ok = false; }
      if (ok) done(); else this.toast('Couldn’t copy automatically. ' + text + ' — select it and copy manually.', false);
    };
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext !== false) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  // Hyderabad local time for the footer clock (updates only the text node, once a second)
  tickClock() {
    if (!this.root) return;
    const els = this.root.querySelectorAll('[data-cf-clock]'); if (!els.length) return;
    let t = '';
    try { t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date()); } catch (e) { t = new Date().toTimeString().slice(0, 8); }
    const v = 'HYDERABAD, IN · ' + t + ' IST';
    els.forEach((el) => { if (el.textContent !== v) el.textContent = v; });
  }

  setupNet() {
    const N = [
      [0.52, 0.5, 'flag'], [0.2, 0.24, 'cat'], [0.55, 0.1, 'cat'], [0.86, 0.3, 'cat'], [0.82, 0.76, 'cat'], [0.46, 0.9, 'cat'], [0.13, 0.66, 'cat'],
      [0.34, 0.15, 's'], [0.71, 0.17, 's'], [0.95, 0.53, 's'], [0.67, 0.63, 's'], [0.63, 0.88, 's'], [0.27, 0.83, 's'], [0.05, 0.43, 's'], [0.35, 0.4, 's'], [0.7, 0.4, 's'], [0.31, 0.62, 's']
    ];
    let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    this.nodes = N.map((n, i) => {
      const dx = n[0] - 0.5, dy = n[1] - 0.5, d = Math.hypot(dx, dy) || 0.3, a = Math.atan2(dy, dx) + (rnd() - 0.5) * 1.2;
      return { x: n[0], y: n[1], k: n[2], a: i === 0 ? 0.42 : 0.04 + rnd() * 0.36, sx: Math.cos(a) * (80 + d * 160), sy: Math.sin(a) * (80 + d * 160), dep: 0.3 + rnd() * 0.7, ph: rnd() * 6.28, label: n[2] === 'cat' ? '0' + i : '' };
    });
    this.edges = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [1, 2], [3, 4], [5, 6], [2, 3], [7, 1], [7, 2], [8, 2], [8, 3], [9, 3], [9, 4], [10, 4], [10, 0], [11, 5], [11, 4], [12, 6], [12, 5], [13, 6], [13, 1], [14, 1], [14, 0], [15, 3], [15, 0], [16, 6], [16, 0]];
  }
  sizeNet() {
    const cv = this.netCv, el = this.netEl; if (!cv || !el) return;
    const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return;
    const dpr = Math.min(this.low() ? 1 : 1.5, window.devicePixelRatio || 1);
    if (this.netW === w && this.netH === h && this.netDpr === dpr) return;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); this.netDpr = dpr; this.netW = w; this.netH = h;
  }
  netSay(t, ms) { clearTimeout(this.netLT); this.setState({ nl: t }); this.netLT = setTimeout(() => this.setState({ nl: '' }), ms || 3200); }
  netProbe(i) {
    const PATH = [13, 1, 14, 0], nn = String(i).padStart(2, '0'), H = window.CFHunt; let t, long = false;
    if (i === PATH[this.netSeq]) {
      this.netSeq++;
      if (this.netSeq === PATH.length) { this.netSeq = 0; long = true; t = 'node 00 · ' + (H ? H.flag('net') : 'open'); if (H) H.capture('net'); } else t = 'node ' + nn + ' · open';
    } else { this.netSeq = i === PATH[0] ? 1 : 0; t = i === 0 ? 'node 00 · refused, no route' : this.netSeq ? 'node ' + nn + ' · open' : 'node ' + nn + ' · closed'; }
    this.netFlash = i; clearTimeout(this.netFT); this.netFT = setTimeout(() => { this.netFlash = -1; this.kickNet(); }, 900); this.kickNet();
    this.netSay(t, long ? 7000 : 3200);
  }
  kickNet() { if (!this.netRaf) this.netRaf = requestAnimationFrame(this.netLoop); }
  netLoop(now) {
    this.netRaf = 0;
    if (this.low()) { this.netSkip = !this.netSkip; if (this.netSkip) { this.netRaf = requestAnimationFrame(this.netLoop); return; } }
    const tx = this.netPtr ? (this.netPtr.x / (this.netPtr.w || 1)) * 2 - 1 : 0, ty = this.netPtr ? (this.netPtr.y / (this.netPtr.h || 1)) * 2 - 1 : 0;
    this.netP.x += (tx - this.netP.x) * 0.1; this.netP.y += (ty - this.netP.y) * 0.1;
    this.drawNet();
    const moving = Math.abs(tx - this.netP.x) > 0.002 || Math.abs(ty - this.netP.y) > 0.002;
    const animating = this.netVis && !this.reduce && (this.hoverCapable || this.netE < 1);
    if (animating || moving) this.netRaf = requestAnimationFrame(this.netLoop);
  }
  drawNet() {
    const cv = this.netCv; if (!cv || !cv.getContext || !this.netW) return;
    const ctx = cv.getContext('2d'), W = this.netW, H = this.netH, dpr = this.netDpr || 1, e = this.netE;
    const t = this.reduce || !this.hoverCapable ? 0 : performance.now() / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const sc = Math.min(1, W / 480);
    const P = this.netPts = this.nodes.map((n) => {
      let v = this.c01((e - n.a) / 0.3); v = 1 - Math.pow(1 - v, 3);
      return { x: n.x * W * 0.86 + W * 0.07 + n.sx * sc * (1 - v) + this.netP.x * n.dep * 12 + Math.sin(t * 0.6 + n.ph) * 1.6, y: n.y * H * 0.86 + H * 0.07 + n.sy * sc * (1 - v) + this.netP.y * n.dep * 10 + Math.cos(t * 0.5 + n.ph) * 1.6, v: v };
    });
    let hot = this.netHover;
    if (!hot && this.netPtr) {
      let best = 64;
      P.forEach((p, i) => { const d = Math.hypot(p.x - this.netPtr.x, p.y - this.netPtr.y); if (d < best && this.nodes[i].k === 'cat') { best = d; hot = i; } });
    }
    // the flag is captured as the CTF title is decoded (reverses when scrolling back)
    // each letter lock of the CTF heading traces one hop of a path to the flag: 13 → 01 → 14 → flag
    const cg = this.ctfG == null ? 1 : this.ctfG, cq = this.c01((cg - 0.83) * 6), cap = cq * cq * (3 - 2 * cq);
    const PATH = [13, 1, 14, 0], hop = [0, 1, 2].map((i) => { const q = this.c01((cg - (0.425 + i * 0.135)) * 5); return 1 - Math.pow(1 - q, 3); });
    ctx.lineWidth = 1;
    this.edges.forEach((ed) => {
      const a = P[ed[0]], b = P[ed[1]], f = this.c01((Math.min(a.v, b.v) - 0.3) / 0.7); if (f <= 0) return;
      const isHot = hot && (ed[0] === hot || ed[1] === hot);
      ctx.strokeStyle = isHot ? 'rgba(' + this.blueRGB() + ',0.95)' : (ed[0] === 0 && cap > 0 ? 'rgba(240,240,235,' + (0.1 + 0.1 * f + 0.25 * cap).toFixed(3) + ')' : 'rgba(240,240,235,' + (0.1 + 0.1 * f).toFixed(3) + ')');
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f); ctx.stroke();
    });
    const BL = this.blueRGB(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgb(' + BL + ')';
    hop.forEach((h, i) => {
      const a = P[PATH[i]], b = P[PATH[i + 1]], f = h * this.c01((Math.min(a.v, b.v) - 0.3) / 0.7); if (f <= 0.001) return;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f); ctx.stroke();
    });
    ctx.lineWidth = 1;
    const onPath = (i) => { const k = PATH.indexOf(i); return k < 0 ? 0 : k === 0 ? this.c01(hop[0] * 4) : hop[k - 1] > 0.98 ? 1 : 0; };
    ctx.font = "11px 'IBM Plex Mono', monospace";
    P.forEach((p, i) => {
      const n = this.nodes[i]; if (p.v <= 0.01) return;
      ctx.globalAlpha = p.v;
      if (n.k === 'flag') {
        ctx.strokeStyle = 'rgba(240,240,235,' + (0.35 - 0.1 * cap).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, 18 + 4 * cap, 0, 6.283); ctx.stroke();
        if (cap > 0.02 && cap < 0.98) { ctx.strokeStyle = 'rgba(' + this.blueRGB() + ',' + (0.9 * (1 - cap)).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, 18 + 30 * cap, 0, 6.283); ctx.stroke(); }
        ctx.fillStyle = cap > 0.02 ? 'rgba(' + this.blueRGB() + ',' + (0.35 + 0.65 * cap).toFixed(3) + ')' : '#999895'; ctx.beginPath(); ctx.arc(p.x, p.y, 6 + 3 * cap, 0, 6.283); ctx.fill(); if (cap > 0.5) { ctx.fillStyle = '#F0F0EB'; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2 * cap, 0, 6.283); ctx.fill(); } ctx.fillStyle = cap > 0.5 ? '#F0F0EB' : '#999895';
        ctx.textAlign = 'center'; ctx.fillText('FLAG', p.x, p.y + 36);
      } else if (n.k === 'cat') {
        const isHot = hot === i || this.netFlash === i || onPath(i) > 0.5, BC = 'rgb(' + this.blueRGB() + ')';
        ctx.fillStyle = isHot ? BC : '#060709'; ctx.strokeStyle = isHot ? BC : 'rgba(240,240,235,0.85)';
        ctx.beginPath(); ctx.arc(p.x, p.y, isHot ? 6.5 : 5, 0, 6.283); ctx.fill(); ctx.stroke();
        ctx.fillStyle = isHot ? '#F0F0EB' : '#999895'; ctx.textAlign = 'left'; ctx.fillText(n.label, p.x + 11, p.y - 9);
      } else {
        const on = onPath(i) || (this.netFlash === i ? 1 : 0); ctx.fillStyle = on ? 'rgb(' + this.blueRGB() + ')' : 'rgba(240,240,235,0.55)'; const hs = 2 + on; ctx.fillRect(p.x - hs, p.y - hs, hs * 2, hs * 2);
      }
      ctx.globalAlpha = 1;
    });
  }

  componentDidMount() {
    const themeMap = document.querySelector('#hackathon-themes .cf-theme-stops');
    if (themeMap && window.IntersectionObserver && !this.reduce) {
      themeMap.dataset.motion = 'waiting';
      this.themeObserver = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        themeMap.dataset.motion = 'playing';
        this.themeObserver.disconnect();
      }, { rootMargin: '-15% 0px -30% 0px', threshold: 0 });
      this.themeObserver.observe(themeMap);
    }
    this.onHunt = () => { this.setState({ hv: (this.state.hv || 0) + 1 }); this.badgeDraw(); }; window.addEventListener('cf-hunt', this.onHunt);
    this.collect();
    if (this.root && window.ResizeObserver) { this.ro = new ResizeObserver(this.measure); this.ro.observe(this.root); }
    if (this.anim() && !this.reduce) {
      let el = this.root && this.root.parentElement;
      while (el && el !== document.body && el !== document.documentElement) {
        if (/(auto|scroll)/.test(window.getComputedStyle(el).overflowY)) break;
        el = el.parentElement;
      }
      this.sp = el && el !== document.body && el !== document.documentElement ? el : window;
      this.sp.addEventListener('scroll', this.onScroll, { passive: true });
      this.live = true;
      // keyboard focus reveals its block at once (and every block around it)
      this.onFocusIn = (ev) => {
        let hit = false;
        this.blocks.forEach((el, i) => {
          if (!el.contains(ev.target)) return;
          hit = true; (this.latch || (this.latch = []))[i] = true;
          const T = this.tg[i] || (this.tg[i] = {}), C = this.cur[i] || (this.cur[i] = {});
          ['e', 'g', 't'].forEach((k) => { if (k === 'e' || T[k] !== undefined) { T[k] = 1; C[k] = 1; el['__' + k] = '1.000'; el.style.setProperty('--' + k, '1'); } });
        });
        if (hit) this.onScroll();
      };
      this.root.addEventListener('focusin', this.onFocusIn);
    }
    this.measure();
    this.clockT = setInterval(() => this.tickClock(), 1000); this.tickClock();
    this.onArenaEv = (ev) => { const a = ev && ev.detail && ev.detail.arena; if (a === 'ctf' || a === 'hack') this.setState({ arena: a }); };
    window.addEventListener('cf-arena', this.onArenaEv);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.glyphs = {}; this.dirty = true; this.onScroll(); this.drawNet(); this.partSetup(); this.badgeDraw(); });
  }
  componentDidUpdate(prevProps) {
    this.collect(); this.dirty = true;
    this.badgeDraw();
    if (prevProps && prevProps.low !== this.props.low) { this.netW = 0; this.sizeNet(); this.drawNet(); this.partSetup(); }
    if (prevProps && prevProps.blue !== this.props.blue) { this.ctfDrawn = this.hkDrawn = null; this.drawParts(); }
    if (this.live) this.onScroll();
  }
  componentWillUnmount() {
    if (this.themeObserver) this.themeObserver.disconnect();
    window.removeEventListener('cf-arena', this.onArenaEv);
    window.removeEventListener('cf-hunt', this.onHunt); clearTimeout(this.netLT); clearTimeout(this.netFT);
    if (this.sp) this.sp.removeEventListener('scroll', this.onScroll);
    if (this.onFocusIn && this.root) this.root.removeEventListener('focusin', this.onFocusIn);
    const P = this.pw; if (P && P.bound) { P.bound.removeEventListener('pointermove', P.move); P.bound.removeEventListener('pointerdown', P.move); P.bound.removeEventListener('pointerleave', P.leave); P.bound.removeEventListener('pointercancel', P.leave); cancelAnimationFrame(P.raf); clearTimeout(P.lt); }
    if (this.tri) { cancelAnimationFrame(this.tri.raf); clearTimeout(this.tri.lt); }
    if (this.triIO) this.triIO.disconnect(); if (this.pw && this.pw.io) this.pw.io.disconnect();
    cancelAnimationFrame(this.raf); cancelAnimationFrame(this.netRaf); cancelAnimationFrame(this.smRaf);
    if (this.ro) this.ro.disconnect();
    clearInterval(this.clockT);
  }
  collect() {
    const nb = this.root ? Array.prototype.slice.call(this.root.querySelectorAll('[data-sp]')) : [];
    const same = this.blocks && nb.length === this.blocks.length && nb.every((el, i) => el === this.blocks[i]);
    if (!same) { this.blocks = nb; this.tg = []; this.cur = []; this.ctfIdx = nb.findIndex((el) => el.id === 'ctf-h'); this.hackIdx = nb.findIndex((el) => el.id === 'hack-h'); this.hackSec = this.root ? this.root.querySelector('#hackathon') : null; }
    this.dirty = true;
  }
  onScroll() { if (this.pending) return; this.pending = true; this.raf = requestAnimationFrame(this.frame); }
  view() {
    const sp = this.sp; let vt = 0, vh = window.innerHeight || 820, scale = 1;
    if (sp && sp !== window) { const r = sp.getBoundingClientRect(); vh = sp.clientHeight || vh; scale = r.height / (sp.offsetHeight || r.height || 1) || 1; vt = r.top; }
    return { vt: vt, vh: vh, scale: scale };
  }
  recache(v) {
    const rt = this.root.getBoundingClientRect().top;
    this.offs = this.blocks.map((el, i) => {
      const b = el.getBoundingClientRect(), m = el.getAttribute('data-sp') || 'e', c = this.cur && this.cur[i];
      // measure without the exit lift currently applied to the block
      const lift = c && c.x ? c.x * 40 : 0;
      return [(b.top - rt) / v.scale + lift, b.height / v.scale, m.charAt(0), m.indexOf('x') > 0, m];
    });
    this.blocks.forEach((el, i) => { if (this.offs[i][2] === 't') { const hv = Math.round(this.offs[i][1]) + 'px'; if (el.__h !== hv) { el.__h = hv; el.style.setProperty('--h', hv); } } });
    if (this.netEl) { const b = this.netEl.getBoundingClientRect(); this.netOff = [(b.top - rt) / v.scale, b.height / v.scale]; }
    this.dirty = false;
  }
  // scroll sets targets; smooth() eases every block toward them so motion settles with inertia
  frame() {
    this.pending = false;
    if (!this.live || !this.root) return;
    const v = this.view(), vh = v.vh;
    if (this.dirty || !this.offs || this.offs.length !== this.blocks.length) this.recache(v);
    const rootTop = (this.root.getBoundingClientRect().top - v.vt) / v.scale;
    // at the very end of the page the last blocks can never climb high enough to finish their reveal
    const win = !this.sp || this.sp === window, scEl = win ? document.documentElement : this.sp;
    const atEnd = (win ? window.scrollY : this.sp.scrollTop) + vh >= scEl.scrollHeight - 4;
    const L = this.latch || (this.latch = []);
    if (this.vhSet !== vh) { this.vhSet = vh; this.root.style.setProperty('--vh', vh + 'px'); this.root.style.setProperty('--pinf', '1.9'); this.dirty = true; }
    for (let i = 0; i < this.blocks.length; i++) {
      const o = this.offs[i], top = rootTop + o[0], h = o[1], mode = o[2];
      const T = this.tg[i] || (this.tg[i] = {});
      if (mode === 'p') { T.p = this.c01(-top / Math.max(1, h - vh)); continue; }
      // headline progress: gc (CTF) completes with the heading at 22% of the viewport, gh (Hackathon) at 18%
      if (mode === 'g') { const gm = o[4]; const nar = this.state.bp === 'xs' || this.state.bp === 's'; T.g = gm === 'gc' ? this.c01((vh - top) / (vh * (nar ? 0.56 : 0.6))) : gm === 'gh' ? this.c01((vh * 0.98 - top) / (vh * (nar ? 0.5 : 0.6))) : this.c01((vh * 0.98 - top) / (vh * 0.62)); continue; }
      if (mode === 's') { const ein = this.c01((vh - top) / (vh * 0.75)), out = this.c01((vh * 0.45 - (top + h)) / (vh * 0.45)); T.k = Math.max(1 - ein, out); continue; }
      // reveals latch: once a block has fully arrived it stays readable until it drops back below the screen,
      // so text parked low on a phone (or focused by keyboard) is never left half-faded
      let e = this.c01((vh * 0.92 - top) / (vh * 0.45));
      if (atEnd && top < vh) e = 1;
      if (L[i]) { if (top > vh) L[i] = false; else e = 1; } else if (e >= 1) L[i] = true;
      T.e = e;
      if (mode === 't') T.t = this.c01((vh * 0.55 - top) / Math.max(1, h));
      if (o[3]) T.x = this.c01(-top / (vh * 0.6));
    }
    if (this.netOff) {
      const nt = rootTop + this.netOff[0];
      this.netE = this.c01((vh * 0.92 - nt) / (vh * 0.55));
      const vis = nt < vh && nt + this.netOff[1] > 0;
      if (vis && (!this.netVis || this.netE < 1)) this.kickNet();
      this.netVis = vis;
    }
    if (!this.smRaf) this.smRaf = requestAnimationFrame(this.smooth);
  }
  smooth(now) {
    this.smRaf = 0;
    const dt = Math.min(0.05, Math.max(0.001, ((now - (this.smLast || now)) / 1000) || 0.016)); this.smLast = now;
    const k = 1 - Math.pow(1 - 0.15, dt * 60);
    let busy = false;
    for (let i = 0; i < this.blocks.length; i++) {
      const T = this.tg[i]; if (!T) continue;
      const C = this.cur[i] || (this.cur[i] = {}), el = this.blocks[i];
      for (const key in T) {
        const tv = T[key]; let c = C[key];
        if (c === undefined) c = tv;
        else {
          let st = (tv - c) * k;
          // headlines are speed-limited (≥1.5 s forward, ≥0.9 s back) so a quick scroll still shows the whole sequence
          if (key === 'g') st = Math.max(-dt / 0.9, Math.min(dt / 1.5, st));
          c += st; if (Math.abs(tv - c) < 0.0015) c = tv; else busy = true;
        }
        C[key] = c;
        const sv = c.toFixed(3), pk = '__' + key;
        if (el[pk] !== sv) { el[pk] = sv; el.style.setProperty('--' + key, sv); }
      }
    }
    const ci = this.ctfIdx, cc = ci >= 0 && this.cur[ci] ? this.cur[ci].g : undefined;
    if (cc !== undefined && cc !== this.ctfG) { this.ctfG = cc; this.kickNet(); }
    // the Hackathon heading's progress is shared with the stage below it (pre-pin drift of the modules)
    const hi = this.hackIdx, hc = hi >= 0 && this.cur[hi] ? this.cur[hi].g : undefined;
    if (hc !== undefined) this.hackG = hc;
    this.drawParts();
    if (hc !== undefined && this.hackSec) { const hv = hc.toFixed(3); if (this.hackSec.__hg !== hv) { this.hackSec.__hg = hv; this.hackSec.style.setProperty('--hg', hv); } }
    if (busy) this.smRaf = requestAnimationFrame(this.smooth); else this.smLast = 0;
  }

  huntHas(i) { try { return !!(window.CFHunt && window.CFHunt.has(['web', 'crypto', 'net', 'rev', 'forensics', 'osint'][i])); } catch (e) { return false; } }
  renderVals() {
    const st = this.state, bp = st.bp, xs = bp === 'xs', s = bp === 's', m = bp === 'm', l = bp === 'l';
    const gut = Number(this.props.gutter) || 0, dock = this.props.dock === true || this.props.dock === 'true';
    const catNames = ['Web security', 'Cryptography', 'Network security', 'Reverse engineering', 'Digital forensics', 'OSINT'];
    const cats = catNames.map((label, i) => ({
      n: '0' + (i + 1), label: label, d: (0.08 + i * 0.05).toFixed(2), enter: this.catEnter[i],
      color: st.hc === i + 1 ? '#F0F0EB' : '#F0F0EB', numColor: st.hc === i + 1 ? '#F0F0EB' : '#999895',
      dot: this.huntHas(i) ? 'var(--blue)' : 'transparent', state: this.huntHas(i) ? 'practice flag captured' : 'practice flag not yet found'
    }));
    const sess = [
      ['A', 'Panel Discussion', 'Expert panel in the Assembly Hall on Day 1, 11:15 AM – 1:00 PM, with audience Q&A. Separate ₹500 fee, limited to 100 attendees. Topic and panelists to be announced.'],
      ['B', 'Workshops', 'Hands-on sessions on Day 1, 11:15 AM – 1:00 PM. No registration needed. Topics and facilitators to be announced.'],
      ['C', 'Judging', 'Hackathon projects are evaluated by a judging panel. Panel members and criteria for 2027 to be announced.']
    ];
    const sessions = sess.map((x, i) => {
      const on = st.sh === x[0];
      return { k: x[0], title: x[1], text: x[2], enter: this.sessEnter[i], bg: on ? 'rgba(6,7,9,0.045)' : 'rgba(6,7,9,0)', x: on ? 14 : 0, textColor: on ? '#060709' : '#3A3A37', pillBg: on ? 'var(--blue-ink)' : 'transparent', pillColor: on ? '#F0F0EB' : '#060709' };
    });
    // Organising committee and contacts. Names, roles and numbers come only from confirmed sources:
    // the DDC President's brief (Koushik Ram Reddy, Dr. Ramu Kuchipudi and his number) and the CyberFest 2026 site
    // (faculty coordinators and Ms. P. Kiranmaie's number). Nothing here is inferred.
    const big = l || m;
    const cm = { cols: l ? '220px minmax(0, 1fr)' : 'minmax(0, 1fr)', row: xs || s ? 'minmax(0, 1fr)' : 'minmax(0, 1.1fr) minmax(0, 1fr)', labelPad: l ? 22 : 0 };
    const grp = (label, note, people, prev) => ({ label: label, note: note, noteDisp: note ? 'block' : 'none', labelColor: prev ? '#999895' : '#F0F0EB',
      size: prev ? 'clamp(20px, 1.9cqi, 24px)' : 'clamp(24px, 2.6cqi, 34px)', nameColor: prev ? '#C2C1BC' : '#F0F0EB', pad: prev ? 18 : 24,
      people: people.map((pp) => ({ name: pp[0], role: pp[1] })) });
    const committee = [
      grp('Faculty', '', [['Dr. Ramu Kuchipudi', 'Faculty contact'], ['Ms. P. Kiranmaie', 'Faculty Coordinator'], ['Ms. Kavitha Agarwal', 'Faculty Coordinator']], false),
      grp('Digital Defence Club', '', [['Koushik Ram Reddy', 'President, Digital Defence Club (DDC)'], ['Khyathi Mallula', 'Vice President, Digital Defence Club (DDC)']], false),
    ];
    const C = [
      ['Ms. P. Kiranmaie', 'Faculty Coordinator', '+91 90323 15262'],
      ['Ms. Kavitha Agarwal', 'Faculty Coordinator', '+91 97043 05615'],
      ['Dr. Ramu Kuchipudi', 'Faculty contact', '+91 99599 83801'],
      ['Koushik Ram Reddy', 'President, Digital Defence Club (DDC)', '+91 63048 54034'],
      ['Khyathi Mallula', 'Vice President, Digital Defence Club (DDC)', '+91 97048 72072']
    ];
    const contacts = C.map((c, i) => ({ n: '0' + (i + 1), name: c[0], role: c[1], phone: c[2], has: !!c[2], tbc: !c[2], href: c[2] ? 'tel:' + c[2].replace(/\s+/g, '') : '',
      aria: c[2] ? c[2] + ', call ' + c[0] + ', ' + c[1] : '', d: (big ? (i % 2) * 0.08 : 0).toFixed(2) }));
    contacts.forEach((c) => { c.copy = this.copyFns[c.phone] || (this.copyFns[c.phone] = () => this.copyText(c.phone, c.name + "'s number")); });
    const FQ = [
      ['When is CyberFest 2027?', 'CyberFest 2027 takes place on 29–30 January 2027. See the Schedule section for the programme.'],
      ['How do I register?', 'Open registration from the Register section. Choose CTF or Hackathon and have your team details ready. Slots are limited, so register early. Workshops do not need registration. The panel discussion has a separate ₹500 fee and 100 seats.'],
      ['Who can take part?', 'CyberFest brings students from across the country to one campus. Eligibility and team rules will be published with registration.'],
      ['What can I take part in?', 'Two competitions, Capture The Flag and the Hackathon, with an expert panel discussion and workshops planned alongside them. CTF teams have 1–3 members and Hackathon teams have 3–5. See the Hackathon section for its eight themes. Each competition has a ₹1,00,000 prize pool. Formats are still to be announced.'],
      ['Where will it take place?', 'At Chaitanya Bharathi Institute of Technology (CBIT), Gandipet, Hyderabad, Telangana 500075. Halls and labs for each track will be announced.'],
      ['Can my organisation partner with CyberFest?', 'Yes. Partnership opportunities for 2027 are open; write to ccc@cbit.ac.in with “CyberFest 2027 partnership” in the subject.']
    ];
    const FL = [['Follow DDC on Instagram', 'https://www.instagram.com/ddc_cbit/'], ['Email ccc@cbit.ac.in', 'mailto:ccc@cbit.ac.in?subject=CyberFest%202027%20%E2%80%94%20registration%20question'], null, null, ['Open in Google Maps', 'https://www.google.com/maps/search/?api=1&query=Chaitanya+Bharathi+Institute+of+Technology+Hyderabad'], ['Write about a partnership', 'mailto:ccc@cbit.ac.in?subject=CyberFest%202027%20partnership']];
    const faqs = FQ.map((f, i) => { const o = !!(st.faq && st.faq[i]), L = FL[i]; return { link: L ? L[0] : '', href: L ? L[1] : '#', target: L && /^https/.test(L[1]) ? '_blank' : '_self', linkDisp: L ? 'inline-flex' : 'none', tab: o ? 0 : -1, q: f[0], a: f[1], bid: 'faq-q' + i, pid: 'faq-a' + i, open: o ? 'true' : 'false', vis: o ? 'visible' : 'hidden', rows: o ? '1fr' : '0fr', rot: o ? 45 : 0, d: (0.05 + i * 0.05).toFixed(2), toggle: this.faqT[i] }; });
    const footContacts = contacts.filter((c) => c.has).map((c) => ({ name: c.name, phone: c.phone, href: c.href, aria: c.aria }));
    const ct = { cols: big ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' };
    const low = this.low(), part = this.partOn();
    const blue = this.blueHex(), blueRgb = this.blueRGB();
    // CTF timeline (shared with drawNet): letter i locks over [kd, kd + 0.2], then fills over [fd, fd + 1/6]
    const OFF = { C: [0.34, -0.08], T: [-0.3, 0.26], F: [0.24, -0.38] };
    const ctfLetters = 'CTF'.split('').map((ch, i) => ({
      ch: ch, d: (i * 0.05).toFixed(2), fd: (0.56 + i * 0.135).toFixed(3), kd1: (0.4 + i * 0.135 + 0.025).toFixed(3), so: OFF[ch][1] > 0 ? 'right' : 'left', mr: i < 2 ? '-0.07em' : '0',
      bands: [0, 1].map((j) => ({ ch: ch, kd: (0.4 + i * 0.135 + j * 0.025).toFixed(3), top: j ? '0.42' : '0', bot: j ? '-0.3' : '0.375', dx: low ? '0' : OFF[ch][j].toFixed(2), dy: low ? '0' : (j ? 0.035 : -0.035).toFixed(3), lift: (-0.04 * i - 0.02 * j).toFixed(2) }))
    }));
    const DY = [0.55, 0.15, 0.42, 0.08, 0.6, 0.25, 0.5, 0.05, 0.35];
    // Hackathon timeline: arrive (u) → square up (v) → build the glyph (r) → settle into the baseline (c)
    const MX = [-0.12, 0.08, -0.05, 0.14, -0.1, 0.06, -0.14, 0.1, -0.04], MY = [0.1, -0.16, 0.06, -0.08, 0.18, -0.12, 0.04, -0.18, 0.12], ROT = [-18, 24, -12, 30, -22, 16, -28, 20, -14];
    const hackLetters = 'HACKATHON'.split('').map((ch, i) => ({ ch: ch, d: (0.02 + i * 0.03).toFixed(3), vd: (0.28 + i * 0.03).toFixed(3), rd: (0.38 + i * 0.03).toFixed(3), cd: (0.64 + i * 0.02).toFixed(3), dx: '0', dy: '0', mx: low ? '0' : MX[i].toFixed(2), my: low ? '0' : MY[i].toFixed(2), rot: low ? '0' : String(ROT[i]), mr: i < 8 ? '-0.035em' : '0', lift: (i % 2 ? -0.05 : 0).toFixed(2) }));
    // Hackathon stage modules: slot rect in % of the stage (gap is x 21.6–78.4, y 52–86), idea offset (cqw), lock order
    const GX = 13.6, CW = 18.2, GY = 36, RH = 50 / 3;
    const MODS = [ // [col, row, colspan, rowspan, ideaX%, ideaY%, rot, lock order, base, lit, blue]
      [0, 0, 2, 1, 16, 11, -14, 5, 0.1, 0.78, 0], [2, 0, 1, 1, 52, 4, 22, 7, 0.3, 0.7, 1], [3, 0, 1, 1, 86, 13, -18, 6, 0.1, 0.62, 0],
      [0, 1, 1, 2, 30, 22, 12, 0, 0.1, 0.72, 0], [1, 1, 2, 1, 66, 24, -8, 4, 0.1, 0.66, 0], [3, 1, 1, 2, 90, 27, 26, 3, 0.1, 0.8, 0],
      [1, 2, 1, 1, 9, 27, -24, 1, 0.1, 0.84, 0], [2, 2, 1, 1, 42, 15, 16, 2, 0.1, 0.58, 0]
    ];
    const hkMods = MODS.map((m) => {
      const x = GX + m[0] * CW, y = GY + m[1] * RH, w = m[2] * CW, h = m[3] * RH, cx = x + w / 2, cy = y + h / 2;
      return { x: (x + 0.45).toFixed(2), y: (y + 0.7).toFixed(2), w: (w - 0.9).toFixed(2), h: (h - 1.4).toFixed(2),
        dx: (m[4] - cx).toFixed(2), dy: ((m[5] - cy) * (2 / 3)).toFixed(2), r: String(m[6]), s: (0.3 + m[7] * 0.035).toFixed(3),
        lx: ((cx - GX) / (100 - 2 * GX) * 0.82).toFixed(3), base: m[8], lit: m[9], rgb: m[10] ? 'var(--blue-rgb)' : '240,240,235' };
    });
    const evRows = [
      ['Event', 'CyberFest 2027', 1], ['Format', 'National-level cybersecurity conclave', 1], ['Organiser', 'Digital Defence Club (DDC), CBIT', 1],
      ['Venue', 'Chaitanya Bharathi Institute of Technology, Hyderabad', 1], ['Competitions', 'Capture\u00a0The\u00a0Flag ·\u00a0Hackathon', 1],
      ['Dates', '29–30 January 2027', 1], ['Duration', 'To be announced', 0], ['Registration', 'Opens soon — details to be announced', 0],
      ['Eligibility', 'To be announced', 0], ['Prize pool', '₹2,00,000 across both competitions', 1]
    ].filter((r) => r[2]).map((r, i, arr) => ({ k: r[0], v: r[1], status: 'confirmed', color: '#F0F0EB', dot: 'rgba(var(--blue-rgb), clamp(0, (var(--e, 1) - 0.7) * 4, 1))', border: i === arr.length - 1 ? '0' : '1px solid rgba(240,240,235,0.08)' }));
    // the five open facts, same labels and status as before, as chips (Registration keeps its "opens soon")
    const evTba = [['Duration', ''], ['Registration', 'opens soon'], ['Eligibility', '']]
      .map((c, i) => ({ k: c[0], note: c[1], d: (0.34 + i * 0.05).toFixed(2), ad: (i * 0.4).toFixed(1) }));
    const dd = l ? 28 : m ? 26 : s ? 22 : 21, lh = dd * 1.2;
    const stacked = xs;
    const dotC = stacked ? 22 + 10 : 22 + lh / 2;
    const ev = {
      grid: l ? 'minmax(260px, 0.85fr) minmax(0, 2fr)' : 'minmax(0, 1fr)', gap: l ? '0 clamp(48px, 6cqi, 104px)' : '40px 0',
      h2: l ? 'clamp(44px, 5cqi, 72px)' : 'clamp(44px, 6.4cqi, 96px)', stick: l ? 'sticky' : 'static', top: l ? '112px' : 'auto', indent: xs ? 30 : 36,
      cols: stacked ? 'minmax(0, 1fr)' : (l || m ? '150px minmax(0, 1fr)' : '118px minmax(0, 1fr)'),
      dd: dd, dtPad: stacked ? 0 : ((lh - 20) / 2).toFixed(1), dotTop: (dotC - 4.5).toFixed(1),
      chip: xs ? 15 : 16, dashUp: Math.round(stacked ? 22 + 20 + 4 + lh + 22 - dotC : dotC), lineT: dotC.toFixed(1), lineB: (stacked ? 22 + 20 + 4 + lh + 22 - dotC : dotC).toFixed(1)
    };
    // tagline: pulled up one viewport under the essentials panel when the scroll driver runs (uncover); pu = progress at
    // which the panel has fully lifted off. Static boards and reduced motion: normal flow, final state.
    const pull = this.anim() && !this.reduce, small = xs || s;
    const gate = { pull: pull ? 'calc(var(--vh, 820px) * -1)' : '0', h: pull ? 'calc(var(--vh, 820px) * 2.75)' : 'auto', pu: pull ? '0.571' : '0',
      padT: small ? 84 : 104, padB: small ? (dock ? 104 : 56) : 72, fs: small ? 'clamp(36px, 12.6cqi, 64px)' : 'clamp(56px, 10cqi, 148px)',
      gap: small ? 'clamp(48px, 16cqi, 96px)' : 'clamp(40px, 6cqi, 96px)', lg: small ? 14 : 20, guide: low ? 'none' : 'block' };
    return {
      setRoot: this.setRoot, setNet: this.setNet, setNetCanvas: this.setNetCanvas,
      netMove: this.netMove, netLeave: this.netLeave, netOff: this.netOff, netHint: this.hoverCapable ? 'block' : 'none',
      gut: gut, footPad: 36 + (dock ? 84 : 0),
      ab: { cols: l ? 'minmax(160px, 1fr) minmax(0, 3fr)' : 'minmax(0, 1fr)', feather: l ? 'block' : 'none', body: xs ? 17 : 19 },
      ev: ev, evRows: evRows, evTba: evTba, gate: gate,
      hk: { padT: xs || s ? 76 : 96, padB: dock ? 92 : 64, gap: xs || s ? '24px' : '40px clamp(24px, 6cqi, 104px)', phPad: xs ? 10 : 14, ph: xs ? '26px' : s ? '30px' : 'clamp(28px, 3.2cqi, 44px)', desc: xs ? 'none' : 'block', gapPx: xs ? 10 : 24, gapShrink: xs ? 7 : 18, maxW: 660, sc: xs ? 0.45 : s ? 0.6 : m ? 0.8 : 1 },
      ss: { head: xs || s ? 'minmax(0, 1fr)' : 'minmax(160px, 1fr) minmax(0, 3fr)', labelPad: xs || s ? 0 : 14, row: xs || s ? 'minmax(0, 1fr)' : (m ? '40px minmax(0, 1fr) minmax(0, 1.4fr) auto' : 'minmax(120px, 1fr) minmax(0, 1.6fr) minmax(0, 1.6fr) auto'), keyDisp: xs || s ? 'none' : 'block', pillAlign: xs || s ? 'start' : 'end', prof: xs ? 'repeat(2, minmax(0, 1fr))' : s ? 'repeat(3, minmax(0, 1fr))' : 'repeat(5, minmax(0, 1fr))' },
      sch: { indent: xs ? 28 : s ? 40 : 56, cols: xs ? '78px minmax(0, 1fr) 36px' : '130px minmax(0, 1fr) 36px', gap: xs ? 12 : 20, title: xs ? 19 : s ? 22 : 26, detailPad: xs ? 0 : 150 },
      vn: { cols: l ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)', plateH: xs ? 360 : 440 },
      pt: { head: l || m ? 'minmax(0, 3fr) minmax(0, 2fr)' : 'minmax(0, 1fr)', tier: xs || s ? 'minmax(0, 1fr)' : '200px minmax(0, 1fr)' },
      rg: { gap: xs ? 26 : 34, f: xs ? 50 : s ? 70 : 108, f2: xs ? 40 : s ? 55 : 76 },
      ft: { cols: l ? 'minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1.2fr)' : m ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)', links: 'repeat(2, minmax(0, 1fr))' },
      cats: cats, sessions: sessions, sessOff: this.sessOff,
      blue: blue, blueRgb: blueRgb, blueInk: this.blueInk(),
      xFrame: this.xon('frames') ? 'block' : 'none', xStmt: this.xon('statement') ? 'block' : 'none', xClock: this.xon('clock') ? 'inline' : 'none',
      faqs: faqs, copyMail: this.copyMail,
      committee: committee, contacts: contacts, footContacts: footContacts, cm: cm, ct: ct,
      scheduleCompact: xs || s, scheduleLayoutChange: this.scheduleLayoutChange, hkMods: hkMods,
      tri: this.triRefs, pw: { setEl: this.pwSetEl, letters: 'CYBERFEST'.split('') },
      bd: (() => {
        const ctf = (st.arena || 'ctf') === 'ctf';
        const A = (k, label, on) => ({ label: label, on: on ? 'true' : 'false', tab: on ? 0 : -1, pick: this.bdPick[k], bg: on ? '#F0F0EB' : 'transparent', color: on ? '#060709' : '#C2C1BC' });
        return { setIn: this.bdSetIn, setCv: this.bdSetCv, input: this.bdInput, key: this.bdKey, save: this.bdSave, share: this.bdShare,
          canShare: typeof navigator !== 'undefined' && !!navigator.share && !!navigator.canShare,
          arenas: [A('ctf', 'Capture The Flag', ctf), A('hack', 'Hackathon', !ctf)],
          alt: 'Badge preview: getting ready for CyberFest 2027, ' + (ctf ? 'Capture The Flag' : 'Hackathon') + ' arena' };
      })(),
      wu: (() => {
        const w = st.wu || {}, solved = w.st === 'solved' || (!w.again && !!window.CFHunt && window.CFHunt.has('crypto')), n = w.hints || 0;
        const H = ['The two = signs at the end are padding. That points to one very common way of encoding text.', "It is Base64. Paste it into any Base64 decoder, or type atob('…') in your browser console."];
        return { open: !solved, solved: solved, flag: window.CFHunt ? window.CFHunt.flag('crypto') : '', submit: this.wuSubmit, setIn: this.wuSetIn, setDone: this.wuSetDone, hint: this.wuHint, reset: this.wuReset,
          msg: w.msg || '', msgColor: w.st === 'wrong' ? '#E8B4A0' : '#999895', border: w.st === 'wrong' ? 'rgba(232,180,160,0.7)' : 'rgba(240,240,235,0.3)',
          hints: H.slice(0, n).map((t, i) => ({ n: 'Hint ' + (i + 1), t: t })), moreHints: n < 2, hintLabel: n ? 'Another hint' : 'Need a hint?' };
      })(), hackLetters: hackLetters, ctfLetters: ctfLetters,
      ctfProbe: st.probe ? 1 : 0, ctfProbeOn: this.probeOn, ctfProbeOff: this.probeOff, ctfGuide: low ? 'none' : 'block', hkMod: 'none', hkRule: 'none', hkLine: 'none', partDisp: part ? 'block' : 'none', ctfStroke: part ? '0' : '0.8',
      setCtfCv: this.setCtfCv, setHkCv: this.setHkCv,
      netClick: this.netClick, netKeyProbe: this.netKeyProbe, netKey: this.netKey, netFocusOn: this.netFocusOn, netFocusOff: this.netFocusOff,
      netLabel: st.nl || 'NET · 17 NODES · 1 FLAG', netSr: st.nl || '', netBtnStyle: st.nf ? 'left: auto; right: 8px; top: 8px; width: auto; height: auto; margin: 0; clip: auto; padding: 10px 16px; border: 1px solid #F0F0EB; border-radius: 999px; background: #060709; color: #F0F0EB; font-size: 14px; z-index: 2' : 'z-index: 0',
      hunt: (() => { const H = window.CFHunt, n = H ? H.count() : 0; return { line: n >= 6 ? 'All six practice flags found. They were never part of the 2027 competition.' : 'Six practice flags are hidden in this page, one for each focus area' + (n ? ' (' + n + ' found)' : '') + '. Practice only, not part of the 2027 competition.', btn: n ? 'Open the flag board' : 'See how it works', open: () => { if (H) H.open(); } }; })(),
      ctaOn: this.ctaOn, ctaOff: this.ctaOff, cta: { bg: st.cta ? 'var(--blue)' : '#F0F0EB', color: '#060709', x: st.cta ? 5 : 0 }
    };
  }
}
