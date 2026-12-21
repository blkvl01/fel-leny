// Minden látvány itt készül: kőtextúrák, fény-láthatóság, sugárkövetett falak és lény.
export const VS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const HEAD = `#version 300 es
precision highp float;precision highp sampler2D;
`;

// Véletlen számok táblája. Az árnyalóban számolva sokáig fordult és minden képpontnál újra lefutott.
export function hashTable(n = 512) {
  const d = new Float32Array(n * n), mul = Math.imul;
  for (let y = 0, k = 0; y < n; y++) {
    const b = mul(y + 4096, 1013904223) + 668265263 | 0;
    for (let x = 0; x < n; x++) {
      let h = (mul(x + 4096, 1664525) + 374761393) ^ (b >>> 7);
      h = mul(mul(h, h ^ (h >>> 15)), 2246822519) + mul(b, 3266489917) | 0;
      h ^= h >>> 13;
      h = mul(h, 1274126177);
      d[k++] = ((h ^ (h >>> 16)) & 0xffffff) / 16777216;
    }
  }
  return d;
}

const NOISE = `
uniform sampler2D uHa;
float h1(ivec2 p){return texelFetch(uHa,p&511,0).r;}
vec2 h2(ivec2 p){return vec2(h1(p),h1(p+ivec2(71,113)));}
ivec2 wr(ivec2 p,int n){return ivec2((p.x%n+n)%n,(p.y%n+n)%n);}
float vn(vec2 p,int n){ivec2 a=wr(ivec2(floor(p)),n),b=a+1;if(b.x==n)b.x=0;if(b.y==n)b.y=0;vec2 f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(h1(a),h1(ivec2(b.x,a.y)),f.x),mix(h1(ivec2(a.x,b.y)),h1(b),f.x),f.y);}
float vs(vec2 p,ivec2 n){ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.-2.*f);
#define W(a) h1(ivec2(((a).x%n.x+n.x)%n.x,((a).y%n.y+n.y)%n.y))
 return mix(mix(W(i),W(i+ivec2(1,0)),f.x),mix(W(i+ivec2(0,1)),W(i+ivec2(1,1)),f.x),f.y);}
float fbm(vec2 u,int n){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*vn(u*float(n),n);n*=2;a*=.5;}return s;}
`;

const STONE = `
// Voronoi: x = távolság a kő szélétől, yz = a kő azonosítója
vec3 vor(vec2 u,int n){vec2 p=u*float(n);ivec2 ip=ivec2(floor(p));vec2 fp=fract(p);vec2 mr=vec2(0);float md=9.;ivec2 mb=ivec2(0);
 for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){ivec2 b=ivec2(i,j);vec2 r=vec2(b)+.12+.76*h2(wr(ip+b,n))-fp;float d=dot(r,r);if(d<md){md=d;mr=r;mb=b;}}
 float e=9.;for(int j=-2;j<3;j++)for(int i=-2;i<3;i++){ivec2 b=mb+ivec2(i,j);vec2 r=vec2(b)+.12+.76*h2(wr(ip+b,n))-fp;if(dot(mr-r,mr-r)>1e-4)e=min(e,dot(.5*(mr+r),normalize(r-mr)));}
 return vec3(e,h2(wr(ip+mb,n)));}
float crack(vec2 u,int n){float w=fbm(u+.31,n);float a=abs(vn((u+w*.08)*float(n)+3.7,n)-.5);return smoothstep(.018,.0,a);}
// x = magasság, a többi a minta, amelyet a textúrázó menet újra felhasznál
vec4 hFloor(vec2 u){
 vec2 w=u+.022*(vec2(fbm(u,5),fbm(u+.43,5))-.5);
 vec3 v=vor(w,5);
 float stone=smoothstep(.0,.13,v.x);
 float tilt=(v.y-.5)*.22;
 float g=fbm(u+v.yz,8);
 return vec4(clamp(.12+stone*(.52+tilt)+(g-.5)*.32*stone+(fbm(u,32)-.5)*.12-crack(u+v.y,6)*.16*stone,0.,1.),v);}
vec4 hWall(vec2 u){
 float w=fbm(u,4);
 float y=u.y+.05*(w-.5);
 float l=uKind==2?fbm(u+.11,7)*.9+.05:vs(vec2(u.x*3.,y*22.),ivec2(3,22)),k=crack(u,5);
 float strata=uKind==2?l:smoothstep(.3,.62,l);
 float pit=smoothstep(.64,.78,fbm(u+.2,10));
 return vec4(clamp(.35+.24*strata+(w-.5)*.55+(fbm(u+.7,24)-.5)*.3-pit*.3-k*.2,0.,1.),l,k,0.);}
`;

// A kő magassága; ebből számol normált a következő menet.
export const FS_HEIGHT = HEAD + NOISE + `uniform vec2 uRes;uniform int uKind;out vec4 o;` + STONE + `
void main(){vec2 u=gl_FragCoord.xy/uRes;o=uKind==0?hFloor(u):hWall(u);}`;

