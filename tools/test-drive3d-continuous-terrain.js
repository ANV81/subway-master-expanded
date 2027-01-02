'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route');
const point=(x,z)=>[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))];
// Long interstations reproduce the short local terrain zones leaving a
// large undesired gap, rather than relying on one specific user's map.
const points=[0,800,1600,2400,3200].map(z=>point(0,z)).concat([point(25,800),point(25,2400)]);
const design=environment=>({platform:'auto',tracks:0,labels:[],bearing:null,offset:0,length:0,environment});
const fixture=(settings,reverse=false,network=true,skip=false,category='light_rail')=>{
 const ids=reverse?[4,3,2,1,0]:[0,1,2,3,4];
 const edges=[0,1,2,3].map(i=>({a:i,b:i+1,path:[points[i],points[i+1]],services:[[1],[1]]}));
 edges.push({a:5,b:6,path:[points[5],points[6]],services:[[2],[2]]});
 const stops=ids.map((id,i)=>({id,name:'Terrain test '+id,pointIndex:i,lat:points[id][0],lng:points[id][1],environment:settings[id]}));
 const landmarks=skip?stops.splice(2,1):[];
 return {version:1,service:{id:1,name:'Continuous terrain test',category,reverse},path:ids.map(id=>points[id]),stops,landmarks,
  terminalEnds:{start:true,end:true},...(network?{network:{edges,
   visits:ids.slice(0,-1).map((id,i)=>[i,i+1,reverse?id-1:id,reverse?1:0]),
   links:[0,1,2].flatMap(i=>[[i,0,i+1,0],[i+1,1,i,1]]),
   stationServices:[0,1,2,3,4,5,6].map(i=>[i,[i<5?1:2]]),
   complexNodes:[...settings.flatMap((env,i)=>env&&env!=='auto'?[[i,i,0,'auto',design(env)]]:[]),
    [5,5,0,'auto',design('open_cut')],[6,6,0,'auto',design('open_cut')]]}}:{})};
};
for(const [env,grade,kind] of [['overground',0,'surface'],['underground',-8,'tunnel'],['elevated',9,'urban'],['street',0,'street'],['open_cut',-4.5,'cut']]){
 for(const reverse of [false,true])for(const network of [false,true])for(const skip of [false,true]){
  const snap=fixture([undefined,env,env,env,undefined],reverse,network,skip,env==='underground'?'light_rail':'subway');
  const r=model.build(snap),a=r.visualStations[1].s,b=r.visualStations[3].s;
  assert.equal(r.useNetwork,network);
  assert.equal(r.environmentSpans.length,1,'Three matching stations coalesce into one corridor');
  assert.deepEqual(r.environmentSpans[0],{lo:a,hi:b,environment:env});
  for(let s=a;s<=b;s+=13){
    assert.equal(model.elevation(r,s),grade,'Continuous rails '+env);
    assert.equal(model.sceneAt(r,s).kind,kind,'Continuous scenery '+env);
    assert.equal(model.isUnderground(r,s),env==='underground','Continuous daylight/tunnel state');
  }
  assert.equal(model.elevation(r,b),grade);
  assert.equal(model.sceneAt(r,(a+r.visualStations[0].s)/2).environment,undefined,'An automatic neighboring station is not silently converted');
  assert.equal(model.sceneAt(r,(b+r.visualStations[4].s)/2).environment,undefined);
  if(skip)assert(r.landmarks.some(st=>st.id===2)&&!r.stops.some(st=>st.id===2),'Passing the intermediate station preserves its environment without adding a stop');
  if(network){
    for(const i of [1,2])for(const lane of r.network.edges[i].lanes){
      for(const f of [.01,.25,.5,.75,.99]){
        assert.equal(model.networkGrade(r,lane,lane.length*f),grade);
        assert.equal(model.networkEnvironment(r,lane,lane.length*f),env);
      }
    }
    for(const lane of r.network.edges[4].lanes){
      assert.equal(model.networkEnvironment(r,lane,lane.length/2),'open_cut','Matching off-route groups preserve open cut on the whole branch');
      assert.equal(model.networkGrade(r,lane,lane.length/2),-4.5);
    }
  }
  r.terrain='elevated';
  assert.equal(model.elevation(r,(a+b)/2),9);
  assert.equal(model.sceneAt(r,(a+b)/2).environment,undefined);
  assert(!model.isUnderground(r,(a+b)/2),'Manual terrain selector still overrides saved settings');
  r.terrain='auto';
  assert.equal(model.elevation(r,(a+b)/2),grade,'Returning to automatic restores the corridor');
 }
}
for(const middle of [undefined,'auto','overground','open_cut']){
 const r=model.build(fixture([undefined,'underground',middle,'underground',undefined],false,true,true));
 assert.equal(r.environmentSpans.length,0,'An independent passed station must break inference');
 const between=(r.visualStations[1].s+r.visualStations[2].s)/2;
 if(middle&&middle!=='auto'){
  assert.equal(r.environmentTransitions.length,2,'Different authored environments form a continuous transition');
  assert.equal(model.sceneAt(r,between).environment,'open_cut','An exposed below-street approach stays in a trench');
 }else assert.equal(model.sceneAt(r,between).environment,undefined,'Automatic still breaks inference');
 assert.equal(model.sceneAt(r,r.visualStations[2].s).environment,middle==='auto'?undefined:middle);
}
// Closed itinerary: the last repeated visit is the physical seam; rotating
// the departure cannot lose the saved terrain between consecutive stops.
const circuit=[[40.71,-74],[40.71,-73.99],[40.70,-73.99],[40.71,-74]];
const loop={version:1,service:{id:1,name:'Underground loop test',category:'light_rail',closed:true},path:circuit,
 stops:circuit.map(([lat,lng],i)=>({id:i%3,name:'Loop '+(i%3),pointIndex:i,lat,lng,environment:'underground'}))};
for(const visit of [0,1,2]){
 const r=model.build(model.rotateSnapshot(loop,visit));
 assert.equal(r.environmentSpans.length,1);
 for(let s=0;s<=r.total;s+=23)assert(model.isUnderground(r,s)&&model.elevation(r,s)===-8);
}
console.log('Continuous station environments: long spans, all five types, both directions, passed stations, selected and neighboring network tracks, manual override and rotated loops passed.');

module.exports=function(run,sandbox){
 for(const network of [true,false]){
  sandbox.tunnelSnapshot=fixture([undefined,'underground','underground','underground',undefined],false,network);
  run('configureRoute(tunnelSnapshot);buildSignAtlas();trafficEnabled=false;lead=null;state.s=(route.stopD[1]+route.stopD[2])/2;state.target=2;buildScene();cameraMode("front");render();updateUI()');
  assert.equal(run('sceneDay(state.s)'),0,'No daylight returns between matching underground stations');
  assert.match(run("$('env').textContent"),/Underground/);
  // Inspect the uploaded buffer rather than just a requested scene label.
  // A tunnel ceiling spans the corridor at grade + 5.56 m.
  assert(run(`(()=>{buildSceneChunk(chunkIndex(state.s));
    const data=chunkCache.get(chunkIndex(state.s)).buffer.data;
    for(let i=0;i<data.length;i+=STRIDE)if(data[i+9]===16&&Math.abs(data[i+1]-(-8+5.56))<.002)return true;
    return false})()`),'Rendered tunnel ceiling exists in the middle of a long interstation');
 }
 console.log('Continuous tunnel renderer: dark cab scenery and physical tunnel ceiling in long interstations passed.');
};
