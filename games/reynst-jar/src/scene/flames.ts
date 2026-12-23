import * as THREE from "three";
import { HIST, HIST_DT, type PulseEngine } from "../sim/engine";

/**
 * Объёмное пламя. Оба шейдера не имеют собственной «анимации пульсаций»:
 * камера рисуется по мгновенному состоянию модели (струя всасывания, фронт, тепловыделение),
 * а факел считывает историю выхлопа. Газ на высоте z вылетел z/U секунд назад.
 */

const VERT = /* glsl */ `
varying vec3 vP;
void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`;

const HEAD = /* glsl */ `
precision highp float; precision highp sampler3D;
varying vec3 vP;
uniform vec3 uCam; uniform sampler3D uNoise; uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
bool cyl(vec3 ro, vec3 rd, float R, float y0, float y1, out float t0, out float t1){
  float a = dot(rd.xz,rd.xz), b = dot(ro.xz,rd.xz), c = dot(ro.xz,ro.xz)-R*R;
  float h = b*b-a*c; if(h<0.) return false; h = sqrt(h);
  t0 = (-b-h)/a; t1 = (-b+h)/a;
  float ya = (y0-ro.y)/rd.y, yb = (y1-ro.y)/rd.y;
  t0 = max(max(t0, min(ya,yb)), 0.); t1 = min(t1, max(ya,yb));
  return t1 > t0;
}
const vec3 BLUE = vec3(.07,.24,1.0); const vec3 VIOLET = vec3(.30,.18,1.0);
const vec3 AMBER = vec3(1.0,.36,.055); const vec3 YELLOW = vec3(1.0,.62,.20);
`;

const CHAMBER = /* glsl */ `
${HEAD}
uniform float uR,uH,uHole,uQ,uJet,uPhi,uT,uFront,uStrat,uSooty,uBoost,uSeed;
void main(){
  vec3 rd = normalize(vP-uCam); float t0,t1;
  if(uQ + uT < .003 || !cyl(uCam, rd, uR, 0.01, uH, t0, t1)) discard;
  const int N = 26; float ds = (t1-t0)/float(N);
  float t = t0 + ds*hash(gl_FragCoord.xy + uSeed);
  vec3 col = vec3(0.); float dens = 0.;
  float depth = max(.08, uJet*uH*.86);
  for(int i=0;i<N;i++){
    vec3 p = uCam + rd*t; float r = length(p.xz); float d = uH-p.y;
    vec2 n = texture(uNoise, vec3(p.x*1.1, p.y*.62+uTime*.9, p.z*1.1)).rg;
    vec2 m = texture(uNoise, vec3(p.x*3.0, p.y*1.7+uTime*2.1, p.z*3.0)+.37).rg;
    float w = (n.x-.5)*.75+(m.x-.5)*.35;
    float edge = (1.-smoothstep(uR*.82, uR, r)) * smoothstep(0.,.05,p.y);
    // первый хлопок: тонкий голубой фронт расходится от отверстия к донцу
    float rf = pow(max(uFront,1e-4), .42)*uH*1.12;
    float ds2 = length(vec3(p.x*.8,d,p.z*.8)) - rf*(1.+w*.22);
    float front = exp(-ds2*ds2*900.)*uStrat*uQ*7.;
    // рабочий цикл: струя свежего заряда и вихревое кольцо горят по поверхности
    float rj = uHole*.9 + .20*d;
    float sheet = abs(r - rj*(.62+w*.75));
    float inJet = 1.-smoothstep(depth*.72, depth*1.08, d);
    float jet = exp(-pow(sheet/(.014+.034*d),2.))*inJet*(.35+1.3*m.y);
    float rr = uHole*1.3+.17*depth;
    float ring = exp(-(pow(r-rr,2.)+pow(d-depth,2.)*1.4)/(.0022+.0035*depth))*(.35+1.4*m.y);
    float body = smoothstep(.36,.95, n.x*.62+m.y*.5+(p.y/uH-.55)*.25);
    float live = (1.-uStrat)*uQ;
    col += (BLUE*(jet*4.+ring*4.4*uJet)+vec3(.05,.24,.30)*(jet+ring*uJet)*1.3 + mix(BLUE,VIOLET,.6)*body*.22)*live*edge*ds*5.;
    col += (BLUE*1.2+vec3(.0,.10,.16))*front*edge*ds*5.;
    // богатая смесь: сажистые языки светятся жёлто-оранжевым
    float lick = smoothstep(.52,.92, n.y*.62+m.x*.52+(p.y/uH-.5)*.34);
    col += mix(AMBER,YELLOW,m.y)*lick*uSooty*uQ*(1.-uStrat*.6)*edge*ds*(.35+.65*smoothstep(.2,.9,p.y/uH))*11.;
    // наддув: пламя заполняет всю камеру
    col += mix(VIOLET, YELLOW, .45+.4*n.y)*uBoost*(.35+body)*edge*ds*4.;
    // слабое свечение раскалённых продуктов
    col += vec3(1.,.42,.22)*uT*(.05+.09*body)*edge*ds;
    dens += lick*uSooty*uSooty*edge*ds*.9;
    t += ds;
  }
  gl_FragColor = vec4(col, clamp(dens*.5,0.,.6));
}`;

