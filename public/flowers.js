/*
 * Flowers For Her - web version.
 *
 * A calico cat walks in, says the name in a comic speech bubble and walks
 * away; then a 3D bouquet of lilies grows and blooms. Everything is drawn as
 * coloured ASCII characters on a <canvas>.
 *
 * URL options:  ?say=Asmaa!   ?message=For%20you   ?intro=0   ?tint=0.45   ?seed=7   ?music=0   ?yt=VIDEO_ID
 * Music: "Heartbeat" (invisible YouTube player) starts together with the flowers (volume: top right).
 * Keys: Space = pause, R = restart. The "Re-bloom" button regrows the flowers; the little
 * round button turns the lily bouquet into a bunch of yellow tulips and back.
 */
"use strict";

(() => {
  const TAU = Math.PI * 2;
  const params = new URLSearchParams(location.search);
  const SAY = params.has("say") ? params.get("say") : "Asmaa!";
  const MESSAGE = params.get("message") || "";
  const INTRO = SAY !== "" && params.get("intro") !== "0";
  const TINT = Math.min(1, Math.max(0, parseFloat(params.get("tint") || "0.45")));
  const SEED = parseInt(params.get("seed") || "7", 10) || 7;

  // ------------------------------------------------------------------ chars
  const RAMP = ".:-=+*#%@";
  const STAR_CHARS = ".'+*";
  const CHARS = [" "];
  const charIndex = (ch) => {
    let i = CHARS.indexOf(ch);
    if (i < 0) { CHARS.push(ch); i = CHARS.length - 1; }
    return i;
  };
  const RAMP_IDX = Array.from(RAMP, charIndex);
  Array.from("-=.oO" + MESSAGE, charIndex);   // dust, speed lines, message: known before the first frame
  const STAR_IDX = Array.from(STAR_CHARS, charIndex);
  for (const ch of SAY + MESSAGE + "-#@") charIndex(ch);

  // ---------------------------------------------------------------- helpers
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const smoothstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1e-9; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // ---------------------------------------------------------------- palette
  // lily colours: petal middle, petal edge, throat, speckles
  const PALETTE = [
    [[236, 64, 140], [255, 228, 240], [236, 240, 160], [130, 15, 60]],    // stargazer pink
    [[252, 252, 250], [255, 255, 255], [214, 238, 150], [205, 110, 140]], // white
    [[250, 150, 196], [255, 232, 244], [246, 240, 175], [185, 55, 110]],  // soft pink
    [[252, 168, 118], [255, 226, 196], [250, 225, 140], [165, 65, 35]],   // peach
    [[250, 214, 84], [255, 244, 176], [240, 232, 120], [170, 90, 30]],    // yellow
    [[244, 98, 122], [255, 200, 212], [250, 222, 150], [140, 25, 45]],    // rose
  ];
  const BUD_GREEN = [140, 190, 100];
  const RIBBON = [245, 120, 170];
  const BLOOM_TIME = 3.5;

  // ================================================================ bouquet
  const NU = 36, NV = 13, NT = 120, NA = 6, NS = 60, NVL = 9;
  const STEM_COS = Float64Array.from({ length: NA }, (_, a) => Math.cos(a * TAU / NA));
  const STEM_SIN = Float64Array.from({ length: NA }, (_, a) => Math.sin(a * TAU / NA));
  const STAMEN_OFF = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
                      [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0]];

  function makeBouquet(seed) {
    const rnd = mulberry32(seed * 9973 + 1);
    const U = (a, b) => a + (b - a) * rnd();
    const heads = [
      [0.0, 0.8, 0.72, 0, 1.0], [-0.98, 0.42, 0.66, 2, 1.0], [0.98, 0.48, 0.66, 1, 1.0],
      [-0.5, -0.3, 0.7, 1, 1.0], [0.52, -0.26, 0.7, 0, 1.0], [-1.3, -0.62, 0.58, 3, 1.0],
      [1.3, -0.58, 0.58, 2, 1.0],
      [-0.5, 1.55, 0.36, 5, 0.38], [0.6, 1.5, 0.36, 4, 0.3],          // half-open buds
      [-1.55, 1.05, 0.32, 0, 0.08], [1.55, 1.1, 0.32, 3, 0.08], [0.05, 1.85, 0.3, 2, 0.06],
    ];
    const F = heads.length;
    const b = { F, head0: [], axis0: [], size: [], emax: [], base: [], edge: [], throat: [], speck: [],
                phase: [], petalRot: [], windPhase: [], stemBase: [], stemCol: [], ref: [] };
    for (const [hx, hy, sz, ci, em] of heads) {
      const bud = em < 0.5 ? 1 : 0;
      const hz = 0.25 - 0.22 * hy + U(-0.05, 0.05);
      b.head0.push([hx, 2.55 + hy, hz]);
      const a0 = norm3([hx * (0.28 + bud * 0.2), hy * 0.3 + 0.2 + bud * 0.7, 1 - bud * 0.55]);
      b.axis0.push(a0);
      b.ref.push(norm3(cross3(a0, Math.abs(a0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])));   // fixed once, at rest
      b.size.push(sz); b.emax.push(em);
      const p = PALETTE[ci];
      b.base.push(p[0]); b.edge.push(p[1]); b.throat.push(p[2]); b.speck.push(p[3]);
      b.petalRot.push(U(0, TAU)); b.windPhase.push(U(0, TAU));
      b.stemBase.push([U(-0.07, 0.07), 0, U(-0.07, 0.07)]);
      const k = U(0.85, 1.15);
      b.stemCol.push([60 * k, 140 * k, 50 * k]);
    }
    // lilies open one after another, from the middle outwards
    const order = heads.map((h, i) => i).sort((i, j) =>
      Math.hypot(heads[i][0], heads[i][1] - 0.3) - Math.hypot(heads[j][0], heads[j][1] - 0.3));
    order.forEach((i, k) => { b.phase[i] = 2.6 + k * 0.45; });

    // petal grids
    b.u = Float32Array.from({ length: NU }, (_, i) => i / (NU - 1));
    b.v = Float32Array.from({ length: NV }, (_, i) => -1 + 2 * i / (NV - 1));
    b.theta = b.u.map((u) => 0.3 * Math.PI + 0.45 * Math.PI * u * u);
    b.cr = new Float32Array(NU); b.cz = new Float32Array(NU);
    let sr = 0, sz = 0;
    for (let i = 0; i < NU; i++) {
      sr += Math.sin(b.theta[i]); sz += Math.cos(b.theta[i]);
      b.cr[i] = sr / (NU - 1); b.cz[i] = sz / (NU - 1);
    }
    // per-row / per-column petal factors that never change (computed once, not per frame)
    b.Rp = Float64Array.from(b.u, (u) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.85))), 0.75));
    b.Wp = Float64Array.from(b.u, (u) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.65))), 0.85));
    b.cth = Float64Array.from(b.theta, (th) => Math.cos(th));
    b.sth = Float64Array.from(b.theta, (th) => Math.sin(th));
    b.cdv = Float64Array.from(b.v, (v) => Math.cos(v * (Math.PI / 6) * 1.04));
    b.sdv = Float64Array.from(b.v, (v) => Math.sin(v * (Math.PI / 6) * 1.04));
    const alt = [1, 0.8, 1, 0.8, 1, 0.8];
    b.wf = alt.map((a) => 1.8 - a);
    b.lf = alt.map((a) => 0.96 + 0.04 * (a - 0.8) / 0.2);
    b.rf = b.lf.slice();
    b.speckMask = new Uint8Array(F * 6 * NU * NV);
    for (let f = 0; f < F; f++) for (let k = 0; k < 6; k++) for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const u = b.u[i], v = b.v[j];
      b.speckMask[((f * 6 + k) * NU + i) * NV + j] = rnd() < 0.09 && u > 0.1 && u < 0.5 && Math.abs(v) < 0.6 ? 1 : 0;
    }
    // petal colours (pale edges, throat) per flower, row and column: also fixed
    b.pcol = new Float64Array(F * NU * NV * 3);
    for (let f = 0; f < F; f++) for (let i = 0; i < NU; i++) {
      const tb = Math.pow(clamp(1 - b.u[i] / 0.32, 0, 1), 1.4);
      for (let j = 0; j < NV; j++) {
        const em = EM[j], q = ((f * NU + i) * NV + j) * 3;
        for (let c = 0; c < 3; c++) b.pcol[q + c] = (b.base[f][c] * (1 - em) + b.edge[f][c] * em) * (1 - tb) + b.throat[f][c] * tb;
      }
    }

    // leaves
    const NL = 16;
    b.leaves = [];
    for (let k = 0; k < NL; k++) {
      const az = k * TAU / NL + U(-0.15, 0.15), ly = U(0.1, 0.7), lr = 0.06 + 0.12 * ly;
      const c = U(0.8, 1.25);
      b.leaves.push({
        anchor: [lr * Math.cos(az), ly, lr * Math.sin(az)], dir: [Math.cos(az), 0, Math.sin(az)],
        len: U(0.8, 1.5), rise: U(0.9, 1.7), w: U(0.07, 0.12), twist: U(-1.2, 1.2),
        col: [45 * c, 130 * c, 50 * c], phase: U(0, TAU),
      });
    }
    return b;
  }

  // how much of the pale edge colour shows at each point across a petal
  const EM = Float32Array.from({ length: NV }, (_, j) =>
    Math.pow(clamp(Math.abs(-1 + 2 * j / (NV - 1)) * 1.15, 0, 1), 1.6) * 0.85);

  // ---- point buffer (positions, normals, colours, fixed brightness, object id)
  const CAP = 90000;
  const PP = new Float32Array(CAP * 3), PN = new Float32Array(CAP * 3), PC = new Float32Array(CAP * 3);
  const PF = new Float32Array(CAP), PID = new Int16Array(CAP);
  let np = 0;
  function add(x, y, z, nx, ny, nz, r, g, bl, fl, id) {
    if (np >= CAP) return;
    const k = np * 3;
    PP[k] = x; PP[k + 1] = y; PP[k + 2] = z;
    PN[k] = nx; PN[k + 1] = ny; PN[k + 2] = nz;
    PC[k] = r; PC[k + 1] = g; PC[k + 2] = bl;
    PF[np] = fl; PID[np] = id; np++;
  }
  // a surface grid in GP/GC (n1 x n2); normals from neighbouring points
  const GP = new Float32Array(2048 * 3), GC = new Float32Array(2048 * 3);
  function emitGrid(n1, n2, fl, id) {
    for (let i = 0; i < n1; i++) {
      const i0 = i > 0 ? i - 1 : i, i1 = i < n1 - 1 ? i + 1 : i;
      for (let j = 0; j < n2; j++) {
        const j0 = j > 0 ? j - 1 : j, j1 = j < n2 - 1 ? j + 1 : j;
        const a = (i1 * n2 + j) * 3, bb = (i0 * n2 + j) * 3, c = (i * n2 + j1) * 3, d = (i * n2 + j0) * 3;
        const ux = GP[a] - GP[bb], uy = GP[a + 1] - GP[bb + 1], uz = GP[a + 2] - GP[bb + 2];
        const vx = GP[c] - GP[d], vy = GP[c + 1] - GP[d + 1], vz = GP[c + 2] - GP[d + 2];
        const k = (i * n2 + j) * 3;
        add(GP[k], GP[k + 1], GP[k + 2], uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx,
            GC[k], GC[k + 1], GC[k + 2], fl, id);
      }
    }
  }

  function bouquetPoints(B, t) {
    np = 0;
    const F = B.F;
    const g = smoothstep(t / 3.0);
    const heads = [], axes = [];

    // ---- stems
    for (let f = 0; f < F; f++) {
      const wp = B.windPhase[f], hy = B.head0[f][1] / 3;
      const wind = [(0.045 * Math.sin(1.1 * t + wp) + 0.015 * Math.sin(2.3 * t + 2 * wp)) * hy,
                    0.012 * Math.sin(1.7 * t + wp) * hy, 0.03 * Math.sin(0.9 * t + 1.7 * wp) * hy];
      const P3 = [B.head0[f][0] + wind[0], B.head0[f][1] + wind[1], B.head0[f][2] + wind[2]];
      const ax = norm3([B.axis0[f][0] + wind[0] * 0.8, B.axis0[f][1] + wind[1] * 0.8, B.axis0[f][2] + wind[2] * 0.8]);
      axes.push(ax);
      const P0 = B.stemBase[f];
      const P2 = [P3[0] - ax[0] * 0.3, P3[1] - ax[1] * 0.3 - 0.7, P3[2] - ax[2] * 0.3];
      const P1 = [0.08 * P3[0] + P0[0] * 0.5, 0.95, 0.08 * P3[2] + P0[2] * 0.5];
      // plain numbers instead of little arrays: this loop runs ~1500 times a frame
      let bx = P0[0], by = P0[1], bz = P0[2];
      const sc = B.stemCol[f];
      for (let j = 0; j < NT; j++) {
        const T = j / (NT - 1) * g, s1 = 1 - T;
        const w0 = s1 * s1 * s1, w1 = 3 * s1 * s1 * T, w2 = 3 * s1 * T * T, w3 = T * T * T;
        const k0 = 3 * s1 * s1, k1 = 6 * s1 * T, k2 = 3 * T * T;
        bx = w0 * P0[0] + w1 * P1[0] + w2 * P2[0] + w3 * P3[0];
        by = w0 * P0[1] + w1 * P1[1] + w2 * P2[1] + w3 * P3[1];
        bz = w0 * P0[2] + w1 * P1[2] + w2 * P2[2] + w3 * P3[2];
        let dx = k0 * (P1[0] - P0[0]) + k1 * (P2[0] - P1[0]) + k2 * (P3[0] - P2[0]);
        let dy = k0 * (P1[1] - P0[1]) + k1 * (P2[1] - P1[1]) + k2 * (P3[1] - P2[1]);
        let dz = k0 * (P1[2] - P0[2]) + k1 * (P2[2] - P1[2]) + k2 * (P3[2] - P2[2]);
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9; dx /= dl; dy /= dl; dz /= dl;
        const nl = Math.sqrt(dy * dy + dx * dx) || 1e-9, nx = dy / nl, ny = -dx / nl;      // normal = (dy, -dx, 0)
        const qx = -dz * ny, qy = dz * nx, qz = dx * ny - dy * nx;                         // binormal = d x n
        const rad = 0.028 - 0.01 * T, cs = 0.7 + 0.4 * T;
        for (let a = 0; a < NA; a++) {
          const ca = STEM_COS[a], sa = STEM_SIN[a];
          const rx = ca * nx + sa * qx, ry = ca * ny + sa * qy, rz = sa * qz;
          add(bx + rad * rx, by + rad * ry, bz + rad * rz, rx, ry, rz, sc[0] * cs, sc[1] * cs, sc[2] * cs, -1, 100 + f);
        }
      }
      heads.push([bx, by, bz]);
    }

    // ---- leaves
    B.leaves.forEach((L, li) => {
      const d = L.dir, side = norm3(cross3(d, [0, 1, 0]));
      const ln = L.len * g, lw = Math.sin(1.2 * t + L.phase);
      for (let i = 0; i < NS; i++) {
        const s = i / (NS - 1);
        const h = ln * (L.rise * s - (L.rise + 0.1) * s * s);
        const w = L.w * g * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(s, 0.6))), 0.8);
        const tw = L.twist * s, ct = Math.cos(tw), st = Math.sin(tw);
        const sway = s * s * ln * lw;
        for (let j = 0; j < NVL; j++) {
          const v = -1 + 2 * j / (NVL - 1);
          const k = (i * NVL + j) * 3;
          const lift = 0.35 * w * v * v;
          GP[k] = L.anchor[0] + d[0] * ln * s + ct * side[0] * v * w + 0.05 * sway;
          GP[k + 1] = L.anchor[1] + h + st * v * w + lift;
          GP[k + 2] = L.anchor[2] + d[2] * ln * s + ct * side[2] * v * w + 0.03 * sway;
          const m = Math.abs(v) < 0.12 ? 1.3 : 0.9 + 0.2 * (1 - Math.abs(v));
          GC[k] = L.col[0] * m; GC[k + 1] = L.col[1] * m; GC[k + 2] = L.col[2] * m;
        }
      }
      emitGrid(NS, NVL, -1, 200 + li);
    });

    // ---- lily heads
    const hs = smoothstep((g - 0.55) / 0.45);
    if (hs > 0) {
      for (let f = 0; f < F; f++) {
        const ax = axes[f], hd = heads[f];
        const breathe = 1 - 0.035 * (0.5 + 0.5 * Math.sin(1.3 * t + B.windPhase[f]));
        const e = smoothstep((t - B.phase[f]) / BLOOM_TIME) * B.emax[f] * breathe;
        const L = B.size[f] * hs;
        // petal frame: the lily's resting frame carried along as it sways (never re-picked per
        // frame, which used to flip one lily's petals round whenever its tilt crossed a threshold)
        const r = B.ref[f], rd = r[0] * ax[0] + r[1] * ax[1] + r[2] * ax[2];
        const e1 = norm3([r[0] - ax[0] * rd, r[1] - ax[1] * rd, r[2] - ax[2] * rd]), e2 = cross3(ax, e1);
        const spk = B.speck[f];
        const gmix = (1 - e) * 0.35;
        for (let k = 0; k < 6; k++) {
          const phi = B.petalRot[f] + k * Math.PI / 3, cp = Math.cos(phi), sp = Math.sin(phi);
          // petal directions as plain numbers (arrays here were ~150 throwaway objects a frame)
          const rk0 = cp * e1[0] + sp * e2[0], rk1 = cp * e1[1] + sp * e2[1], rk2 = cp * e1[2] + sp * e2[2];
          const tk0 = -sp * e1[0] + cp * e2[0], tk1 = -sp * e1[1] + cp * e2[1], tk2 = -sp * e1[2] + cp * e2[2];
          const wf = B.wf[k], lf = B.lf[k], rf = B.rf[k];
          const LR = L * 0.31 * rf, LW = L * 0.25 * wf;
          const g1 = 1 - gmix, bg0 = BUD_GREEN[0] * gmix, bg1 = BUD_GREEN[1] * gmix, bg2 = BUD_GREEN[2] * gmix;
          const sp0 = spk[0] * g1 + bg0, sp1 = spk[1] * g1 + bg1, sp2 = spk[2] * g1 + bg2;
          const mrow = (f * 6 + k) * NU;
          for (let i = 0; i < NU; i++) {
            const u = B.u[i], cth = B.cth[i], sth = B.sth[i];
            const R = LR * B.Rp[i], wdt = LW * B.Wp[i], Cc = L * 1.05 * lf * u;
            const Aoi = L * lf * (0.06 + B.cr[i]), Coi = L * lf * B.cz[i];
            const mi = (mrow + i) * NV, pi = (f * NU + i) * NV;
            for (let j = 0; j < NV; j++) {
              const v = B.v[j];
              const Ac = R * B.cdv[j], Bc = R * B.sdv[j];
              const gr = 0.3 * wdt * v * v;
              const Ao = Aoi - cth * gr, Bo = v * wdt, Co = Coi + sth * gr;
              const A = Ac + (Ao - Ac) * e, Bb = Bc + (Bo - Bc) * e, C = Cc + (Co - Cc) * e;
              const q = (i * NV + j) * 3;
              GP[q] = hd[0] + A * rk0 + Bb * tk0 + C * ax[0];
              GP[q + 1] = hd[1] + A * rk1 + Bb * tk1 + C * ax[1];
              GP[q + 2] = hd[2] + A * rk2 + Bb * tk2 + C * ax[2];
              if (B.speckMask[mi + j]) { GC[q] = sp0; GC[q + 1] = sp1; GC[q + 2] = sp2; }
              else {
                const pc = (pi + j) * 3;
                GC[q] = B.pcol[pc] * g1 + bg0; GC[q + 1] = B.pcol[pc + 1] * g1 + bg1; GC[q + 2] = B.pcol[pc + 2] * g1 + bg2;
              }
            }
          }
          emitGrid(NU, NV, -1, f);
        }

        // stamens + pistil
        if (e > 0.2) {
          const sz = B.size[f] * hs;
          const Ls = sz * 0.72 * e, Lp = sz * 0.7 * e;
          const OFF = STAMEN_OFF;
          for (let k = 0; k < 6; k++) {
            const ph = B.petalRot[f] + k * Math.PI / 3 + Math.PI / 6, cph = Math.cos(ph), sph = Math.sin(ph);
            const rs0 = cph * e1[0] + sph * e2[0], rs1 = cph * e1[1] + sph * e2[1], rs2 = cph * e1[2] + sph * e2[2];
            let ex = hd[0], ey = hd[1], ez = hd[2];
            for (let i = 0; i < 18; i++) {
              const s = i / 17, a = Ls * 0.8 * s, r = Ls * 0.62 * Math.pow(s, 1.4);
              ex = hd[0] + ax[0] * a + rs0 * r; ey = hd[1] + ax[1] * a + rs1 * r; ez = hd[2] + ax[2] * a + rs2 * r;
              add(ex, ey, ez, 0, 0, 0, 215, 235, 170, 0.85, f);
            }
            for (let o = 0; o < OFF.length; o++) add(ex + OFF[o][0] * 0.032 * sz, ey + OFF[o][1] * 0.032 * sz, ez + OFF[o][2] * 0.032 * sz,
                                                     0, 0, 0, 190, 80, 30, 0.7, f);
          }
          let tx = hd[0], ty = hd[1], tz = hd[2];
          for (let i = 0; i < 18; i++) {
            const s = i / 17;
            tx = hd[0] + ax[0] * Lp * s + e1[0] * 0.08 * Lp * s * s;
            ty = hd[1] + ax[1] * Lp * s + e1[1] * 0.08 * Lp * s * s;
            tz = hd[2] + ax[2] * Lp * s + e1[2] * 0.08 * Lp * s * s;
            add(tx, ty, tz, 0, 0, 0, 200, 225, 140, 0.75, f);
          }
          for (let o = 0; o < 5; o++) add(tx + OFF[o][0] * 0.03 * sz, ty + OFF[o][1] * 0.03 * sz, tz + OFF[o][2] * 0.03 * sz,
                                          0, 0, 0, 120, 155, 60, 0.55, f);
        }
      }
    }

    // ---- ribbon bow
    if (g > 0.3) {
      const k = smoothstep((g - 0.3) / 0.5), rad = 0.15 * k, bc = [0, 1.05, 0];
      for (let a = 0; a < 56; a++) {
        const ca = Math.cos(a * TAU / 56), sa = Math.sin(a * TAU / 56);
        for (let h = 0; h < 6; h++) {
          const hh = (-0.07 + 0.14 * h / 5) * k;
          add(bc[0] + ca * rad, bc[1] + hh, bc[2] + sa * rad, ca, 0, sa, RIBBON[0], RIBBON[1], RIBBON[2], -1, 300);
        }
      }
      const fr = [bc[0], bc[1], bc[2] + rad + 0.06];
      // the two loops: plain numbers, no little arrays (these made ~1000 throwaway objects a
      // frame, and cleaning them up caused small stutters on slow phones)
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        for (let i = 0; i < 48; i++) {
          const la = i * TAU / 47, cl = Math.cos(la), sl = Math.sin(la);
          let tx = sgn * 0.21 * sl, ty = 0.13 * cl;
          const tl = Math.sqrt(tx * tx + ty * ty) || 1e-9; tx /= tl; ty /= tl;
          const sx = ty, sy = -tx;                       // side = tangent turned 90 degrees
          for (let j = 0; j < 8; j++) {
            const ta = j * TAU / 8, ct = Math.cos(ta), st = Math.sin(ta);
            const n0 = ct * sx, n1 = ct * sy, n2 = st;
            add(fr[0] + sgn * 0.21 * (1 - cl) * k + 0.045 * k * n0, fr[1] + 0.13 * sl * k + 0.045 * k * n1,
                fr[2] + 0.03 + 0.045 * k * n2, n0, n1, n2, RIBBON[0] * 1.05, RIBBON[1] * 1.05, RIBBON[2] * 1.05, -1, 301);
          }
        }
        for (let i = 0; i < 30; i++) {
          const s2 = i / 29;
          for (let j = 0; j < 5; j++) {
            const w2 = -1 + j / 2, q = (i * 5 + j) * 3;
            GP[q] = fr[0] + sgn * (0.05 + 0.12 * s2) * k + 0.035 * w2 * k;
            GP[q + 1] = fr[1] - 0.42 * s2 * k;
            GP[q + 2] = fr[2] + 0.02 + 0.04 * Math.sin(s2 * 6 + t) * s2;
            GC[q] = RIBBON[0] * 0.95; GC[q + 1] = RIBBON[1] * 0.95; GC[q + 2] = RIBBON[2] * 0.95;
          }
        }
        emitGrid(30, 5, -1, 302);
      }
      for (let i = 0; i < 48; i++) {
        const la = i * TAU / 47;
        for (let j = 0; j < 8; j++) {
          add(fr[0] + 0.04 * Math.cos(la) * k, fr[1] + 0.04 * Math.sin(la) * k, fr[2] + 0.05 + 0.01 * Math.sin(j * TAU / 8),
              0, 0, 0, RIBBON[0] * 1.1, RIBBON[1] * 1.1, RIBBON[2] * 1.1, 0.85, 303);
        }
      }
    }
  }

  // ================================================================ frame grid
  let cols = 0, rows = 0, aspect = 2;
  let IDX = new Int32Array(0), RGB = new Uint8Array(0);
  let ZB = new Float32Array(0), WIN = new Int32Array(0), IG = new Int32Array(0);
  let stars = null;

  function resizeGrid(c, r) {
    cols = c; rows = r;
    IDX = new Int32Array(c * r); RGB = new Uint8Array(c * r * 3);
    ZB = new Float32Array(c * r); WIN = new Int32Array(c * r); IG = new Int32Array(c * r);
    const rnd = mulberry32(3);
    const n = Math.floor(c * r * 0.006);
    const pastel = [[255, 200, 228], [222, 208, 255], [255, 250, 236], [200, 236, 255]];
    stars = Array.from({ length: n }, () => ({
      r: Math.floor(rnd() * r), c: Math.floor(rnd() * c), ph: rnd() * TAU, sp: 0.6 + 1.6 * rnd(),
      col: pastel[Math.floor(rnd() * pastel.length)],
    }));
  }

  const setCell = (k, ci, r, g, b) => {
    IDX[k] = ci; RGB[k * 3] = clamp(r, 0, 255); RGB[k * 3 + 1] = clamp(g, 0, 255); RGB[k * 3 + 2] = clamp(b, 0, 255);
  };

  function drawStars(t) {
    for (const s of stars) {
      const b = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.sin(s.sp * t + s.ph), 3);
      const ci = STAR_IDX[Math.min(STAR_IDX.length - 1, Math.floor(b * STAR_IDX.length))];
      setCell(s.r * cols + s.c, ci, b * s.col[0] * 0.85, b * s.col[1] * 0.85, b * s.col[2] * 0.85);
    }
  }

  const LIGHT = norm3([-0.35, 0.5, 0.8]);
  const HALF = norm3([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);

  const ZS = new Float32Array(CAP);      // depth of every point (reused every frame)
  let sparkle = 12345;                   // state of the little random generator for the shimmer
  const bouquetScale = () => Math.min(rows / 4.9, cols / (3.9 * aspect));
  function drawBouquet(B, t) {
    bouquetPoints(B, t);
    shadePoints(0.22 * Math.sin(TAU * t / 20), 0.16, 2.2, bouquetScale());
  }

  // where a world point lands on the grid for a given view (same maths as shadePoints)
  function project(ay, axr, yOff, scale, X, Y, Z) {
    const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(axr), sx = Math.sin(axr);
    Y -= yOff;
    const x = cy * X + sy * Z, y = sx * sy * X + cx * Y - sx * cy * Z, z = -cx * sy * X + sx * Y + cx * cy * Z;
    const f = 12 / (12 - z);
    return [cols / 2 + x * f * scale * aspect, rows / 2 - y * f * scale];
  }

  // Turn the point buffer into coloured characters: rotate (yaw ay, tilt axr), project,
  // keep the nearest point per cell, light it, and pick a character by brightness.
  function shadePoints(ay, axr, yOff, scale) {
    const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(axr), sx = Math.sin(axr);
    // M = Rx(axr) * Ry(ay)
    const M = [cy, 0, sy, sx * sy, cx, -sx * cy, -cx * sy, sx, cx * cy];
    ZB.fill(-1e9); WIN.fill(-1);
    for (let i = 0; i < np; i++) {
      const k = i * 3, X = PP[k], Y = PP[k + 1] - yOff, Z = PP[k + 2];
      const x = M[0] * X + M[1] * Y + M[2] * Z, y = M[3] * X + M[4] * Y + M[5] * Z, z = M[6] * X + M[7] * Y + M[8] * Z;
      const f = 12 / (12 - z);
      const ix = Math.floor(cols / 2 + x * f * scale * aspect), iy = Math.floor(rows / 2 - y * f * scale);
      ZS[i] = z;
      if (ix < 0 || ix >= cols || iy < 0 || iy >= rows) continue;
      const c = iy * cols + ix;
      if (z > ZB[c]) { ZB[c] = z; WIN[c] = i; }
    }
    // ids for outlines
    for (let c = 0; c < cols * rows; c++) IG[c] = WIN[c] >= 0 ? PID[WIN[c]] : -1;
    const nr = RAMP.length;
    for (let r = 0; r < rows; r++) {
      for (let cc = 0; cc < cols; cc++) {
        const c = r * cols + cc, w = WIN[c];
        if (w < 0) continue;
        const k = w * 3;
        let br;
        if (PF[w] >= 0) br = PF[w];
        else {
          const X = PN[k], Y = PN[k + 1], Z = PN[k + 2];
          let nx = M[0] * X + M[1] * Y + M[2] * Z, ny = M[3] * X + M[4] * Y + M[5] * Z, nz = M[6] * X + M[7] * Y + M[8] * Z;
          const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1e-9; nx /= l; ny /= l; nz /= l;
          const lam = Math.abs(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
          const spec = Math.pow(Math.abs(nx * HALF[0] + ny * HALF[1] + nz * HALF[2]), 30);
          br = 0.22 + 0.78 * Math.pow(lam, 1.1) + 0.3 * spec;
        }
        br *= 0.78 + 0.22 * clamp((ZS[w] + 2) / 4, 0, 1);
        br = clamp(br, 0, 1);
        sparkle = (Math.imul(sparkle, 1664525) + 1013904223) | 0;      // cheap random, no garbage
        const jitter = (sparkle >>> 0) < 171798692 ? ((sparkle >>> 8) % 3) - 1 : 0;   // ~4% of cells
        let ri = clamp(Math.round(br * (nr - 1)) + jitter, 0, nr - 1);
        let m = 0.55 + 0.75 * br;
        // outline: a different, nearer object right next to this cell
        const z = ZB[c], id = IG[c];
        let q;
        if ((cc + 1 < cols && (q = IG[c + 1]) >= 0 && q !== id && ZB[c + 1] > z + 0.04) ||
            (cc > 0 && (q = IG[c - 1]) >= 0 && q !== id && ZB[c - 1] > z + 0.04) ||
            (r + 1 < rows && (q = IG[c + cols]) >= 0 && q !== id && ZB[c + cols] > z + 0.04) ||
            (r > 0 && (q = IG[c - cols]) >= 0 && q !== id && ZB[c - cols] > z + 0.04)) {
          ri = Math.max(ri - 3, 0); m *= 0.55;
        }
        setCell(c, RAMP_IDX[ri], PC[k] * m, PC[k + 1] * m, PC[k + 2] * m);
      }
    }
  }

  // ==================================================== the second look: yellow tulips
  // A bunch of yellow tulips wrapped in kraft paper with cream tissue and a white satin bow.
  // Cupped six-petal heads in gold, lemon, butter and sunflower yellow (two with orange
  // flamed edges): a few closed buds, most half open, some wide open showing dark stamens.
  // Broad blue-green leaves, sprigs of baby's breath, a shower of falling petals, and little
  // glints of light that twinkle on the petals.
  const TU_NU = 24, TU_NV = 11, TU_NT = 110;
  const TULIP_YOFF = 2.3;
  const TULIP_BLOOMED = 9.8;                 // seconds until they're open (the buttons come back)
  const PETAL_BURST = 9.4;                   // the bouquet has finished opening: petals start to fall
  const PETAL_G = 1.5, PETAL_DRAG = 0.55;    // falling petals: gravity, and how quickly the air slows them
  const PETAL_COL = [                        // petal colour at the base, and at the tip
    [[255, 206, 44], [255, 238, 150]], [[255, 228, 96], [255, 248, 200]], [[244, 214, 120], [255, 242, 196]],
    [[255, 184, 30], [255, 226, 110]], [[255, 160, 52], [255, 214, 90]],
  ];
  const tulipScale = () => Math.min(rows / 5.5, cols / (4.8 * aspect));
  const tulipView = (t) => [0.22 * Math.sin(TAU * t / 20), 0.16];
  const TULIP_PAL = [                        // petal body, pale tip/edge, green-yellow base
    [[255, 208, 36], [255, 238, 136], [192, 198, 58]],    // gold
    [[255, 230, 84], [255, 250, 192], [198, 210, 78]],    // lemon
    [[255, 226, 100], [255, 246, 196], [204, 206, 90]],   // butter
    [[255, 190, 28], [255, 226, 104], [188, 176, 48]],    // sunflower
  ];
  const FLAME = [255, 128, 34];
  const KRAFT = [226, 182, 122], TISSUE = [255, 248, 228], SATIN = [246, 248, 255];
  const BABY = [255, 255, 250], BABY_STEM = [150, 186, 120];

  // the tepal shape tables (outer and inner petals), shared by every tulip
  const TT = (() => {
    const u = Float64Array.from({ length: TU_NU }, (_, i) => i / (TU_NU - 1));
    const v = Float64Array.from({ length: TU_NV }, (_, j) => -1 + 2 * j / (TU_NV - 1));
    const rc = u.map((x) => Math.pow(Math.sin(Math.PI * (0.06 + 0.84 * x)), 0.75));   // closed: an egg
    const ro = u.map((x) => Math.pow(Math.sin(Math.PI * (0.06 + 0.5 * x)), 0.7) + 0.6 * x * x);   // open: a flared cup
    const cd = [new Float64Array(TU_NU * TU_NV), new Float64Array(TU_NU * TU_NV)];
    const sd = [new Float64Array(TU_NU * TU_NV), new Float64Array(TU_NU * TU_NV)];
    for (let type = 0; type < 2; type++) {
      const a0 = type ? 0.56 : 0.64;                 // half-width of a petal (radians around the cup)
      for (let i = 0; i < TU_NU; i++) {
        const x = u[i], tip = x > 0.8 ? Math.sqrt(Math.max(0, 1 - ((x - 0.8) / 0.2) ** 2)) : 1;
        const aw = a0 * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, x * 1.1))) * tip;   // rounded tip
        for (let j = 0; j < TU_NV; j++) { cd[type][i * TU_NV + j] = Math.cos(v[j] * aw); sd[type][i * TU_NV + j] = Math.sin(v[j] * aw); }
      }
    }
    return { u, v, rc, ro, cd, sd };
  })();

  function makeTulips(seed) {
    const rnd = mulberry32(seed * 7919 + 3);
    const U = (a, b) => a + (b - a) * rnd();
    // head x, y, size, colour, how far it opens, flamed edges
    const H = [                              // a full dome: buds on top, open cups lower down
      [0.02, 4.08, 0.95, 1, 0.12, 0],
      [-0.56, 3.8, 1.0, 0, 0.45, 0], [0.58, 3.78, 1.0, 2, 0.35, 0],
      [-1.08, 3.45, 1.0, 3, 0.6, 0], [0.0, 3.48, 1.08, 0, 0.55, 0], [1.1, 3.42, 1.0, 1, 0.7, 1],
      [-1.5, 3.05, 0.95, 1, 0.3, 0], [-0.55, 3.12, 1.08, 2, 0.8, 0], [0.56, 3.1, 1.08, 3, 0.5, 0], [1.52, 3.02, 0.95, 0, 0.15, 0],
      [-1.0, 2.75, 1.1, 0, 0.45, 1], [0.0, 2.78, 1.15, 2, 1.0, 0], [1.02, 2.72, 1.1, 1, 0.85, 0],
      [-1.45, 2.42, 1.0, 2, 0.65, 0], [-0.5, 2.45, 1.12, 3, 0.35, 0], [0.5, 2.42, 1.12, 1, 0.6, 0], [1.46, 2.4, 1.0, 0, 0.25, 1],
    ];
    const F = H.length;
    const b = { F, head0: [], axis0: [], ref: [], size: [], emax: [], rot: [], phase: [], windPhase: [], stemBase: [], stemCol: [], start: new Int32Array(F) };
    b.col = new Float32Array(F * 2 * TU_NU * TU_NV * 3);
    H.forEach(([x, y, sz, ci, em, flame], f) => {
      const z = 0.36 - 0.3 * (y - 3.3) - 0.14 * x * x + U(-0.06, 0.06);
      b.head0.push([x, y, z]);
      const a0 = norm3([x * 0.45, (y - 1.0) * 0.5 + 0.6, z * 0.9 + 0.35]);   // facing out of the dome
      b.axis0.push(a0);
      b.ref.push(norm3(cross3(a0, Math.abs(a0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])));
      b.size.push(sz); b.emax.push(em); b.rot.push(U(0, TAU)); b.windPhase.push(U(0, TAU));
      b.stemBase.push([U(-0.09, 0.09), 0.12, U(-0.09, 0.09)]);
      const k = U(0.88, 1.12);
      b.stemCol.push([112 * k, 172 * k, 84 * k]);
      const p = TULIP_PAL[ci];
      for (let type = 0; type < 2; type++) for (let i = 0; i < TU_NU; i++) for (let j = 0; j < TU_NV; j++) {
        const u = TT.u[i], v = TT.v[j];
        const base = smoothstep((0.22 - u) / 0.22), pale = Math.min(1, 0.55 * Math.pow(u, 2.2) + 0.28 * v * v);
        const vein = 1 + 0.07 * Math.cos(v * Math.PI * 3.5) - 0.05 * (1 - u);
        const fl = flame ? 0.7 * smoothstep((u - 0.6) / 0.4) * (0.45 + 0.55 * v * v) : 0;
        const q = ((((f * 2 + type) * TU_NU) + i) * TU_NV + j) * 3;
        for (let c = 0; c < 3; c++) {
          let col = p[0][c] + (p[1][c] - p[0][c]) * pale;
          col = col * (1 - base) + p[2][c] * base;
          col = col * (1 - fl) + FLAME[c] * fl;
          b.col[q + c] = col * vein * (type ? 0.95 : 1) * 1.18;   // a little over 255: stays golden in shade
        }
      }
    });
    const order = H.map((h, i) => i).sort((i, j) => Math.hypot(H[i][0], H[i][1] - 3.4) - Math.hypot(H[j][0], H[j][1] - 3.4));
    order.forEach((i, k) => { b.phase[i] = 2.6 + k * 0.3; });

    // broad blue-green leaves rising out of the paper
    b.leaves = [];
    // (around the sides and back, so the paper stays in view at the front)
    for (let k = 0; k < 10; k++) {
      const front = k >= 8;
      const az = front ? Math.PI / 2 + (k === 8 ? -1.15 : 1.15) : -Math.PI / 2 + (k / 7 - 0.5) * 3.9 + U(-0.15, 0.15);
      const c = U(0.85, 1.15);
      b.leaves.push({
        anchor: [0.32 * Math.cos(az), front ? U(1.55, 1.7) : U(1.75, 2.1), 0.32 * Math.sin(az)], dir: [Math.cos(az), 0, Math.sin(az)],
        len: front ? U(1.0, 1.2) : U(1.2, 1.8), rise: front ? U(0.9, 1.1) : U(1.6, 2.6), w: U(0.15, 0.21), twist: U(-0.9, 0.9),
        col: [80 * c, 146 * c, 96 * c], phase: U(0, TAU),
      });
    }
    // baby's breath: thin stems ending in little clouds of white florets
    b.baby = [[-1.68, 2.75], [1.68, 2.7], [-1.3, 3.72], [1.3, 3.7], [-0.55, 4.2], [0.6, 4.18], [-1.7, 2.2], [1.72, 2.15],
              [-0.95, 2.1], [0.98, 2.08]].map(([x, y]) => {
      const sprig = { tip: [x, y, 0.36 - 0.3 * (y - 3.3) - 0.14 * x * x + 0.12 + U(-0.05, 0.05)], florets: [] };
      for (let a = 0; a < 7; a++) {
        const d = norm3([U(-1, 1) + x * 0.3, U(-0.1, 1), U(-0.4, 1)]), L = U(0.12, 0.26);
        const end = [sprig.tip[0] + d[0] * L, sprig.tip[1] + d[1] * L, sprig.tip[2] + d[2] * L];
        const fl = [];
        for (let q = 0; q < 6; q++) fl.push([end[0] + U(-0.09, 0.09), end[1] + U(-0.05, 0.08), end[2] + U(-0.08, 0.08)]);
        sprig.florets.push({ end, fl });
      }
      return sprig;
    });
    // falling petals. The burst: a handful shaken loose from the outer heads, one after another,
    // popping up and out before they flutter down. The rain: petals that keep falling from the top
    const petal = (o) => {
      const c = PETAL_COL[Math.floor(U(0, PETAL_COL.length * 0.999))];
      return Object.assign({ col: c[0], tip: c[1], size: U(0.85, 1.3), spin: U(1.2, 2.1) * (U(0, 1) < 0.5 ? -1 : 1), ph: U(0, TAU) }, o);
    };
    const outer = H.map((h, i) => i).filter((i) => Math.abs(H[i][0]) > 0.9 || H[i][1] > 3.6);
    b.burst = [];
    for (let k = 0; k < 11; k++) {
      const f = outer[(k * 5) % outer.length], [x, y, z] = b.head0[f], a = b.axis0[f], sp = U(1.1, 1.9);
      b.burst.push(petal({
        t0: PETAL_BURST + k * 0.09 + U(0, 0.05),
        p: [x + a[0] * 0.3, y + a[1] * 0.3, z + a[2] * 0.3],
        v: [a[0] * sp + Math.sign(x || U(-1, 1)) * U(0.2, 0.6), a[1] * sp + U(0.8, 1.5), a[2] * sp * 0.5],
      }));
    }
    b.rain = [];
    for (let k = 0; k < 16; k++) {
      b.rain.push(petal({ period: U(6.5, 9.5), delay: 0.8 + k * 0.45 + U(0, 0.3), lane: (k * 0.618 + U(0, 0.08)) % 1, z: U(0.2, 1.1) }));
    }
    return b;
  }

  const wrapRadius = (y) => 0.12 + 1.05 * Math.pow(Math.max(0, y) / 2.4, 0.8);
  const wrapTop = (a) => 1.95 - 0.45 * Math.cos(a) + 0.08 * Math.sin(5 * a) ** 2;   // low in front, tall behind

  // a satin ribbon round the paper and a bow in front
  function satinBow(cy, rad, k, t) {
    for (let a = 0; a < 64; a++) {
      const ca = Math.cos(a * TAU / 64), sa = Math.sin(a * TAU / 64);
      for (let h = 0; h < 6; h++) add(sa * rad, cy + (-0.06 + 0.12 * h / 5) * k, ca * rad, sa, 0, ca, SATIN[0], SATIN[1], SATIN[2], -1, 310);
    }
    const fx = 0, fy = cy, fz = rad + 0.05;
    for (let sgn = -1; sgn <= 1; sgn += 2) {
      for (let i = 0; i < 48; i++) {
        const la = i * TAU / 47, cl = Math.cos(la), sl = Math.sin(la);
        let tx = sgn * 0.24 * sl, ty = 0.15 * cl;
        const tl = Math.sqrt(tx * tx + ty * ty) || 1e-9; tx /= tl; ty /= tl;
        const sx = ty, sy = -tx;
        for (let j = 0; j < 8; j++) {
          const ta = j * TAU / 8, ct = Math.cos(ta), st = Math.sin(ta);
          const n0 = ct * sx, n1 = ct * sy, n2 = st;
          add(fx + sgn * 0.24 * (1 - cl) * k + 0.05 * k * n0, fy + 0.15 * sl * k + 0.05 * k * n1, fz + 0.03 + 0.05 * k * n2,
              n0, n1, n2, SATIN[0], SATIN[1], SATIN[2], -1, 311);
        }
      }
      for (let i = 0; i < 30; i++) {
        const s2 = i / 29;
        for (let j = 0; j < 5; j++) {
          const w2 = -1 + j / 2, q = (i * 5 + j) * 3;
          GP[q] = fx + sgn * (0.05 + 0.16 * s2) * k + 0.04 * w2 * k;
          GP[q + 1] = fy - 0.5 * s2 * k;
          GP[q + 2] = fz + 0.02 + 0.04 * Math.sin(s2 * 6 + t) * s2;
          GC[q] = SATIN[0] * 0.96; GC[q + 1] = SATIN[1] * 0.96; GC[q + 2] = SATIN[2] * 0.96;
        }
      }
      emitGrid(30, 5, -1, 312);
    }
    for (let i = 0; i < 48; i++) {
      const la = i * TAU / 47;
      for (let j = 0; j < 8; j++) add(fx + 0.045 * Math.cos(la) * k, fy + 0.045 * Math.sin(la) * k, fz + 0.05 + 0.01 * Math.sin(j * TAU / 8),
                                      0, 0, 0, 255, 255, 255, 0.85, 313);
    }
  }

  function tulipPoints(B, t) {
    np = 0;
    const F = B.F;
    const g = smoothstep(t / 3.0), kw = smoothstep(t / 1.4);
    const hs = smoothstep((g - 0.55) / 0.45);

    // ---- kraft paper cone with crinkles, and cream tissue peeking out of the top
    const NA2 = 90, NH = 20;
    for (let i = 0; i < NA2; i++) {
      const a = i * TAU / (NA2 - 1), top = wrapTop(a), sa = Math.sin(a), ca = Math.cos(a);
      const shade = 0.9 + 0.1 * Math.sin(a * 31);
      for (let j = 0; j < NH; j++) {
        const s = j / (NH - 1), y = 0.05 + s * (top - 0.05) * kw;
        const r = wrapRadius(y) + 0.014 * Math.sin(a * 23 + s * 3) + 0.12 * Math.pow(s, 3);
        const q = (i * NH + j) * 3;
        GP[q] = sa * r; GP[q + 1] = y; GP[q + 2] = ca * r;
        const dark = 0.82 + 0.18 * s;
        GC[q] = KRAFT[0] * shade * dark; GC[q + 1] = KRAFT[1] * shade * dark; GC[q + 2] = KRAFT[2] * shade * dark;
      }
    }
    emitGrid(NA2, NH, -1, 500);
    if (kw > 0.3) {
      const NT2 = 7;
      for (let i = 0; i < NA2; i++) {
        const a = i * TAU / (NA2 - 1), top = wrapTop(a), sa = Math.sin(a), ca = Math.cos(a);
        const top2 = top + (0.12 + 0.07 * Math.cos(7 * a + 0.5)) * kw;
        for (let j = 0; j < NT2; j++) {
          const s = j / (NT2 - 1), y = (top - 0.25 + s * (top2 - top + 0.25)) * kw;
          const r = wrapRadius(y) + 0.13 + 0.1 * s * s + 0.015 * Math.sin(a * 17);
          const q = (i * NT2 + j) * 3;
          GP[q] = sa * r; GP[q + 1] = y; GP[q + 2] = ca * r;
          GC[q] = TISSUE[0]; GC[q + 1] = TISSUE[1]; GC[q + 2] = TISSUE[2];
        }
      }
      emitGrid(NA2, NT2, -1, 501);
    }
    const kb = smoothstep((t - 0.7) / 1.2);
    if (kb > 0) satinBow(0.9, wrapRadius(0.9) + 0.025, kb * 0.8, t);

    // ---- stems
    const heads = [], axes = [];
    for (let f = 0; f < F; f++) {
      const wp = B.windPhase[f], hy = B.head0[f][1] / 3;
      const wind = [(0.045 * Math.sin(1.1 * t + wp) + 0.015 * Math.sin(2.3 * t + 2 * wp)) * hy,
                    0.012 * Math.sin(1.7 * t + wp) * hy, 0.03 * Math.sin(0.9 * t + 1.7 * wp) * hy];
      const P3 = [B.head0[f][0] + wind[0], B.head0[f][1] + wind[1], B.head0[f][2] + wind[2]];
      const ax = norm3([B.axis0[f][0] + wind[0] * 0.8, B.axis0[f][1] + wind[1] * 0.8, B.axis0[f][2] + wind[2] * 0.8]);
      axes.push(ax);
      const P0 = B.stemBase[f];
      const P2 = [P3[0] - ax[0] * 0.35, P3[1] - ax[1] * 0.35 - 0.6, P3[2] - ax[2] * 0.35];
      const P1 = [0.08 * P3[0] + P0[0] * 0.5, 1.25, 0.08 * P3[2] + P0[2] * 0.5];
      let bx = P0[0], by = P0[1], bz = P0[2];
      const sc = B.stemCol[f];
      for (let j = 0; j < TU_NT; j++) {
        const T = j / (TU_NT - 1) * g, s1 = 1 - T;
        const w0 = s1 * s1 * s1, w1 = 3 * s1 * s1 * T, w2 = 3 * s1 * T * T, w3 = T * T * T;
        const k0 = 3 * s1 * s1, k1 = 6 * s1 * T, k2 = 3 * T * T;
        bx = w0 * P0[0] + w1 * P1[0] + w2 * P2[0] + w3 * P3[0];
        by = w0 * P0[1] + w1 * P1[1] + w2 * P2[1] + w3 * P3[1];
        bz = w0 * P0[2] + w1 * P1[2] + w2 * P2[2] + w3 * P3[2];
        let dx = k0 * (P1[0] - P0[0]) + k1 * (P2[0] - P1[0]) + k2 * (P3[0] - P2[0]);
        let dy = k0 * (P1[1] - P0[1]) + k1 * (P2[1] - P1[1]) + k2 * (P3[1] - P2[1]);
        let dz = k0 * (P1[2] - P0[2]) + k1 * (P2[2] - P1[2]) + k2 * (P3[2] - P2[2]);
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9; dx /= dl; dy /= dl; dz /= dl;
        const nl = Math.sqrt(dy * dy + dx * dx) || 1e-9, nx = dy / nl, ny = -dx / nl;
        const qx = -dz * ny, qy = dz * nx, qz = dx * ny - dy * nx;
        const rad = 0.034 - 0.009 * T, cs = 0.72 + 0.4 * T;
        for (let a = 0; a < NA; a++) {
          const ca = STEM_COS[a], sa = STEM_SIN[a];
          const rx = ca * nx + sa * qx, ry = ca * ny + sa * qy, rz = sa * qz;
          add(bx + rad * rx, by + rad * ry, bz + rad * rz, rx, ry, rz, sc[0] * cs, sc[1] * cs, sc[2] * cs, -1, 100 + f);
        }
      }
      heads.push([bx, by, bz]);
    }

    // ---- leaves: broad, folded along the midrib, curling over at the tip
    B.leaves.forEach((L, li) => {
      const d = L.dir, side = norm3(cross3(d, [0, 1, 0]));
      const ln = L.len * g, lw = Math.sin(1.1 * t + L.phase);
      for (let i = 0; i < NS; i++) {
        const s = i / (NS - 1);
        const h = ln * (L.rise * s - (L.rise + 0.35) * s * s);
        const w = L.w * g * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(s, 0.7))), 0.8);
        const tw = L.twist * s, ct = Math.cos(tw), st = Math.sin(tw);
        const sway = s * s * ln * lw;
        for (let j = 0; j < NVL; j++) {
          const v = -1 + 2 * j / (NVL - 1);
          const k = (i * NVL + j) * 3;
          const lift = 0.5 * w * v * v;
          GP[k] = L.anchor[0] + d[0] * ln * s * 0.6 + ct * side[0] * v * w + 0.05 * sway;
          GP[k + 1] = L.anchor[1] + h + st * v * w + lift;
          GP[k + 2] = L.anchor[2] + d[2] * ln * s * 0.6 + ct * side[2] * v * w + 0.03 * sway;
          const m = Math.abs(v) < 0.12 ? 1.25 : 0.88 + 0.22 * (1 - Math.abs(v));
          GC[k] = L.col[0] * m; GC[k + 1] = L.col[1] * m; GC[k + 2] = L.col[2] * m;
        }
      }
      emitGrid(NS, NVL, -1, 200 + li);
    });

    // ---- baby's breath
    const kbb = smoothstep((g - 0.6) / 0.4);
    if (kbb > 0) {
      B.baby.forEach((sp, si) => {
        const sw = 0.03 * Math.sin(1.3 * t + si);
        const tip = [sp.tip[0] * kbb + sw, 1.1 + (sp.tip[1] - 1.1) * kbb, sp.tip[2] * kbb];
        for (let i = 0; i < 40; i++) {
          const s = i / 39;
          add(tip[0] * s * s, 1.1 + (tip[1] - 1.1) * s, tip[2] * s, 0, 0, 0, BABY_STEM[0], BABY_STEM[1], BABY_STEM[2], 0.3, 600 + si);
        }
        for (const br of sp.florets) {
          const ex = tip[0] + (br.end[0] - sp.tip[0]) * kbb, ey = tip[1] + (br.end[1] - sp.tip[1]) * kbb, ez = tip[2] + (br.end[2] - sp.tip[2]) * kbb;
          for (let i = 0; i < 6; i++) {
            const s = i / 5;
            add(tip[0] + (ex - tip[0]) * s, tip[1] + (ey - tip[1]) * s, tip[2] + (ez - tip[2]) * s, 0, 0, 0, BABY_STEM[0], BABY_STEM[1], BABY_STEM[2], 0.3, 600 + si);
          }
          for (const p of br.fl) {
            const fx = tip[0] + (p[0] - sp.tip[0]) * kbb, fy = tip[1] + (p[1] - sp.tip[1]) * kbb, fz = tip[2] + (p[2] - sp.tip[2]) * kbb;
            for (let o = 0; o < 3; o++) add(fx + STAMEN_OFF[o][0] * 0.01, fy + STAMEN_OFF[o][1] * 0.01, fz + STAMEN_OFF[o][2] * 0.01,
                                            0, 0, 0, BABY[0], BABY[1], BABY[2], o ? 0.5 : 0.64, 620 + si);
          }
        }
      });
    }

    // ---- tulip heads
    if (hs > 0) {
      for (let f = 0; f < F; f++) {
        const ax = axes[f], hd = heads[f];
        const breathe = 1 - 0.04 * (0.5 + 0.5 * Math.sin(1.2 * t + B.windPhase[f]));
        const e = smoothstep((t - B.phase[f]) / 2.8) * B.emax[f] * breathe;
        const sz = B.size[f] * hs, Hc = 0.6 * sz, R = 0.25 * sz;
        const r = B.ref[f], rd = r[0] * ax[0] + r[1] * ax[1] + r[2] * ax[2];
        const e1 = norm3([r[0] - ax[0] * rd, r[1] - ax[1] * rd, r[2] - ax[2] * rd]), e2 = cross3(ax, e1);
        B.start[f] = np;
        for (let k = 0; k < 6; k++) {
          const type = k & 1, phi = B.rot[f] + k * Math.PI / 3, cp = Math.cos(phi), sp = Math.sin(phi);
          const Rr = R * (type ? 0.9 : 1), cd = TT.cd[type], sd = TT.sd[type];
          const colBase = ((f * 2 + type) * TU_NU) * TU_NV * 3;
          for (let i = 0; i < TU_NU; i++) {
            const u = TT.u[i];
            const rho = Rr * (TT.rc[i] + (TT.ro[i] - TT.rc[i]) * e);
            const h = Hc * u * (1 - 0.18 * e * u * u);
            for (let j = 0; j < TU_NV; j++) {
              const v = TT.v[j], ij = i * TU_NV + j;
              const c = cp * cd[ij] - sp * sd[ij], s = sp * cd[ij] + cp * sd[ij];   // cos/sin(phi + v * width)
              const rr = rho * (1 - 0.08 * v * v * (1 - 0.6 * e));               // edges cup inwards
              const q = ij * 3;
              GP[q] = hd[0] + ax[0] * h + (c * e1[0] + s * e2[0]) * rr;
              GP[q + 1] = hd[1] + ax[1] * h + (c * e1[1] + s * e2[1]) * rr;
              GP[q + 2] = hd[2] + ax[2] * h + (c * e1[2] + s * e2[2]) * rr;
              const cq = colBase + q;
              GC[q] = B.col[cq]; GC[q + 1] = B.col[cq + 1]; GC[q + 2] = B.col[cq + 2];
            }
          }
          emitGrid(TU_NU, TU_NV, -1, 700 + f * 6 + k);
        }
        if (e > 0.4) {                       // inside an open cup: six dark stamens and the pistil
          for (let k = 0; k < 6; k++) {
            const ph = B.rot[f] + k * Math.PI / 3 + Math.PI / 6, c = Math.cos(ph) * R * 0.32, s = Math.sin(ph) * R * 0.32;
            for (let i = 0; i < 4; i++) {
              const hh = Hc * (0.2 + 0.05 * i);
              add(hd[0] + ax[0] * hh + e1[0] * c + e2[0] * s, hd[1] + ax[1] * hh + e1[1] * c + e2[1] * s,
                  hd[2] + ax[2] * hh + e1[2] * c + e2[2] * s, 0, 0, 0, 62, 52, 26, 0.4, 680 + f);
            }
          }
          for (let i = 0; i < 6; i++) {
            const hh = Hc * 0.05 * i;
            add(hd[0] + ax[0] * hh, hd[1] + ax[1] * hh, hd[2] + ax[2] * hh, 0, 0, 0, 196, 226, 120, 0.62, 680 + f);
          }
        }
      }
    }

    // ---- yellow petals: once the bouquet has finished opening it shakes a handful loose (they
    // pop out of the heads and flutter down), and from then on petals keep falling from the top
    if (t >= PETAL_BURST) {
      const sc = tulipScale(), halfH = rows / (2 * sc), halfW = cols / (2 * sc * aspect);
      const top = TULIP_YOFF + halfH + 0.35, bottom = TULIP_YOFF - halfH - 0.35;
      for (let i = 0; i < B.burst.length; i++) {
        const P = B.burst[i], s = t - P.t0;
        if (s < 0) continue;
        const e = 1 - Math.exp(-s / PETAL_DRAG);
        const y = P.p[1] + (P.v[1] + PETAL_G * PETAL_DRAG) * PETAL_DRAG * e - PETAL_G * PETAL_DRAG * s;
        if (y < bottom) continue;
        const x = P.p[0] + P.v[0] * PETAL_DRAG * e + 0.22 * Math.sin(2.2 * s + P.ph) * Math.min(1, s);
        const z = P.p[2] + P.v[2] * PETAL_DRAG * e;
        drawPetal(x, y, z, t, P, 900 + i);
      }
      for (let i = 0; i < B.rain.length; i++) {
        const P = B.rain[i], c = (t - PETAL_BURST - P.delay) / P.period;
        if (c < 0) continue;
        const k = Math.floor(c), p = c - k;
        const lane = (P.lane + 0.37 * k) % 1;                 // a new spot across the top each time
        const x = (lane * 2 - 1) * halfW * 0.92 + 0.3 * Math.sin(1.4 * t + P.ph);
        const y = top - (top - bottom) * p, z = P.z + 0.25 * Math.sin(0.7 * t + P.ph);
        drawPetal(x, y, z, t, P, 920 + i);
      }
    }
  }

  // one petal: a little curved blade, turning over as it falls
  function drawPetal(px, py, pz, t, P, id) {
    const a1 = t * P.spin + P.ph, a2 = t * P.spin * 0.7 + P.ph * 1.7;
    const ux = Math.cos(a1), uy = Math.sin(a1) * 0.5, uz = Math.sin(a1) * 0.85;
    const vx = -Math.sin(a2) * 0.6, vy = Math.cos(a2), vz = Math.sin(a2) * 0.4;
    const L = 0.22 * P.size, W = 0.09 * P.size, c0 = P.col, c1 = P.tip;
    for (let a = 0; a < 7; a++) {
      const s = a / 6, wdt = W * Math.sin(Math.PI * Math.pow(s, 0.8));
      for (let b2 = 0; b2 < 4; b2++) {
        const w = (-1 + 2 * b2 / 3) * wdt, l = (s - 0.5) * L, q = (a * 4 + b2) * 3;
        GP[q] = px + ux * l + vx * w; GP[q + 1] = py + uy * l + vy * w; GP[q + 2] = pz + uz * l + vz * w + 1.6 * w * w;
        GC[q] = c0[0] + (c1[0] - c0[0]) * s; GC[q + 1] = c0[1] + (c1[1] - c0[1]) * s; GC[q + 2] = c0[2] + (c1[2] - c0[2]) * s;
      }
    }
    emitGrid(7, 4, -1, id);
  }

  // glints: little stars of light that twinkle on the petals, here and there
  function drawGlints(B, t, view, scale) {
    if (t < 6) return;
    const per = TU_NU * TU_NV * 6;
    for (let i = 0; i < 9; i++) {
      const cyc = t / 0.9 + i * 0.37, n = Math.floor(cyc), ph = cyc - n;
      const h = Math.sin((n * 7.13 + i * 3.71) * 12.9898) * 43758.5453, r1 = h - Math.floor(h);
      const h2 = Math.sin((n * 1.91 + i * 5.3) * 78.233) * 12543.1, r2 = h2 - Math.floor(h2);
      const f = Math.floor(r1 * B.F), idx = B.start[f] + Math.floor(r2 * per);
      if (idx >= np) continue;
      const k = idx * 3;
      const [px, py] = project(view[0], view[1], TULIP_YOFF, scale, PP[k], PP[k + 1], PP[k + 2]);
      const c = Math.floor(px), r = Math.floor(py);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      const w = WIN[r * cols + c];
      if (w < 0 || PID[w] < 700 + f * 6 || PID[w] > 705 + f * 6) continue;   // only where that tulip shows
      const b = Math.sin(Math.PI * ph);
      setCell(r * cols + c, STAR_IDX[3], 255 * b + 40, 252 * b + 40, 236 * b + 30);
    }
  }

  function drawTulips(B, tb) {
    tulipPoints(B, tb);
    const view = tulipView(tb), scale = tulipScale();
    shadePoints(view[0], view[1], TULIP_YOFF, scale);
    drawGlints(B, tb, view, scale);
  }

  // ===================================================== switching between the two looks
  // The flowers on screen break into particles that puff out, swirl, and gather into one
  // small point at the bottom, where the other bouquet's stems start. Then it grows.
  const MORPH_ARRIVE = 1.45, MORPH_END = 2.15, MP_MAX = 2400;
  const MX = new Float32Array(MP_MAX), MY = new Float32Array(MP_MAX), MVX = new Float32Array(MP_MAX), MVY = new Float32Array(MP_MAX);
  const MD = new Float32Array(MP_MAX), MSW = new Float32Array(MP_MAX), MTX = new Float32Array(MP_MAX), MTY = new Float32Array(MP_MAX);
  const MC = new Float32Array(MP_MAX * 6), MCH = new Int16Array(MP_MAX * 2);
  let morph = null;                          // { start, n }

  function growPoint(v) {                    // grid position where look v starts growing
    if (v === 2) return project(0, 0.16, TULIP_YOFF, tulipScale(), 0, 0.2, 0);
    return project(0, 0.16, 2.2, bouquetScale(), 0, 0, 0);
  }

  function startMorph(time, toV) {
    const rnd = mulberry32(Math.floor(time * 1000) + 17);
    const n0 = cols * rows;
    let cnt = 0, sx = 0, sy = 0;
    for (let c = 0; c < n0; c++) if (WIN[c] >= 0) { cnt++; sx += c % cols; sy += Math.floor(c / cols); }
    if (!cnt) return;
    const cx0 = sx / cnt, cy0 = sy / cnt, stride = Math.max(1, Math.ceil(cnt / MP_MAX));
    const [gx, gy] = growPoint(toV);
    const tcol = toV === 2 ? [[255, 214, 60], [255, 244, 170]] : [[150, 232, 120], [255, 170, 210]];
    let n = 0, seen = 0;
    for (let c = 0; c < n0 && n < MP_MAX; c++) {
      if (WIN[c] < 0 || (seen++ % stride)) continue;
      const x = (c % cols) + 0.5, y = Math.floor(c / cols) + 0.5;
      let dx = (x - cx0) / aspect, dy = y - cy0;
      const dl = Math.hypot(dx, dy) || 1;
      const a = Math.atan2(dy / dl, dx / dl) + (rnd() - 0.5) * 1.4, sp = rows * (0.05 + 0.12 * rnd());
      MX[n] = x; MY[n] = y; MVX[n] = Math.cos(a) * sp * aspect; MVY[n] = Math.sin(a) * sp - rows * 0.03;
      MD[n] = rnd() * 0.4; MSW[n] = (rnd() - 0.5) * rows * 0.3;
      const ga = rnd() * TAU, gr = rnd() * 1.6;
      MTX[n] = gx + Math.cos(ga) * gr * aspect; MTY[n] = gy + Math.sin(ga) * gr;
      const tc = tcol[rnd() < 0.7 ? 0 : 1];
      MC[n * 6] = RGB[c * 3]; MC[n * 6 + 1] = RGB[c * 3 + 1]; MC[n * 6 + 2] = RGB[c * 3 + 2];
      MC[n * 6 + 3] = tc[0]; MC[n * 6 + 4] = tc[1]; MC[n * 6 + 5] = tc[2];
      MCH[n * 2] = IDX[c];
      MCH[n * 2 + 1] = STAR_IDX[2 + (n & 1)];
      n++;
    }
    morph = { start: time, n };
  }

  function drawMorph(s) {
    const burst = 1 - Math.pow(1 - Math.min(1, s / 0.6), 3);
    for (let i = 0; i < morph.n; i++) {
      const bx = MX[i] + MVX[i] * burst, by = MY[i] + MVY[i] * burst;
      const q = smoothstep((s - 0.28 - MD[i]) / 0.95);
      const dx = MTX[i] - bx, dy = MTY[i] - by, dl = Math.hypot(dx / aspect, dy) || 1;
      const sw = MSW[i] * Math.sin(Math.PI * q) / dl;           // a curly path on the way in
      const x = bx + dx * q - dy * sw * aspect, y = by + dy * q + (dx / aspect) * sw;
      const fade = 1 - smoothstep((s - MORPH_ARRIVE - 0.05 + MD[i] * 0.3) / 0.5);
      if (fade <= 0) continue;
      const c = Math.floor(x), r = Math.floor(y);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      const b = fade * (0.8 + 0.2 * Math.sin(18 * s + i));
      const o = i * 6;
      setCell(r * cols + c, MCH[i * 2 + (q > 0.55 ? 1 : 0)],
              (MC[o] + (MC[o + 3] - MC[o]) * q) * b, (MC[o + 1] + (MC[o + 4] - MC[o + 1]) * q) * b, (MC[o + 2] + (MC[o + 5] - MC[o + 2]) * q) * b);
    }
  }

  function drawMessage(t) {
    if (!MESSAGE || rows < 5) return;
    const r = rows - 2, c0 = Math.max(0, Math.floor((cols - MESSAGE.length) / 2));
    const pulse = 0.8 + 0.2 * Math.sin(t * 2);
    for (let i = 0; i < MESSAGE.length && c0 + i < cols; i++)
      setCell(r * cols + c0 + i, charIndex(MESSAGE[i]), 255 * pulse, 150 * pulse, 190 * pulse);
  }

  // ================================================================= intro
  const WALK_IN = 2.3, TALK = 2.4, WALK_OUT = 1.9, INTRO_END = WALK_IN + TALK + WALK_OUT;   // ~6.6 s in all
  const CAL_WHITE = [250, 246, 238], CAL_ORANGE = [242, 150, 60], CAL_BLACK = [74, 64, 70];
  const PINK = [255, 140, 172], EYE_GREEN = [135, 200, 95], EYE = [30, 22, 28], WHITE = [255, 255, 255];
  const MOUTH = [110, 25, 45];

  const ellipse = (cx, cy, rx, ry) => (X, Y) => ((X - cx) / rx) ** 2 + ((Y - cy) / ry) ** 2 <= 1;
  const capsule = (ax, ay, bx, by, r) => (X, Y) => {
    const dx = bx - ax, dy = by - ay;
    const h = clamp(((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1);
    return (X - ax - h * dx) ** 2 + (Y - ay - h * dy) ** 2 <= r * r;
  };
  const triangle = (p0, p1, p2) => (X, Y) => {
    const side = (a, b) => (X - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (Y - b[1]);
    const d1 = side(p0, p1), d2 = side(p1, p2), d3 = side(p2, p0);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const both = (a, b) => (X, Y) => a(X, Y) && b(X, Y);
  const mul = (c, s) => [c[0] * s, c[1] * s, c[2] * s];

  // A chibi calico: big round head, fluffy cheeks, shiny eyes, little bean body.
  // Everything is drawn in cat units (feet on Y = 0, facing right) and squashed,
  // leaned and bobbed by the pose P, so it moves like a cartoon.
  const NECK_X = 0.45, NECK_Y = 0.95;      // the head tilts around this point

  // cat units -> screen cell (for whiskers and the speech bubble)
  function catToScreen(cx, gy, s, P, x, y, inHead) {
    if (inHead) {
      const dx = x - NECK_X, dy = y - NECK_Y, c = Math.cos(P.headTilt), sn = Math.sin(P.headTilt);
      x = NECK_X + dx * c - dy * sn; y = NECK_Y + dx * sn + dy * c + P.headBob;
    }
    y += P.bob;
    x *= P.sqx; y *= P.sqy;
    const cl = Math.cos(P.lean), sl = Math.sin(P.lean);
    const X = x * cl - y * sl, Y = x * sl + y * cl;
    return [cx + X * s * aspect, gy - (Y + P.hop) * s];
  }

  // Cat shapes are plain data checked by one function (no wrapped closures), so testing
  // thousands of cells a frame makes no garbage. Each shape lives in a "space":
  // 0 = ground (legs, waving paw), 1 = body (rides the bounce), 2 = head (tilted), 3 = flicking ear.
  const SH_E = 0, SH_C = 1, SH_T = 2, SH_U = 3;      // ellipse, capsule, triangle, union of ellipses
  const shE = (cx, cy, rx, ry) => ({ k: SH_E, a: cx, b: cy, c: rx, d: ry, e: 0, f: 0, list: null });
  const shC = (ax, ay, bx, by, r) => ({ k: SH_C, a: ax, b: ay, c: bx, d: by, e: r, f: 0, list: null });
  const shT = (p0, p1, p2) => ({ k: SH_T, a: p0[0], b: p0[1], c: p1[0], d: p1[1], e: p2[0], f: p2[1], list: null });
  const shU = (...list) => ({ k: SH_U, a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, list });
  let catIdx = new Int16Array(0), catBr = new Float32Array(0);   // reused raster buffers
  // the frame's shapes flattened into number tables, so the per-cell test below is plain
  // arithmetic (no function calls, no objects): that's what keeps it garbage-free
  const FK = new Int8Array(512), FP = new Float64Array(512 * 6);
  const QR = new Int16Array(256), QC = new Int16Array(256), QS = new Int8Array(256), QM = new Float64Array(256);

  function drawCat(cx, gy, s, P) {
    const sx = s * aspect, t = P.t;
    const c0 = Math.max(0, Math.floor(cx - 2.3 * sx)), c1 = Math.min(cols, Math.ceil(cx + 2.4 * sx));
    const r0 = Math.max(0, Math.floor(gy - (3.4 + P.hop) * s)), r1 = Math.min(rows, Math.ceil(gy + 0.3 * s));
    if (c0 >= c1 || r0 >= r1) return;
    const shapes = [];   // painting order; the last shape that covers a cell wins
    let layer = 0;       // parts on a higher layer get an ink line where they overlap lower ones
    const paint = (shape, col, sp, extra) => shapes.push({ shape, col, sp, lay: layer,
      clip: extra && extra.clip || null, minY: extra && extra.minY !== undefined ? extra.minY : -1e9 });
    const bob = P.bob;

    // legs: a diagonal trot, paws lifting in an arc
    const leg = (hx, ph, shade, thigh) => {
      const a = P.walk + ph;
      const sw = P.moving ? Math.sin(a) : 0, lift = P.moving ? Math.max(0, Math.cos(a)) : 0;
      const fx = hx + 0.17 * sw * P.stride + (hx > 0 ? 0.16 : -0.14) * P.reach, fy = 0.08 + 0.14 * lift * P.stride + 0.1 * P.reach;
      const limb = shC(hx, 0.46 + bob, fx, fy, 0.11);
      paint(limb, mul(CAL_WHITE, shade), 0);
      if (thigh) paint(limb, mul(thigh, shade), 0, { minY: 0.3 + bob });
      paint(shE(fx + 0.04, fy - 0.005, 0.14, 0.085), mul(CAL_WHITE, shade), 0);
    };
    leg(0.36, Math.PI, 0.72);                     // far front
    leg(-0.5, 0, 0.72, CAL_ORANGE);               // far back
    layer = 1;

    // tail: a striped S that sways in a travelling wave, fluffy tip
    {
      let tx = -0.66, ty = 0.68, px = tx, py = ty;
      const N = 12, segL = 0.1;
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        const ang = 2.25 - 0.9 * u - 1.3 * u * u * u + P.tailWag * 0.38 * u * Math.sin(t * P.tailSpeed - u * 3.2);
        tx += Math.cos(ang) * segL; ty += Math.sin(ang) * segL;
        const band = u < 0.34 ? CAL_ORANGE : u < 0.58 ? CAL_BLACK : u < 0.8 ? CAL_ORANGE : CAL_BLACK;
        paint(shC(px, py, tx, ty, 0.095 - 0.012 * u), band, 1);
        px = tx; py = ty;
      }
      paint(shE(tx, ty, 0.11, 0.1), CAL_BLACK, 1);
    }

    // body: a little bean with calico patches and a white chest
    layer = 2;
    const body = shU(shE(-0.1, 0.68, 0.7, 0.38), shE(0.32, 0.74, 0.34, 0.34));
    paint(body, CAL_WHITE, 1);
    paint(shE(-0.42, 0.86, 0.42, 0.28), CAL_ORANGE, 1, { clip: body });
    paint(shE(0.0, 1.0, 0.26, 0.15), CAL_BLACK, 1, { clip: body });
    paint(shE(-0.74, 0.62, 0.16, 0.2), CAL_BLACK, 1, { clip: body });
    layer = 3;
    leg(-0.62, Math.PI, 1, CAL_ORANGE);           // near back
    if (P.wave <= 0.02) leg(0.26, 0, 1);          // near front (unless it's waving)
    layer = 4;

    // head (the black ear flicks around its base now and then)
    paint(shT([0.2, 1.74], [0.29, 2.33], [0.68, 1.96]), CAL_ORANGE, 2);
    paint(shT([0.9, 1.96], [1.27, 2.33], [1.37, 1.74]), CAL_BLACK, 3);
    paint(shT([0.3, 1.82], [0.34, 2.18], [0.58, 1.97]), PINK, 2);
    paint(shT([1.0, 1.97], [1.23, 2.18], [1.27, 1.82]), PINK, 3);
    const skull = shU(shE(0.78, 1.45, 0.66, 0.53), shE(0.3, 1.24, 0.25, 0.18), shE(1.26, 1.24, 0.25, 0.18));
    paint(skull, CAL_WHITE, 2);
    paint(shE(0.34, 1.76, 0.42, 0.32), CAL_ORANGE, 2, { clip: skull });
    paint(shE(1.22, 1.82, 0.32, 0.22), CAL_BLACK, 2, { clip: skull });
    paint(shE(0.36, 1.26, 0.12, 0.065), PINK, 2);      // blush
    paint(shE(1.2, 1.26, 0.12, 0.065), PINK, 2);
    paint(shT([0.71, 1.33], [0.85, 1.33], [0.78, 1.26]), PINK, 2);   // nose
    if (P.mouth > 0) {
      paint(shE(0.78, 1.14, 0.1, 0.06 + 0.05 * P.mouth), MOUTH, 2);
      paint(shE(0.78, 1.09, 0.06, 0.03), PINK, 2);                    // tongue
    }

    // the waving paw (in front of everything)
    layer = 5;
    // A short, bent front leg: the upper arm pokes forward from the chest, the forearm points
    // up and the paw waves from the elbow just under the chin (out in the open, so it reads
    // against the night, not lost on the white face), palm out so the beans show. It grows
    // out of the standing front leg, so the paw lifts off the ground and comes back down.
    if (P.wave > 0.02) {
      const w = P.wave, lerp = (a, b) => a + (b - a) * w;
      const fa = 1.2 + 0.32 * Math.sin(P.wavePh);             // forearm: up, tipped forward, swinging
      const ux = 1.02, uy = 0.38 + bob;                        // elbow when raised
      const sx0 = lerp(0.26, 0.55), sy0 = lerp(0.46, 0.58) + bob;                // shoulder
      const ex = lerp(0.28, ux), ey = lerp(0.26 + bob, uy);                       // elbow
      const px = lerp(0.3, ux + 0.4 * Math.cos(fa)), py = lerp(0.08, uy + 0.4 * Math.sin(fa));     // paw
      paint(shC(sx0, sy0, ex, ey, 0.1), CAL_WHITE, 0);         // upper arm
      paint(shC(ex, ey, px, py, 0.095), CAL_WHITE, 0);         // forearm
      paint(shE(ex, ey, 0.1, 0.1), CAL_WHITE, 0);              // round elbow
      const pr = lerp(0.13, 0.21);
      paint(shE(px, py, pr, pr * 0.95), CAL_WHITE, 0);         // the paw, a round mitten
      if (w > 0.6) {                                           // palm toward us: a pad and two toe beans
        const dx = Math.cos(fa), dy = Math.sin(fa), nx = -dy, ny = dx;
        paint(shE(px - 0.03 * dx, py - 0.03 * dy, 0.095, 0.08), PINK, 0);
        paint(shE(px + 0.12 * dx + 0.08 * nx, py + 0.12 * dy + 0.08 * ny, 0.055, 0.055), PINK, 0);
        paint(shE(px + 0.12 * dx - 0.08 * nx, py + 0.12 * dy - 0.08 * ny, 0.055, 0.055), PINK, 0);
      }
    }

    // rasterise: each cell -> cat units (undo hop, lean and squash), then into each space
    const cl = Math.cos(P.lean), sl = Math.sin(P.lean);
    const hc = Math.cos(P.headTilt), hs = Math.sin(P.headTilt);
    const tw = P.earTwitch * 0.3, ec = Math.cos(tw), es = Math.sin(tw), EPX = 1.14, EPY = 1.86;
    const W = c1 - c0, H = r1 - r0, n = W * H;
    if (catIdx.length < n) { catIdx = new Int16Array(n * 2); catBr = new Float32Array(n * 2); }
    const ns = shapes.length;
    let nf = 0;
    const flat = (o) => {                        // shape object -> record index (union: children follow)
      const i = nf++;
      FK[i] = o.k;
      if (o.k === SH_U) {
        const first = nf;
        for (const ch of o.list) flat(ch);
        FP[i * 6] = first; FP[i * 6 + 1] = o.list.length;
      } else {
        FP[i * 6] = o.a; FP[i * 6 + 1] = o.b; FP[i * 6 + 2] = o.c; FP[i * 6 + 3] = o.d; FP[i * 6 + 4] = o.e; FP[i * 6 + 5] = o.f;
      }
      return i;
    };
    for (let q = 0; q < ns; q++) {
      const it = shapes[q];
      QR[q] = flat(it.shape); QC[q] = it.clip ? flat(it.clip) : -1; QS[q] = it.sp; QM[q] = it.minY;
    }
    for (let r = 0; r < H; r++) {
      const Ys = (gy - (r0 + r + 0.5)) / s - P.hop;
      for (let c = 0; c < W; c++) {
        const Xs = (c0 + c + 0.5 - cx) / sx;
        const X = (Xs * cl + Ys * sl) / P.sqx, Y = (-Xs * sl + Ys * cl) / P.sqy;
        const Yb = Y - bob;
        const hdx = X - NECK_X, hdy = Y - bob - P.headBob - NECK_Y;
        const Xh = NECK_X + hdx * hc + hdy * hs, Yh = NECK_Y - hdx * hs + hdy * hc;
        const edx = Xh - EPX, edy = Yh - EPY;
        const Xe = EPX + edx * ec + edy * es, Ye = EPY - edx * es + edy * ec;
        let best = -1;
        for (let q = 0; q < ns; q++) {
          const sp = QS[q];
          const x = sp === 0 ? X : sp === 1 ? X : sp === 2 ? Xh : Xe;
          const y = sp === 0 ? Y : sp === 1 ? Yb : sp === 2 ? Yh : Ye;
          if (!(y > QM[q])) continue;
          let ok = true;
          for (let pass = 0; pass < 2 && ok; pass++) {        // the shape, then its clip (if any)
            const i = pass === 0 ? QR[q] : QC[q];
            if (i < 0) break;
            let lo = i, hi = i + 1;
            if (FK[i] === SH_U) { lo = FP[i * 6]; hi = lo + FP[i * 6 + 1]; }
            let hit = false;
            for (let j = lo; j < hi && !hit; j++) {
              const o = j * 6, A = FP[o], Bq = FP[o + 1], Cq = FP[o + 2], Dq = FP[o + 3], Eq = FP[o + 4], Fq = FP[o + 5];
              const kind = FK[j];
              if (kind === SH_E) {
                hit = ((x - A) / Cq) ** 2 + ((y - Bq) / Dq) ** 2 <= 1;
              } else if (kind === SH_C) {
                const dx = Cq - A, dy = Dq - Bq;
                const h = clamp(((x - A) * dx + (y - Bq) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1);
                hit = (x - A - h * dx) ** 2 + (y - Bq - h * dy) ** 2 <= Eq * Eq;
              } else {
                const d1 = (x - Cq) * (Bq - Dq) - (A - Cq) * (y - Dq);
                const d2 = (x - Eq) * (Dq - Fq) - (Cq - Eq) * (y - Fq);
                const d3 = (x - A) * (Fq - Bq) - (Eq - A) * (y - Bq);
                hit = !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
              }
            }
            ok = hit;
          }
          if (ok) best = q;
        }
        catIdx[r * W + c] = best;
        catBr[r * W + c] = clamp(0.74 + 0.26 * (Y - 0.2) / 2.0, 0.62, 1);
      }
    }
    // "solid" neighbour: filled and not on a lower layer (else this cell gets an ink line)
    const solid = (r, c, lay) => {
      if (r < 0 || r >= H || c < 0 || c >= W) return false;
      const q = catIdx[r * W + c];
      return q >= 0 && shapes[q].lay >= lay;
    };
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const q = catIdx[r * W + c];
      if (q < 0) continue;
      const col = shapes[q].col, lay = shapes[q].lay;
      const edge = !(solid(r - 1, c, lay) && solid(r + 1, c, lay) && solid(r, c - 1, lay) && solid(r, c + 1, lay))
        || r === 0 || c === 0 || r === H - 1 || c === W - 1;
      const br = catBr[r * W + c];
      const ri = edge ? 6 : clamp(Math.round(5 + br * 3), 0, RAMP.length - 1);
      const m = (edge ? 0.55 : 1) * (0.8 + 0.2 * br);
      setCell((r0 + r) * cols + c0 + c, RAMP_IDX[ri], col[0] * m, col[1] * m, col[2] * m);
    }

    // eyes, laid out cell by cell (sized to the cat) so they stay crisp:
    // open = big and dark with a white shine and a green glint, happy = ^, blink = a line
    const ink = (c, r, col) => {
      if (r >= 0 && r < rows && c >= 0 && c < cols) setCell(r * cols + c, RAMP_IDX[RAMP.length - 1], col[0], col[1], col[2]);
    };
    const DARK = [40, 28, 36], GLINT = [80, 165, 80];
    const ew = Math.max(2, Math.round(0.26 * sx)), eh = Math.max(2, Math.round(0.36 * s));
    for (const ex of [0.52, 1.04]) {
      const [ec, er] = catToScreen(cx, gy, s, P, ex, 1.45, true);
      const cL = Math.round(ec - ew / 2), rT = Math.round(er - eh / 2);
      if (P.happy) {                                   // ^
        const hh = Math.max(2, eh), half = (ew - 1) / 2;
        for (let i = 0; i < ew; i++) ink(cL + i, rT + Math.round(Math.abs(i - half) / Math.max(half, 0.5) * (hh - 1)), DARK);
      } else if (P.blink) {
        for (let i = 0; i < ew; i++) ink(cL + i, rT + (eh >> 1), DARK);
      } else {
        const round = ew >= 4 && eh >= 3;
        for (let j = 0; j < eh; j++) for (let i = 0; i < ew; i++) {
          if (round && (j === 0 || j === eh - 1) && (i === 0 || i === ew - 1)) continue;   // rounded corners
          ink(cL + i, rT + j, DARK);
        }
        ink(cL + ew - 2, rT + (eh >= 4 ? 1 : 0), WHITE);                         // one-cell shine, top right
        if (ew >= 6) ink(cL + ew - 3, rT + (eh >= 4 ? 1 : 0), WHITE);
        if (eh >= 3) ink(cL + Math.floor((ew - 1) / 2), rT + eh - 1, GLINT);        // green glint, bottom middle
      }
    }

    // whiskers (they twitch now and then)
    const dash = charIndex("-"), wz = 0.03 * Math.sin(t * 9) * (P.earTwitch > 0.1 ? 1 : 0);
    for (const [x0, y0, x1, y1] of [[0.28, 1.3, 0.0, 1.34 + wz], [0.28, 1.22, 0.02, 1.15 - wz],
                                    [1.28, 1.3, 1.58, 1.34 + wz], [1.28, 1.22, 1.56, 1.15 - wz]]) {
      const [ac, ar] = catToScreen(cx, gy, s, P, x0, y0, true), [bc, br] = catToScreen(cx, gy, s, P, x1, y1, true);
      const n = Math.max(1, Math.round(Math.abs(bc - ac)));
      for (let k = 0; k <= n; k++) {
        const c = Math.floor(ac + (bc - ac) * k / n), r = Math.floor(ar + (br - ar) * k / n);
        if (r >= 0 && r < rows && c >= 0 && c < cols && !IDX[r * cols + c]) setCell(r * cols + c, dash, 250, 240, 230);
      }
    }
  }

  // little dust puffs where the cat skids to a stop or pushes off
  function drawDust(cx, gy, s, age, dir) {
    if (age < 0 || age > 0.7) return;
    const sx = s * aspect, fade = 1 - age / 0.7;
    const chars = [charIndex("."), charIndex("o"), charIndex("O")];
    for (let k = 0; k < 5; k++) {
      const spread = 0.35 + 0.25 * k;
      const x = cx + dir * (0.5 + spread * (0.6 + age * 1.6)) * sx;
      const y = gy - (0.08 + age * (0.5 + 0.12 * k)) * s;
      const big = age < 0.25 ? 2 : age < 0.45 ? 1 : 0;
      const c = Math.floor(x), r = Math.floor(y);
      if (r >= 0 && r < rows && c >= 0 && c < cols) {
        const v = 215 * fade;
        setCell(r * cols + c, chars[Math.max(0, big - (k % 2))], v, v * 0.95, v * 0.9);
      }
    }
  }

  // cartoon speed lines behind the running cat
  function drawSpeedLines(cx, gy, s, speed, t) {
    const k = clamp((speed - 2.5) / 3, 0, 1);
    if (k <= 0) return;
    const sx = s * aspect, dash = charIndex("-"), eq = charIndex("=");
    for (let i = 0; i < 4; i++) {
      const r = Math.floor(gy - (0.45 + 0.5 * i) * s);
      const len = Math.round(sx * k * (1.2 + 0.6 * Math.sin(i * 2.1 + t * 7)));
      const startC = Math.floor(cx - (1.2 + 0.25 * (i % 2)) * sx);
      for (let j = 0; j < len; j++) {
        const c = startC - j;
        if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
        const f = (1 - j / len) * k * 230;
        setCell(r * cols + c, j < len * 0.3 ? eq : dash, f, f, f * 1.05);
      }
    }
  }

  // ---- big letters for the speech bubble (with a hand-drawn "!")
  const BUBBLE_FONT = '"Comic Neue", "Comic Sans MS", "Chalkboard SE", cursive';
  const textCache = new Map();
  function textMask(text, th, asp) {
    const key = `${text}|${th}|${asp.toFixed(2)}`;
    if (textCache.has(key)) return textCache.get(key);
    const fs = 120, pad = 24;
    const cv = document.createElement("canvas");
    let ctx = cv.getContext("2d");
    const font = `700 ${fs}px ${BUBBLE_FONT}`;
    ctx.font = font;
    cv.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
    cv.height = Math.ceil(fs * 1.8);
    ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.font = font; ctx.fillStyle = "#fff"; ctx.textBaseline = "alphabetic";
    ctx.fillText(text, pad, Math.round(fs * 1.3));
    const Wc = cv.width, Hc = cv.height, data = ctx.getImageData(0, 0, Wc, Hc).data;
    const al = (x, y) => data[(y * Wc + x) * 4 + 3];
    let xs0 = Wc, xs1 = -1, ys0 = Hc, ys1 = -1;
    for (let y = 0; y < Hc; y++) for (let x = 0; x < Wc; x++) if (al(x, y) > 0) {
      if (x < xs0) xs0 = x; if (x > xs1) xs1 = x; if (y < ys0) ys0 = y; if (y > ys1) ys1 = y;
    }
    if (xs1 < 0) { textCache.set(key, null); return null; }
    const iw = xs1 - xs0 + 1, ih = ys1 - ys0 + 1;
    const tw = Math.max(1, Math.round(iw / ih * th * asp));
    const acc = new Float32Array(tw * th), cnt = new Float32Array(tw * th);
    for (let y = ys0; y <= ys1; y++) {
      const r = Math.floor((y - ys0) * th / ih);
      for (let x = xs0; x <= xs1; x++) {
        const c = Math.floor((x - xs0) * tw / iw);
        acc[r * tw + c] += al(x, y); cnt[r * tw + c] += 1;
      }
    }
    const mask = new Uint8Array(tw * th);
    for (let i = 0; i < mask.length; i++) mask[i] = acc[i] / Math.max(cnt[i], 1) > 85 ? 1 : 0;

    // at this size the gap in "!" closes up and it looks like "l": draw it by hand
    const toC = (px) => (px - xs0) * tw / iw, toR = (py) => (py - ys0) * th / ih;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== "!") continue;
      const p0 = pad + ctx.measureText(text.slice(0, i)).width, p1 = pad + ctx.measureText(text.slice(0, i + 1)).width;
      let ic0 = 1e9, ic1 = -1, ir0 = 1e9, ir1 = -1;
      for (let x = Math.floor(p0); x < Math.ceil(p1) && x < Wc; x++) for (let y = 0; y < Hc; y++) if (al(x, y) > 0) {
        if (x < ic0) ic0 = x; if (x > ic1) ic1 = x; if (y < ir0) ir0 = y; if (y > ir1) ir1 = y;
      }
      if (ic1 < 0) continue;
      const ca0 = Math.max(0, Math.floor(toC(p0))), cb0 = Math.min(tw, Math.ceil(toC(p1)));
      for (let r = 0; r < th; r++) for (let c = ca0; c < cb0; c++) mask[r * tw + c] = 0;
      const cc = toC((ic0 + ic1) / 2), bw = Math.max(2, Math.round(toC(ic1) - toC(ic0)));
      let ca = Math.round(cc - bw / 2);
      const cb = Math.min(tw, ca + bw); ca = Math.max(0, ca);
      const top = Math.max(0, Math.floor(toR(ir0))), bot = Math.min(th - 1, Math.ceil(toR(ir1 + 1)) - 1);
      const dot = bot - top >= 6 ? 2 : 1, gap = bot - top >= 8 ? 2 : 1;
      for (let c = ca; c < cb; c++) {
        for (let r = top; r <= bot - dot - gap; r++) mask[r * tw + c] = 1;   // the bar
        for (let r = bot - dot + 1; r <= bot; r++) mask[r * tw + c] = 1;     // the dot
      }
    }
    const res = { mask, tw, th };
    textCache.set(key, res);
    return res;
  }

  function bubbleLayout() {
    let th = Math.max(3, Math.round(rows * 0.1));
    for (;;) {
      const tm = textMask(SAY, th, aspect);
      const tw = tm ? tm.tw : SAY.length, h = tm ? th : 1;
      const padR = Math.max(1, Math.round(h * 0.6)), padC = Math.round(padR * aspect * 1.3) + 1;
      if (tw + 2 * padC + 4 <= cols || th <= 3 || !tm) return { tm, tw, th: h, padR, padC };
      th--;
    }
  }

  function drawBubble(tipC, tipR, k) {
    if (k <= 0.02) return;
    const { tm, tw, th, padR, padC } = bubbleLayout();
    const hh = th / 2 + padR, hw = tw / 2 + padC;
    const bx = Math.min(Math.max(tipC + hw * 0.55, hw + 1), cols - hw - 1);
    const by = Math.max(tipR - hh - Math.max(2, th * 0.7), hh + 1);
    const baseY = by + hh * k * 0.7;
    const tip = [bx + (tipC - bx) * k, by + (tipR - by) * k];
    // tail starts on the part of the bubble closest to the cat, so it stays short and solid
    const tb = bx + clamp(tipC - hw * 0.15 - bx, -hw * 0.6, hw * 0.6) * k;
    const tbw = Math.max(3, hw * 0.3) * k / 2;
    const tail = triangle([tb - tbw, baseY], [tb + tbw, baseY], tip);
    const inside = (c, r) => {
      const C = c + 0.5, R = r + 0.5;
      return ((C - bx) / (hw * k)) ** 4 + ((R - by) / (hh * k)) ** 4 <= 1 || tail(C, R);
    };
    const r0 = Math.max(0, Math.floor(Math.min(by - hh * k, tip[1])) - 1), r1 = Math.min(rows - 1, Math.ceil(Math.max(by + hh * k, tip[1])) + 1);
    const c0 = Math.max(0, Math.floor(Math.min(bx - hw * k, tip[0])) - 1), c1 = Math.min(cols - 1, Math.ceil(Math.max(bx + hw * k, tip[0])) + 1);
    const fill = charIndex("#"), rim = charIndex("@");
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!inside(c, r)) continue;
      const edge = !(inside(c - 1, r) && inside(c + 1, r) && inside(c, r - 1) && inside(c, r + 1))
        || r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
      if (edge) setCell(r * cols + c, rim, 217, 119, 6);             // amber rim (#D97706)
      else setCell(r * cols + c, fill, 251, 241, 228);              // light peach inside, like the papers (#FBF1E4)
    }
    if (k > 0.85) {
      const top = Math.round(by - th / 2), left = Math.round(bx - tw / 2);
      if (!tm) {
        for (let j = 0; j < SAY.length; j++) {
          const r = top, c = left + j;
          if (r >= 0 && r < rows && c >= 0 && c < cols) setCell(r * cols + c, charIndex(SAY[j]), 28, 37, 65);
        }
      } else {
        for (let r = 0; r < tm.th; r++) for (let c = 0; c < tm.tw; c++) {
          if (!tm.mask[r * tm.tw + c]) continue;
          const rr = r + top, cc = c + left;
          if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) setCell(rr * cols + cc, rim, 28, 37, 65);   // navy letters (#1C2541)
        }
      }
    }
  }

  function pop(u) {
    u = clamp(u, 0, 1);
    const c = 1.7;
    return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
  }

  // where the cat is at time t: bounce in with little hops, stand and talk, wind up, zoom off
  const LEAVE_WINDUP = 0.3;
  // the hop-in: each hop is a leap through the air, then a squishy landing that is also
  // the crouch for the next one. Heights alternate small/big so it looks playful.
  const HOP_H = [0.65, 1.0, 0.7, 1.1, 0.5], HOP_T = WALK_IN / HOP_H.length, HOP_AIR = 0.7;
  function hopAt(t) {        // -> { i: which hop, air: 0..1 while airborne or -1, land: 0..1 on the ground }
    const i = Math.min(HOP_H.length - 1, Math.floor(Math.max(0, t) / HOP_T));
    const u = clamp(t / HOP_T - i, 0, 1);
    return u < HOP_AIR ? { i, air: u / HOP_AIR, land: -1 } : { i, air: -1, land: (u - HOP_AIR) / (1 - HOP_AIR) };
  }
  function catX(t, start, mid, end) {
    const d = mid - start;
    if (t < WALK_IN) {
      const h = hopAt(t), n = HOP_H.length;
      const p = h.air >= 0 ? h.air * (0.85 + 0.15 * h.air) : 1;   // eases a touch into each landing
      return start + d * (h.i + p) / n;
    }
    const te = t - WALK_IN - TALK - LEAVE_WINDUP;
    if (te <= 0) return mid;
    return mid + (end - mid) * Math.pow(Math.min(1, te / (WALK_OUT - LEAVE_WINDUP)), 1.7);
  }

  const TALK_SCRIPT = 3.0;

  // a damped wobble: 0 -> peak -> settles
  const wobble = (q, freq, damp) => (q < 0 ? 0 : Math.exp(-damp * q) * Math.sin(freq * q));

  function drawIntro(t) {
    const s = rows * 0.235 / 2.6, sx = s * aspect, gy = rows * 0.78;   // ~85% of the old cat
    const start = -2.4 * sx, mid = cols * 0.5 - 0.3 * sx, end = cols + 2.6 * sx;
    const x = catX(t, start, mid, end);
    const speed = Math.abs(x - catX(t - 0.04, start, mid, end)) / 0.04 / sx;   // cat units per second
    const moving = speed > 0.05;
    const walk = (x - start) / sx * 3.4;
    const breathe = 0.014 * Math.sin(t * 3.2);
    const P = {
      t, walk, moving, stride: 1, hop: 0, reach: 0, sqx: 1 - breathe, sqy: 1 + breathe, lean: 0,
      headTilt: 0, headBob: 0, bob: 0, mouth: 0, happy: false, blink: (t % 3.1) < 0.12,
      wave: 0, wavePh: 0, earTwitch: Math.max(0, Math.sin(((t % 2.7) / 0.25) * Math.PI)) * ((t % 2.7) < 0.25 ? 1 : 0),
      tailWag: 1, tailSpeed: 4,
    };
    if (moving) {                                     // bouncy trot with squash and stretch
      const st = Math.abs(Math.sin(walk)), k = Math.min(1.6, 0.75 + speed * 0.14);
      P.bob = 0.1 * k * st;
      P.sqy = 1 + 0.07 * k * (st - 0.5); P.sqx = 1 / P.sqy;
      P.lean = -0.05 * k;                             // leaning into the run
      P.headBob = 0.045 * Math.sin(2 * walk - 0.9);   // the head follows a beat later
      P.headTilt = 0.06 * Math.sin(walk);
      P.stride = Math.min(1.4, 0.85 + speed * 0.1);
      P.tailSpeed = 5 + speed;
    }
    let hop = null;
    if (t < WALK_IN) {                                // hopping in instead of trotting
      hop = hopAt(t);
      P.moving = false; P.bob = 0; P.stride = 1;
      if (hop.air >= 0) {                             // airborne: stretch on the way up and down, round at the top
        const a = hop.air, arc = Math.sin(Math.PI * a);
        P.hop = HOP_H[hop.i] * arc;
        P.sqy = 1 + 0.13 * Math.abs(Math.cos(Math.PI * a)); P.sqx = 1 / P.sqy;
        P.lean = -0.16 * Math.cos(Math.PI * a);       // nose up on take-off, nose down to land
        P.reach = arc;                                // paws stretched out front and back
        P.headTilt = 0.08 * Math.cos(Math.PI * a);
        P.headBob = -0.05 * arc;                      // the head lags behind the leap
        P.tailSpeed = 9;
      } else {                                        // landing squish, which is also the next crouch
        const sq = Math.sin(Math.PI * hop.land) * (hop.i === HOP_H.length - 1 ? 0.6 : 1);
        P.sqy = 1 - 0.17 * sq; P.sqx = 1 + 0.11 * sq;
        P.headBob = -0.06 * sq;
      }
    }

    let bubble = 0;
    const tt = (t - WALK_IN) * (TALK_SCRIPT / TALK);  // the hello is timed in its own 3 s, played a bit quicker
    if (tt >= 0 && tt < TALK_SCRIPT) {                // crouch, hop, say the name, wave
      if (tt < 0.18) {
        const c = Math.sin(Math.PI / 2 * tt / 0.18);
        P.sqy = 1 - 0.14 * c; P.sqx = 1 + 0.09 * c;
      } else if (tt < 0.6) {
        const p = (tt - 0.18) / 0.42;
        P.hop = 0.5 * Math.sin(Math.PI * p);
        P.sqy = 1 + 0.12 * Math.abs(Math.cos(Math.PI * p)); P.sqx = 1 / P.sqy;
      } else {
        const sq = 0.13 * wobble(tt - 0.6, 15, 6);
        P.sqy -= sq; P.sqx += sq * 0.6;
      }
      P.mouth = tt > 0.35 && tt < 1.35 ? (Math.sin(tt * 15) > -0.2 ? 1 : 0.3) : 0;
      P.happy = tt > 1.35 && tt < 2.5;
      P.wave = smoothstep((tt - 1.0) / 0.22) * (1 - smoothstep((tt - 2.4) / 0.22));
      P.wavePh = tt * 12;
      P.headTilt = -0.17 * smoothstep((tt - 0.9) / 0.35) * (1 - smoothstep((tt - 2.5) / 0.35));
      P.tailSpeed = 8;
      if (tt > 1.9 && tt < 2.15) P.earTwitch = Math.sin((tt - 1.9) / 0.25 * Math.PI);
      bubble = pop((tt - 0.35) / 0.35) * (1 - smoothstep((tt - (TALK_SCRIPT - 0.35)) / 0.3));
    }
    const te = t - WALK_IN - TALK;
    if (te >= 0 && te < LEAVE_WINDUP) {               // wind-up before zooming off
      const c = smoothstep(te / 0.3);
      P.sqy = 1 - 0.12 * c; P.sqx = 1 + 0.08 * c; P.lean = 0.14 * c;
    }

    drawCat(x, gy, s, P);
    if (hop && hop.land >= 0) {                                               // a soft puff at each landing
      const age = hop.land * HOP_T * (1 - HOP_AIR) + 0.1;
      drawDust(x + 0.1 * sx, gy, s, age, 1); drawDust(x - 0.6 * sx, gy, s, age, -1);
    }
    drawDust(x - 0.4 * sx, gy, s, te - LEAVE_WINDUP, -1);                     // push-off puff behind
    if (te > LEAVE_WINDUP) drawSpeedLines(x, gy, s, speed, t);
    const [bc, br] = catToScreen(x, gy, s, P, 1.2, 2.4, true);
    drawBubble(bc, br, bubble);
  }

  // ================================================================ display
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  let gw = 6, gh = 11, atlas = null, atlasChars = 0, image = null, image32 = null, bgLevel = Math.round(TINT * 256);

  function buildAtlas(fontPx) {
    const mono = `700 ${fontPx}px Consolas, Menlo, "DejaVu Sans Mono", "Courier New", monospace`;
    const cv = document.createElement("canvas");
    let c2 = cv.getContext("2d");
    c2.font = mono;
    gw = Math.max(2, Math.round(c2.measureText("@").width));
    gh = Math.max(3, Math.round(fontPx * 1.12));
    cv.width = gw * CHARS.length; cv.height = gh;
    c2 = cv.getContext("2d", { willReadFrequently: true });
    c2.fillStyle = "#000"; c2.fillRect(0, 0, cv.width, cv.height);
    c2.font = mono; c2.fillStyle = "#fff"; c2.textBaseline = "alphabetic"; c2.textAlign = "center";
    CHARS.forEach((ch, i) => { if (ch !== " ") c2.fillText(ch, i * gw + gw / 2, Math.round(gh * 0.8)); });
    const d = c2.getImageData(0, 0, cv.width, cv.height).data;
    atlas = new Uint16Array(CHARS.length * gw * gh);   // glyph brightness with the tint already mixed in
    for (let i = 0; i < CHARS.length; i++)
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++)
        atlas[(i * gh + y) * gw + x] = bgLevel + ((d[(y * cv.width + i * gw + x) * 4] * (256 - bgLevel)) >> 8);
    atlasChars = CHARS.length;
  }

  function layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    const k = Math.max(0.6, Math.min(dpr, 2, Math.sqrt(2.6e6 / (vw * vh))));   // keep the pixel count sane
    const fontPx = Math.max(6, Math.round(vh * k / 100 / 1.12));             // about 100 rows of text
    buildAtlas(fontPx);
    const c = Math.max(20, Math.floor(vw * k / gw)), r = Math.max(12, Math.floor(vh * k / gh));
    canvas.width = c * gw; canvas.height = r * gh;
    canvas.style.width = `${(c * gw) / k}px`; canvas.style.height = `${(r * gh) / k}px`;
    aspect = gh / gw;
    resizeGrid(c, r);
    image = ctx.createImageData(canvas.width, canvas.height);
    image32 = new Uint32Array(image.data.buffer);
    textCache.clear();
    // shape the name's big letters now, while nothing is moving, instead of on the frame the
    // speech bubble pops up (that one frame took ~100 ms on a slow phone: a visible stutter)
    if (INTRO) (window.requestIdleCallback || ((f) => setTimeout(f, 50)))(() => bubbleLayout(), { timeout: 1500 });
  }

  function compose() {
    if (atlasChars !== CHARS.length) buildAtlas(Math.round(gh / 1.12));
    const W = canvas.width, px = image32;      // one 32-bit write per pixel (RGBA, little-endian)
    px.fill(0xff000000);
    const gsz = gw * gh;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c, R = RGB[k * 3], G = RGB[k * 3 + 1], Bc = RGB[k * 3 + 2];
        if ((R | G | Bc) === 0) continue;
        let a = IDX[k] * gsz, p = r * gh * W + c * gw;
        for (let y = 0; y < gh; y++, p += W - gw) {
          for (let x = 0; x < gw; x++, p++, a++) {
            const w = atlas[a];
            px[p] = 0xff000000 | (((Bc * w) >> 8) << 16) | (((G * w) >> 8) << 8) | ((R * w) >> 8);
          }
        }
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  // ---------------------------------------------------------------- music
  // "Heartbeat" plays through YouTube's player, kept invisible. It starts together with
  // the flowers: the song is buffered (muted) while the cat walks, and the bouquet's first
  // frame waits until YouTube really is playing, so sound and growth begin on the same
  // frame. It loops while the bouquet stays and restarts with Re-bloom.
  // Browsers only allow sound after a tap, so the page first shows "tap to open". iPhones
  // are strictest: the player must be *started during that tap*, or the song is refused
  // later. So "tap to open" only appears once the player has loaded, and the tap itself
  // starts the player (muted, just to buffer); YouTube then plays when the flowers start.
  // The YouTube video itself is never shown, and there is no other button to tap.
  const MUSIC_ON = params.get("music") !== "0";
  const YT_ID = /^[\w-]{11}$/.test(params.get("yt") || "") ? params.get("yt") : "WOD_R7Yu8vw";   // ids are 11 chars
  const YT_START = Math.max(0, parseFloat(params.get("ytstart") || "0") || 0);   // skip silence at the start
  const FADE_IN = 0.15, FADE_OUT = 0.5;     // short fade-in: just enough to avoid a click
  const MAX_HOLD = 3.0;                     // never wait longer than this for the music
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
              (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const music = {
    player: null, ready: false, failed: false,
    want: false,        // the bouquet wants music now
    playing: false,     // YouTube says it's playing (and it isn't the muted pre-buffer)
    priming: false, primed: false, primeTimer: 0,
    fade: 0, sentVol: -1, sentMute: null,
    volume: 0.7, muted: false, paused: false,
  };
  try {
    const s = JSON.parse(localStorage.getItem("ffh-sound") || "null");
    if (s && typeof s.volume === "number") {
      music.volume = Math.min(1, Math.max(0, s.volume));
      music.muted = !!s.muted;
    }
  } catch (e) { /* storage blocked: defaults are fine */ }

  const ytBox = document.getElementById("yt");
  let gateWaiting = false;               // "tap to open" is on screen
  let gateLoading = false;               // ...but not tappable yet: the player is still loading
  let lastForcedPause = 0;

  function musicFailed() {
    music.failed = true;
    music.want = false;
    if (ytBox) ytBox.hidden = true;
    hideSound();
    gateReady();                         // no music: let the page open anyway
  }

  function loadYouTube() {
    if (!MUSIC_ON || !ytBox) return;
    window.onYouTubeIframeAPIReady = () => {
      try { createPlayer(); } catch (e) { musicFailed(); }
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = musicFailed;
    document.head.appendChild(s);
  }

  function createPlayer() {
      music.player = new YT.Player("yt-player", {
        host: "https://www.youtube-nocookie.com",          // YouTube's privacy-enhanced mode
        width: 200, height: 200, videoId: YT_ID,
        playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0, fs: 0,
                      iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => {
            music.ready = true;
            music.sentVol = -1; music.sentMute = null;
            if (gateWaiting) gateReady();
            else if (music.want && !music.paused) playFromStart();
            else if (started) primeMusic();
            if (started) showSound();                // page opened before YouTube was ready
          },
          onStateChange: (e) => {
            const S = YT.PlayerState;
            if (e.data === S.PLAYING) {
              if (music.priming) {
                endPriming();
                if (!music.want) return;             // buffered: wait silently for the flowers
              }
              // the song belongs to the flowers page only: if anything else starts it
              // (lock-screen / headphone / media keys) while the folder is showing, stop it
              if (!started || leaving || !music.want) { music.player.pauseVideo(); return; }
              music.playing = true;
            } else if (e.data === S.ENDED) {
              music.playing = false;
              if (music.want && !music.paused) playFromStart(true);   // loop
            } else if (e.data === S.PAUSED || e.data === S.BUFFERING) {
              music.playing = false;
            }
          },
          onError: musicFailed,
        },
      });
  }

  // while the cat walks: play a moment muted so YouTube has the start buffered
  function primeMusic() {
    if (!music.ready || music.failed || music.primed || music.priming || music.want) return;
    music.priming = true;
    applyVolume();                       // mutes (see applyVolume)
    music.player.seekTo(YT_START, true);
    music.player.playVideo();
    music.primeTimer = setTimeout(endPriming, 6000);   // never started: give up quietly
  }
  function endPriming() {
    if (!music.priming) return;
    clearTimeout(music.primeTimer);
    music.priming = false;
    music.primed = true;
    if (!music.want) {
      music.player.pauseVideo();
      music.player.seekTo(YT_START, true);
    }
    applyVolume();
  }

  function playFromStart(looping) {
    const p = music.player;
    if (!music.ready || music.failed) return;
    if (!looping) music.fade = 0;
    music.playing = false;
    applyVolume();
    p.seekTo(YT_START, true);
    p.playVideo();
  }

  function musicStart() {
    if (music.want || music.failed) return;
    music.want = true;
    if (!music.paused) playFromStart();
  }

  function musicRestart() {              // Re-bloom: back to the start of the song
    if (!music.want) { musicStart(); return; }
    if (!music.paused) playFromStart();
  }

  function musicStop() {
    if (!music.want) return;
    music.want = false;            // musicUpdate fades it out, then pauses
    if (music.fade === 0 && music.ready && !music.failed) {   // never got going: stop right away
      music.player.pauseVideo();
    }
  }

  function musicPause(pause) {
    music.paused = pause;
    if (!music.ready || music.failed || !music.want) return;
    if (pause) music.player.pauseVideo();
    else music.player.playVideo();
  }

  // should the flowers wait for the song? (only at their very first frame)
  function musicHolding() {
    if (!MUSIC_ON || music.failed || music.paused) return false;
    return !music.playing;
  }

  // every frame: fade in/out and send the volume to YouTube when it changes
  function musicUpdate(dt) {
    if (!music.ready || music.failed) return;
    const st = music.player.getPlayerState();
    if (music.want && !music.priming && st === YT.PlayerState.PLAYING) music.playing = true;   // missed event
    if (!music.want && !music.priming && music.fade === 0 && st === YT.PlayerState.PLAYING) {
      const now = performance.now();               // playing when it shouldn't (a pause got lost)
      if (now - lastForcedPause > 500) { music.player.pauseVideo(); lastForcedPause = now; }
    }
    if (music.want) {
      if (music.playing) music.fade = Math.min(1, music.fade + dt / FADE_IN);
    } else if (music.fade > 0) {
      music.fade = Math.max(0, music.fade - dt / FADE_OUT);
      if (music.fade === 0) {
        music.player.pauseVideo();
      }
    }
    applyVolume();
  }

  // ------------------------------------------------------------- sound control
  const soundBox = document.getElementById("sound");
  const muteBtn = document.getElementById("mute");
  const volSlider = document.getElementById("volume");

  function applyVolume() {
    const silent = music.muted || music.volume === 0;
    if (music.ready && !music.failed) {
      const vol = Math.round(100 * music.fade * music.volume * music.volume);   // squared: feels even
      if (vol !== music.sentVol) { music.player.setVolume(vol); music.sentVol = vol; }
      const mute = silent || music.priming;        // iPhones ignore setVolume but obey mute
      if (mute !== music.sentMute) {
        if (mute) music.player.mute(); else music.player.unMute();
        music.sentMute = mute;
      }
    }
    if (!soundBox) return;
    const pct = Math.round(music.volume * 100);
    volSlider.value = String(pct);
    volSlider.style.setProperty("--v", `${pct}%`);
    soundBox.dataset.level = silent ? "0" : music.volume < 0.5 ? "1" : "2";
    soundBox.classList.toggle("muted", silent);
    muteBtn.setAttribute("aria-label", silent ? "Unmute music" : "Mute music");
    muteBtn.setAttribute("aria-pressed", silent ? "true" : "false");
  }

  function saveVolume() {
    try {
      localStorage.setItem("ffh-sound", JSON.stringify({ volume: music.volume, muted: music.muted }));
    } catch (e) { /* not saved, that's ok */ }
  }

  function showSound() {
    if (!soundBox || music.failed || !music.ready) return;     // only once there is music to control
    soundBox.hidden = false;
    requestAnimationFrame(() => soundBox.classList.add("show"));
  }
  function hideSound() {
    if (!soundBox) return;
    soundBox.classList.remove("show");
    soundBox.hidden = true;
  }

  if (soundBox) {
    if (IOS) soundBox.classList.add("no-slider");    // iPhone volume is the hardware buttons
    muteBtn.addEventListener("click", () => {
      if (music.muted || music.volume === 0) {
        music.muted = false;
        if (music.volume === 0) music.volume = 0.5;
      } else {
        music.muted = true;
      }
      applyVolume(); saveVolume();
    });
    volSlider.addEventListener("input", () => {
      music.volume = Math.min(1, Math.max(0, volSlider.value / 100));
      music.muted = false;
      applyVolume();
    });
    volSlider.addEventListener("change", saveVolume);
    applyVolume();
  }

  // ---------------------------------------------------------------- loop
  const bouquet = makeBouquet(SEED), tulips = makeTulips(SEED);
  let t = 0, last = performance.now(), paused = false, started = false;
  const B0 = INTRO ? INTRO_END : 0;      // time the bouquet starts
  let held = 0;                          // seconds the first flower frame waited for the song

  function setPaused(p) {
    paused = p;
    musicPause(p);
  }

  // two looks: 1 = the lily bouquet, 2 = a bunch of yellow tulips.
  // sceneStart is the time the current look began growing (later than t during a switch).
  let variant = 1, sceneStart = B0, wantSwitch = false;
  function resetScene() { sceneStart = B0; morph = null; wantSwitch = false; }

  // "Re-bloom" button: shows once the lilies are open, regrows the flowers (no cat replay).
  // The little lily button next to it switches between the two looks.
  const rebloomBtn = document.getElementById("rebloom");
  const swapBtn = document.getElementById("lilyswap");
  const BLOOMED_AT = 9.5;          // bouquet seconds until (nearly) every lily is open
  let buttonShown = false;
  function setButton(show) {
    if (show === buttonShown) return;
    buttonShown = show;
    for (const b of [rebloomBtn, swapBtn]) {
      if (!b) continue;
      b.classList.toggle("show", show);
      b.tabIndex = show ? 0 : -1;
    }
  }
  function setSwapLabel() {
    if (!swapBtn) return;
    swapBtn.dataset.next = variant === 1 ? "2" : "1";
    swapBtn.setAttribute("aria-label", variant === 1 ? "Switch to the yellow tulips" : "Switch back to the lilies");
  }
  function rebloom() {
    if (!started || leaving) return;     // only on the flowers page
    t = B0;
    resetScene();
    held = 0;
    setPaused(false);
    setButton(false);
    musicRestart();
  }
  if (rebloomBtn) rebloomBtn.addEventListener("click", rebloom);
  function swapLilies() {
    if (!started || leaving || morph || !buttonShown) return;
    wantSwitch = true;                   // the next frame turns what's on screen into particles
    setPaused(false);
    setButton(false);
    swapBtn.classList.remove("spin"); void swapBtn.offsetWidth; swapBtn.classList.add("spin");
  }
  if (swapBtn) {
    swapBtn.addEventListener("click", swapLilies);
    swapBtn.addEventListener("animationend", (e) => { if (e.animationName === "lily-spin") swapBtn.classList.remove("spin"); });
  }
  setSwapLabel();

  function renderFrame(time) {
    IDX.fill(0); RGB.fill(0);
    drawStars(time);
    if (INTRO && time < INTRO_END) {
      drawIntro(time);
      setButton(false);
      if (started) musicStop();
    } else {
      const tb = time - sceneStart;
      if (tb >= 0) {
        if (variant === 1) drawBouquet(bouquet, tb); else drawTulips(tulips, tb);
        drawMessage(tb);
      }
      if (wantSwitch) {
        wantSwitch = false;
        if (tb >= 0) {
          startMorph(time, 3 - variant);
          if (morph) { variant = 3 - variant; sceneStart = time + MORPH_ARRIVE; setSwapLabel(); }
        }
      }
      if (morph) {
        const s = time - morph.start;
        if (s >= MORPH_END || s < 0) morph = null; else drawMorph(s);
      }
      setButton(!leaving && !morph && time - sceneStart > (variant === 1 ? BLOOMED_AT : TULIP_BLOOMED));
      if (started) musicStart();
    }
    compose();
  }

  function tick(now) {
    const dt = Math.min(0.25, (now - last) / 1000);   // keeps real speed on slow phones, no jump after a tab switch
    last = now;
    if (!running) { ticking = false; return; }       // back at the folder: the loop rests
    if (!paused && !leaving) {
      let nt = t + dt;
      // the flowers' first frame waits for the song, so both start together
      if (started && t <= B0 && nt >= B0) {
        if (t < B0) { t = B0; renderFrame(t); }       // reach the first frame (starts the music)
        if (musicHolding() && held < MAX_HOLD) { held += dt; nt = B0; }
      }
      if (nt < B0) held = 0;
      t = nt;
    }
    renderFrame(t);
    musicUpdate(dt);
    requestAnimationFrame(tick);
  }

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { layout(); if (!started) renderFrame(0); }, 150);
  });
  window.addEventListener("keydown", (e) => {
    if (!started) return;
    if (e.code === "Space" && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement)) {
      setPaused(!paused); e.preventDefault();
    }
    if (e.key === "r" || e.key === "R") { t = 0; resetScene(); held = 0; setPaused(false); if (!INTRO) musicRestart(); }
  });

  // background tab: the animation stops, so the song waits too (and they stay in sync)
  document.addEventListener("visibilitychange", () => {
    if (!music.ready || music.failed || !music.want || paused) return;
    if (document.hidden) music.player.pauseVideo(); else music.player.playVideo();
  });

  // debugging / screenshots: window.renderAt(seconds[, look 1|2]) draws one frame and pauses
  window.renderAt = (sec, look) => {
    if (look === 1 || look === 2) { variant = look; setSwapLabel(); }
    resetScene(); setPaused(true); t = sec; renderFrame(t);
  };
  window.musicState = () => ({
    ready: music.ready, failed: music.failed, want: music.want, playing: music.playing,
    fade: +music.fade.toFixed(2), volume: music.sentVol, muted: music.sentMute,
    priming: music.priming, primed: music.primed, held: +held.toFixed(2),
    bouquetTime: +(t - B0).toFixed(2),
    youtube: music.ready ? music.player.getPlayerState() : null,
    at: music.ready ? +music.player.getCurrentTime().toFixed(1) : null,
  });

  let running = false, ticking = false, leaving = false;
  function begin() {
    started = true;
    running = true;
    last = performance.now();
    if (!ticking) { ticking = true; requestAnimationFrame(tick); }
  }

  // ------------------------------------------------------------- two pages
  // Home is the folder (welcome.js). "Flowers for u" is its own page at #flowers: the cat,
  // the bouquet, Re-bloom, the sound control, the home button, and the music, which only
  // ever plays there. A direct link to #flowers opens it with "tap to open" (phones need a
  // tap before music); the browser's back/forward buttons move between the two pages.
  const welcome = window.ffhWelcome || null;   // the folder screen, if it loaded
  const FLOWERS = "#flowers";
  const onFlowersPage = () => location.hash === FLOWERS;
  const homeUrl = () => location.pathname + location.search;
  const gate = document.getElementById("gate");
  const homeBtn = document.getElementById("home");
  let cameFromHome = false;              // #flowers was pushed by tapping the polaroid
  let gateShown = false;

  function showHome() {
    if (!homeBtn || !welcome) return;
    homeBtn.hidden = false;
    requestAnimationFrame(() => homeBtn.classList.add("show"));
  }
  function hideHome() {
    if (!homeBtn) return;
    homeBtn.classList.remove("show");
    homeBtn.hidden = true;
  }
  function showGate() {
    if (!gate) return;
    gateShown = true;
    gateWaiting = true;
    gate.classList.remove("gone");
    gate.classList.toggle("loading", gateLoading);
    gate.hidden = false;
    gate.focus({ preventScroll: true });
  }
  function hideGate() {
    if (!gate) return;
    gateShown = false;
    gate.hidden = true;
  }

  // the song is silenced and rewound: nothing is primed, nothing is wanted
  function stopMusic() {
    clearTimeout(music.primeTimer);
    music.priming = false; music.primed = false;
    music.want = false; music.fade = 0; music.playing = false;
    music.paused = false; paused = false;
    if (music.ready && !music.failed) music.player.pauseVideo();   // (no seekTo: on a fresh player it would start playing)
    applyVolume();
  }

  function enterFlowers() {              // the flowers page starts (after a tap)
    if (MUSIC_ON) showSound(); else hideSound();
    showHome();
    begin();
  }

  // leave the flowers page: fade the bouquet and the song out, then show the folder
  function leaveFlowers() {
    if (leaving) return;
    if (!started) {                      // still at "tap to open" (or not started at all)
      hideGate();
      stopMusic();
      gateWaiting = true;
      if (welcome) welcome.show();
      return;
    }
    leaving = true;
    started = false;                     // the frames stop asking for the song...
    musicStop();                         // ...and it fades out (musicUpdate), then pauses
    setButton(false);
    hideSound();
    hideHome();
    canvas.classList.add("leaving");
    setTimeout(() => {
      running = false;
      leaving = false;
      cameFromHome = false;
      stopMusic();
      t = 0; held = 0;
      variant = 1; resetScene(); setSwapLabel();   // next visit starts with the bouquet again
      renderFrame(0);                    // just the stars again
      canvas.classList.remove("leaving");
      gateWaiting = true;
      if (onFlowersPage()) { showGate(); return; }   // went "forward" again meanwhile
      if (welcome) welcome.show();
    }, 550);
  }

  // show whichever page the address says
  function route() {
    if (onFlowersPage()) {
      if (started || leaving) return;
      if (welcome) welcome.hide();
      if (!MUSIC_ON) { gateWaiting = false; enterFlowers(); return; }   // no music: no tap needed
      showGate();
    } else if (started || leaving || gateShown) {
      leaveFlowers();
    }
  }

  function goHome() {                    // the home button
    if (cameFromHome) { history.back(); return; }   // popstate -> route() -> leaveFlowers()
    history.pushState(null, "", homeUrl());
    leaveFlowers();
  }
  if (homeBtn) homeBtn.addEventListener("click", goHome);
  if (gate) gate.addEventListener("click", () => { if (!gateLoading) openGate(); });
  window.addEventListener("popstate", () => { if (welcome) route(); });

  loadYouTube();
  const fontReady = document.fonts && document.fonts.load
    ? Promise.race([document.fonts.load(`700 120px "Comic Neue"`), new Promise((r) => setTimeout(r, 2500))])
    : Promise.resolve();
  fontReady.catch(() => {}).then(() => {
    layout();
    renderFrame(0);                      // the starry sky behind the folder / "tap to open"
    // while the folder just sits there, draw the cat and a full bouquet once off-screen (never
    // painted: the next frame clears the grid) so the browser has that code compiled before the
    // show. Otherwise the first bouquet frame stalls on slow phones as the lilies start to grow.
    (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(() => {
      if (started) return;
      const s0 = sparkle;                // leave the twinkle's random sequence untouched
      if (INTRO) drawIntro(WALK_IN + 1.3);
      drawBouquet(bouquet, 8);
      drawTulips(tulips, 9);
      sparkle = s0;
    }, { timeout: 3000 });
    gateWaiting = true;
    if (MUSIC_ON && !music.ready && !music.failed) {
      gateLoading = true;                // taps open the page once YouTube has loaded
      setTimeout(gateReady, 10000);      // YouTube very slow or blocked: open without music
    }
    if (welcome) {
      // the folder's "Flowers for u" polaroid opens the flowers page
      welcome.connect(() => {
        if (gateLoading || !gateWaiting) return null;
        gateWaiting = false;
        primeMusic();                    // right inside the tap: this is what unlocks iPhones
        history.pushState({ ffh: "flowers" }, "", FLOWERS);
        cameFromHome = true;
        return () => {                   // the folder has faded away
          if (!onFlowersPage()) { cameFromHome = false; stopMusic(); gateWaiting = true; welcome.show(); return; }
          enterFlowers();
        };
      });
      welcome.setReady(!gateLoading);
      route();
      return;
    }
    // no folder (?folder=0, or React didn't load): the plain "tap to open"
    if (!MUSIC_ON || !gate) { hideSound(); begin(); return; }
    showGate();
  });

  function gateReady() {
    if (!gateLoading) return;
    gateLoading = false;
    if (welcome) welcome.setReady(true);
    if (gate) gate.classList.remove("loading");
  }

  function openGate() {
    if (!gateWaiting || !gateShown) return;
    gateWaiting = false;
    gateShown = false;
    gate.classList.add("gone");
    setTimeout(() => { if (!gateShown) gate.hidden = true; }, 500);
    primeMusic();                        // right inside the tap: this is what unlocks iPhones
    enterFlowers();
  }
})();