// Csempézhető kőtextúrák: rgb+magasság és normál+érdesség+nedvesség.
export const FS_TEX = HEAD + NOISE + `
uniform vec2 uRes;uniform int uKind;uniform sampler2D uHt;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){
 vec2 u=gl_FragCoord.xy/uRes;vec4 ht=texelFetch(uHt,ivec2(gl_FragCoord.xy),0);float h=ht.x;vec2 e=vec2(1./uRes.x,0.);
 float s=uKind==0?.075:.06;
 vec2 n=clamp(-vec2(texture(uHt,u+e.xy).r-h,texture(uHt,u+e.yx).r-h)*uRes.x*s,-1.5,1.5)/1.5;
 vec3 c;float rough,wet=0.;
 if(uKind==0){
  vec3 v=ht.yzw;
  float st=smoothstep(.0,.12,v.x);
  vec3 a=mix(vec3(.066,.100,.112),vec3(.158,.178,.180),v.y);
  a=mix(a,vec3(.20,.165,.125),smoothstep(.72,1.,v.z)*.75);
  a*=.62+.8*fbm(u+v.yz,14);
  a+=.05*smoothstep(.62,.8,fbm(u+.6,40));
  float moss=smoothstep(.47,.64,fbm(u+.15,6)+.22*(1.-st));
  c=mix(vec3(.028,.036,.034),a,st);
  c=mix(c,vec3(.034,.058,.066)*(.5+fbm(u,60)),moss*.75);
  rough=mix(.62,.9,fbm(u,20))+moss*.1;
  float low=smoothstep(.50,.36,fbm(u+.77,3)+.30*(h-.5));
  wet=low;c*=1.-.45*wet;rough=mix(rough,.15,wet);n*=1.-.86*wet;
 }else{
  float l=ht.y;
  c=mix(vec3(.30,.265,.215),vec3(.56,.51,.43),smoothstep(.2,.75,l));
  c=mix(c,vec3(.17,.225,.235),smoothstep(.5,.68,fbm(u+.35,5))*.7);
  c*=.45+1.0*fbm(u+.9,16);
  c*=1.-.6*ht.z;
  c*=.6+.6*smoothstep(.1,.6,h);
  rough=.55+.4*fbm(u,18);
 }
 o0=vec4(sqrt(c),h);o1=vec4(n*.5+.5,rough,wet);
}`;

const FIELD_FN = `
uniform vec4 uR;uniform sampler2D uF;
vec4 F(vec2 p){return textureLod(uF,(p-uR.xy)/uR.zw,0.);}
`;

// 1. menet: falak és tüskék távolságmezeje a látható területre.
export const FS_FIELD = HEAD + `
uniform vec4 uR;uniform vec2 uRes;uniform sampler2D uMaze;uniform vec4 uMazeR;uniform float uVoid;uniform float uTime;
uniform vec4 uHz[8];uniform int uNH;uniform vec4 uIs[3];
out vec4 o;
void main(){
 vec2 p=uR.xy+gl_FragCoord.xy/uRes*uR.zw;
 float w;
 if(uVoid>.5){w=-9.;
  for(int i=0;i<3;i++){vec2 d=p-uIs[i].xy;float a=atan(d.y,d.x),r=uIs[i].z;if(r<=0.)continue;
   r+=.055*sin(a*3.+uIs[i].w)+.03*sin(a*7.-uIs[i].w*2.)+.013*sin(a*17.+1.);w=max(w,r-length(d));}
 }else{
  vec2 u=(p-uMazeR.xy)/uMazeR.zw;w=texture(uMaze,u).r;
  vec2 q=max(-u,u-1.)*uMazeR.zw;w-=max(0.,max(q.x,q.y));
 }
 float h=9.;
 for(int i=0;i<uNH;i++){vec2 d=p-uHz[i].xy;float a=atan(d.y,d.x)+uHz[i].w,r=uHz[i].z;
  float s=abs(fract(a*9./6.28318)-.5)*2.;h=min(h,length(d)-r*(.56+.70*s*s*s));}
 o=vec4(w,h,0.,1.);
}`;

// 2. menet: melyik pontot melyik fény látja (lágy árnyék), és a holdfény árnyéka.
export const FS_VIS = HEAD + FIELD_FN + `
uniform vec2 uRes;uniform vec4 uLP[3];uniform float uVoid;uniform vec4 uOc[5];uniform float uTime;
out vec4 o;
float occ(vec2 p,vec2 l,int from){
 float v=1.;vec2 d=l-p;float L=dot(d,d);
 for(int i=from;i<5;i++){if(uOc[i].z<=0.)continue;vec2 c=uOc[i].xy-p;float t=clamp(dot(c,d)/L,0.,1.);
  float q=length(c-d*t),r=uOc[i].z;float s=t*sqrt(L);
  v*=mix(1.,smoothstep(r*.55-s*.12,r*1.02+s*.22,q),smoothstep(.0,.12,t)*smoothstep(1.,.86,t));}
 return v;}
float vis(vec2 p,vec2 l){
 vec2 d=l-p;float L=length(d);d/=L;float t=.05,r=1.;
 for(int i=0;i<22;i++){if(t>L-.06)break;vec4 f=F(p+d*t);float h=min(f.r,f.g+.03);
  r=min(r,.5+.5*h/(.012+.075*t));if(r<.0)break;t+=clamp(h,.035,.6);}
 r=clamp(r,0.,1.);return r*r*(3.-2.*r);}
void main(){
 vec2 p=uR.xy+gl_FragCoord.xy/uRes*uR.zw;
 vec4 f=F(p);
 vec2 g=vec2(F(p+vec2(.04,0)).r-F(p-vec2(.04,0)).r,F(p+vec2(0,.04)).r-F(p-vec2(0,.04)).r);
 if(uVoid<.5&&f.r<.06)p+=normalize(g+1e-5)*(.06-f.r);       // a fal oldala az előtte lévő pont fényét kapja
 vec3 v=vec3(1.);
 for(int i=0;i<3;i++){if(uLP[i].w<=0.){v[i]=0.;continue;}
  float a=uVoid>.5?1.:(length(uLP[i].xy-p)>8.5?0.:vis(p,uLP[i].xy));
  if(a>.01)a*=occ(p,uLP[i].xy,0);v[i]=a;}
 float m=1.;
 if(uVoid<.5){vec2 d=normalize(vec2(-.62,.78));float t=.04;
  for(int i=0;i<12;i++){float h=F(p+d*t).r;m=min(m,.5+.5*h/(.02+.16*t));t+=clamp(h,.05,.3);if(t>.95||m<0.)break;}
  m=smoothstep(0.,1.,clamp(m,0.,1.));}
 o=vec4(v,m);
}`;

