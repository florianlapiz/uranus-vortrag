// Uranus · Echtzeit-3D-Referat
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { NOISE } from './noise.js';
import { moonTexture } from './textures.js';

const $ = (s) => document.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = {
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inOutQuint: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  outBack: (t) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  linear: (t) => t,
};

// ------------------------------------------------------------------ Renderer
const canvas = $('#gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('#err').style.display = 'block';
  $('#err').textContent = 'Dieser Browser kann kein WebGL. Bitte Chrome, Edge, Firefox oder Safari in aktueller Version nutzen.';
  throw e;
}
const PR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(PR);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.localClippingEnabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 400000);

// ------------------------------------------------------------------ Konstanten
const R = 10;                      // Uranus-Radius in Szeneneinheiten (1 E = 2.556 km)
const SUN_D = 25000;
const SUN0 = v3(-0.85, 0.18, 0.5).normalize();
const Y = v3(0, 1, 0);
// Drehachse: 97,77° gegen die Bahnebene gekippt
const AXIS = (() => {
  const h = v3(-0.6, 0, 0.79).normalize();
  const t = THREE.MathUtils.degToRad(97.77);
  return v3(h.x * Math.sin(t), Math.cos(t), h.z * Math.sin(t)).normalize();
})();
const qUp = new THREE.Quaternion();
const qTilt = new THREE.Quaternion().setFromUnitVectors(Y, AXIS);
const E1 = new THREE.Vector3().crossVectors(AXIS, Y).normalize();   // Ringebene
const E2 = new THREE.Vector3().crossVectors(AXIS, E1).normalize();

const U = { uTime: { value: 0 }, uSun: { value: SUN0.clone() } };

// ------------------------------------------------------------------ Zustand + Tweens
const DEFAULTS = {
  spin: 1, storm: 0, frost: 0, cut: 0, caps: 0, rain: 0, earth: 0, axis: 0, tilt: 1,
  seasons: 0, moonOrbits: 0.22, moonLabels: 0, overview: 0, voyager: 0, wind: 0, scope: 0,
  layers: 0, ringsOpacity: 1, pulse: 0, sizeLabels: 0, scrim: 1, bloom: 0, planetVis: 1,
};
const state = { ...DEFAULTS, flash: 0, ringHi: -10, sunAngle: 0, voyT: 0 };
const tweens = [];
function tween(key, to, dur = 1.4, delay = 0, fn = ease.inOutCubic) {
  for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].key === key) tweens.splice(i, 1);
  tweens.push({ key, from: null, to, dur, delay, t: 0, fn });
}
function updateTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    if (tw.t < tw.delay) continue;
    if (tw.from === null) tw.from = state[tw.key];
    const k = Math.min((tw.t - tw.delay) / tw.dur, 1);
    state[tw.key] = lerp(tw.from, tw.to, tw.fn(k));
    if (k >= 1) tweens.splice(i, 1);
  }
}

// ------------------------------------------------------------------ Hintergrund: Milchstraße + Sterne
const bg = new THREE.Mesh(
  new THREE.SphereGeometry(5000, 64, 32),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uTime: U.uTime },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir;
      ${NOISE}
      float h13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
      vec3 h33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
      float stars(vec3 d, float sc, float th){
        vec3 g = d*sc; vec3 id = floor(g); vec3 f = fract(g);
        float h = h13(id);
        if(h < th) return 0.0;
        vec3 o = h33(id)*0.6+0.2;
        float b = (h-th)/(1.0-th);
        return smoothstep(0.16, 0.0, length(f-o)) * (0.35 + b*b*3.2);
      }
      void main(){
        vec3 d = normalize(vDir);
        vec3 gN = normalize(vec3(0.3, 1.0, -0.45));
        float g = dot(d,gN);
        float band = exp(-g*g/0.05);
        float core = exp(-g*g/0.008);
        float n = fbm(d*2.6);
        float n2 = fbm(d*6.5+4.0);
        float dust = smoothstep(-0.05, 0.55, fbm(d*4.2+10.0));
        vec3 neb = mix(vec3(0.16,0.09,0.30), vec3(0.04,0.20,0.32), n*0.5+0.5);
        neb = mix(neb, vec3(0.42,0.26,0.14), smoothstep(0.25,0.85,n2)*0.55);
        vec3 col = neb * band * (0.3 + 0.7*(n*0.5+0.5)) * (1.0 - dust*0.75) * 0.42;
        col += vec3(0.55,0.5,0.45) * core * (0.6+0.4*n2) * (1.0-dust*0.85) * 0.10;
        col += vec3(0.02,0.03,0.06)*(n2*0.5+0.5)*0.35;
        float s = stars(d, 170.0, 0.962) + stars(d, 330.0, 0.972)*0.75*(0.55+band);
        vec3 sc = mix(vec3(1.0,0.82,0.66), vec3(0.72,0.84,1.0), h13(floor(d*170.0)+7.0));
        col += sc*s;
        gl_FragColor = vec4(col,1.0);
      }`,
  })
);
bg.renderOrder = -100;
bg.frustumCulled = false;
scene.add(bg);

// ------------------------------------------------------------------ Nahe Sterne mit Warp-Schlieren
const STAR_N = 3200, BOX = 6000;
const starPos = new Float32Array(STAR_N * 3);
const starSize = new Float32Array(STAR_N);
for (let i = 0; i < STAR_N; i++) {
  starPos[i * 3] = (Math.random() - 0.5) * BOX;
  starPos[i * 3 + 1] = (Math.random() - 0.5) * BOX;
  starPos[i * 3 + 2] = (Math.random() - 0.5) * BOX;
  starSize[i] = 0.4 + Math.random() ** 3 * 2.4;
}
const starU = { uCam: { value: new THREE.Vector3() }, uL: { value: BOX }, uTail: { value: new THREE.Vector3() }, uWarp: { value: 0 }, uPR: { value: PR } };
const WRAP = `uniform vec3 uCam; uniform float uL;
  vec3 wrapP(vec3 p){ return uCam + mod(p - uCam + uL*0.5, uL) - uL*0.5; }`;
const nearStars = new THREE.Points(
  (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(starPos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1)); return g; })(),
  new THREE.ShaderMaterial({
    uniforms: starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${WRAP} uniform float uPR; attribute float aSize; varying float vA;
      void main(){ vec3 wp = wrapP(position); vec4 mv = viewMatrix*vec4(wp,1.0);
        float dist = length(wp-uCam);
        vA = smoothstep(uL*0.5, uL*0.25, dist) * smoothstep(4.0, 60.0, dist);
        gl_PointSize = clamp(aSize*900.0/-mv.z, 0.6, 3.2)*uPR; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); gl_FragColor = vec4(vec3(0.85,0.92,1.0)*smoothstep(0.5,0.0,d)*vA*1.4, 1.0); }`,
  })
);
nearStars.frustumCulled = false;
scene.add(nearStars);

const streakPos = new Float32Array(STAR_N * 6), streakEnd = new Float32Array(STAR_N * 2);
for (let i = 0; i < STAR_N; i++) {
  for (let k = 0; k < 2; k++) {
    streakPos[i * 6 + k * 3] = starPos[i * 3];
    streakPos[i * 6 + k * 3 + 1] = starPos[i * 3 + 1];
    streakPos[i * 6 + k * 3 + 2] = starPos[i * 3 + 2];
    streakEnd[i * 2 + k] = k;
  }
}
const streaks = new THREE.LineSegments(
  (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(streakPos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(streakEnd, 1)); return g; })(),
  new THREE.ShaderMaterial({
    uniforms: starU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `${WRAP} uniform vec3 uTail; attribute float aEnd; varying float vA;
      void main(){ vec3 wp = wrapP(position); float dist = length(wp-uCam);
        vA = smoothstep(uL*0.5, uL*0.2, dist) * (1.0-aEnd);
        wp += uTail*aEnd; gl_Position = projectionMatrix*viewMatrix*vec4(wp,1.0); }`,
    fragmentShader: `uniform float uWarp; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.6,0.85,1.0)*vA*uWarp*1.6, 1.0); }`,
  })
);
streaks.frustumCulled = false;
scene.add(streaks);

