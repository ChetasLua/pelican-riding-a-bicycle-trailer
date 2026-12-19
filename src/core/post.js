// Print stage: bloom from mips (silverscreen's optics), film shoulder, grade, letterbox, grain, overlays.
import * as THREE from 'three'

export function makePost(renderer) {
  const scene = new THREE.Scene(), cam = new THREE.Camera()
  const u = {
    source: { value: null },
    overlay: { value: null },
    size: { value: new THREE.Vector2(1, 1) },
    time: { value: 0 },
    exposure: { value: 1 },
    lift: { value: new THREE.Vector3(0, 0, 0) },
    gain: { value: new THREE.Vector3(1, 1, 1) },
    sat: { value: 1 },
    bars: { value: 0.12 },       // letterbox height fraction per side (2.39:1 ~ 0.128)
    fade: { value: 0 },          // 0 = picture, 1 = black
    flash: { value: 0 },         // additive white
    grain: { value: 0.035 },
    vignette: { value: 0.28 },
    aberr: { value: 0.0012 },
    glitch: { value: 0 },
    shake: { value: new THREE.Vector2() },
    bloom: { value: 1 },
  }
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    depthTest: false, depthWrite: false,
    uniforms: u,
    vertexShader: 'in vec3 position;out vec2 st;void main(){st=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `precision highp float;
uniform sampler2D source, overlay; uniform vec2 size, shake; uniform float time, exposure, sat, bars, fade, flash, grain, vignette, aberr, glitch, bloom;
uniform vec3 lift, gain; in vec2 st; out vec4 outColor;
float h12(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 glow(vec2 c,float s){vec2 dx=exp2(s)*.48/size;
 return .25*(textureLod(source,c+dx,s).rgb+textureLod(source,c-dx,s).rgb+textureLod(source,c+vec2(dx.x,-dx.y),s).rgb+textureLod(source,c+vec2(-dx.x,dx.y),s).rgb);}
void main(){
 vec2 c=st+shake;
 if(glitch>0.){float band=floor(c.y*38.+floor(time*24.)*7.);float g=step(1.-glitch*.6,h12(vec2(band,floor(time*24.))));c.x+=g*(h12(vec2(band,3.))-.5)*.08*glitch;}
 vec2 d=c-.5; float r2=dot(d,d);
 vec3 raw=vec3(textureLod(source,c-d*aberr*r2*8.,0.).r,textureLod(source,c,0.).g,textureLod(source,c+d*aberr*r2*8.,0.).b)*exposure;
 float lod=max(1.,log2(size.y/260.));
 vec3 tight=glow(c,lod)*exposure,wide=glow(c,lod+2.6)*exposure,veil=glow(c,lod+4.2)*exposure;
 vec3 v=raw*(1.-.049*bloom)+bloom*(.035*tight+.011*wide+.003*veil);
 v+=bloom*(.105*max(tight-.37,0.)+.16*max(wide-.24,0.)+.062*max(veil-.24,0.));
 v=v/(1.+.18*max(v-1.,0.));            // soft highlight roll-off before the print curve
 v=sqrt(max(v,vec3(0.)));
 v+=.044*(v-sqrt(max(tight,vec3(0.))));
 v=mix(v,v*v*(3.-2.*v),.123);
 float l=dot(v,vec3(.2126,.7152,.0722));
 v=mix(vec3(l),v,sat);
 v=lift+v*(gain-lift);
 v*=1.-vignette*smoothstep(.12,.75,r2*1.6);
 vec4 o=texture(overlay,vec2(st.x,1.-st.y));
 v=mix(v,o.rgb,o.a);
 v+=flash;
 v*=1.-fade;
 v+=grain*(h12(st*size+fract(time*13.7)*vec2(97.,131.))-.5)*(1.-.5*l);
 if(st.y<bars||st.y>1.-bars)v=vec3(0.);
 outColor=vec4(clamp(v,0.,1.),1.);
}`,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
  quad.frustumCulled = false
  scene.add(quad)
  return {
    u,
    render(srcTex, w, h) {
      u.source.value = srcTex
      u.size.value.set(w, h)
      renderer.setRenderTarget(null)
      renderer.render(scene, cam)
    },
  }
}