const PLUME = /* glsl */ `
${HEAD}
uniform sampler2D uHist; uniform float uR,uHgt,uNoz,uU,uD,uRich,uOut,uLen,uNpr,uFlash,uSeed,uBoost;
vec4 hist(float age){
  float x = clamp(age/${HIST_DT.toExponential(6)}, 0., ${HIST - 2}.);
  int i = int(floor(x));
  return mix(texelFetch(uHist, ivec2(i,0),0), texelFetch(uHist, ivec2(i+1,0),0), x-float(i));
}
void main(){
  vec3 rd = normalize(vP-uCam); float t0,t1;
  if(uU < .6 || !cyl(uCam, rd, uR, 0., uHgt, t0, t1)) discard;
  const int N = 40; float ds = (t1-t0)/float(N);
  float t = t0 + ds*hash(gl_FragCoord.xy + uSeed);
  vec3 col = vec3(0.); float dens = 0.;
  float U = uU*10.*.55;                      // м/с -> единиц сцены (1 ед. = 10 см), конвективная скорость колец
  float cell = .67*uD*sqrt(max(uNpr,1.));
  float mach = smoothstep(1.86, 2.1, uNpr);
  for(int i=0;i<N;i++){
    vec3 p = uCam + rd*t; float r = length(p.xz); float z = p.y;
    float age = (z + z*z/(14.*uD+.6))/U;     // струя тормозится, вовлекая воздух
    vec4 h = hist(age);
    float s = clamp(h.x/max(uU,4.), 0., 1.3);
    float hot = clamp(h.z*2.1-.35, 0., 1.);
    float adv = uTime*min(U,26.)*.055;
    vec2 n = texture(uNoise, vec3(p.x*1.15, z*.62-adv, p.z*1.15)).rg;
    vec2 m = texture(uNoise, vec3(p.x*3.1, z*1.7-adv*2.3, p.z*3.1)+.21).rg;
    // голова вихревого кольца шире хвоста порции
    float w = uNoz*(.82+.5*s) + z*(.085+.075*s);
    float rn = r/w + (n.x-.5)*min(1.4, .25+z*.9) + (m.x-.5)*.35;
    float core = exp(-rn*rn*2.2);
    float puff = smoothstep(.04,.55,s);
    // голубой конус у среза
    float lb = uD*(.9+2.2*uLen*(1.-.8*uOut));
    float blue = core*puff*hot*exp(-z/lb)*(.55+.9*m.y);
    col += mix(BLUE,VIOLET,.15+.4*m.x)*blue*ds*6.5;
    // несгоревшее топливо догорает в окружающем воздухе: оранжевый факел
    float lo = uLen*(.45+1.5*uRich);
    float fuel = clamp(h.y*22.,0.,1.6);
    float tail = (1.-smoothstep(lo*.15, lo*1.15, z))*smoothstep(.0,.12+uD*.8,z);
    float er = smoothstep(min(.85,.30+.35*z/max(lo,.05)), .95, core*(.72+.62*n.y+.3*m.x));
    col += mix(AMBER, YELLOW, clamp(core*1.2-.35+uRich*.2,0.,1.))*er*tail*puff*hot*(.06+fuel)*ds*6.;
    dens += er*tail*puff*uRich*ds*.9;
    // длинный факел при наддуве
    col += mix(VIOLET,YELLOW,.35+.5*n.y)*uBoost*core*exp(-z/(uD*9.))*ds*1.6;
    // сверхкритическое истечение: ромбы и диски Маха
    if(mach > 0.){
      float x = z/cell; float k = floor(x);
      float fx = fract(x);
      float decay = exp(-k*.42);
      float rs = r/(uNoz*(.92+.12*sin(x*6.2831)));
      float disc = exp(-pow((fx-.82)/.085,2.))*exp(-rs*rs*5.5);
      float cone = exp(-pow((rs-abs(fx*2.-1.)*.92)/.17,2.))*step(rs,1.15);
      col += (vec3(1.,.74,.50)*disc*6.5 + vec3(.40,.36,1.)*cone*1.6)*mach*decay*step(k,8.)*ds*17.;
    }
    // хлопок
    col += mix(AMBER,YELLOW,n.y)*uFlash*er*exp(-z*.7)*ds*9.;
    t += ds;
  }
  gl_FragColor = vec4(col, clamp(dens*.35,0.,.5));
}`;