// ------------------------------------------------------------------ Sonne
function radialTexture(stops, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sunTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.06, 'rgba(255,252,240,1)'], [0.16, 'rgba(255,225,180,.55)'], [0.4, 'rgba(255,170,100,.12)'], [1, 'rgba(255,140,70,0)']]);
const dotTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.9)'], [0.5, 'rgba(255,255,255,.18)'], [1, 'rgba(255,255,255,0)']], 64);
const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, color: new THREE.Color(5, 4.4, 3.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
sun.scale.setScalar(1700);
scene.add(sun);

const sunLight = new THREE.DirectionalLight(0xfff1e2, 3.4);
scene.add(sunLight);
scene.add(new THREE.AmbientLight(0x1b2a36, 0.12));

// ------------------------------------------------------------------ Uranus-System
const system = new THREE.Group();
system.quaternion.copy(qTilt);
scene.add(system);
const spinGroup = new THREE.Group();
system.add(spinGroup);
const cutFrame = new THREE.Group();
system.add(cutFrame);

const clipA = new THREE.Plane(v3(-1, 0, 0), 100), clipB = new THREE.Plane(v3(0, 0, -1), 100);
const clips = [clipA, clipB];

const VERT_CLIP = `
  #include <common>
  #include <clipping_planes_pars_vertex>
  varying vec3 vPos; varying vec3 vWN; varying vec3 vWP;
  void main(){
    vPos = position;
    vec4 wp = modelMatrix*vec4(position,1.0);
    vWP = wp.xyz;
    vWN = normalize(mat3(modelMatrix)*normal);
    vec4 mvPosition = viewMatrix*wp;
    #include <clipping_planes_vertex>
    gl_Position = projectionMatrix*mvPosition;
  }`;

const planetMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uSun: U.uSun, uStorm: { value: 0 }, uFrost: { value: 0 } },
  clipping: true, clippingPlanes: clips, clipIntersection: true,
  vertexShader: VERT_CLIP,
  fragmentShader: `
    #include <clipping_planes_pars_fragment>
    uniform float uTime, uStorm, uFrost; uniform vec3 uSun;
    varying vec3 vPos; varying vec3 vWN; varying vec3 vWP;
    ${NOISE}
    void main(){
      #include <clipping_planes_fragment>
      vec3 p = normalize(vPos);
      float lat = p.y;
      float cl = sqrt(max(1.0-lat*lat, 0.0));
      float lon = atan(p.z, p.x);
      // Zonale Winde: am Äquator rückläufig, in mittleren Breiten schnell
      float jet = mix(-0.35, 1.0, smoothstep(0.15, 0.55, abs(lat))) * (1.0 - smoothstep(0.8, 1.0, abs(lat)));
      float lon2 = lon + uTime*0.015*jet*(1.0 + uStorm*14.0);
      vec3 q = vec3(cos(lon2)*cl, lat, sin(lon2)*cl);
      float warp = fbm(q*vec3(2.2,7.0,2.2) + uTime*0.01);
      float bands = sin(lat*24.0 + warp*2.4);
      float fine = snoise(q*vec3(3.0,46.0,3.0) + warp*1.5);
      vec3 c1 = vec3(0.30,0.66,0.72);
      vec3 c2 = vec3(0.50,0.80,0.84);
      vec3 col = mix(c1, c2, bands*0.22 + 0.5 + fine*0.07);
      float cap = smoothstep(0.5, 0.92, lat);
      col = mix(col, vec3(0.78,0.93,0.95), cap*0.55);
      float storms = smoothstep(0.5, 0.85, snoise(q*vec3(6.0,11.0,6.0) + vec3(uTime*0.08)));
      col = mix(col, vec3(0.95,1.0,1.0), storms*uStorm*0.75);
      col *= 1.0 + fine*uStorm*0.18;
      float ice = snoise(p*55.0)*0.5+0.5;
      col = mix(col, vec3(0.62,0.85,0.95)*(0.8+ice*0.35), uFrost*0.22);
      vec3 N = normalize(vWN);
      vec3 V = normalize(cameraPosition - vWP);
      float ndl = dot(N, uSun);
      float diff = smoothstep(-0.12, 1.0, ndl);
      float mu = max(dot(N, V), 0.0);
      vec3 lit = col * diff * pow(mu, 0.35) * 0.78;
      float fres = pow(1.0 - mu, 3.0);
      lit += vec3(0.30,0.72,0.85) * fres * smoothstep(-0.35, 0.6, ndl) * 0.7;
      lit += vec3(0.05,0.25,0.32) * exp(-ndl*ndl*40.0) * 0.18;
      lit += col * 0.01;
      gl_FragColor = vec4(lit, 1.0);
    }`,
});
const planet = new THREE.Mesh(new THREE.SphereGeometry(R, 192, 128), planetMat);
spinGroup.add(planet);

// Atmosphärenschimmer (vorn) und Halo (hinten)
const glowIn = new THREE.Mesh(new THREE.SphereGeometry(R * 1.012, 96, 64), new THREE.ShaderMaterial({
  uniforms: { uSun: U.uSun }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  clipping: true, clippingPlanes: clips, clipIntersection: true,
  vertexShader: VERT_CLIP,
  fragmentShader: `#include <clipping_planes_pars_fragment>
    uniform vec3 uSun; varying vec3 vPos; varying vec3 vWN; varying vec3 vWP;
    void main(){
      #include <clipping_planes_fragment>
      vec3 N = normalize(vWN); vec3 V = normalize(cameraPosition - vWP);
      float rim = pow(1.0 - max(dot(N,V),0.0), 4.0);
      float l = smoothstep(-0.45, 0.55, dot(N, uSun));
      gl_FragColor = vec4(vec3(0.36,0.82,0.96)*rim*l*1.0, 1.0); }`,
}));
system.add(glowIn);
const glowOut = new THREE.Mesh(new THREE.SphereGeometry(R * 1.16, 96, 64), new THREE.ShaderMaterial({
  uniforms: { uSun: U.uSun }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
  vertexShader: `varying vec3 vWN; varying vec3 vWP; void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vWP = wp.xyz; vWN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*wp; }`,
  fragmentShader: `uniform vec3 uSun; varying vec3 vWN; varying vec3 vWP;
    void main(){
      vec3 N = normalize(vWN); vec3 V = normalize(cameraPosition - vWP);
      float d = -dot(N, V);
      float edge = sqrt(1.0 - 1.0/(1.16*1.16));
      float h = pow(clamp(d/edge, 0.0, 1.0), 5.0);
      vec3 Nl = normalize(N - V*dot(N,V));
      float l = smoothstep(-0.5, 0.6, dot(Nl, uSun));
      float back = pow(max(dot(-V, uSun), 0.0), 8.0);
      gl_FragColor = vec4(vec3(0.3,0.75,1.0)*h*(l*0.45 + back*0.9), 1.0); }`,
}));
system.add(glowOut);

