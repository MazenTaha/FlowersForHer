// HoloCard (React Bits), ported to plain JS for this page: no build step, React from the CDN.
// A card picture drawn through a WebGL shader that lays a holographic foil over it. The card
// tilts toward the pointer (or a finger dragged across it), the foil and the glittery border
// catch the light, and left alone it drifts slowly so the foil keeps shimmering.
// Exposes window.HoloCard (a React component). Styles live in holocard.css.
//
// Trimmed to what the license uses: one foil, "shards" (cracked-glass facets), and no card
// back to flip to. (The React Bits original also has other foils and a flippable back.)
// Props: image, alt, foilColor, intensity, scale, edgeSparkle, frame, glare, tiltMax,
// hoverScale, radius, width, idle, shadow, className, style.
(() => {
  "use strict";
  const React = window.React;
  if (!React) return;
  const h = React.createElement;
  const { useEffect, useRef, useState } = React;

  const PERSPECTIVE = 1100;
  const CARD_RATIO = 63 / 88;

  const VERTEX = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  const FRAGMENT = `#version 300 es
precision highp float;

uniform sampler2D uArt;
uniform vec2 uSize;
uniform float uAspect;
uniform vec2 uTilt;
uniform vec2 uLight;
uniform float uDistance;
uniform float uIntensity;
uniform float uScale;
uniform float uEdge;
uniform float uFrame;
uniform float uRadius;
uniform float uGlare;
uniform vec3 uFoil;
uniform float uReady;

out vec4 outColor;

const float TAU = 6.28318530718;

struct Foil {
  float mask;
  float angle;
  float jitter;
  vec2 facet;
};

float hash(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash2(vec2 p) {
  return vec2(hash(p), hash(p + 17.31));
}

vec3 hue(float t) {
  t = abs(fract(t * 0.5) * 2.0 - 1.0);
  vec3 c = mix(vec3(0.1, 0.25, 1.0), vec3(0.0, 0.85, 1.0), smoothstep(0.0, 0.25, t));
  c = mix(c, vec3(0.25, 1.0, 0.2), smoothstep(0.25, 0.45, t));
  c = mix(c, vec3(1.0, 0.92, 0.05), smoothstep(0.45, 0.65, t));
  c = mix(c, vec3(1.0, 0.45, 0.05), smoothstep(0.65, 0.85, t));
  return mix(c, vec3(0.95, 0.12, 0.3), smoothstep(0.85, 1.0, t));
}

Foil shards(vec2 p) {
  vec2 g = p * 19.0 * uScale;
  vec2 base = floor(g);
  float best = 9.0;
  float second = 9.0;
  vec2 id = base;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 cell = base + vec2(float(i), float(j));
      float d = length(cell + 0.08 + hash2(cell) * 0.84 - g);
      if (d < best) {
        second = best;
        best = d;
        id = cell;
      } else if (d < second) {
        second = d;
      }
    }
  }
  float crack = smoothstep(0.015, 0.07, second - best);
  float shine = 0.25 + 0.75 * pow(hash(id + 7.7), 2.0);
  return Foil((0.2 + 0.8 * crack) * shine, hash(id + 3.17) * TAU, hash(id + 11.73), (hash2(id + 5.0) - 0.5) * 0.5);
}

vec3 sparkles(vec2 p, vec3 halfway, vec2 sweep, float awake) {
  vec2 g = p * 62.0;
  vec2 cell = floor(g);
  vec2 d = fract(g) - 0.5 - (hash2(cell) - 0.5) * 0.36;
  float spin = hash(cell + 3.0) * TAU;
  d = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * d;
  vec2 a = abs(d);
  float hexagon = max(a.x * 0.866 + a.y * 0.5, a.y);
  float size = mix(0.22, 0.38, hash(cell + 2.0));
  float piece = smoothstep(size, size - 0.07, hexagon) * step(0.42, hash(cell + 4.0));
  vec3 facet = normalize(vec3((hash2(cell + 6.0) - 0.5) * 0.9, 1.0));
  float flash = pow(max(dot(facet, halfway), 0.0), 6.0);
  vec3 tint = hue(dot(sweep, vec2(cos(spin), sin(spin))) * 1.2 + dot(sweep, vec2(0.8, 0.6)) * 0.8 + hash(cell + 8.0) * 0.5);
  vec3 color = piece * tint * (0.3 + 1.6 * flash) * awake;
  vec2 fine = p * 210.0;
  vec2 speckCell = floor(fine);
  float speck = smoothstep(0.24, 0.0, length(fract(fine) - 0.5 - (hash2(speckCell) - 0.5) * 0.5)) * step(0.72, hash(speckCell + 1.0));
  float speckFlash = pow(max(dot(normalize(vec3((hash2(speckCell + 2.0) - 0.5) * 0.9, 1.0)), halfway), 0.0), 10.0);
  return color + vec3(1.2) * speck * speckFlash * (1.0 - piece);
}

void main() {
  vec2 uv = vec2(gl_FragCoord.x / uSize.x, 1.0 - gl_FragCoord.y / uSize.y);
  vec2 p = vec2(uv.x, uv.y * uAspect);
  vec2 center = vec2(0.5, 0.5 * uAspect);
  vec2 q = abs(p - center) - center + uRadius;
  float outside = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  float pixel = 1.0 / uSize.x;
  float alpha = clamp(0.5 - outside / pixel, 0.0, 1.0);
  vec4 sampled = texture(uArt, uv);
  if (uReady > 0.5) alpha *= sampled.a;
  if (alpha <= 0.0) {
    outColor = vec4(0.0);
    return;
  }
  vec3 art = uReady > 0.5 ? pow(sampled.rgb, vec3(2.2)) : vec3(0.12);

  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cos(uTilt.x), sin(uTilt.x), 0.0, -sin(uTilt.x), cos(uTilt.x));
  mat3 ry = mat3(cos(uTilt.y), 0.0, -sin(uTilt.y), 0.0, 1.0, 0.0, sin(uTilt.y), 0.0, cos(uTilt.y));
  mat3 turn = rx * ry;
  vec3 world = turn * vec3(p - center, 0.0);
  vec3 view = normalize(transpose(turn) * (vec3(0.0, 0.0, uDistance) - world));
  vec3 lamp = vec3((uLight - 0.5) * vec2(1.1, 1.1 * uAspect), 0.9);
  vec3 light = normalize(transpose(turn) * (lamp - world));
  vec3 halfway = normalize(light + view);
  vec2 sweep = light.xy + view.xy;
  float sheen = pow(max(halfway.z, 0.0), 10.0);
  float shine = pow(max(halfway.z, 0.0), 80.0);
  float frame = 1.0 - smoothstep(uFrame - pixel, uFrame + pixel, -outside);

  Foil f = shards(p);
  // how the colour sweeps across the facets: along each facet, across the card, per-facet jitter,
  // and how strongly the foil shows
  vec4 look = vec4(0.9, 0.9, 0.6, 0.5);
  vec2 dir = vec2(cos(f.angle), sin(f.angle));
  float phase = dot(sweep, dir) * look.x + dot(sweep, vec2(0.8, 0.6)) * look.y + f.jitter * look.z;
  vec3 tint = hue(phase);
  float glint = pow(max(dot(normalize(vec3(f.facet, 1.0)), halfway), 0.0), 24.0) * step(0.001, length(f.facet));
  vec3 foil = tint * (1.15 + 0.3 * sheen) + uFoil * glint * 1.2;
  float tilted = smoothstep(0.02, 0.21, length(sin(uTilt)));
  float awake = mix(0.2, 1.0, tilted);
  float strength = uIntensity * f.mask * (1.0 - frame) * awake;
  float band = 0.25 + 0.75 * smoothstep(0.3, 0.95, 0.5 + 0.5 * cos(phase * TAU * 0.5 + 1.3));
  vec3 color = 1.0 - (1.0 - art) * (1.0 - clamp(foil * look.w * band * strength, 0.0, 1.0));
  color += sparkles(p, halfway, sweep, mix(0.55, 1.0, tilted)) * uEdge * frame;
  color += uFoil * sheen * 0.12 * frame;
  color += vec3(sheen * 0.07 + shine * 0.3) * uGlare;
  color = pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2));
  outColor = vec4(color * alpha, alpha);
}
`;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  const parseColor = (value) => {
    const fallback = [0.78, 0.8, 0.84];
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return fallback;
    ctx.fillStyle = "#000000";
    ctx.fillStyle = value;
    const resolved = ctx.fillStyle;
    if (!resolved.startsWith("#") || resolved.length !== 7) return fallback;
    return [1, 3, 5].map((i) => Math.pow(parseInt(resolved.slice(i, i + 2), 16) / 255, 2.2));
  };

  const compile = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };

  // one damped spring step, in place on state[key] / state[key + "V"] (no little arrays per step)
  const spring = (state, key, target, stiffness, damping, dt) => {
    const vk = key + "V";
    const v = state[vk] + ((target - state[key]) * stiffness - state[vk] * damping) * dt;
    state[vk] = v;
    state[key] += v * dt;
  };

  function HoloCard({
    image,
    alt = "",
    intensity = 0.85,
    scale = 1,
    edgeSparkle = 0.8,
    frame = 4,
    glare = 0.5,
    foilColor = "#e2e6ec",
    width = 320,
    radius = 14,
    tiltMax = 14,
    hoverScale = 1.04,
    idle = true,
    shadow = true,
    className = "",
    style,
  }) {
    const rootRef = useRef(null);
    const rotorRef = useRef(null);
    const shadowRef = useRef(null);
    const canvasRef = useRef(null);
    const settingsRef = useRef(null);
    const pointerRef = useRef({ x: 0.5, y: 0.5, inside: false });
    const wakeRef = useRef(null);
    const loadRef = useRef(null);
    const foilRef = useRef({ key: null, rgb: null });
    const [ratio, setRatio] = useState(CARD_RATIO);
    const [ready, setReady] = useState(false);

    if (foilRef.current.key !== foilColor) foilRef.current = { key: foilColor, rgb: parseColor(foilColor) };
    settingsRef.current = {
      intensity: clamp(intensity, 0, 1),
      scale: clamp(scale, 0.25, 4),
      edgeSparkle: clamp(edgeSparkle, 0, 1),
      frame: clamp(frame, 0, 20) / 100,
      glare: clamp(glare, 0, 1),
      foil: foilRef.current.rgb,
      radius: Math.max(0, radius),
      tiltMax: clamp(tiltMax, 0, 45),
      hoverScale: clamp(hoverScale, 0.8, 1.3),
      idle,
    };

    useEffect(() => {
      if (wakeRef.current) wakeRef.current();
    });

    useEffect(() => {
      if (loadRef.current) loadRef.current(image);
    }, [image]);

    useEffect(() => {
      const root = rootRef.current;
      const rotor = rotorRef.current;
      const canvas = canvasRef.current;
      if (!root || !rotor || !canvas) return undefined;

      const reduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false;
      const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
      let program = null;
      let texture = null;
      let buffer = null;
      const uniforms = {};
      let textureReady = false;

      if (gl) {
        const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
        const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
        if (vertex && fragment) {
          program = gl.createProgram();
          gl.attachShader(program, vertex);
          gl.attachShader(program, fragment);
          gl.bindAttribLocation(program, 0, "position");
          gl.linkProgram(program);
          gl.deleteShader(vertex);
          gl.deleteShader(fragment);
          if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.deleteProgram(program);
            program = null;
          }
        }
        if (program) {
          buffer = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          texture = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
          for (const name of ["uArt", "uSize", "uAspect", "uTilt", "uLight", "uDistance", "uIntensity",
            "uScale", "uEdge", "uFrame", "uRadius", "uGlare", "uFoil", "uReady"]) {
            uniforms[name] = gl.getUniformLocation(program, name);
          }
        }
      }

      const state = {
        tiltX: 0, tiltXV: 0,
        tiltY: 0, tiltYV: 0,
        lightX: 0.36, lightXV: 0,
        lightY: 0.26, lightYV: 0,
        lift: 1, liftV: 0,
        clock: Math.random() * 40,
      };
      let raf = 0;
      let last = 0;
      let visible = true;
      let alive = true;
      let calm = 0;
      let livelyUntil = 0;               // shortly after the pointer moves, every frame counts

      const draw = () => {
        if (!gl || !program) return;
        const s = settingsRef.current;
        const w = canvas.width;
        const ht = canvas.height;
        if (!w || !ht) return;
        gl.viewport(0, 0, w, ht);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(uniforms.uArt, 0);
        gl.uniform2f(uniforms.uSize, w, ht);
        gl.uniform1f(uniforms.uAspect, ht / w);
        gl.uniform2f(uniforms.uTilt, (state.tiltX * Math.PI) / 180, (state.tiltY * Math.PI) / 180);
        gl.uniform2f(uniforms.uLight, state.lightX, state.lightY);
        gl.uniform1f(uniforms.uDistance, PERSPECTIVE / Math.max(1, canvas.clientWidth));
        gl.uniform1f(uniforms.uIntensity, s.intensity);
        gl.uniform1f(uniforms.uScale, s.scale);
        gl.uniform1f(uniforms.uEdge, s.edgeSparkle);
        gl.uniform1f(uniforms.uFrame, s.frame);
        gl.uniform1f(uniforms.uRadius, s.radius / Math.max(1, canvas.clientWidth));
        gl.uniform1f(uniforms.uGlare, s.glare);
        gl.uniform3f(uniforms.uFoil, s.foil[0], s.foil[1], s.foil[2]);
        gl.uniform1f(uniforms.uReady, textureReady ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };

      const tick = (now) => {
        raf = 0;
        if (!alive) return;
        // drifting on its own the card moves slowly: 30 frames a second look the same and cost
        // half as much (a phone left on this page keeps cool). Touch it and it's 60 again.
        if (now >= livelyUntil && settingsRef.current.idle && !reduce && !pointerRef.current.inside && now - last < 30) {
          if (visible) raf = requestAnimationFrame(tick);
          return;
        }
        const dt = Math.min(1 / 30, Math.max(1 / 240, (now - last) / 1000));
        last = now;
        const s = settingsRef.current;
        const pointer = pointerRef.current;
        let targetX = 0;
        let targetY = 0;
        let lightX = 0.36;
        let lightY = 0.26;
        let lift = 1;
        const drifting = s.idle && !reduce && !pointer.inside;
        if (pointer.inside && !reduce) {
          targetX = (0.5 - pointer.y) * 2 * s.tiltMax;
          targetY = (pointer.x - 0.5) * 2 * s.tiltMax;
          lightX = pointer.x;
          lightY = pointer.y;
          lift = s.hoverScale;
        } else if (drifting) {
          state.clock += dt;
          const t = state.clock;
          targetX = Math.sin(t * 0.7) * s.tiltMax * 0.28;
          targetY = Math.sin(t * 0.53 + 1.2) * s.tiltMax * 0.4;
          lightX = 0.5 + Math.sin(t * 0.41) * 0.42;
          lightY = 0.38 + Math.sin(t * 0.33 + 0.6) * 0.3;
        }
        const steps = Math.ceil(dt / (1 / 240));
        const hs = dt / steps;
        for (let i = 0; i < steps; i++) {
          spring(state, "tiltX", targetX, 150, 16, hs);
          spring(state, "tiltY", targetY, 150, 16, hs);
          spring(state, "lightX", lightX, 220, 30, hs);
          spring(state, "lightY", lightY, 220, 30, hs);
          spring(state, "lift", lift, 320, 30, hs);
        }
        rotor.style.transform = `perspective(${PERSPECTIVE}px) scale(${state.lift}) rotateX(${state.tiltX}deg) rotateY(${state.tiltY}deg)`;
        if (shadowRef.current) {
          shadowRef.current.style.transform = `translate(${-state.tiltY * 0.7}px, ${state.tiltX * 0.7}px) scale(${0.9 + (state.lift - 1) * 1.5})`;
        }
        draw();
        const motion =
          Math.abs(state.tiltXV) +
          Math.abs(state.tiltYV) +
          Math.abs(state.liftV) * 40 +
          (Math.abs(state.lightXV) + Math.abs(state.lightYV)) * 60 +
          Math.abs(state.tiltX - targetX) +
          Math.abs(state.tiltY - targetY);
        calm = motion > 0.02 ? 0 : calm + dt;
        if (!visible || (!drifting && !pointer.inside && calm > 0.3)) return;
        raf = requestAnimationFrame(tick);
      };

      const wake = () => {
        livelyUntil = performance.now() + 1500;
        if (raf || !alive) return;
        calm = 0;
        last = performance.now();
        raf = requestAnimationFrame(tick);
      };
      wakeRef.current = wake;

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const ht = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== ht) {
          canvas.width = w;
          canvas.height = ht;
        }
        draw();
        wake();
      };

      loadRef.current = (src) => {
        textureReady = false;
        setReady(false);
        if (!src) return;
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.decoding = "async";
        img.onload = () => {
          if (!alive) return;
          if (img.naturalWidth && img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight);
          if (!gl || !program) return;
          try {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            gl.generateMipmap(gl.TEXTURE_2D);
            textureReady = true;
            setReady(true);
            draw();
            wake();
          } catch {
            textureReady = false;
          }
        };
        img.src = src;
      };
      loadRef.current(image);

      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
      const visibility = new IntersectionObserver((entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible) wake();
      });
      visibility.observe(root);
      resize();

      return () => {
        alive = false;
        cancelAnimationFrame(raf);
        wakeRef.current = null;
        loadRef.current = null;
        resizeObserver.disconnect();
        visibility.disconnect();
        if (gl) {
          gl.deleteTexture(texture);
          gl.deleteBuffer(buffer);
          gl.deleteProgram(program);
          const lose = gl.getExtension("WEBGL_lose_context");   // hand the GPU context back now,
          if (lose) lose.loseContext();                          // not whenever it's collected
        }
      };
    }, []);

    const track = (e) => {
      if (e.pointerType === "touch" && e.type === "pointermove" && !e.buttons) return;
      const rect = e.currentTarget.getBoundingClientRect();
      pointerRef.current = {
        x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
        y: clamp((e.clientY - rect.top) / rect.height, 0, 1),
        inside: true,
      };
      if (wakeRef.current) wakeRef.current();
    };

    const leave = () => {
      pointerRef.current = { ...pointerRef.current, inside: false };
      if (wakeRef.current) wakeRef.current();
    };

    return h("div", {
      ref: rootRef,
      className: `holo-card${className ? ` ${className}` : ""}`,
      role: "img",
      "aria-label": alt || undefined,
      "data-ready": ready ? "" : undefined,
      onPointerEnter: track,
      onPointerMove: track,
      onPointerDown: track,
      onPointerLeave: leave,
      onPointerCancel: leave,
      style: { "--hc-w": `${width}px`, "--hc-ratio": ratio, "--hc-radius": `${radius}px`, ...style },
    },
      shadow ? h("span", { ref: shadowRef, className: "holo-card__shadow", "aria-hidden": "true" }) : null,
      h("div", { ref: rotorRef, className: "holo-card__rotor" },
        h("div", { className: "holo-card__face holo-card__face--front" },
          image ? h("img", { src: image, alt: "", draggable: false }) : null,
          h("canvas", { ref: canvasRef }))));
  }

  window.HoloCard = HoloCard;
})();
