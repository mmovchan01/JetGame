import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/** марево: преломление в горячей струе. Маска — капсула вдоль проекции оси сопла на экран */
const Haze = {
  uniforms: {
    tDiffuse: { value: null },
    uNoise: { value: null as THREE.Data3DTexture | null },
    uA: { value: new THREE.Vector2(0.5, 0.5) },
    uB: { value: new THREE.Vector2(0.5, 0.9) },
    uW: { value: new THREE.Vector2(0.02, 0.1) },
    uAmt: { value: 0 },
    uBody: { value: 0 },
    uC: { value: new THREE.Vector2(0.5, 0.3) },
    uAsp: { value: 1.6 },
    uT: { value: 0 },
  },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: /* glsl */ `
  precision highp sampler3D;
  varying vec2 vUv; uniform sampler2D tDiffuse; uniform sampler3D uNoise;
  uniform vec2 uA,uB,uW,uC; uniform float uAmt,uAsp,uT,uBody;
  float cap(vec2 p, vec2 a, vec2 b, float wa, float wb, out float t, out float t0){
    vec2 ab=b-a; t0=dot(p-a,ab)/max(dot(ab,ab),1e-5); t=clamp(t0,0.,1.);
    float w=mix(wa,wb,t); float d=length(p-a-ab*t); return exp(-pow(d/w,2.)*1.6);
  }
  void main(){
    vec2 s=vec2(uAsp,1.); vec2 p=vUv*s; float t,t2,r1,r2;
    float m=cap(p,uA*s,uB*s,uW.x,uW.y,t,r1)*(1.-.75*t)*smoothstep(.01,.16,r1)*uAmt*smoothstep(.08,.5,length((uB-uA)*s));
    m+=cap(p,uC*s,uA*s+vec2(0.,uW.y*1.5),uW.y*1.1,uW.y*1.3,t2,r2)*uBody;
    vec2 off=vec2(0.);
    if(m>.004){
      vec2 ax=normalize(uB*s-uA*s+vec2(0.,1e-4));
      vec2 q=vec2(dot(p,vec2(ax.y,-ax.x)), dot(p,ax));
      vec2 n1=texture(uNoise, vec3(q.x*5., q.y*2.6-uT*1.5, uT*.35)).rg-.5;
      vec2 n2=texture(uNoise, vec3(q.x*13., q.y*7.-uT*3.6, uT*.8)).rg-.5;
      off=(n1+n2*.35)*m*.0135;
    }
    vec2 uv=clamp(vUv+off/s,.001,.999);
    vec3 c=texture2D(tDiffuse,uv).rgb;
    if(m>.02){ c.r=mix(c.r, texture2D(tDiffuse,uv+off*.10/s).r,.8); c.b=mix(c.b, texture2D(tDiffuse,uv-off*.10/s).b,.8); }
    vec2 v=vUv-.5; c*=1.-dot(v,v)*.62;
    gl_FragColor=vec4(c,1.);
  }`,
};

export class Post {
  composer: EffectComposer;
  haze: ShaderPass;
  bloom: UnrealBloomPass;
  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, noise: THREE.Data3DTexture) {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(scene, cam));
    this.haze = new ShaderPass(Haze);
    this.haze.uniforms.uNoise.value = noise;
    this.composer.addPass(this.haze);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.6, 1.1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }
  size(w: number, h: number, pr: number) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * pr) / 2, (h * pr) / 2);
    this.haze.uniforms.uAsp.value = w / h;
  }
  dispose() {
    this.composer.passes.forEach((p) => p.dispose());
    this.composer.dispose();
  }
}