// ------------------------------------------------------------------ Ringe (13, nach echten Radien)
const ringMat = new THREE.ShaderMaterial({
  uniforms: { uSun: U.uSun, uRingN: { value: AXIS.clone() }, uHi: { value: -10 }, uOpacity: { value: 1 } },
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `varying vec3 vL; varying vec3 vW; void main(){ vL = position; vec4 wp = modelMatrix*vec4(position,1.0); vW = wp.xyz; gl_Position = projectionMatrix*viewMatrix*wp; }`,
  fragmentShader: `
    uniform vec3 uSun; uniform vec3 uRingN; uniform float uHi; uniform float uOpacity;
    varying vec3 vL; varying vec3 vW;
    void main(){
      float RR[13] = float[13](14.8,16.37,16.52,16.66,17.50,17.86,18.46,18.63,18.90,19.57,20.01,26.3,38.2);
      float RW[13] = float[13](0.55,0.014,0.014,0.014,0.03,0.035,0.012,0.014,0.016,0.01,0.06,0.9,2.6);
      float RA[13] = float[13](0.16,0.8,0.8,0.8,0.9,0.9,0.6,0.85,0.9,0.5,1.0,0.12,0.09);
      float RD[13] = float[13](1.,0.,0.,0.,0.,0.,0.,0.,0.,0.,0.,1.,1.);
      float r = length(vL.xy);
      float aa = max(fwidth(r), 1e-4);
      float a = 0.0, dusty = 0.0, hi = 0.0;
      for(int i=0;i<13;i++){
        float m;
        if(RD[i] > 0.5){ float x = (r-RR[i])/RW[i]; m = exp(-x*x); }
        else { float w = max(RW[i], aa*0.8); m = clamp((w - abs(r-RR[i]))/aa + 0.5, 0.0, 1.0) * min(RW[i]/w*1.8, 1.0); }
        m *= RA[i];
        a += m; dusty += m*RD[i];
        float k = uHi - float(i);
        hi += m * exp(-k*k*1.6);
      }
      a = clamp(a, 0.0, 1.0);
      if(a < 0.002) discard;
      float b = dot(vW, uSun); float c = dot(vW, vW) - 100.0;
      float shadow = 1.0;
      if(b < 0.0){ float disc = b*b - c; shadow = 1.0 - smoothstep(-3.0, 3.0, disc); }
      float ndl = abs(dot(uRingN, uSun));
      vec3 V = normalize(vW - cameraPosition);
      float fwd = pow(max(dot(V, uSun), 0.0), 12.0);
      float dfrac = dusty / max(a, 1e-3);
      vec3 col = vec3(0.56,0.6,0.62) * (0.22 + ndl*0.95) * shadow;
      col += vec3(0.55,0.82,1.0) * fwd * (0.08 + dfrac*0.9) * shadow;
      float hf = clamp(hi / max(a,1e-3), 0.0, 1.0);
      col += vec3(0.45,0.95,1.0) * hf * 3.2;
      gl_FragColor = vec4(col, clamp(a + hi*0.6, 0.0, 1.0) * uOpacity);
    }`,
});
const rings = new THREE.Mesh(new THREE.RingGeometry(13.6, 46, 900, 1), ringMat);
rings.rotation.x = -Math.PI / 2;
rings.renderOrder = 2;
system.add(rings);

// ------------------------------------------------------------------ Winde (Sturmlinien)
{
  const ARCS = 260, SEG = 14;
  const pos = new Float32Array(ARCS * (SEG - 1) * 2 * 3);
  const aLat = [], aLon = [], aSeg = [], aSpd = [];
  for (let a = 0; a < ARCS; a++) {
    const lat = (Math.random() * 2 - 1) * 1.25;
    const lon = Math.random() * Math.PI * 2;
    const jet = Math.abs(lat) > 0.35 ? 1 : -0.45;
    const spd = jet * (0.5 + Math.random() * 0.35) * Math.sign(lat || 1) ** 0;
    const len = 0.18 + Math.random() * 0.3;
    for (let s = 0; s < SEG - 1; s++) for (const k of [s, s + 1]) {
      aLat.push(lat); aLon.push(lon); aSeg.push((k / (SEG - 1)) * len); aSpd.push(spd);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aLat', new THREE.Float32BufferAttribute(aLat, 1));
  g.setAttribute('aLon', new THREE.Float32BufferAttribute(aLon, 1));
  g.setAttribute('aSeg', new THREE.Float32BufferAttribute(aSeg, 1));
  g.setAttribute('aSpd', new THREE.Float32BufferAttribute(aSpd, 1));
  var windMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uOpacity: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime; attribute float aLat, aLon, aSeg, aSpd; varying float vA;
      void main(){ float lon = aLon + uTime*aSpd*0.9 - aSeg*sign(aSpd);
        float cl = cos(aLat); vec3 p = 10.28*vec3(cl*cos(lon), sin(aLat), cl*sin(lon));
        float len = 0.5;
        vA = 1.0 - aSeg/0.48;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0); }`,
    fragmentShader: `uniform float uOpacity; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.7,0.97,1.0)*clamp(vA,0.0,1.0)*uOpacity*0.9, 1.0); }`,
  });
  const wind = new THREE.LineSegments(g, windMat);
  wind.frustumCulled = false;
  system.add(wind);
}

// ------------------------------------------------------------------ Querschnitt: Deckel + Diamanten
function halfDisc(rows) {
  const g = new THREE.CircleGeometry(R * 0.998, 128, 0, Math.PI);
  g.applyMatrix4(new THREE.Matrix4().set(...rows, 0, 0, 0, 1));
  return g;
}
const capMat = new THREE.ShaderMaterial({
  uniforms: { uTime: U.uTime, uAlpha: { value: 0 } }, transparent: true, side: THREE.DoubleSide,
  vertexShader: `varying vec3 vL; void main(){ vL = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uTime, uAlpha; varying vec3 vL;
    ${NOISE}
    void main(){
      float r = length(vL)/10.0;
      float n = fbm(vL*0.32 + vec3(0.0, uTime*0.06, uTime*0.03));
      float n2 = snoise(vL*1.6 - vec3(uTime*0.2));
      vec3 col;
      if(r > 0.78){ float k = (r-0.78)/0.22; col = mix(vec3(0.05,0.22,0.3), vec3(0.22,0.55,0.62), k) * (0.75+0.35*n); }
      else if(r > 0.27){ float k = (r-0.27)/0.51;
        col = mix(vec3(0.06,0.12,0.62), vec3(0.02,0.07,0.26), k) * (0.7+0.6*n);
        col += vec3(0.2,0.45,1.2) * pow(max(n2,0.0), 4.0) * (1.0-k) * 1.4; }
      else { float k = r/0.27; col = mix(vec3(2.6,1.1,0.3), vec3(0.55,0.2,0.07), k) * (0.8+0.45*n); }
      float e1 = (r-0.78)*110.0, e2 = (r-0.27)*110.0;
      col += vec3(0.5,0.9,1.0) * (exp(-e1*e1) + exp(-e2*e2)) * 0.9;
      float rim = smoothstep(1.0, 0.985, r);
      gl_FragColor = vec4(col, uAlpha*rim);
    }`,
});
const capA = new THREE.Mesh(halfDisc([0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0]), capMat); // Ebene x=0, z>0
const capB = new THREE.Mesh(halfDisc([0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]), capMat); // Ebene z=0, x>0
cutFrame.add(capA, capB);
{
  const N = 520;
  const dir = [], off = [], r0 = [], spd = [], ph = [];
  for (let i = 0; i < N; i++) {
    const a = (Math.random() * 0.94 + 0.03) * Math.PI;
    const onA = i % 2 === 0;
    const c = Math.cos(a), s = Math.sin(a);
    if (onA) { dir.push(0, c, s); off.push(0.06, 0, 0); } else { dir.push(s, c, 0); off.push(0, 0, 0.06); }
    r0.push(Math.random()); spd.push(0.35 + Math.random() * 0.6); ph.push(Math.random() * 100);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3));
  g.setAttribute('aOff', new THREE.Float32BufferAttribute(off, 3));
  g.setAttribute('aR0', new THREE.Float32BufferAttribute(r0, 1));
  g.setAttribute('aSpd', new THREE.Float32BufferAttribute(spd, 1));
  g.setAttribute('aPh', new THREE.Float32BufferAttribute(ph, 1));
  var rainMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uAlpha: { value: 0 }, uPR: { value: PR } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime, uPR; attribute vec3 aOff; attribute float aR0, aSpd, aPh; varying float vTw; varying float vF;
      void main(){
        float span = 4.6;
        float r = 3.0 + mod(aR0*span - uTime*aSpd, span);
        vec3 p = position*r + aOff;
        vec4 mv = modelViewMatrix*vec4(p,1.0);
        vTw = pow(sin(uTime*5.0 + aPh)*0.5+0.5, 10.0);
        vF = smoothstep(3.0, 3.6, r) * smoothstep(7.6, 7.0, r);
        gl_PointSize = (2.0 + 9.0*vTw) * uPR * clamp(30.0 / -mv.z, 0.4, 3.0);
        gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uAlpha; varying float vTw; varying float vF;
      void main(){ vec2 c = gl_PointCoord-0.5; float d = length(c);
        float core = smoothstep(0.5, 0.0, d); core *= core;
        float cr = (exp(-abs(c.x)*28.0) + exp(-abs(c.y)*28.0)) * smoothstep(0.5, 0.05, d);
        vec3 col = vec3(0.85,0.96,1.0)*(core*1.6 + cr*0.9*(0.3+vTw)) * (1.0 + vTw*2.0);
        gl_FragColor = vec4(col*uAlpha*vF, 1.0); }`,
  });
  const rain = new THREE.Points(g, rainMat);
  rain.frustumCulled = false;
  cutFrame.add(rain);
}
// Querschnitt zur Kamera ausrichten
{
  const D = v3(0, 0.12, 1).add(SUN0.clone().multiplyScalar(0.7)).normalize();
  const Dl = D.clone().applyQuaternion(qTilt.clone().invert());
  cutFrame.rotation.y = Math.PI / 4 - Math.atan2(Dl.z, Dl.x);
}

