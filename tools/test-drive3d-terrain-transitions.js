'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route'),T=require('../js/terrain-transitions');
const lat=40.71,lng=-74,point=m=>[lat,lng+m/(111320*Math.cos(lat*Math.PI/180))];
const ids=[10,11,12,13,14],coords=[0,700,1250,1750,2450].map(point);
const environments=['underground','underground','open_cut','street','street'];
const design=environment=>({platform:'auto',tracks:0,labels:[],bearing:null,offset:0,length:0,environment});
const config={from:11,to:12,position:70,ramp:140,style:'smooth'};
function fixture(reverse=false,network=true,custom=false,skip=false){
    const order=reverse?[4,3,2,1,0]:[0,1,2,3,4];
    const all=order.map((j,i)=>({id:ids[j],node:ids[j],name:'Transition '+ids[j],lat:coords[j][0],lng:coords[j][1],pointIndex:i,environment:environments[j]}));
    const landmarks=skip?all.splice(2,1):[];
    const edges=ids.slice(0,-1).map((id,i)=>({a:id,b:ids[i+1],path:[coords[i],coords[i+1]],services:[[1],[1]]}));
    return {version:1,service:{id:1,name:'Terrain transitions',bullet:'T',category:'light_rail',reverse},path:order.map(i=>coords[i]),stops:all,landmarks,
        terminalEnds:{start:true,end:true},...(custom?{terrainTransitions:[config]}:{}),
        ...(network?{network:{explicitSharing:true,edges,visits:order.slice(0,-1).map((j,i)=>[i,i+1,reverse?j-1:j,reverse?1:0]),
        links:[0,1,2].flatMap(i=>[[i,0,i+1,0],[i+1,1,i,1]]),stationServices:ids.map(id=>[id,[1]]),
        complexNodes:ids.map((id,i)=>[id,id,0,'auto',design(environments[i])])}}:{})};
}
const close=(a,b,tol=.0001)=>assert(Math.abs(a-b)<tol,a+' != '+b);
for(const network of [false,true])for(const custom of [false,true])for(const skip of [false,true]){
    const f=model.build(fixture(false,network,custom,skip)),r=model.build(fixture(true,network,custom,skip));
    assert.equal(f.environmentTransitions.length,2);assert.equal(r.environmentTransitions.length,2);
    const a=f.environmentTransitions[0],b=r.environmentTransitions[1];
    close(a.at,f.total-b.at);close(a.rampLo,f.total-b.rampHi);close(a.rampHi,f.total-b.rampLo);
    assert.equal(a.custom,custom);
    if(custom){close((a.at-a.lo)/(a.hi-a.lo),.7);close(a.rampHi-a.rampLo,140);}
    else close((a.at-a.lo)/(a.hi-a.lo),.5);
    // Full interstation is authored, monotonic, continuous and reverse invariant.
    let previous=-Infinity;
    for(let s=a.lo;s<=a.hi;s+=.5){
        const y=model.elevation(f,s);assert(y>=-8.00001&&y<=-4.49999&&y>=previous-.00001);
        close(y,model.elevation(r,f.total-s));previous=y;
        const expect=s<a.at?'tunnel':'cut';assert.equal(model.sceneAt(f,s).kind,expect);
    }
    close(model.elevation(f,a.lo),-8);close(model.elevation(f,a.hi),-4.5);
    close(model.elevation(f,a.rampLo),-8);close(model.elevation(f,a.rampHi),-4.5);
    assert(model.daylightAt(f,a.at-3)<model.daylightAt(f,a.at+3));close(model.daylightAt(f,a.at),.5);
    const street=f.environmentTransitions[1];
    assert.equal(model.sceneAt(f,street.at+1).kind,'cut','No pavement across a train still below street level');
    assert.equal(model.sceneAt(f,street.surfaceAt+1).kind,'street');
    // No new passenger stop, and a passed station still influences terrain.
    assert.equal(f.stops.length,skip?4:5);
    if(network){
        const lane=f.network.edges[1].lanes[0],v=f.network.edgeVisits.get(lane.edge);
        for(const x of [.1,.45,.65,.85,.99])close(model.networkGrade(f,lane,x*lane.length),model.elevation(f,v.lo+(v.hi-v.lo)*x));
    }
    f.terrain='surface';assert.equal(model.elevation(f,a.at),0);assert.equal(model.sceneAt(f,a.at).kind,'surface');
    assert.equal(model.daylightAt(f,a.at),undefined);f.terrain='auto';
    close(model.elevation(f,a.lo),-8);
}
const hill=model.build({...fixture(),terrainTransitions:[{...config,style:'hillside',ramp:0}]});
const h=hill.environmentTransitions[0];assert.equal(h.style,'hillside');
assert(h.rampHi-h.rampLo<model.build(fixture()).environmentTransitions[0].rampHi-model.build(fixture()).environmentTransitions[0].rampLo);
assert.equal(model.daylightAt(hill,h.at-9),0);assert.equal(model.daylightAt(hill,h.at+9),1);
const constrained=model.build({...fixture(),terrainTransitions:[{...config,position:0,ramp:5000}]});
const c=constrained.environmentTransitions[0];assert(c.constrained&&c.at>c.lo&&c.rampLo>c.lo&&c.rampHi<c.hi);
assert(T.validList([config]));assert(!T.validList([config,{...config,from:12,to:11}]));assert(!T.validList([{...config,ramp:-1}]));
assert(!T.validList([{...config,position:Infinity}]));assert(!T.validList([{...config,style:'unknown'}]));
// A stale pair can never leak its settings into a different interstation.
const stale=model.build({...fixture(),terrainTransitions:[{...config,to:13}]});
assert(stale.environmentTransitions.every(t=>!t.custom));
console.log('Terrain transitions: continuous monotonic ramps, exact portal, direction parity, configurable compact hillside, constraints, invalid/stale settings, no new stops and manual terrain override passed.');
module.exports=(run,sandbox)=>{
    sandbox.transitionFixture=fixture(false,true,true);
    run('configureRoute(transitionFixture);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.environmentTransitions[0].at-15;state.target=2;buildScene();cameraMode("front");render();updateUI()');
    assert(run('sceneDay(route.environmentTransitions[0].at-15)<sceneDay(route.environmentTransitions[0].at+15)'));
    assert.equal(run('sceneProfile(route.environmentTransitions[0].at-1).kind'),'tunnel');
    assert.equal(run('sceneProfile(route.environmentTransitions[0].at+1).kind'),'cut');
    run('state.s=route.environmentTransitions[0].at+15;buildScene();render();updateUI()');
    assert.match(run("$('env').textContent"),/Open cut/);
    console.log('Portal renderer: finite mesh, tunnel ceiling to open cut and smooth daylight passed.');
};
