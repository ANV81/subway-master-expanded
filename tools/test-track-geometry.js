'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const context = vm.createContext({
    Math, Number, Map, Set, USE_CURVED_TRACKS:true, BEZIER_SHARPNESS:.6,
    loop_simple_circuit:()=>true, loop_wye_curve_handle:()=>null,
    loop_wye_limit_outer_handle:(_a,_b,handle)=>handle,
    track_edge_key:(a,b)=>[a,b].sort().join(':')
});
function latLng(p,q) {
    if (Array.isArray(p)) [p,q]=p;
    if (typeof p==='object') return p;
    return {lat:p,lng:q,distanceTo(other){
        return Math.hypot(other.lat-p,(other.lng-q)*Math.cos(p*Math.PI/180))*111195;
    }};
}
context.L={latLng, point:(x,y)=>({x,y})};
context.map={
    project(p){return {x:p.lng*Math.PI/180,y:Math.log(Math.tan(Math.PI/4+p.lat*Math.PI/360))};},
    unproject(p){return latLng((2*Math.atan(Math.exp(p.y))-Math.PI/2)*180/Math.PI,p.x*180/Math.PI);}
};
let locations=[];
context.get_track_point=id=>({marker:{getLatLng:()=>latLng(locations[id])}});
for (const file of ['js/spline.js','js/track-standard.js','js/subway-line.js','js/subway-drive.js'])
    vm.runInContext(read(file),context,{filename:file});
const run=code=>vm.runInContext(code,context);
const geometry=run('Line.prototype.generate_control_points');
const legacy=run('BezierSpline');
const sampler=run('drive3d_part_sampler');
const shared=run('shared_curve_handle');

function controls(points,loop=null){
    locations=points;
    const line={draw_map:points.map((_,i)=>i),loop_path:loop};
    if(loop) line.draw_map[line.draw_map.length-1]=0;
    geometry.call(line);
    return line;
}
function oldControls(points){
    const spline=new legacy({points:points.map(p=>({x:p[1],y:p[0]})),sharpness:.6});
    return points.slice(1).map((_,i)=>[[spline.controls[i][1].y,spline.controls[i][1].x],
        [spline.controls[i+1][0].y,spline.controls[i+1][0].x]]);
}
function measure(points,i,pair){
    const a=points[i],b=points[i+1],scale=Math.cos((a[0]+b[0])/2*Math.PI/180);
    const dx=(b[1]-a[1])*scale,dy=b[0]-a[0],length=Math.hypot(dx,dy);
    const progress=p=>((p[1]-a[1])*scale*dx+(p[0]-a[0])*dy)/length**2;
    const lateral=p=>Math.abs((p[1]-a[1])*scale*dy-(p[0]-a[0])*dx)/length**2;
    const track={getPath:()=>['M',a,'C',...pair,b]};
    const f=sampler({track,reverse:false}),r=sampler({track,reverse:true});
    let last=0,backtrack=0,deviation=0;
    for(let j=0;j<=200;j++){
        const position=f.position(j/200),p=[position.lat,position.lng];
        const opposite=r.position(1-j/200);
        assert(Math.abs(position.lat-opposite.lat)+Math.abs(position.lng-opposite.lng)<1e-10,'Reverse samples follow same geometry');
        const along=progress(p);
        backtrack=Math.max(backtrack,last-along);
        deviation=Math.max(deviation,lateral(p));
        last=along;
    }
    return {length,backtrack,deviation,
        reach:Math.max(Math.hypot(pair[0][0]-a[0],(pair[0][1]-a[1])*scale),
            Math.hypot(pair[1][0]-b[0],(pair[1][1]-b[1])*scale))/length};
}
function check(points,line){
    for(let i=0;i<points.length-1;i++){
        if(points[i][0]===points[i+1][0]&&points[i][1]===points[i+1][1]) continue;
        const m=measure(points,i,line.control_points[i]);
        assert(m.reach<=1/3+1e-4,'Every ordinary control is bounded by its own chord');
        assert(m.backtrack<1e-6,'Curve must not reverse progress');
        assert(m.deviation<.25,'Lateral deviation must stay proportional to the segment');
    }
}
const uneven=[[40.68,-73.84],[40.67,-73.83],[40.6699,-73.83],[40.64,-73.82]];
const old=measure(uneven,1,oldControls(uneven)[1]);
assert(old.reach>10,'Regression fixture reproduces oversized original controls');
const repaired=controls(uneven);
check(uneven,repaired);
const fixed=measure(uneven,1,repaired.control_points[1]);
assert(fixed.deviation<old.deviation/10,'Unbalanced S-bend is removed');
// A real authored corner remains a curve, not a straight-line rewrite.
const corner=[[40.75,-73.98],[40.751,-73.98],[40.751,-73.979]];
const cornerLine=controls(corner);
assert(measure(corner,0,cornerLine.control_points[0]).deviation>.01);
check(corner,cornerLine);
// Reversed route generates identical physical controls, prior to sharing.
const reverse=controls(uneven.slice().reverse());
for(let i=0;i<repaired.control_points.length;i++){
    const a=repaired.control_points[i],b=reverse.control_points.at(-1-i).slice().reverse();
    for(let j=0;j<2;j++) assert(Math.abs(a[j][0]-b[j][0])+Math.abs(a[j][1]-b[j][1])<1e-12);
}
const averaged=[shared([{line:{id:1},pair:repaired.control_points[1]},
    {line:{id:2},pair:reverse.control_points.at(-2).slice().reverse()}],1,0),
    shared([{line:{id:1},pair:repaired.control_points[1]},
    {line:{id:2},pair:reverse.control_points.at(-2).slice().reverse()}],2,1)];