// 3. menet: a kép.
export const FS_MAIN = HEAD + FIELD_FN + `
uniform vec2 uRes;uniform vec3 uCam;uniform vec3 uCamT;uniform vec2 uHalf;uniform float uTime;uniform float uDist;
uniform sampler2D uV,uFa,uFn,uWa,uWn,uTa,uTn;
uniform vec4 uLP[3];uniform vec3 uLC[3];
uniform float uVoid,uBlind,uDark,uSight,uFog,uH,uAmb;uniform vec2 uHd;
uniform vec4 uB[8];uniform int uNB;uniform vec4 uLa[22];uniform vec4 uLb[22];uniform int uNL;uniform vec4 uE[8];uniform int uNE;
uniform vec4 uBound;uniform vec4 uLure;uniform vec3 uLook;uniform float uPulse,uHurt,uBlink;
uniform vec4 uG[3];uniform int uNG;uniform vec4 uSl[2];uniform vec4 uSw[2];uniform int uNS;
uniform vec4 uHz[8];uniform int uNH;uniform vec4 uWarm;
out vec4 o;
const float RD=.10;
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec4 V(vec2 p){return textureLod(uV,(p-uR.xy)/uR.zw,0.);}
float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}

float nz(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float mist(vec2 p){return nz(p)*.55+nz(p*2.1+7.)*.3+nz(p*4.3+3.)*.15;}
// --- a lény ---
float caps(vec3 p,vec4 a,vec4 b){vec3 d=b.xyz-a.xyz,q=p-a.xyz;float h=clamp(dot(q,d)/dot(d,d),0.,1.);return length(q-d*h)-mix(a.w,b.w,h);}
float body(vec3 p){float d=9.;
 for(int i=0;i<uNB;i++)d=smin(d,length(p-uB[i].xyz)-uB[i].w,.16);
 for(int i=0;i<uNL;i++)d=smin(d,caps(p,uLa[i],uLb[i]),.055);
 return d;}
float eyes(vec3 p,out int k){float d=9.;k=0;for(int i=0;i<uNE;i++){float e=length(p-uE[i].xyz)-uE[i].w;if(e<d){d=e;k=i;}}return d;}

float ggx(vec3 n,vec3 v,vec3 l,float r){vec3 h=normalize(v+l);float a=r*r,nh=max(dot(n,h),0.),nl=max(dot(n,l),0.),nv=max(dot(n,v),.02);
 float d=nh*nh*(a*a-1.)+1.;float D=a*a/(3.1416*d*d);float k=(r+1.)*(r+1.)*.125;
 float G=1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.);float f=.04+.96*pow(1.-max(dot(h,v),0.),5.);return D*G*f*nl;}
float att(float d,float R){float x=clamp(1.-pow(d/R,4.),0.,1.);return x*x/(.18+d*d);}

vec3 light(vec3 p,vec3 n,vec3 v,vec3 alb,float rough,vec4 vis,float wrap){
 vec3 c=vec3(0);
 for(int i=0;i<3;i++){if(uLP[i].w<=0.)continue;vec3 l=uLP[i].xyz-p;float d=length(l);l/=d;
  float a=att(d,uLP[i].w)*vis[i];if(a<.0005)continue;
  float nl=max((dot(n,l)+wrap)/(1.+wrap),0.);
  c+=uLC[i]*a*(alb*nl+min(ggx(n,v,l,rough),2.6));}
 vec3 m=normalize(vec3(-.62,.78,1.05));
 c+=vec3(.20,.33,.36)*uAmb*vis.a*(alb*max(dot(n,m),0.)*1.5+.5*min(ggx(n,v,m,max(rough,.34)),1.2));
 return c;}
vec3 amb(vec3 n){return mix(vec3(.045,.040,.030),vec3(.10,.165,.175),n.z*.5+.5)*uAmb;}

vec3 triN(vec3 n,vec3 p,float s,out vec3 alb,out float rough,out float h){
 vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;
 vec4 ax=texture(uWa,p.yz*s),ay=texture(uWa,p.xz*s),az=texture(uTa,p.xy*s*.8);
 vec4 nx=texture(uWn,p.yz*s),ny=texture(uWn,p.xz*s),nz=texture(uTn,p.xy*s*.8);
 vec4 a=ax*w.x+ay*w.y+az*w.z;alb=a.rgb*a.rgb;h=a.a;rough=nx.z*w.x+ny.z*w.y+nz.z*w.z;
 vec3 t=vec3(0,nx.xy*2.-1.)*w.x+vec3(ny.x*2.-1.,0,ny.y*2.-1.)*w.y+vec3(nz.xy*2.-1.,0)*w.z;
 return normalize(n+t*1.25);}

vec3 gateGlow(vec2 q,float on){ // zöld örvény a kapuban
 float r=length(q),a=atan(q.y,q.x);
 float ring=smoothstep(.05,.0,abs(r-.52+.012*sin(a*6.+uTime)))*1.1;
 float sw=.5+.5*sin(a*3.+r*16.-uTime*2.4);float inr=smoothstep(.55,.05,r);
 return vec3(.16,1.,.56)*(ring*1.6+inr*inr*(.35+1.1*sw*sw))*on;}

void main(){
 vec2 uv=(gl_FragCoord.xy/uRes*2.-1.);
 vec3 fw=normalize(uCamT-uCam),rt=vec3(1,0,0),up=cross(rt,fw);
 vec3 rd=normalize(fw*uDist+rt*uv.x*uHalf.x+up*uv.y*uHalf.y);
 vec3 ro=uCam;float dith=hash(gl_FragCoord.xy+fract(uTime)*61.);
 float fl=uVoid>.5?-5.:0.;
 float top=uVoid>.5?1.:uH+.02;
 float t=(top-ro.z)/rd.z,tf=(fl-ro.z)/rd.z;
 float mat=0.;vec3 p=ro+rd*t;
 for(int i=0;i<48;i++){
  p=ro+rd*t;if(t>=tf)break;
  vec4 f=F(p.xy);
  float w=uVoid>.5?-f.r+p.z*.09:f.r;                          // a szigetek lefelé keskenyednek
  vec2 q=vec2(w+RD,p.z-(uH-RD));
  float dw=length(max(q,0.))+min(max(q.x,q.y),0.)-RD;
  float dh=uBlind>.5?9.:(f.g+max(p.z-fl*uVoid,0.)*.62)*.72;
  if(uVoid>.5)dh=(f.g+abs(p.z-.3)*.8)*.7;
  float d=min(dw,dh);
  if(d<.004){mat=dw<dh?1.:2.;break;}
  t+=max(d*.86,.008);
 }
 if(mat==0.){t=tf;p=ro+rd*t;}

 // alvók: lapított, páncélos félgömbök
 int si=-1;vec3 sn=vec3(0);
 if(uBlind<.5)for(int i=0;i<uNS;i++){vec3 sc=vec3(.80,1.16,1.30);vec3 c=vec3(uSl[i].xy,.05);float r=uSl[i].z,cs=cos(uSw[i].z),ss=sin(uSw[i].z);mat3 M=mat3(cs,-ss,0.,ss,cs,0.,0.,0.,1.);
  vec3 a=(M*(ro-c))*sc,b=(M*rd)*sc;float A=dot(b,b),B=dot(a,b),C=dot(a,a)-r*r,D=B*B-A*C;
  if(D>0.){float s=(-B-sqrt(D))/A;if(s<t){t=s;p=ro+rd*t;mat=3.;si=i;sn=normalize(((M*(p-c))*sc*sc)*M);}}}

 // lény
 {vec3 a=ro-uBound.xyz;float B=dot(a,rd),D=B*B-dot(a,a)+uBound.w*uBound.w;
  if(D>0.){float s=max(-B-sqrt(D),0.),e=min(-B+sqrt(D),t);
   for(int i=0;i<40;i++){if(s>e)break;vec3 q=ro+rd*s;int k;float ed=eyes(q,k),bd=body(q),d=min(ed,bd);
    if(d<.0025){t=s;p=q;mat=ed<bd?5.:4.;si=k;break;}s+=d*.88;}
   float ls=dot(uLure.xyz-ro,rd);vec3 lq=ro+rd*ls;if(length(lq-uLure.xyz)<uLure.w&&ls<t+.05){t=ls-uLure.w;p=ro+rd*t;mat=6.;}
  }}

 vec3 v=-rd,col=vec3(0);
 vec4 vis=V(p.xy);
 // Az anyagok csak leírják magukat, a fényt a végén egyszer számoljuk:
 // col = (fény*lm + szórt*am)*mu + add
 vec3 n=vec3(0,0,1),na=vec3(0),alb=vec3(0),mu=vec3(1),add=vec3(0);float rough=.5,wrap=0.,lm=1.,am=0.;vec4 vv=vis;bool lit=true;
 vec4 f=F(p.xy);
 vec3 cd=vec3(p.xy-uBound.xy,0.);
 if(mat==0.){
  if(uVoid>.5){ // mélység: távoli, lassan forgó köd
   lit=false;
   // három sziklaréteg egyre mélyebben, köztük szálló pára; lentről derengés
   vec2 dq=(ro+rd*((-9.-ro.z)/rd.z)).xy;
   col=vec3(.010,.050,.058)*(.35+1.5*pow(mist(dq*.22+vec2(uTime*.02,-uTime*.012)),2.));
   for(int i=2;i>=0;i--){float fi=float(i);vec2 q=(ro+rd*((-3.2-1.9*fi-ro.z)/rd.z)).xy;
    vec2 a=q*.62+fi*17.3;float s=nz(a)*.68+nz(a*2.7)*.22+nz(a*7.)*.10,s2=nz(a+vec2(-.05,.07))*.68+nz((a+vec2(-.05,.07))*2.7)*.22+nz(a*7.)*.10;
    float k=smoothstep(.585,.625+.02*fi,s),e=smoothstep(.70,.60,s)*k,far=exp(-fi*.85);
    vec3 g=textureLod(uFa,q*.21+fi*.31,1.5+fi).rgb;vec3 rock=g*g*vec3(.30,.44,.47)*(.30+5.*max(s-s2,0.))+vec3(.006,.022,.025)*e;
    col=mix(col,mix(vec3(.007,.032,.037),rock,far),k*.96);
    col=mix(col,vec3(.013,.060,.068),smoothstep(.42,.95,mist(q*.42+vec2(uTime*.035,fi*5.+uTime*.012)))*.55);}
  }else{
   vec4 a=texture(uFa,p.xy*.17),n4=texture(uFn,p.xy*.17);
   n=normalize(vec3((n4.xy*2.-1.)*1.5*1.1,1.));float wet=n4.w;
   vec3 rip=vec3(sin(p.x*9.+uTime*1.1)+sin(p.y*11.-uTime*.9),cos(p.y*8.+uTime)+cos(p.x*10.-uTime*1.2),0.)*.012*wet;
   n=normalize(n+rip);
   float ao=smoothstep(-.05,.55,f.r)*.72+.28;ao*=.55+.45*smoothstep(.1,.6,a.a);
   float ca=1.;for(int i=0;i<min(uNB,3);i++){float r=uB[i].w;ca*=mix(.35,1.,smoothstep(r*.3,r*1.7,length(p.xy-uB[i].xy)+max(uB[i].z-r,0.)));}
   for(int i=0;i<uNS;i++)if(uBlind<.5)ca*=mix(.25,1.,smoothstep(uSl[i].z*.8,uSl[i].z*1.6,length(p.xy-uSl[i].xy)));
   alb=a.rgb*a.rgb;rough=n4.z;na=n;am=ao*ca*1.4;mu=vec3(mix(1.,ca,.6));
   if(wet>.05){ // a pocsolyák visszatükrözik a falakat és a lámpást
    vec3 rr=reflect(rd,n);float s=.06,hit=0.;vec3 q=p;
    for(int i=0;i<9;i++){q=p+rr*s;float w=F(q.xy).r;if(q.z>uH)break;if(w<.02){hit=1.;break;}s+=max(w,.05);}
    vec3 rc=vec3(.05,.09,.10)*uAmb;
    if(hit>.5){vec3 wa=textureLod(uWa,vec2(q.x+q.y,q.z)*.33,2.).rgb;vec4 vq=V(q.xy);rc=vec3(0);
     for(int i=0;i<3;i++)if(uLP[i].w>0.)rc+=uLC[i]*att(length(uLP[i].xyz-q),uLP[i].w)*vq[i]*wa*wa*.7;}
    float fr=.05+.95*pow(1.-max(dot(n,v),0.),5.);add+=min(rc,vec3(.45))*(fr+.16)*wet*wet;
   }
   if(uBlind<.5){
    for(int i=0;i<uNG;i++)add+=gateGlow(p.xy-uG[i].xy,uG[i].z)*.9;
    float hg=max(f.g,0.);add+=alb*vec3(2.6,.16,.10)*exp(-hg*4.2)*1.6;
   }
  }
 }else if(mat==1.){
  float e=.03;vec2 g=vec2(F(p.xy+vec2(e,0)).r-F(p.xy-vec2(e,0)).r,F(p.xy+vec2(0,e)).r-F(p.xy-vec2(0,e)).r);
  if(uVoid>.5)g=-g;g=normalize(g+1e-5);
  float w=uVoid>.5?-f.r+p.z*.09:f.r;vec2 q=max(vec2(w+RD,p.z-(uH-RD)),0.);
  float tp=q.x>0.&&q.y>0.?q.y/max(length(q),1e-4):(q.y>0.?1.:0.);
  vec3 ng=normalize(vec3(g*sqrt(max(1.-tp*tp,0.)),tp+1e-3));
  float h;n=triN(ng,p,.36,alb,rough,h);
  if(uVoid>.5&&ng.z>.5){vec4 a=texture(uFa,p.xy*.3),b=texture(uFn,p.xy*.3);alb=a.rgb*a.rgb*1.15;rough=b.z;n=normalize(vec3(b.xy*2.-1.,1.));}
  float hh=uVoid>.5?exp(p.z*.9):.35+.65*smoothstep(0.,uH,p.z);
  float ao=hh*(.5+.5*h);
  if(uVoid>.5)vv.a=1.;else vv.a=mix(vis.a,1.,smoothstep(.5,1.,p.z/uH));
  wrap=.12;lm=.5+.5*hh;na=n;am=ao*1.25;
  if(uVoid>.5&&p.z<-.02){float k=exp(p.z*.62)*smoothstep(-5.,-3.2,p.z);mu=vec3(k);add=vec3(.007,.030,.031)*(1.-k);}
  // a perem világosabb: így egy pillantásból olvasható a fal
  if(uVoid<.5){
   mu=vec3(mix(.16,.62,smoothstep(-.8,-.02,f.r)*smoothstep(1.2,.2,ng.z))+.38*smoothstep(.9,.3,ng.z))*mix(.22,1.,smoothstep(-1.0,-.06,f.r));
   add=mu*alb*vec3(.10,.17,.17)*uAmb*smoothstep(.75,.35,abs(ng.z-.6))*.55;
   if(uBlind<.5)add+=alb*vec3(1.6,.09,.06)*exp(-max(f.g,0.)*3.6)*(1.-ng.z*.6);
  }
 }else if(mat==2.){ // tüske: üveges obszidián, belül izzó erekkel
  float e=.012;vec2 g=vec2(F(p.xy+vec2(e,0)).g-F(p.xy-vec2(e,0)).g,F(p.xy+vec2(0,e)).g-F(p.xy-vec2(0,e)).g)/(2.*e);
  vec3 ng=normalize(vec3(g,.62));alb=vec3(.030,.012,.014);rough=.18;
  vec4 tx=texture(uWa,p.xy*.9+p.z*.3);
  n=normalize(ng+(tx.rgb-.5)*.25);
  float fr=pow(1.-max(dot(ng,v),0.),2.);
  float vein=smoothstep(.40,.26,tx.a)*(.6+.4*sin(uTime*3.+p.x*4.));
  float zz=uVoid>.5?(p.z-.12)*.55:p.z;float core=smoothstep(.0,.3,zz);
  add=vec3(1.,.055,.045)*(vein*1.5+core*.95*(.75+.25*sin(uTime*2.6))+fr*.35)+vec3(1.,.35,.2)*smoothstep(.27,.40,zz)*.9;
 }else if(mat==3.){ // alvó
  vec2 q=p.xy-uSl[si].xy;float w=uSw[si].x,aw=uSw[si].y,an=uSw[si].z;
  float ca=cos(-an),sa=sin(-an);q=mat2(ca,sa,-sa,ca)*q;float R=uSl[si].z;q/=R;
  float ridge=q.x*2.9+.95*q.y*q.y+.12*sin(q.y*9.);float cell=fract(ridge),ed=smoothstep(.0,.10,cell)*smoothstep(1.,.93,cell);
  vec4 tx=texture(uWa,q*.42+.3);
  n=normalize(sn+vec3(ca,-sa,0.)*(cell-.35)*1.5+(texture(uWn,q*.42+.3).xyz-.5)*vec3(1,1,0)*.9);
  alb=mix(vec3(.030,.030,.036),vec3(.13,.11,.105),tx.a)*(.25+.75*ed);alb=mix(alb,vec3(.42,.36,.28),smoothstep(.72,.90,cell)*ed*(.5+.5*tx.a));
  rough=.36;wrap=.1;na=n;am=1.2;
  float seam=1.-ed;add=vec3(1.,.06,.04)*seam*(.10+w*1.3+aw*1.0);
  // szempár: alváskor csukott rés
  float op=mix(.045,.17,clamp(max(w*.75-.2,aw),0.,1.));
  vec2 ey=vec2(q.x-.86,abs(q.y)-.27);float lid=length(ey*vec2(1.,op>.1?1.:.75)*vec2(.13/op,1.))-.125;
  float eye=smoothstep(.03,-.02,lid);
  float pup=smoothstep(.035,.0,abs(ey.y)-.012)*aw;
  add=mix(add,vec3(1.,.13,.05)*(.25+w*1.1+aw*2.6)*(1.-.85*pup),eye);mu=vec3(1.-eye);
 }else if(mat==4.){ // bőr: áttetsző, belülről melegen dereng
  vec3 ng=vec3(0);for(int i=0;i<4;i++){vec3 e=.5773*(2.*vec3((((i+3)>>1)&1),((i>>1)&1),(i&1))-1.);ng+=e*body(p+e*.007);}ng=normalize(ng);
  // a minta a testtel együtt fordul; a repedezett lapok a bőr páncélja
  vec2 sd=vec2(-uHd.y,uHd.x);vec3 lp=p-uB[0].xyz;lp.xy=vec2(dot(lp.xy,uHd),dot(lp.xy,sd));
  vec3 nl=vec3(dot(ng.xy,uHd),dot(ng.xy,sd),ng.z),w3=nl*nl;w3/=w3.x+w3.y+w3.z;
  float Lo=max(0.,log2(uHalf.x/uRes.x*3400.));
  vec2 ua=lp.xy*1.7+.17,ub=lp.xz*1.7+.41,uc=lp.yz*1.7+.73;
  vec4 pl=textureLod(uFa,ua,Lo)*w3.z+textureLod(uFa,ub,Lo)*w3.y+textureLod(uFa,uc,Lo)*w3.x;
  vec2 na1=textureLod(uFn,ua,Lo).xy*2.-1.,nb1=textureLod(uFn,ub,Lo).xy*2.-1.,nc1=textureLod(uFn,uc,Lo).xy*2.-1.;
  vec3 bm=vec3(na1,0.)*w3.z+vec3(nb1.x,0.,nb1.y)*w3.y+vec3(0.,nc1)*w3.x;
  vec4 tx=textureLod(uTa,ua*.6+lp.z*.35,Lo*.7);
  float groove=smoothstep(.46,.20,pl.a);
  n=normalize(ng+(vec3(uHd,0.)*bm.x+vec3(sd,0.)*bm.y+vec3(0,0,1)*bm.z)*.85);
  float bellyDark=smoothstep(-.1,.45,p.z);
  alb=mix(vec3(.018,.040,.050),vec3(.075,.112,.122),smoothstep(.3,.75,tx.a))*mix(.6,1.,bellyDark)*(1.-.75*groove);
  float back=smoothstep(.30,.50,p.z+.10*(tx.a-.5));alb=mix(alb,vec3(.40,.34,.26)*(.55+.7*pl.a),back*smoothstep(.40,.60,tx.a)*(1.-groove));
  rough=mix(.24,.5,groove);vv=vec4(.36,vis.y,vis.z,max(vis.a,.5));wrap=.22;na=ng;am=1.3;
  float th=0.;for(int i=0;i<min(uNB,4);i++)th+=exp(-pow(length(p-uB[i].xyz)/uB[i].w,2.)*1.9);
  float rim=pow(1.-max(dot(ng,v),0.),2.6);
  add=vec3(1.,.36,.12)*th*(.03+.10*uPulse+groove*(.30+1.9*uPulse));     // a hasadékokban átsüt a szívverés
  // a lámpás átsüt a vékony részeken
  vec3 L=uLure.xyz-p;float ld=length(L);add+=vec3(1.,.42,.16)*pow(max(dot(-ng,L/ld),0.),1.5)*.35/(.3+ld*ld)*uLC[0].r*.12;
  add+=vec3(.34,.62,.60)*rim*.30*(uAmb+.35);
  mu=mix(vec3(1.),vec3(1.6,.5,.45),uHurt*.6);add=add*mu+vec3(.12,0.,0.)*uHurt*.6;
 }else if(mat==5.){ // szem
  n=normalize(p-uE[si].xyz);vec3 lk=normalize(uLook+vec3(0,0,.55));
  vec3 ex=normalize(cross(vec3(0,0,1),lk)),ey=cross(lk,ex);vec2 e=vec2(dot(n,ex),dot(n,ey));
  float r=dot(n,lk)>0.?length(e):1.5,an=atan(e.y,e.x),iris=smoothstep(.80,.74,r);
  float fib=.5+.5*sin(an*31.+3.*nz(vec2(an*5.,r*7.)));fib=mix(fib,nz(vec2(an*14.,r*9.)),.5);
  float slit=length(e*vec2(2.7-1.3*uDark,1.)),pu=smoothstep(.50,.44,slit);
  vec3 ic=mix(vec3(.92,.58,.13),vec3(.46,.12,.02),smoothstep(.25,.74,r))*(.45+.9*fib)*smoothstep(.82,.62,r);
  // súlyos, páncélos szemhéj: felülről ferdén vágja el az íriszt, pislogáskor lecsukódik
  float ln=.30-e.x*e.x*.55-uBlink*1.3,lid=max(smoothstep(ln-.03,ln+.03,e.y),smoothstep(-.62,-.70,e.y+e.x*e.x*.3));
  iris*=1.-lid;alb=mix(vec3(.085,.105,.105)*(.45+.9*nz(p.xy*70.))*(.35+.65*smoothstep(.0,.16,abs(e.y-ln))),ic,iris);alb=mix(alb,vec3(.001),pu*(1.-lid));iris*=1.-pu;
  rough=mix(.42,.07,iris);vv=vec4(.5,vis.y,vis.z,1.);wrap=.3;na=n;am=1.5;add=alb*iris*(.30+.35*uPulse);
  vec3 h=normalize(vec3(-.35,.5,1.));add+=vec3(1.)*smoothstep(.980,.990,dot(n,normalize(h+v)))*.9*(1.-lid);
 }else if(mat==6.){ // a lámpás szerve
  lit=false;float k=max(dot(normalize(p-uLure.xyz),v),0.);
  col=mix(vec3(1.,.42,.10),vec3(1.,.86,.55),k*k)*(1.4+1.6*k)*(.75+.25*uPulse)*mix(1.,.55,uBlind);
 }
 if(lit)col=(light(p,n,v,alb,rough,vv,wrap)*lm+alb*amb(na)*am)*mu+add;

 // por és pára a fényben
 vec3 fog=vec3(0);
 float zt=uVoid>.5?1.2:1.5;float t0=(zt-ro.z)/rd.z,t1=min(t,uVoid>.5?(-.7-ro.z)/rd.z:tf);
 if(t1>t0){float dt=(t1-t0)/7.;
  for(int i=0;i<7;i++){vec3 q=ro+rd*(t0+(float(i)+dith)*dt);vec4 vq=V(q.xy);
   float dn=.55+.9*textureLod(uFa,q.xy*.07+vec2(uTime*.006,q.z*.05),3.).a;
   for(int j=0;j<3;j++)if(uLP[j].w>0.)fog+=uLC[j]*att(length(uLP[j].xyz-q)+.25,uLP[j].w)*mix(vq[j],1.,uVoid>.5?.7:.12)*dn*dt*.013;
   if(uBlind<.5)for(int j=0;j<uNG;j++){vec2 g=q.xy-uG[j].xy;fog+=vec3(.12,1.,.52)*exp(-dot(g,g)*7.)*max(1.-q.z*.62,0.)*uG[j].z*dt*.20;}
  }}

 col+=fog*uFog;

 // lidércfények (lámpások)
 if(uBlind<.5&&uVoid<.5&&uLP[2].w>0.){vec3 c=uLP[2].xyz-ro;float s=dot(c,rd);float d=length(c-rd*s);col+=uLC[2]*(.010/(d*d+.003))*step(s,t+.35)*.045;}

 if(uDark>.001||uBlind>.5){ // a Test nem lát: csak saját fényének szűk körét
  float r=length(p.xy-uBound.xy);float k=mat>=4.?1.:exp(-pow(r/uSight,2.2))*.85;
  col*=mix(1.,k,uDark);
  if(uWarm.w>0.&&mat<4.){vec2 pf=(ro+rd*tf).xy;vec2 d=normalize(pf-uBound.xy);float a=max(dot(d,uWarm.xy),0.);r=length(pf-uBound.xy);
   vec2 wq=pf*.8-uWarm.xy*uTime*.22;wq+=1.3*vec2(mist(wq+vec2(uTime*.07,3.)),mist(wq*1.2+vec2(9.,-uTime*.06)))-.65;float sm=pow(mist(wq),2.4)*2.6;
   col+=vec3(.016,.16,.084)*pow(a,9.)*smoothstep(.5,1.9,r)*(.12+.95*sm)*uWarm.w*(.75+.25*uPulse);}
 }
 o=vec4(max(col,0.),1.);
}`;