function flameMaterial(frag: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: frag,
    uniforms,
    side: THREE.BackSide,
    // transparent=false: пламя попадает в буфер transmission и честно преломляется стеклом
    transparent: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    depthWrite: false,
  });
}

export class Flames {
  chamber: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  plume: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private histTex: THREE.DataTexture;
  private flash = 0;
  /** сглаженная яркость для источников света */
  chamberGlow = 0;
  plumeGlow = 0;
  sooty = 0;
  private lenS = 0;
  private uS = 0;
  private seed = 0;

  constructor(noise: THREE.Data3DTexture) {
    this.histTex = new THREE.DataTexture(new Float32Array(HIST * 4), HIST, 1, THREE.RGBAFormat, THREE.FloatType);
    this.histTex.minFilter = this.histTex.magFilter = THREE.NearestFilter;
    const base = () => ({ uCam: { value: new THREE.Vector3() }, uNoise: { value: noise }, uTime: { value: 0 }, uSeed: { value: 0 } });
    this.chamber = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 32, 1),
      flameMaterial(CHAMBER, {
        ...base(),
        uR: { value: 0.4 }, uH: { value: 1 }, uHole: { value: 0.07 }, uQ: { value: 0 }, uJet: { value: 0 },
        uPhi: { value: 1 }, uT: { value: 0 }, uFront: { value: 0 }, uStrat: { value: 0 }, uSooty: { value: 0 }, uBoost: { value: 0 },
      }),
    );
    this.plume = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 24, 1),
      flameMaterial(PLUME, {
        ...base(),
        uHist: { value: this.histTex }, uR: { value: 0.8 }, uHgt: { value: 4 }, uNoz: { value: 0.07 }, uU: { value: 0 }, uD: { value: 0.14 },
        uRich: { value: 0 }, uOut: { value: 0 }, uLen: { value: 0 }, uNpr: { value: 1 }, uFlash: { value: 0 }, uBoost: { value: 0 },
      }),
    );
    this.chamber.renderOrder = 8;
    this.plume.renderOrder = 9;
    this.chamber.frustumCulled = this.plume.frustumCulled = false;
  }

  resize(R: number, H: number, holeR: number, nozzleTop: number) {
    const c = this.chamber.material.uniforms;
    this.chamber.geometry.dispose();
    this.chamber.geometry = new THREE.CylinderGeometry(R, R, H, 36, 1).translate(0, H / 2, 0);
    c.uR.value = R;
    c.uH.value = H;
    c.uHole.value = holeR;
    const p = this.plume.material.uniforms;
    const hgt = 4.2;
    const pr = 0.75 + holeR;
    this.plume.geometry.dispose();
    this.plume.geometry = new THREE.CylinderGeometry(pr, pr, hgt, 28, 1).translate(0, hgt / 2, 0);
    p.uR.value = pr;
    p.uHgt.value = hgt;
    p.uNoz.value = holeR;
    p.uD.value = holeR * 2;
    this.plume.position.y = nozzleTop;
  }

  bang(k: number) {
    this.flash = Math.max(this.flash, k);
  }

  update(e: PulseEngine, visTime: number, dt: number, cam: THREE.Vector3) {
    const v = e.vis;
    const c = this.chamber.material.uniforms;
    const p = this.plume.material.uniforms;
    const rich = Math.max(0, Math.min(1, (e.phiRun - 1.02) / 1.1));
    const k = 1 - Math.exp(-dt * 10);
    this.sooty += (rich * (0.25 + 0.75 * e.fuel.soot) * (e.flame > 0.1 ? 1 : 0) - this.sooty) * k;
    this.flash *= Math.exp(-dt * 9);
    this.seed = (this.seed + 7.31) % 97;

    const q = Math.max(0, v.q);
    const qn = (1 - Math.exp(-q / 2600)) * v.flame;
    c.uQ.value = qn;
    c.uJet.value = v.jet;
    c.uT.value = Math.max(0, Math.min(1, (v.T - 700) / 1100)) * (e.failed ? 0 : 1);
    c.uFront.value = v.front;
    c.uStrat.value = v.strat;
    c.uSooty.value = this.sooty;
    c.uBoost.value = Math.min(1, e.boost * 90) * v.flame;
    c.uTime.value = visTime;
    c.uSeed.value = p.uSeed.value = this.seed;

    let uMax = 0;
    let fuelOut = 0;
    for (let i = 0; i < HIST; i++) {
      if (v.hist[i * 4] > uMax) uMax = v.hist[i * 4];
      fuelOut += v.hist[i * 4 + 1];
    }
    fuelOut /= HIST;
    (this.histTex.image.data as Float32Array).set(v.hist);
    this.histTex.needsUpdate = true;
    this.uS += (uMax - this.uS) * (uMax > this.uS ? 1 : k);
    const flowK = Math.min(1.6, (this.uS / 60) * Math.sqrt(p.uD.value / 0.16));
    this.lenS += (flowK * (0.5 + 0.6 * Math.min(1, fuelOut * 30)) - this.lenS) * k;
    p.uU.value = e.failed ? 0 : this.uS;
    p.uRich.value = this.sooty;
    p.uLen.value = this.lenS;
    p.uOut.value += (Math.min(1, fuelOut * 28) - p.uOut.value) * k;
    p.uNpr.value = v.npr;
    p.uFlash.value = this.flash;
    p.uBoost.value = c.uBoost.value;
    p.uTime.value = visTime;

    this.chamber.visible = !e.failed && (qn > 0.002 || c.uT.value > 0.01);
    this.plume.visible = !e.failed && this.uS > 0.6 && e.T > 420;
    this.chamber.updateWorldMatrix(true, false);
    c.uCam.value.copy(cam);
    this.chamber.worldToLocal(c.uCam.value);
    p.uCam.value.copy(cam);
    this.plume.updateWorldMatrix(true, false);
    this.plume.worldToLocal(p.uCam.value);

    this.chamberGlow = qn * (0.6 + this.sooty) + c.uBoost.value;
    this.plumeGlow = (this.plume.visible ? 1 : 0) * (this.lenS * (0.18 + this.sooty * 1.1) + p.uBoost.value * 0.8 + this.flash * 1.1);
  }

  dispose() {
    for (const m of [this.chamber, this.plume]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.histTex.dispose();
  }
}
