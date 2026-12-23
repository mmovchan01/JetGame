import * as THREE from "three";

const vert = /* glsl */ `
out vec3 vOrigin;
out vec3 vDir;
void main() {
  vOrigin = vec3(inverse(modelMatrix) * vec4(cameraPosition, 1.0));
  vDir = position - vOrigin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uMin, uMax, uCore, uTip, uBase;
uniform float uTime, uScroll, uBurn, uFront, uGlow, uR, uH, uHole, uLen, uPower, uSoot, uDiamonds, uThermal, uBright;
uniform int uSteps;
in vec3 vOrigin;
in vec3 vDir;
out vec4 outColor;

vec2 hitBox(vec3 o, vec3 d) {
  vec3 inv = 1.0 / d;
  vec3 a = (uMin - o) * inv;
  vec3 b = (uMax - o) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}
float noise(vec3 p) { return texture(uNoise, p).r; }

vec3 density(vec3 p) {
#if TYPE == 0
  // камера сгорания банки: фронт пламени расходится от отверстия
  float r = length(p.xz) / uR;
  if (r > 0.97 || p.y < 0.008 || p.y > uH) return vec3(0.0);
  float n1 = noise(p * 8.0 + vec3(0.0, uTime * 0.8, uTime * 0.3));
  float n2 = noise(p * 21.0 - vec3(uTime * 0.7, uTime * 1.9, 0.0));
  float d = length(p - vec3(0.0, uH, 0.0));
  float front = uFront * length(vec2(uR, uH)) * 1.12;
  float x = (d - front + (n1 - 0.5) * 0.05 + (n2 - 0.5) * 0.022) / 0.0065;
  float sheet = exp(-x * x) * uBurn;
  float behind = smoothstep(front, front - 0.035, d + (n1 - 0.5) * 0.06) * uBurn * smoothstep(0.42, 0.78, n2);
  float glow = uGlow * smoothstep(0.48, 0.92, n1) * smoothstep(1.0, 0.45, r);
  float mouth = uBurn * exp(-pow(length(p.xz) / (uHole * 1.7), 2.0)) * smoothstep(uH - 0.04, uH, p.y);
  float tongues = smoothstep(0.6, 0.84, n2);
  return uCore * (sheet * 2.1 + behind * 0.6 + mouth * 1.4)
    + mix(uCore, vec3(0.5, 0.18, 1.0), 0.55) * glow * 0.42
    + uTip * (sheet * tongues * 1.3 + behind * uSoot * smoothstep(0.45, 0.75, n1) * 2.6);
#elif TYPE == 1
  // струя из отверстия или сопла
  if (p.y < 0.0) return vec3(0.0);
  float y = p.y / max(uLen, 0.001);
  if (y > 1.25) return vec3(0.0);
  float w = uHole * (0.92 + p.y / max(uHole, 0.001) * 0.13);
  float k = 0.11 / max(uHole * 14.0, 0.06);
  float n1 = noise(vec3(p.x, p.y * 0.45, p.z) * 17.0 * k - vec3(0.0, uScroll, 0.0));
  float n2 = noise(vec3(p.x, p.y * 0.5, p.z) * 41.0 * k - vec3(0.0, uScroll * 1.8, 0.0));
  vec2 bend = (vec2(n1, n2) - 0.5) * uHole * 2.2 * y;
  float r = length(p.xz + bend) / w;
  float along = smoothstep(1.2, 0.2, y + (n1 - 0.5) * 0.8);
  float body = exp(-r * r * 1.7) * along * smoothstep(0.3, 0.72, n2 + (1.0 - y) * 0.24);
  float core = exp(-r * r * 4.5) * smoothstep(0.55, 0.0, y);
  float mixT = clamp(y * 1.3 + (n2 - 0.5) * 1.2, 0.0, 1.0);
  vec3 c = mix(uCore, uTip, mixT) * body * 1.3 + mix(uBase, uCore, smoothstep(0.0, 0.3, y)) * core * 1.4;
  c += uTip * body * uSoot * smoothstep(0.55, 0.8, n1) * 1.5;
  if (uDiamonds > 0.0) {
    float s = pow(abs(cos(p.y / (uHole * 1.55) * 3.14159)), 12.0) * exp(-y * 2.6) * exp(-r * r * 3.5);
    c += vec3(1.0, 0.72, 0.5) * s * uDiamonds * 4.0;
  }
  return c * uPower;
#else
  // кольцевая камера сгорания турбины
  float r = length(p.xz);
  if (r < uHole || r > uR || p.y < 0.0 || p.y > uH) return vec3(0.0);
  float a = atan(p.z, p.x);
  float n1 = noise(vec3(p.x, p.y * 0.7, p.z) * 13.0 - vec3(0.0, uScroll, uTime * 0.4));
  float n2 = noise(p * 31.0 - vec3(uTime, uScroll * 1.7, 0.0));
  float jets = 0.55 + 0.45 * sin(a * 12.0 + n1 * 5.0);
  float shell = smoothstep(uHole, mix(uHole, uR, 0.3), r) * smoothstep(uR, mix(uHole, uR, 0.7), r);
  float d = shell * smoothstep(0.4, 0.75, n1 * 0.6 + n2 * 0.4) * jets * uBurn;
  return mix(uCore, uTip, smoothstep(0.1, 0.75, p.y / uH + n2 - 0.5)) * d * 2.0;
#endif
}

void main() {
  vec3 dir = normalize(vDir);
  vec2 hit = hitBox(vOrigin, dir);
  hit.x = max(hit.x, 0.0);
  if (hit.x >= hit.y) discard;
  float step_ = (hit.y - hit.x) / float(uSteps);
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
  vec3 p = vOrigin + dir * (hit.x + step_ * jitter);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    if (i >= uSteps) break;
    acc += density(p) * step_;
    p += dir * step_;
  }
  acc *= uBright;
  if (uThermal > 0.5) {
    float t = clamp(dot(acc, vec3(0.6, 0.8, 0.9)) * 1.4, 0.0, 1.0);
    outColor = vec4(vec3(t), t);
    return;
  }
  outColor = vec4(acc, 1.0);
}`;