// ------------------------------------------------------------------ Achse + Bahnebene
const axisLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([v3(0, -17, 0), v3(0, 17, 0)]),
  new THREE.LineBasicMaterial({ color: new THREE.Color(0.6, 1.6, 1.8), transparent: true, opacity: 0, depthWrite: false })
);
system.add(axisLine);
const upLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([v3(0, -17, 0), v3(0, 17, 0)]),
  new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.8, gapSize: 0.6, transparent: true, opacity: 0 })
);
upLine.computeLineDistances();
scene.add(upLine);
const planeRing = new THREE.Mesh(
  new THREE.RingGeometry(24, 24.15, 256),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
);
planeRing.rotation.x = -Math.PI / 2;
scene.add(planeRing);

// ------------------------------------------------------------------ Monde
const MOONS = [
  { name: 'Miranda', a: 51, r: 0.5, P: 1.41, seed: 11, tint: [0.8, 0.8, 0.82], miranda: true, th: 0.6 },
  { name: 'Ariel', a: 75, r: 0.95, P: 2.52, seed: 22, tint: [0.86, 0.85, 0.84], th: 2.4 },
  { name: 'Umbriel', a: 104, r: 0.96, P: 4.14, seed: 33, tint: [0.48, 0.48, 0.5], th: 4.1 },
  { name: 'Titania', a: 171, r: 1.3, P: 8.71, seed: 44, tint: [0.76, 0.73, 0.7], th: 1.2 },
  { name: 'Oberon', a: 228, r: 1.26, P: 13.46, seed: 55, tint: [0.7, 0.64, 0.6], th: 5.3 },
];
const moonOrbitMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.5, 0.9, 1.0), transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending });
for (const m of MOONS) {
  m.mesh = new THREE.Mesh(new THREE.SphereGeometry(m.r, 64, 48), new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }));
  system.add(m.mesh);
  const pts = [];
  for (let i = 0; i <= 256; i++) { const t = (i / 256) * Math.PI * 2; pts.push(v3(Math.cos(t) * m.a, 0, -Math.sin(t) * m.a)); }
  system.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), moonOrbitMat));
}
const miranda = MOONS[0];
function moonWorld(m, out = new THREE.Vector3()) { return m.mesh.getWorldPosition(out); }

// ------------------------------------------------------------------ Erde zum Größenvergleich
const EARTH_POS = v3(-25, 6, 3);
const earth = new THREE.Mesh(new THREE.SphereGeometry(R / 4.007, 96, 64), new THREE.ShaderMaterial({
  uniforms: { uSun: U.uSun, uTime: U.uTime },
  vertexShader: `varying vec3 vPos; varying vec3 vWN; varying vec3 vWP; void main(){ vPos = position; vec4 wp = modelMatrix*vec4(position,1.0); vWP = wp.xyz; vWN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*wp; }`,
  fragmentShader: `uniform vec3 uSun; uniform float uTime; varying vec3 vPos; varying vec3 vWN; varying vec3 vWP;
    ${NOISE}
    void main(){
      vec3 p = normalize(vPos);
      float land = smoothstep(0.04, 0.1, fbm(p*1.7 + 3.0));
      vec3 ocean = mix(vec3(0.01,0.05,0.18), vec3(0.02,0.12,0.32), fbm(p*4.0)*0.5+0.5);
      vec3 ground = mix(vec3(0.08,0.2,0.06), vec3(0.4,0.32,0.18), smoothstep(-0.2,0.5, fbm(p*5.0+9.0)));
      vec3 col = mix(ocean, ground, land);
      col = mix(col, vec3(0.92), smoothstep(0.78, 0.86, abs(p.y)));
      float cloud = smoothstep(0.05, 0.45, fbm(p*3.2 + vec3(uTime*0.02, 0.0, 0.0)));
      col = mix(col, vec3(1.0), cloud*0.85);
      vec3 N = normalize(vWN); vec3 V = normalize(cameraPosition - vWP);
      float ndl = dot(N, uSun);
      vec3 lit = col * smoothstep(-0.1, 1.0, ndl) * 1.4;
      float spec = pow(max(dot(reflect(-uSun, N), V), 0.0), 40.0) * (1.0-land) * (1.0-cloud);
      lit += vec3(1.0,0.9,0.75) * spec * 0.8;
      float fres = pow(1.0 - max(dot(N,V),0.0), 3.0);
      lit += vec3(0.3,0.55,1.0) * fres * smoothstep(-0.3,0.6,ndl) * 1.4;
      // Lichter der Städte auf der Nachtseite
      float city = smoothstep(0.55, 0.8, snoise(p*60.0)) * land * smoothstep(0.1, -0.2, ndl);
      lit += vec3(1.0,0.7,0.35) * city * 0.9;
      gl_FragColor = vec4(lit, 1.0);
    }`,
}));
earth.position.copy(EARTH_POS);
earth.scale.setScalar(0.0001);
scene.add(earth);

// ------------------------------------------------------------------ Übersicht Sonnensystem
const solar = new THREE.Group();
scene.add(solar);
const SOL = SUN0.clone().multiplyScalar(SUN_D);
const OU = SUN0.clone().negate();                         // Sonne → Uranus
const OW = new THREE.Vector3().crossVectors(OU, Y).normalize();
const ON = new THREE.Vector3().crossVectors(OW, OU).normalize();
const AU = SUN_D / 19.19;
const PLANETS = [
  ['Merkur', 0.39, 2.1, 0.004, '#c9b9a6'], ['Venus', 0.72, 4.0, 0.0055, '#f3d9a8'], ['Erde', 1.0, 0.9, 0.006, '#6fa8ff'],
  ['Mars', 1.52, 3.2, 0.005, '#ff8a5c'], ['Jupiter', 5.2, 1.9, 0.012, '#e8c39a'], ['Saturn', 9.54, 5.0, 0.011, '#f0dca8'],
  ['Uranus', 19.19, 0, 0.012, '#8fe9f0'], ['Neptun', 30.07, 3.7, 0.011, '#5c86ff'],
];
const orbitMats = [];
const markerMats = [];
const solarPos = {};
for (const [name, au, ang, size, color] of PLANETS) {
  const rr = au * AU;
  const pts = [];
  for (let i = 0; i <= 512; i++) {
    const t = (i / 512) * Math.PI * 2;
    pts.push(SOL.clone().addScaledVector(OU, Math.cos(t) * rr).addScaledVector(OW, Math.sin(t) * rr));
  }
  const isU = name === 'Uranus';
  const om = new THREE.LineBasicMaterial({ color: isU ? new THREE.Color(0.6, 1.8, 2.0) : new THREE.Color(0.5, 0.6, 0.7), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  om.userData.max = isU ? 0.9 : 0.35;
  orbitMats.push(om);
  solar.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), om));
  const pos = SOL.clone().addScaledVector(OU, Math.cos(ang) * rr).addScaledVector(OW, Math.sin(ang) * rr);
  solarPos[name] = pos;
  const mm = new THREE.SpriteMaterial({ map: dotTex, color: new THREE.Color(color).multiplyScalar(isU ? 3 : 1.6), sizeAttenuation: false, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0 });
  mm.userData.size = size;
  markerMats.push(mm);
  const sp = new THREE.Sprite(mm);
  sp.position.copy(pos);
  sp.scale.setScalar(size);
  sp.renderOrder = 50;
  solar.add(sp);
}
solarPos.Sonne = SOL.clone();
const pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: new THREE.Color(4, 3.6, 2.6), sizeAttenuation: false, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0 }));
pulse.scale.setScalar(0.016);
pulse.renderOrder = 51;
solar.add(pulse);

