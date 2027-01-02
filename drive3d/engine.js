'use strict';
let RAIL_CENTRE;


const $=id=>document.getElementById(id),clamp=(n,a,b)=>Math.min(b,Math.max(a,n)),mix=(a,b,t)=>a+(b-a)*t,smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)},rad=Math.PI/180;
const vsub=(a,b)=>a.map((x,i)=>x-b[i]),vadd=(a,b)=>a.map((x,i)=>x+b[i]),vmul=(a,k)=>a.map(x=>x*k),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>vmul(a,1/(Math.hypot(...a)||1));
function view(eye,target){let z=norm(vsub(eye,target)),x=norm(cross([0,1,0],z)),y=cross(z,x);return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]}
function perspective(f,aspect,n,fa){let t=1/Math.tan(f/2);return [t/aspect,0,0,0,0,t,0,0,0,0,(fa+n)/(n-fa),-1,0,0,2*fa*n/(n-fa),0]}
function mm(a,b){let c=new Float32Array(16);for(let i=0;i<4;i++)for(let j=0;j<4;j++)for(let k=0;k<4;k++)c[i*4+j]+=a[k*4+j]*b[i*4+k];return c}
const canvas=$('world');
let gl;
let program,skyProgram,dynamicBuffer,trafficBuffer,signalBuffer,skyBuffer,signTexture,loc={},skyLoc={};
const STRIDE=12;
const WORLD_VS=`attribute vec3 aPos;attribute vec3 aColor;attribute vec3 aNormal;attribute float aMat;attribute vec2 aUV;uniform mat4 uVP;uniform vec3 uEye;varying vec3 vColor;varying vec3 vP;varying vec3 vN;varying vec2 vUV;varying float vMat;varying float vDistance;void main(){gl_Position=uVP*vec4(aPos,1.);vColor=aColor;vP=aPos;vN=aNormal;vUV=aUV;vMat=aMat;vDistance=distance(aPos,uEye);}`;
const WORLD_FS=`precision highp float;
varying vec3 vColor;varying vec3 vP;varying vec3 vN;varying vec2 vUV;varying float vMat;varying float vDistance;
uniform vec3 uEye;uniform vec3 uFog;uniform vec3 uHead;uniform vec3 uHeadDir;uniform float uFar;uniform float uDay;uniform sampler2D uSigns;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);}
float grain(vec2 p,float scale){return n2(p*scale);}
void main(){vec3 n=normalize(vN),c=vColor;float m=vMat;vec3 sun=normalize(vec3(-.55,.79,.43));float lit=.66+.34*max(0.,dot(n,sun));lit=mix(.29+.13*abs(n.y),lit,uDay);float g=n2(vUV*37.);
if(m>.5&&m<1.5){c*=.81+g*.13;float shine=pow(max(0.,dot(reflect(-sun,n),normalize(uEye-vP))),18.);c+=vec3(.42,.47,.45)*shine; c+=vec3(.1,.12,.14)*max(n.y,0.);}
else if(m<2.5&&m>1.5){c*=.68+.5*g+.16*n2(vUV*9.);}
else if(m<3.5&&m>2.5){c*=.71+.25*n2(vUV*vec2(6.,55.))+.11*g;}
else if(m<4.5&&m>3.5){vec2 p=vUV/vec2(.56,.25);p.x+=.5*mod(floor(p.y),2.);vec2 b=fract(p);float mortar=step(.035,b.x)*step(.05,b.y)*step(b.x,.96)*step(b.y,.94);float tone=.8+.28*hash(floor(p));c=mix(c*.78+vec3(.07),c*tone,mortar);c*=.92+.12*g;}
else if(m<5.5&&m>4.5){vec2 p=fract(vUV/vec2(.69,.69));float joint=step(.025,p.x)*step(.025,p.y)*step(p.x,.975)*step(p.y,.975);c*=mix(.58,.90+.12*n2(vUV*.9)+.09*g,joint);}
else if(m<6.5&&m>5.5){float br=grain(vUV*vec2(.38,9.),13.);float line=.5+.5*sin(vUV.y*63.);c*=.86+.12*br+.028*line;float spec=pow(max(0.,dot(reflect(-sun,n),normalize(uEye-vP))),8.);c+=vec3(.17,.19,.20)*spec+vec3(.08,.10,.13)*uDay*(.4+.6*abs(n.y));}
else if(m<7.5&&m>6.5){float band=smoothstep(.0,.8,fract(vUV.y*.65));c=mix(c*.58,c*1.23+vec3(.045,.067,.08),band);c+=vec3(.09,.11,.14)*uDay*max(.0,abs(n.x));}
else if(m<8.5&&m>7.5){c*=1.15;lit=1.;}
else if(m<9.5&&m>8.5){c=texture2D(uSigns,vUV).rgb;lit=.96;}
else if(m<10.5&&m>9.5){c*=.84+.27*g+.06*n2(vUV*3.);}
else if(m<11.5&&m>10.5){vec2 p=fract(vUV/.095)-.5;float dotShade=1.-smoothstep(.25,.38,length(p));c*=.8+.22*dotShade+.06*g;}
else if(m<12.5&&m>11.5){vec2 a=fract(vUV/vec2(2.4,1.1));float seam=step(.009,a.x)*step(.014,a.y);c*=mix(.65,.84+.16*n2(vUV*1.8)+.12*g,seam);}
else if(m<13.5&&m>12.5){c*=.91+.045*abs(sin(vUV.y*25.))+.035*g;}
else if(m<14.5&&m>13.5){c*=.73+.25*n2(vUV*11.)+.15*g;}
else if(m<15.5&&m>14.5){vec2 p=vP.xz;float w=n2(p*vec2(.075,.16));float ripple=.5+.5*sin(p.x*.82+p.y*.48+w*4.);c=mix(c*.72,c*1.19+vec3(.055,.075,.085),w*.64+ripple*.19);lit=.94;}
else if(m<16.5&&m>15.5){float damp=n2(vUV*vec2(.47,1.8));c*=.54+.30*damp+.18*g;}
else if(m<17.5&&m>16.5){vec2 p=fract(vUV/.17);float seam=step(.045,p.x)*step(.045,p.y)*step(p.x,.955)*step(p.y,.955);c*=mix(.56,.92+.08*n2(floor(vUV/.17)),seam);lit=max(lit,.62);}
if(m>4.5&&m<5.5)lit=max(lit,.53);
if(m>8.5&&m<9.5)lit=max(lit,.86);
if(m>17.5&&m<18.5)lit=max(lit,.78);
if(m>18.5&&m<19.5){c=mix(vec3(.16,.28,.35),vec3(.36,.49,.53),max(0.,abs(n.x))*.5);lit=.85;}
vec3 ray=vP-uHead;float dist=length(ray);
float cone=smoothstep(.83,.98,dot(normalize(ray+vec3(.0001)),uHeadDir));
float head=(1.-uDay)*cone*(1.-smoothstep(10.,98.,dist))*.65;
c*=lit+head;float f=smoothstep(uFar*.15,uFar,vDistance);gl_FragColor=vec4(mix(c,uFog,f),m>18.5&&m<19.5?.22:1.);}`;
const SKY_VS=`attribute vec2 aSky;varying vec2 vSky;void main(){vSky=aSky*.5+.5;gl_Position=vec4(aSky,0.,1.);}`;
const SKY_FS=`precision mediump float;varying vec2 vSky;uniform float uDay;uniform float uHeading;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+1.),u.x),u.y);}void main(){vec2 p=vSky;vec3 low=vec3(.80,.78,.69),hi=vec3(.34,.56,.73);vec3 sky=mix(low,hi,smoothstep(.05,.98,p.y));vec2 c=p*vec2(5.0,2.5)+vec2(uHeading*.22,0.);float cloud=.62*n(c)+.25*n(c*2.)+.13*n(c*5.);cloud=smoothstep(.55,.76,cloud)*smoothstep(.25,.8,p.y);sky=mix(sky,vec3(.92,.92,.88),cloud*.82);vec2 sunpos=vec2(.85,.64);float ds=length((p-sunpos)*vec2(1.65,1.));sky=mix(sky,vec3(.99,.89,.61),.18*exp(-ds*6.));gl_FragColor=vec4(mix(vec3(.075,.09,.10),sky,uDay),1.);}`;
function shader(type,source){let sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh}
function makeProgram(v,f){let p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,v));gl.attachShader(p,shader(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p}
function setup(){program=makeProgram(WORLD_VS,WORLD_FS);skyProgram=makeProgram(SKY_VS,SKY_FS);for(const k of ['aPos','aColor','aNormal','aMat','aUV'])loc[k]=gl.getAttribLocation(program,k);for(const k of ['uVP','uEye','uFog','uHead','uHeadDir','uFar','uDay','uSigns'])loc[k]=gl.getUniformLocation(program,k);skyLoc.aSky=gl.getAttribLocation(skyProgram,'aSky');skyLoc.uDay=gl.getUniformLocation(skyProgram,'uDay');skyLoc.uHeading=gl.getUniformLocation(skyProgram,'uHeading');dynamicBuffer=gl.createBuffer();trafficBuffer=gl.createBuffer();signalBuffer=gl.createBuffer();skyBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
signTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,signTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
gl.enable(gl.DEPTH_TEST);}
let route,ops,lead=null,trafficEnabled=true,points=[],total=0,stopD=[],samples=[],state,scene=[],camera='cab';
// The ordered sample path is copied from Trip Trace (not re-splined through stations).
function installPath(nextRoute,nextOps){route=nextRoute;ops=nextOps;points=route.points;total=route.total;stopD=route.stopTargets;samples=route.samples;prepareCompanionChunks()}
function buildPath(snapshot){const nextRoute=BNSDriveRoute.build(snapshot);installPath(nextRoute,BNSDriveOps.build(nextRoute))}
function horizontal(s){let p=BNSDriveRoute.samplesAt(route,s);return [p.x,p.z]}
function elevation(s){return BNSDriveRoute.elevation(route,s)}
function surfaceMode(s){return BNSDriveRoute.surfaceMode(route,s)}
let sceneAnchor=null;
function pose(s){if(route.useNetwork){
    const p=sceneAnchor===null?BNSDriveRoute.networkPoseAt(route,s):BNSDriveRoute.vehiclePoseAt(route,s,sceneAnchor);
    return {p:[p.x,elevation(s),p.z],f:[p.fx,0,p.fz],r:[p.rx,0,p.rz]};
}let p=horizontal(s),a=horizontal(s-2),b=horizontal(s+2),f=norm([b[0]-a[0],0,b[1]-a[1]]);if(!Math.hypot(f[0],f[2])){f=norm([b[0]-p[0],0,b[1]-p[1]]);if(!Math.hypot(f[0],f[2]))f=[0,0,-1]}return {p:[p[0],elevation(s),p[1]],f,r:[-f[2],0,f[0]]}}
function point(s,x,y,absolute=false){let p=pose(s);return [p.p[0]+p.r[0]*x,absolute?y:p.p[1]+y,p.p[2]+p.r[2]*x]}
function vehiclePose(anchor,s,train=state){
    if(train?.returning){
        const p=BNSDriveRoute.trafficPoseAt(route,train,s);
        return {p:[p.x,elevation(BNSDriveRoute.trafficTrackS(route,train,s)),p.z],f:[p.fx,0,p.fz],r:[p.rx,0,p.rz]};
    }
    if(!route.useNetwork)return pose(s);
    const p=BNSDriveRoute.vehiclePoseAt(route,s,anchor,train?.berths);
    return {p:[p.x,elevation(s),p.z],f:[p.fx,0,p.fz],r:[p.rx,0,p.rz]};
}
function vehiclePoint(anchor,s,x,y){
    const p=vehiclePose(anchor,s);return [p.p[0]+p.r[0]*x,p.p[1]+y,p.p[2]+p.r[2]*x];
}
function shade(c,s){return c.map(v=>clamp(v*s,0,1))}
function tri(a,b,c,col,mat=0,uv=[[0,0],[0,0],[0,0]]){let n=norm(cross(vsub(b,a),vsub(c,a)));for(let [i,p] of [a,b,c].entries())scene.push(...p,...col,...n,mat,...uv[i])}
function quad(a,b,c,d,col,mat=0,uv=null){if(!uv){let w=Math.hypot(...vsub(b,a)),h=Math.hypot(...vsub(c,b));uv=[[0,0],[w,0],[w,h],[0,h]]}tri(a,b,c,col,mat,[uv[0],uv[1],uv[2]]);tri(a,c,d,col,mat,[uv[0],uv[2],uv[3]])}
function prism(s0,s1,x0,x1,y0,y1,c,abs=false,mat=0){let a=point(s0,x0,y0,abs),b=point(s0,x1,y0,abs),cc=point(s1,x1,y0,abs),d=point(s1,x0,y0,abs),e=point(s0,x0,y1,abs),f=point(s0,x1,y1,abs),g=point(s1,x1,y1,abs),h=point(s1,x0,y1,abs);if((mat===16||mat===17)&&!BNSDriveRoute.structureClear(route,[a,b,cc,d],[e,f,g,h]))return;quad(e,f,g,h,shade(c,1.10),mat);quad(a,b,f,e,shade(c,.89),mat);quad(b,cc,g,f,shade(c,1.0),mat);quad(cc,d,h,g,shade(c,.81),mat);quad(d,a,e,h,shade(c,.88),mat);if(y0<0&&y1<0&&!abs)quad(a,d,cc,b,shade(c,.76),mat)}
// Sweep the cross-section between two independently sampled rail positions.
 // Adjacent chunks share the same endpoints, including curves and junctions.
function sweptStructureClear(s0,s1,a,b){
 const corners=(y,z)=>[point(s0,a[0],a[y]),point(s0,a[1],a[y]),point(s1,b[1],b[z]),point(s1,b[0],b[z])];
 return BNSDriveRoute.structureClear(route,corners(2,2),corners(3,3));
}
function sweptPrism(s0,s1,a,b,c,abs=false,mat=0){
 let p=point(s0,a[0],a[2],abs),q=point(s0,a[1],a[2],abs),r=point(s1,b[1],b[2],abs),t=point(s1,b[0],b[2],abs);
 let u=point(s0,a[0],a[3],abs),v=point(s0,a[1],a[3],abs),w=point(s1,b[1],b[3],abs),z=point(s1,b[0],b[3],abs);
 if((mat===16||mat===17)&&!BNSDriveRoute.structureClear(route,[p,q,r,t],[u,v,w,z]))return;
 quad(u,v,w,z,shade(c,1.10),mat);quad(p,q,v,u,shade(c,.89),mat);quad(q,r,w,v,c,mat);quad(r,t,z,w,shade(c,.81),mat);quad(t,p,u,z,shade(c,.88),mat);
 if(a[2]<0&&a[3]<0&&b[2]<0&&b[3]<0&&!abs)quad(p,t,r,q,shade(c,.76),mat);
}
function sweptFlat(s0,s1,a,b,y,c,abs=false,mat=0){
 quad(point(s0,a[0],y,abs),point(s0,a[1],y,abs),point(s1,b[1],y,abs),point(s1,b[0],y,abs),c,mat);
}
function railGeometry(s){return BNSDriveRoute.trackGeometryAt(route,s)}
function railPieces(s,e){
 const p=railGeometry(s),q=railGeometry(e),ids=[...new Set([...p.rails,...q.rails].map(r=>r.id))],pieces=[];
 const nearest=(rails,r)=>rails.reduce((a,b)=>!a||Math.hypot(b.x-r.x,b.y-r.y)<Math.hypot(a.x-r.x,a.y-r.y)?b:a,null);
 for(const id of ids){
   // Both traversals of a balloon stem have independent physical rails.
   // Do not render a fake companion that converges into the main track.
   if(route.separateLoop&&id!=='main')continue;
   const a=p.rails.find(r=>r.id===id),b=q.rails.find(r=>r.id===id);
   // Upper-level rails disappear behind the ceiling, not into a running rail.
   if(!a&&b.y>5.4||!b&&a.y>5.4)continue;
   const from=a||nearest(p.rails,b),to=b||nearest(q.rails,a);
   if(pieces.some(t=>Math.hypot(t.from.x-from.x,t.from.y-from.y)+Math.hypot(t.to.x-to.x,t.to.y-to.y)<.025))continue;
   pieces.push({id,from,to,junction:p.transition||q.transition});
 }
 return pieces;
}
// Cosmetic guideway sections for the selected airport fleet only.
 // Keep the existing centreline/topology/clearance and signalling contract.
 function airportGuideway(draw,kind){
    if(kind==='straddle'){
       draw(-.29,.29,-.78,.24,[.39,.41,.43],12);
       for(const x of [-.31,.31])draw(x-.018,x+.018,-.15,.08,[.34,.38,.41],1);
    }else if(kind==='lim'){
       // Aluminium linear-induction reaction rail between steel running rails.
       draw(-.25,.25,.12,.20,[.68,.69,.68],1);
    }
 }
 function driveRail(s,e,r,tie){
 const {from:a,to:b}=r;
 const draw=(lo,hi,y0,y1,c,mat=0)=>sweptPrism(s,e,[a.x+lo,a.x+hi,a.y+y0,a.y+y1],[b.x+lo,b.x+hi,b.y+y0,b.y+y1],c,false,mat);
 const kind=route.fleet.guideway;airportGuideway(draw,kind);
 if(kind==='straddle')return;
 for(const side of [-RAIL_CENTRE,RAIL_CENTRE]){
    draw(side-.075,side+.075,.055,.17,[.35,.28,.23],1);
    draw(side-.041,side+.041,.08,.24,[.72,.72,.68],1);
    draw(side-.12,side+.12,.025,.065,[.32,.32,.31]);
 }
 // Leave a third-rail gap around illustrative turnouts instead of letting
 // a power rail cross a running rail at the frog.
 if(!r.junction&&!(route.terminalReturn?.kind==='crossover'&&s<route.terminalReturn.hi+4&&e>route.terminalReturn.lo-4)){draw(1.18,1.34,.24,.38,[.23,.25,.26],1);draw(1.12,1.4,.38,.46,[.44,.39,.29],3);}
 for(let k=.5;k<e-s;k+=1.05){let t=k/(e-s),x=mix(a.x,b.x,t),y=mix(a.y,b.y,t);box(s+k,x,y,2.4,.115,.23,tie,false,3);}
 if(a.y>.4||b.y>.4)draw(-1.25,1.25,-.26,-.13,[.30,.31,.29],12);
}
// Network lanes are world-space meshes, keyed by physical directed edge
// rather than by service or distance along the selected train's itinerary.
const MAX_NETWORK_CHUNKS=30,networkCache=new Map();
function networkPoint(lane,s,x,y){
    const p=BNSDriveRoute.lanePose(lane,s),h=BNSDriveRoute.networkGrade(route,lane,s);
    return [p.x+p.rx*x,h+y,p.z+p.rz*x];
}
function networkPrism(lane,s,e,x0,x1,y0,y1,c,mat=0){
    worldPrism((at,x,y)=>networkPoint(lane,at,x,y),s,e,x0,x1,y0,y1,c,mat);
}
function worldPrism(p,s,e,x0,x1,y0,y1,c,mat=0){
    const a=p(s,x0,y0),b=p(s,x1,y0),cc=p(e,x1,y0),d=p(e,x0,y0),u=p(s,x0,y1),v=p(s,x1,y1),w=p(e,x1,y1),z=p(e,x0,y1);
    if((mat===16||mat===17)&&!BNSDriveRoute.structureClear(route,[a,b,cc,d],[u,v,w,z]))return;
    quad(u,v,w,z,shade(c,1.10),mat);quad(a,b,v,u,shade(c,.89),mat);quad(b,cc,w,v,c,mat);quad(cc,d,z,w,shade(c,.81),mat);quad(d,a,u,z,shade(c,.88),mat);
}
function networkRailPiece({lane,lo:s,hi:e}){
    const grade=BNSDriveRoute.networkGrade(route,lane,(s+e)/2),elevated=grade>4.1;
    const bed=elevated?[.35,.39,.39]:[.28,.28,.26];
    const kind=lane.selected?route.fleet.guideway:'rail',j=route.network.junctions;
    airportGuideway((lo,hi,y0,y1,c,mat)=>networkPrism(lane,s,e,lo,hi,y0,y1,c,mat),kind);
    if(kind!=='straddle'){
    networkPrism(lane,s,e,-2.12,2.12,elevated?-.82:-.48,-.145,bed,elevated?12:2);
    for(const r of [-RAIL_CENTRE,RAIL_CENTRE]){
        networkPrism(lane,s,e,r-.075,r+.075,.055,.17,[.35,.28,.23],1);
        networkPrism(lane,s,e,r-.041,r+.041,.08,.24,[.72,.72,.68],1);
        networkPrism(lane,s,e,r-.12,r+.12,.025,.065,[.32,.32,.31]);
    }
    // Keep third rails clear of real route junctions. The running rails
    // themselves continue to their common, direction-specific endpoints.
    const c=route.terminalReturn,v=route.network.edgeVisits.get(lane.edge);
    const distance=at=>v.lo+(v.hi-v.lo)*(lane.dir===v.lane.dir?at/lane.length:1-at/lane.length);
    const crossing=c?.kind==='crossover'&&v&&Math.min(distance(s),distance(e))<c.hi+4&&Math.max(distance(s),distance(e))>c.lo-4;
    if(!crossing&&!(j.has(lane.from)&&s<Math.max(25,lane.leads[0]?.reach||0)||j.has(lane.to)&&e>lane.length-Math.max(25,lane.leads[1]?.reach||0)||lane.terminalApproaches[0]&&s<lane.terminalApproaches[0].reach||lane.terminalApproaches[1]&&e>lane.length-lane.terminalApproaches[1].reach)){
        networkPrism(lane,s,e,1.18,1.34,.24,.38,[.23,.25,.26],1);
        networkPrism(lane,s,e,1.12,1.4,.38,.46,[.44,.39,.29],3);
    }
    for(let at=s+.5;at<e;at+=1.05)networkPrism(lane,at-.115,Math.min(e,at+.115),-1.2,1.2,0,.115,[.26,.19,.13],3);
    }
    // Other explicitly placed groups are genuine independent rails in
    // the same station footprint. Their deck is owned by one lane per
    // island, or by each outer lane for side platforms. Never duplicate
    // decks on the selected corridor or draw them over a neighbouring rail.
    if(!lane.selected)for(const side of [0,1]){
        const a=lane.designApproaches?.[side],x=a?.platformOffset;
        if(!Number.isFinite(x))continue;
        const ext=route.network.designedEnds.get(a.node)?.extension||0,height=BNSDriveRoute.platformHeight(route,{node:a.node});
        const lo=Math.max(s,side?lane.length-a.length:-ext),hi=Math.min(e,side?lane.length+ext:a.length);
        if(hi-lo<.001)continue;
        const bottom=[networkPoint(lane,lo,x-1.72,-.35),networkPoint(lane,lo,x+1.72,-.35),networkPoint(lane,hi,x+1.72,-.35),networkPoint(lane,hi,x-1.72,-.35)];
        const top=[networkPoint(lane,lo,x-1.72,height.top),networkPoint(lane,lo,x+1.72,height.top),networkPoint(lane,hi,x+1.72,height.top),networkPoint(lane,hi,x-1.72,height.top)];
        if(!BNSDriveRoute.structureClear(route,bottom,top))continue;
        networkPrism(lane,lo,hi,x-1.72,x+1.72,-.35,height.deck-.01,[.51,.53,.51],12);
        networkPrism(lane,lo,hi,x-1.72,x+1.72,height.deck-.01,height.deck,[.66,.67,.64],5);
        const strips=a.platform==='island'?[-1,1]:[x>0?-1:1];
        for(const sign of strips)networkPrism(lane,lo,hi,x+sign*1.55-.16,x+sign*1.55+.16,height.deck,height.top,[.85,.69,.17],11);
        if(elevated)networkPrism(lane,lo,hi,x-1.72,x+1.72,-.82,-.35,[.39,.42,.42],12);
    }
    // Give adjacent elevated lines their own deck and piers, rather than
    // floating the unselected rails in the air. The active corridor already
    // has its station/viaduct structures.
    if(elevated&&!lane.selected){
        for(const x of [-2.07,2.07])networkPrism(lane,s,e,x-.055,x+.055,-.12,.43,[.34,.40,.41]);
        if(Math.floor(s/4)%7===0&&!(j.has(lane.from)&&s<20||j.has(lane.to)&&e>lane.length-20))
            networkPrism(lane,s+1,Math.min(e,s+2.3),-.65,.65,-grade-1.4,-.82,[.47,.49,.47],12);
    }else if(grade<-2.3&&!lane.selected&&!lane.advancedWorld&&route.terrain!=='open_cut'&&BNSDriveRoute.networkEnvironment(route,lane,(s+e)/2)!=='open_cut'){
        // Branch tunnel lining stays open near an actual junction so the
        // other running rails can be seen leaving the main bore.
        if(!(j.has(lane.from)&&s<Math.max(70,(lane.leads[0]?.reach||0)+25)||j.has(lane.to)&&e>lane.length-Math.max(70,(lane.leads[1]?.reach||0)+25))){
            // These are shared corridors, not a narrow tube for every
            // individual track. Only exterior walls may be emitted.
            const edge=route.network.edges[lane.edge],sides=edge.lanes.length===1?[-2.6,2.6]:
                !edge.four||lane.slot===0?[2.6]:[];
            for(const x of sides)if([s,(s+e)/2,e].every(at=>{
                const p=BNSDriveRoute.lanePose(lane,at);
                return BNSDriveRoute.networkClearWorld(route,p.x+p.rx*x,p.z+p.rz*x,BNSDriveRoute.networkGrade(route,lane,at),1.85);
            }))networkPrism(lane,s,e,x-.14,x+.14,-.35,5.5,[.35,.37,.36],16);
            networkPrism(lane,s,e,-2.74,2.74,5.5,5.72,[.32,.34,.33],16);
        }
    }
}
function networkWanted(s,day){
    if(!route.useNetwork)return [];
    const [x,z]=horizontal(s),range=mix(170,540,day),size=route.network.cellSize,found=[];
    const ix=Math.floor(x/size),iz=Math.floor(z/size),n=Math.ceil(range/size)+1;
    for(let i=ix-n;i<=ix+n;i++)for(let k=iz-n;k<=iz+n;k++){
        const cell=route.network.cells.get(i+','+k);if(!cell)continue;
        const d=Math.hypot(Math.max(i*size-x,0,x-(i+1)*size),Math.max(k*size-z,0,z-(k+1)*size));
        if(d<=range)found.push({cell,d});
    }
    return found.sort((a,b)=>a.d-b.d).slice(0,MAX_NETWORK_CHUNKS).map(a=>a.cell);
}
function clearNetworkChunks(){for(const ch of networkCache.values())gl.deleteBuffer(ch.buffer);networkCache.clear()}
function drawNetwork(s,day,budget=3){
    const wanted=networkWanted(s,day),keep=new Set(wanted.map(c=>c.key));
    for(const [key,ch] of networkCache)if(!keep.has(key)){gl.deleteBuffer(ch.buffer);networkCache.delete(key)}
    for(const cell of wanted){
        let ch=networkCache.get(cell.key);
        if(!ch&&budget>0){scene=[];for(const p of cell.pieces)networkRailPiece(p);for(const b of cell.bumpers||[])networkBumper(b);
            const data=new Float32Array(scene),buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
            ch={buffer,count:data.length/STRIDE,bumpers:(cell.bumpers||[]).length};networkCache.set(cell.key,ch);scene=[];budget--;}
        if(ch)drawBuffer(ch.buffer,ch.count);
    }
}
function networkClear(s,x,radius){
    if(!route.useNetwork)return true;
    const p=point(s,x,0),size=route.network.cellSize,ix=Math.floor(p[0]/size),iz=Math.floor(p[2]/size),n=Math.ceil(radius/size)+1;
    for(let i=ix-n;i<=ix+n;i++)for(let j=iz-n;j<=iz+n;j++){
        const cell=route.network.cells.get(i+','+j);
        if(cell?.pieces.some(q=>Math.hypot(q.x-p[0],q.z-p[2])<radius+2))return false;
    }
    return true;
}
function corridorBounds(p){return [Math.min(p.left,...p.platforms.map(x=>x-2.55)),Math.max(p.right,...p.platforms.map(x=>x+2.55))]}
function tunnelRoof(p){return p.transition?Math.max(5.56,...p.rails.map(r=>r.y+4)):5.56}
function sceneDay(s){return BNSDriveRoute.daylightAt(route,s)??[-20,-10,0,10,20].reduce((value,d)=>value+(BNSDriveRoute.isUnderground(route,s+d)?0:.2),0)}
function bumper(s,x,out,project=point,cuboid=box){
 let steel=[.25,.30,.31],base=[.45,.43,.38];
 cuboid(s,x,-.06,2.40,.22,1.65,base,false,12);
 for(let side of [-1,1]){
    cuboid(s,x+side*.76,.13,.24,1.23,.28,steel);
    beam(project(s-out*1.25,x+side*.76,.2),project(s,x+side*.76,1.30),.18,steel);
 }
 cuboid(s,x,1.05,2.18,.32,.34,[.64,.16,.10]);
 for(let i=0;i<5;i++)cuboid(s-out*.18,x-.84+i*.42,1.08,.17,.24,.035,[.93,.89,.77],false,8);
 cuboid(s-out*.20,x,1.39,.24,.26,.07,[.95,.14,.075],false,8);
}
function networkBumper({lane,at,out,partial,fanWall}){
    // End-of-track scenery belongs to the physical buffer's world cell.
    // Provide an at-grade apron beyond the station, not a floating stub.
    const grade=BNSDriveRoute.networkGrade(route,lane,at);
    if(grade>-2.3&&grade<1.1&&!partial)networkPrism(lane,out>0?lane.length:at-25,out>0?at+25:0,-45,45,-1.65,-1.4,[.37,.41,.32],14);
    if(fanWall&&grade<-2.3){
        const end=at+out*6;
        networkPrism(lane,end-.3,end+.3,-8.2,4.2,-.42,6.3,[.42,.45,.43],16);
    }
    bumper(at,0,out,(s,x,y)=>networkPoint(lane,s,x,y),
        (s,x,y,w,h,l,c,abs,mat)=>networkPrism(lane,s-l/2,s+l/2,x-w/2,x+w/2,y,y+h,c,mat));
}
function box(s,x,y,w,h,l,c,abs=false,mat=0){prism(s-l/2,s+l/2,x-w/2,x+w/2,y,y+h,c,abs,mat)}
function flat(s0,s1,x0,x1,y,c,abs=false,mat=0){quad(point(s0,x0,y,abs),point(s0,x1,y,abs),point(s1,x1,y,abs),point(s1,x0,y,abs),c,mat)}
function beam(a,b,w,c,mat=0){let dir=norm(vsub(b,a)),side=norm(cross(dir,Math.abs(dir[1])>.96?[1,0,0]:[0,1,0])),up=norm(cross(dir,side));let corners=p=>[vadd(vadd(p,vmul(side,w/2)),vmul(up,w/2)),vadd(vadd(p,vmul(side,-w/2)),vmul(up,w/2)),vadd(vadd(p,vmul(side,-w/2)),vmul(up,-w/2)),vadd(vadd(p,vmul(side,w/2)),vmul(up,-w/2))];let q=corners(a),r=corners(b);for(let i=0;i<4;i++)quad(q[i],q[(i+1)%4],r[(i+1)%4],r[i],shade(c,[1.03,.83,.73,.92][i]),mat);quad(...q,c,mat);quad(...r,c,mat)}
function cylBetween(a,b,r,c,mat=0,sides=10){let dir=norm(vsub(b,a)),u=norm(cross(dir,Math.abs(dir[1])>.95?[1,0,0]:[0,1,0])),v=norm(cross(dir,u));for(let j=0;j<sides;j++){let angle=j*2*Math.PI/sides,next=(j+1)*2*Math.PI/sides;let p=(center,t)=>vadd(center,vadd(vmul(u,Math.cos(t)*r),vmul(v,Math.sin(t)*r)));let q=p(a,angle),w=p(a,next),e=p(b,next),t=p(b,angle);quad(q,w,e,t,c,mat);tri(a,w,q,c,mat);tri(b,t,e,c,mat)}}
// Build station graphics using the loaded service's own names and route
// bullet. Canvas text is data only; no imported HTML or remote textures.
const SIGN_W=512,SIGN_H=64;
let signAtlas={w:1,h:1,cols:1,indices:new Map()};
function atlasKey(stop){return String(stop.id)+'\u0000'+stop.name+'\u0000'+(stop.served===false?'pass':'stop')}
function buildSignAtlas(){
    const max=Math.max(512,Math.min(4096,Number(gl.getParameter(gl.MAX_TEXTURE_SIZE))||2048));
    const cols=Math.max(1,Math.floor(max/SIGN_W));
    const capacity=cols*Math.floor(max/SIGN_H);
    const stops=[],indices=new Map();
    for(const stop of route.visualStations){
        let key=atlasKey(stop);
        if(!indices.has(key)&&stops.length<capacity-1){stops.push(stop);indices.set(key,stops.length)}
    }
    const atlas=document.createElement('canvas');
    atlas.width=cols*SIGN_W;atlas.height=Math.ceil((stops.length+1)/cols)*SIGN_H;
    const ctx=atlas.getContext('2d');
    if(!ctx)throw Error('Station sign renderer unavailable.');
    function drawTile(i,name,local=false){
        const x=(i%cols)*SIGN_W,y=Math.floor(i/cols)*SIGN_H;
        ctx.fillStyle='#101e24';ctx.fillRect(x,y,SIGN_W,SIGN_H);
        ctx.strokeStyle='#d7e5dd';ctx.lineWidth=2;ctx.strokeRect(x+2,y+2,SIGN_W-4,SIGN_H-4);
        ctx.fillStyle=local?'#67716d':route.color;ctx.fillRect(x+4,y+4,7,SIGN_H-8);
        ctx.beginPath();
        if(route.diamond&&!local){ctx.moveTo(x+39,y+7);ctx.lineTo(x+64,y+32);ctx.lineTo(x+39,y+57);ctx.lineTo(x+14,y+32);ctx.closePath();}
        else ctx.arc(x+39,y+32,24,0,Math.PI*2);
        ctx.fill();
        const badge=local?'LCL':Array.from(route.line).slice(0,8).join('');
        ctx.fillStyle=local?'#ffffff':route.textColor;ctx.font=local?'bold 17px system-ui, sans-serif':'bold 26px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(badge,x+39,y+32,43);
        ctx.fillStyle='#eef4ee';ctx.font='bold 23px system-ui, sans-serif';ctx.textAlign='left';
        ctx.fillText(name,x+76,y+32,SIGN_W-85);
    }
    drawTile(0,route.name);stops.forEach((st,i)=>drawTile(i+1,st.name,st.served===false));
    signAtlas={w:atlas.width,h:atlas.height,cols,indices};
    gl.bindTexture(gl.TEXTURE_2D,signTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas);
}
function tileRect(i){let x=(i%signAtlas.cols)*SIGN_W,y=Math.floor(i/signAtlas.cols)*SIGN_H;return {
    u0:(x+3)/signAtlas.w,u1:(x+SIGN_W-3)/signAtlas.w,
    v0:(y+3)/signAtlas.h,v1:(y+SIGN_H-3)/signAtlas.h}}
function bulletRect(){return {u0:13/signAtlas.w,u1:65/signAtlas.w,v0:6/signAtlas.h,v1:58/signAtlas.h}}
function signQuad(a,b,c,d,stop){let r=tileRect(signAtlas.indices.get(atlasKey(stop))||0);quad(a,b,c,d,[1,1,1],9,[[r.u0,r.v1],[r.u1,r.v1],[r.u1,r.v0],[r.u0,r.v0]])}
function signAt(s,x,stop,side,deck=1.14){let w=6.3,h=.66,y=3.35+deck-1.14;
box(s,x,y-.06,.12,h+.12,w+.1,[.10,.14,.15]);
let face=x-side*.075;let a=point(s-w/2,face,y),b=point(s+w/2,face,y),c=point(s+w/2,face,y+h),d=point(s-w/2,face,y+h);if(side<0)signQuad(a,b,c,d,stop);else signQuad(b,a,d,c,stop);
}
const colors={rail:[.65,.69,.7],tie:[.31,.25,.18],ballast:[.24,.26,.26],beam:[.27,.35,.35],concrete:[.45,.46,.43],wall:[.33,.34,.32],dark:[.07,.1,.12],road:[.2,.24,.26],light:[.98,.91,.67],yellow:[.97,.72,.13]};
function noise(n){let z=Math.sin(n*127.1+311.7)*43758.5453;return z-Math.floor(z)}
function sceneProfile(s){return BNSDriveRoute.sceneAt(route,s)}
// Stream bounded 120 m scenery chunks as the train moves. Long regional
// routes never allocate buildings/track mesh for the entire service.
const SCENE_START=-144,CHUNK_METRES=120,MAX_SCENE_CHUNKS=18;
const chunkCache=new Map();
let staticCount=0,companionBounds=[],companionPoints=[];
function prepareCompanionChunks(){
    companionBounds=[];companionPoints=[];
    if(route.useNetwork||!route.separateLoop&&!route.wrapLoop)return;
    if(route.separateLoop)for(let s=0;s<=total;s+=5)companionPoints.push(horizontal(s));
    for(let i=0;i<=chunkIndex(total);i++){
        const lo=Math.max(0,SCENE_START+i*CHUNK_METRES),hi=Math.min(total,SCENE_START+(i+1)*CHUNK_METRES);
        if(hi<=lo)continue;
        const p=[];for(let s=lo;s<hi;s+=8)p.push(horizontal(s));p.push(horizontal(hi));
        companionBounds.push({i,minX:Math.min(...p.map(a=>a[0]))-5,maxX:Math.max(...p.map(a=>a[0]))+5,
            minZ:Math.min(...p.map(a=>a[1]))-5,maxZ:Math.max(...p.map(a=>a[1]))+5});
    }
}
// Procedural buildings on one leg must not stand on the other leg.
function clearOfLoop(s,x,radius){
    if(route.useNetwork)return networkClear(s,x,radius);
    if(!route.separateLoop)return true;
    const p=point(s,x,0);
    return companionPoints.every(q=>Math.hypot(q[0]-p[0],q[1]-p[2])>radius);
}
function companionChunks(s,day,full){
    if(route.useNetwork||!route.separateLoop&&!route.wrapLoop)return [];
    const [x,z]=horizontal(s),range=mix(220,510,day),skip=new Set(full);
    return companionBounds.filter(b=>!skip.has(b.i)&&(route.separateLoop||
        (s<range&&SCENE_START+b.i*CHUNK_METRES>total-range)||
        (s>total-range&&SCENE_START+b.i*CHUNK_METRES<range))).map(b=>({i:b.i,d:Math.hypot(Math.max(b.minX-x,0,x-b.maxX),Math.max(b.minZ-z,0,z-b.maxZ))}))
        .filter(b=>b.d<=range).sort((a,b)=>a.d-b.d).slice(0,Math.max(0,MAX_SCENE_CHUNKS-full.length)).map(b=>'r'+b.i);
}
function clearChunks(){clearNetworkChunks();for(const ch of chunkCache.values())gl.deleteBuffer(ch.buffer);chunkCache.clear();staticCount=0;meshAt=NaN;leadAt=NaN;signalKey=null}
function chunkIndex(s){return Math.max(0,Math.floor((s-SCENE_START)/CHUNK_METRES))}
function neededChunks(s,day){
    if(route.wrapLoop&&s>total)s%=total;
    const range=mix(240,570,day),backward=camera==='nose',around=camera==='side'||camera==='orbit';
    const lo=s-(around||backward?range:240),hi=s+(backward?240:range),indices=new Set();
    const first=route.wrapLoop?chunkIndex(0):0,last=chunkIndex(route.wrapLoop?total-.0001:total+159);
    const add=(a,b)=>{for(let i=Math.max(first,chunkIndex(a));i<=Math.min(last,chunkIndex(b));i++)indices.add(i)};
    add(lo,hi);
    // A complete network circuit can start inside a station. Load real
    // scenery from both sides of its seam, not just the companion rails.
    if(route.useNetwork&&route.wrapLoop){if(lo<0)add(total+lo,total);if(hi>total)add(0,hi-total);}
    const distance=i=>{const d=Math.abs(Math.min(total,Math.max(0,SCENE_START+(i+.5)*CHUNK_METRES))-s);return route.useNetwork&&route.wrapLoop?Math.min(d,Math.abs(total-d)):d};
    const ordered=[...indices].sort((a,b)=>distance(a)-distance(b)).slice(0,MAX_SCENE_CHUNKS);
    const extra=companionChunks(s,day,ordered);
    // Load the nearest supporting rail early, without delaying the two
    // nearest complete scenery chunks or exceeding the shared cache cap.
    return [...ordered.slice(0,2),...extra.slice(0,2),...ordered.slice(2),...extra.slice(2)];
}
function ensureChunks(s,day,budget){
    const wanted=neededChunks(s,day),keep=new Set(wanted);
    // Evict obsolete geometry before uploading replacements so the memory
    // ceiling stays bounded even when jumping to another departure station.
    for(const [key,ch] of chunkCache)if(!keep.has(key)){gl.deleteBuffer(ch.buffer);staticCount-=ch.count;chunkCache.delete(key)}
    for(const key of wanted){if(!chunkCache.has(key)&&budget>0&&chunkCache.size<MAX_SCENE_CHUNKS){(typeof key==='string'?buildCompanionChunk(key):buildSceneChunk(key));budget--}}
    return wanted;
}
function buildScene(){
    clearChunks();
    let day=sceneDay(state.s);
    ensureChunks(state.s,day,4);
}
function drawScene(s,day){
    const wanted=ensureChunks(s,day,1);
    for(const key of wanted){let ch=chunkCache.get(key);if(ch)drawBuffer(ch.buffer,ch.count)}
    drawNetwork(s,day);
}
function buildCompanionChunk(key){
    scene=[];
    const index=Number(key.slice(1)),start=Math.max(0,SCENE_START+index*CHUNK_METRES),end=Math.min(total,SCENE_START+(index+1)*CHUNK_METRES);
    for(let s=start;s<end;s+=4){
        const e=Math.min(s+4,end);
        for(const r of railPieces(s,e)){
            sweptPrism(s,e,[r.from.x-2.1,r.from.x+2.1,r.from.y-.48,r.from.y-.13],[r.to.x-2.1,r.to.x+2.1,r.to.y-.48,r.to.y-.13],[.28,.28,.26],false,2);
            driveRail(s,e,r,[.26,.19,.13]);
        }
    }
    const data=new Float32Array(scene),buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    const count=data.length/STRIDE;chunkCache.set(key,{buffer,count});staticCount+=count;scene=[];
}
function buildSceneChunk(index){
    scene=[]; const base=SCENE_START+index*CHUNK_METRES,start=route.wrapLoop?Math.max(0,base):base,end=Math.min(base+CHUNK_METRES,route.wrapLoop?total:total+160);
// Draw both real connecting paths of the inferred scissors crossover.
const crossover=route.terminalReturn?.kind==='crossover'?route.terminalReturn:null;
if(crossover)for(let s=Math.max(start,crossover.lo);s<Math.min(end,crossover.hi);s+=2){
    const e=Math.min(s+2,end,crossover.hi);
    for(const alt of [false,true]){
        const project=(at,x,y)=>{const p=BNSDriveRoute.terminalCrossoverPose(route,at,alt);return [p.x+p.rx*x,elevation(at)+y,p.z+p.rz*x];};
        for(const x of [-RAIL_CENTRE,RAIL_CENTRE]){
            worldPrism(project,s,e,x-.075,x+.075,.055,.17,[.35,.28,.23],1);
            worldPrism(project,s,e,x-.041,x+.041,.08,.24,[.72,.72,.68],1);
        }
        if(e-s>.48)worldPrism(project,s+.25,s+.48,-1.20,1.20,0,.115,[.26,.19,.13],3);
    }
}
// Track actual emitted deck intervals in this chunk. A platform prop
// belongs to the chunk containing its entire footprint, not the station
// marker's chunk. Never spawn anything on an inferred or absent deck.
const platformDecks=new Map(),platformObjects=[],deckKey=(st,x)=>st.s+':'+x;
function recordDeck(st,x,lo,hi,height){
 const key=deckKey(st,x),ranges=platformDecks.get(key)||[],last=ranges.at(-1);
 if(last&&Math.abs(last.hi-lo)<.001&&last.height===height.deck)last.hi=hi;else ranges.push({lo,hi,height:height.deck,type:height.type});
 platformDecks.set(key,ranges);
}
function onDeck(kind,st,x,s,margin){
 const key=deckKey(st,x),lo=s-margin,hi=s+margin;
 const range=platformDecks.get(key)?.find(r=>r.lo<=lo+.001&&r.hi>=hi-.001);
 if(!range)return false;
 platformObjects.push({kind,key,lo,hi,height:range.height});return true;
}
const steel=[.37,.44,.45],steelDark=[.18,.23,.26],concrete=[.53,.53,.49],roof=[.33,.42,.44],wall=[.42,.45,.43],ballast=[.28,.28,.26],tie=[.26,.19,.13],warning=[.92,.7,.16],walk=[.55,.54,.49],lamp=[.98,.94,.81];
// Split mesh intervals at actual deck boundaries. Never extend a
// platform slab over the first metres of a junction after the plan ends.
const platformBoundaries=route.platformPlans?[...route.platformPlans.values()].flatMap(ps=>ps.flatMap(p=>[p.lo,p.hi])).filter(s=>s>start&&s<end):[];
// Stop the tunnel ceiling and open-cut mesh at the exact physical portal,
// not at a chunk-relative four-metre sampling boundary.
const terrainBoundaries=route.terrain==='auto'?(route.environmentTransitions||[]).flatMap(t=>[t.at,t.rampLo,t.rampHi,t.surfaceAt]).filter(s=>s>start&&s<end):[];
for(let s=start;s<end;){
 let e=Math.min(s+4,end,...route.turnbackStops.filter(st=>st.s>s+.00001).map(st=>st.s),...platformBoundaries.filter(at=>at>s+.00001),...terrainBoundaries.filter(at=>at>s+.00001));
 let middle=(s+e)/2;sceneAnchor=middle;
 let y=elevation(middle),profile=sceneProfile(middle),under=profile.kind==='tunnel',station=profile.station;
 let {tracks,platforms}=profile,pa=sceneProfile(s),pb=sceneProfile(e);
 let [leftA,rightA]=corridorBounds(pa),[leftB,rightB]=corridorBounds(pb);
 sweptFlat(s,e,[pa.left,pa.right],[pb.left,pb.right],-.125,ballast,false,2);
 const rs=Math.max(s,route.trackStart),re=Math.min(e,route.trackEnd);
 if(re-rs>.001){
    if(!route.useNetwork)for(const r of railPieces(rs,re))driveRail(rs,re,r,tie);
    else for(const [a,b] of [[rs,Math.min(re,0)],[Math.max(rs,total),re]])if(b>a+.001&&
        !(b<=0&&(route.partialStart||route.mixedStart||route.advancedStart||route.fanStart||route.network.before?.length))&&
        !(a>=total&&(route.partialEnd||route.mixedEnd||route.advancedEnd||route.fanEnd||route.network.after?.length)))
        for(const r of railPieces(a,b))driveRail(a,b,r,tie);
 }
 if(under){let [left,right]=corridorBounds(profile),roofA=tunnelRoof(pa),roofB=tunnelRoof(pb);
 const junction=BNSDriveRoute.nearNetworkJunction(route,middle,68);
 // A junction can lie under a station marker, but its clear, fully
 // joined four-track platform area is still a proper station hall.
 // Test exterior walls separately, against actual nearby running rails.
 const sharedHall=station&&route.useNetwork&&(route.network.sharedStationFans.has(station.node??station.id)||route.network.terminalFans.has(station.node??station.id));
 const hall=(profile.layout==='four'||profile.layout==='advanced'||sharedHall&&profile.layout==='double')&&platforms.length>0&&pa.layout===profile.layout&&pb.layout===profile.layout;
 for(const side of [-1,1]){
    const aa=side<0?leftA:rightA,bb=side<0?leftB:rightB,mm=side<0?left:right;
    // Station walls are independent: keep each safe wall, not an entire
    // wall-free fan. The swept volume still checks every physical rail.
    if(junction&&!hall&&!station)continue;
    if(route.useNetwork&&(!BNSDriveRoute.platformClear(route,s,aa,1.85)||
       !BNSDriveRoute.platformClear(route,middle,mm,1.85)||!BNSDriveRoute.platformClear(route,e,bb,1.85)))continue;
    const wallSpan=side<0?[-.35,0]:[0,.35];
    if(!sweptStructureClear(s,e,[aa-.15,aa+.15,-.4,roofA+.09],[bb-.15,bb+.15,-.4,roofB+.09]))continue;
    sweptPrism(s,e,[aa+wallSpan[0],aa+wallSpan[1],-.4,roofA+.09],[bb+wallSpan[0],bb+wallSpan[1],-.4,roofB+.09],wall,false,16);
    // All wall trim, cable channels and station tiles use the identical
    // swept boundary, not a second, unrelated mid-segment offset.
    for(const [h,c] of [[.54,[.22,.21,.17]],[1.92,[.11,.15,.16]],[2.22,[.21,.18,.14]],[3.85,[.23,.24,.22]]]){
       const x=-side*.06;
       sweptPrism(s,e,[aa+x-.05,aa+x+.05,h,h+.10],[bb+x-.05,bb+x+.05,h,h+.10],c,false,3);
    }
    const drainage=-side*.32;
    sweptPrism(s,e,[aa+drainage-.22,aa+drainage+.22,-.19,.12],[bb+drainage-.22,bb+drainage+.22,-.19,.12],[.33,.34,.31],false,12);
    if(station){
       const band=[[.18,.32,.34],[.21,.32,.49],[.44,.29,.22],[.31,.19,.43],[.35,.41,.26]][Math.floor(noise(station.s)*5)];
       const x=-side*.025;
       sweptPrism(s,e,[aa+x-.025,aa+x+.025,1.22,3.26],[bb+x-.025,bb+x+.025,1.22,3.26],[.76,.75,.67],false,17);
       sweptPrism(s,e,[aa+x-.04,aa+x+.04,3.23,3.43],[bb+x-.04,bb+x+.04,3.23,3.43],band,false,17);
    }
 }
 const wide=junction&&!hall?10:0;
 sweptPrism(s,e,[leftA-.35-wide,rightA+.35+wide,roofA,roofA+.27],[leftB-.35-wide,rightB+.35+wide,roofB,roofB+.27],[.32,.34,.34],false,16);
 sweptFlat(s,e,[leftA-wide,rightA+wide],[leftB-wide,rightB+wide],-.35,[.24,.24,.22],false,2);
 }else if(profile.kind==='cut'){
 // Ground exists only OUTSIDE the trench. Rail bed follows grade;
 // retaining-wall tops stay at the surrounding street level.
 const topA=Math.max(0,-1.05-elevation(s)),topB=Math.max(0,-1.05-elevation(e));
 const fenceA=clamp((-elevation(s)-.65)/2,0,1),fenceB=clamp((-elevation(e)-.65)/2,0,1);
 // At a network split, daylight must extend to neighbouring tracks,
 // too. Subdivide only an intersecting ground strip, leaving a narrow
 // opening over the actual rail envelopes instead of burying a branch.
 const cutGround=(a,b)=>{
    if((route.terrain==='open_cut'||profile.environment==='open_cut')&&route.useNetwork){
        const corners=[point(s,a[0],-1.4,true),point(s,a[1],-1.4,true),point(e,b[1],-1.4,true),point(e,b[0],-1.4,true)];
        if(!BNSDriveRoute.structureClear(route,corners,corners)){
            if(Math.max(a[1]-a[0],b[1]-b[0])>2){
                const x=(a[0]+a[1])/2,z=(b[0]+b[1])/2;
                cutGround([a[0],x],[b[0],z]);cutGround([x,a[1]],[z,b[1]]);
            }
            return;
        }
    }
    sweptFlat(s,e,a,b,-1.4,[.38,.42,.32],true,14);
 };
 cutGround([-70,leftA-.28],[-70,leftB-.28]);
 cutGround([rightA+.28,70],[rightB+.28,70]);
 sweptFlat(s,e,[leftA,rightA],[leftB,rightB],-.34,[.27,.28,.25],false,2);
 for(const side of [-1,1]){
    let aa=side<0?leftA:rightA,bb=side<0?leftB:rightB;
    if(!sweptStructureClear(s,e,[aa-.36,aa+.36,-.4,topA+.93*fenceA],[bb-.36,bb+.36,-.4,topB+.93*fenceB]))continue;
    sweptPrism(s,e,[aa-.28,aa+.28,-.4,topA],[bb-.28,bb+.28,-.4,topB],concrete,false,12);
    sweptPrism(s,e,[aa-.36,aa+.36,topA,topA+.13*fenceA],[bb-.36,bb+.36,topB,topB+.13*fenceB],steelDark);
    sweptPrism(s,e,[aa-.035,aa+.035,topA+.86*fenceA,topA+.93*fenceA],[bb-.035,bb+.035,topB+.86*fenceB,topB+.93*fenceB],steel);
    if(fenceA+fenceB>.02)box((s+e)/2,(aa+bb)/2,(topA+topB)/2,.085,.455*(fenceA+fenceB),.085,steelDark);
 }
 }else if(profile.kind==='street'){
 // Street-running rail is embedded in pavement; railheads remain exposed.
 sweptFlat(s,e,[-70,70],[-70,70],-1.4,[.38,.40,.37],true,14);
 sweptPrism(s,e,[leftA,rightA,-.35,.115],[leftB,rightB,-.35,.115],[.30,.31,.32],false,10);
 }else if(profile.kind==='water'){
 // Wide water background, narrow rock/steel causeway and two catwalks.
 // World-space ripple material is independent of chunk and travel direction.
 flat(s,e,-300,300,-2.25,[.25,.40,.43],true,15);
 // Low marsh silhouettes beyond the right-of-way. Procedural islands
 // give the crossing a coast-like horizon; no copied imagery or map mesh.
 for(let side of [-1,1]){
    const phase=(s+side*311)/140,spread=Math.max(0,Math.sin(phase)+.26);
    if(spread>.35){let inner=side*(88+17*Math.cos(phase*.7)),outer=inner+side*(20+66*spread);
      flat(s,e,Math.min(inner,outer),Math.max(inner,outer),-2.09,[.38,.43,.29],true,14);
      if(Math.floor(s/4)%7===0)box(s+2,inner+side*2,-2.1,2,.65,2.9,[.40,.45,.25],true,14);
    }
 }
 prism(s,e,-6.1,2.9,-.72,-.13,[.35,.39,.38],false,12);
 for(let x of [-6.05,2.65]){
 prism(s,e,x-.40,x+.40,-.08,.08,[.48,.50,.47],false,5);
 for(let h of [.45,.95])prism(s,e,x-.045,x+.045,h,h+.07,steelDark);
 box(s+2,x,.06,.09,.98,.09,steelDark);
 }
 for(let x of tracks)for(let side of [-.37,.37])prism(s,e,x+side-.045,x+side+.045,.10,.22,[.43,.37,.29],false,1);
 // Riprap shoulders interrupt the long water crossing without inventing
 // a surveyed bridge plan. Alternating narrow embankment patches.
 if(Math.floor((s+3600)/120)%4!==0){
 prism(s,e,-7.9,4.7,-2.25,-1.5,[.37,.38,.34],true,2);
 for(let x of [-6.8,3.85])box(s+1.8,x,-1.7,1.25,.48,2.2,[.43,.44,.40],true,2);
 }
 }else{
 sweptFlat(s,e,[-70,pa.left],[-70,pb.left],-1.4,[.37,.41,.32],true,14);
 sweptFlat(s,e,[pa.right,70],[pb.right,70],-1.4,[.36,.40,.31],true,14);
 if(y>-.85) sweptFlat(s,e,[pa.left,pa.right],[pb.left,pb.right],-1.4,[.28,.3,.27],true,10);
 else sweptFlat(s,e,[pa.left,pa.right],[pb.left,pb.right],-.32,[.28,.3,.27],false,2);
 if(surfaceMode(s+2)){sweptPrism(s,e,[pa.left,pa.right,-.48,-.14],[pb.left,pb.right,-.48,-.14],ballast,false,2);
 if(profile.kind!=='open'&&profile.kind!=='coastal')for(let x of [profile.right+.4,profile.left-.05]){
    // An open-air low curb is a boarding surface, not a fenced rail
    // yard. The outside platform railing remains; keep its boarding
    // edge free of the ordinary trackside fence.
    if(profile.platformEntries.some(p=>p.height.type==='low'&&Math.abs(p.x-x)<2.6)||!clearOfLoop(s+2,x,1.9))continue;
    box(s+2,x,.12,.085,.83,.085,steelDark);prism(s,e,x-.045,x+.045,.92,.99,steelDark);}}
 else{let left=profile.left-.18,right=profile.right+.45,mid=(left+right)/2;
 // Keep viaduct steel below the ballast surface, including crossover track.
 prism(s,e,left,right,-1.12,-.24,steelDark);
 for(let x of [left+.14,right-.14]){if(!clearOfLoop(s+2,x,1.0))continue;prism(s,e,x-.19,x+.19,-.1,.72,steel);prism(s,e,x-.23,x+.23,.66,.77,steel);}
 flat(s,e,left-3,right+2.3,-1.32,[.23,.26,.27],true,10);flat(s,e,mid-.04,mid+.04,-1.29,[.76,.67,.29],true);
 for(let x of [left-4.25,right+3.45]){flat(s,e,x-1,x+1,-1.27,[.50,.51,.45],true,5);box(s+2,x,-1.4,.18,.22,4,[.57,.56,.51],true,12)}
 }}
 if(station){for(const entry of profile.platformEntries){
    const {x,key,plan,height}=entry,shift=height.deck-1.14,terminalIsland=route.useNetwork&&route.network.terminals.get(station.node??station.id)?.count>1;
    const a=plan?Math.max(s,plan.lo):s,b=plan?Math.min(e,plan.hi):e;
    const aa=plan?BNSDriveRoute.platformOffsetAt(route,a,plan):x,bb=plan?BNSDriveRoute.platformOffsetAt(route,b,plan):x;
    if(b-a<.001||!Number.isFinite(aa)||!Number.isFinite(bb))continue;
    if(!sweptStructureClear(a,b,[aa-1.72,aa+1.72,-.35,height.top],[bb-1.72,bb+1.72,-.35,height.top]))continue;
    recordDeck(station,key,a,b,height);
    // The slab, tactile strips, canopy and platform roof share the same
    // two actual cross-sections. A curved platform cannot detach from its
    // wall or run across a neighbouring track.
    const deckPrism=(x0,x1,y0,y1,c,mat=0)=>sweptPrism(a,b,[aa+x0,aa+x1,y0,y1],[bb+x0,bb+x1,y0,y1],c,false,mat);
    const deckFlat=(x0,x1,y,c,mat=0)=>sweptFlat(a,b,[aa+x0,aa+x1],[bb+x0,bb+x1],y,c,false,mat);
    const x0=-1.72,x1=1.72;
    deckPrism(x0,x1,-.35,height.deck-.01,concrete,12);deckFlat(x0,x1,height.deck-.003,walk,5);
    deckPrism(x>0?x0:x1-.33,x>0?x0+.33:x1,height.deck,height.top,warning,11);
    if(terminalIsland||plan?.railSide==='island'||!plan&&(profile.layout==='four'||profile.layout==='outside-express')&&station.served)
        deckPrism(x>0?x1-.33:x0,x>0?x1:x0+.33,height.deck,height.top,warning,11);
    if(!under){
        const inside=x>0?x0:x1,outside=x>0?x1:x0;
        deckPrism(inside-.07,inside+.07,4.2+shift,4.46+shift,steelDark);
        deckPrism(outside-.07,outside+.07,4.53+shift,4.78+shift,steelDark);
        const p=point(a,aa+x0,(x>0?4.36:4.70)+shift),q=point(a,aa+x1,(x>0?4.70:4.36)+shift),r=point(b,bb+x1,(x>0?4.70:4.36)+shift),t=point(b,bb+x0,(x>0?4.36:4.70)+shift);
        quad(p,q,r,t,roof,13);quad(vadd(t,[0,.08,0]),vadd(r,[0,.08,0]),vadd(q,[0,.08,0]),vadd(p,[0,.08,0]),shade(roof,1.2),13);
        if(!terminalIsland&&plan?.railSide!=='island'){
            deckPrism(outside-.06,outside+.06,1.17+shift,1.27+shift,steelDark);deckPrism(outside-.06,outside+.06,2.18+shift,2.28+shift,steel);deckPrism(outside-.035,outside+.035,1.68+shift,1.73+shift,steel);
        }
    }else deckPrism(x0,x1,5.35,5.46,[.5,.51,.49],12);
 }}
 sceneAnchor=null;s=e;
}
for(let s=start;s<end;s+=8){let y=elevation(s),p=sceneProfile(s),under=p.kind==='tunnel',station=p.station;
 if(under){
    let [left,right]=corridorBounds(p),roofHeight=tunnelRoof(p);
    // Three rows separate the four tracks; wide express/local gaps need
    // supports just as much as the narrower middle gap. Never put a column
    // in a turnout clearance envelope, or duplicate the platform columns.
    if(sweptStructureClear(s-.19,s+.19,[left,right,roofHeight-.40,roofHeight-.02],[left,right,roofHeight-.40,roofHeight-.02]))box(s,(left+right)/2,roofHeight-.40,right-left,.38,.38,steelDark);
    let column=x=>{let height=roofHeight-.05;if(!sweptStructureClear(s-.32,s+.32,[x-.25,x+.25,-.08,height],[x-.25,x+.25,-.08,height]))return;box(s,x,-.08,.18,height,.26,steel);box(s,x-.13,-.08,.045,height,.43,steelDark);box(s,x+.13,-.08,.045,height,.43,steelDark);box(s,x,-.05,.49,.21,.64,steelDark);};
    // A station may be inside the junction envelope. Separator columns
    // still need individual clearance, not blanket suppression.
    if(!(route.terminalReturn?.kind==='crossover'&&s>=route.terminalReturn.lo-4&&s<=route.terminalReturn.hi+4)&&(!BNSDriveRoute.nearNetworkJunction(route,s,68)||p.layout==='four'&&p.platforms.length||station)){
        for(const x of BNSDriveRoute.separatorColumns(route,s))if(!route.useNetwork||BNSDriveRoute.platformClear(route,s,x,1.85))column(x);
        if(!station){column(left+.2);column(right-.2);}
    }
    if(station){for(const {x,key} of p.platformEntries){if(!onDeck('ceiling light',station,key,s,1.5))continue;box(s,x,5.18,.55,.16,3.0,[.20,.23,.22]);box(s,x,5.13,.41,.07,2.7,lamp,false,8);}}
    else if(Math.round((s-SCENE_START)/8)%3===0){
      for(let x of [left+.24,right-.24]){box(s,x,3.72,.24,.33,.55,steelDark);box(s,x,3.73,.25,.17,.39,[.72,.78,.69],false,8);}
    }
 }else if(p.kind==='water'){
    for(let x of [-4.6,1.2]){box(s,x,-2.25,.85,Math.max(.3,y+1.55),.86,concrete,true,12);}
    box(s,-1.7,-.92,8.5,.48,.50,steelDark);
    for(let x of [-6.05,2.65])beam(point(s,x,-.74),point(s,-1.7,-2.0),.16,steelDark);
 }
 else if(!surfaceMode(s)&&y>1){
    let mid=(p.left+p.right)/2;
    for(let x of p.layout==='three'?[mid-3.3,mid+3.3]:[mid]){
       box(s,x,-1.4,.69,y+.67,.79,steelDark,true);box(s,x,-1.4,.94,.6,1.12,concrete,true,12);
    }
    box(s,mid,-.93,p.right-p.left+.7,.55,.63,steel);
    for(let x of [p.left,p.right]){beam(point(s,x,-.95),point(s,mid,-3.5),.16,steelDark);box(s,x,-.93,.26,.83,.21,steelDark)}
 }
 if(station){for(const {x:center,key,height} of p.platformEntries){if(!onDeck('platform fixtures',station,key,s,3.2))continue;let outward=center>0?1:-1,x=center+outward*((p.layout==='four'||p.layout==='outside-express')&&station.served?.25:1.05),inside=x-outward*2.5;
 const shift=height.deck-1.14,roofShift=under?0:shift;
 // The platform sets the footing for furniture and people. Outdoor
 // shelters move with it; tunnel beam/ceiling heights stay rail-relative.
 box(s,x,1.13+shift,.23,3.45+roofShift-shift,.23,steel);box(s,x,1.13+shift,.5,.12,.5,steelDark);box(s,x,1.29+shift,.29,.12,.29,steel);box(s,x,4.12+roofShift,.37,.24,.38,steel);
 if(!under){box(s,x-outward*1.2,4.2+shift,2.6,.14,.17,steel);beam(point(s,x,3.15+shift),point(s,inside,4.33+shift),.12,steel);beam(point(s,x,4.2+shift),point(s+3,inside,4.44+shift),.075,steel);box(s,x,1.15+shift,.06,1.05,.12,steel);box(s,x+outward*.45,1.15+shift,.08,1.05,.08,steelDark);}
 box(s,x-outward*.9,4.11+roofShift,.4,.14,4.75,steelDark);box(s,x-outward*.9,4.08+roofShift,.28,.065,4.55,lamp,false,8);
 if(Math.round((s-SCENE_START)/8)%5===2){ // bench / furniture
  let xx=x-outward*.45;box(s,xx,1.56+shift,.75,.13,3.0,[.38,.26,.16],false,3);box(s,xx+outward*.33,1.66+shift,.12,.54,3.0,[.39,.28,.18],false,3);for(let q of [-1.1,1.1]){box(s+q,xx,1.15+shift,.10,.44,.10,steelDark)}
 }
 if(Math.round((s-SCENE_START)/8)%7===0){box(s+1,x,1.51+shift,.37,.65,.35,[.62,.19,.10]);box(s+1,x-outward*.18,1.67+shift,.05,.25,.23,[.85,.75,.56]);}
 }
 }
}
for(let s=start;s<end;s+=24){let p=sceneProfile(s);if(p.kind==='tunnel'||p.kind==='water')continue;
 // A rigid building, road or fence must never be swept across the
 // instantaneous 180-degree change of heading at a terminal.
 if(route.turnbackStops.some(st=>Math.abs(st.s-s)<34))continue;
 if(p.kind==='airport'){
    for(let side of [-1,1]){
        const a=side<0?-70:11,b=side<0?-11:70;
        flat(s-11,s+11,a,b,-1.37,[.31,.34,.34],true,10);
        // Low service hangars set back from the guideways; leave a broad
        // view of the real branching airport network, not a city canyon.
        const x=side*(40+noise(s+side*19)*12),w=12+noise(s+side)*6,l=19,h=3.8+noise(s+side+5)*2.8;
        if(Math.floor(s/24+side+800)%4===0&&clearOfLoop(s,x,Math.hypot(w,l)/2+3)){
            box(s,x,-1.4,w,h,l,[.56,.59,.59],true,12);
            box(s,x,h-1.4,w+.3,.28,l+.3,[.38,.42,.43],true,12);
            for(let z of [-4,4])box(s+z,x-side*w/2,-1.39,.15,3.0,6,[.24,.30,.32],true,12);
        }
        if(Math.floor(s/24+side+800)%3===0&&clearOfLoop(s,side*15,3.2)){
            box(s,side*15,-1.38,.13,5.2,.13,steelDark,true);
            box(s,side*15,3.8,.8,.15,.26,lamp,true,8);
        }
    }
    continue;
 }
 for(let side of [-1,1]){let n=s+side*31,isSurface=surfaceMode(s),coastal=p.kind==='coastal',open=p.kind==='open'||p.kind==='cut',low=coastal||open||p.kind==='queens';
 let x=side*(open?31:coastal?19:isSurface?18:17)+(side===-1?-3:0),h=low?p.kind==='queens'?7.5+noise(n)*9:3.8+noise(n)*6:isSurface?4+noise(n)*9:10+noise(n)*29,w=coastal?8+noise(n+1)*5:10+noise(n+1)*5,l=coastal?10+noise(n+2)*6:17+noise(n+2)*5;
 if(open||coastal){
   // Fenced right of way, grass and vegetation; sparse low structures.
   let [lft,rgt]=corridorBounds(p),fence=p.kind==='cut'?(side<0?lft-.7:rgt+.7):side*(side<0?8.3:5.8);
   for(let q=-10;q<=10;q+=5){box(s+q,fence,-1.37,.11,1.75,.11,steelDark,true);for(let ht of [-.99,.22])prism(s+q,s+q+5,fence-.025,fence+.025,ht,ht+.045,steelDark,true);
     for(let k=0;k<5;k++){beam(point(s+q+k,fence,-.97,true),point(s+q+k+1,fence,.22,true),.018,steelDark);beam(point(s+q+k,fence,.22,true),point(s+q+k+1,fence,-.97,true),.018,steelDark);}
   }
   for(let j=0;j<3;j++){let tx=side*(Math.max(12,Math.abs(fence)+2)+noise(n+j)*8),ts=s-8+j*7;
    tree(ts,tx,n+j,.84+noise(n+j+4)*.48);}
   if(open&&noise(n+8)>.22||coastal&&noise(n+8)>.79)continue;
 }if(!clearOfLoop(s,x,Math.hypot(w,l)/2+2.2))continue;let brick=noise(n+8)>.32;let color=brick?[.49+noise(n+3)*.15,.30+noise(n+4)*.16,.24+noise(n+5)*.11]:[.61,.57,.48];
 if(p.kind!=='cut'&&(Math.floor(s/24)+side+90)%6===0){flat(s-10,s+10,side>0?4:-58,side>0?58:-8,-1.29,[.26,.28,.27],true,10);for(let j=0;j<6;j++)flat(s-9+j*1.6,s-8.4+j*1.6,side>0?4.5:-13,side>0?9.8:-7.9,-1.27,[.76,.75,.68],true);continue;}
 box(s,x,-1.4,w,h,l,color,true,brick?4:12);
 if(coastal&&noise(n+2)>.37){
    let y=h-1.4,ridge=y+2.15;
    quad(point(s-l/2,x-w/2-.30,y,true),point(s+l/2,x-w/2-.30,y,true),point(s+l/2,x,ridge,true),point(s-l/2,x,ridge,true),[.30,.28,.26],13);
    quad(point(s-l/2,x,ridge,true),point(s+l/2,x,ridge,true),point(s+l/2,x+w/2+.30,y,true),point(s-l/2,x+w/2+.30,y,true),[.33,.31,.29],13);
    for(let side of [-1,1])tri(point(s+side*l/2,x-w/2,y,true),point(s+side*l/2,x+w/2,y,true),point(s+side*l/2,x,ridge,true),color,4);
 }else{box(s,x,h-1.4,w+.45,.32,l+.45,shade(color,.82),true);box(s,x,h-1.07,w*.7,.13,l*.78,[.32,.33,.32],true,12);if(!low)box(s+3,x,h-1.0,2.2,1.5,3.1,[.38,.38,.34],true,12);}
 let face=x-side*(w/2+.04);
 for(let floor=2.45;floor<h-1;floor+=3.1){box(s,face, floor-1.5,.15,.11,l+.12,shade(color,.83),true);
 for(let z=-l/2+1.7;z<l/2-1;z+=2.75){let f=floor-1.35;windowPanel(s+z,face-side*.055,f-.07,1.85,1.65,[.31,.30,.26],true,0);windowPanel(s+z,face-side*.075,f,1.68,1.48,noise(n+floor+z)>.81?[.79,.66,.38]:[.21,.34,.42],true,7);windowPanel(s+z,face-side*.085,f-.03,1.83,.09,[.65,.62,.52],true,0);windowPanel(s+z,face-side*.091,f+.73,1.7,.05,[.22,.25,.25],true,0);windowPanel(s+z,face-side*.091,f,.055,1.48,[.2,.24,.24],true,0);}}
 if(!isSurface&&!coastal&&!open){let fx=face-side*.10;for(let j=-1;j<=1;j++){box(s+j*4.5,fx,-1.26,.06,2.1,2.8,[.16,.28,.33],true,7);box(s+j*4.5,fx-side*.02,.92,.09,.18,2.9,[.45,.40,.31],true)}box(s+5,side*8.7,-1.36,.16,6.6,.16,[.25,.33,.32],true);box(s+5,side*8.24,5.17,1.0,.18,.32,lamp,true,8);}
 else if(!open&&!coastal&&clearOfLoop(s+6,side*9.5,2.8)){tree(s+6,side*9.5,n,1.12);}
 if(!isSurface&&!low){let x2=side*(35+noise(n+7)*13);box(s+8,x2,-1.4,15,18+noise(n+10)*39,19,[.48,.48,.44],true,4);}
 else if(!isSurface&&(coastal||p.kind==='queens')&&noise(n+11)>.68){
   let xx=side*(38+noise(n+5)*13),hh=13+noise(n+12)*13,ww=12;
   box(s+5,xx,-1.4,ww,hh,14,[.55,.46,.36],true,4);
   box(s+5,xx,hh-1.4,ww+.3,.24,14.3,[.33,.35,.34],true,12);
   for(let y=1.8;y<hh-2;y+=3.2)for(let z=-4;z<6;z+=3)windowPanel(s+5+z,xx-side*(ww/2+.035),y,1.3,1.45,[.23,.33,.37],true,7);
 }
 }
}
for(const st of route.visualStations){let s=st.s;if(s<start-90||s>end+90)continue;let p=sceneProfile(s);
 for(let key of route.platformPlans?[...new Set((route.platformPlans.get(st.s)||[]).map(p=>p.x))]:p.platforms){
 const entryAt=at=>sceneProfile(at).platformEntries.find(p=>p.key===key);
 for(let q of (route.platformPlans?[-24,0,24]:[-48,-16,16,48])){
    const at=s+q,entry=entryAt(at);if(!entry||at<=route.trackStart+4||at>=route.trackEnd-4||!onDeck('sign',st,key,at,3.2))continue;
    const side=entry.x>0?1:-1;signAt(at,entry.x+side*.83,st,side,entry.height.deck);
 }
 for(let j=0;j<5;j++){
    const z=s-42+19*j,entry=entryAt(z);if(!entry)continue;
    const side=entry.x>0?1:-1,xx=entry.x-side*.45+.5*noise(s+j+side);
    if(z>route.trackStart+2&&z<route.trackEnd-2&&noise(s+j*3+side)>.23&&onDeck('person',st,key,z,.5))person(z,xx,j+3*side,entry.height.deck);
 }
 }

}
for(let i=0;i<route.stopMarkers.length;i++){
    const marker=route.stopMarkers[i],st=route.stops[i],s=marker.s;
    if(marker.duplicate||s<start||s>=end)continue;
    // A stop board shares the exact braking/door target, not the station
    // centre. Reverse-direction trips independently choose the far edge.
    if(st.turnback)sceneAnchor=s>0?s-.01:s+.01;
    const sides=st.turnback&&sceneProfile(s).layout!=='single'?[-5.3,1.67]:[marker.side*1.67];
    for(const x of sides){box(s,x,.13,.08,2.0,.08,steelDark);box(s,x,1.94,.29,.48,.12,[.11,.14,.14]);box(s-.085,x,2.04,.24,.28,.05,[.91,.83,.64],false,8);}
    sceneAnchor=null;
}
    for(const [enabled,at,out] of [[route.terminalEnds.start&&!route.fanStart,route.trackStart+1,-1],[route.terminalEnds.end&&!route.fanEnd,route.trackEnd-1,1]]){
       if(!enabled||at<start||at>=end)continue;
       let p=sceneProfile(at);
       for(const r of p.rails)if(r.y<.4)bumper(at,r.x,out);
       if(p.kind==='tunnel'){let [left,right]=corridorBounds(p);box(at+out*7,(left+right)/2,-.42,right-left+.7,6.3,.6,wall,false,16);}
    }
    const data=new Float32Array(scene),buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    const count=data.length/STRIDE;chunkCache.set(index,{buffer,count,platformDecks,platformObjects});staticCount+=count;scene=[];
}
// Small original faceted vegetation mesh, rather than block-shaped crowns.
function tree(s,x,seed,scale){
 const trunk=point(s,x,-1.4,true),head=point(s,x,-1.4+3.3*scale,true);
 cylBetween(trunk,head,.16*scale,[.36,.29,.21],3,6);
 for(let b=0;b<3;b++){
  let t=b*2.4,center=vadd(head,[Math.cos(t)*.54*scale,(b*.27+.22)*scale,Math.sin(t)*.63*scale]);
  let c=[.23+noise(seed+b)*.08,.36+noise(seed+b+3)*.12,.19+noise(seed+b+7)*.05];
  const at=(lat,lon)=>vadd(center,[Math.cos(lon)*Math.cos(lat)*1.35*scale,Math.sin(lat)*1.55*scale,Math.sin(lon)*Math.cos(lat)*1.27*scale]);
  for(let i=0;i<4;i++)for(let j=0;j<7;j++){
   let a=-Math.PI/2+i*Math.PI/4,b=-Math.PI/2+(i+1)*Math.PI/4,k=j*2*Math.PI/7,l=(j+1)*2*Math.PI/7;
   quad(at(a,k),at(a,l),at(b,l),at(b,k),shade(c,.86+.15*noise(seed+i+j)),14);
  }
 }
}
function windowPanel(s,x,y,w,h,c,abs,mat){quad(point(s-w/2,x,y,abs),point(s+w/2,x,y,abs),point(s+w/2,x,y+h,abs),point(s-w/2,x,y+h,abs),c,mat)}
function person(s,x,n,deck=1.14){let coats=[[.24,.36,.42],[.48,.28,.19],[.27,.35,.25],[.38,.24,.26],[.33,.36,.37]],coat=coats[Math.abs(n)%5], skin=[.60+noise(n)*.18,.44+noise(n)*.09,.31+noise(n)*.07],dark=[.14,.2,.25],y=deck+.02;
 for(let side of [-1,1]){box(s+.035,x+side*.085,y,.13,.10,.29,[.10,.12,.12]);cylBetween(point(s+.01,x+side*.085,y+.10),point(s+.01,x+side*.09,y+.78),.069,dark,0,8);}
 let hip=[point(s-.13,x-.145,y+.76),point(s-.13,x+.145,y+.76),point(s+.13,x+.145,y+.76),point(s+.13,x-.145,y+.76)],sh=[point(s-.12,x-.19,y+1.28),point(s-.12,x+.19,y+1.28),point(s+.12,x+.19,y+1.28),point(s+.12,x-.19,y+1.28)];for(let i=0;i<4;i++)quad(hip[i],hip[(i+1)%4],sh[(i+1)%4],sh[i],coat);quad(...sh,shade(coat,1.05));
 for(let side of [-1,1]){cylBetween(point(s+.015,x+side*.22,y+1.24),point(s+.01,x+side*.24,y+.83),.064,coat,0,8);cylBetween(point(s+.01,x+side*.24,y+.83),point(s+.01,x+side*.24,y+.74),.046,skin,0,8);}
 cylBetween(point(s+.02,x,y+1.28),point(s+.02,x,y+1.38),.055,skin,0,8);
 let cen=point(s+.02,x,y+1.47),radx=.114;for(let i=0;i<6;i++){let t0=-Math.PI/2+i*Math.PI/6,t1=t0+Math.PI/6;for(let j=0;j<10;j++){let a=j*2*Math.PI/10,b=a+2*Math.PI/10;let p=(t,theta)=>vadd(cen,[radx*Math.cos(t)*Math.cos(theta),.151*Math.sin(t),radx*Math.cos(t)*Math.sin(theta)]);quad(p(t0,a),p(t0,b),p(t1,b),p(t1,a),i>=4?[.19,.15,.12]:skin);}}
}
// All detailed models and passenger cameras use the same rigid car transform.
function fleetUnitTransform(s,v,train=state,oriented=true){
 const {unit,offset}=v,mid=s-offset,A=vehiclePose(s,mid,train),
   a=vehiclePose(s,mid-unit.poseHalf,train).p,b=vehiclePose(s,mid+unit.poseHalf,train).p;
 let f=norm([b[0]-a[0],0,b[2]-a[2]]);
 if(!Math.hypot(f[0],f[2]))f=A.f;
 const r=[-f[2],0,f[0]],slope=(b[1]-a[1])/(2*unit.poseHalf),dir=oriented?v.facing:1;
 return (x,y,z)=>[A.p[0]+dir*(r[0]*x+f[0]*z),A.p[1]+y+dir*z*slope,A.p[2]+dir*(r[2]*x+f[2]*z)];
}
// Cache local geometry by model, cab role and quantized door position.
 // Moving vehicles transform cached vertices rather than rebuilding every seat,
 // window frame and truck at every simulation frame.
const fleetDetailCache=new Map();
let fleetCacheRoute=null,fleetCacheAtlas='',fleetCacheBytes=0;
function detailedLocal(v,i,count,door,side){
 const unit=v.unit,shape=BNSFleetModels.noseTransform(unit),opened=Math.round(clamp(door,0,1)*24)/24,
   doorSide=opened?side*v.facing:1,leading=i===0&&v.facing===1,trailing=i===count-1&&v.facing===-1,
   openFront=v.facing===1?v.openFront:v.openBack,openBack=v.facing===1?v.openBack:v.openFront,
   leadingEnd=i===0?v.facing:0,trailingEnd=i===count-1?-v.facing:0;
 const atlas=signAtlas.w+':'+signAtlas.h;
 if(fleetCacheRoute!==route||fleetCacheAtlas!==atlas){
   fleetDetailCache.clear();fleetCacheRoute=route;fleetCacheAtlas=atlas;fleetCacheBytes=0;
 }
 const key=[unit.id,opened,doorSide,leading,trailing,openFront,openBack,leadingEnd,trailingEnd].join(':');
 if(fleetDetailCache.has(key)){const mesh=fleetDetailCache.get(key);fleetDetailCache.delete(key);fleetDetailCache.set(key,mesh);return mesh;}
 const previous=scene,glazing=[],pt=shape;scene=[];
function bxl(x,y,z,w,h,l,c,mat=0){let x0=x-w/2,x1=x+w/2,z0=z-l/2,z1=z+l/2;let a=pt(x0,y,z0),b=pt(x1,y,z0),c1=pt(x1,y,z1),d=pt(x0,y,z1),e=pt(x0,y+h,z0),f=pt(x1,y+h,z0),g=pt(x1,y+h,z1),h1=pt(x0,y+h,z1);quad(e,f,g,h1,c,mat);quad(a,b,f,e,shade(c,.91),mat);quad(b,c1,g,f,c,mat);quad(c1,d,h1,g,shade(c,.89),mat);quad(d,a,e,h1,c,mat);quad(a,d,c1,b,shade(c,.78),mat);}
 const q=(a,b,c,d,color,mat)=>quad(pt(...a),pt(...b),pt(...c),pt(...d),color,mat);
 const api={box:bxl,quad:q,rod:(a,b,r,c,m,n)=>cylBetween(pt(...a),pt(...b),r,c,m,n),
    beam:(a,b,w,c,m)=>beam(pt(...a),pt(...b),w,c,m),
    glass:(a,b,c,d)=>{const opaque=scene;scene=glazing;q(a,b,c,d,[.22,.34,.40],19);scene=opaque;},
    sign:(x,y,z,size,e)=>{const {u0,u1,v0,v1}=bulletRect(),a=pt(x-size/2,y,z),b=pt(x+size/2,y,z),c=pt(x+size/2,y+size,z),d=pt(x-size/2,y+size,z);
       quad(b,a,d,c,[1,1,1],9,[[u0,v1],[u1,v1],[u1,v0],[u0,v0]]);}};
 let mesh;
 try{
    BNSFleetModels.draw(unit,{openFront,openBack},api,{door:opened,doorSide,leading,trailing,leadingEnd,trailingEnd});
    mesh={solid:new Float32Array(scene),glass:new Float32Array(glazing)};
 }finally{scene=previous;}
 const bytes=mesh.solid.byteLength+mesh.glass.byteLength;
 while(fleetDetailCache.size&&fleetCacheBytes+bytes>24*1024*1024){
    const first=fleetDetailCache.keys().next().value,entry=fleetDetailCache.get(first);
    fleetCacheBytes-=entry.solid.byteLength+entry.glass.byteLength;fleetDetailCache.delete(first);
 }
 fleetDetailCache.set(key,mesh);fleetCacheBytes+=bytes;
 return mesh;
}
function copyFleetLocal(src,dst,at,pt){
 const p=pt(0,0,0),r=vsub(pt(1,0,0),p),f=vsub(pt(0,0,1),p);
 dst.set(src,at);
 for(let i=0;i<src.length;i+=STRIDE){
   const j=at+i,x=src[i],y=src[i+1],z=src[i+2];
   dst[j]=p[0]+r[0]*x+f[0]*z;dst[j+1]=p[1]+y+f[1]*z;dst[j+2]=p[2]+r[2]*x+f[2]*z;
   const nx=src[i+6],ny=src[i+7],nz=src[i+8]-f[1]*ny;
   const ax=r[0]*nx+f[0]*nz,az=r[2]*nx+f[2]*nz,n=Math.hypot(ax,ny,az)||1;
   dst[j+6]=ax/n;dst[j+7]=ny/n;dst[j+8]=az/n;
 }
}
function detailedTrainMesh(s,door,doorSide,train,units){
 const entries=units.map((v,i)=>({mesh:detailedLocal(v,i,units.length,door,doorSide),pt:fleetUnitTransform(s,v,train)}));
 scene=[];
 // The five interior bogies on the permanently coupled Newark formation
 // follow the shared connection, not separate trucks on each short cabin.
 if(route.fleet.sharedBogie)for(let i=1;i<units.length;i++){
   const a=units[i-1],b=units[i],p=vehiclePose(s,s-a.back,train);
   const pt=(x,y,z)=>[p.p[0]+p.r[0]*x+p.f[0]*z,p.p[1]+y,p.p[2]+p.r[2]*x+p.f[2]*z];
   const api={box:(x,y,z,w,h,l,c,mat)=>worldPrism((at,xx,yy)=>pt(xx,yy,at),z-l/2,z+l/2,x-w/2,x+w/2,y,y+h,c,mat),
     rod:(a,b,r,c,m,n)=>cylBetween(pt(...a),pt(...b),r,c,m,n)};
   BNSFleetModels.airtrainBogie(api,0,Math.min(a.unit.width,b.unit.width));
   const ap=fleetUnitTransform(s,a,train,false),bp=fleetUnitTransform(s,b,train,false);
   beam(ap(0,.61,-a.unit.bodyLength/2),bp(0,.61,b.unit.bodyLength/2),.15,[.22,.24,.25],1);
 }
 // Swept gangway bellows bridge the actual neighbouring rigid car poses.
for(let i=1;i<units.length;i++){
 const a=units[i-1],b=units[i];
 if(!a.openBack||!b.openFront)continue;
 const p=fleetUnitTransform(s,a,train,false),q=fleetUnitTransform(s,b,train,false);
 const width=Math.min(a.unit.width,b.unit.width)*.34,y=.24+a.unit.sill,
  top=y+Math.min(2.06,a.unit.height-a.unit.sill-.36,b.unit.height-b.unit.sill-.36);
 const z1=-a.unit.bodyLength/2,z2=b.unit.bodyLength/2;
 const corner=(t,x,h)=>{const c=p(x,h,z1),d=q(x,h,z2);return c.map((v,j)=>mix(v,d[j],t));};
 for(let j=0;j<6;j++){
   const t=j/6,next=(j+1)/6,ww=width+(j%2?.028:0),nn=width+((j+1)%2?.028:0),
     c=j%2?[.17,.19,.20]:[.095,.11,.12];
   for(const e of [-1,1])quad(corner(t,e*ww,y),corner(next,e*nn,y),corner(next,e*nn,top),corner(t,e*ww,top),c,13);
   quad(corner(t,-ww,top),corner(t,ww,top),corner(next,nn,top),corner(next,-nn,top),c,13);
   quad(corner(t,-width,y),corner(t,width,y),corner(next,width,y),corner(next,-width,y),[.32,.35,.38],18);
 }
}
 const solid=entries.reduce((n,e)=>n+e.mesh.solid.length,scene.length),glass=entries.reduce((n,e)=>n+e.mesh.glass.length,0);
 const mesh=new Float32Array(solid+glass);let a=0,b=solid;
 for(const e of entries){
   copyFleetLocal(e.mesh.solid,mesh,a,e.pt);a+=e.mesh.solid.length;
   copyFleetLocal(e.mesh.glass,mesh,b,e.pt);b+=e.mesh.glass.length;
 }
 mesh.set(scene,a);mesh.opaqueCount=solid/STRIDE;return mesh;
}
function trainMesh(s,door=0,train=state){scene=[];const body=[.68,.72,.72],metal=[.62,.67,.68],dark=[.13,.19,.21],black=[.045,.07,.09],glass=[.12,.25,.30],warm=[.93,.9,.73];
let count=route.carCount,physical=BNSDriveRoute.trafficTrackS(route,train,s),profile=sceneProfile(physical),doorSide=profile.layout==='outside-express'||(route.platformPlans&&profile.platforms.length&&!profile.platforms.some(x=>x>0))?-1:1;
const terminal=ops.terminals.find(z=>!train?.returning&&s>=z.parkedFrom&&s<=z.parkedTo&&z.count>1);
if(terminal)doorSide=(s<=terminal.st.s?1:-1)*(train?.berths?.[terminal.st.s]===1?-1:1);
if(route.fleet.preview&&door>0&&!train?.returning&&!terminal){
 const index=route.stopTargets.findIndex(at=>Math.abs(at-s)<8.5);
 if(index>=0)doorSide=route.stopMarkers[index].side;
}
const units=BNSDriveRoute.fleet.unitsFor(route,train);
if(route.fleet.preview)return detailedTrainMesh(s,door,doorSide,train,units);
for(let i=0;i<count;i++){
 const v=units[i],{unit}=v,pt=fleetUnitTransform(s,v,train,false);
function bxl(x,y,z,w,h,l,c,mat=0){let x0=x-w/2,x1=x+w/2,z0=z-l/2,z1=z+l/2;let a=pt(x0,y,z0),b=pt(x1,y,z0),c1=pt(x1,y,z1),d=pt(x0,y,z1),e=pt(x0,y+h,z0),f=pt(x1,y+h,z0),g=pt(x1,y+h,z1),h1=pt(x0,y+h,z1);quad(e,f,g,h1,c,mat);quad(a,b,f,e,shade(c,.91),mat);quad(b,c1,g,f,c,mat);quad(c1,d,h1,g,shade(c,.89),mat);quad(d,a,e,h1,c,mat);quad(a,d,c1,b,shade(c,.78),mat);}
function slice(y,x0,x1,z0,z1,c,mat){quad(pt(x0,y,z0),pt(x1,y,z0),pt(x1,y,z1),pt(x0,y,z1),c,mat)}
// Rigid car shell with rounded shoulder, ribbed roof and underfloor frame.
bxl(0,.31,0,2.52,.30,15.7,black);bxl(0,.60,0,2.47,.16,15.7,metal,6);bxl(0,.77,0,2.25,.08,15.6,[.42,.43,.40],5);bxl(0,2.96,0,2.66,.16,15.78,body,6);
let profile=[[-1.36,3.01],[-1.27,3.19],[-.92,3.36],[-.52,3.42],[.52,3.42],[.92,3.36],[1.27,3.19],[1.36,3.01]];
for(let k=0;k<profile.length-1;k++){let p=profile[k],q=profile[k+1];quad(pt(p[0],p[1],-7.9),pt(q[0],q[1],-7.9),pt(q[0],q[1],7.9),pt(p[0],p[1],7.9),shade(body,1.04),13);}
for(let zz of [-4.75,4.75]){bxl(0,3.42,zz,.93,.10,1.40,dark,13);for(let j=0;j<5;j++)bxl(-.37+j*.185,3.52,zz,.06,.016,1.23,[.35,.4,.41]);}
for(let side of [-1,1]){let x=side*1.325,xx=side*1.365,sideDoor=side===doorSide?door:0;
// Structural strips and continuous window belt.
bxl(x,.77,0,.075,.48,15.78,body,6);bxl(x,2.76,0,.075,.21,15.78,body,6);bxl(xx,.77,0,.024,.06,15.78,[.24,.29,.31],1);
for(let [lo,hi] of [[-7.89,-4.99],[-3.01,-.99],[.99,3.01],[4.99,7.89]]){let z=(lo+hi)/2,w=hi-lo;bxl(x,.77,z,.09,2.2,w,body,6);let windowW=Math.min(w-.26,2.15);bxl(xx+side*.009,1.64,z,.034,1.08,windowW,black);bxl(xx+side*.029,1.70,z,.028,.96,windowW-.15,glass,7);bxl(xx+side*.05,2.15,z,.016,.045,windowW-.15,[.32,.41,.42]);if(w>2.6)bxl(xx+side*.05,1.69,z,.018,.97,.045,[.24,.32,.33]);}
// Panels bordering three passenger door openings. Doors slide apart longitudinally.
for(let z of [-4.0,0,4.0]){
 bxl(x,1.25,z-1.12,.085,1.51,.24,metal,6);bxl(x,1.25,z+1.12,.085,1.51,.24,metal,6);
 bxl(x,1.24,z,.09,.16,1.95,black);bxl(x,2.81,z,.09,.15,1.95,black);
 // Illuminated recessed entrance. Only the platform-side doors open.
 if(side===doorSide){bxl(0,2.84,z,2.44,.055,1.88,[.78,.79,.71]);bxl(0,2.80,z,.66,.035,1.67,warm,8);bxl(-.77,.82,z-.68,.42,.34,.56,[.24,.38,.49]);cylBetween(pt(-.35,.83,z+.60),pt(-.35,2.80,z+.60),.025,[.67,.71,.69],6,8);}
 for(let panel of [-1,1]){let zp=z+panel*(.445+sideDoor*.82),retract=sideDoor*.135,px=x-side*retract,px2=xx-side*retract;bxl(px,1.25,zp,.10,1.52,.88,body,6);bxl(px,.81,zp,.095,.51,.88,body,6);bxl(px2+side*.015,1.47,zp,.025,1.11,.72,black);bxl(px2+side*.035,1.54,zp,.021,.98,.62,glass,7);bxl(px2+side*.051,1.27,zp+panel*.35,.025,.08,.11,[.43,.48,.47],1);}}
 // Lower fluting, roof seam and independent panel grooves.
 for(let j=0;j<4;j++)bxl(xx,.84+j*.095,0,.018,.025,15.68,[.48,.53,.54],6);
 // Side destination placard near lead end.
 bxl(xx+side*.014,2.33,6.2,.025,.22,.83,[.035,.065,.07]);bxl(xx+side*.032,2.41,6.2,.018,.045,.57,[.91,.68,.21],8);
}
for(let end of [-1,1]){let z=end*7.9,face=z+end*.035;
 bxl(0,.68,z,2.70,2.30,.13,body,6);bxl(0,2.88,z,2.63,.25,.13,black);bxl(0,3.12,z,1.91,.19,.14,black);
 bxl(0,.88,face,2.5,.25,.059,[.22,.28,.30],6);bxl(0,1.25,face,2.45,1.42,.045,black);bxl(0,.55,face+end*.02,2.57,.13,.10,metal,6);
 // Silver central storm door, framed tempered glass and safety bar.
 bxl(0,1.10,face+end*.04,.76,1.81,.09,[.57,.62,.61],6);
 bxl(0,1.78,face+end*.09,.60,.88,.04,black);bxl(0,1.85,face+end*.12,.47,.73,.033,glass,7);
 bxl(0,1.36,face+end*.093,.52,.039,.026,black);bxl(.3,1.50,face+end*.107,.09,.06,.035,[.24,.29,.29],6);
 for(let side of [-1,1]){let x=side*.88;bxl(x,1.62,face+end*.04,.65,1.0,.05,dark);bxl(x,1.68,face+end*.075,.53,.86,.035,glass,7);
 beam(pt(x-.18,1.72,face+end*.101),pt(x+.17,2.16,face+end*.101),.025,black);
 for(let [dx,y,col,rr] of [[-.12,.86,i===0&&end===1?[1,.90,.60]:[.66,.08,.045],.115],[.13,.86,[.28,.30,.28],.077]]){let lx=side*(.91+dx);cylBetween(pt(lx,y,face),pt(lx,y,face+end*.12),rr+.023,[.28,.32,.33],1,12);cylBetween(pt(lx,y,face+end*.122),pt(lx,y,face+end*.15),rr,col,8,12);}}
 // Route marker uses BNS's original station-sign atlas.
 let {u0,u1,v0,v1}=bulletRect(),rx=.195,ry=2.90,rz=face+end*.084;
 let aa=pt(-rx,ry,rz),bb=pt(rx,ry,rz),cc=pt(rx,ry+.39,rz),dd=pt(-rx,ry+.39,rz);
 if(end===1)quad(bb,aa,dd,cc,[1,1,1],9,[[u0,v1],[u1,v1],[u1,v0],[u0,v0]]);else quad(aa,bb,cc,dd,[1,1,1],9,[[u0,v1],[u1,v1],[u1,v0],[u0,v0]]);
}
for(let z of [-5.45,5.45]){bxl(0,.17,z,2.13,.43,1.38,[.14,.17,.17]);for(let k of [-.50,.50])for(let side of [-1,1])cylBetween(pt(side*.73-.07,.27,z+k),pt(side*.73+.07,.27,z+k),.26,[.21,.24,.24],1,10);}
if(i<count-1)bxl(0,.36,-8.21,1.16,.68,.65,black);
}
const mesh=new Float32Array(scene);mesh.opaqueCount=mesh.length/STRIDE;return mesh}
function drawBuffer(buf,count,offset=0){gl.bindBuffer(gl.ARRAY_BUFFER,buf);for(let [k,size,offset] of [['aPos',3,0],['aColor',3,12],['aNormal',3,24],['aMat',1,36],['aUV',2,40]]){if(loc[k]>=0){gl.enableVertexAttribArray(loc[k]);gl.vertexAttribPointer(loc[k],size,gl.FLOAT,false,STRIDE*4,offset)}}gl.drawArrays(gl.TRIANGLES,offset,count)}
const CAMERAS=['cab','front','nose','side','external','orbit','interior'];
let interiorKey='';
function updateInteriorOptions(){
 const options=BNSDriveRoute.fleet.unitsFor(route,state).flatMap(v=>BNSFleetModels.interiorViews(v.unit).map(view=>
    new Option('Car / section '+(v.canonicalIndex+1)+' · '+view,v.canonicalIndex+':'+view)));
 const sel=$('interior-car'),previous=sel.value;
 sel.replaceChildren(...options);sel.value=options.some(o=>o.value===previous)?previous:options[0]?.value??'';
 $('interior-button').disabled=!options.length;
 if(!options.length&&camera==='interior')cameraMode('cab');
 sel.hidden=camera!=='interior'||!options.length;
 interiorKey=sel.value;
}
function interiorCamera(s){
 const units=BNSDriveRoute.fleet.unitsFor(route,state),[idx,view]=interiorKey.split(':');
 const v=units.find(v=>v.canonicalIndex===Number(idx)&&BNSFleetModels.interiorViews(v.unit).includes(view))
   ||units.find(v=>BNSFleetModels.interiorViews(v.unit).length);
 if(!v)return null;
 const local=BNSFleetModels.interiorPose(v.unit,view,v.unit.cab),pt=fleetUnitTransform(s,v);
 return {eye:pt(...local.eye),target:pt(...local.target),anchor:s-v.offset};
}
let orbitAngle=-.85,orbitDrag=null,meshAt=NaN,meshDoor=NaN,meshCount=0;
function cameraPose(s){let under=BNSDriveRoute.isUnderground(route,s),eye,target;const point=(at,x,y)=>vehiclePoint(s,at,x,y);
 if(camera==='interior'){const interior=interiorCamera(s);if(interior)return interior;}
 if(camera==='external'){let tail=route.trainLength;eye=point(s-tail-12,under?-.7:-3.5,under?3.4:6.4);target=point(s-tail+10,0,1.9)}
 else if(camera==='nose'){eye=point(s+10.5,under?-1.8:-2.6,under?3.1:3.9);target=point(s-3,0,1.8)}
 else if(camera==='side'){eye=point(s-9,under?2.28:3.9,under?2.4:2.9);target=point(s-1,0,1.9)}
 else if(camera==='orbit'){let dx=Math.sin(orbitAngle)*(under?2.2:4.9),ds=Math.cos(orbitAngle)*(under?13:18);eye=point(s-7+ds,dx,under?4.1:7.5);target=point(s-9,0,1.6)}
 else {const u=BNSDriveRoute.fleet.unitsFor(route,state)[0].unit,eyeY=u.legacy?2.48:Math.min(u.height-.20,u.sill+1.65);
 eye=point(s+.16,0,camera==='cab'?eyeY:2.10);target=point(s+28,0,camera==='cab'?eyeY-.22:2.08)}
 return {eye,target}
}
let signalKey=null,signalCount=0,leadAt=NaN,leadDoor=NaN,leadCount=0,leadOpaque=0,meshOpaque=0,meshReverse=null,leadReverse=null;
const signalColors={stop:[1,.075,.045],caution:[1,.72,.07],clear:[.11,1,.49]};
function drawOperationalSignals(s,day){
    const range=mix(210,570,day),blocks=[];
    for(let b=Math.max(ops.spacing,Math.floor((s-100)/ops.spacing)*ops.spacing);b<total&&b<s+range;b+=ops.spacing)
        if(!route.turnbackStops.some(st=>Math.abs(st.s-b)<30))blocks.push([b,BNSDriveOps.signalAspect(ops,b,lead)]);
    const key=blocks.map(b=>b.join(':')).join('|');
    if(key!==signalKey){
        signalKey=key;scene=[];
        for(const [b,aspect] of blocks){
            const x=1.85;
            box(b,x,.05,.24,.18,.25,[.26,.30,.30]);box(b,x,.17,.115,2.55,.115,[.20,.25,.26]);
            box(b,x,2.46,.42,1.08,.35,[.07,.105,.11]);
            for(const [name,y] of [['stop',3.32],['caution',2.99],['clear',2.66]]){
                cylBetween(point(b-.18,x,y),point(b-.25,x,y),.122,[.04,.055,.055],0,12);
                cylBetween(point(b-.26,x,y),point(b-.29,x,y),.085,name===aspect?signalColors[name]:[.095,.12,.12],name===aspect?8:0,12);
            }
        }
        const mesh=new Float32Array(scene);signalCount=mesh.length/STRIDE;
        gl.bindBuffer(gl.ARRAY_BUFFER,signalBuffer);gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.DYNAMIC_DRAW);
    }
    if(signalCount)drawBuffer(signalBuffer,signalCount);
}
function drawLeadTrain(s,day){
    if(!lead||!lead.active)return;
    const p=vehiclePose(s,s).p,q=vehiclePose(lead.s,lead.s,lead).p;
    if(Math.hypot(p[0]-q[0],p[2]-q[2])>mix(200,565,day)+route.trainLength)return;
    if(leadReverse!==Boolean(lead.consistReversed)||!Number.isFinite(leadAt)||Math.abs(lead.s-leadAt)>.65||Math.abs(lead.doorAnim-leadDoor)>.035){
        const mesh=trainMesh(lead.s,lead.doorAnim,lead);gl.bindBuffer(gl.ARRAY_BUFFER,trafficBuffer);gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.DYNAMIC_DRAW);
        leadCount=mesh.length/STRIDE;leadOpaque=mesh.opaqueCount;leadReverse=Boolean(lead.consistReversed);leadAt=lead.s;leadDoor=lead.doorAnim;
    }
    if(leadCount)drawFleetBuffer(trafficBuffer,leadCount,leadOpaque);
}
function drawFleetBuffer(buffer,count,opaque){
 if(opaque>0)drawBuffer(buffer,opaque);
 if(count>opaque){
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);drawBuffer(buffer,count-opaque,opaque);
    gl.depthMask(true);gl.disable(gl.BLEND);
 }
}
function render(){if(!gl||!state)return;let width=Math.round(canvas.clientWidth*Math.min(devicePixelRatio,1.5)),height=Math.round(canvas.clientHeight*Math.min(devicePixelRatio,1.5));if(width===0||height===0)return;if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}gl.viewport(0,0,width,height);let s=state.s,{eye,target,anchor=s}=cameraPose(s);let day=sceneDay(anchor),fog=[mix(.075,.69,day),mix(.095,.73,day),mix(.105,.72,day)];gl.clearColor(...fog,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 gl.disable(gl.DEPTH_TEST);gl.useProgram(skyProgram);gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);gl.enableVertexAttribArray(skyLoc.aSky);gl.vertexAttribPointer(skyLoc.aSky,2,gl.FLOAT,false,8,0);gl.uniform1f(skyLoc.uDay,day);gl.uniform1f(skyLoc.uHeading,Math.atan2(target[0]-eye[0],target[2]-eye[2]));gl.drawArrays(gl.TRIANGLES,0,3);gl.enable(gl.DEPTH_TEST);
 gl.useProgram(program);gl.uniformMatrix4fv(loc.uVP,false,mm(perspective((camera==='interior'?78:camera==='side'?67:66)*rad,width/height,camera==='interior'?.035:.10,920),view(eye,target)));gl.uniform3fv(loc.uEye,eye);gl.uniform3fv(loc.uFog,fog);gl.uniform3fv(loc.uHead,vehiclePoint(s,s+.2,0,.95));gl.uniform3fv(loc.uHeadDir,vehiclePose(s,s).f);gl.uniform1f(loc.uFar,mix(145,470,day));gl.uniform1f(loc.uDay,day);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,signTexture);gl.uniform1i(loc.uSigns,0);drawScene(anchor,day);drawOperationalSignals(s,day);drawLeadTrain(s,day);
 if(camera!=='cab'&&camera!=='front'){let d=state.doorAnim??0;if(meshReverse!==Boolean(state.consistReversed)||meshRoute!==route||!Number.isFinite(meshAt)||Math.abs(s-meshAt)>.28||Math.abs(d-meshDoor)>.018){let mesh=trainMesh(s,d);gl.bindBuffer(gl.ARRAY_BUFFER,dynamicBuffer);gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.DYNAMIC_DRAW);meshCount=mesh.length/STRIDE;meshOpaque=mesh.opaqueCount;meshReverse=Boolean(state.consistReversed);meshAt=s;meshDoor=d;meshRoute=route}drawFleetBuffer(dynamicBuffer,meshCount,meshOpaque)}
}
let meshRoute=null;
const notchLabels=['Full service','Service brake','Light brake','Coast','Power 1','Power 2','Power 3'];
function setMessage(title,desc){state.message=[title,desc]}
function setNotch(n,manual=true){if(state.ended||state.turnbackPending!==null)return;if(state.emergency){setMessage('Emergency brake active','Bring the train to a full stop and release the emergency brake first.');return}if(manual){state.auto=false}if(n>0&&(state.doors||state.doorAnim>.025)){setMessage('Door interlock','Close the doors before applying power.');return}state.notch=clamp(n,-3,3)}
function handleDoors(manual=true){if(state.ended||state.turnbackPending!==null)return;if(manual)state.auto=false;if(state.doors){state.doors=false;state.dwell=0;if(state.departPending){state.departPending=false;state.served++;const visit=state.target++;if(state.target>=stopD.length){state.ended=true;state.notch=0;setMessage('Run complete','All driving stops finished. Restart or return to the map to select another service.');return}if(route.stops[visit].turnback){state.turnbackPending=visit;state.turnbackDelay=2;state.notch=0;setMessage('Terminal turnback','Doors secured. Changing to the opposite cab.');return}setMessage('Ready to depart','Doors secured. Apply power when ready.')}return}if(state.speed>.12){setMessage('Door interlock','Stop the train before attempting to open the doors.');return}let dist=stopD[state.target]-state.s;if(Math.abs(dist)>8){setMessage('Not at a platform','Stop within 26 ft of the next station marker to open the doors.');return}state.doors=true;state.notch=0;state.speed=0;state.accel=0;state.accuracy=Math.abs(dist);state.departPending=true;state.dwell=ops.profile.dwell;setMessage(route.stops[state.target].terminal?'Terminal reached':'Platform stop served',route.stops[state.target].turnback?'Doors open. The train will change ends when the doors close.':'Doors open. Close them before departing.')}
function setEmergency(){if(state.ended)return;if(state.emergency&&state.speed<.1){state.emergency=false;state.notch=0;setMessage('Emergency released','Train secure. Resume when ready.');return}state.auto=false;state.emergency=true;state.notch=-3;setMessage('Emergency brake','Full emergency braking applied. Release when stopped.')}
function resetState(startIndex){
    state={s:BNSDriveRoute.turnbackDeparture(route,startIndex),speed:0,accel:0,notch:0,doors:false,doorAnim:0,auto:false,emergency:false,paused:false,target:startIndex+1,startIndex,served:0,missed:0,ended:false,dwell:0,departPending:false,turnbackPending:null,turnbackDelay:0,turnbacks:0,accuracy:null,protected:false,berths:{},elapsed:0,message:['Ready to depart','Choose power or Auto drive. Stop within 26 ft of a station, then open the doors.']};
    lead=trafficEnabled?BNSDriveOps.createLead(ops,state.s):null;if(BNSDriveOps.physicalOverlap(route,state,lead))lead=null;leadAt=NaN;signalKey=null;
}
function toggleTraffic(){
    trafficEnabled=!trafficEnabled;
    lead=trafficEnabled?BNSDriveOps.createLead(ops,state.s):null;if(BNSDriveOps.physicalOverlap(route,state,lead))lead=null;leadAt=NaN;signalKey=null;
    updateUI();render();
}
let departureSnapshot=null,terminalTrackMode=2,pendingTerminalTrackMode=null;
const terminalTrackTitle='Inferred terminal layout. Changes preserve the run and wait for occupied terminal approaches to clear.';
function syncTerminalTrackControl(failed=false){
    const control=$('terminal-tracks'),pending=pendingTerminalTrackMode!==null;
    control.value=String(pending?pendingTerminalTrackMode:terminalTrackMode);
    control.title=failed?'Layout change unavailable. The current run and track setting are retained.':pending?
        'Layout change queued until both trains clear the terminal approaches. Choose the current layout to cancel.':terminalTrackTitle;
    $('terminal-track-status').textContent=failed?' · unchanged':pending?' · queued':'';
}
function terminalCanHaveTwo(term,trainLength){
    return !!term&&(!term.layout||term.layout==='auto')&&term.length>=trainLength+10&&term.reach-term.length>=47;
}
function affectedTerminalZones(){
    return ops.terminals.filter(z=>terminalCanHaveTwo(route.network?.terminals.get(z.st.node??z.st.id),route.trainLength));
}
function terminalLayoutClear(zones){
    const near=train=>zones.some(z=>train.s>=z.enter-26&&train.s<=z.exit+10);
    // A fresh departure on the primary berth has not acquired a turnout
    // reservation. It may choose its layout before the first movement.
    const fresh=state.served===0&&state.missed===0&&state.turnbacks===0&&state.target===state.startIndex+1&&
        state.speed===0&&!state.doors&&!state.emergency&&
        state.turnbackPending===null&&state.s===BNSDriveRoute.turnbackDeparture(route,state.startIndex)&&
        !Object.values(state.berths||{}).some(b=>b>0);
    return (!near(state)||fresh)&&state.turnbackPending===null&&
        (!lead?.active||(!lead.returning&&lead.turnbackPending==null&&!near(lead)));
}
function requestTerminalTrackMode(){
    if(!state||$('terminal-tracks').disabled){syncTerminalTrackControl();return;}
    const mode=Number($('terminal-tracks').value)===1?1:2;
    pendingTerminalTrackMode=mode===terminalTrackMode?null:mode;
    syncTerminalTrackControl();
    applyPendingTerminalTrackMode();
}
function applyPendingTerminalTrackMode(){
    if(pendingTerminalTrackMode===null||!state)return false;
    const zones=affectedTerminalZones();
    if(!terminalLayoutClear(zones))return false;
    // Rebuild the immutable itinerary at the same departure visit without
    // touching the controller, next stop, odometer, doors or AI train.
    const oldRoute=route,oldOps=ops,oldBerths=state.berths,oldLeadBerths=lead?.berths;
    const mode=pendingTerminalTrackMode;
    let installed=false;
    try{
        const nextRoute=BNSDriveRoute.build(BNSDriveRoute.rotateSnapshot({...departureSnapshot,terminalTracks:mode},Number($('start').value)));
        nextRoute.terrain=oldRoute.terrain;
        nextRoute.terminalReturn=BNSDriveRoute.terminalReturnPlan(nextRoute);
        if(nextRoute.stopTargets.length!==stopD.length||nextRoute.stopTargets.some((s,i)=>Math.abs(s-stopD[i])>.001)||
            nextRoute.stops.some((s,i)=>s.id!==oldRoute.stops[i].id))throw Error('Terminal layout changed the itinerary');
        const nextOps=BNSDriveOps.build(nextRoute);
        const cleared=train=>{
            const berths={...train.berths};
            for(const z of zones)delete berths[z.st.s];
            return {...train,berths};
        };
        const nextState=cleared(state),nextLead=lead?cleared(lead):null;
        // Verify that the entire consist stays on its existing alignment
        // and that a changed berth cannot place one train inside another.
        const samePose=(before,after)=>{
            const length=oldRoute.trainLength,steps=Math.ceil(length/4);
            for(let i=0;i<=steps;i++){
                const d=length*i/steps;
                const a=BNSDriveRoute.trafficPoseAt(oldRoute,before,before.s-d),
                      b=BNSDriveRoute.trafficPoseAt(nextRoute,after,after.s-d);
                if(Math.hypot(a.x-b.x,a.z-b.z)>.02||a.fx*b.fx+a.fz*b.fz<.999)return false;
            }
            return true;
        };
        if(!samePose(state,nextState)||lead?.active&&!samePose(lead,nextLead)||
            BNSDriveOps.physicalOverlap(nextRoute,nextState,nextLead)){
            pendingTerminalTrackMode=null;syncTerminalTrackControl(true);return false;
        }
        installed=true;installPath(nextRoute,nextOps);
        state.berths=nextState.berths;if(lead)lead.berths=nextLead.berths;
        buildScene();updateUI();render();
        terminalTrackMode=mode;pendingTerminalTrackMode=null;syncTerminalTrackControl();
        return true;
    }catch(error){
        // A failed geometry rebuild must not destroy the running session.
        if(installed){
            state.berths=oldBerths;if(lead)lead.berths=oldLeadBerths;
            installPath(oldRoute,oldOps);clearChunks();
        }
        pendingTerminalTrackMode=null;syncTerminalTrackControl(true);
        return false;
    }
}
function configureRoute(snapshot){
    departureSnapshot=snapshot;terminalTrackMode=snapshot.terminalTracks===1?1:2;pendingTerminalTrackMode=null;
    syncTerminalTrackControl();
    const i=Number.isInteger(snapshot.departureIndex)&&snapshot.departureIndex>=0&&snapshot.departureIndex<snapshot.stops.length-1?snapshot.departureIndex:0;
    buildPath(BNSDriveRoute.rotateSnapshot({...snapshot,terminalTracks:terminalTrackMode},i));
    document.documentElement.style.setProperty('--route',route.color);
    document.documentElement.style.setProperty('--route-text',route.textColor);
    let bullet=$('top-bullet'),label=document.createElement('span');
    label.textContent=route.line;bullet.replaceChildren(label);
    bullet.classList.toggle('long',route.line.length>1);bullet.classList.toggle('diamond',route.diamond);
    $('selected-service').textContent=route.name+(route.reverse?' · Reverse':' · Forward');
    $('selected-service').title=$('selected-service').textContent;
    $('fleet-summary').textContent=route.fleet.label+' · '+route.trainLength.toFixed(1)+' m'+(route.fleet.preview?' · Detailed model':'');
    $('service-name').textContent=route.name+' · '+(route.category==='unassigned'?'Category not assigned':route.category.replace('_',' '));
    const visits=new Map(),options=snapshot.stops.slice(0,-1);options.forEach(st=>visits.set(st.id,(visits.get(st.id)||0)+1));
    $('start').replaceChildren(...options.map((st,j)=>new Option(st.name+(visits.get(st.id)>1?' → '+snapshot.stops[j+1].name:''),j)));
    $('start').value=String(i);$('terrain').value='auto';
    $('terminal-tracks').disabled=!affectedTerminalZones().length;
    $('structure-note').textContent=route.structureMatches?route.structureMatches+' / '+route.stops.length+' station structures'+(route.landmarks.length?' · '+route.landmarks.length+' pass-throughs':''):'Category-based scenery';
    resetState(route.closed?0:i);updateInteriorOptions();
}
function cameraMode(c){if(c==='interior'&&!route?.fleet.preview)c='cab';camera=c;$('interior-car').hidden=c!=='interior';document.body.classList.toggle('cab-mode',c==='cab');$('cab').classList.toggle('show',c==='cab');for(let name of CAMERAS){$(name+'-button').classList.toggle('selected',c===name);$(name+'-button').setAttribute('aria-pressed',c===name)} canvas.style.cursor=c==='orbit'?'grab':'default';}
function toggleAuto(){if(state.ended)return;if(state.emergency){setMessage('Emergency brake active','Release the emergency brake when stopped before enabling auto drive.');return}state.auto=!state.auto;if(state.auto){setMessage('Automatic driving','The controller will accelerate, brake for stops and cycle the doors.')}else{state.notch=0;setMessage('Manual operation','Automatic driving released. You have the controller.')}updateUI()}
function update(dt){
    let a=state;if(a.paused)return;
    let goal=a.doors?1:0;
    a.doorAnim=clamp((a.doorAnim||0)+Math.sign(goal-(a.doorAnim||0))*Math.min(Math.abs(goal-(a.doorAnim||0)),dt*1.8),0,1);
    if(a.ended){BNSDriveOps.updateLead(ops,lead,dt,a);return;}
    a.elapsed+=dt;
    BNSDriveOps.dispatch(ops,a,lead);
    BNSDriveOps.updateLead(ops,lead,dt,a);
    let target=stopD[a.target],dist=target-a.s;
    const auth=BNSDriveOps.authority(ops,a.s,lead,a);
    if(a.doors){a.dwell=Math.max(0,a.dwell-dt);if(a.auto&&a.dwell<=0)handleDoors(false);a.speed=0;a.accel=0;a.protected=false;return;}
    if(a.doorAnim>.025){a.speed=0;a.accel=0;return;}
    if(a.turnbackPending!==null){
        a.speed=0;a.accel=0;a.notch=0;a.protected=false;
        if(a.emergency)return;
        if((a.turnbackDelay-=dt)>0)return;
        const old=a.s;a.s=BNSDriveRoute.turnbackDeparture(route,a.turnbackPending,a.s);a.consistReversed=!a.consistReversed;if(BNSDriveOps.physicalOverlap(route,a,lead)){a.s=old;a.consistReversed=!a.consistReversed;return;}a.turnbackPending=null;a.turnbacks++;
        meshAt=NaN;setMessage('Cab changed','Ready to depart in the opposite direction.');return;
    }
    if(a.auto){
        if(dist<=1.3&&dist>=-1.3&&a.speed<.28&&target<=auth.stop){
            // Final low-speed positioning avoids stopping centimetres short
            // forever on very short authored segments.
            const old=a.s;a.s=target;if(BNSDriveOps.physicalOverlap(route,a,lead)){a.s=old;return;}a.speed=0;a.accel=0;handleDoors(false);return;
        }
        const desired=BNSDriveOps.targetSpeed(ops,a.s,target,lead,a);
        a.notch=BNSDriveOps.autoNotch(a.speed,desired);
    }
    const terminal=route.stops[a.target].turnback;
    const protection=Math.min(BNSDriveOps.permittedAt(ops,a.s)+.75,BNSDriveOps.stopSpeed(auth.remaining,1.2),terminal?BNSDriveOps.stopSpeed(dist,.6):Infinity);
    a.protected=!a.emergency&&(a.speed>protection+.30||protection<.05&&a.notch>0);
    const old=a.s;
    BNSDriveOps.stepMotion(ops,a,a.protected?-3:a.notch,dt,a.emergency);
    // Training simulator's fail-safe: never cross a red authority or collide
    // with the leading train, even if manual power is held at a red signal.
    if(Number.isFinite(auth.stop)&&a.s>auth.stop){a.s=Math.max(old,auth.stop-.1);a.speed=0;a.accel=0;a.protected=true;}
    if((a.auto||terminal)&&a.s>=target&&target<=auth.stop){
        a.s=target;a.speed=0;a.accel=0;
    }
    if(BNSDriveOps.physicalOverlap(route,a,lead)){a.s=old;a.speed=0;a.accel=0;a.protected=true;setMessage('Track occupied','Waiting for the other train to clear the route.');}
    if(a.s>=route.runEnd+8){a.s=route.runEnd+8;a.speed=0;a.notch=0;a.auto=false;a.ended=true;setMessage('End of track','The run has ended. Restart to improve your platform stops.');return;}
    if(a.s>target+8&&a.target<stopD.length-1){a.missed++;a.target++;setMessage('Station missed','Continue to the next stop. Restart to practice this station.');}
    else if(a.s>target+8&&a.target===stopD.length-1){a.speed=0;a.notch=0;a.ended=true;setMessage('Terminal overrun','You passed the stopping marker. Restart to improve your braking.');}
}
function updateUI(){if(!state)return;let a=state,dist=a.target<stopD.length?stopD[a.target]-a.s:0,mph=Math.round(a.speed/0.44704),notch=a.emergency?'EMERG':notchLabels[a.notch+3];
 const limit=Math.round(BNSDriveOps.limitAt(ops,a.s)/BNSDriveOps.MPH),auth=BNSDriveOps.authority(ops,a.s,lead,a);
 $('limit').textContent=limit+' MPH';$('speed').textContent=mph;$('speed').style.color=mph>limit+1?'#ff9385':'';$('desk-speed').textContent=String(mph).padStart(2,'0')+' MPH';$('desk-notch').textContent=a.emergency?'E':a.notch===0?'N':a.notch>0?'P'+a.notch:'B'+(-a.notch);$('controller-name').textContent=notch;
 for(const b of $('notches').children){b.classList.toggle('selected',+b.dataset.notch===a.notch);b.disabled=a.ended||a.emergency||a.turnbackPending!==null||((a.doors||a.doorAnim>.025)&&+b.dataset.notch>0);b.setAttribute('aria-pressed',+b.dataset.notch===a.notch)}
 $('auto').textContent=a.auto?'Manual drive':'Auto drive';$('auto').classList.toggle('selected',a.auto);$('auto').disabled=a.ended||a.emergency;$('doors').textContent=a.doors?'Close doors':'Open doors';$('doors').disabled=a.ended||a.turnbackPending!==null||a.speed>.12;$('doors-state').textContent=a.doors?'Open':'Closed';$('doors-state').style.color=a.doors?'#f0c87c':'';$('emergency').textContent=a.emergency?'Release brake':'Emergency';$('emergency').disabled=a.ended;$('pause').textContent=a.paused?'Resume':'Pause';$('pause').disabled=a.ended;
 let name=a.ended?'Run ended':route.stops[a.target].name+(route.stops[a.target].terminal?' · Terminal':'');
 if(!a.ended&&route.network?.terminals.get(route.stops[a.target].node??route.stops[a.target].id)?.count>1)name+=' · Track '+(route.network?.designs.get(route.stops[a.target].node)?.requested.labels[a.berths?.[route.stops[a.target].s]||0]??(1+(a.berths?.[route.stops[a.target].s]||0)));
 else if(!a.ended&&route.trackLabels?.has(route.stops[a.target].s))name+=' · Track '+route.trackLabels.get(route.stops[a.target].s); $('next-top').textContent=name;$('next-monitor').textContent=name;
 $('direction-label').textContent=(route.closed?'One circuit':route.reverse?'Reverse service':'Forward service')+' · next stop';
 let y=elevation(a.s),p=sceneProfile(a.s),terminalZone=ops.terminals.find(z=>z.count>1&&a.s>=z.enter&&a.s<=z.exit);
 $('env').textContent=(p.kind==='cut'?'Open cut'+(p.layout==='single'?' · single-track':''):p.layout==='single'?'Single-track · '+(p.kind==='tunnel'?'underground':'open air'):p.kind==='water'?'Jamaica Bay crossing':p.kind==='open'?'Open railway corridor':p.kind==='coastal'?'Rockaway coastal corridor':p.kind==='queens'?'Queens elevated · 3 tracks':p.kind==='airport'?'Airport guideway':p.station&&!p.station.served?'Passing '+p.station.name:p.layout==='three'?'3-track corridor':p.layout==='four'?'4-track corridor':p.layout==='stacked'?'Underground · stacked corridor':p.layout==='lower-express'?'Underground · lower express level':p.layout==='outside-express'?'Underground · outside express tracks':p.kind==='tunnel'?'Underground':y<-.6?'Open cut':y<1.1?'At grade':y<4.1?'Embankment / transition':'Elevated viaduct')+' · approx.';
 if(terminalZone)$('env').textContent=(terminalZone.count===3?'Three-track terminal':'Two-track terminal')+' · Track '+(route.network?.designs.get(terminalZone.st.node)?.requested.labels[a.berths?.[terminalZone.st.s]||0]??(1+(a.berths?.[terminalZone.st.s]||0)))+' · approx.';
 const savedLayout=p.station&&route.terminalLayouts?.get(p.station.node);
 const layoutNames={auto:'Automatic geometry',through:'Through station',single:'Single-track stub',double:'Two-track stub',triple:'Three-track stub',mixed:'Mixed terminal',open:'Unbuffered service terminal',advanced:'Advanced track assignment'};
 if(p.environment)$('env').textContent=({overground:'Overground',underground:'Underground',elevated:'Elevated',street:'Street running',open_cut:'Open cut'})[p.environment]+' · approx.';
 if(savedLayout)$('env').textContent+=' · '+layoutNames[savedLayout.actual]+(savedLayout.requested!==savedLayout.actual?' (layout fallback)':'');
 const mixed=p.station&&route.network?.mixedStations.get(p.station.node);
 const advanced=p.station&&route.network?.advancedStations.get(p.station.node);
 if(advanced)$('env').textContent+=' · '+advanced.tracks.length+' tracks · assigned Track '+(route.trackLabels.get(p.station.s)||'—');
 if(mixed)$('env').textContent+=' · '+mixed.tracks.length+' tracks / '+(mixed.continuation==='merge'?'unbuffered continuation':'buffered berth');
 const design=p.station&&route.network?.designs.get(p.station.node);
 if(design){
   const d=design.requested,t=design.actualTracks,actual=design.actualPlatform;
   $('env').textContent+=' · '+t+' physical track'+(t===1?'':'s')+(actual?' / '+actual+' platform':'');
   if(d.labels.length)$('env').textContent+=' · Tracks '+d.labels.join(', ');
   if(d.tracks&&d.tracks!==t||d.bearing!==null&&!design.placed||!d.advanced&&d.platform!=='auto'&&d.platform!==actual||d.length&&design.actualLength<d.length-4)$('env').textContent+=' (design constrained by geometry)';
 }
 if(p.station&&p.platformEntries.length)$('env').textContent+=' · '+(p.platformEntries[0].height.type==='low'?'Low curb platform':'High platform');
 const constraint=p.station&&route.platformConstraints?.get(p.station.s);
 if(constraint)$('env').textContent+=constraint.length?' · platform constrained by geometry':' · no clear platform footprint';
 if(route.useNetwork){
   const v=BNSDriveRoute.networkVisit(route,a.s),shared=new Set(route.network.edges[v.lane.edge].services.flat()).size;
   if(BNSDriveRoute.nearNetworkJunction(route,a.s,90))$('env').textContent+=' · junction';
   else if(shared>1)$('env').textContent+=' · '+shared+' shared services';
 }
 const signal=auth.next,aspect=signal.s===null?'end':signal.aspect;
 $('signal-aspect').textContent=({clear:'CLEAR',caution:'CAUTION',stop:'STOP',end:'TERMINAL'})[aspect];
 $('signal-aspect').setAttribute('data-aspect',aspect);
 $('signal-distance').textContent=signal.s===null?'End of route':Math.round(signal.distance*3.28084)+' ft ahead';
 $('traffic').textContent=trafficEnabled?'Traffic on':'Traffic off';$('traffic').setAttribute('aria-pressed',String(trafficEnabled));
 if(lead&&lead.active){
   const u=vehiclePose(a.s,a.s,a).p,v=vehiclePose(lead.s,lead.s,lead).p,world=Math.hypot(u[0]-v[0],u[2]-v[2]),along=lead.s-a.s-route.trainLength;
   $('traffic-state').textContent=lead.returning?'Returning train · '+Math.round(world*3.28084)+' ft':lead.finishing&&route.terminalReturn?'Terminal: changing cabs':world+route.trainLength<along||along<0?'Train nearby · '+Math.round(world*3.28084)+' ft':Math.max(0,Math.round(along*3.28084))+' ft to train ahead';
 }else $('traffic-state').textContent=trafficEnabled?'Track clear':'Traffic disabled';
 $('dwell-time').textContent=a.turnbackPending!==null?'Changing cabs':a.doors?Math.ceil(a.dwell)+' s':a.protected?'Brake protection':a.auto?'Auto driving':'Manual';
 let percent=clamp(Math.round((a.s-stopD[a.startIndex])/(route.runEnd-stopD[a.startIndex])*100),0,100);$('progress').style.width=percent+'%';$('progress-label').textContent=percent+'% of run · '+(Math.max(0,route.runEnd-stopD[a.startIndex])/1000).toFixed(1)+' km';
 $('distance').textContent=a.ended?'—':dist<0?Math.abs(Math.round(dist*3.28084))+' ft past':Math.round(dist*3.28084).toLocaleString()+' ft';$('served').textContent=a.served+' / '+(route.stops.length-a.startIndex-1);$('accuracy').textContent=a.accuracy===null?'—':(a.accuracy*3.28084).toFixed(1)+' ft';$('status-title').textContent=a.paused?'Paused':a.protected?'Brake protection':a.auto&&!a.ended&&!a.doors&&auth.next.aspect==='stop'?'Waiting for signal':a.message[0];$('status').textContent=a.paused?'Resume to continue your run.':a.protected?'Speed or signal protection is applying braking.':a.auto&&!a.ended&&!a.doors&&auth.next.aspect==='stop'?'Automatic driving will resume when the block clears.':a.message[1];updateLever();updateDial(mph);drawMini();}
