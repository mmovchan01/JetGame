import * as THREE from "three";
import { JET_N } from "../sim/physics";

const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){ return vnoise(p)*.62 + vnoise(p*2.13+7.1)*.38; }
`;

const VOLUME_VERT = /* glsl */ `
varying vec3 vP; varying vec3 vCam;
void main(){
  vP = position;
  vCam = (inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
  gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

/** пересечение луча с цилиндром высоты H вдоль Y */
const CYL = /* glsl */ `
vec2 cyl(vec3 o, vec3 d, float R, float H){
  float a = dot(d.xz,d.xz), b = dot(o.xz,d.xz), c = dot(o.xz,o.xz)-R*R;
  float q = b*b-a*c; if(q<0.) return vec2(1.,-1.);
  q = sqrt(q); vec2 t = vec2(-b-q,-b+q)/max(a,1e-6);
  float y0 = (0.-o.y)/d.y, y1 = (H-o.y)/d.y;
  t.x = max(max(t.x, min(y0,y1)), 0.); t.y = min(t.y, max(y0,y1));
  return t;
}`;

/** Горение внутри банки. Все uniform'ы — прямые выходы модели. */
export function chamberMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uR: { value: 0.35 },
      uH: { value: 1 },
      uD: { value: 0.13 },
      uTime: { value: 0 },
      uFl: { value: 0 },
      uQ: { value: 0 },
      uPhi: { value: 1 },
      uIn: { value: 0 },
      uSootF: { value: 0 },
      uVap: { value: 0 },
      uT: { value: 300 },
    },
    vertexShader: VOLUME_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vP; varying vec3 vCam;
      uniform float uR,uH,uD,uTime,uFl,uQ,uPhi,uIn,uSootF,uVap,uT;
      ${NOISE}${CYL}
      void main(){
        vec3 rd = normalize(vP-vCam);
        vec2 t = cyl(vCam, rd, uR, uH);
        if(t.y<=t.x) discard;
        const int N = 22;
        float dt = (t.y-t.x)/float(N);
        float j = hash(vec3(gl_FragCoord.xy, fract(uTime)*91.));
        vec3 col = vec3(0.); float fog = 0.;
        float front = uH*(1.-uFl*1.05);
        float rich = clamp((uPhi-1.05)*.55,0.,1.);
        vec3 blue = mix(vec3(.05,.17,1.), vec3(.03,.42,.86), clamp(uPhi-.75,0.,1.));
        for(int i=0;i<N;i++){
          vec3 p = vCam + rd*(t.x+(float(i)+j)*dt);
          float r = length(p.xz)/uR, y = p.y/uH;
          float w = fbm(vec3(p.x*7., p.y*5.-uTime*1.6, p.z*7.)+vec3(0.,uTime*2.3,uTime*.7));
          // складчатый фронт пламени, бегущий от горла вниз
          float yf = p.y-front+(w-.5)*.42*uH - .16*uH*r*r;
          float sheet = exp(-pow(yf/(.055*uH),2.));
          float wisps = smoothstep(.02*uH,.3*uH,yf)*pow(1.-abs(w-.52)*2.,7.);
          // струя свежего воздуха у горла: пламя прижимается к ней
          float jr = length(p.xz)/(uD*.6+(uH-p.y)*.24);
          float jet = uIn*exp(-pow((jr-1.)*2.4,2.))*smoothstep(uH*.25,uH,p.y);
          float dens = sheet*1.5 + wisps*.8 + jet*.9;
          dens *= smoothstep(1.02,.86,r);
          float hot = smoothstep(.05,.9,w)*(1.-y);
          vec3 c = mix(blue, vec3(1.,.36,.05), clamp(rich*(uSootF*1.3+.1)*hot*1.4,0.,.95));
          col += c*dens*dt;
          fog += dt*smoothstep(1.,.7,r)*(.5+w)*(1.-y*.7);
        }
        col *= uQ*13.;
        // послесвечение горячих продуктов
        col += vec3(1.,.28,.06)*fog*.05*smoothstep(1100.,2300.,uT);
        col += vec3(.75,.85,1.)*fog*uVap*.05;
        gl_FragColor = vec4(col,1.);
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export const PLUME_H = 4.2;
export const PLUME_R = 0.95;

/** Выхлоп: читает профили тепла/топлива/скорости, перенесённые моделью вдоль оси. */
export function plumeMaterial() {
  const tex = new THREE.DataTexture(new Float32Array(JET_N * 4), JET_N, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  return new THREE.ShaderMaterial({
    uniforms: {
      uJet: { value: tex },
      uD: { value: 0.13 },
      uTime: { value: 0 },
      uNpr: { value: 1 },
      uScroll: { value: 0 },
      uExt: { value: 0 },
      uSootF: { value: 0 },
      uGain: { value: 1 },
    },
    vertexShader: VOLUME_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vP; varying vec3 vCam;
      uniform sampler2D uJet;
      uniform float uD,uTime,uScroll,uNpr,uExt,uSootF,uGain;
      ${NOISE}${CYL}
      vec3 prof(float y){
        float x = clamp(y,0.,.999)*${JET_N}. - .5; float i = floor(x), f = x-i;
        vec3 a = texelFetch(uJet, ivec2(int(max(i,0.)),0),0).xyz;
        vec3 b = texelFetch(uJet, ivec2(int(min(i+1.,${JET_N - 1}.)),0),0).xyz;
        return mix(a,b,f);
      }
      void main(){
        vec3 rd = normalize(vP-vCam);
        vec2 t = cyl(vCam, rd, ${PLUME_R.toFixed(2)}, ${PLUME_H.toFixed(2)});
        if(t.y<=t.x) discard;
        // сузить отрезок до окрестности оси: туда и тратим шаги
        float a = max(dot(rd.xz,rd.xz),1e-4);
        float tc = -dot(vCam.xz,rd.xz)/a;
        float hw = (uD*1.6+.42)/sqrt(a);
        t.x = max(t.x, tc-hw); t.y = min(t.y, tc+hw);
        if(t.y<=t.x) discard;
        const int N = 30;
        float dt = (t.y-t.x)/float(N);
        float j = hash(vec3(gl_FragCoord.xy, fract(uTime)*57.));
        vec3 col = vec3(0.);
        // недорасширенная струя: число Маха и шаг бочек по Прандтлю — Паку
        float g = 1.283;
        float M2 = max(0., 2./(g-1.)*(pow(max(uNpr,1.),(g-1.)/g)-1.) - 1.);
        float L = 1.22*uD*sqrt(M2)+1e-4;
        float shock = smoothstep(.0,.35,M2);
        for(int i=0;i<N;i++){
          vec3 p = vCam + rd*(t.x+(float(i)+j)*dt);
          float y = p.y, yn = y/${PLUME_H.toFixed(2)};
          vec3 s = prof(yn);
          float R = uD*.5*(1.+M2*.18) + y*(.075+.03*(1.-shock));
          float n = fbm(vec3(p.x*5.5, y*3.2-uScroll, p.z*5.5));
          vec2 q = p.xz + (vec2(n, fbm(vec3(p.zx*4., y*2.6-uScroll*.8)+9.))-.5)*min(y*.45,.32)*(1.-.6*shock*exp(-y*1.5));
          float r = length(q)/R;
          float core = exp(-r*r*1.7);
          float ragged = smoothstep(.12,.75,n+core*.55);
          float heat = s.x*core*ragged;
          float blueK = exp(-y/(uD*2.2+s.z*.0032));
          vec3 cb = vec3(.16,.32,1.)*blueK*1.7*(1.-.6*shock);
          vec3 co = mix(vec3(1.,.24,.035), vec3(1.,.62,.24), smoothstep(.35,1.,heat));
          float lum = (.16+.5*uSootF+1.5*s.y)*(1.-.55*shock);
          col += heat*(cb + co*(1.-blueK*.75)*lum)*dt*7.;
          // диффузионное пламя паров над горлом
          if(uExt>.01){
            float hE = .25+uExt*1.7;
            float rE = uD*.62*sqrt(max(0.,1.-y/hE))*(1.+y*1.1)+.004;
            vec2 qe = p.xz+(vec2(n,fbm(vec3(p.zx*3.,y*1.8-uTime*3.)+4.))-.5)*y*.55;
            float e = exp(-pow(length(qe)/rE,2.)*1.5)*step(y,hE)*uExt;
            col += e*mix(vec3(.12,.3,1.), vec3(1.,.42,.07)*(.8+uSootF), smoothstep(.02,.25,y))*dt*9.;
          }
          // диски и ромбы Маха
          if(shock>.001 && y<L*7.){
            float c = fract(y/L)-.5;
            float cell = 1.-abs(c)*2.;
            float rr = length(p.xz)/(uD*.5);
            float diamond = smoothstep(cell+.12,cell-.12,rr*1.15);
            float disk = exp(-pow((fract(y/L+.5)-.5)*9.,2.))*exp(-rr*rr*5.);
            col += shock*exp(-y/(L*3.6))*(diamond*vec3(.35,.5,1.)*.8+disk*vec3(1.,.72,.45)*9.)*s.x*dt*(1.3/uD);
          }
        }
        gl_FragColor = vec4(col*uGain,1.);
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Огненный шар при разрушении банки. */
export function fireballMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 1 }, uTime: { value: 0 }, uSootF: { value: 0.3 } },
    vertexShader: VOLUME_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vP; varying vec3 vCam; uniform float uT,uTime,uSootF;
      ${NOISE}
      void main(){
        vec3 rd = normalize(vP-vCam);
        float b = dot(vCam,rd), c = dot(vCam,vCam)-1.; float q=b*b-c; if(q<0.) discard;
        q=sqrt(q); float t0=max(-b-q,0.), t1=-b+q;
        const int N=18; float dt=(t1-t0)/float(N); vec3 col=vec3(0.);
        float j = hash(vec3(gl_FragCoord.xy,uTime));
        for(int i=0;i<N;i++){
          vec3 p=vCam+rd*(t0+(float(i)+j)*dt); float r=length(p);
          float n=fbm(p*4.+vec3(0.,-uTime*2.,uTime));
          float d=smoothstep(0.,.35,n-r*.72-uT*.55+.42);
          vec3 cc=mix(vec3(.18,.3,1.),mix(vec3(1.,.2,.03),vec3(1.,.72,.34),d),clamp(uT*4.+uSootF,0.,1.));
          col+=cc*d*dt*1.7*(1.-uT)*(1.-uT);
        }
        gl_FragColor=vec4(col,1.);
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Тепловое марево + вспышка: экранное искажение вдоль оси выхлопа. */
export const HazeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uA: { value: new THREE.Vector2(0.5, 0.5) },
    uB: { value: new THREE.Vector2(0.5, 0.9) },
    uRa: { value: 0.02 },
    uRb: { value: 0.1 },
    uAspect: { value: 1.6 },
    uStrength: { value: 0 },
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uShockR: { value: -1 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv; uniform sampler2D tDiffuse;
    uniform vec2 uA,uB; uniform float uRa,uRb,uAspect,uStrength,uTime,uFlash,uShockR;
    ${NOISE}
    void main(){
      vec2 as = vec2(uAspect,1.);
      vec2 p = vUv*as, a = uA*as, b = uB*as;
      vec2 ab = b-a; float len = max(length(ab),1e-3);
      float s = dot(p-a,ab)/(len*len);
      float sc = clamp(s,0.,1.);
      float R = mix(uRa,uRb,sc);
      float d = length(p-(a+ab*sc))/R;
      float m = exp(-d*d*.8)*smoothstep(1.35,.6,s)*smoothstep(.0,.16,s)*uStrength;
      vec2 off = vec2(0.);
      if(m>.002){
        vec2 q = p/len;
        float k = 11.;
        float n1 = fbm(vec3(q*k-ab/len*uTime*7., uTime*1.7));
        float n2 = fbm(vec3(q*k*1.1-ab/len*uTime*6.+17., uTime*1.9));
        off = (vec2(n1,n2)-.5)*m*min(len,.7)*.05;
      }
      if(uShockR>0.){
        float ds = length(p-a)-uShockR;
        off += normalize(p-a+1e-4)*exp(-ds*ds*1500.)*.018*max(0.,1.-uShockR*.8);
      }
      vec2 uv = vUv+off/as;
      vec3 c;
      c.r = texture2D(tDiffuse, uv+off*.09).r;
      c.g = texture2D(tDiffuse, uv).g;
      c.b = texture2D(tDiffuse, uv-off*.09).b;
      vec2 v = vUv-.5;
      c *= 1.-dot(v,v)*.62;
      c += vec3(1.,.78,.5)*uFlash;
      gl_FragColor = vec4(c,1.);
    }`,
};

export interface HeatUniforms {
  uTw: { value: THREE.Vector3 };
  uTm: { value: THREE.Vector3 };
  uSoot: { value: number };
  uCrack: { value: number };
  uMelt: { value: number };
  uH: { value: number };
}

/**
 * Встраивает в PBR-материал three.js нагрев: свечение, цвета побежалости (по максимальной
 * достигнутой температуре — они необратимы), копоть, трещины и проплавление.
 */
export function heatify(
  mat: THREE.MeshStandardMaterial,
  u: HeatUniforms,
  mode: "body" | "lid",
  opts: { temper?: boolean; paint?: boolean; glass?: boolean } = {},
) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vObj; uniform vec3 uTw,uTm; uniform float uSoot,uCrack,uMelt,uH;
        ${NOISE}
        float hT, hSoot, hOx;
        float nodeT(vec3 w){
          float y = clamp(vObj.y/uH,0.,1.);
          ${mode === "lid" ? "return w.z*(1.05-.12*smoothstep(.05,.4,length(vObj.xz)));" : "return y<.5 ? mix(w.x,w.y,y*2.) : mix(w.y,mix(w.y,w.z,.5),y*2.-1.);"}
        }
        vec3 temper(float T){
          vec3 c = vec3(1.);
          c = mix(c, vec3(.98,.80,.42), smoothstep(470.,510.,T));
          c = mix(c, vec3(.72,.42,.20), smoothstep(515.,540.,T));
          c = mix(c, vec3(.45,.20,.46), smoothstep(545.,562.,T));
          c = mix(c, vec3(.16,.26,.70), smoothstep(568.,592.,T));
          c = mix(c, vec3(.42,.58,.66), smoothstep(610.,650.,T));
          c = mix(c, vec3(.30,.29,.29), smoothstep(690.,800.,T));
          return c;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          float n = fbm(vObj*vec3(9.,5.,9.));
          float n2 = fbm(vObj*22.+3.);
          hT = nodeT(uTw)*(1.+(n-.5)*.10);
          float tm = nodeT(uTm)*(1.+(n-.5)*.16);
          float y = clamp(vObj.y/uH,0.,1.);
          hOx = 0.;
          ${opts.temper ? "diffuseColor.rgb *= temper(tm); hOx = smoothstep(620.,820.,tm);" : ""}
          ${opts.paint ? "float burn = smoothstep(430.,560.,tm+(n2-.5)*90.); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.05,.045,.04),vec3(.62,.6,.57),smoothstep(560.,700.,tm+(n-.5)*120.)), burn);" : ""}
          hSoot = clamp(uSoot*1.6*(${mode === "lid" ? "1.25-length(vObj.xz)*1.4" : ".35+y*.9"})*(.35+n*1.3),0.,1.);
          ${opts.glass ? "hSoot *= .82;" : ""}
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.014,.012,.011), hSoot);
          if(uMelt>0.){
            float m = fbm(vObj*vec3(6.,4.,6.)+11.)*.75+abs(y-.55)*.6;
            if(m < uMelt) discard;
          }
        }`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor+hOx*.3, .95, hSoot),0.02,1.);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor *= (1.-hSoot*.9)*(1.-hOx*.45);")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          float k = clamp((hT-${opts.glass ? "820." : "770."})/620.,0.,1.4);
          vec3 bb = mix(vec3(1.,.07,.008), vec3(1.,.42,.10), clamp(k*1.3,0.,1.));
          totalEmissiveRadiance += bb*k*k*k*14.;
          if(uMelt>0.) totalEmissiveRadiance += vec3(1.,.35,.08)*smoothstep(.12,0.,fbm(vObj*vec3(6.,4.,6.)+11.)*.75+abs(clamp(vObj.y/uH,0.,1.)-.55)*.6-uMelt)*2.5*(1.-smoothstep(.45,.62,uMelt));
          if(uCrack>.02){
            float cn = fbm(vObj*4.2+2.), cm = vnoise(vObj*2.3+8.);
            float line = 1.-smoothstep(0.,.012,abs(cn-.5));
            totalEmissiveRadiance += vec3(.55,.62,.66)*line*step(cm,uCrack*.95)*.5;
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => `heat-${mode}-${opts.temper}-${opts.paint}-${opts.glass}`;
  return mat;
}