// ------------------------------------------------------------------ Voyager 2
const voyager = new THREE.Group();
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const white = new THREE.MeshStandardMaterial({ color: 0xa9a7a1, metalness: 0.1, roughness: 0.6, envMap: env, envMapIntensity: 0.2 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc79a3c, metalness: 1, roughness: 0.32, envMap: env, envMapIntensity: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.7, roughness: 0.5, envMap: env, envMapIntensity: 0.6 });
  const dishPts = [];
  for (let i = 0; i <= 24; i++) { const x = (i / 24) * 1.85; dishPts.push(new THREE.Vector2(x, x * x * 0.16)); }
  const dish = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 64), white);
  dish.material.side = THREE.DoubleSide;
  dish.position.y = 0.55;
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 8), dark); feed.position.y = 0.95;
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.48, 10), gold);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 6.5, 6), dark); boom.rotation.z = Math.PI / 2; boom.position.set(3.4, -0.1, 0.2);
  const rtgBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), dark); rtgBoom.rotation.z = Math.PI / 2; rtgBoom.position.set(-1.9, -0.25, 0);
  const rtg = new THREE.Group();
  for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 12), dark); c.rotation.z = Math.PI / 2; c.position.set(-2.2 - i * 0.45, -0.25, 0); rtg.add(c); }
  const scan = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6), dark); scan.rotation.x = Math.PI / 2; scan.position.set(0.3, -0.2, 1.4);
  const plat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.45), gold); plat.position.set(0.3, -0.2, 2.6);
  voyager.add(dish, feed, bus, boom, rtgBoom, rtg, scan, plat);
  voyager.scale.setScalar(0.42);
}
voyager.visible = false;
scene.add(voyager);
const VC = v3(0.35, 0.3, 1).normalize().multiplyScalar(42);  // nächster Punkt: 3,3 Uranusradien
const VT = new THREE.Vector3().crossVectors(VC, Y).normalize().negate();
const VBEND = VC.clone().normalize();
function voyPos(t, out = new THREE.Vector3()) {
  const s = t * 2 - 1;
  return out.copy(VC).addScaledVector(VT, s * 110).addScaledVector(VBEND, s * s * 28);
}
const TRAIL_N = 160;
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
trailGeo.setAttribute('aI', new THREE.Float32BufferAttribute([...Array(TRAIL_N).keys()].map((i) => i / (TRAIL_N - 1)), 1));
const trailMat = new THREE.ShaderMaterial({
  uniforms: { uOpacity: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float aI; varying float vI; void main(){ vI = aI; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uOpacity; varying float vI; void main(){ gl_FragColor = vec4(vec3(0.5,0.95,1.0)*pow(1.0-vI, 1.6)*uOpacity*1.4, 1.0); }`,
});
const trail = new THREE.Line(trailGeo, trailMat);
trail.frustumCulled = false;
scene.add(trail);

// ------------------------------------------------------------------ Post-Processing
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.8, 0.55, 0.9);
composer.addPass(bloom);
const finalPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, uAberr: { value: 0 }, uFlash: { value: 0 }, uFrost: { value: 0 }, uTime: { value: 0 },
    uSun: { value: new THREE.Vector2(-1, -1) }, uSunVis: { value: 0 }, uAspect: { value: innerWidth / innerHeight }, uWarp: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uAberr, uFlash, uFrost, uTime, uSunVis, uAspect, uWarp; uniform vec2 uSun;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 uv = vUv; vec2 c = uv - 0.5;
      float d = length(c*vec2(uAspect,1.0)) / length(vec2(uAspect,1.0)*0.5);
      vec2 dir = c * (uAberr + 0.0012*d*d);
      vec3 col = vec3(texture2D(tDiffuse, uv - dir).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv + dir).b);
      if(uWarp > 0.01){
        vec3 acc = vec3(0.0);
        for(int i=0;i<10;i++){ float s = float(i)/10.0; acc += texture2D(tDiffuse, uv - c*s*0.12*uWarp).rgb; }
        col = mix(col, acc/10.0, clamp(uWarp,0.0,1.0)*0.75);
      }
      // Lens Flare
      vec2 a = vec2(uAspect, 1.0);
      vec2 dv = (uv - uSun)*a;
      float streak = exp(-abs(dv.y)*140.0) * exp(-abs(dv.x)*2.2);
      float glow = exp(-length(dv)*7.0);
      vec3 fl = vec3(0.55,0.85,1.0)*streak*0.75 + vec3(1.0,0.88,0.72)*glow*0.45;
      vec2 ax = vec2(0.5) - uSun;
      for(int i=0;i<6;i++){
        float k = 0.35 + float(i)*0.38;
        vec2 gp = uSun + ax*k*2.0;
        float gd = length((uv-gp)*a);
        float sz = 0.018 + 0.028*mod(float(i)*1.7, 2.0);
        float disc = smoothstep(sz, sz*0.6, gd)*0.05;
        float ring = smoothstep(sz*1.06, sz, gd)*smoothstep(sz*0.86, sz, gd)*0.12;
        fl += mix(vec3(0.3,0.95,1.0), vec3(1.0,0.45,0.85), float(i)/5.0) * (disc + ring);
      }
      float hoop = length((uv - 0.5)*a); float hr = length(ax*a)*0.9;
      fl += vec3(0.4,0.8,1.0) * exp(-pow((hoop-hr)*60.0, 2.0)) * 0.05;
      col += fl * uSunVis;
      // Frost am Bildrand
      vec2 fp = uv*vec2(uAspect,1.0);
      float fn = vn(fp*5.0)*0.5 + vn(fp*11.0+3.1)*0.3 + vn(fp*23.0+7.7)*0.2;
      float vein = 1.0 - abs(vn(fp*9.0+1.7)*2.0 - 1.0); vein = pow(vein, 8.0);
      float fr = smoothstep(0.62, 1.1, d + (fn-0.5)*0.45) * uFrost;
      vec3 ice = vec3(0.70,0.86,0.98)*(0.25 + fn*0.45) + vec3(0.85,0.95,1.0)*vein*0.35;
      col = mix(col, col*0.35 + ice, fr*0.8);
      // Vignette, Korn, Blitz
      col *= mix(1.0, smoothstep(1.25, 0.35, d), 0.6);
      col += (hash(uv*vec2(1931.0,1093.0) + fract(uTime*7.0)*91.0) - 0.5) * 0.022;
      col += uFlash * vec3(0.85,0.95,1.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(finalPass);
composer.addPass(new OutputPass());

// ------------------------------------------------------------------ 3D-Beschriftungen
const labelRoot = $('#labels');
const labels = [];
function addLabel(html, cls, getPos, getVis, dx = 14, dy = -6) {
  const el = document.createElement('div');
  el.className = 'lbl ' + cls;
  el.innerHTML = html;
  labelRoot.appendChild(el);
  labels.push({ el, getPos, getVis, dx, dy });
}
const tmpV = new THREE.Vector3();
const cutLocal = (x, y, z) => () => cutFrame.localToWorld(tmpV.set(x, y, z));
addLabel('Gashülle', '', cutLocal(0, Math.sin(1.05) * 8.9, Math.cos(1.05) * 8.9), () => state.layers);
addLabel('Mantel', '', cutLocal(0, Math.sin(0.45) * 5.4, Math.cos(0.45) * 5.4), () => state.layers);
addLabel('Kern', '', cutLocal(0, -0.3, 1.0), () => state.layers);
for (const m of MOONS) addLabel(m.name, '', () => moonWorld(m, tmpV), () => state.moonLabels);
addLabel('Erde', 'big plain', () => tmpV.copy(EARTH_POS).add(v3(0, 3.6, 0)), () => state.sizeLabels, -22, 0);
addLabel('Uranus', 'big plain', () => tmpV.set(0, 13.5, 0), () => state.sizeLabels, -38, 0);
for (const n of ['Sonne', 'Erde', 'Jupiter', 'Saturn', 'Uranus', 'Neptun']) addLabel(n, n === 'Uranus' ? 'big plain' : '', () => tmpV.copy(solarPos[n]), () => state.overview * (n === 'Erde' ? 0.7 : 1), 16, n === 'Erde' ? 12 : -6);
addLabel('98°', 'big plain', () => system.localToWorld(tmpV.set(0, 18, 0)), () => state.axis * (1 - state.seasons) * clamp((state.tilt - 0.85) * 7, 0, 1));
addLabel('Bahnebene', '', () => tmpV.set(24, 0, 0), () => state.axis * 0.8);
addLabel('Voyager 2', '', () => voyager.getWorldPosition(tmpV), () => state.voyager);
function updateLabels() {
  const w = innerWidth, h = innerHeight;
  for (const L of labels) {
    const vis = L.getVis();
    if (vis < 0.01) { L.el.style.opacity = 0; continue; }
    const p = L.getPos().clone().project(camera);
    if (p.z > 1 || p.z < -1) { L.el.style.opacity = 0; continue; }
    const x = (p.x * 0.5 + 0.5) * w + L.dx, y = (-p.y * 0.5 + 0.5) * h + L.dy;
    L.el.style.opacity = vis;
    L.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`;
  }
}

// ------------------------------------------------------------------ Kamera-Einstellungen je Folie
const B = () => v3(1, 0, 1).normalize().applyQuaternion(cutFrame.getWorldQuaternion(new THREE.Quaternion()));
const axisW = () => Y.clone().applyQuaternion(system.quaternion);
const TITLE_OFF = (() => { const o = new THREE.Vector3().crossVectors(SUN0, Y).normalize(); return o.multiplyScalar(-10.9).addScaledVector(Y, 1.2); })();
const SHOTS = [
  /* 0 Titel */ { pos: SUN0.clone().multiplyScalar(-62).add(TITLE_OFF), target: v3(0, 0, 0).add(TITLE_OFF.clone().multiplyScalar(0.25)).addScaledVector(Y, -3).addScaledVector(new THREE.Vector3().crossVectors(SUN0, Y).normalize(), -13) },
  /* 1 Lage  */ { pos: SOL.clone().addScaledVector(OU, SUN_D * 0.62).addScaledVector(ON, 30000).addScaledVector(OW, -12000), target: SOL.clone().addScaledVector(OU, SUN_D * 0.62).addScaledVector(OW, -2000) },
  /* 2 Fund  */ { pos: v3(0, 0.15, 1).add(SUN0.clone().multiplyScalar(0.55)).normalize().multiplyScalar(5200), target: v3(0, 0, 0), fov: 2.4 },
  /* 3 Größe */ { pos: v3(2, 7, 72), target: v3(-15, 3, 0) },
  /* 4 Farbe */ { pos: v3(11, 4, 40), target: v3(-8, 0, 0) },
  /* 5 Innen */ { pos: () => B().multiplyScalar(40).addScaledVector(axisW(), 10).addScaledVector(v3(1, 0, 0), 4), target: () => B().multiplyScalar(1.5).add(v3(-6, 0, 0)) },
  /* 6 Diam. */ { pos: () => B().multiplyScalar(19).addScaledVector(axisW(), 4.5), target: () => { const b = B(); return b.clone().multiplyScalar(3).addScaledVector(new THREE.Vector3().crossVectors(b, Y).normalize(), 7); } },
  /* 7 Kipp  */ { pos: v3(4, 8, 74), target: v3(-10, 0, 0) },
  /* 8 Kalt  */ { pos: SUN0.clone().multiplyScalar(30).add(v3(6, 5, 14)), target: (() => { const p = SUN0.clone().multiplyScalar(30).add(v3(6, 5, 14)); const r = new THREE.Vector3().crossVectors(p.clone().negate(), Y).normalize(); return r.multiplyScalar(-7); })() },
  /* 9 Sturm */ { pos: v3(6, 3, 27), target: v3(-6, 0, 0) },
  /* 10 Ring */ { pos: (t) => { const a = 0.9 + t * 0.035; return E1.clone().multiplyScalar(Math.cos(a) * 34).addScaledVector(E2, Math.sin(a) * 34).addScaledVector(AXIS, 6.5); }, target: (t) => { const a = 0.9 + t * 0.035; return E1.clone().multiplyScalar(Math.cos(a) * -4).addScaledVector(E2, Math.sin(a) * -4).addScaledVector(AXIS, -2); } },
  /* 11 Monde*/ { pos: AXIS.clone().multiplyScalar(560).addScaledVector(Y, 220).addScaledVector(v3(1, 0, 0), 40), target: v3(-110, 10, 0) },
  /* 12 Mira */ { pos: () => { const m = moonWorld(miranda, new THREE.Vector3()); const toU = m.clone().negate().normalize(); return m.clone().addScaledVector(SUN0.clone().multiplyScalar(0.55).addScaledVector(toU, -0.9).addScaledVector(AXIS, 0.25).normalize(), 2.5); }, target: () => { const m = moonWorld(miranda, new THREE.Vector3()); const c = camera.position.clone(); const r = new THREE.Vector3().crossVectors(m.clone().sub(c).normalize(), Y).normalize(); return m.addScaledVector(r, -0.42); } },
  /* 13 Voy  */ { pos: () => { const p = voyPos(state.voyT, new THREE.Vector3()); return p.addScaledVector(VT, -10).addScaledVector(VBEND, 4.2).addScaledVector(Y, 1.8); }, target: () => voyPos(state.voyT, new THREE.Vector3()).lerp(v3(0, 0, 0), 0.22) },
  /* 14 Quiz */ { pos: v3(-34, 14, 82), target: v3(-30, 0, 0) },
  /* 15 Ende */ { pos: AXIS.clone().multiplyScalar(1800).addScaledVector(Y, 600).addScaledVector(v3(1, 0, 0), -900), target: v3(-600, 0, 0) },
];
const STEP_SHOTS = { 7: [null, { pos: v3(-2, 86, 26), target: v3(-14, 0, 0) }] };

// ------------------------------------------------------------------ Folien-Logik
const NOTES = [
  'Begrüßen. Pause machen und das Bild wirken lassen: Hinter Uranus geht gerade die Sonne auf. Dann das Thema nennen.',
  'Die Sonne ist hier nur ein heller Stern. Der Lichtpunkt zeigt, wie lange das Licht unterwegs ist. Vergleich: Erde gut 8 Minuten, Uranus 2 Stunden 40.',
  'So sah Herschel ihn im Teleskop. Er war Musiker und Astronom und hat seine Teleskope selbst geschliffen. Er wollte den Planeten nach König Georg III. benennen.',
  'Die kleine Kugel links ist die Erde im richtigen Größenverhältnis. Uranus ist 4 Mal so breit, hat aber nur rund 15 Erdmassen, weil er vor allem aus Gas und Eis besteht.',
  'Publikum raten lassen, dann klicken. Lösung B: Methan. Der Balken zeigt, wie das rote Licht verschwindet.',
  '„Eis“ heißt hier nicht kalt und fest. Es ist ein heißer, flüssiger Brei aus Wasser, Ammoniak und Methan unter riesigem Druck.',
  'Das glitzernde Material sind die Diamanten. Ganz sicher ist das nicht, aber Laborversuche sprechen dafür.',
  'Erst kippt der Planet um. Dann klicken: Die Kamera geht nach oben und die Sonne wandert einmal um Uranus. So sieht man, warum ein Pol jahrzehntelang Tag hat.',
  'Warum so kalt? Uranus hat kaum eigene Wärme aus dem Inneren. Neptun ist weiter weg, gibt aber mehr Wärme ab.',
  'Die Streifen sind Wolkenbänder. Am Äquator wehen die Winde rückwärts, weiter oben vorwärts.',
  'Die Ringe leuchten nacheinander auf. Sie wurden 1977 entdeckt, als ein Stern hinter ihnen kurz flackerte.',
  'Die fünf großen Monde: Miranda, Ariel, Umbriel, Titania, Oberon. Fast alle Monde haben Namen aus Shakespeare-Stücken.',
  'Miranda sieht aus wie zusammengeflickt. Ihre Klippe ist zehnmal so tief wie der Grand Canyon.',
  'Voyager 2 startete 1977 und ist heute über 20 Milliarden km entfernt. Eine neue Uranus-Mission ist in Planung.',
  'Publikum antworten lassen, dann jede Karte einzeln umdrehen.',
  'Bedanken und Fragen sammeln.',
];

const SL = [
  { st: { scrim: 0.7 }, onEnter: () => { state.flash = 0.0; } },
  { st: { overview: 1, pulse: 1, scrim: 1 } },
  { st: { scope: 1, ringsOpacity: 0 } },
  { st: { earth: 1, sizeLabels: 1 } },
  { st: {}, steps: 1, onStep: () => reveal1() },
  { st: { cut: 1, caps: 1, layers: 1, spin: 0, ringsOpacity: 0.15, moonOrbits: 0 } },
  { st: { cut: 1, caps: 1, rain: 1, spin: 0, ringsOpacity: 0.0, moonOrbits: 0 } },
  { st: { axis: 1, moonOrbits: 0 }, steps: 1, onEnter: () => { state.tilt = 0.0001; tween('tilt', 1, 3.2, 0.6, ease.inOutCubic); }, onStep: () => { tween('seasons', 1, 1.5); } },
  { st: { frost: 1, spin: 0.4 } },
  { st: { storm: 1, wind: 1, spin: 2.2 } },
  { st: { moonOrbits: 0 }, onEnter: () => { state.ringHi = -2; tween('ringHi', 14, 6.5, 0.9, ease.linear); } },
  { st: { moonOrbits: 1, moonLabels: 1 } },
  { st: { moonOrbits: 0 } },
  { st: { voyager: 1, moonOrbits: 0 }, onEnter: () => { state.voyT = 0.18; } },
  { st: {}, steps: 3, onStep: (s) => $$('#cards .card')[s - 1]?.classList.add('flip') },
  { st: {} },
];
const slideEls = $$('.slide');
let cur = -1, step = 0;
const cam = { from: null, to: SHOTS[0], t: 1, dur: 1, fn: ease.inOutCubic };
const base = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 45 };
const resolve = (x, t) => (typeof x === 'function' ? x(t) : x.clone());

function flyTo(shot, dur) {
  const endPos = resolve(shot.pos, clock.elapsedTime);
  const d = base.pos.distanceTo(endPos);
  cam.from = { pos: base.pos.clone(), target: base.target.clone(), fov: base.fov };
  cam.to = shot;
  cam.t = 0;
  cam.dur = dur ?? (d < 150 ? 2.4 : d < 2500 ? 3.2 : 4.6);
  cam.fn = d > 2500 ? ease.inOutQuint : ease.inOutCubic;
}

function reveal1() { $('#quiz1').classList.add('revealed'); }
function countUp(el) {
  const from = +el.dataset.from, to = +el.dataset.to, dec = +(el.dataset.dec || 0), dur = +(el.dataset.dur || 2), delay = +(el.dataset.delay || 0) + 0.45;
  const t0 = performance.now() + delay * 1000;
  const fmt = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec }).replace('-', '−');
  el.textContent = fmt(from);
  const tick = (now) => {
    if (el._run !== t0) return;
    const k = clamp((now - t0) / (dur * 1000), 0, 1);
    el.textContent = fmt(lerp(from, to, ease.outCubic(k)));
    if (k < 1) requestAnimationFrame(tick);
  };
  el._run = t0;
  requestAnimationFrame(tick);
}

