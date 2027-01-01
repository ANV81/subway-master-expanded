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