function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function pause(){if(!state.ended)state.paused=!state.paused}
function restart(){
    let i=Number($('start').value);
    if(!Number.isInteger(i)||i<0||i>=departureSnapshot.stops.length-1)i=0;
    const changeLayout=pendingTerminalTrackMode!==null;
    if(changeLayout)terminalTrackMode=pendingTerminalTrackMode;
    pendingTerminalTrackMode=null;syncTerminalTrackControl();
    if(departureSnapshot.service.closed||changeLayout){
        const terrain=route.terrain;
        buildPath(BNSDriveRoute.rotateSnapshot({...departureSnapshot,terminalTracks:terminalTrackMode},i));
        route.terrain=terrain;route.terminalReturn=BNSDriveRoute.terminalReturnPlan(route);ops=BNSDriveOps.build(route);buildSignAtlas();
        resetState(route.closed?0:i);
    }else resetState(i);
    buildScene();updateUI();render();
}
function bind(){setupControls();for(let c of CAMERAS)$(c+'-button').addEventListener('click',()=>cameraMode(c));$('interior-car').onchange=()=>{interiorKey=$('interior-car').value;render()};for(let b of $('notches').children)b.onclick=()=>setNotch(+b.dataset.notch);$('doors').onclick=()=>handleDoors();$('auto').onclick=toggleAuto;$('pause').onclick=pause;$('emergency').onclick=setEmergency;$('reset').onclick=restart;$('traffic').onclick=toggleTraffic;const sound=window.BNSDriveSound;$('sound').disabled=!sound||!sound.supported();$('sound').onclick=()=>{let on=false;try{on=sound.toggle()}catch(error){$('sound').disabled=true;setMessage('Audio unavailable','Driving is still available without sound.')} $('sound').textContent=on?'Sound on':'Sound off';$('sound').setAttribute('aria-pressed',String(on));};window.addEventListener('pagehide',()=>sound&&sound.close());$('terrain').onchange=()=>{const previousReturn=route.terminalReturn;route.terrain=$('terrain').value;route.terminalReturn=BNSDriveRoute.terminalReturnPlan(route);ops=BNSDriveOps.build(route);if(lead?.returning&&JSON.stringify(previousReturn)!==JSON.stringify(route.terminalReturn))lead=trafficEnabled?BNSDriveOps.createLead(ops,state.s):null;buildScene();updateUI();render()};$('start').onchange=restart;$('terminal-tracks').onchange=requestTerminalTrackMode;window.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();sendParent('bns-drive3d-close');return}if(!state||e.repeat||['SELECT','INPUT','TEXTAREA'].includes(e.target.tagName)||e.target.id==='lever'&&['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;switch(e.key.toLowerCase()){case 'arrowup':e.preventDefault();setNotch(state.notch+1);break;case 'arrowdown':e.preventDefault();setNotch(state.notch-1);break;case ' ':e.preventDefault();setEmergency();break;case 'd':handleDoors();break;case 'p':pause();break;case 'r':restart();break;case 'c':cameraMode(CAMERAS[(CAMERAS.indexOf(camera)+1)%CAMERAS.length]);break;case 'a':toggleAuto();break;}});canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();$('error').hidden=false;$('error').textContent='The graphics context was interrupted. Reload this page to restart.';if(state)state.paused=true;sendParent('bns-drive3d-error')})}
let last=performance.now(),lastUI=0;
function tick(now){let dt=clamp((now-last)/1000,0,.15);last=now;for(let t=0;t<dt;t+=.025)update(Math.min(.025,dt-t));if(pendingTerminalTrackMode!==null)applyPendingTerminalTrackMode();render();if(now-lastUI>75){updateUI();window.BNSDriveSound?.update(state);lastUI=now}requestAnimationFrame(tick)}
function setupControls(){
 const lever=$('lever'),dial=$('dial');
 for(let i=0;i<=12;i++){let a=(-135+i*22.5)*rad,t=document.createElement('span');t.className='tick'+(i%2===0?' major':'')+(i>=9?' red':'');t.style.left=(50+40*Math.sin(a))+'%';t.style.top=(50-40*Math.cos(a))+'%';t.style.transform='translate(-50%,-50%) rotate('+(-135+i*22.5)+'deg)';t.style.transformOrigin='center';dial.appendChild(t)}
 for(let i=3;i>=-3;i--){let mark=document.createElement('span');mark.className='lever-mark '+(i>0?'power':i<0?'brake':'');mark.style.top=(9+(3-i)*82/6)+'%';mark.textContent=i>0?'P'+i:i<0?'B'+(-i):'N';lever.insertBefore(mark,$('lever-grip'))}
 let active=null;
 function apply(e){if(!state||state.emergency||state.ended)return;let rect=lever.getBoundingClientRect(),t=clamp((e.clientY-rect.top-rect.height*.09)/(rect.height*.82),0,1),n=Math.round(3-6*t);if(n!==state.notch||state.auto){setNotch(n);updateUI()}}
 lever.addEventListener('pointerdown',e=>{if(!state||e.button!==0||state.emergency||state.ended)return;e.preventDefault();active=e.pointerId;lever.setPointerCapture(e.pointerId);lever.focus();apply(e)});
 lever.addEventListener('pointermove',e=>{if(active===e.pointerId)apply(e)});
 function release(e){if(active===e.pointerId){active=null;try{if(lever.hasPointerCapture(e.pointerId))lever.releasePointerCapture(e.pointerId)}catch{}}}
 lever.addEventListener('pointerup',release);lever.addEventListener('pointercancel',release);lever.addEventListener('lostpointercapture',()=>{active=null});
 lever.addEventListener('keydown',e=>{let n;switch(e.key){case 'ArrowUp':case 'ArrowRight':n=state.notch+1;break;case 'ArrowDown':case 'ArrowLeft':n=state.notch-1;break;case 'Home':n=-3;break;case 'End':n=3;break;default:return}e.preventDefault();e.stopPropagation();setNotch(n);updateUI()});
 canvas.addEventListener('pointerdown',e=>{if(camera!=='orbit'||e.button!==0)return;orbitDrag={id:e.pointerId,x:e.clientX,a:orbitAngle};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing'});
 canvas.addEventListener('pointermove',e=>{if(orbitDrag&&e.pointerId===orbitDrag.id)orbitAngle=orbitDrag.a+(e.clientX-orbitDrag.x)*.012});
 const releaseOrbit=()=>{orbitDrag=null;canvas.style.cursor=camera==='orbit'?'grab':'default'};canvas.addEventListener('pointerup',releaseOrbit);canvas.addEventListener('pointercancel',releaseOrbit);canvas.addEventListener('lostpointercapture',releaseOrbit);
}
function updateLever(){let a=state,lever=$('lever'),text=a.emergency?'Emergency':notchLabels[a.notch+3];$('lever-grip').style.top=(9+(3-a.notch)*82/6)+'%';lever.setAttribute('aria-valuenow',a.notch);lever.setAttribute('aria-valuetext',text);lever.setAttribute('aria-disabled',a.ended||a.emergency||a.turnbackPending!==null);lever.classList.toggle('locked',a.ended||a.emergency||a.turnbackPending!==null)}
function updateDial(mph){$('dial-needle').style.transform='translate(-50%,0) rotate('+(45+clamp(mph,0,80)/80*270)+'deg)'}
function drawMini(){let mini=$('mini'),ctx=mini.getContext('2d');if(!ctx)return;let w=mini.width,h=mini.height,margin=27;ctx.clearRect(0,0,w,h);ctx.fillStyle='#0e1e24';ctx.fillRect(0,0,w,h);
 let {minX:minx,maxX:maxx,minZ:minz,maxZ:maxz}=route.bounds,dx=Math.max(maxx-minx,10),dz=Math.max(maxz-minz,10),scale=Math.min((w-2*margin)/dx,(h-2*margin)/dz),cx=(minx+maxx)/2,cz=(minz+maxz)/2,px=p=>[w/2+(p[0]-cx)*scale,h/2+(p[1]-cz)*scale];ctx.strokeStyle='#263a41';ctx.lineWidth=1;for(let x=20;x<w;x+=25){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}for(let y=20;y<h;y+=25){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
 if(route.useNetwork){ctx.strokeStyle='#53676e';ctx.lineWidth=3;
 for(const lane of route.network.lanes.values()){if(lane.dir===1&&route.network.edges[lane.edge].lanes.length===2)continue;ctx.beginPath();
   lane.base.forEach((a,i)=>{const p=px([a.x,a.z]);if(i===0)ctx.moveTo(...p);else ctx.lineTo(...p)});ctx.stroke();}}
 ctx.strokeStyle=route.color;ctx.lineWidth=8;ctx.lineJoin='round';ctx.beginPath();for(let i=0,step=Math.max(1,Math.ceil(samples.length/500));i<samples.length;i+=step){let p=px([samples[i].x,samples[i].z]);if(i===0)ctx.moveTo(...p);else ctx.lineTo(...p)}ctx.lineTo(...px([samples.at(-1).x,samples.at(-1).z]));ctx.stroke();
 for(let i=0;i<points.length;i++){if(i!==0&&i!==points.length-1&&i!==state.target&&i%Math.max(1,Math.ceil(points.length/150))!==0)continue;let [x,y]=px(points[i]);ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fillStyle=i<state.target?'#a1d7ba':'#f0e6d2';ctx.fill();ctx.strokeStyle='#101e24';ctx.lineWidth=3;ctx.stroke()}
 if(lead&&lead.active){let [lx,ly]=px(horizontal(clamp(BNSDriveRoute.trafficTrackS(route,lead),0,total)));ctx.fillStyle='#f88e82';ctx.fillRect(lx-4,ly-4,8,8)}
 let [x,y]=px(horizontal(clamp(state.s,0,total)));ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.fillStyle='#e9c578';ctx.fill();ctx.strokeStyle='#0b1a1f';ctx.lineWidth=4;ctx.stroke();
}

// Only the actual same-origin BNS parent may hand us a route. No save file,
// live game object, fetched map tile, or network call is needed in the viewer.
let started=false;
function sendParent(type,message){
    if(window.parent!==window)window.parent.postMessage(message?{type,message}:{type},window.location.origin);
}
function checkDriveScripts(){
    // A failed dependency can prevent route.js from publishing BNSDriveRoute.
    // Diagnose that first, not the later ReferenceError or an unrelated GPU failure.
    const scripts=[
        ['../js/track-standard.js', typeof BNSTrackStandard!=='undefined' && BNSTrackStandard.profiles],
        ['../js/drive-fleet.js', typeof BNSDriveFleet!=='undefined' && typeof BNSDriveFleet.resolve==='function'],
        ['../js/terrain-transitions.js', typeof BNSDriveTerrain!=='undefined' && BNSDriveTerrain.heights && typeof BNSDriveTerrain.plan==='function'],
        ['station-structures.js', typeof BNSStationStructures!=='undefined' && Array.isArray(BNSStationStructures)],
        ['fleet-models.js', typeof BNSFleetModels!=='undefined' && typeof BNSFleetModels.draw==='function'],
        ['route.js', typeof BNSDriveRoute!=='undefined' && typeof BNSDriveRoute.build==='function'],
        ['operations.js', typeof BNSDriveOps!=='undefined' && typeof BNSDriveOps.build==='function'],
        ['sound.js', typeof window.BNSDriveSound!=='undefined' && typeof window.BNSDriveSound.update==='function']
    ];
    const missing=scripts.find(([,loaded])=>!loaded);
    if(missing)throw Error('Simulator script missing or incompatible: '+missing[0]+'. Return to the map, reload the game, and check that the latest files are installed.');
}
window.addEventListener('message',event=>{
    if(started||window.parent===window||event.source!==window.parent||
        event.origin!==window.location.origin||event.data?.type!=='bns-drive3d-load')return;
    started=true;
    try{
        checkDriveScripts();
        RAIL_CENTRE=(BNSTrackStandard.gauge+BNSTrackStandard.railHeadWidth)/2;
        gl=canvas.getContext('webgl',{antialias:true,alpha:false,preserveDrawingBuffer:false});
        if(!gl)throw Error('WebGL is unavailable. Try Chrome or Edge with hardware acceleration enabled.');
        configureRoute(event.data.snapshot);setup();buildSignAtlas();buildScene();bind();cameraMode('cab');
        $('cockpit').removeAttribute('inert');$('error').hidden=true;
        updateUI();render();last=performance.now();requestAnimationFrame(tick);sendParent('bns-drive3d-ready');
    }catch(error){
        $('error').hidden=false;$('error').textContent='3D scene could not start: '+error.message;sendParent('bns-drive3d-error',error.message);
    }
});