function go(i) {
  i = clamp(i, 0, SL.length - 1);
  if (i === cur) return;
  const prev = cur;
  cur = i; step = 0;
  slideEls.forEach((el, k) => el.classList.toggle('active', k === i));
  $$('.step1').forEach((el) => el.classList.remove('r-on'));
  // Zustand auf Folienwerte bringen
  const target = { ...DEFAULTS, ...SL[i].st };
  for (const k in target) if (Math.abs(state[k] - target[k]) > 1e-4) tween(k, target[k], k === 'cut' ? 1.6 : 1.4, k === 'caps' || k === 'layers' ? 1.2 : k === 'cut' ? 0.5 : 0);
  if (i !== 4) $('#quiz1').classList.remove('revealed');
  if (i !== 14) $$('#cards .card').forEach((c) => c.classList.remove('flip'));
  flyTo(SHOTS[i], prev === -1 ? 5.2 : undefined);
  SL[i].onEnter?.();
  $$('[data-to]', slideEls[i]).forEach(countUp);
  $('#count').textContent = String(i + 1).padStart(2, '0') + ' / ' + String(SL.length).padStart(2, '0');
  $('#prog').style.transform = `scaleX(${(i + 1) / SL.length})`;
  $('#notesText').textContent = NOTES[i];
  $('#scrim').classList.toggle('off', false);
}
function next() {
  const s = SL[cur];
  if (step < (s.steps || 0)) {
    step++;
    s.onStep?.(step);
    if (STEP_SHOTS[cur]?.[step]) flyTo(STEP_SHOTS[cur][step], 2.8);
    if (cur === 7) slideEls[7].querySelectorAll('.step1').forEach((el) => el.classList.add('r-on'));
    return;
  }
  go(cur + 1);
}
function prev() { go(cur - 1); }