export type VolumeKind = "chamber" | "plume" | "annulus";

export class Volume {
  mesh: THREE.Mesh;
  u: Record<string, THREE.IUniform>;
  private mat: THREE.ShaderMaterial;

  constructor(kind: VolumeKind, noise: THREE.Data3DTexture, bright: number) {
    this.u = {
      uNoise: { value: noise },
      uMin: { value: new THREE.Vector3() },
      uMax: { value: new THREE.Vector3() },
      uCore: { value: new THREE.Color(0.15, 0.32, 1) },
      uTip: { value: new THREE.Color(0.5, 0.3, 1) },
      uBase: { value: new THREE.Color(0.2, 0.4, 1) },
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uBurn: { value: 0 },
      uFront: { value: 0 },
      uGlow: { value: 0 },
      uR: { value: 0.04 },
      uH: { value: 0.1 },
      uHole: { value: 0.006 },
      uLen: { value: 0.1 },
      uPower: { value: 0 },
      uSoot: { value: 0 },
      uDiamonds: { value: 0 },
      uThermal: { value: 0 },
      uBright: { value: bright },
      uSteps: { value: 40 },
    };
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      defines: { TYPE: kind === "chamber" ? 0 : kind === "plume" ? 1 : 2 },
      uniforms: this.u,
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.mat);
    this.mesh.renderOrder = 5;
    this.mesh.userData.flame = true;
    this.mesh.raycast = () => {};
  }

  /** Габариты объёма: полуширина по x/z и высота от начала координат. */
  setBox(half: number, height: number) {
    this.mesh.geometry.dispose();
    const g = new THREE.BoxGeometry(half * 2, height, half * 2);
    g.translate(0, height / 2, 0);
    this.mesh.geometry = g;
    (this.u.uMin.value as THREE.Vector3).set(-half, 0, -half);
    (this.u.uMax.value as THREE.Vector3).set(half, height, half);
  }

  colors(core: [number, number, number], tip: [number, number, number], base: [number, number, number] = core) {
    (this.u.uCore.value as THREE.Color).setRGB(...core);
    (this.u.uTip.value as THREE.Color).setRGB(...tip);
    (this.u.uBase.value as THREE.Color).setRGB(...base);
  }
}
