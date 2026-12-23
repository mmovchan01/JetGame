import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const vert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Марево: воздух над горячей струёй преломляет картинку. */
const haze = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uA: { value: [new THREE.Vector2(), new THREE.Vector2()] },
    uB: { value: [new THREE.Vector2(), new THREE.Vector2()] },
    uR: { value: [0.05, 0.05] },
    uS: { value: [0, 0] },
  },
  vertexShader: vert,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uAspect;
    uniform vec2 uA[2], uB[2];
    uniform float uR[2], uS[2];
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      vec2 uv = vUv;
      vec2 p = vec2(uv.x * uAspect, uv.y);
      vec2 off = vec2(0.0);
      for (int i = 0; i < 2; i++) {
        if (uS[i] <= 0.001) continue;
        vec2 a = vec2(uA[i].x * uAspect, uA[i].y), b = vec2(uB[i].x * uAspect, uB[i].y);
        vec2 ab = b - a;
        float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
        float r = uR[i] * (0.45 + t * 1.2);
        float k = smoothstep(r, r * 0.15, length(p - a - ab * t)) * uS[i] * (1.0 - t * 0.6);
        vec2 q = (p - ab * uTime * 2.3) * (9.0 / max(uR[i], 0.03)) * 0.45;
        off += (vec2(noise(q), noise(q + 37.0)) - 0.5) * k * 0.014;
      }
      gl_FragColor = texture2D(tDiffuse, uv + off);
    }`,
};

const grade = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uThermal: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: vert,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uThermal, uAspect;
    varying vec2 vUv;
    vec3 iron(float t) {
      vec3 c = mix(vec3(0.0, 0.0, 0.06), vec3(0.16, 0.02, 0.42), smoothstep(0.0, 0.18, t));
      c = mix(c, vec3(0.55, 0.03, 0.6), smoothstep(0.18, 0.36, t));
      c = mix(c, vec3(0.9, 0.2, 0.26), smoothstep(0.36, 0.55, t));
      c = mix(c, vec3(1.0, 0.5, 0.02), smoothstep(0.55, 0.72, t));
      c = mix(c, vec3(1.0, 0.85, 0.12), smoothstep(0.72, 0.88, t));
      return mix(c, vec3(1.0, 1.0, 0.95), smoothstep(0.88, 1.0, t));
    }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec3 col;
      if (uThermal > 0.5) {
        float v = pow(texture2D(tDiffuse, vUv).r, 2.2);
        col = iron(clamp(v, 0.0, 1.0));
        col *= 0.94 + 0.06 * step(0.5, fract(vUv.y * 180.0));
      } else {
        vec2 ab = d * r2 * 0.006;
        col = vec3(texture2D(tDiffuse, vUv + ab).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ab).b);
      }
      col *= 1.0 - smoothstep(0.12, 0.75, r2 * 1.15) * 0.55;
      float g = fract(sin(dot(vUv * vec2(uAspect, 1.0) + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453);
      col += (g - 0.5) * 0.028;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  haze: ShaderPass;
  private grade: ShaderPass;
  private output = new OutputPass();

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.haze = new ShaderPass(haze);
    this.composer.addPass(this.haze);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.45, 1.1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.grade = new ShaderPass(grade);
    this.composer.addPass(this.grade);
  }

  setSize(w: number, h: number, ratio: number) {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.haze.uniforms.uAspect.value = this.grade.uniforms.uAspect.value = w / Math.max(1, h);
  }

  setLook(thermal: boolean, bloom: boolean, strength: number) {
    this.grade.uniforms.uThermal.value = thermal ? 1 : 0;
    this.bloom.enabled = bloom && !thermal;
    this.bloom.strength = strength;
    if (thermal) this.haze.enabled = false;
  }

  render(time: number) {
    this.haze.uniforms.uTime.value = time;
    this.grade.uniforms.uTime.value = time;
    this.composer.render();
  }

  dispose() {
    this.composer.dispose();
    this.bloom.dispose();
    this.output.dispose();
  }
}