// Fényudvar: kicsinyítés és szétterítés.
export const FS_DOWN = HEAD + `uniform sampler2D uS;uniform vec2 uPx;uniform float uTh;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy*uPx*2.;vec3 c=vec3(0);
 c+=texture(uS,u+uPx*vec2(-1,-1)).rgb+texture(uS,u+uPx*vec2(1,-1)).rgb+texture(uS,u+uPx*vec2(-1,1)).rgb+texture(uS,u+uPx*vec2(1,1)).rgb;c*=.25;
 float l=max(c.r,max(c.g,c.b));c*=uTh>0.?smoothstep(uTh*.6,uTh*2.2,l):1.;o=vec4(min(c,vec3(12.)),1.);}`;
export const FS_UP = HEAD + `uniform sampler2D uS,uT;uniform vec2 uPx;uniform vec2 uRes;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uRes;vec3 c=texture(uT,u).rgb;vec3 b=vec3(0);
 b+=texture(uS,u).rgb*4.;b+=(texture(uS,u+uPx*vec2(1,0)).rgb+texture(uS,u-uPx*vec2(1,0)).rgb+texture(uS,u+uPx*vec2(0,1)).rgb+texture(uS,u-uPx*vec2(0,1)).rgb)*2.;
 b+=texture(uS,u+uPx).rgb+texture(uS,u-uPx).rgb+texture(uS,u+uPx*vec2(1,-1)).rgb+texture(uS,u+uPx*vec2(-1,1)).rgb;
 o=vec4(c+b/16.*.85,1.);}`;

