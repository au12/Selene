/* Selene web simulator — UI shell. Uses SeleneAstro, SeleneGMW15, SeleneFaces, SeleneModule, SeleneGlyphs. */
(function () {
  'use strict';
  const A = window.SeleneAstro, G = window.SeleneGMW15, F = window.SeleneFaces, MOD = window.SeleneModule;
  const $ = (s, r = document) => r.querySelector(s);
  const DAY = 86400000, HOUR = 3600000, MIN = 60000;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('selene.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('selene.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  // ------------------------------------------------------------------ simulated clock
  const sim = { real0: performance.now(), sim0: Date.now(), speed: 1 };
  const nowSim = () => sim.sim0 + (performance.now() - sim.real0) * sim.speed;
  function rebase(simMs, speed) { sim.sim0 = simMs; sim.real0 = performance.now(); if (speed !== undefined) sim.speed = speed; }

  // ------------------------------------------------------------------ sound (WebAudio, piezo-like)
  const snd = {
    ctx: null, out: null, on: store.get('sound', true), vol: store.get('vol', 0.35), loops: {},
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      this.out = this.ctx.createGain(); this.out.gain.value = this.vol * 0.22;
      this.out.connect(lp); lp.connect(this.ctx.destination);
    },
    setVol(v) { this.vol = v; if (this.out) this.out.gain.value = v * 0.22; },
    tone(at, dur, f = 4096) {
      if (!this.on || !this.ctx) return;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(1, at + 0.003); g.gain.setValueAtTime(1, at + dur - 0.004); g.gain.linearRampToValueAtTime(0, at + dur);
      o.connect(g); g.connect(this.out); o.start(at); o.stop(at + dur + 0.01);
    },
    t() { return this.ctx ? this.ctx.currentTime + 0.01 : 0; },
    key() { this.tone(this.t(), 0.045); },
    chime() { const t = this.t(); this.tone(t, 0.09); this.tone(t + 0.16, 0.09); },
    burst() { const t = this.t(); for (let i = 0; i < 4; i++) this.tone(t + i * 0.125, 0.065); },
    loop(name, fn, every) { this.stop(name); fn(); this.loops[name] = setInterval(fn, every); },
    stop(name) { clearInterval(this.loops[name]); delete this.loops[name]; },
  };

  // ------------------------------------------------------------------ module
  const mod = new MOD.Module(store.get('settings', null), {
    real: () => performance.now(),
    save: (s) => store.set('settings', s),
    emit: (e) => {
      if (e === 'key') snd.key();
      else if (e === 'chime') snd.chime();
      else if (e === 'alarm-start') snd.loop('alarm', () => snd.burst(), 1000);
      else if (e === 'alarm-stop') snd.stop('alarm');
      else if (e === 'test-start') snd.loop('test', () => snd.burst(), 1000);
      else if (e === 'test-stop') snd.stop('test');
      else if (e === 'light') lightOn();
      else if (e === 'snooze') snd.key();
    },
  });

  // ------------------------------------------------------------------ device bodies
  const FACES = [
    { id: 'arc', label: 'Arc', sub: 'wristwatch' },
    { id: 'desk', label: 'Desk', sub: 'alarm clock' },
    { id: 'noir', label: 'Noir', sub: 'night clock' },
  ];
  const BTN = { B: 'SET', C: 'MODE', D: 'REV', A: 'FWD', L: 'LIGHT', P: '12/24' };
  const KEYS = { B: 'B', C: 'C', D: 'D', A: 'A', L: 'L', P: 'P' };

  // ------------------------------------------------------------------ device rendering
  // A device is five stacked SVG layers that share one viewBox and sit at different depths, so tilting it
  // gives real parallax: body (case, strap, pushers) · dial (printed face, seen through the dome) ·
  // segments (the live LCD) · glass (bezel lip and crystal rim) · reflections.
  const n1 = (n) => (+n).toFixed(1);
  const pol = (cx, cy, r, deg) => [cx + r * Math.cos(deg * Math.PI / 180), cy + r * Math.sin(deg * Math.PI / 180)];
  const arcD = (cx, cy, r, a0, a1) => { const p = pol(cx, cy, r, a0), q = pol(cx, cy, r, a1); return `M${n1(p[0])} ${n1(p[1])}A${n1(r)} ${n1(r)} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${n1(q[0])} ${n1(q[1])}`; };
  /** Ring sector between two radii (closed path). */
  const sectorD = (cx, cy, r0, r1, a0, a1) => { const p = pol(cx, cy, r0, a1); return `${arcD(cx, cy, r1, a0, a1)}L${n1(p[0])} ${n1(p[1])}${arcD(cx, cy, r0, a1, a0).replace('M', 'L')}Z`; };
  /** Clip that cuts the crystal aperture out of a body layer: the dial is a separate, deeper layer seen through it. */
  const holeClip = (cx, cy, r) => `<clipPath id="bodyHole"><path clip-rule="evenodd" d="M-600 -600H1600V2400H-600ZM${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z"/></clipPath>`;
  const svgOpen = (cls, vb, extra = '') => `<svg class="L ${cls}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" ${extra}>`;

  // Displacement map for the domed crystal: flat in the middle (the LCD stays put) and bending the print
  // outward more and more toward the rim, the way a dome stretches whatever sits under its edge.
  // Not on WebKit (Safari, and every browser on iOS): its feDisplacementMap runs the picture through a linear→sRGB
  // conversion whatever color-interpolation-filters says, so dark tones come out 4-5x too bright (faint LCD ghosts
  // turn into solid shapes). Undoing that inside the filter loses those faint tones to 8-bit rounding, so it's skipped.
  const lensCache = {};
  function lensMap(r0) {
    if (lensCache[r0]) return lensCache[r0];
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), im = g.createImageData(N, N), d = im.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N * 1000 - 500, y = (j + 0.5) / N * 1000 - 500, r = Math.hypot(x, y) || 1;
      const t = Math.min(1, Math.max(0, (r - r0) / (500 - r0))), m = -t * t, o = (j * N + i) * 4;
      d[o] = Math.round(128 + 127 * m * x / r); d[o + 1] = Math.round(128 + 127 * m * y / r); d[o + 2] = 128; d[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    return (lensCache[r0] = c.toDataURL());
  }
  const LENS = { arc: { r0: 404, k: 21 }, desk: { r0: 450, k: 16 }, noir: { r0: 420, k: 18 } };
  // The map reaches the filter as a data: image. Only switch the lens on once such an image is known to load here,
  // because a map that fails to load would shift the whole dial instead of bending its rim.
  let lensOk = false;
  const webkitOnly = /AppleWebKit\//.test(navigator.userAgent) && !/(Chrome|Chromium|Edg|OPR)\//.test(navigator.userAgent);
  if (!webkitOnly) { const im = new Image(); im.onload = () => { lensOk = im.naturalWidth === 256; if (lensOk) $('#device').classList.add('lens'); }; im.src = lensMap(LENS.arc.r0); }

  function dialLayers(vb, face, cx, cy, Rf) {
    const pal = face.palette, s = Rf / 500, L = LENS[face.id];
    const tf = `transform="translate(${cx - Rf} ${cy - Rf}) scale(${s})"`;
    const clip = (id) => `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${Rf}"/></clipPath>`;
    const print = face.svg.replace(/data-s="/g, 'data-g="');
    // with display openings, the dial is drawn twice: what shows through the openings (deep) and the dial face with
    // the openings cut out (a little higher), so the displays sit recessed under the dial and shift as it tilts
    const win = face.windows ? `<clipPath id="winIn"><path d="${face.windows.join('')}"/></clipPath>` +
      `<filter id="winSh" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="4"/></filter><clipPath id="winOut"><path clip-rule="evenodd" d="M-200 -200H1200V1200H-200Z${face.windows.join('')}"/></clipPath>` : '';
    // segments outside the display openings (Desk's seconds ring) are drawn above the dial, not under it
    const by = { lcd: '', mg: '', st: '' }, top = { lcd: '', mg: '', st: '' };
    for (const q of face.segs) (q.top && face.windows ? top : by)[q.cls] += `<path class="s" data-s="${q.id}" d="${q.d}"/>`;
    const topSvg = top.lcd + top.mg + top.st ? `${svgOpen('segtop', vb, 'aria-hidden="true"')}<defs>${clip('segTopClip')}</defs>
<g clip-path="url(#segTopClip)"><g ${tf} class="dyn"><g class="lcdl">${top.lcd}</g><g class="mgl">${top.mg}</g><g class="stl">${top.st}</g></g></g></svg>` : '';
    return `${svgOpen(face.windows ? 'dialwin' : 'dial', vb, 'aria-hidden="true"')}<defs>${clip('dialClip')}
${win}<filter id="dome" filterUnits="userSpaceOnUse" x="0" y="0" width="1000" height="1000" color-interpolation-filters="sRGB"><feImage href="${lensMap(L.r0)}" x="0" y="0" width="1000" height="1000" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${2 * L.k}" xChannelSelector="R" yChannelSelector="G"/></filter></defs>
<circle cx="${cx}" cy="${cy}" r="${Rf + 30}" fill="#020203"/>
<g clip-path="url(#dialClip)"><g ${tf}><g class="print">${print}</g>${win ? `<path clip-rule="evenodd" fill-rule="evenodd" d="M-200 -200H1200V1200H-200Z${face.windows.join('')}" fill="#070708"/>` : ''}</g></g></svg>
${win ? `${svgOpen('dial', vb, 'aria-hidden="true"')}<defs>${clip('faceClip')}</defs>
<g clip-path="url(#faceClip)"><g ${tf}><g class="print" clip-path="url(#winOut)">${print}</g>
<g clip-path="url(#winIn)"><path d="${face.windows.join('')}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="10" filter="url(#winSh)"/></g></g></g></svg>` : ''}
${svgOpen('segs', vb, 'aria-hidden="true"')}<defs>${clip('segClip')}
<filter id="lcdShadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="2.2" dy="2.8" stdDeviation="1.3" flood-color="${pal.shadow}" flood-opacity="1"/></filter>
<filter id="mgGlow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceGraphic" stdDeviation="4.5" result="b"/><feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 .9 0 0 0  0 0 .6 0 0  0 0 0 .55 0" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="stGlow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur in="SourceGraphic" stdDeviation="3" result="b"/><feColorMatrix in="b" type="matrix" values="${pal.negative ? '1 0 0 0 0  0 .8 0 0 0  0 0 .5 0 0' : '.7 0 0 0 0  0 .85 0 0 0  0 0 1 0 0'}  0 0 0 .75 0" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<g clip-path="url(#segClip)"><g ${tf} class="dyn"><g class="lcdl">${by.lcd}</g><g class="mgl">${by.mg}</g><g class="stl">${by.st}</g></g></g></svg>${topSvg}`;
  }

  /** Bezel lip, the shadow it throws on the dial, and the edge of the domed crystal. Ra = aperture radius. */
  function glassLayer(vb, cx, cy, Ra, o) {
    return `${svgOpen('glass', vb, 'aria-hidden="true"')}<defs>
<filter id="gb3" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="gb7" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
<linearGradient id="lipG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.lip[0]}"/><stop offset=".42" stop-color="${o.lip[1]}"/><stop offset=".6" stop-color="${o.lip[1]}"/><stop offset="1" stop-color="${o.lip[2]}"/></linearGradient>
<linearGradient id="rimG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${o.rim}"/><stop offset=".36" stop-color="#fff" stop-opacity="0"/><stop offset=".64" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="${o.rim * 0.45}"/></linearGradient>
<radialGradient id="wallG" gradientUnits="userSpaceOnUse" cx="${cx + 9}" cy="${cy + 13}" r="${Ra + 16}"><stop offset=".86" stop-color="#000" stop-opacity="0"/><stop offset=".95" stop-color="#000" stop-opacity="${o.wall * 0.45}"/><stop offset="1" stop-color="#000" stop-opacity="${o.wall}"/></radialGradient>
<radialGradient id="hazeG" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${Ra}"><stop offset="0" stop-color="#d8dde6" stop-opacity="${(0.025 * o.spec).toFixed(3)}"/><stop offset=".7" stop-color="#d8dde6" stop-opacity="${(0.04 * o.spec).toFixed(3)}"/><stop offset="1" stop-color="#d8dde6" stop-opacity="${(0.1 * o.spec).toFixed(3)}"/></radialGradient>
<radialGradient id="tintG" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${Ra}"><stop offset=".55" stop-color="#9fc0ee" stop-opacity="0"/><stop offset=".84" stop-color="#9fc0ee" stop-opacity="${o.tint}"/><stop offset=".94" stop-color="#05070a" stop-opacity="${o.edge * 0.5}"/><stop offset="1" stop-color="#000" stop-opacity="${o.edge}"/></radialGradient>
</defs>
<circle cx="${cx}" cy="${cy}" r="${Ra + 1}" fill="url(#wallG)"/>
<g class="domeonly"><circle cx="${cx}" cy="${cy}" r="${Ra}" fill="url(#tintG)"/><circle cx="${cx}" cy="${cy}" r="${Ra}" fill="url(#hazeG)"/>
<circle cx="${cx}" cy="${cy}" r="${Ra - 11}" fill="none" stroke="url(#rimG)" stroke-width="1.2" opacity=".45"/></g>
<circle cx="${cx}" cy="${cy}" r="${Ra + 8}" fill="none" stroke="url(#lipG)" stroke-width="16"/>
<circle cx="${cx}" cy="${cy}" r="${Ra + 16}" fill="none" stroke="#000" stroke-opacity=".85" stroke-width="2"/>
<circle cx="${cx}" cy="${cy}" r="${Ra}" fill="none" stroke="#000" stroke-opacity=".9" stroke-width="3"/>
<circle cx="${cx}" cy="${cy}" r="${Ra - 4}" fill="none" stroke="url(#rimG)" stroke-width="2.4"/>
</svg>`;
  }
  // ---- the domed crystal as a convex mirror ----
  // A light in direction l reflects off the dome where the surface normal bisects l and the view direction v; seen
  // head-on, that point sits at Rs·n_xy (Rs = sphere radius = Ra / sin α, α = slope at the rim). So a room light far
  // off to the side lands squeezed into a thin crescent along the rim, and as the watch turns toward it, it slides in
  // and fattens into a bright bean. Lights are fixed in the room; turning the device moves both l and v in its frame,
  // so the reflections are recomputed every frame from the tilt rather than slid around as a picture.
  const DOME_SLOPE = 34 * Math.PI / 180;
  const v3 = { add: (a, b) => a.map((x, i) => x + b[i]), mul: (a, k) => a.map((x) => x * k), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    norm: (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); },
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] };
  // room directions: x right, y down, z toward the viewer; polar from the view axis, azimuth clockwise from 3 o'clock
  const dirAt = (polar, az) => { const p = polar * Math.PI / 180, z = az * Math.PI / 180; return [Math.sin(p) * Math.cos(z), Math.sin(p) * Math.sin(z), Math.cos(p)]; };
  /** The room's lights, as outlines of directions. A rectangle: centre c, unit width axis u (in the room), half-sizes
   *  in radians; a disc: centre c and angular radius. Each comes back as a closed ring of directions. */
  function rectDirs(c, u, hu, hv, N = 18) { // a rounded rectangle (superellipse), sampled 4N times around
    const U = v3.norm(v3.add(u, v3.mul(c, -v3.dot(u, c)))), V = v3.cross(c, U), out = [], e = 2 / 5;
    for (let i = 0; i < 4 * N; i++) {
      const t = i / (4 * N) * 2 * Math.PI, co = Math.cos(t), si = Math.sin(t);
      const a = hu * Math.sign(co) * Math.abs(co) ** e, b = hv * Math.sign(si) * Math.abs(si) ** e;
      out.push(v3.norm(v3.add(c, v3.add(v3.mul(U, a), v3.mul(V, b)))));
    }
    return out;
  }
  function discDirs(c, r, N = 40) {
    const U = v3.norm(v3.cross(c, [0, 0, 1])), V = v3.cross(c, U), t = Math.tan(r * Math.PI / 180), out = [];
    for (let i = 0; i < N; i++) { const a = i / N * 2 * Math.PI; out.push(v3.norm(v3.add(c, v3.add(v3.mul(U, t * Math.cos(a)), v3.mul(V, t * Math.sin(a)))))); }
    return out;
  }
  // a dim room (like the photo): a big ceiling panel up and a little to the left, a bare bulb up to the right, and a
  // thin strip light off to the left that throws a narrow streak across the face when the watch turns toward it
  const ROOM = [
    { id: 'panel', dirs: rectDirs(dirAt(73, 262), [1, 0, 0], 0.55, 0.12, 24), a: 0.82 },
    { id: 'bulb', c: dirAt(64, 318), dirs: discDirs(dirAt(64, 318), 4.6), a: 0.94 },
    { id: 'tube', dirs: rectDirs(dirAt(52, 186), [1, 0, 0], 0.014, 0.5, 20), a: 0.3 },
  ];
  /** Directions from the room into the frame of a device turned rotateY(ay) rotateX(ax) (CSS order), i.e. Rᵀ·w. */
  function toDevice(w, ay, ax) {
    const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
    const a = [cy * w[0] - sy * w[2], w[1], sy * w[0] + cy * w[2]];
    return [a[0], cx * a[1] + sx * a[2], -sx * a[1] + cx * a[2]];
  }
  function reflectD(dirs, view, ay, ax, cx, cy, k) {
    let d = '';
    for (let i = 0; i < dirs.length; i++) {
      const n = v3.norm(v3.add(toDevice(dirs[i], ay, ax), view));
      d += `${i ? 'L' : 'M'}${(cx + k * n[0]).toFixed(1)} ${(cy + k * n[1]).toFixed(1)}`;
    }
    return d + 'Z';
  }
  /** Redraw the reflections for a tilt (degrees about y and x, as applied to the device). Only path data and one
   *  gradient centre change, and the layer is no bigger than the crystal, so a redraw is cheap. */
  function updateSpec(root, ydeg, xdeg) {
    const svg = root.querySelector('svg.spec');
    if (!svg) return;
    const cx = +svg.dataset.cx, cy = +svg.dataset.cy, k = +svg.dataset.ra / Math.sin(DOME_SLOPE);
    const ay = ydeg * Math.PI / 180, ax = xdeg * Math.PI / 180, view = toDevice([0, 0, 1], ay, ax);
    if (!svg._els) svg._els = { scr: svg.querySelector('.scrG'), l: ROOM.map((L) => svg.querySelector(`[data-l="${L.id}"]`)) };
    ROOM.forEach((L, i) => { const el = svg._els.l[i]; if (el) el.setAttribute('d', reflectD(L.dirs, view, ay, ax, cx, cy, k)); });
    // the scratches catch the light around the bulb's reflection
    const n = v3.norm(v3.add(toDevice(ROOM[1].c, ay, ax), view)), g = svg._els.scr;
    if (g) { g.setAttribute('cx', (cx + k * n[0]).toFixed(1)); g.setAttribute('cy', (cy + k * n[1]).toFixed(1)); }
  }
  // fine hairline scratches in the crystal: almost invisible, they light up around a reflection the way wear on a
  // real crystal does (seeded, so every visit shows the same watch)
  function scratchD(cx, cy, Ra, n, seed) {
    let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    let d = '';
    for (let i = 0; i < n; i++) {
      const r = Ra * 0.95 * Math.sqrt(rnd()), t = rnd() * 2 * Math.PI, x = cx + r * Math.cos(t), y = cy + r * Math.sin(t);
      const ang = (rnd() < 0.7 ? -32 + (rnd() - 0.5) * 34 : rnd() * 180) * Math.PI / 180, len = 14 + rnd() * rnd() * 150, bow = (rnd() - 0.5) * len * 0.25;
      const dx = Math.cos(ang) * len / 2, dy = Math.sin(ang) * len / 2;
      d += `M${n1(x - dx)} ${n1(y - dy)}Q${n1(x - dy * bow / len * 2)} ${n1(y + dx * bow / len * 2)} ${n1(x + dx)} ${n1(y + dy)}`;
    }
    return d;
  }
  /** Reflections in the dome: a layer just the size of the crystal, clipped to it, with no filters or masks (a phone
   *  repaints it every frame while tilting). Strength falls off toward the middle through the fill gradient; the
   *  glow round each light is a wide faint stroke. k scales the overall strength. */
  function specLayer(vb, cx, cy, Ra, k) {
    const kk = (x) => +Math.min(1, x * k).toFixed(3), [vx, vy, vw, vh] = vb.split(' ').map(Number), pc = (v, w) => (v / w * 100).toFixed(4);
    const shapes = ROOM.map((L) => `<path data-l="${L.id}" fill="url(#fres${L.id})" stroke="#fff" stroke-opacity="${kk(L.a * 0.12)}" stroke-width="7" stroke-linejoin="round"/>`).join('');
    const grads = ROOM.map((L) => `<radialGradient id="fres${L.id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${Ra}"><stop offset="0" stop-color="#fff" stop-opacity="${kk(L.a * 0.62)}"/><stop offset=".55" stop-color="#fff" stop-opacity="${kk(L.a * 0.8)}"/><stop offset=".85" stop-color="#fff" stop-opacity="${kk(L.a)}"/></radialGradient>`).join('');
    return `<svg class="L spec" viewBox="${cx - Ra} ${cy - Ra} ${2 * Ra} ${2 * Ra}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-cx="${cx}" data-cy="${cy}" data-ra="${Ra}" style="left:${pc(cx - Ra - vx, vw)}%;top:${pc(cy - Ra - vy, vh)}%;width:${pc(2 * Ra, vw)}%;height:${pc(2 * Ra, vh)}%"><defs>
<clipPath id="xtal"><circle cx="${cx}" cy="${cy}" r="${Ra - 2}"/></clipPath>${grads}
<radialGradient id="scrG" class="scrG" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy - Ra}" r="${Ra * 0.42}"><stop offset="0" stop-color="#fff" stop-opacity="${kk(0.6)}"/><stop offset=".5" stop-color="#fff" stop-opacity="${kk(0.24)}"/><stop offset="1" stop-color="#fff" stop-opacity="${kk(0.09)}"/></radialGradient>
</defs>
<g clip-path="url(#xtal)">
<path d="${scratchD(cx, cy, Ra, 70, 7)}" fill="none" stroke="url(#scrG)" stroke-width=".8" stroke-linecap="round"/>
${shapes}
</g></svg>`;
  }

  // Shrouds are broad, low lobes on the case (about a quarter of the case radius wide, standing 17.5 proud of it), drawn
  // over the pusher stem; the pusher's tip shows past the lobe by `tip` (6 normally, 1.5 when recessed).
  function pusher(btn, ang, cx, cy, R, tip = 6) {
    const x = cx + R, GE = 17.5, cx0 = x + GE + tip - 32; // cap runs 32 long and ends at x + GE + tip
    let knurl = '';
    for (let i = 0; i < 4; i++) knurl += `M${cx0 + 6 + i * 5} ${cy - 13}v26`;
    return `<g data-btn="${btn}" transform="rotate(${ang} ${cx} ${cy})" style="--px:-6px;--py:0px" role="button" aria-label="${BTN[btn]}">
<rect x="${x + 4}" y="${cy - 18}" width="${GE}" height="36" rx="5" fill="#010102"/>
<g class="cap"><rect x="${cx0}" y="${cy - 15}" width="32" height="30" rx="6" fill="url(#steelV)"/>
<path d="${knurl}" stroke="#000" stroke-opacity=".28" stroke-width="1.6"/>
<rect x="${cx0 + 26}" y="${cy - 15}" width="6" height="30" rx="3" fill="#fff" opacity=".32"/></g>
<rect x="${x - 46}" y="${cy - 55}" width="${GE + 46}" height="110" rx="30" fill="url(#guardG)"/>
<rect x="${x - 46}" y="${cy - 55}" width="${GE + 46}" height="110" rx="30" fill="none" stroke="#fff" stroke-opacity=".06" stroke-width="2"/>
<rect x="${x + GE - 4}" y="${cy - 19}" width="5" height="38" rx="2.5" fill="#000" opacity=".85"/>
<rect x="${x - 30}" y="${cy - 58}" width="${GE + 60}" height="116" fill="transparent"/></g>`;
  }


  // ---- band and lugs, after the original watch (measured off a photo; units are the drawing's, case radius 440) ----
  const BAND_Z = 44; // px the band sits behind the case; matches .device .band in app.css
  // Each strap, from the lug outward: a narrow tab, a wide dimpled pad, a joint, a second pad, a joint, the flat
  // strap. hw: half-width at the lug end and the far end; dx: dimple offset from the centre line. Joints are a
  // shadowed channel, a rounded rib and a thin groove, in that order down the picture on both straps (light from above).
  const STRAP = [
    { k: 'tab', len: 16, hw: [160, 160] },
    { k: 'pad', len: 142, hw: [240, 236], dx: 157 },
    { k: 'joint', len: 63 },
    { k: 'pad', len: 136, hw: [224, 222], dx: 146 },
    { k: 'joint', len: 63 },
    { k: 'flat', len: 560, hw: [213, 213] }, // enough to reach the edge of a tall window; kept short for the GPU
  ];
  const LUG = { tip: 312, base: 452 }; // top lug: outer edge (at the band's depth), and where it meets the case (z 0)

  // a concave dimple lit from the upper left: shadowed upper-left wall, lit lower-right wall, a light outer rim
  const dimpleSvg = (x, y) => `<circle cx="${x}" cy="${y}" r="14.5" fill="none" stroke="url(#dimRim)" stroke-width="2.2"/><circle cx="${x}" cy="${y}" r="13" fill="url(#dimG)"/>
<circle cx="${x + 1.2}" cy="${y + 1.2}" r="6.5" fill="#0b0c0e"/><path d="M${x + 3} ${y + 10.3}A10.8 10.8 0 0 0 ${x + 10.3} ${y + 3}" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="1.6" stroke-linecap="round"/>`;

  /** One strap. edge: y of the lug's outer edge; dir: -1 runs up, +1 runs down; holes: [distance, kind] on the flat part.
   *  Returns [art, through-hole mask shapes]. */
  function strapSvg(cx, edge, dir, holes) {
    let y = edge, out = '', mask = '';
    const els = STRAP.map((e) => { const a = y; y += dir * e.len; return { ...e, y0: Math.min(a, y), y1: Math.max(a, y) }; });
    els.forEach((e, i) => { if (e.k === 'joint') e.hw = [Math.min(els[i - 1].hw[1], els[i + 1].hw[0])]; });
    const X = (v) => +(cx + v).toFixed(1), line = (x0, x1, yy, o, w) => `<path d="M${X(x0)} ${yy}H${X(x1)}" stroke="#fff" stroke-opacity="${o}" stroke-width="${w}"/>`;
    for (const e of els) {
      const n = e.hw.length - 1, top = dir < 0 ? e.hw[n] : e.hw[0], bot = dir < 0 ? e.hw[0] : e.hw[n], y0 = e.y0, y1 = e.y1;
      if (e.k === 'tab') {
        // the tab runs on under the lug; beside it, between the pad and the lug, is the shadowed recess under the lug
        const a = dir < 0 ? y0 : y0 - 18, b = dir < 0 ? y1 + 18 : y1, wide = els[1].hw[0] - 2;
        out += `<rect x="${X(-wide)}" y="${y0}" width="${2 * wide}" height="${e.len}" fill="#050506"/>
<rect x="${X(-top)}" y="${a}" width="${2 * top}" height="${b - a}" fill="url(#tabG)"/><rect x="${X(-top)}" y="${a}" width="${2 * top}" height="${b - a}" fill="url(#bandSide)"/>`;
        if (dir > 0) out += `<rect x="${X(-top)}" y="${edge}" width="${2 * top}" height="6" fill="#000" fill-opacity=".45"/>`;
      } else if (e.k === 'pad') {
        const r = 7, d = `M${X(-top + r)} ${y0}H${X(top - r)}Q${X(top)} ${y0} ${X(top)} ${y0 + r}L${X(bot)} ${y1 - r}Q${X(bot)} ${y1} ${X(bot - r)} ${y1}H${X(-bot + r)}Q${X(-bot)} ${y1} ${X(-bot)} ${y1 - r}L${X(-top)} ${y0 + r}Q${X(-top)} ${y0} ${X(-top + r)} ${y0}Z`;
        out += `<path d="${d}" fill="url(#padG)"/><path d="${d}" fill="url(#padSheen)"/><path d="${d}" fill="url(#bandSide)"/>${line(-top + 8, top - 8, y0 + 1.6, 0.16, 1.5)}
<path d="${d}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="1.2"/>${dimpleSvg(X(-e.dx), (y0 + y1) / 2)}${dimpleSvg(X(e.dx), (y0 + y1) / 2)}`;
      } else if (e.k === 'joint') {
        const w = e.hw[0];
        out += `<rect x="${X(-w + 6)}" y="${y0}" width="${2 * w - 12}" height="27.5" fill="url(#chanG)"/>
<rect x="${X(-w + 1)}" y="${y0 + 27}" width="${2 * w - 2}" height="22" rx="9" fill="url(#ribG)"/><rect x="${X(-w + 1)}" y="${y0 + 27}" width="${2 * w - 2}" height="22" rx="9" fill="url(#bandSide)"/>
${line(-w + 10, w - 10, y0 + 31.5, 0.2, 1.5)}<rect x="${X(-w + 5)}" y="${y0 + 48.5}" width="${2 * w - 10}" height="${y1 - y0 - 48.5}" fill="#060607"/>`;
      } else { // flat strap: a slightly convex surface, with a soft sheen and the holes
        const w = e.hw[0];
        out += `<rect x="${X(-w)}" y="${y0}" width="${2 * w}" height="${y1 - y0}" rx="8" fill="url(#flatG)"/><rect x="${X(-w)}" y="${y0}" width="${2 * w}" height="${y1 - y0}" rx="8" fill="url(#bandSide)"/>
<rect x="${X(-w)}" y="${y0}" width="${2 * w}" height="${y1 - y0}" rx="8" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="1.2"/>`;
        if (dir > 0) out += line(-w + 8, w - 8, y0 + 1.6, 0.11, 1.4);
        for (const [dist, kind] of holes) {
          const hy = edge + dir * dist, rx = kind === 'oval' ? 50 : 19, ry = kind === 'oval' ? 28 : 19;
          for (const hx of kind === 'oval' ? [0] : [-119, 119]) {
            mask += `<ellipse cx="${X(hx)}" cy="${hy}" rx="${rx}" ry="${ry}" fill="#000"/>`;
            out += `<ellipse cx="${X(hx)}" cy="${hy}" rx="${rx + 2}" ry="${ry + 2}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="3"/>
<path d="M${X(hx - rx * 0.82)} ${hy + ry * 0.62}A${rx + 2} ${ry + 2} 0 0 0 ${X(hx + rx * 0.82)} ${hy + ry * 0.62}" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="1.8" stroke-linecap="round"/>`;
          }
        }
      }
    }
    return [out, mask];
  }

  function bandLayer(vb, cx, cy) {
    const [t, tm] = strapSvg(cx, LUG.tip, -1, [[671, 'round']]);
    const [b, bm] = strapSvg(cx, 2 * cy - LUG.tip, 1, [[679, 'round'], [763, 'oval'], [923, 'oval']]);
    const reach = STRAP.reduce((n, e) => n + e.len, 0) + 4, my = LUG.tip - reach, mh = 2 * cy - 2 * LUG.tip + 2 * reach;
    return `${svgOpen('band', vb, 'aria-hidden="true"')}<defs>
<filter id="bandSoft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="24"/></filter>
<linearGradient id="padG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2d32"/><stop offset=".055" stop-color="#1d1e22"/><stop offset=".3" stop-color="#18191d"/><stop offset=".86" stop-color="#121316"/><stop offset=".94" stop-color="#0c0d0f"/><stop offset="1" stop-color="#060607"/></linearGradient>
<radialGradient id="padSheen" cx=".3" cy=".25" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".035"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<linearGradient id="dimG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#030304"/><stop offset=".55" stop-color="#0d0e10"/><stop offset="1" stop-color="#2a2c31"/></linearGradient>
<linearGradient id="dimRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".5" stop-color="#fff" stop-opacity=".02"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
<linearGradient id="bandSide" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".6"/><stop offset=".011" stop-color="#fff" stop-opacity=".17"/><stop offset=".032" stop-color="#fff" stop-opacity="0"/><stop offset=".968" stop-color="#fff" stop-opacity="0"/><stop offset=".989" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>
<linearGradient id="chanG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#030304"/><stop offset=".7" stop-color="#070708"/><stop offset="1" stop-color="#0c0d0f"/></linearGradient>
<linearGradient id="ribG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1d21"/><stop offset=".22" stop-color="#2e3035"/><stop offset=".5" stop-color="#1c1d21"/><stop offset="1" stop-color="#08090a"/></linearGradient>
<linearGradient id="tabG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2e33"/><stop offset="1" stop-color="#1e2024"/></linearGradient>
<linearGradient id="flatG" x1="0" x2="1"><stop offset="0" stop-color="#0d0e10"/><stop offset=".12" stop-color="#17181c"/><stop offset=".42" stop-color="#141519"/><stop offset=".5" stop-color="#191a1e"/><stop offset=".58" stop-color="#141519"/><stop offset=".88" stop-color="#17181c"/><stop offset="1" stop-color="#0d0e10"/></linearGradient>
${lugArt(cx, cy, 1)}${lugArt(cx, cy, -1)}
<mask id="bandHoles" maskUnits="userSpaceOnUse" x="${cx - 250}" y="${my}" width="500" height="${mh}"><rect x="${cx - 250}" y="${my}" width="500" height="${mh}" fill="#fff"/>${tm}${bm}</mask>
</defs>
<ellipse cx="${cx + 14}" cy="${cy + 46}" rx="452" ry="480" fill="#000" opacity=".6" filter="url(#bandSoft)"/>
<g mask="url(#bandHoles)">${t}${b}</g></svg>`;
  }

  /** One lug's artwork (s: 1 = top, -1 = bottom, mirrored about the case centre), as a <g> the depth slices reuse.
   *  Only the part outside the case is drawn. */
  function lugArt(cx, cy, s) {
    const id = s > 0 ? 't' : 'b', Y = (y) => +(cy + s * (y - cy)).toFixed(1);
    const d = `M207 ${Y(470)}L218 ${Y(438)}L238 ${Y(336)}C238 ${Y(322.7)} 248.7 ${Y(312)} 262 ${Y(312)}H738C751.3 ${Y(312)} 762 ${Y(322.7)} 762 ${Y(336)}L782 ${Y(438)}L793 ${Y(470)}Z`;
    const edge = `M241 ${Y(338)}C241 ${Y(325.3)} 250.4 ${Y(315)} 262 ${Y(315)}H738C749.6 ${Y(315)} 759 ${Y(325.3)} 759 ${Y(338)}`;
    // the top lug's face tilts toward the light and reads lighter; the bottom one tilts away
    const face = s > 0 ? ['#26282d', '#17181b', '#0c0d0f'] : ['#16171a', '#101114', '#0a0b0c'];
    return `<clipPath id="lugOut${id}"><path clip-rule="evenodd" d="M0 -200H1000V1800H0ZM${cx - 437} ${cy}a437 437 0 1 0 874 0a437 437 0 1 0 -874 0Z"/></clipPath>
<linearGradient id="lugF${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${Y(312)}" x2="0" y2="${Y(470)}"><stop offset="0" stop-color="${face[0]}"/><stop offset=".2" stop-color="${face[1]}"/><stop offset="1" stop-color="${face[2]}"/></linearGradient>
<linearGradient id="lugH${id}" gradientUnits="userSpaceOnUse" x1="238" y1="0" x2="762" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".06"/><stop offset=".3" stop-color="#fff" stop-opacity=".012"/><stop offset=".7" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient>
<linearGradient id="lugE${id}" gradientUnits="userSpaceOnUse" x1="238" y1="0" x2="762" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="${s > 0 ? 0.34 : 0.13}"/><stop offset=".45" stop-color="#fff" stop-opacity="${s > 0 ? 0.13 : 0.05}"/><stop offset="1" stop-color="#fff" stop-opacity="${s > 0 ? 0.07 : 0.03}"/></linearGradient>
<filter id="lugSoft${id}" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="3"/></filter>
<g id="lugArt${id}" clip-path="url(#lugOut${id})">
<path d="${d}" fill="url(#lugF${id})"/><path d="${d}" fill="url(#lugH${id})"/>
<path d="${edge}" fill="none" stroke="url(#lugE${id})" stroke-width="1.7" stroke-linecap="round"/>
<path d="M240.4 ${Y(342)}L220.6 ${Y(434)}" stroke="#fff" stroke-opacity="${s > 0 ? 0.09 : 0.04}" stroke-width="2" stroke-linecap="round"/>
${s > 0 ? `<ellipse cx="300" cy="${Y(327)}" rx="46" ry="6" fill="#fff" fill-opacity=".11" filter="url(#lugSoft${id})"/>` : ''}
<path d="${d}" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="1.2"/></g>`;
  }
  /** The lugs as thin horizontal slices, each a small layer a little deeper than the one nearer the case: depth runs
   *  from the case (z 0, at LUG.base) to the band (z -BAND_Z, at the lug's outer edge) in ~3 px steps, too fine to see.
   *  Parallel slices never intersect the other layers, which keeps every browser's 3D sorting simple. */
  function lugSlices(vb, cy) {
    const [, vy, , vh] = vb.split(' ').map(Number), N = 14, y0 = LUG.tip - 3, h = (LUG.base - y0) / N;
    let out = '';
    for (let k = 0; k < N; k++) {
      const a = y0 + k * h, z = -BAND_Z * Math.min(1, (LUG.base - (a + h / 2)) / (LUG.base - LUG.tip));
      for (const [id, top] of [['t', a], ['b', 2 * cy - a - h]]) {
        const t = top - 0.6, hh = h + 1.2; // a little overlap hides the seams between slices
        out += `<svg class="L lug" viewBox="195 ${t.toFixed(2)} 610 ${hh.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="left:19.5%;top:${((t - vy) / vh * 100).toFixed(4)}%;width:61%;height:${(hh / vh * 100).toFixed(4)}%;overflow:hidden;transform:translateZ(${z.toFixed(2)}px)"><use href="#lugArt${id}"/></svg>`;
      }
    }
    return out;
  }

  function watchLayers(face) {
    const vb = '0 240 1000 1080', cx = 500, cy = 780, Rc = 440, Ra = 356, Rf = 368, Rs = Rc - 30;
    const Rm = (Rs - 2 + Ra + 16) / 2, Wm = Rs - 2 - (Ra + 16);
    return `${bandLayer(vb, cx, cy)}${lugSlices(vb, cy)}${svgOpen('body', vb, 'aria-label="Selene Arc watch"')}<defs>
${holeClip(cx, cy, Ra + 9)}
<filter id="bb2" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6"/></filter>
<filter id="bb9" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
<linearGradient id="slopeG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3d43"/><stop offset=".3" stop-color="#17181b"/><stop offset=".62" stop-color="#0b0c0d"/><stop offset="1" stop-color="#1c1e21"/></linearGradient>
<linearGradient id="guardG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d1f23"/><stop offset=".5" stop-color="#0e0f11"/><stop offset="1" stop-color="#060607"/></linearGradient>
<radialGradient id="caseG" cx="38%" cy="28%" r="80%"><stop offset="0" stop-color="#26282d"/><stop offset=".55" stop-color="#111215"/><stop offset="1" stop-color="#060607"/></radialGradient>
<linearGradient id="chamG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".3" stop-color="#fff" stop-opacity=".03"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>
<linearGradient id="glossG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".17"/><stop offset=".28" stop-color="#fff" stop-opacity=".015"/><stop offset=".72" stop-color="#fff" stop-opacity=".01"/><stop offset="1" stop-color="#fff" stop-opacity=".09"/></linearGradient>
<linearGradient id="steelV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset=".45" stop-color="#aab1bb"/><stop offset="1" stop-color="#565c66"/></linearGradient>
</defs><g clip-path="url(#bodyHole)">
${pusher('B', 200, cx, cy, Rc, 1.5)}${pusher('C', 160, cx, cy, Rc)}${pusher('D', -20, cx, cy, Rc)}${pusher('A', 20, cx, cy, Rc)}
<circle cx="${cx}" cy="${cy}" r="${Rc}" fill="url(#caseG)"/>
<circle cx="${cx}" cy="${cy}" r="${Rc - 1.5}" fill="none" stroke="url(#chamG)" stroke-width="3"/>
<circle cx="${cx}" cy="${cy}" r="${(Rc + Rs) / 2}" fill="none" stroke="url(#slopeG)" stroke-width="${Rc - Rs}"/>
<circle cx="${cx}" cy="${cy}" r="${Rs + 1}" fill="#000" opacity=".7"/>
<circle cx="${cx}" cy="${cy}" r="${Rs - 2}" fill="#0b0c0e"/>
<circle cx="${cx}" cy="${cy}" r="${Rm}" fill="none" stroke="url(#glossG)" stroke-width="${Wm}"/>
<circle cx="${cx}" cy="${cy}" r="${Rs - 4}" fill="none" stroke="url(#chamG)" stroke-width="2.4"/>
<path d="${arcD(cx, cy, Rm + 3, 198, 256)}" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="20" stroke-linecap="round" filter="url(#bb9)"/>
<path d="${arcD(cx, cy, Rm + 6, 208, 247)}" fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="5" stroke-linecap="round" filter="url(#bb2)"/>
<path d="${arcD(cx, cy, Rm + 6, 262, 274)}" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="4" stroke-linecap="round" filter="url(#bb2)"/>
<path d="${arcD(cx, cy, Rm, 18, 68)}" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="22" stroke-linecap="round" filter="url(#bb9)"/>
<path d="${arcD(cx, cy, Rm - 5, 30, 58)}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="3.5" stroke-linecap="round" filter="url(#bb2)"/>
</g></svg>
${dialLayers(vb, face, cx, cy, Rf)}
${glassLayer(vb, cx, cy, Ra, { lip: ['#34373d', '#060607', '#1b1d21'], rim: 0.75, wall: 0.62, tint: 0.035, edge: 0.42, spec: 1 })}
${specLayer(vb, cx, cy, Ra, 1)}`;
  }
  // The desk clocks follow the printed case (enclosure/selene_enclosure.py), itself after the Casio GMQ-100: a rolled
  // Ø138 mm puck around the Ø107 crystal aperture (7.44 px/mm here), a flat bezel ring that rolls away at r 61.4 mm,
  // a wide flat foot (91 mm, 3.3 mm below the circle) and the bar key (36 mm, 5.5 mm proud) on top.
  function clockLayers(face) {
    const k = 398 / 53.5, mm = (v) => +(v * k).toFixed(1);
    const vb = '-60 -12 1120 1180', cx = 500, cy = 560, Ra = 398, Rf = mm(50.75),  // aperture Ø107, display active area Ø101.5 (the whole dial shows)
          noir = face.id === 'noir';
    const R = mm(69), Rflat = mm(61.38), Rch = mm(65.19), footW = mm(91), footY = cy + mm(72.3), fr = mm(6);
    const yJ = cy + Math.sqrt(R * R - (footW / 2) ** 2);                  // where the foot's sides meet the body
    const keyW = mm(36), keyTop = cy - R - mm(5.5), keyR = mm(3), x0 = cx - footW / 2, x1 = cx + footW / 2;
    const C = noir
      ? { body: ['#30343b', '#0d0e11', '#23262c', '#060708'], flat: ['#24272d', '#0b0c0e'], key: ['#2c3037', '#0c0d10'], foot: ['#16181c', '#08090b'], line: '#000', hi: 0.14 }
      : { body: ['#f3e6c6', '#a8874f', '#ead8b0', '#7f6233'], flat: ['#e6d3a8', '#9c7c46'], key: ['#2a2c31', '#0d0e11'], foot: ['#b6935a', '#6f532a'], line: '#3d2e17', hi: 0.32 };
    const footD = `M${n1(x0)} ${n1(yJ - fr)}L${n1(x0)} ${n1(footY - fr)}Q${n1(x0)} ${n1(footY)} ${n1(x0 + fr)} ${n1(footY)}` +
      `L${n1(x1 - fr)} ${n1(footY)}Q${n1(x1)} ${n1(footY)} ${n1(x1)} ${n1(footY - fr)}L${n1(x1)} ${n1(yJ - fr)}` +
      `Q${n1(x1)} ${n1(yJ - fr * 1.6)} ${n1(x1 - fr * 0.9)} ${n1(yJ - fr * 2.2)}L${n1(x0 + fr * 0.9)} ${n1(yJ - fr * 2.2)}` +
      `Q${n1(x0)} ${n1(yJ - fr * 1.6)} ${n1(x0)} ${n1(yJ - fr)}Z`;
    return `${svgOpen('body', vb, `aria-label="Selene ${face.name} clock"`)}<defs>
${holeClip(cx, cy, Ra + 9)}
<filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="20"/></filter>
<filter id="hb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter>
<linearGradient id="bodyG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.body[0]}"/><stop offset=".4" stop-color="${C.body[1]}"/><stop offset=".62" stop-color="${C.body[2]}"/><stop offset="1" stop-color="${C.body[3]}"/></linearGradient>
<radialGradient id="rollG" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${R}"><stop offset="${(Rflat / R).toFixed(3)}" stop-color="#fff" stop-opacity="${C.hi * 0.5}"/><stop offset="${(Rch / R).toFixed(3)}" stop-color="#fff" stop-opacity="0"/><stop offset=".965" stop-color="#000" stop-opacity=".28"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>
<linearGradient id="flatG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.flat[0]}"/><stop offset="1" stop-color="${C.flat[1]}"/></linearGradient>
<linearGradient id="footG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.foot[1]}"/><stop offset=".35" stop-color="${C.foot[0]}"/><stop offset="1" stop-color="${C.foot[1]}"/></linearGradient>
<linearGradient id="btnTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.key[0]}"/><stop offset="1" stop-color="${C.key[1]}"/></linearGradient>
</defs><g clip-path="url(#bodyHole)">
<ellipse cx="${cx}" cy="${n1(footY + 10)}" rx="${n1(footW / 2 + 70)}" ry="26" fill="#000" opacity=".55" filter="url(#soft)"/>
<path d="${footD}" fill="url(#footG)"/>
<path d="M${n1(x0 + fr)} ${n1(footY - 1.5)}H${n1(x1 - fr)}" stroke="#fff" stroke-opacity=".08" stroke-width="3"/>
<g data-btn="L" style="--px:0px;--py:6px" role="button" aria-label="LIGHT / SNOOZE">
<g class="cap"><rect x="${n1(cx - keyW / 2)}" y="${n1(keyTop)}" width="${n1(keyW)}" height="90" rx="${n1(keyR)}" fill="url(#btnTop)"/>
<rect x="${n1(cx - keyW / 2 + 12)}" y="${n1(keyTop + 4)}" width="${n1(keyW - 24)}" height="6" rx="3" fill="#fff" opacity=".18"/></g>
<rect x="${n1(cx - keyW / 2 - 20)}" y="${n1(keyTop - 20)}" width="${n1(keyW + 40)}" height="110" fill="transparent"/></g>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#bodyG)"/>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#rollG)"/>
<path d="${arcD(cx, cy, (Rch + R) / 2, 196, 262)}" fill="none" stroke="#fff" stroke-opacity="${C.hi}" stroke-width="16" stroke-linecap="round" filter="url(#hb)"/>
<circle cx="${cx}" cy="${cy}" r="${R - 1}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="2"/>
<circle cx="${cx}" cy="${cy}" r="${Rflat}" fill="url(#flatG)"/>
<circle cx="${cx}" cy="${cy}" r="${Rflat}" fill="none" stroke="${C.line}" stroke-opacity=".35" stroke-width="1.5"/>
<circle cx="${cx}" cy="${cy}" r="${Rflat - 2}" fill="none" stroke="#fff" stroke-opacity="${C.hi * 0.6}" stroke-width="1.2"/>
</g></svg>
${dialLayers(vb, face, cx, cy, Rf)}
${glassLayer(vb, cx, cy, Ra, noir ? { lip: ['#23262b', '#050506', '#131518'], rim: 0.45, wall: 0.6, tint: 0.02, edge: 0.4, spec: 0.55 } : { lip: ['#4a3f2d', '#15110b', '#2c2418'], rim: 0.85, wall: 0.42, tint: 0.03, edge: 0.22, spec: 1.15 })}
${specLayer(vb, cx, cy, Ra, noir ? 0.55 : 1.15)}`;
  }

  // ------------------------------------------------------------------ mount
  let faceId = store.get('face', 'arc');
  let segEls = new Map(), lit = new Set(), deviceSvg = null;
  const device = $('#device');
  function mount(id) {
    if (!F.ids.includes(id)) id = 'arc';
    faceId = id; store.set('face', id);
    const face = F.build(id, { classic: store.get('dialText', 'modern') === 'classic' }), pal = face.palette;
    device.className = 'device ' + face.kind + (pal.negative ? ' neg' : '') + (lensOk ? ' lens' : '');
    device.innerHTML = face.kind === 'watch' ? watchLayers(face) : clockLayers(face);
    deviceSvg = device.querySelector('.segs');
    applyTilt(cur[0], cur[1], true);
    const st = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    st.textContent = `.lcd{--g:${pal.lcdGhost}} .mg{--g:${pal.mgGhost}} .st{--g:${pal.stGhost}} .dyn .lcdl .s{fill:${pal.lcdOn}} .dyn .mgl .s{fill:${pal.mgOn}} .dyn .stl .s{fill:${pal.stOn}}`;
    device.querySelector('.dial').prepend(st.cloneNode(true)); deviceSvg.prepend(st);
    segEls = new Map();
    device.querySelectorAll('.segs [data-s], .segtop [data-s]').forEach((el) => segEls.set(el.dataset.s, el));
    lit = new Set();
    applyOpts();
    buildButtons(face);
    $('#modelTag').textContent = face.kind === 'watch' ? 'Lunar Arc · wristwatch' : (id === 'noir' ? 'Noir · night clock' : 'Lunar Alarm · desk clock');
    document.querySelectorAll('#faceSeg button').forEach((b) => b.classList.toggle('on', b.dataset.face === id));
    bindDeviceButtons();
    lastPanel = -1e9; lastHints = '';
    frame();
  }
  function applyOpts() {
    if (!deviceSvg) return;
    device.classList.toggle('no-ghost', !opts.ghost);
    device.classList.toggle('seg-shadow', opts.shadow);
    device.classList.toggle('dome', opts.dome);
  }
  let lightTimer = 0;
  function lightOn() {
    if (!deviceSvg || F.build(faceId).kind !== 'clock') return;
    device.classList.add('lit'); clearTimeout(lightTimer);
    lightTimer = setTimeout(() => device.classList.remove('lit'), 3000);
  }

  // ------------------------------------------------------------------ input
  const pressed = new Set();
  function down(btn) {
    snd.init();
    if (pressed.has(btn)) return;
    if ((btn === 'L' || btn === 'P') && F.build(faceId).kind !== 'clock') return;
    if (btn === 'P') {   // recessed 12/24 pin on the clock's back: flips 24-hour time directly, like the firmware
      mod.s.h24 = !mod.s.h24; mod.save(); snd.key();
      document.querySelectorAll('[data-btn="P"]').forEach((e) => { e.classList.add('down'); setTimeout(() => e.classList.remove('down'), 160); });
      frame(); return;
    }
    pressed.add(btn);
    mod.press(btn, nowSim());
    document.querySelectorAll(`[data-btn="${btn}"]`).forEach((e) => e.classList.add('down'));
    frame();
  }
  function up(btn) {
    if (!pressed.has(btn)) return;
    pressed.delete(btn);
    mod.release(btn, nowSim());
    document.querySelectorAll(`[data-btn="${btn}"]`).forEach((e) => e.classList.remove('down'));
    frame();
  }
  function bindPointer(el) {
    const btn = el.dataset.btn;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { /* */ } down(btn); });
    const end = () => up(btn);
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function bindDeviceButtons() { device.querySelectorAll('[data-btn]').forEach(bindPointer); }
  function buildButtons(face) {
    const order = face.kind === 'clock' ? ['B', 'C', 'D', 'A', 'L', 'P'] : ['B', 'C', 'D', 'A'];
    const bar = $('#btnbar');
    bar.innerHTML = order.map((b) => `<button class="pbtn${b === 'L' ? ' light' : b === 'P' ? ' pin' : ''}" data-btn="${b}"><kbd>${KEYS[b]}</kbd><b>${BTN[b]}</b><span data-hint="${b}">&nbsp;</span></button>`).join('');
    bar.querySelectorAll('[data-btn]').forEach(bindPointer);
  }
  const keymap = { b: 'B', arrowup: 'B', c: 'C', arrowdown: 'C', ' ': 'C', d: 'D', arrowleft: 'D', a: 'A', arrowright: 'A', l: 'L', p: 'P' };
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input,select,textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (keymap[k]) { e.preventDefault(); if (!e.repeat) down(keymap[k]); }
    else if (k === '1' || k === '2' || k === '3') mount(FACES[+k - 1].id);
  });
  window.addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); if (keymap[k]) up(keymap[k]); });
  window.addEventListener('blur', () => [...pressed].forEach(up));

  // tilt: the layers sit at different depths, so turning the device slides the reflections over the dial
  const opts = { ghost: store.get('ghost', true), shadow: store.get('shadow', true), dome: store.get('dome', true), tilt: store.get('tilt', true) };
  let tiltListen = () => {};
  const wrap = $('.device-wrap');
  const still = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  // Easing runs on rAF only while the device is still moving, and stops once it settles. The reflections are redrawn
  // only when the angle has changed enough to show; the turn itself is a compositor-only transform.
  // On 120 Hz phones the reflections are redrawn at most ~60 times a second; the turn itself still runs every frame.
  let tgt = [0, 0], cur = [0, 0], tiltRaf = 0, tiltT = 0, specAt = [1e9, 1e9], specT = 0;
  function applyTilt(x, y, force) {
    const ry = x * 11, rx = -y * 9, t = performance.now();
    device.style.transform = `rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg)`;
    if (force || (t - specT > 14 && Math.abs(ry - specAt[0]) + Math.abs(rx - specAt[1]) > 0.04)) {
      specAt = [ry, rx]; specT = t; if (opts.dome) updateSpec(device, ry, rx);
    }
  }
  function tiltStep(t) {
    const a = 1 - Math.exp(-Math.min(64, t - tiltT) / 110); tiltT = t;
    cur = cur.map((c, i) => c + (tgt[i] - c) * a);
    const done = Math.abs(tgt[0] - cur[0]) + Math.abs(tgt[1] - cur[1]) < 2e-3;
    if (done) cur = tgt.slice();
    applyTilt(cur[0], cur[1], done);
    tiltRaf = done ? 0 : requestAnimationFrame(tiltStep);
  }
  function tilt(x, y) { // x, y in -1..1; eases toward the target
    if (!opts.tilt) x = y = 0;
    const t = [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))];
    if (Math.abs(t[0] - tgt[0]) + Math.abs(t[1] - tgt[1]) < 1e-3) return;
    tgt = t;
    if (!tiltRaf) { tiltT = performance.now(); tiltRaf = requestAnimationFrame(tiltStep); }
  }
  if (!still && window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
    $('#stage').addEventListener('pointermove', (e) => {
      const r = wrap.getBoundingClientRect();
      tilt((e.clientX - (r.left + r.width / 2)) / r.width * 1.6, (e.clientY - (r.top + r.height / 2)) / r.height * 1.6);
    });
    $('#stage').addEventListener('pointerleave', () => tilt(0, 0));
  } else if (!still && 'DeviceOrientationEvent' in window) {
    // Phones: tilt from the direction of gravity in the phone's own frame. Unlike the raw beta/gamma angles it doesn't
    // flip when the phone is held upright. Sensor noise goes through a 1€ filter (steady when still, quick when
    // moved), small wobbles under a dead band are ignored, and the "rest" pose drifts slowly toward how it's held.
    const D = Math.PI / 180;
    const oneEuro = (minCut, beta) => { let x = null, dx = 0, t0 = 0; return (v, t) => {
      if (x === null) { x = v; t0 = t; return v; }
      const dt = Math.max(1e-3, (t - t0) / 1000); t0 = t;
      const al = (c) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
      dx += (((v - x) / dt) - dx) * al(1); x += (v - x) * al(minCut + beta * Math.abs(dx)); return x; }; };
    const fx = oneEuro(0.6, 4), fy = oneEuro(0.6, 4);
    let base = null, lastT = 0, out = [0, 0];
    const onOrient = (e) => {
      if (e.gamma === null || e.beta === null) return;
      const t = e.timeStamp || performance.now(), b = e.beta * D, g = e.gamma * D;
      const gx = fx(-Math.cos(b) * Math.sin(g), t), gy = fy(Math.sin(b), t);
      if (!base) { base = [gx, gy]; lastT = t; }
      const k = 1 - Math.exp(-Math.min(500, t - lastT) / 9000); lastT = t; // re-centre over ~9 s
      base[0] += (gx - base[0]) * k; base[1] += (gy - base[1]) * k;
      const x = -(gx - base[0]) / 0.3, y = (gy - base[1]) / 0.3;
      if (Math.abs(x - out[0]) + Math.abs(y - out[1]) < 0.012) return; // dead band
      out = [x, y]; tilt(x, y);
    };
    // iOS (13+) only sends motion data once the page asks, from inside a tap: ask on the first tap anywhere, or when
    // Tilt is switched on in Settings. iOS also only offers this over HTTPS.
    const DOE = window.DeviceOrientationEvent, needsAsk = typeof DOE.requestPermission === 'function';
    let on = false, permOk = !needsAsk, asking = false;
    const want = () => !document.hidden && opts.tilt;
    const listen = (v) => {
      v = v && permOk; if (v === on) return; on = v;
      window[v ? 'addEventListener' : 'removeEventListener']('deviceorientation', onOrient);
      if (!v) { base = null; tilt(0, 0); }
    };
    const ask = () => {
      if (permOk || asking || !opts.tilt) return;
      asking = true;
      DOE.requestPermission().then((r) => { permOk = r === 'granted'; }).catch(() => {}).finally(() => { asking = false; listen(want()); });
    };
    if (needsAsk) {
      const first = () => { ask(); window.removeEventListener('touchend', first, true); window.removeEventListener('click', first, true); };
      window.addEventListener('touchend', first, true); window.addEventListener('click', first, true);
    }
    listen(want());
    document.addEventListener('visibilitychange', () => listen(want()));
    tiltListen = (v) => { if (v) ask(); listen(v && !document.hidden); };
  }

  // ------------------------------------------------------------------ render loop
  let rafId = 0, toId = 0, lcdTestUntil = 0, lastPanel = 0;
  function frame() {
    cancelAnimationFrame(rafId); clearTimeout(toId);
    const now = nowSim(), rt = performance.now();
    mod.tick(now);
    const segs = rt < lcdTestUntil ? [...segEls.keys()] : mod.segments(now);
    const next = new Set(segs);
    for (const id of lit) if (!next.has(id)) { const el = segEls.get(id); if (el) el.classList.remove('on'); }
    for (const id of next) if (!lit.has(id)) { const el = segEls.get(id); if (el) el.classList.add('on'); }
    lit = next;
    if (rt - lastPanel > 240) { lastPanel = rt; updatePanel(now); }
    $('#ringBanner').classList.toggle('hidden', !mod.ring);
    // cadence
    const animating = sim.speed !== 1 || mod.sw.running || mod.demo || rt < lcdTestUntil;
    const busy = mod.set || mod.ring || pressed.size || mod.mode === 'MOON' || mod.mode === 'SUN';
    if (document.hidden) toId = setTimeout(frame, 1000);
    else if (animating) rafId = requestAnimationFrame(frame);
    else if (busy) toId = setTimeout(frame, 100);
    else toId = setTimeout(frame, 1000 - (now % 1000) + 8);
  }
  document.addEventListener('visibilitychange', frame);

  // ------------------------------------------------------------------ panel
  const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  function phaseName(el) {
    if (el < 6 || el >= 354) return PHASES[0]; if (el < 84) return PHASES[1]; if (el < 96) return PHASES[2];
    if (el < 174) return PHASES[3]; if (el < 186) return PHASES[4]; if (el < 264) return PHASES[5]; if (el < 276) return PHASES[6]; return PHASES[7];
  }
  function nextPhase(t, target) {
    let x = t + ((A.rev(target - A.elongation(t)) || 360) / 12.19) * DAY;
    for (let i = 0; i < 8; i++) x -= (A.wrap180(A.elongation(x) - target) / 12.19) * DAY;
    return x;
  }
  function moonIconD(k, waxing) {
    const r = 40, tx = Math.abs(1 - 2 * k) * r, gib = k > 0.5, s1 = waxing ? 1 : 0;
    const ts = waxing ? (gib ? 1 : 0) : (gib ? 0 : 1);
    return `M0 ${-r}A${r} ${r} 0 0 ${s1} 0 ${r}A${tx.toFixed(2)} ${r} 0 0 ${ts} 0 ${-r}Z`;
  }
  function fmtT(utcMs) {
    if (utcMs === null || utcMs === undefined) return '—';
    const d = new Date(utcMs + mod.s.tzMin * MIN), h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, '0');
    return mod.s.h24 ? `${h}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function fmtDate(utcMs) {
    const d = new Date(utcMs + mod.s.tzMin * MIN);
    return d.toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  }
  let lastHints = '';
  function updatePanel(now) {
    const S = mod.s, t = mod.utc(now);
    const h = mod.hints(), st = mod.status();
    const hk = JSON.stringify(h) + st.mode + S.h24;
    if (hk !== lastHints) {
      lastHints = hk;
      const order = F.build(faceId).kind === 'clock' ? ['B', 'C', 'D', 'A', 'L', 'P'] : ['B', 'C', 'D', 'A'];
      const fixed = { L: 'Backlight', P: mod.s.h24 ? 'Now 24 h' : 'Now 12 h' };
      $('#hints').innerHTML = order.map((b) => `<b>${BTN[b]}</b><span>${h[b] || fixed[b] || '—'}</span>`).join('');
      document.querySelectorAll('[data-hint]').forEach((e) => { e.textContent = h[e.dataset.hint] || fixed[e.dataset.hint] || '—'; });
      $('#modePill').textContent = { TIME: 'TIME', MOON: 'MOON TIME', SUN: 'SUNRISE·SET', ALM: 'ALARM', ST: 'STOPWATCH', 'TIME-SET': 'SET TIME', 'LOC-SET': 'SET PLACE', 'ALM-SET': 'SET ALARM' }[st.mode] || st.mode;
    }
    const il = A.illumination(t), age = A.moonAge(t);
    $('#moonIcon').innerHTML = `<defs><radialGradient id="mi" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff7dc"/><stop offset="1" stop-color="#d7c48f"/></radialGradient></defs><circle r="40" fill="#1a2233"/><path d="${moonIconD(il.k, il.waxing)}" fill="url(#mi)"/><circle r="40" fill="none" stroke="#2c3a55" stroke-width="1.5"/>`;
    $('#phaseName').textContent = phaseName(il.elongation);
    $('#phaseSub').textContent = `${Math.round(il.k * 100)}% lit · age ${age.toFixed(2)} d`;
    const dayStart = Math.floor((t + S.tzMin * MIN) / DAY) * DAY - S.tzMin * MIN;
    const sun = A.sunRiseSet(dayStart, S.lat, S.lon), moon = A.moonRiseSet(dayStart, S.lat, S.lon);
    const transit = A.moonHourAngleTime(dayStart, S.lon, 0);
    const ha = A.moonHourAngle(t, S.lon), alt = A.altitude(A.moonEq(t), t, S.lat, S.lon);
    const haH = Math.floor(ha), haM = Math.floor((ha - haH) * 60);
    const nf = nextPhase(t, 180), nn = nextPhase(t, 0);
    $('#sky').innerHTML = [
      ['Moonrise', fmtT(moon.rise)], ['Moon transit', fmtT(transit)], ['Moonset', fmtT(moon.set)],
      ['Moon altitude', `${alt.toFixed(1)}°`], ['Hour angle', `${haH}h ${String(haM).padStart(2, '0')}m`],
      ['Sunrise', fmtT(sun.rise)], ['Sunset', fmtT(sun.set)],
      ['Next full moon', fmtDate(nf)], ['Next new moon', fmtDate(nn)],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    const simulated = sim.speed !== 1 || Math.abs(now - Date.now()) > 3000 || S.userOffset !== 0;
    $('#simBadge').classList.toggle('hidden', !simulated);
    const latS = `${Math.abs(S.lat).toFixed(1)}°${S.lat >= 0 ? 'N' : 'S'}`, lonS = `${Math.abs(S.lon).toFixed(1)}°${S.lon >= 0 ? 'E' : 'W'}`;
    $('#locInfo').textContent = `${latS} ${lonS} · ${gmtStr(S.tzMin)} · watch shows ${fmtDate(t)}`;
    updateCompare(now);
  }
  const gmtStr = (tz) => `GMT${tz < 0 ? '−' : '+'}${Math.floor(Math.abs(tz) / 60)}${Math.abs(tz) % 60 ? ':' + String(Math.abs(tz) % 60).padStart(2, '0') : ''}`;
  const placeStr = (lat, lon) => `${Math.abs(lat)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon)}°${lon >= 0 ? 'E' : 'W'}`;
  const fmtDay = (dayLocal) => new Date(dayLocal).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

  // ------------------------------------------------------------------ GMW-15 logic vs modern, for the day on the watch
  /** The date the watch is showing: the one dialled in moon time / sunrise-sunset mode, else today. */
  const dayShown = (now) => ((mod.mode === 'MOON' || mod.mode === 'SUN') && mod.sel ? mod.sel.day : mod.todayLocal(now));
  const CMP_ROWS = [['Moon age', 'age'], ['Sunrise', 'rise'], ['Sunset', 'set'], ['Moon 18h · −1', 0], ['Moon 0h · −2', 1], ['Moon 6h · −3', 2], ['Moon 12h · −4', 3]];
  const pick = (dd, f) => (f === 'age' ? dd.age : f === 'rise' ? dd.sun.rise : f === 'set' ? dd.sun.set : dd.ev[f]);
  const signed = (x, unit, digits = 0) => (Math.abs(x) < 0.5 * 10 ** -digits ? '0' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)} ${unit}`);
  function updateCompare(now) {
    const S = mod.s, day = dayShown(now), on = S.engine;
    const g = mod.dayData(day, 'gmw15'), m = mod.dayData(day, 'modern');
    const cls = (e) => (on === e ? ' on' : '');
    let html = `<span class="h"></span><span class="h v${cls('gmw15')}">GMW-15</span><span class="h v${cls('modern')}">Modern</span><span class="h d">Δ</span>`;
    for (const [label, f] of CMP_ROWS) {
      const a = pick(g, f), b = pick(m, f);
      let va, vb, d = '—', big = false;
      if (f === 'age') {
        va = a.toFixed(2); vb = b.toFixed(2);
        let x = a - b; if (x > G.SYNODIC / 2) x -= G.SYNODIC; else if (x < -G.SYNODIC / 2) x += G.SYNODIC;
        d = signed(x, 'd', 1); big = Math.abs(x) >= 0.5;
      } else {
        va = fmtT(a); vb = fmtT(b);
        // difference of the minutes shown (times are truncated to the minute here)
        if (a !== null && b !== null && Math.abs(a - b) < 12 * HOUR) { const x = Math.floor(a / MIN) - Math.floor(b / MIN); d = signed(x, 'm'); big = Math.abs(x) >= 5; }
      }
      html += `<span class="k">${label}</span><span class="v${cls('gmw15')}">${va}</span><span class="v${cls('modern')}">${vb}</span><span class="d${big ? ' big' : ''}">${d}</span>`;
    }
    $('#cmp').innerHTML = html;
    $('#cmpDay').textContent = fmtDay(day);
    $('#cmpFoot').textContent = `The date on the watch. GMW-15 logic uses ${placeStr(G.wholeDeg(S.lat), G.wholeDeg(S.lon))}, `
      + 'whole degrees as the watch stores them. Exact times here; the watch rounds to 5 minutes.';
    updateStandIn(day);
  }

  // ------------------------------------------------------------------ the real watch outside its 1985–2029 calendar
  // Run it a fixed number of days off the real date. These offsets line the Moon's phase and the season back up best
  // (Greenville, GMW-15 logic vs the real sky); the first one that lands inside the calendar is used:
  // 6,940 d = 19 y (Metonic cycle) to 2048, 9,863 d = 27 y + 1–2 d to 2056, 31,775 d = 87 y from 2072,
  // 16,803 d = 46 y + 2 d in between.
  const WATCH_FIRST = Date.UTC(1985, 0, 1), WATCH_LAST = Date.UTC(2029, 11, 31);
  const STAND_INS = [[6940, '19 years'], [9863, '27 years and a day or two'], [31775, '87 years'], [16803, '46 years and 2 days']];
  /** Date to set on the real watch for local date `day`: null inside its calendar, undefined if nothing fits. */
  function standIn(day) {
    if (day >= WATCH_FIRST && day <= WATCH_LAST) return null;
    const dir = day > WATCH_LAST ? -1 : 1;
    for (const [n, label] of STAND_INS) {
      const d = day + dir * n * DAY;
      if (d >= WATCH_FIRST && d <= WATCH_LAST) return { day: d, n, label, dir, until: WATCH_LAST + n * DAY };
    }
    return undefined;
  }
  const fmtLong = (day) => new Date(day).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  let lastStandIn = '';
  function updateStandIn(day) {
    const si = standIn(day), key = day + '|' + (si ? si.day : si);
    if (key === lastStandIn) return;
    lastStandIn = key;
    let html;
    if (si === null) {
      html = '<div class="si"><span>Your GMW-15</span><b>set this date as is</b></div>'
        + '<div class="foot">This date is inside the real watch\'s 1985–2029 calendar. From 2030 on, this shows the stand-in date and weekday to set instead.</div>';
    } else if (si === undefined) {
      html = '<div class="si"><span>Your GMW-15</span><b>no good stand-in</b></div><div class="foot">No date in its 1985–2029 calendar lines up with this one.</div>';
    } else {
      const n = si.n.toLocaleString('en-US');
      html = `<div class="si"><span>Your GMW-15: set the date to</span><b>${fmtLong(si.day)}</b></div>`
        + `<div class="si"><span>then the weekday to</span><b class="wd">${MOD.DOW[new Date(day).getUTCDay()]}</b></div>`
        + `<div class="foot">Its calendar stops at 2029, so run it ${n} days ${si.dir < 0 ? 'behind' : 'ahead'} (${si.label}): the best `
        + 'match of the moon\'s phase and the season. The weekday sets on its own without changing the date. Keep the real time, '
        + 'then leave the date running, even when it reads a day off around leap years.'
        + (si.dir < 0 ? ` Good until ${fmtLong(si.until)}.` : '') + '</div>';
    }
    $('#standin').innerHTML = html;
  }

  // ------------------------------------------------------------------ panel controls
  $('#faceSeg').innerHTML = FACES.map((f) => `<button data-face="${f.id}">${f.label}<small>${f.sub}</small></button>`).join('');
  $('#faceSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) mount(b.dataset.face); });
  const SPEEDS = [[1, 'Real time'], [60, '1 min/s'], [3600, '1 h/s'], [86400, '1 day/s']];
  $('#speedRow').innerHTML = SPEEDS.map(([v, l]) => `<button class="chip" data-speed="${v}">${l}</button>`).join('');
  const markSpeed = () => document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('on', +b.dataset.speed === sim.speed));
  $('#speedRow').addEventListener('click', (e) => { const b = e.target.closest('[data-speed]'); if (!b) return; rebase(nowSim(), +b.dataset.speed); markSpeed(); frame(); });
  markSpeed();
  document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
    const j = +b.dataset.jump;
    if (j === 0) { rebase(Date.now(), 1); markSpeed(); } else rebase(nowSim() + j);
    lastPanel = -1e9; frame();
  }));
  $('#dateJump').addEventListener('change', (e) => {
    const v = e.target.value; if (!v) return;
    const [y, m, d] = v.split('-').map(Number);
    const loc = mod.local(nowSim()), tod = ((loc % DAY) + DAY) % DAY;
    rebase(Date.UTC(y, m - 1, d) + tod - mod.s.tzMin * MIN - mod.s.userOffset);
    lastPanel = -1e9; frame();
  });

  // cities: [name, lat, lon, IANA zone]
  const CITIES = [
    ['New York', 40.71, -74.01, 'America/New_York'], ['Greenville SC', 34.85, -82.39, 'America/New_York'], ['Asheville NC', 35.6, -82.55, 'America/New_York'],
    ['Chicago', 41.88, -87.63, 'America/Chicago'], ['Denver', 39.74, -104.99, 'America/Denver'], ['Los Angeles', 34.05, -118.24, 'America/Los_Angeles'],
    ['Anchorage', 61.22, -149.9, 'America/Anchorage'], ['Honolulu', 21.31, -157.86, 'Pacific/Honolulu'], ['Mexico City', 19.43, -99.13, 'America/Mexico_City'],
    ['Toronto', 43.65, -79.38, 'America/Toronto'], ['Bogotá', 4.71, -74.07, 'America/Bogota'], ['Lima', -12.05, -77.04, 'America/Lima'],
    ['Santiago', -33.45, -70.67, 'America/Santiago'], ['Buenos Aires', -34.6, -58.38, 'America/Argentina/Buenos_Aires'], ['São Paulo', -23.55, -46.63, 'America/Sao_Paulo'],
    ['Reykjavík', 64.15, -21.94, 'Atlantic/Reykjavik'], ['London', 51.51, -0.13, 'Europe/London'], ['Paris', 48.86, 2.35, 'Europe/Paris'],
    ['Madrid', 40.42, -3.7, 'Europe/Madrid'], ['Rome', 41.9, 12.5, 'Europe/Rome'], ['Berlin', 52.52, 13.4, 'Europe/Berlin'], ['Stockholm', 59.33, 18.07, 'Europe/Stockholm'],
    ['Athens', 37.98, 23.73, 'Europe/Athens'], ['Istanbul', 41.01, 28.98, 'Europe/Istanbul'], ['Cairo', 30.04, 31.24, 'Africa/Cairo'], ['Nairobi', -1.29, 36.82, 'Africa/Nairobi'],
    ['Lagos', 6.52, 3.38, 'Africa/Lagos'], ['Cape Town', -33.92, 18.42, 'Africa/Johannesburg'], ['Dubai', 25.2, 55.27, 'Asia/Dubai'], ['Mumbai', 19.08, 72.88, 'Asia/Kolkata'],
    ['Kathmandu', 27.72, 85.32, 'Asia/Kathmandu'], ['Bangkok', 13.76, 100.5, 'Asia/Bangkok'], ['Singapore', 1.35, 103.82, 'Asia/Singapore'], ['Hong Kong', 22.32, 114.17, 'Asia/Hong_Kong'],
    ['Shanghai', 31.23, 121.47, 'Asia/Shanghai'], ['Seoul', 37.57, 126.98, 'Asia/Seoul'], ['Tokyo', 35.68, 139.69, 'Asia/Tokyo'], ['Perth', -31.95, 115.86, 'Australia/Perth'],
    ['Sydney', -33.87, 151.21, 'Australia/Sydney'], ['Auckland', -36.85, 174.76, 'Pacific/Auckland'],
  ];
  function tzOffset(zone, ms) {
    try {
      const p = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms));
      const g = (t) => +p.find((x) => x.type === t).value;
      return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - ms) / 60000);
    } catch (e) { return -new Date(ms).getTimezoneOffset(); }
  }
  const citySel = $('#city');
  citySel.innerHTML = `<option value="">Choose a city…</option>` + CITIES.map((c, i) => `<option value="${i}">${c[0]}</option>`).join('');
  citySel.value = store.get('city', '');
  citySel.addEventListener('change', () => {
    const c = CITIES[+citySel.value]; if (!c) return;
    Object.assign(mod.s, { lat: c[1], lon: c[2], tzMin: tzOffset(c[3], nowSim()) });
    mod._cur.key = null; mod.save(); store.set('city', citySel.value); frame();
  });
  const embedded = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
  if (embedded || !navigator.geolocation) $('#geo').classList.add('hidden');
  $('#geo').addEventListener('click', () => {
    if (!navigator.geolocation) return;
    $('#geo').textContent = 'Locating…';
    navigator.geolocation.getCurrentPosition((p) => {
      Object.assign(mod.s, { lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), tzMin: -new Date().getTimezoneOffset() });
      mod._cur.key = null; mod.save(); citySel.value = ''; store.set('city', ''); $('#geo').textContent = 'Use my location'; frame();
    }, () => { $('#geo').textContent = 'Location unavailable'; setTimeout(() => { $('#geo').textContent = 'Use my location'; }, 2500); }, { timeout: 10000, maximumAge: 600000 });
  });

  const bindToggle = (id, get, set) => { const el = $(id); el.checked = get(); el.addEventListener('change', () => { set(el.checked); applyOpts(); frame(); }); };
  bindToggle('#optSound', () => snd.on, (v) => { snd.on = v; store.set('sound', v); if (v) { snd.init(); snd.key(); } });
  bindToggle('#optGhost', () => opts.ghost, (v) => { opts.ghost = v; store.set('ghost', v); });
  bindToggle('#optShadow', () => opts.shadow, (v) => { opts.shadow = v; store.set('shadow', v); });
  bindToggle('#optDome', () => opts.dome, (v) => { opts.dome = v; store.set('dome', v); applyTilt(cur[0], cur[1], true); });
  bindToggle('#optTilt', () => opts.tilt, (v) => { opts.tilt = v; store.set('tilt', v); tiltListen(v && !document.hidden); if (!v) tilt(0, 0); });
  bindToggle('#optAuth', () => !!mod.s.authentic, (v) => { mod.s.authentic = v; mod.save(); });
  const vol = $('#optVol'); vol.value = snd.vol; vol.addEventListener('input', () => { snd.setVol(+vol.value); store.set('vol', +vol.value); });
  vol.addEventListener('change', () => { snd.init(); snd.key(); });
  $('#sync').addEventListener('click', () => {
    Object.assign(mod.s, { userOffset: 0, dowOffset: 0, tzMin: -new Date().getTimezoneOffset() });
    mod._cur.key = null; mod.save(); rebase(Date.now(), 1); markSpeed(); frame();
  });
  $('#lcdTest').addEventListener('click', () => { lcdTestUntil = performance.now() + 2500; frame(); });
  $('#demo').addEventListener('click', () => { mod.set = null; mod.mode = 'TIME'; mod.sel = null; mod.demo = { start: performance.now() }; frame(); });

  // astronomy engine
  const ENGINE_SUB = { gmw15: 'Casio’s own method', modern: 'accurate' };
  const ENGINE_NOTE = {
    gmw15: 'Casio’s low-precision method from its 1989 patent: whole-degree location, moon age at local noon, the hour angle recalculated on the hour, moon times interpolated over the lunar day.',
    modern: 'Arc-minute Sun and Moon positions; every event time solved to the second.',
  };
  // dial print: modern Selene type, or a classic heavy-sans / gold-serif print with stronger LCD ghosting (Arc watch)
  const syncDialSeg = () => document.querySelectorAll('#dialSeg button').forEach((b) => b.classList.toggle('on', b.dataset.dial === store.get('dialText', 'modern')));
  $('#dialSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    store.set('dialText', b.dataset.dial); syncDialSeg(); mount(faceId); applyOpts(); frame();
  });
  syncDialSeg();
  $('#engineSeg').innerHTML = MOD.ENGINES.map(([id, label]) => `<button data-engine="${id}">${label}<small>${ENGINE_SUB[id]}</small></button>`).join('');
  function markEngine() {
    document.querySelectorAll('#engineSeg button').forEach((b) => b.classList.toggle('on', b.dataset.engine === mod.s.engine));
    $('#engineNote').textContent = ENGINE_NOTE[mod.s.engine] || '';
  }
  $('#engineSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.dataset.engine === mod.s.engine) return;
    mod.s.engine = b.dataset.engine; mod._cur.key = null; mod.save(); markEngine(); lastPanel = -1e9; frame();
  });
  markEngine();

  // ------------------------------------------------------------------ watch log: readings from a real watch vs GMW-15 logic
  const LOG_FIELDS = ['age', 'rise', 'set', 0, 1, 2, 3];
  const LOG_NAME = { age: 'Age', rise: 'Sunrise', set: 'Sunset', 0: 'Moon −1', 1: 'Moon −2', 2: 'Moon −3', 3: 'Moon −4' };
  const LOG_CSV = { age: 'moon_age', rise: 'sunrise', set: 'sunset', 0: 'moon_ha18', 1: 'moon_ha0', 2: 'moon_ha6', 3: 'moon_ha12' };
  const inputOf = (f) => $('#lg_' + (typeof f === 'number' ? 'm' + f : f));
  let wlog = store.get('watchlog', []);
  if (!Array.isArray(wlog)) wlog = [];
  const saveLog = () => store.set('watchlog', wlog);
  const dayOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const isoOf = (dayLocal) => new Date(dayLocal).toISOString().slice(0, 10);
  const p2 = (n) => String(n).padStart(2, '0');
  const hm = (min) => (min === 'none' ? '-:--' : `${Math.floor(min / 60)}:${p2(min % 60)}`);
  /** As the watch shows it: 12 h with a/p unless the watch is set to 24 h. */
  const hmw = (min) => { if (min === 'none' || mod.s.h24) return hm(min); const h = Math.floor(min / 60); return `${h % 12 || 12}:${p2(min % 60)}${h < 12 ? 'a' : 'p'}`; };
  const hms = (min) => { if (min === null) return ''; const s = Math.round((((min % 1440) + 1440) % 1440) * 60); return `${p2(Math.floor(s / 3600) % 24)}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}`; };
  const wrapMin = (x) => ((x + 720) % 1440 + 1440) % 1440 - 720;
  /** What GMW-15 logic would put on the LCD for a log entry (times as minutes after local midnight, 'none' = -:--),
   *  plus the exact GMW-15 and modern values. */
  function modelFor(e) {
    const day = dayOf(e.date), loc = { lat: e.lat, lon: e.lon, tzMin: e.tzMin };
    const g = mod.dayData(day, 'gmw15', loc), m = mod.dayData(day, 'modern', loc);
    const disp = (t) => (t === null ? 'none' : ((Math.round((A.round5(t) + e.tzMin * MIN - day) / MIN) % 1440) + 1440) % 1440);
    const exact = (t) => (t === null ? null : (t + e.tzMin * MIN - day) / MIN);
    const out = { age: { disp: Math.floor(g.age * 10 + 1e-6) / 10, exact: g.age, modern: m.age } };
    for (const f of LOG_FIELDS.slice(1)) { const a = pick(g, f), b = pick(m, f); out[f] = { disp: disp(a), exact: exact(a), modern: exact(b) }; }
    return out;
  }
  /** Parse "7:10", "7:10a", "5:20 pm", "17:20", "1720"; "-" / "-:--" = no event; blank = not read (null).
   *  Without a/p, a 1–12 hour is put in whichever half of the day is nearer the model's value. */
  function parseTime(str, model) {
    const s = str.trim().toLowerCase();
    if (!s) return null;
    if (/^-+(:-+)?$/.test(s)) return 'none';
    const m = s.match(/^(\d{1,2})[:.]?(\d{2})\s*([ap])?\.?(m\.?)?$/);
    if (!m) return undefined;
    let h = +m[1]; const mi = +m[2];
    if (h > 23 || mi > 59) return undefined;
    if (m[3]) { if (h < 1 || h > 12) return undefined; return (h % 12 + (m[3] === 'p' ? 12 : 0)) * 60 + mi; }
    let v = h * 60 + mi;
    if (h >= 1 && h <= 12 && typeof model === 'number' && Math.abs(wrapMin(v + 720 - model)) < Math.abs(wrapMin(v - model))) v = (v + 720) % 1440;
    return v;
  }
  let msgTimer = 0;
  const say = (t) => { $('#lgMsg').textContent = t; clearTimeout(msgTimer); msgTimer = setTimeout(() => { $('#lgMsg').textContent = ''; }, 3500); };
  function renderLog() {
    $('#logCount').textContent = wlog.length;
    let total = 0, hit = 0;
    const items = wlog.map((e, i) => {
      const md = modelFor(e), miss = [];
      let n = 0, ok = 0;
      for (const f of LOG_FIELDS) {
        const v = e.v[f];
        if (v === null || v === undefined) continue;
        n++;
        const d = md[f].disp;
        if (f === 'age') { if (Math.abs(v - d) < 0.05) ok++; else miss.push(`${LOG_NAME[f]} ${v.toFixed(1)} vs ${d.toFixed(1)}`); continue; }
        if (v === d) { ok++; continue; }
        const delta = v !== 'none' && d !== 'none' ? ` (${signed(wrapMin(v - d), 'm')})` : '';
        miss.push(`${LOG_NAME[f]} ${hmw(v)} vs ${hmw(d)}${delta}`);
      }
      total += n; hit += ok;
      return `<div class="logitem"><div class="t"><b>${e.date}</b><span>${placeStr(e.lat, e.lon)} · ${gmtStr(e.tzMin)}</span>`
        + `<span class="${ok === n ? 'ok' : 'miss'}">${ok}/${n}</span><button data-del="${i}" aria-label="Delete reading">×</button></div>`
        + (miss.length ? `<div class="miss">${miss.join(' · ')}</div>` : '') + '</div>';
    }).reverse();
    $('#lgList').innerHTML = (wlog.length ? `<div class="foot">${hit} of ${total} readings match GMW-15 logic exactly (watch vs model shown for the rest).</div>` : '') + items.join('');
  }
  const logBox = $('#logBox');
  logBox.addEventListener('toggle', () => { if (logBox.open && !$('#lg_date').value) $('#lg_date').value = isoOf(dayShown(nowSim())); });
  $('#lgFill').addEventListener('click', () => {
    const date = $('#lg_date').value || isoOf(dayShown(nowSim()));
    $('#lg_date').value = date;
    const md = modelFor({ date, lat: G.wholeDeg(mod.s.lat), lon: G.wholeDeg(mod.s.lon), tzMin: mod.s.tzMin });
    inputOf('age').value = md.age.disp.toFixed(1);
    for (const f of LOG_FIELDS.slice(1)) inputOf(f).value = md[f].disp === 'none' ? '-' : hmw(md[f].disp);
    say('Filled with what GMW-15 logic shows — change what your watch shows differently.');
  });
  $('#lgAdd').addEventListener('click', () => {
    const date = $('#lg_date').value;
    if (!date) return say('Pick a date first.');
    const e = { date, tzMin: mod.s.tzMin, lat: G.wholeDeg(mod.s.lat), lon: G.wholeDeg(mod.s.lon), v: {}, at: Date.now() };
    const md = modelFor(e);
    let any = false;
    for (const f of LOG_FIELDS) {
      const raw = inputOf(f).value;
      let v;
      if (f === 'age') { v = raw.trim() === '' ? null : Number(raw.trim().replace(',', '.')); if (v !== null && !(v >= 0 && v < 30)) v = undefined; }
      else v = parseTime(raw, md[f].disp);
      if (v === undefined) { inputOf(f).focus(); return say(`Couldn't read ${LOG_NAME[f]}.`); }
      e.v[f] = v;
      if (v !== null) any = true;
    }
    if (!any) return say('Enter at least one reading.');
    wlog.push(e); saveLog(); renderLog();
    for (const f of LOG_FIELDS) inputOf(f).value = '';
    say('Saved.');
  });
  $('#lgList').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-del]'); if (!b) return;
    wlog.splice(+b.dataset.del, 1); saveLog(); renderLog();
  });
  let clearArmed = 0;
  $('#lgClear').addEventListener('click', () => {
    if (!wlog.length) return;
    if (performance.now() - clearArmed > 3000) { clearArmed = performance.now(); return say('Tap “Clear log” again to delete every reading.'); }
    wlog = []; saveLog(); renderLog(); clearArmed = 0; say('Log cleared.');
  });
  $('#lgCsv').addEventListener('click', () => {
    if (!wlog.length) return say('Nothing logged yet.');
    const rows = [['date', 'gmt_offset_min', 'lat', 'lon', 'field', 'watch', 'gmw15_display', 'gmw15_exact', 'modern_exact', 'match']];
    for (const e of wlog) {
      const md = modelFor(e);
      for (const f of LOG_FIELDS) {
        const v = e.v[f], r = md[f];
        if (v === null || v === undefined) continue;
        if (f === 'age') rows.push([e.date, e.tzMin, e.lat, e.lon, LOG_CSV[f], v.toFixed(1), r.disp.toFixed(1), r.exact.toFixed(3), r.modern.toFixed(3), Math.abs(v - r.disp) < 0.05 ? 1 : 0]);
        else rows.push([e.date, e.tzMin, e.lat, e.lon, LOG_CSV[f], hm(v), hm(r.disp), hms(r.exact), hms(r.modern), v === r.disp ? 1 : 0]);
      }
    }
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n') + '\n'], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'selene-watch-log.csv';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  renderLog();

  // logo
  $('#logo').innerHTML = `<svg viewBox="0 0 272 40">${F.text('brand', 'SELENE', 0, 34, 30, { track: 0.18, attrs: 'fill="#e8edf5"' })}</svg>`;

  // first-run: if no saved settings, default to the device's time zone & a sensible city
  if (!store.get('settings', null)) {
    const zone = (Intl.DateTimeFormat().resolvedOptions().timeZone || '');
    const idx = CITIES.findIndex((c) => c[3] === zone);
    if (idx >= 0) { Object.assign(mod.s, { lat: CITIES[idx][1], lon: CITIES[idx][2] }); citySel.value = String(idx); }
    mod.save();
  }
  mount(faceId);
})();
