'use strict';
const assert=require('node:assert/strict');
const Fleet=require('../js/drive-fleet'),Route=require('../drive3d/route'),Ops=require('../drive3d/operations');
const close=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' ≠ '+b);
const f={version:1,service:{name:'Custom fleet',bullet:'X',category:'subway'},path:[[40.75,-73.98],[40.77,-73.98],[40.79,-73.98]],
    stops:[0,1,2].map(i=>({id:i,pointIndex:i,name:'S'+i,lat:40.75+i*.02,lng:-73.98})),terminalEnds:{start:true,end:true}};
function build(id,category='subway',name='Custom fleet',reverse=false){
    return Route.build({...f,service:{...f.service,name,category,fleet:id,reverse}});
}
const legacy=build(undefined);
assert.equal(legacy.fleet.id,'legacy');close(legacy.trainLength,5*16.65);
for(const entry of Object.values(Fleet.catalog)){
    const r=build(entry.id,entry.category==='sir'?'light_rail':entry.category,entry.category==='sir'?'SIRR':'Custom fleet');
    assert.equal(r.fleet.id,entry.id);
    close(r.trainLength,entry.units.reduce((s,u)=>s+u.pitch,0));
    assert.equal(r.vehicleCount,entry.vehicles);
    assert.equal(r.consist.forward.length,r.carCount);
    for(const direction of [r.consist.forward,r.consist.reverse]){
        close(direction[0].front,0);close(direction.at(-1).back,r.trainLength);
        direction.forEach((v,i)=>{assert(v.unit.pitch>0&&v.unit.width>0&&v.unit.height>0);
            if(i)close(v.front,direction[i-1].back);
            assert(v.unit.doors.every(d=>Math.abs(d.z)+d.width/2<=v.unit.bodyLength/2+.001),'Door lies within actual unit');
        });
    }
}
close(build('r46-8').trainLength,8*75*.3048);
close(build('r62a-10').trainLength,10*(51+4/12)*.3048);
close(build('r160-10').trainLength,10*60.5*.3048);
close(build('pa5-9').trainLength,9*51*.3048);
for(const id of ['hblr','nlr']){
    const short=build(id+'-3','light_rail'),long=build(id+'-5','light_rail');
    close(short.trainLength,90*.3048);close(long.trainLength,127*.3048);
    assert.equal(short.carCount,3);assert.equal(long.carCount,5);
    assert.equal(long.vehicleCount,1);
    assert.equal(long.fleet.units.reduce((n,u)=>n+u.bogies.length,0),4);
    assert.equal(Route.platformHeight(long,long.stops[0]).type,'low');
    close(Route.platformHeight(long,long.stops[0]).deck,.59);
    assert.equal(Route.platformHeight(long,{platformHeight:'high'}).type,'high');
    close(build(id+'-5-double','light_rail').trainLength,2*long.trainLength);
}
// Airport fleets are opt-in and stay isolated from subway/light rail choices.
assert.equal(Fleet.options('airtrain').length,5);
assert.equal(build('jfk-airtrain-2').fleet.id,'legacy');
assert.equal(build(undefined,'airtrain').fleet.id,'legacy');
for(let n=1;n<=4;n++){
    const r=build('jfk-airtrain-'+n,'airtrain','AirTrain JFK');
    close(r.trainLength,17.602*n);assert.equal(r.carCount,n);assert.equal(r.fleet.guideway,'lim');
    assert.equal(r.fleet.units[0].doors.length,2);close(r.fleet.units[0].doors[0].width,1.83);
    close(Route.platformHeight(r,r.stops[0]).deck,1.358);
    assert(r.fleet.units.every(u=>u.driverless&&u.panoramicEnds==='both'&&!u.cab&&!u.gangway));
    assert(r.consist.reverse.every(v=>v.facing===-1));
}
const ewr=build('ewr-airtrain-6','airtrain','AirTrain EWR');
close(ewr.trainLength,30.48);assert.equal(ewr.carCount,6);
assert.equal(ewr.fleet.guideway,'straddle');
assert.equal(ewr.fleet.units.reduce((n,u)=>n+u.bogies.length,0)+(ewr.fleet.sharedBogie?ewr.carCount-1:0),7);
assert(ewr.fleet.units.every(u=>u.runningGear==='monorail'&&u.driverless&&u.doors.length===1));
assert.equal(ewr.consist.forward.filter(v=>v.openBack).length,0);
assert.equal(ewr.consist.forward[0].facing,1);assert.equal(ewr.consist.forward.at(-1).facing,-1);
assert.equal(Ops.build(ewr).profile.max,25);
const consist=build('alp46-multi','commuter_rail');
assert.equal(consist.consist.forward[0].unit.role,'locomotive');
assert.equal(consist.consist.forward.at(-1).unit.role,'cab');
assert.equal(Fleet.unitsFor(consist,{consistReversed:true})[0].unit.role,'cab');
assert.equal(Fleet.unitsFor(build('alp46-multi','commuter_rail','NJT',true),{})[0].unit.role,'cab');
assert.equal(Fleet.unitsFor(build('alp46-multi','commuter_rail','NJT',true),{consistReversed:true})[0].unit.role,'locomotive');
assert.equal(consist.consist.forward.filter(v=>v.unit.decks===2).length,6);
close(consist.trainLength,(64+6*85)*.3048);
assert(consist.trackStart<=-consist.trainLength-18);
const ops=Ops.build(consist);
assert(ops.spacing>=consist.trainLength+50);
const at=consist.total/2,a={s:at,active:true},b={s:at+consist.trainLength-2,active:true},c={s:at+consist.trainLength+10,active:true};
assert(Ops.physicalOverlap(consist,a,b),'Mixed-length consist physically overlaps');
assert(!Ops.physicalOverlap(consist,a,c),'Actual consist length keeps separate trains apart');
assert.equal(build('not-a-fleet').fleet.id,'legacy');
assert.equal(build('hblr-5').fleet.id,'legacy','Incompatible family falls back safely');
assert.equal(build('r211s-5','light_rail','SIRR').fleet.id,'r211s-5');
assert.equal(Route.platformHeight(build('r211s-5','light_rail','SIRR'),{}).type,'high');
console.log('Fleet registry, '+Object.keys(Fleet.catalog).length+' formations, section/consist length, reversal, platform and collision checks passed.');
// Each catalog unit gets a reference-specific visual profile, valid shell,
// transparent windows, door animation and selectable passenger interior.
const Models=require('../drive3d/fleet-models');
const seen=new Set();
function primitives(u,door=0,doorSide=1,openFront=false,openBack=false){
 const boxes=[],panes=[],primitives=[];
 function collect(...args){primitives.push(args);}
 Models.draw(u,{openFront,openBack},{
   box:(...args)=>{boxes.push(args);collect(...args)},quad:collect,glass:(...args)=>{panes.push(args);collect(...args)},
   rod:collect,beam:collect,sign:collect
 },{door,doorSide,leading:u.cab});
 const finite=v=>Array.isArray(v)?v.every(finite):typeof v==='number'?Number.isFinite(v):true;
 assert(primitives.every(finite),'Finite reference model '+u.id);
 assert(boxes.every(b=>b[3]>0&&b[4]>0&&b[5]>0),'Positive box dimensions '+u.id);
 return {boxes,panes};
}
for(const f of Object.values(Fleet.catalog))for(const u of f.units){
 if(seen.has(u.id))continue;seen.add(u.id);
 assert(Models.style(u));const d=Models.dimensions(u);
 assert(d.top>d.ceiling&&d.ceiling>d.deck,'Interior headroom '+u.id);
 const closed=primitives(u),opened=primitives(u,1,1);
 assert(closed.boxes.length>15);
 if(u.family!=='locomotive'){
   assert(closed.panes.length>0,'Real window apertures '+u.id);
   for(const view of Models.interiorViews(u)){
     const {eye,target}=Models.interiorPose(u,view,u.cab);
     assert(eye.every(Number.isFinite)&&target.every(Number.isFinite));
     assert(Math.abs(eye[2])<d.half&&eye[1]<d.ceiling&&eye[1]>d.lower);
   }
   if(u.doors.length){
      const center=p=>p.reduce((acc,v)=>acc+v[2],0)/4;
      const side=p=>p.every(v=>v[0]>0)?1:p.every(v=>v[0]<0)?-1:0;
      assert(closed.panes.some((p,i)=>side(p)===1&&Math.abs(center(p)-center(opened.panes[i]))>.2),'Door panes slide '+u.id);
      assert(closed.panes.every((p,i)=>side(p)!==-1||Math.abs(center(p)-center(opened.panes[i]))<1e-8),'Opposite doors stay closed '+u.id);
   }
 }
 if(u.cab&&!u.legacy){
    const fn=Models.noseTransform(u);assert(fn(-1,d.top,d.half).every(Number.isFinite));
    assert(Math.abs(fn(-1,d.top,d.half)[0])<=1);
 }
}
for(const id of ['r211t-10','hblr-5-double','nlr-3-double']){
 const fleet=Fleet.catalog[id],c=Fleet.consist(fleet),n=fleet.units.length;
 assert.equal(c.forward.filter(v=>v.openBack).length,n-2,'Open corridors terminate between coupled sets '+id);
 for(let i=0;i<n;i++){
    const a=c.forward[i],b=c.reverse[n-1-i];
    assert.equal(a.canonicalIndex,b.canonicalIndex);assert.equal(a.facing,-b.facing);
    assert.equal(a.openFront,b.openBack);assert.equal(a.openBack,b.openFront);
 }
}
assert.equal(Models.style(Fleet.catalog['m8-4'].units[0]).saloon,'three');
assert.equal(Models.style(Fleet.catalog['alp46-multi'].units[1]).saloon,'two');
assert.equal(Models.interiorViews(Fleet.catalog['alp46-multi'].units[0]).length,0);
assert.equal(Models.style(Fleet.catalog['r46-8'].units[0]).saloon,'mixed');
console.log('Detailed fleet models: '+seen.size+' unique rigid unit types, positive geometry, transparent windows, platform-side doors, nose shapes, deck cameras, connected-set gangways and physical orientation passed.');

