'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const base=path.join(__dirname,'../drive3d');
const html=fs.readFileSync(path.join(base,'index.html'),'utf8');
const scripts=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);
const version=html.match(/NETWORK DRIVE · ([\d.]+)/)[1];
assert(scripts.every(src=>src.endsWith('?v='+version)),'Viewer scripts must share the viewer release');
assert(fs.readFileSync(path.join(base,'../js/subway-drive.js'),'utf8').includes("drive3d/index.html?v="+version),'Map must open the matching viewer release');

function startup(missing,webgl){
    const events={},messages=[],loadErrors=[],error={hidden:true},parent={postMessage(data){messages.push(data)}};
    let glRequests=0;
    const canvas={getContext(){glRequests++;return webgl?{}:null}};
    const sandbox={console,performance:{now:()=>0},document:{getElementById(id){return id==='world'?canvas:error}},window:{parent,location:{origin:'http://localhost:8001'},addEventListener(k,v){events[k]=v}}};
    const context=vm.createContext(sandbox);
    for(const src of scripts){
        const file=src.split('?')[0];
        if(file===missing)continue;
        try{vm.runInContext(fs.readFileSync(path.resolve(base,file),'utf8'),context,{filename:file});}
        catch(e){loadErrors.push({file,message:e.message});}
    }
    assert.equal(typeof events.message,'function','Startup listener must survive failed dependencies: '+JSON.stringify(loadErrors));
    events.message({origin:'http://localhost:8001',source:parent,data:{type:'bns-drive3d-load',snapshot:{}}});
    assert.equal(error.hidden,false);
    assert.equal(messages.length,1);
    assert.equal(messages[0].type,'bns-drive3d-error');
    assert.equal(error.textContent,'3D scene could not start: '+messages[0].message);
    return {message:messages[0].message,loadErrors,glRequests};
}
for(const missing of scripts.map(src=>src.split('?')[0]).filter(file=>file!=='engine.js')){
    const result=startup(missing,true);
    assert(result.message.includes('Simulator script missing or incompatible: '+missing),result.message);
    assert.equal(result.glRequests,0,'Check script dependencies before requesting WebGL');
}
const terrain=startup('../js/terrain-transitions.js',true);
assert(terrain.loadErrors.some(e=>e.file==='route.js' && e.message.includes('heights')),'Reproduce the missing-terrain regression');
const noGPU=startup(null,false);
assert.equal(noGPU.loadErrors.length,0);
assert.equal(noGPU.glRequests,1);
assert.match(noGPU.message,/WebGL is unavailable/);
// The map must display the viewer's actual error (and ignore unrelated windows).
{
    const events={},status={textContent:''},frameWindow={},origin='http://localhost:8001';
    const inert={addEventListener(){},focus(){}};
    const context=vm.createContext({
        BNSTrackStandard:{mapSampleMetres:10}, L:{DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}}},
        $:()=>({on(){}}),document:{getElementById:id=>id==='drive3d-load-status'?status:inert},
        window:{location:{origin},addEventListener(type,handler){events[type]=handler}},
        initialize_drive3d_terrain(){},clearTimeout(){},frameWindow
    });
    vm.runInContext(fs.readFileSync(path.join(base,'../js/subway-drive.js'),'utf8'),context);
    vm.runInContext('initialize_drive3d(); drive3d_session={frame:{contentWindow:frameWindow},timeout:null}',context);
    const data={type:'bns-drive3d-error',message:terrain.message};
    events.message({origin,source:{},data});
    assert.equal(status.textContent,'');
    events.message({origin,source:frameWindow,data});
    assert.equal(status.textContent,'3D could not start: '+terrain.message);
}
console.log('3D startup: HTML script order and release URLs, 8 missing dependency cases including the terrain regression, genuine WebGL error, and map error reporting passed.');