// ------------------------------------------------------------------ Eingabe
let started = false;
let mouse = { x: 0, y: 0, sx: 0, sy: 0 };
addEventListener('mousemove', (e) => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; });
addEventListener('keydown', (e) => {
  if (!started) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } return; }
  if (document.activeElement?.isContentEditable) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); document.activeElement.blur(); } return; }
  const k = e.key;
  if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(k)) { e.preventDefault(); next(); }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); prev(); }
  else if (k === 'f' || k === 'F') toggleFull();
  else if (k === 'n' || k === 'N') $('#notes').classList.toggle('on');
  else if (k === 'Home') go(0);
  else if (k === 'End') go(SL.length - 1);
});
canvas.addEventListener('click', () => started && next());
$$('#quiz1 [data-pick]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); if (cur === 4) { reveal1(); step = 1; } }));
$$('#cards .card').forEach((c, i) => c.addEventListener('click', (e) => { e.stopPropagation(); c.classList.add('flip'); step = Math.max(step, i + 1); }));
let touchX = null;
addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
addEventListener('touchend', (e) => {
  if (touchX === null || !started) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
  touchX = null;
});
function toggleFull() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
}
const who = $('#who');
try { const saved = localStorage.getItem('uranus-who'); if (saved) who.textContent = saved; } catch (e) {}
who.addEventListener('input', () => { try { localStorage.setItem('uranus-who', who.textContent); } catch (e) {} });
who.addEventListener('click', (e) => e.stopPropagation());

function start() {
  if (started) return;
  started = true;
  $('#start').classList.add('gone');
  $('#hud').classList.add('on');
  toggleFull();
  go(0);
}