assert.deepEqual(Models.interiorViews(Fleet.catalog['jfk-airtrain-1'].units[0]),['Saloon','Panorama']);
assert.deepEqual(Models.interiorViews(ewr.fleet.units[0]),['Saloon','Panorama']);
assert.deepEqual(Models.interiorViews(ewr.fleet.units[1]),['Saloon']);
const lamps=[];
Models.draw(Fleet.catalog['jfk-airtrain-1'].units[0],{}, {box(){},quad(){},glass(){},beam(){},sign(){},rod:(a,b,r,c,mat)=>{if(mat===8)lamps.push({z:a[2],c})}},
    {leadingEnd:1,trailingEnd:-1});
assert(lamps.some(l=>l.z>0&&l.c[0]===1));assert(lamps.some(l=>l.z<0&&l.c[0]===.85),'Single double-ended JFK car has white front and red rear markers');
const truck=[];
Models.airtrainBogie({box(){},rod:(a,b)=>truck.push({a,b})},0,2.06);
assert(truck.some(t=>t.a[1]!==t.b[1]&&t.a[0]===t.b[0]),'Horizontal guide wheel axes distinguish the monorail bogie');
console.log('JFK and EWR: 5 selectable formations, independent double-end cars, six-car/7-bogie monorail, side doors, panorama and guideway types passed.');