assert(measure(uneven,1,averaged).reach<1/3);
const loop=[[40.75,-73.98],[40.751,-73.98],[40.751,-73.979],[40.75,-73.979],[40.75,-73.98]];
const circle=controls(loop,{terminals:[]});
check(loop,circle);
const incoming=circle.control_points.at(-1)[1],outgoing=circle.control_points[0][0];
assert(Math.abs(incoming[0]+outgoing[0]-2*loop[0][0])<1e-12);
assert(Math.abs(incoming[1]+outgoing[1]-2*loop[0][1])<1e-12);
const turnaround=controls(loop,{terminals:[2]});
assert.deepEqual(turnaround.control_points[1][1],turnaround.control_points[2][0],
    'Explicit turnaround retains its common approach handle');
check([[40.75,-73.98],[40.75,-73.98],[40.76,-73.98]],controls([[40.75,-73.98],[40.75,-73.98],[40.76,-73.98]]));
const data=JSON.parse(read('game-starters/game-start-2027-regional.json'));
const stations=new Map(data.stations.map(s=>[s.id,[s.lat,s.lng]]));
let repairedEdges=0,maxOld=0,maxFixed=0;
for (const line of data.lines.filter(l=>l.draw_map.length>1 && l.draw_map.every(id=>stations.has(id)) && !l.loop_path)){
    const points=line.draw_map.map(id=>stations.get(id));
    const fresh=controls(points),original=oldControls(points);
    check(points,fresh);
    for(let i=0;i<points.length-1;i++){
        if(points[i][0]===points[i+1][0]&&points[i][1]===points[i+1][1])continue;
        const a=measure(points,i,original[i]),b=measure(points,i,fresh.control_points[i]);
        if(a.reach>1/3){repairedEdges++;maxOld=Math.max(maxOld,a.reach);maxFixed=Math.max(maxFixed,b.reach);}
    }
    if(['A','Pt Jefferson Branch-HP','Montauk Branch-HP','Oyster Bay Branch-HP','AirTrain EWR'].includes(line.name))
        console.log(line.name+': proportional controls and matching 3D samples passed');
}
assert(repairedEdges>0);
console.log('Regional ordinary edges with oversized legacy controls:',repairedEdges,
    'worst legacy ratio:',maxOld.toFixed(2),'worst repaired ratio:',maxFixed.toFixed(2));
