import * as THREE from "three";

let low = 285;
let span = 80;

/** gradient: температура берётся по атрибуту aHeat — от холодного края к горячей середине. */
function make(gradient: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 300 }, uAmb: { value: 293 }, uLow: { value: 285 }, uSpan: { value: 80 }, uEmis: { value: 1 } },
    defines: gradient ? { GRADIENT: 1 } : {},
    vertexShader: /* glsl */ `
      #include <common>
      #ifdef GRADIENT
      attribute float aHeat;
      #endif
      varying vec3 vN;
      varying vec3 vView;
      varying float vHeat;
      void main() {
        vHeat = 1.0;
        #ifdef GRADIENT
        vHeat = aHeat;
        #endif
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        vN = normalize(transformedNormal);
        #include <begin_vertex>
        #include <project_vertex>
        vView = -mvPosition.xyz;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT, uAmb, uLow, uSpan, uEmis;
      varying vec3 vN;
      varying vec3 vView;
      varying float vHeat;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float T = uAmb + (uT - uAmb) * vHeat;
        float level = clamp(pow(max(0.0, T - uLow) / uSpan, 0.62), 0.0, 1.0);
        float v = level * uEmis * (0.55 + 0.45 * facing) + facing * 0.035;
        gl_FragColor = vec4(vec3(v), 1.0);
      }`,
    side: THREE.DoubleSide,
  });
}
const plain = make(false);
const gradient = make(true);

type Temp = () => number;

export class Thermal {
  private swapped: THREE.Mesh[] = [];
  private hidden: THREE.Object3D[] = [];
  active = false;

  /** Автоматический диапазон, как у настоящей камеры. */
  range(ambient: number, hottest: number) {
    low = ambient - 9;
    span += (Math.max(75, hottest - low) - span) * 0.08;
  }

  apply(scene: THREE.Scene, ambient: number) {
    this.active = true;
    scene.traverse((o) => {
      if (o instanceof THREE.Points) {
        if (o.visible) {
          o.visible = false;
          this.hidden.push(o);
        }
        return;
      }
      if (!(o instanceof THREE.Mesh) || o.userData.flame || o.userData.thermal) return;
      const orig = o.material as THREE.MeshStandardMaterial;
      const basic = (orig as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      if (orig && !Array.isArray(orig) && orig.transparent && !orig.depthWrite && (basic || orig.alphaMap)) {
        if (o.visible) {
          o.visible = false;
          this.hidden.push(o);
        }
        return;
      }
      const hot = o.userData.hot as Temp | undefined;
      let n: THREE.Object3D | null = o;
      while (n && !n.userData.temp) n = n.parent;
      const temp = hot ?? (n?.userData.temp as Temp | undefined) ?? null;
      const emis = !Array.isArray(orig) && orig.metalness > 0.7 ? 0.74 : 1;
      // неподвижные предметы различаются на пару градусов
      const jitter = ((o.id * 37) % 11) - 5;
      o.userData.thermal = orig;
      const mat = hot && o.geometry.getAttribute("aHeat") ? gradient : plain;
      o.material = mat;
      o.onBeforeRender = () => {
        const u = mat.uniforms;
        u.uT.value = temp ? temp() : ambient + jitter * 1.1;
        u.uAmb.value = ambient;
        u.uLow.value = low;
        u.uSpan.value = span;
        u.uEmis.value = temp ? Math.max(0.9, emis) : emis;
        mat.uniformsNeedUpdate = true;
      };
      this.swapped.push(o);
    });
  }

  restore() {
    if (!this.active) return;
    for (const m of this.swapped) {
      if (m.userData.thermal) m.material = m.userData.thermal;
      delete m.userData.thermal;
      m.onBeforeRender = () => {};
    }
    for (const o of this.hidden) o.visible = true;
    this.swapped = [];
    this.hidden = [];
    this.active = false;
  }
}