// Porszemek és szikrák: pontok, a képpel azonos vetítéssel.
export const VS_DOT = `#version 300 es
precision highp float;
layout(location=0) in vec4 aP;layout(location=1) in vec4 aC;
uniform vec3 uCam,uCamT;uniform vec2 uHalf,uRes;uniform float uDist;out vec4 c;
void main(){vec3 fw=normalize(uCamT-uCam),rt=vec3(1,0,0),up=cross(rt,fw),d=aP.xyz-uCam;float z=max(dot(d,fw),.05);
 gl_Position=vec4(d.x/z*uDist/uHalf.x,dot(d,up)/z*uDist/uHalf.y,0.,1.);
 float s=aP.w*uDist/z*uRes.x/uHalf.x;gl_PointSize=clamp(s,1.5,64.);c=vec4(aC.rgb,aC.a*min(1.,s/1.5));}`;
export const FS_DOT = HEAD + `in vec4 c;out vec4 o;
void main(){vec2 q=gl_PointCoord*2.-1.;float a=max(1.-dot(q,q),0.);o=vec4(c.rgb*c.a*a*a,0.);}`;

// Kompozíció: fényudvar, tónusgörbe, veszély a kép szélén, és a szemhéj, amely minden vágást takar.
export const FS_OUT = HEAD + `uniform sampler2D uS,uBl;uniform vec2 uRes,uPx;uniform float uTime,uFade,uGrain,uLid,uHurt,uNear;out vec4 o;
float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 u=gl_FragCoord.xy/uRes,q=u*2.-1.;float r2=dot(q,q);
 vec2 ca=q*r2*(.0007+.010*uHurt);
 vec3 c=vec3(texture(uS,u+ca).r,texture(uS,u).g,texture(uS,u-ca).b);
 vec3 bl=texture(uS,u+vec2(uPx.x,0)).rgb+texture(uS,u-vec2(uPx.x,0)).rgb+texture(uS,u+vec2(0,uPx.y)).rgb+texture(uS,u-vec2(0,uPx.y)).rgb;
 c=max(c+clamp((c-bl*.25)*.45,-.12,.12),0.);
 c+=texture(uBl,u).rgb*.23;
 c*=1.-r2*.26;
 c=aces(c*1.6);
 float l=dot(c,vec3(.3,.6,.1));c=mix(c*vec3(.90,1.02,1.08),c*vec3(1.05,1.,.93),smoothstep(.05,.55,l));   // hideg árnyék, meleg fény
 c=pow(c,vec3(1./2.2));
 c+=vec3(.62,.03,.02)*smoothstep(.55,1.75,r2)*max(uNear,uHurt);
 float k=clamp(uFade,0.,1.),e=2.2*k*(1.-.5*q.x*q.x);
 c*=uLid>.5?smoothstep(e,e-.10-.25*(1.-k),abs(q.y+.12*(1.-k)))*smoothstep(0.,.2,k):k;
 c+=(hash(gl_FragCoord.xy+uGrain*uTime*37.)-.5)*.02;
 o=vec4(c,1.);}`;
