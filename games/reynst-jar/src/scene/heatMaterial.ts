import * as THREE from "three";
import { WALL_NODES } from "../sim/engine";

/** Общие для всей банки поля состояния: температура по высоте, сажа, трещины, разрез. */
export interface HeatUniforms {
  uHeat: { value: THREE.DataTexture };
  uLid: { value: THREE.Vector2 };
  uH: { value: number };
  uSoot: { value: number };
  uCrack: { value: number };
  uCut: { value: number };
  uMelt: { value: number };
  uHoleR: { value: number };
  uNoise: { value: THREE.Data3DTexture };
  uLabel: { value: THREE.Texture };
}

export function makeHeatUniforms(noise: THREE.Data3DTexture, label: THREE.Texture): HeatUniforms {
  const tex = new THREE.DataTexture(new Float32Array(WALL_NODES * 4), WALL_NODES, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return {
    uHeat: { value: tex },
    uLid: { value: new THREE.Vector2(293, 293) },
    uH: { value: 1 },
    uSoot: { value: 0 },
    uCrack: { value: 0 },
    uCut: { value: 0 },
    uMelt: { value: 0 },
    uHoleR: { value: 0.07 },
    uNoise: { value: noise },
    uLabel: { value: label },
  };
}

const COMMON = /* glsl */ `
varying vec3 vLoc;
uniform sampler2D uHeat; uniform vec2 uLid; uniform float uH, uSoot, uCrack, uCut, uMelt, uHoleR;
uniform sampler3D uNoise; uniform sampler2D uLabel;
vec2 heatAt(float h){
  float x = clamp(h,0.,1.)*float(${WALL_NODES - 1});
  int i = int(min(floor(x), float(${WALL_NODES - 2})));
  return mix(texelFetch(uHeat, ivec2(i,0),0).rg, texelFetch(uHeat, ivec2(i+1,0),0).rg, x-float(i));
}
// цвета побежалости: толщина оксидной плёнки зависит от наибольшей достигнутой температуры
vec3 temper(float T){
  vec3 c = vec3(1.);
  c = mix(c, vec3(1.0,.80,.42), smoothstep(465.,505.,T));
  c = mix(c, vec3(.74,.42,.17), smoothstep(505.,540.,T));
  c = mix(c, vec3(.46,.17,.40), smoothstep(540.,562.,T));
  c = mix(c, vec3(.16,.24,.70), smoothstep(562.,592.,T));
  c = mix(c, vec3(.42,.62,.74), smoothstep(592.,640.,T));
  c = mix(c, vec3(.40,.39,.38), smoothstep(640.,720.,T));
  c = mix(c, vec3(.17,.14,.125), smoothstep(720.,900.,T));
  return c;
}
vec3 glowAt(float T){
  float k = max(0., (T-760.)/520.);
  return vec3(1., .16+.42*k, .02+.22*k*k) * k*k*3.2;
}
vec2 hash2(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
// расстояние до границы ячейки Вороного на развёртке цилиндра
float crackLine(vec2 p, float wrap){
  vec2 n = floor(p), f = fract(p); float d1=8., d2=8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g = vec2(float(i),float(j)); vec2 c = n+g; c.x = mod(c.x, wrap);
    vec2 r = g + hash2(c) - f; float d = dot(r,r);
    if(d<d1){ d2=d1; d1=d; } else if(d<d2) d2=d;
  }
  return sqrt(d2)-sqrt(d1);
}
`;

export type HeatRole = "lid" | "metal" | "paint" | "glass";

export function heatMaterial(params: THREE.MeshPhysicalMaterialParameters, role: HeatRole, u: HeatUniforms) {
  const m = new THREE.MeshPhysicalMaterial(params);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLoc;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLoc = position;");
    const pick =
      role === "lid"
        ? "float rr = length(vLoc.xz); vec2 hT = mix(uLid, uLid*1.12+vec2(12.), exp(-(rr-uHoleR)*5.));"
        : "vec2 hT = heatAt(vLoc.y/uH);";
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\n" + COMMON)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        vec3 q3 = vec3(vLoc.x, vLoc.y, vLoc.z);
        vec2 nz = texture(uNoise, q3*.55).rg;
        vec2 nf = texture(uNoise, q3*2.3).rg;
        float ang = atan(vLoc.x, vLoc.z);
        float hh = vLoc.y/uH;
        ${role !== "lid" ? "if(uCut > .5 && abs(ang - .62) < .72 && hh > .04) discard;" : ""}
        ${pick}
        float Tm = hT.y * (1. + (nz.x-.5)*.11 + (nf.x-.5)*.035);
        float Tn = hT.x * (1. + (nz.y-.5)*.05);
        float sootA = smoothstep(.15, 1., uSoot*1.5*(.35+${role === "lid" ? "1.0*exp(-(length(vLoc.xz)-uHoleR)*6.)+.4" : "smoothstep(.15,.95,hh)"}) + (nz.x-.5)*.7*min(1.,uSoot*3.));
        sootA = clamp(sootA, 0., ${role === "glass" ? ".9" : ".94"});
        float bare = 1.;
        ${
          role === "paint"
            ? `
        vec2 luv = vec2(fract(ang/6.2831853+.5+.25), clamp((hh-.06)/.82,0.,1.));
        vec3 paint = texture2D(uLabel, luv).rgb;
        bool zone = hh > .055 && hh < .885;
        float burn = smoothstep(495., 610., Tm);
        bare = zone ? smoothstep(.55,.8, burn + (nf.y-.5)*.5) : 1.;
        paint *= mix(vec3(1.), vec3(.16,.10,.06), smoothstep(.12,.55,burn));
        `
            : ""
        }
        ${role === "metal" || role === "lid" ? "diffuseColor.rgb *= temper(Tm);" : ""}
        ${
          // оксид алюминия бесцветен: вместо побежалости металл тускнеет и покрывается нагаром от краски
          role === "paint" ? "diffuseColor.rgb *= mix(vec3(1.), vec3(.62,.60,.57), smoothstep(560.,820.,Tm)); diffuseColor.rgb *= mix(vec3(1.), vec3(.34,.27,.21), smoothstep(.45,.8,nf.x)*(1.-smoothstep(640.,860.,Tm)));" : ""
        }
        ${role === "paint" ? "diffuseColor.rgb = mix(paint, diffuseColor.rgb, bare);" : ""}
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.018,.015,.013), sootA);
        float oxid = smoothstep(560., 900., Tm);
        ${
          role === "glass"
            ? `
        float crack = 0.;
        if(uCrack > .02){
          vec2 cp = vec2((ang/6.2831853+.5)*9., hh*5.);
          float e = crackLine(cp + (nz-.5)*.5, 9.);
          float reach = 1.-smoothstep(uCrack*1.25-.25, uCrack*1.25, distance(vec2(ang/3.1416, hh), vec2(.18,.72))+(nz.y-.5)*.3);
          crack = (1.-smoothstep(.0,.035,e))*reach;
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92,.97,1.), crack*.8);
        `
            : role === "lid"
              ? ""
              : `
        if(uMelt > .01){
          float dm = distance(vec3(vLoc.x, vLoc.y, vLoc.z), vec3(.0, uH*.7, length(vLoc.xz)));
          float edge = dm + (nz.x-.5)*.5 + (nf.y-.5)*.14 - uMelt*.4;
          if(edge < 0.) discard;
          diffuseColor.rgb = mix(vec3(.05,.04,.035), diffuseColor.rgb, smoothstep(0.,.1,edge));
        }`
        }
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        ${role === "paint" ? "roughnessFactor = mix(.34, roughnessFactor, bare);" : ""}
        roughnessFactor = mix(roughnessFactor + oxid*.22, .96, sootA);
        ${role === "glass" ? "roughnessFactor = mix(roughnessFactor, .5, crack);" : ""}
        roughnessFactor = clamp(roughnessFactor, ${role === "glass" ? ".004" : ".03"}, 1.);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        ${role === "paint" ? "metalnessFactor *= bare;" : ""}
        metalnessFactor *= (1.-sootA)*(1.-oxid*.35);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += glowAt(Tn)*${role === "paint" ? ".12" : "1."};`,
      );
    // точечные источники внутри факела не должны выжигать белые пятна на глянце
    s.fragmentShader = s.fragmentShader.replace(
      "#include <aomap_fragment>",
      `#include <aomap_fragment>
      reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(${role === "glass" ? ".45" : "1.6"}));`,
    );
    if (role === "glass") {
      s.fragmentShader = s.fragmentShader.replace(
        "#include <transmission_fragment>",
        THREE.ShaderChunk.transmission_fragment
          .replace("material.transmission = transmission;", "material.transmission = transmission * (1.-sootA) * (1.-crack*.75);")
          // three поднимает шероховатость минимум до 0.05: для прозрачного стекла это уже матовость
          .replace("material.roughness,", "max(roughnessFactor*.35, sootA*.4),"),
      );
    }
  };
  m.customProgramCacheKey = () => "heat-" + role;
  return m;
}