// ------------------------------------------------------------------ Texturen erzeugen, dann freigeben
function buildTextures() {
  for (const m of MOONS) {
    m.mesh.material.map = moonTexture(m, THREE);
    m.mesh.material.needsUpdate = true;
  }
  const btn = $('#go');
  btn.disabled = false;
  btn.textContent = 'Vortrag starten';
  btn.addEventListener('click', start);
  // Direkteinstieg: uranus-vortrag.html#7 startet auf Folie 7
  const m = location.hash.match(/^#(\d+)$/);
  if (m) { start(); go(clamp(+m[1] - 1, 0, SL.length - 1)); }
  window.__go = (n) => { if (!started) start(); go(n); };
  window.__next = () => next();
}

// ------------------------------------------------------------------ Hauptschleife
const clock = new THREE.Clock();
const prevCam = new THREE.Vector3();
const vel = new THREE.Vector3();
let warp = 0;
const startDir = SHOTS[0].pos.clone().normalize();
base.pos.copy(SHOTS[0].pos).addScaledVector(startDir, 42000).addScaledVector(Y, 6000);
base.target.set(0, 0, 0);
camera.position.copy(base.pos);
prevCam.copy(base.pos);
const sunWorld = new THREE.Vector3();
const ray = new THREE.Vector3();

function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  const t = clock.elapsedTime;
  U.uTime.value = t;
  updateTweens(dt);

  // Sonne: Jahreszeiten-Animation dreht das Licht um Uranus
  if (state.seasons > 0.01) state.sunAngle += dt * 0.55 * state.seasons;
  else { const tgt = Math.round(state.sunAngle / (Math.PI * 2)) * Math.PI * 2; state.sunAngle += (tgt - state.sunAngle) * Math.min(dt * 1.5, 1); }
  const sunDir = U.uSun.value.copy(SUN0).applyAxisAngle(Y, state.sunAngle);
  sun.position.copy(sunDir).multiplyScalar(SUN_D);
  sunLight.position.copy(sunDir).multiplyScalar(100);

  // Uranus
  system.quaternion.copy(qUp).slerp(qTilt, state.tilt);
  spinGroup.rotation.y -= dt * 0.12 * state.spin;          // rückläufige Drehung
  planetMat.uniforms.uStorm.value = state.storm;
  planetMat.uniforms.uFrost.value = state.frost;
  ringMat.uniforms.uRingN.value.copy(Y).applyQuaternion(system.quaternion);
  ringMat.uniforms.uHi.value = state.ringHi;
  ringMat.uniforms.uOpacity.value = state.ringsOpacity;
  windMat.uniforms.uOpacity.value = state.wind;
  capMat.uniforms.uAlpha.value = state.caps;
  capA.visible = capB.visible = state.caps > 0.002;
  rainMat.uniforms.uAlpha.value = state.rain;
  const cq = cutFrame.getWorldQuaternion(new THREE.Quaternion());
  const cc = (1 - state.cut) * 12;
  clipA.normal.set(-1, 0, 0).applyQuaternion(cq); clipA.constant = cc;
  clipB.normal.set(0, 0, -1).applyQuaternion(cq); clipB.constant = cc;
  axisLine.material.opacity = state.axis;
  upLine.material.opacity = state.axis * 0.35;
  planeRing.material.opacity = state.axis * 0.25;
  const liveRings = document.querySelector('[data-live="rings"]');
  if (liveRings && cur === 10) liveRings.textContent = String(clamp(Math.floor(state.ringHi + 0.35) + 1, 0, 13));

  // Monde
  moonOrbitMat.opacity = 0.32 * state.moonOrbits;
  for (const m of MOONS) {
    const th = m.th + t * 0.035 * (1.41 / m.P);
    m.mesh.position.set(Math.cos(th) * m.a, 0, -Math.sin(th) * m.a);
    m.mesh.rotation.y = th + Math.PI / 2;
  }

  // Erde
  const es = Math.max(state.earth, 0.0001);
  earth.scale.setScalar(es);
  earth.visible = state.earth > 0.002;
  earth.rotation.y += dt * 0.2;

  // Übersicht
  solar.visible = state.overview > 0.005;
  orbitMats.forEach((m) => (m.opacity = m.userData.max * state.overview));
  markerMats.forEach((m) => (m.opacity = state.overview));
  pulse.material.opacity = state.pulse * state.overview;
  pulse.position.copy(SOL).lerp(v3(0, 0, 0), (t * 0.22) % 1);

  // Voyager
  voyager.visible = trail.visible = state.voyager > 0.01;
  if (voyager.visible) {
    state.voyT = Math.min(state.voyT + dt * 0.018, 0.82);
    voyPos(state.voyT, voyager.position);
    const ahead = voyPos(state.voyT + 0.01, new THREE.Vector3());
    voyager.lookAt(ahead);
    voyager.rotateX(Math.PI / 2);
    voyager.rotateY(t * 0.05);
    const arr = trailGeo.attributes.position.array;
    for (let i = 0; i < TRAIL_N; i++) { const p = voyPos(Math.max(state.voyT - i * 0.004, 0), tmpV); arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; }
    trailGeo.attributes.position.needsUpdate = true;
    trailMat.uniforms.uOpacity.value = state.voyager;
  }

  // Kamera
  if (cam.from) {
    cam.t = Math.min(cam.t + dt / cam.dur, 1);
    const k = cam.fn(cam.t);
    const toPos = resolve(cam.to.pos, t), toTgt = resolve(cam.to.target, t);
    base.pos.lerpVectors(cam.from.pos, toPos, k);
    base.target.lerpVectors(cam.from.target, toTgt, k);
    base.fov = lerp(cam.from.fov, cam.to.fov ?? 45, ease.inOutCubic(cam.t));
  }
  mouse.sx += (mouse.x - mouse.sx) * Math.min(dt * 2, 1);
  mouse.sy += (mouse.y - mouse.sy) * Math.min(dt * 2, 1);
  const dist = base.pos.distanceTo(base.target);
  const amp = dist * 0.03 * (base.fov / 45);
  const fwd = tmpV.copy(base.target).sub(base.pos).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, Y).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  camera.position.copy(base.pos)
    .addScaledVector(right, (mouse.sx * 0.6 + Math.sin(t * 0.13) * 0.25) * amp)
    .addScaledVector(up, (-mouse.sy * 0.4 + Math.sin(t * 0.17 + 1.3) * 0.18) * amp);
  const shake = state.scope * 0.0009 * dist;
  const lookT = base.target.clone().add(v3(Math.sin(t * 2.3) * shake, Math.cos(t * 1.9) * shake, 0));
  camera.lookAt(lookT);

  // Geschwindigkeit → Warp
  vel.copy(camera.position).sub(prevCam).divideScalar(Math.max(dt, 1e-3));
  prevCam.copy(camera.position);
  const speed = vel.length();
  warp += (clamp((speed - 400) / 9000, 0, 1) - warp) * Math.min(dt * 6, 1);
  camera.fov = base.fov + warp * 28;
  camera.near = clamp(dist * 0.004, 0.02, 40);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  starU.uCam.value.copy(camera.position);
  starU.uWarp.value = warp;
  starU.uTail.value.copy(vel).normalize().multiplyScalar(-Math.min(speed * 0.045, 1400));
  bg.position.copy(camera.position);

  // Lens Flare: Sichtbarkeit der Sonne
  sunWorld.copy(sun.position);
  const sp = sunWorld.clone().project(camera);
  let vis = 0;
  if (sp.z < 1 && Math.abs(sp.x) < 1.3 && Math.abs(sp.y) < 1.3) {
    vis = 1 - clamp((Math.max(Math.abs(sp.x), Math.abs(sp.y)) - 0.95) / 0.35, 0, 1);
    ray.copy(sunWorld).sub(camera.position).normalize();
    const tc = -camera.position.dot(ray);
    if (tc > 0) {
      const closest = camera.position.clone().addScaledVector(ray, tc).length();
      vis *= clamp((closest - R * 0.985) / (R * 0.07), 0, 1);
    }
    vis *= 1 - state.overview * 0.85;
  }
  finalPass.uniforms.uSun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
  finalPass.uniforms.uSunVis.value = vis;
  finalPass.uniforms.uAberr.value = warp * 0.014;
  finalPass.uniforms.uWarp.value = warp;
  finalPass.uniforms.uFrost.value = state.frost;
  finalPass.uniforms.uTime.value = t;
  state.flash *= Math.exp(-dt * 3);
  finalPass.uniforms.uFlash.value = state.flash;
  bloom.strength = 0.7 + warp * 0.9 + state.rain * 0.25;

  $('#scope').style.opacity = state.scope;
  $('#scrim').style.opacity = state.scrim;
  if (cur === 0 && cam.t > 0.97 && !frame.flashed) { frame.flashed = true; state.flash = 0.18; }

  updateLabels();
  composer.render(dt);
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  finalPass.uniforms.uAspect.value = innerWidth / innerHeight;
});

requestAnimationFrame(frame);
setTimeout(buildTextures, 60);
