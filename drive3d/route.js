/* BNS Drive 3D: immutable route snapshot / metric path model. No DOM or game globals. */
(function (root, factory) {
    var api = factory(typeof module === 'object' && module.exports ? require('./station-structures') : root.BNSStationStructures || [],
        typeof module === 'object' && module.exports ? require('../js/track-standard') : root.BNSTrackStandard,
        typeof module === 'object' && module.exports ? require('../js/drive-fleet') : root.BNSDriveFleet,
        typeof module === 'object' && module.exports ? require('../js/terrain-transitions') : root.BNSDriveTerrain);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.BNSDriveRoute = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (stationStructures,Standard,Fleet,Terrain) {
    'use strict';
    const RAD = Math.PI / 180, clamp = (n, a, b) => Math.min(b, Math.max(a, n));
    const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const coord = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
    const color = (value, fallback) => /^#[\da-f]{6}$/i.test(String(value)) ? value : fallback;

    // Illustrative simulator standards, not surveyed track specifications.
    const PLATFORM_HALF=Object.fromEntries(Object.entries(Standard.profiles).map(([k,v])=>[k,v.platformHalf]));
    // Minimum radii for NEW inferred transitions only. If the user's
    // geography cannot fit them, retain the authored curve and speed limit.
    const INFERRED_RADIUS=Object.fromEntries(Object.entries(Standard.profiles).map(([k,v])=>[k,v.radius]));
    const HALF_SPACING=Standard.trackSpacing/2;
    const STRUCTURE_HEIGHT = {'Subway':-8,'Elevated':9,'Viaduct':9,'Open Cut':-4.5,'At Grade':0,'Embankment':3.6};
    const normalized = s => String(s).toLowerCase().replace(/avenue/g,'av').replace(/street/g,'st').replace(/[^a-z0-9]/g,'');
    const structureIndex = new Map();
    for (const record of stationStructures) {
        for (const token of record[2].split(' ')) {
            if (!structureIndex.has(token)) structureIndex.set(token,[]);
            structureIndex.get(token).push(record);
        }
    }
    function matchStructure(stop, token) {
        const records=structureIndex.get(token)||[];
        const name=normalized(stop.name);
        let best=null,score=Infinity;
        for(const record of records){
            const metres=Math.hypot((stop.lat-record[4])*111132,(stop.lng-record[5])*111320*Math.cos(stop.lat*RAD));
            const candidate=normalized(record[1]),same=name===candidate||name.length>=5&&candidate.length>=5&&(name.includes(candidate)||candidate.includes(name));
            if(metres>(same?185:100))continue;
            const rank=metres-(same?35:0);
            if(rank<score){score=rank;best=record;}
        }
        return best;
    }

    // Rotate a closed itinerary by the selected served VISIT (not station
    // ID, which can repeat on a balloon's shared stem). Keep all path data.
    function rotateSnapshot(snapshot,visit){
        if(!snapshot?.service?.closed||!Number.isInteger(visit)||visit<=0||visit>=snapshot.stops.length-1)return snapshot;
        const cut=snapshot.stops[visit].pointIndex,last=snapshot.path.length-1,offset=i=>i>=cut?i-cut:last-cut+i;
        const rotateSpans=spans=>(Array.isArray(spans)?spans:[]).flatMap(p=>{
            if(!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger)||p[0]<0||p[1]>last||p[0]>=p[1])return [];
            const [a,b]=p;
            return [...(b>cut?[[Math.max(a,cut)-cut,b-cut]]:[]),
                ...(a<cut?[[last-cut+a,last-cut+Math.min(b,cut)]]:[])];
        }).sort((a,b)=>a[0]-b[0]);
        const visits=snapshot.stops.slice(0,-1),ordered=visits.slice(visit).concat(visits.slice(0,visit))
            .map(st=>({...st,pointIndex:offset(st.pointIndex)}));
        return {...snapshot,path:snapshot.path.slice(cut).concat(snapshot.path.slice(1,cut+1)),
            stops:ordered.concat([{...ordered[0],pointIndex:last}]),
            landmarks:(snapshot.landmarks||[]).map(st=>({...st,pointIndex:offset(st.pointIndex)})).sort((a,b)=>a.pointIndex-b.pointIndex),
            singleSpans:rotateSpans(snapshot.singleSpans),pairedSpans:rotateSpans(snapshot.pairedSpans),
            network:snapshot.network?{...snapshot.network,visits:snapshot.network.visits.flatMap(v=>{
                if(v[0]<cut&&v[1]>cut)return []; // served visits are edge boundaries
                return [v[1]<=cut?[last-cut+v[0],last-cut+v[1],...v.slice(2)]:[v[0]-cut,v[1]-cut,...v.slice(2)]];
            }).sort((a,b)=>a[0]-b[0])}:null,departureIndex:0};
    }

    // Directed physical lanes are independent of service identities.
    // A lane end is stitched only to another end used by a real itinerary;
    // the two directions of one edge may never collapse into one junction.
    const laneKey=(edge,dir,slot=0)=>edge+':'+dir+(slot?':'+slot:'');
    const unit=(x,z)=>{const n=Math.hypot(x,z)||1;return [x/n,z/n];};
    function metricPolyline(points){
        let s=0,last=null,out=[];
        for(const p of points){
            if(last)s+=Math.hypot(p[0]-last[0],p[1]-last[1]);
            if(!last||s>out.at(-1).s+1e-6)out.push({s,x:p[0],z:p[1]});
            last=p;
        }
        return out;
    }
    function polyAt(points,s){
        let lo=0,hi=points.length-1;
        if(s<=0)hi=1;else if(s>=points.at(-1).s)lo=hi-1;
        else while(hi-lo>1){const m=(lo+hi)>>1;if(points[m].s<=s)lo=m;else hi=m;}
        const a=points[lo],b=points[hi],t=(s-a.s)/(b.s-a.s);
        return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};
    }
    function baseLaneCenter(lane,s){
        const p=polyAt(lane.base,s),a=polyAt(lane.base,s-1.5),b=polyAt(lane.base,s+1.5),[dx,dz]=unit(b.x-a.x,b.z-a.z);
        const reach=Math.min(55,lane.length*.4),start=1-smooth(s/reach),end=1-smooth((lane.length-s)/reach);
        return {x:p.x-dz*lane.offset+lane.delta[0][0]*start+lane.delta[1][0]*end,
            z:p.z+dx*lane.offset+lane.delta[0][1]*start+lane.delta[1][1]*end};
    }
    function transitionCurve(start,end,fx,fz,ex,ez,room){
        const chord=Math.hypot(end.x-start.x,end.z-start.z);
        if(chord<8)return null;
        const h=Math.min(chord*.38,room*.48);
        return [start,{x:start.x+fx*h,z:start.z+fz*h},{x:end.x-ex*h,z:end.z-ez*h},end];
    }
    function curvePoint(c,t){
        const [a,b,d,e]=c,u=1-t;
        return {x:u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*d.x+t*t*t*e.x,
            z:u*u*u*a.z+3*u*u*t*b.z+3*u*t*t*d.z+t*t*t*e.z};
    }
    function curveFits(c,radius){
        if(!c)return false;
        const [a,b,d,e]=c,cx=e.x-a.x,cz=e.z-a.z;
        for(let i=0;i<=32;i++){
            const t=i/32,u=1-t,
                dx=3*(u*u*(b.x-a.x)+2*u*t*(d.x-b.x)+t*t*(e.x-d.x)),
                dz=3*(u*u*(b.z-a.z)+2*u*t*(d.z-b.z)+t*t*(e.z-d.z)),
                ax=6*(u*(d.x-2*b.x+a.x)+t*(e.x-2*d.x+b.x)),
                az=6*(u*(d.z-2*b.z+a.z)+t*(e.z-2*d.z+b.z)),v=Math.hypot(dx,dz);
            if(dx*cx+dz*cz<=0||v<1||v*v*v<radius*Math.abs(dx*az-dz*ax))return false;
        }
        return true;
    }
    // A cubic transition joins a straight platform lead to the authored
    // curve with matching tangents. Offset the rails along its normal,
    // rather than blending two widely separated track positions (which
    // can create a hook and put the opposite running rail inside it).
    function smoothLead(lane,side,lead){
        const sign=side?-1:1,at=d=>side?lane.length-d:d;
        const origin=polyAt(lane.base,at(0)),fx=lead.fx*sign,fz=lead.fz*sign;
        const start={x:origin.x+fx*lead.length,z:origin.z+fz*lead.length};
        const end=polyAt(lane.base,at(lead.reach)),a=polyAt(lane.base,at(lead.reach-1.5)),b=polyAt(lane.base,at(lead.reach+1.5));
        const [ex,ez]=unit(b.x-a.x,b.z-a.z);
        return transitionCurve(start,end,fx,fz,ex,ez,lead.reach-lead.length);
    }
    function leadCentre(lane,side,d,lead){
        const sign=side?-1:1;
        if(d<=lead.length)return {x:lead.anchor.x+lead.fx*sign*d,z:lead.anchor.z+lead.fz*sign*d};
        const [a,b,c,e]=lead.curve,t=clamp((d-lead.length)/(lead.reach-lead.length),0,1),u=1-t;
        const x=u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t*t*t*e.x,
              z=u*u*u*a.z+3*u*u*t*b.z+3*u*t*t*c.z+t*t*t*e.z;
        const [fx,fz]=unit(u*u*(b.x-a.x)+2*u*t*(c.x-b.x)+t*t*(e.x-c.x),u*u*(b.z-a.z)+2*u*t*(c.z-b.z)+t*t*(e.z-c.z));
        return {x:x-fz*sign*lane.offset,z:z+fx*sign*lane.offset};
    }
    // On a real light-rail station junction, several routes can use the
    // same arrival/departure lane through the platform. Follow the paired
    // through alignment first, then peel off outside the station throat.
    const STATION_ENV=Terrain.heights;
    const stationEnvironment=v=>Object.hasOwn(STATION_ENV,v)?v:undefined;
    function validStationDesign(d){
        return d&&['auto','side','island'].includes(d.platform)&&(d.terminalPosition===undefined||['auto','center','outer'].includes(d.terminalPosition))&&(d.terminalContinuation===undefined||['auto','buffered','merge'].includes(d.terminalContinuation))&&(d.height===undefined||['auto','low','high'].includes(d.height))&&(d.environment===undefined||d.environment==='auto'||stationEnvironment(d.environment))&&Number.isInteger(d.tracks)&&d.tracks>=0&&d.tracks<=(d.advanced?12:4)&&
            (d.bearing===null||Number.isFinite(d.bearing)&&d.bearing>=0&&d.bearing<360)&&
            Number.isFinite(d.offset)&&Math.abs(d.offset)<=100&&(d.bearing!==null||!d.offset)&&
            (d.length===0||Number.isInteger(d.length)&&d.length>=20&&d.length<=300)&&
            Array.isArray(d.labels)&&d.labels.length<=12&&(!d.labels.length||d.labels.length===d.tracks)&&d.labels.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,7}$/.test(x))&&new Set(d.labels.map(x=>x.toUpperCase())).size===d.labels.length&&
            (d.advanced===undefined||validAdvancedDesign(d));
    }
    function validAdvancedDesign(d){
        const a=d.advanced,n=d.tracks;
        const end=(v,i)=>['auto','buffer','open'].includes(v)||typeof v==='string'&&/^merge:[1-9][0-9]*$/.test(v)&&Number(v.slice(6))<=n&&Number(v.slice(6))!==i+1;
        return !!a&&n>=1&&n<=12&&d.bearing!==null&&!d.terminalPosition&&!d.terminalContinuation&&Array.isArray(a.ends)&&a.ends.length===n&&a.ends.every((pair,i)=>Array.isArray(pair)&&pair.length===2&&pair.every(v=>end(v,i)))&&Array.isArray(a.gaps)&&new Set(a.gaps).size===a.gaps.length&&a.gaps.every(v=>Number.isInteger(v)&&v>=0&&v<=n);
    }
    function laneCenter(lane,s,ignoreDesign=false){
        const p=baseLaneCenter(lane,s);
        for(const side of [0,1]){
            const lead=lane.leads[side],d=side?lane.length-s:s;
            if(!lead||!lead.anchor&&lead.owner===lane||d>=lead.reach)continue;
            if(lead.curve){const q=leadCentre(lane,side,d,lead);p.x=q.x;p.z=q.z;continue;}
            const q=lead.anchor?{x:lead.anchor.x+lead.fx*(side?-d:d),z:lead.anchor.z+lead.fz*(side?-d:d)}:baseLaneCenter(lead.owner,side?lead.owner.length-d:d),w=1-smooth((d-lead.length)/(lead.reach-lead.length));
            p.x+=(q.x-p.x)*w;p.z+=(q.z-p.z)*w;
        }
        // Two independent one-way legs can leave a paired station throat.
        // Keep their individual track centres; do not share running rails.
        for(const side of [0,1]){
            const approach=lane.pairedApproaches[side]||lane.stationApproaches[side],d=side?lane.length-s:s;
            if(!approach||d>=approach.reach)continue;
            const {anchor,fx,fz,length,reach}=approach,t=side?-d:d,w=1-smooth((d-length)/(reach-length));
            if(approach.curve&&d>length){
                const q=curvePoint(approach.curve,clamp((d-length)/(reach-length),0,1));
                p.x=q.x;p.z=q.z;
            }else{p.x+=(anchor.x+fx*t-p.x)*w;p.z+=(anchor.z+fz*t-p.z)*w;}
        }
        // A physical stub is one continuous shared lead for arrival and
        // departure. Both directions follow the same authored centreline
        // through the terminal before easing onto their separate lanes.
        for(const side of [0,1]){
            const term=lane.terminalApproaches[side],d=side?lane.length-s:s;
            if(!term||d>=term.reach)continue;
            const q=polyAt(lane.base,s),w=1-smooth((d-term.length)/(term.reach-term.length));
            p.x+=(q.x-p.x)*w;p.z+=(q.z-p.z)*w;
        }
        if(lane.terminalVariant!==undefined){
            const side=lane.terminalVariant,term=lane.terminalApproaches[side],d=side?lane.length-s:s;
            const a=polyAt(lane.base,s-1.5),b=polyAt(lane.base,s+1.5),[fx,fz]=unit(b.x-a.x,b.z-a.z);
            const w=8.24*(lane.berth===2?-1:1)*(side?1:-1)*(1-smooth((d-term.length)/(term.reach-term.length)));
            p.x-=fz*w;p.z+=fx*w;
        }
        if(!ignoreDesign)for(const side of [0,1]){
            const a=lane.designApproaches?.[side],d=side?lane.length-s:s;
            if(!a||d>=a.reach)continue;
            const q=d<=a.length?{x:a.anchor.x+a.dx*d,z:a.anchor.z+a.dz*d}:curvePoint(a.curve,clamp((d-a.length)/(a.reach-a.length),0,1));
            p.x=q.x;p.z=q.z;
        }
        return p;
    }
    function lanePose(lane,s){
        if(lane.advancedWorld){
            const ext=lane.advancedWorld,at=clamp(s,0,ext.length),sample=t=>t<=ext.flat||!ext.curve?{x:ext.anchor.x+ext.dx*t,z:ext.anchor.z+ext.dz*t}:curvePoint(ext.curve,clamp((t-ext.flat)/(ext.length-ext.flat),0,1)),
                p=sample(at),a=sample(Math.max(0,at-.25)),b=sample(Math.min(ext.length,at+.25)),[fx,fz]=unit(b.x-a.x,b.z-a.z);
            return {x:p.x+fx*(s-at),z:p.z+fz*(s-at),fx,fz,rx:-fz,rz:fx};
        }
        // A mixed terminal's unused continuation is physical rail beyond
        // its service endpoint. A matching through track is joined by a
        // tangent curve, not by changing the service's itinerary.
        const side=s<0?0:s>lane.length?1:-1,extension=lane.mixedEnds?.[side];
        if(extension){
            const d=side?s-lane.length:-s,sign=side?1:-1;
            const sample=t=>t<=extension.flat||!extension.curve?
                {x:extension.anchor.x+extension.dx*t,z:extension.anchor.z+extension.dz*t}:
                curvePoint(extension.curve,clamp((t-extension.flat)/(extension.length-extension.flat),0,1));
            const at=Math.min(d,extension.length),p=sample(at),a=sample(Math.max(0,at-.25)),b=sample(Math.min(extension.length,at+.25));
            const [fx,fz]=unit((b.x-a.x)*sign,(b.z-a.z)*sign);
            return {x:p.x+fx*sign*(d-at),z:p.z+fz*sign*(d-at),fx,fz,rx:-fz,rz:fx};
        }
        const at=clamp(s,0,lane.length),p=laneCenter(lane,at);
        const lead=[0,1].some(side=>[lane.leads[side],lane.pairedApproaches[side],lane.terminalApproaches[side],lane.designApproaches?.[side]].some(a=>a&&(side?lane.length-at:at)<a.reach));
        const physical=lead||lane.offset!==0;
        const a=physical?laneCenter(lane,Math.max(0,at-1.5)):polyAt(lane.base,at-1.5),
              b=physical?laneCenter(lane,Math.min(lane.length,at+1.5)):polyAt(lane.base,at+1.5),
              [dx,dz]=unit(b.x-a.x,b.z-a.z);
        // Use one common endpoint tangent for each connected directional
        // group. Running rails meet, even across a geometry-only wye port.
        const aWeight=1-smooth(at/Math.min(9,lane.length*.4)),bWeight=1-smooth((lane.length-at)/Math.min(9,lane.length*.4));
        const [fx,fz]=unit(dx*(1-aWeight-bWeight)+lane.tangent[0][0]*aWeight+lane.tangent[1][0]*bWeight,
            dz*(1-aWeight-bWeight)+lane.tangent[0][1]*aWeight+lane.tangent[1][1]*bWeight);
        return {x:p.x+fx*(s-at),z:p.z+fz*(s-at),fx,fz,rx:-fz,rz:fx};
    }
    function buildSharedNetwork(data,project,atIndex,category,bufferStops,terminalTracks,trainLength,openEnds){
        if(!data||!Array.isArray(data.edges)||data.edges.length>2400||!Array.isArray(data.visits)||!Array.isArray(data.links))return null;
        const lanes=new Map(),edges=[],ends=[],parents=[],groups=[],nodes=new Map(),nodePositions=new Map();
        const advancedNodes=new Map((data.advancedNodes||[]).filter(r=>Array.isArray(r)&&Array.isArray(r[1])).map(([node,assignments,error])=>[node,{assignments,error}]));
        function nodeEdge(node,i){if(!nodes.has(node))nodes.set(node,new Set());nodes.get(node).add(i);}
        for(const [i,e] of data.edges.entries()){
            if(!e||e.a===e.b||!Array.isArray(e.path)||e.path.length<2||e.path.length>4097||!e.path.every(coord)||
                !Array.isArray(e.services)||e.services.length!==2||!e.services.every(Array.isArray))return null;
            const poly=metricPolyline(e.path.map(project));if(poly.length<2)return null;
            const edge={a:e.a,b:e.b,services:e.services,lanes:[],length:poly.at(-1).s};edges.push(edge);
            nodeEdge(e.a,i);nodeEdge(e.b,i);nodePositions.set(e.a,poly[0]);nodePositions.set(e.b,poly.at(-1));
            const serviceGroups=e.services.map((ids,d)=>{
                const ex=Array.isArray(e.express?.[d])?ids.filter(id=>e.express[d].includes(id)):[];
                return ex.length&&ex.length<ids.length?[ids.filter(id=>!ex.includes(id)),ex]:[ids];
            });
            const authored=e.advancedSlots;
            if(authored&&(!Array.isArray(authored)||authored.length!==2||!authored.every((g,d)=>Array.isArray(g)&&g.length<=48&&g.every(p=>p&&Array.isArray(p.services)&&p.services.length&&p.services.every(id=>e.services[d].includes(id))&&Number.isInteger(p.base)&&p.base>=0&&p.base<serviceGroups[d].length&&p.services.every(id=>serviceGroups[d][p.base].includes(id))&&Array.isArray(p.tracks)&&p.tracks.length===2&&p.tracks.every(t=>Number.isInteger(t)&&t>=0&&t<=12))&&g.flatMap(p=>p.services).length===e.services[d].length&&new Set(g.flatMap(p=>p.services)).size===e.services[d].length)))return null;
            edge.advanced=!!authored;
            edge.four=!authored&&serviceGroups.some(g=>g.length===2);
            const partitions=authored||serviceGroups.map(g=>g.map((services,base)=>({services,base,tracks:[0,0]})));
            for(let dir=0;dir<2;dir++)for(let slot=0;slot<partitions[dir].length;slot++){
                const partition=partitions[dir][slot];if(!partition?.services.length)continue;
                const base=dir?metricPolyline(e.path.slice().reverse().map(project)):poly;
                const lane={id:laneKey(i,dir,slot),edge:i,dir,slot,baseSlot:partition.base,base,length:edge.length,offset:serviceGroups[dir].length===2?(partition.base?2:9):e.services[1-dir].length?HALF_SPACING:0,
                    ...(authored?{advancedTracks:partition.tracks}:{}),services:partition.services,from:dir?e.b:e.a,to:dir?e.a:e.b,delta:[[0,0],[0,0]],tangent:[],ends:[],leads:[null,null],pairedApproaches:[null,null],stationApproaches:[null,null],terminalApproaches:[null,null]};
                for(const side of [0,1]){
                    const s=side?lane.length:0,p=polyAt(base,s),a=polyAt(base,s-1.5),b=polyAt(base,s+1.5),[fx,fz]=unit(b.x-a.x,b.z-a.z);
                    const id=ends.length,entry={lane,side,x:p.x-fz*lane.offset,z:p.z+fx*lane.offset,fx,fz,node:side?lane.to:lane.from};
                    ends.push(entry);parents.push(id);groups.push(new Set([lane.edge+':'+lane.dir]));lane.ends.push(id);lane.tangent.push([fx,fz]);
                }
                lanes.set(lane.id,lane);edge.lanes.push(lane);
            }
        }
        function root(i){while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;}
        const stitched=[];
        for(const link of data.links){
            if(!Array.isArray(link)||![4,6].includes(link.length)||!link.every(Number.isInteger))continue;
            const a=lanes.get(laneKey(link[0],link[1],link[4])),b=lanes.get(laneKey(link[2],link[3],link[5]));
            if(!a||!b||a.edge===b.edge||a.to!==b.from)continue;
            const u=root(a.ends[1]),v=root(b.ends[0]);
            if(u!==v){
                if([...groups[u]].some(i=>{const [edge,dir]=i.split(':');return groups[v].has(edge+':'+(1-Number(dir)));}))continue;
                parents[v]=u;for(const i of groups[v])groups[u].add(i);
            }
            stitched.push([a.id,b.id]);
        }
        const sets=new Map(),stationNodes=new Set((data.stationServices||[]).map(p=>p[0]));
        ends.forEach((e,i)=>{const r=root(i);if(!sets.has(r))sets.set(r,[]);sets.get(r).push(e);});
        for(const members of sets.values()){
            if(advancedNodes.has(members[0].node))continue;
            const trunk=category==='subway'&&nodes.get(members[0].node)?.size>2?members.filter(e=>edges[e.lane.edge].four&&members.filter(m=>m.side===e.side).length===1):[];
            const anchors=members.filter(e=>e.lane.offset>0),chosen=trunk.length?trunk:anchors.length?anchors:members;
            let x=chosen.reduce((s,e)=>s+e.x,0)/chosen.length,z=chosen.reduce((s,e)=>s+e.z,0)/chosen.length;
            const [fx,fz]=unit(chosen.reduce((s,e)=>s+e.fx,0),chosen.reduce((s,e)=>s+e.fz,0));
            // Averaging offset endpoints compresses the entire station at a
            // bend (the average of normals is shorter than a unit normal).
            // Preserve full track spacing on the common tangent.
            if(chosen.length>1&&chosen.every(e=>e.lane.offset===chosen[0].lane.offset&&
                (edges[e.lane.edge].four||edges[e.lane.edge].lanes.length===2&&e.lane.offset===HALF_SPACING))){
                const p=nodePositions.get(members[0].node),offset=chosen[0].lane.offset;
                x=p.x-fz*offset;z=p.z+fx*offset;
            }
            for(const e of members){e.lane.delta[e.side]=[x-e.x,z-e.z];e.lane.tangent[e.side]=Math.hypot(fx,fz)>.1?[fx,fz]:[e.fx,e.fz];}
            // Keep both ends of an ordinary four-track station aligned
            // along one physical tangent. The platform and its facing
            // rails must not inherit the bend at a map station marker.
            if(category==='subway'&&stationNodes.has(members[0].node)&&members.length===2&&
                members[0].side!==members[1].side&&members.every(e=>edges[e.lane.edge].four&&e.lane.offset===chosen[0].lane.offset)){
                const shortest=Math.min(...members.map(e=>e.lane.length)),length=Math.min(90,shortest*.32),reach=Math.min(length+60,shortest*.46);
                if(length>=8&&reach>length+2)for(const e of members)e.lane.stationApproaches[e.side]={anchor:{x,z},fx,fz,length,reach};
            }
            // A shared physical lead is distinct from a virtual wye port
            // or a single-track independent balloon leg. Only joined lane
            // directions actually used by itineraries may share it.
            if(['light_rail','subway'].includes(category)&&typeof members[0].node==='number'&&nodes.get(members[0].node)?.size>2){
                for(const side of [0,1]){
                    const fan=members.filter(e=>e.side===side);
                    if(fan.length<2||!members.some(e=>e.side!==side))continue;
                    const owner=fan.slice().sort((a,b)=>Number(b.lane.offset!==0)-Number(a.lane.offset!==0)||
                        b.lane.services.length-a.lane.services.length||b.lane.length-a.lane.length||a.lane.edge-b.lane.edge)[0].lane;
                    const shortest=Math.min(...fan.map(e=>e.lane.length)),length=Math.min(category==='subway'?96:52,shortest*(category==='subway'?.32:.20));
                    const twoTrack=category==='subway'&&members.every(e=>edges[e.lane.edge].lanes.length===2&&e.lane.offset===2);
                    const reach=twoTrack?Math.min(shortest*.46,length+Math.max(105,shortest*.28)):
                        Math.min(length+(category==='subway'?70:58),shortest*(category==='subway'?.64:.43));
                    if(length<8||reach<=length+2)continue;
                    for(const e of fan)e.lane.leads[side]={owner,length,reach,...(category==='subway'?{anchor:{x,z},fx,fz,smooth:twoTrack}: {})};
                }
            }
        }
        // A configured physical platform group is stronger evidence than
        // identical map edges. Two through services can use one platform
        // even when their mapped approaches are four separate edges.
        // Infer two sides from the legal through links (bipartite graph),
        // then align the components by their geographical outward vectors.
        const sharedStationFans=new Set(),terminalFans=new Map(),fanBuffers=[];
        const configured=new Set((data.complexNodes||[]).map(row=>row[0]));
        const layouts=new Map((data.complexNodes||[]).map(([node,station,level,mode])=>[node,['through','single','double','triple','mixed','open','advanced'].includes(mode)?mode:'auto']));
        const requested=node=>layouts.get(node)||'auto';
        const stationLengths=new Map((data.stationLengths||[]).filter(r=>Array.isArray(r)&&Number.isFinite(r[1])&&r[1]>0&&r[1]<=400));
        const requiredLength=node=>stationLengths.get(node)||trainLength;
        const explicitMixed=new Map((data.mixedTerminals||[]).filter(r=>Array.isArray(r)&&Array.isArray(r[1])&&Array.isArray(r[2])).map(([id,ending,through])=>[id,{ending:new Set(ending),through:new Set(through)}]));

        const sortedIncident=(node,incident)=>[...incident].sort((a,b)=>{
            const other=i=>edges[i].a===node?edges[i].b:edges[i].a;
            return String(other(a)).localeCompare(String(other(b)), 'en', {numeric:true});
        });
        const outward=(node,i)=>{
            const l=edges[i].lanes.find(l=>l.from===node),p=l.base[0],q=polyAt(l.base,Math.min(100,l.length*.24));
            return unit(q.x-p.x,q.z-p.z);
        };
        const pairOnly=ids=>ids.every(i=>edges[i].lanes.length===2&&edges[i].lanes.every(l=>l.offset===HALF_SPACING&&l.slot===0));
        // Assign one mesh owner per approach side and running direction.
        // The routes retain their own legal itinerary links.
        function commonFan(node,ids,signs,axis,terminal=false,strict=false){
            const shortest=Math.min(...ids.map(i=>edges[i].length)),short=category==='airtrain'||category==='light_rail';
            let length=Math.min(short?46:category==='commuter_rail'?109:96,shortest*.28),
                reach=Math.min(shortest*.46,short?260:Infinity,length+Math.max(105,shortest*.28));
            // Both arrival and departure consists must fit the shared
            // platform. A departing nose is set forward from the marker.
            const extension=26;
            if(length<12||reach<=length+8||terminal&&length<trainLength-extension+8)return false;
            const p=nodePositions.get(node);let [dx,dz]=axis;
            const fits=(length,reach,radius)=>ids.every(i=>{
                const lane=edges[i].lanes.find(l=>l.from===node),sign=signs.get(i);
                return curveFits(smoothLead(lane,0,{length,reach,fx:dx*sign,fz:dz*sign}),radius);
            });
            if(strict==='adaptive'){
                // Find room for a full two-track throat first. If the
                // authored geography is too tight, shorten the platform
                // before relaxing the radius target. Both travel directions
                // use the SAME curve, with exact opposite normal offsets.
                const target=INFERRED_RADIUS[category]+HALF_SPACING,
                    maxReach=shortest*.46,minimum=terminal?Math.max(12,trainLength-extension+8):Math.min(length,Math.max(24,trainLength/2+6));
                let candidate=null;
                // The bisector is a starting point, not a mandatory
                // heading. Try nearby headings and choose the first
                // full-length, radius-compliant throat before shortening.
                const headings=[0,5,-5,10,-10,15,-15,20,-20].map(deg=>{
                    const a=deg*RAD;return [axis[0]*Math.cos(a)-axis[1]*Math.sin(a),
                        axis[0]*Math.sin(a)+axis[1]*Math.cos(a)];
                });
                search:for(const min of [...new Set([minimum,terminal?minimum:12])]){
                    for(const radius of [target,25+HALF_SPACING,12+HALF_SPACING]){
                        for(let flat=length;flat>=min-.001;flat-=2){
                            if(maxReach<=flat+8)continue;
                            for(const heading of headings){
                                [dx,dz]=heading;
                                if(fits(flat,maxReach,radius)){
                                    candidate={length:flat,reach:maxReach};break search;
                                }
                            }
                        }
                    }
                }
                if(!candidate)return false;
                ({length,reach}=candidate);
            }else if(strict){
                if(reach<55||!fits(length,reach,INFERRED_RADIUS[category]||45))return false;
            }
            for(const sign of new Set(signs.values())){
                const arm=ids.filter(i=>signs.get(i)===sign),ownerEdge=arm[0];
                for(const side of [0,1]){
                    const owner=edges[ownerEdge].lanes.find(l=>side?l.to===node:l.from===node);
                    const fx=dx*sign*(side?-1:1),fz=dz*sign*(side?-1:1),
                        x=p.x-fz*HALF_SPACING,z=p.z+fx*HALF_SPACING;
                    for(const i of arm){
                        const lane=edges[i].lanes.find(l=>side?l.to===node:l.from===node),e=ends[lane.ends[side]];
                        lane.delta[side]=[x-e.x,z-e.z];lane.tangent[side]=[fx,fz];
                        lane.leads[side]={owner,length,reach,anchor:{x,z},fx,fz,smooth:true,fanArms:arm.length};
                    }
                    if(terminal){
                        (owner.fanEnds||(owner.fanEnds=[0,0]))[side]=extension;
                        fanBuffers.push({node,lane:owner,at:side?owner.length+extension-1:-extension+1,out:side?1:-1,fanWall:side===1});
                    }
                }
            }
            if(terminal)terminalFans.set(node,{extension,length,reach});
            return true;
        }
        for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            const autoLightTerminal=category==='light_rail'&&data.terminalFans?.includes(node);
            if(category!=='subway'&&category!=='light_rail'&&requested(node)!=='double'&&!autoLightTerminal)continue;
            if(explicitMixed.has(node)||!configured.has(node)&&!autoLightTerminal||!stationNodes.has(node)||incident.size<2)continue;
            const ids=sortedIncident(node,incident);if(!pairOnly(ids))continue;
            const vectors=new Map(ids.map(i=>[i,outward(node,i)]));
            if(data.terminalFans?.includes(node)&&!['through','mixed','single','open'].includes(requested(node))){
                // No service goes THROUGH this physical station. Incoming
                // approaches converge onto two separate buffered tracks.
                const axis=unit(ids.reduce((v,i)=>v+vectors.get(i)[0],0),ids.reduce((v,i)=>v+vectors.get(i)[1],0));
                if(ids.every(i=>vectors.get(i)[0]*axis[0]+vectors.get(i)[1]*axis[1]>.12))
                    commonFan(node,ids,new Map(ids.map(i=>[i,1])),axis,true,autoLightTerminal?'adaptive':false);
                continue;
            }
            if(ids.length<4)continue;
            const adjacency=new Map(ids.map(i=>[i,new Set()]));
            for(const [a,b] of stitched){
                const u=lanes.get(a),v=lanes.get(b);if(u.to!==node)continue;
                adjacency.get(u.edge)?.add(v.edge);adjacency.get(v.edge)?.add(u.edge);
            }
            if(ids.some(i=>!adjacency.get(i).size))continue;
            const signs=new Map(),components=[];let valid=true;
            for(const i of ids)if(!signs.has(i)){
                const q=[i];signs.set(i,1);
                for(let n=0;n<q.length;n++)for(const j of adjacency.get(q[n])){
                    const sign=-signs.get(q[n]);
                    if(!signs.has(j)){signs.set(j,sign);q.push(j);}
                    else if(signs.get(j)!==sign)valid=false;
                }
                components.push(q);
            }
            if(!valid||components.length<2)continue;
            const vector=ids=>ids.reduce(([x,z],i)=>[x+vectors.get(i)[0]*signs.get(i),z+vectors.get(i)[1]*signs.get(i)],[0,0]);
            const axis0=vector(components[0]);
            for(const c of components.slice(1)){
                const v=vector(c);if(axis0[0]*v[0]+axis0[1]*v[1]<0)for(const i of c)signs.set(i,-signs.get(i));
            }
            const axis=unit(...vector(ids));
            if(ids.every(i=>(vectors.get(i)[0]*axis[0]+vectors.get(i)[1]*axis[1])*signs.get(i)>.12)&&commonFan(node,ids,signs,axis,false,category==='light_rail'?'adaptive':false))
                sharedStationFans.add(node);
        }
        // Infer a reciprocal light-rail throat from actual permitted
        // through movements, irrespective of service name or platform
        // editor configuration. A connected bipartite graph tells us
        // which arms lie on each side; no extra movement is invented.
        // This handles Y, multi-branch and four-arm junctions.
        for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            if(category!=='light_rail'||!stationNodes.has(node)||incident.size<3||
                sharedStationFans.has(node)||terminalFans.has(node))continue;
            const ids=sortedIncident(node,incident);if(!pairOnly(ids))continue;
            const adjacency=new Map(ids.map(i=>[i,new Set()]));
            const links=stitched.map(([a,b])=>[lanes.get(a),lanes.get(b)]).filter(([a])=>a.to===node);
            for(const [a,b] of links)if(links.some(([u,v])=>u.edge===b.edge&&v.edge===a.edge)){
                adjacency.get(a.edge)?.add(b.edge);adjacency.get(b.edge)?.add(a.edge);
            }
            const signs=new Map([[ids[0],1]]),queue=[ids[0]];let valid=true;
            for(let k=0;k<queue.length;k++)for(const next of adjacency.get(queue[k])){
                const sign=-signs.get(queue[k]);
                if(!signs.has(next)){signs.set(next,sign);queue.push(next);}
                else if(signs.get(next)!==sign)valid=false;
            }
            if(!valid||signs.size!==ids.length)continue;
            const vectors=ids.map(i=>outward(node,i).map(v=>v*signs.get(i))),
                axis=unit(vectors.reduce((s,v)=>s+v[0],0),vectors.reduce((s,v)=>s+v[1],0));
            if(vectors.every(v=>v[0]*axis[0]+v[1]*axis[1]>.12)&&commonFan(node,ids,signs,axis,false,'adaptive'))
                sharedStationFans.add(node);
        }
        // Standard station geometry: a real two-track station should have a
        // common straight tangent wherever there is room for a transition.
        // At an airport Y junction, use legal reciprocal paths to identify
        // the common stem; both branches start AFTER the platform. Never
        // synthesize a link between unrelated or one-way tracks.
        const straightStations=new Set();
        for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            if(explicitMixed.has(node)||!stationNodes.has(node)||sharedStationFans.has(node)||terminalFans.has(node)||incident.size<2)continue;
            const ids=sortedIncident(node,incident);
            if(!pairOnly(ids)||ids.some(i=>edges[i].lanes.some(l=>l.leads[l.from===node?0:1])))continue;
            const links=stitched.map(([a,b])=>[lanes.get(a),lanes.get(b)]).filter(([a,b])=>a.to===node);
            const connected=(a,b)=>links.some(([u,v])=>u.edge===a&&v.edge===b)&&links.some(([u,v])=>u.edge===b&&v.edge===a);
            // Do not reinterpret special subway forks, partial terminals,
            // or NLR independent balloon mouths as a generic two-track Y.
            const stem=ids.length===2&&connected(ids[0],ids[1])?ids[0]:
                category==='airtrain'&&ids.length===3?ids.find(i=>ids.every(j=>j===i||connected(i,j))):undefined;
            if(stem===undefined)continue;
            const signs=new Map(ids.map(i=>[i,i===stem?1:-1]));
            const vectors=ids.map(i=>outward(node,i).map(v=>v*signs.get(i)));
            const axis=unit(vectors.reduce((v,p)=>v+p[0],0),vectors.reduce((v,p)=>v+p[1],0));
            if(vectors.some(v=>v[0]*axis[0]+v[1]*axis[1]<.60))continue;
            if(commonFan(node,ids,signs,axis,false,true)){
                straightStations.add(node);
                if(ids.length>2)sharedStationFans.add(node);
            }
        }
        // A simple one-way loop or single-track corridor also gets a
        // straight platform, but never gains a fictional opposite rail.
        for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            if(!stationNodes.has(node)||incident.size!==2)continue;
            const [a,b]=[...incident].map(i=>edges[i]);
            if(a.lanes.length!==1||b.lanes.length!==1)continue;
            const l=a.lanes[0],r=b.lanes[0],before=l.to===node?l:r,after=before===l?r:l;
            if(before.to!==node||after.from!==node||!stitched.some(([u,v])=>u===before.id&&v===after.id))continue;
            const shortest=Math.min(before.length,after.length),length=Math.min(Math.max(PLATFORM_HALF[category]||42,(trainLength+6)/2)+4,shortest*.28),
                reach=Math.min(shortest*.46,length+150),p=nodePositions.get(node);
            if(reach<55||reach<=length+8)continue;
            const [fx,fz]=unit(before.tangent[1][0]+after.tangent[0][0],before.tangent[1][1]+after.tangent[0][1]);
            const lead={length,reach,fx,fz,anchor:{x:p.x,z:p.z}};
            const ca=smoothLead(before,1,lead),cb=smoothLead(after,0,lead),radius=INFERRED_RADIUS[category]||45;
            if(!curveFits(ca,radius)||!curveFits(cb,radius))continue;
            before.leads[1]={...lead,owner:before,curve:ca};after.leads[0]={...lead,owner:after,curve:cb};
            before.tangent[1]=after.tangent[0]=[fx,fz];straightStations.add(node);
        }
        // Use the same smooth centreline for both travelling directions
        // of ordinary paired subway leads. Keep existing four-track and
        // light-rail special layouts untouched.
        for(const lane of lanes.values())for(const side of [0,1]){
            const lead=lane.leads[side];
            if(!lead?.smooth||!lead.anchor||lane.offset!==HALF_SPACING||edges[lane.edge].lanes.length!==2||lead.reach<55)continue;
            const p=polyAt(lane.base,side?lane.length:0);
            if(Math.hypot(lead.anchor.x-(p.x-lead.fz*HALF_SPACING),lead.anchor.z-(p.z+lead.fx*HALF_SPACING))<.03)
                lead.curve=smoothLead(lane,side,lead);
        }
        // A paired branch joining the inner tracks of a four-track trunk
        // needs the same geometric treatment as a paired two-track fan.
        // The old mixed-fan blend forced even a long, nearly perpendicular
        // approach into 70 m and interpolated the two rails independently.
        // Fit an outward centreline for EACH arm, then offset both directions
        // on its normals. Keep the common straight lead and mesh ownership.
        if(category==='subway')for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            const es=[...incident].map(i=>edges[i]);
            if(!es.some(e=>e.four)||!es.some(e=>e.lanes.length===2))continue;
            const fans=new Map();
            for(const e of es){
                const out=e.lanes.find(l=>l.from===node&&l.offset===HALF_SPACING),
                    into=e.lanes.find(l=>l.to===node&&l.offset===HALF_SPACING),
                    a=out?.leads[0],b=into?.leads[1];
                if(!a?.anchor||!b?.anchor||out.stationApproaches[0]||into.stationApproaches[1]||
                    a.owner.edge!==b.owner.edge||a.owner.offset!==HALF_SPACING||b.owner.offset!==HALF_SPACING||
                    Math.abs(a.length-b.length)>1e-6||Math.hypot(a.fx+b.fx,a.fz+b.fz)>1e-6)continue;
                const p=nodePositions.get(node);
                if(Math.hypot(a.anchor.x-(p.x-a.fz*HALF_SPACING),a.anchor.z-(p.z+a.fx*HALF_SPACING))>.03||
                    Math.hypot(b.anchor.x-(p.x-b.fz*HALF_SPACING),b.anchor.z-(p.z+b.fx*HALF_SPACING))>.03)continue;
                const key=a.owner.id+'|'+b.owner.id;
                if(!fans.has(key))fans.set(key,[]);
                fans.get(key).push({out,into,a,b});
            }
            for(const pairs of fans.values()){
                if(pairs.length<2)continue;
                const {a,b}=pairs[0],flat=a.length;
                // Do not partly replace a fan with unpaired or different
                // platform leads: every arm must retain the same flat lead.
                const count=(owner,side)=>es.flatMap(e=>e.lanes).filter(l=>
                    (side?l.to:l.from)===node&&l.leads[side]?.owner===owner).length;
                if(count(a.owner,0)!==pairs.length||count(b.owner,1)!==pairs.length||
                    pairs.some(p=>Math.abs(p.a.length-flat)>1e-6))continue;
                let plan=null;
                // Keep the authored straight throat if possible. Search
                // per arm rather than letting a shorter arm dictate a long
                // branch's radius; never invade the far station's throat.
                const minimum=Math.min(flat,Math.max(24,trainLength/2+6)),
                    lengths=[flat];
                for(let length=flat-4;length>minimum;length-=4)lengths.push(length);
                if(minimum<flat)lengths.push(minimum);
                search:for(const radius of [INFERRED_RADIUS.subway+HALF_SPACING,47,27,14]){
                    for(const length of lengths){
                        const fitted=[];
                        for(const pair of pairs){
                            const limit=pair.out.length*.46,start=Math.max(56,length+12,Math.min(pair.a.reach,limit)),
                                step=Math.max(6,pair.out.length*.008);
                            let match=null;
                            if(start<=limit)for(let reach=start;;reach=Math.min(limit,reach+step)){
                                const curve=smoothLead(pair.out,0,{...pair.a,length,reach});
                                if(curveFits(curve,radius)){match={pair,length,reach,curve};break;}
                                if(reach>=limit)break;
                            }
                            if(!match)break;
                            fitted.push(match);
                        }
                        if(fitted.length===pairs.length){plan=fitted;break search;}
                    }
                }
                if(!plan)continue; // No feasible inferred curve; retain authored topology.
                for(const {pair,length,reach,curve} of plan){
                    // Both directions share exactly the same outward centre
                    // curve and differ only by the signed lateral offset.
                    Object.assign(pair.a,{length,reach,curve,smooth:true});
                    Object.assign(pair.b,{length,reach,curve,smooth:true});
                }
            }
        }
        // Recognize a station where opposite trunk lanes connect to two
        // different one-way legs (a balloon loop mouth, not a turnout).
        // Retain two parallel running tracks through the station and only
        // let them separate after its platforms. Require legal links in
        // both directions; never infer this at geometry-only wye ports.
        const pairedStationJunctions=new Set();
        if(category==='light_rail')for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            if(typeof node!=='number'||incident.size!==3)continue;
            const es=[...incident].map(i=>edges[i]),trunk=es.find(e=>e.lanes.length===2),legs=es.filter(e=>e.lanes.length===1).map(e=>e.lanes[0]);
            if(!trunk||legs.length!==2)continue;
            const incoming=legs.find(l=>l.to===node),outgoing=legs.find(l=>l.from===node),
                trunkIn=trunk.lanes.find(l=>l.to===node),trunkOut=trunk.lanes.find(l=>l.from===node);
            if(!incoming||!outgoing||incoming===outgoing||
                !stitched.some(([a,b])=>a===incoming.id&&b===trunkOut.id)||
                !stitched.some(([a,b])=>a===trunkIn.id&&b===outgoing.id))continue;
            const shortest=Math.min(incoming.length,outgoing.length),length=Math.min(52,shortest*.20),reach=Math.min(length+58,shortest*.43);
            if(length<8||reach<=length+2)continue;
            // Anchor at the stitched trunk lane endpoints and extend the
            // same tangent in opposite travel directions on each leg.
            const [fx,fz]=trunkOut.tangent[0];
            for(const [lane,side,sign] of [[incoming,1,1],[outgoing,0,-1]]){
                const anchor=baseLaneCenter(lane,side?lane.length:0);
                lane.pairedApproaches[side]={anchor,fx:fx*sign,fz:fz*sign,length,reach};
            }
            pairedStationJunctions.add(node);
        }
        // Partial terminal: one directional pair ends at a real station,
        // while the other pair continues. Keep all four lanes through the
        // platforms and extend ONLY the terminating pair to their buffers.
        // Both legal through links must select the same slot. If services
        // from both slots merge onto the continuation, this is a junction,
        // not a pair of terminal sidings.
        const partialTerminals=new Map(),partialBuffers=[];
        if(category==='subway')for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            if(explicitMixed.has(node)||!stationNodes.has(node)||incident.size!==2)continue;
            const ids=[...incident],four=ids.find(i=>edges[i].lanes.length===4),two=ids.find(i=>edges[i].lanes.length===2);
            if(four===undefined||two===undefined)continue;
            const f=edges[four],t=edges[two],links=stitched.map(([a,b])=>[lanes.get(a),lanes.get(b)])
                .filter(([a,b])=>a.to===node&&((a.edge===four&&b.edge===two)||(a.edge===two&&b.edge===four)));
            if(links.length!==2)continue;
            const continuing=links.map(pair=>pair.find(l=>l.edge===four));
            if(continuing[0].slot!==continuing[1].slot||continuing[0].dir===continuing[1].dir)continue;
            const into=links.find(([a,b])=>a.edge===four),out=links.find(([a,b])=>b.edge===four);
            if(!into||!out)continue;
            const shortest=Math.min(f.length,t.length),extension=Math.min(106,shortest*.30),length=extension-10,
                reach=Math.min(extension+70,shortest*.48);
            if(extension<trainLength+12||reach<extension+12)continue;
            const stubs=f.lanes.filter(l=>!continuing.includes(l));
            const [incoming,outgoing]=into,ep=ends[incoming.ends[1]],eq=ends[outgoing.ends[0]],
                [fx,fz]=unit(ep.fx+eq.fx,ep.fz+eq.fz),p=nodePositions.get(node);
            if(Math.hypot(fx,fz)<.5)continue;
            const term={node,four,two,extension,length,reach,stubs,continuing};
            partialTerminals.set(node,term);
            for(const lane of [...f.lanes,...t.lanes]){
                const side=lane.to===node?1:0,forward=lane.edge===four?side===1:side===0,
                    dx=forward?fx:-fx,dz=forward?fz:-fz,offset=lane.edge===four?lane.offset:continuing[0].offset,
                    anchor={x:p.x-dz*offset,z:p.z+dx*offset},e=ends[lane.ends[side]];
                lane.delta[side]=[anchor.x-e.x,anchor.z-e.z];lane.tangent[side]=[dx,dz];
                // The through pair remains parallel until PAST the buffer
                // tips; taper the outer running tracks only afterwards.
                lane.stationApproaches[side]={anchor,fx:dx,fz:dz,length:lane.edge===two?extension:length,reach};
                if(stubs.includes(lane)){
                    (lane.partialEnds||(lane.partialEnds=[0,0]))[side]=extension;
                    partialBuffers.push({node,lane,at:side?lane.length+extension-1:-extension+1,out:side?1:-1,partial:true});
                }
            }
        }
        // Only an authored reversing visit at a true one-edge physical
        // stub earns a buffer. Do not block a shared through station.
        const terminalBuffers=[],terminalVariants=[],terminals=new Map(),openSingleEnds=new Map();
        const openSingle=new Set((openEnds||[]).filter(node=>requested(node)==='single'));
        const tripleEnds=(openEnds||[]).filter(node=>requested(node)==='triple');
        for(const node of new Set([...bufferStops,...openSingle,...tripleEnds])){
            const incident=nodes.get(node);
            if(advancedNodes.has(node)||incident?.size!==1||['through','mixed','open'].includes(requested(node)))continue;
            const edge=edges[[...incident][0]];
            if(edge.lanes.length!==2)continue;
            const isOpen=openSingle.has(node),triple=requested(node)==='triple',
                saved=(data.complexNodes||[]).find(r=>r[0]===node)?.[4],required=requiredLength(node),
                length=Math.min(isOpen||requested(node)==='double'||triple?Math.max(72,required+10,saved?.length||0):72,edge.length*(triple?.58:.42)),
                reach=Math.min(length+(triple?110:60),edge.length*.82);
            if(length<5||reach<=length||isOpen&&length<trainLength+8)continue;
            const owner=edge.lanes.find(l=>l.to===node);
            // An optional second platform is generated only when the full
            // consist fits behind the stop marker and the mapped approach
            // leaves room for a separated turnout. It is an inferred layout.
            const mode=requested(node);
            const count=triple&&length>=required+10&&reach-length>=85?3:
                !isOpen&&mode!=='single'&&(mode==='double'||triple||terminalTracks===2)&&length>=required+10&&reach-length>=47?2:1;
            const term={node,owner,length,reach,count,layout:mode};
            if(isOpen||tripleEnds.includes(node))openSingleEnds.set(node,{...term,extension:12});
            terminals.set(node,term);
            for(const lane of edge.lanes){
                const side=lane.to===node?1:0;
                lane.terminalApproaches[side]=term;
                if(count>1){
                    const variants=[];
                    for(let berth=1;berth<count;berth++){
                        const alt={...lane,id:lane.id+':berth:'+node+(berth===1?'':':'+berth),terminalVariant:side,berth,selected:true};
                        variants.push(alt);terminalVariants.push(alt);
                    }
                    (lane.variants||(lane.variants=new Map())).set(node,variants[0]);
                    (lane.berthVariants||(lane.berthVariants=new Map())).set(node,variants);
                }
            }
            terminalBuffers.push({node,lane:owner,at:owner.length+11,out:1,berth:0});
            for(let berth=1;berth<count;berth++)terminalBuffers.push({node,lane:owner.berthVariants.get(node)[berth-1],at:owner.length+11,out:1,berth});
        }
        const visits=[];
        for(const v of data.visits){
            if(!Array.isArray(v)||![4,5].includes(v.length)||!v.every(Number.isInteger)||v[0]<0||v[1]>=atIndex.length||v[1]<=v[0])return null;
            const lane=lanes.get(laneKey(v[2],v[3],v[4]));
            if(!lane)return null;
            visits.push({lo:atIndex[v[0]],hi:atIndex[v[1]],lane});
        }
        if(!visits.length||visits[0].lo!==0||Math.abs(visits.at(-1).hi-atIndex.at(-1))>.001||
            visits.some((v,i)=>v.hi<=v.lo||i&&Math.abs(v.lo-visits[i-1].hi)>.001))return null;
        const used=new Set(visits.map(v=>v.lane.edge)),junctions=new Set([...nodes].filter(([id,inc])=>inc.size>2).map(([id])=>id)),
            layoutJunctions=new Set([...nodes].filter(([id,inc])=>inc.size>1&&new Set([...inc].map(i=>edges[i].lanes.length)).size>1).map(([id])=>id));
        // A map station ID can represent a transfer complex rather than
        // a junction. At a real station, independent THROUGH corridors
        // with no legal track connection cannot run through one another's
        // platforms. Infer a separate level for the unselected corridor.
        for(const node of terminalFans.keys())junctions.add(node);
        if(category==='subway')for(const node of junctions){
            if(explicitMixed.has(node)||!stationNodes.has(node)||sharedStationFans.has(node)||terminalFans.has(node))continue;
            const incident=nodes.get(node),components=[...incident].map(i=>new Set([i]));
            for(const [a,b] of stitched){
                const u=lanes.get(a),v=lanes.get(b);
                if(u.to!==node)continue;
                const x=components.find(c=>c.has(u.edge)),y=components.find(c=>c.has(v.edge));
                if(x&&y&&x!==y){for(const i of y)x.add(i);components.splice(components.indexOf(y),1);}
            }
            const selected=components.filter(c=>[...c].some(i=>used.has(i)));
            if(components.length<2||selected.length!==1||selected[0].size<2)continue;
            for(const c of components)if(c!==selected[0]&&c.size>=2)for(const i of c){
                const e=edges[i];(e.separateLevels||(e.separateLevels=new Set())).add(node);
            }
            if(components.every(c=>c.size<=2)){junctions.delete(node);layoutJunctions.delete(node);}
        }
        // Optional authored station footprints. Only real paired rails
        // can be reshaped; no extra service edges or switches are invented.
        // Construct matching tangent cubic leads and reject a whole group
        // when its mapped approaches cannot accommodate the requested axis.
        const designs=new Map(),designedEnds=new Map();
        for(const [node,station,level,mode,saved] of data.complexNodes||[]){
            const d=saved|| (['open','triple'].includes(mode)?{platform:'auto',tracks:0,labels:[],bearing:null,offset:0,length:0}:null);
            if(!validStationDesign(d)||!nodes.has(node))continue;
            const ids=[...nodes.get(node)],count=Math.max(...ids.map(i=>edges[i].lanes.length));
            const result={requested:d,actualTracks:terminals.get(node)?.count||count,placed:false,platform:d.platform};
            designs.set(node,result);
            if(advancedNodes.has(node)||explicitMixed.has(node)||!pairOnly(ids)||ids.length>2||terminalFans.has(node)||terminals.has(node)||partialTerminals.has(node))continue;
            if(d.tracks&&d.tracks!==2)continue;
            if(d.bearing===null&&d.platform!=='island'&&mode!=='open')continue;
            const axis=d.bearing===null?outward(node,ids[0]):[Math.sin(d.bearing*RAD),-Math.cos(d.bearing*RAD)];
            const [fx,fz]=axis,origin=nodePositions.get(node),centre={x:origin.x-fz*d.offset,z:origin.z+fx*d.offset};
            const signs=ids.map(i=>{const v=outward(node,i);return v[0]*fx+v[1]*fz;});
            if(signs.some(v=>Math.abs(v)<.25)||ids.length===2&&signs[0]*signs[1]>=0)continue;
            const half=d.platform==='island'?4.12:HALF_SPACING,shortest=Math.min(...ids.map(i=>edges[i].length));
            let selected=null;
            const want=Math.min((d.length||2*Math.max(PLATFORM_HALF[category]||42,(trainLength+6)/2))/2,shortest*.24);
            // An ending corridor can consume more of its final approach
            // when no other station footprint is authored at the far end.
            const far=ids.length===1?(edges[ids[0]].a===node?edges[ids[0]].b:edges[ids[0]].a):null;
            const reach=shortest*(far!==null&&!(data.complexNodes||[]).some(r=>r[0]===far&&validStationDesign(r[4]))?.82:.47);
            for(let flat=want;flat>=12;flat-=4){
                if(reach-flat<20)continue;
                const candidate=[];
                for(const [idx,i] of ids.entries()){
                    const sign=Math.sign(signs[idx]),dx=fx*sign,dz=fz*sign;
                    for(const lane of edges[i].lanes){
                        const side=lane.to===node?1:0,travel=side?-1:1,at=q=>side?lane.length-q:q;
                        const anchor={x:centre.x-dz*travel*half,z:centre.z+dx*travel*half};
                        const start={x:anchor.x+dx*flat,z:anchor.z+dz*flat};
                        const end=laneCenter(lane,at(reach),true),a=laneCenter(lane,at(reach-1.5),true),b=laneCenter(lane,at(reach+1.5),true);
                        const [ex,ez]=unit(b.x-a.x,b.z-a.z),curve=transitionCurve(start,end,dx,dz,ex,ez,reach-flat);
                        if(curveFits(curve,INFERRED_RADIUS[category]||45))candidate.push({lane,side,anchor,dx,dz,length:flat,reach,curve,node,platform:d.platform});
                    }
                }
                if(candidate.length===ids.length*2){selected=candidate;break;}
            }
            if(!selected)continue;
            for(const a of selected){
                const {lane,side}=a;
                (lane.designApproaches||(lane.designApproaches=[null,null]))[side]=a;
                const sign=side?-1:1;lane.tangent[side]=[a.dx*sign,a.dz*sign];
            }
            result.placed=true;result.actualTracks=2;result.axis=axis;
            // The two tracks closest to the group centre belong to the
            // same island deck. Only one directed lane owns that deck.
            for(const i of ids){
                const pair=selected.filter(a=>a.lane.edge===i);
                if(d.platform==='island')pair[0].platformOffset=-half;
                else if(d.platform==='side')pair.forEach(a=>a.platformOffset=4.12);
            }
            if(ids.length===1&&['double','open'].includes(requested(node))){
                const extension=d.length?Math.min(154,d.length/2+4):Math.min(26,selected[0].length);
                designedEnds.set(node,{extension,length:selected[0].length,reach:selected[0].reach});
                for(const a of selected){
                    (a.lane.fanEnds||(a.lane.fanEnds=[0,0]))[a.side]=extension;
                    if(requested(node)==='double')fanBuffers.push({node,lane:a.lane,at:a.side?a.lane.length+extension-1:-extension+1,out:a.side?1:-1,fanWall:a.side===1});
                }
            }
        }
        // Reserve the platform throat BEFORE laying out the switched arms.
        // A mixed 4/2-track station can have four real running lanes on
        // BOTH sides, even when the selected service uses a two-track edge.
        // Use only reciprocal, already-stitched rail groups. Never create
        // tracks, service links, a second level, or a new terminal here.
        const stationThroats=new Map();
        if(category==='subway')for(const [node,incident] of nodes){
            if(advancedNodes.has(node))continue;
            if(!stationNodes.has(node)||!junctions.has(node)||configured.has(node)||
                partialTerminals.has(node)||terminalFans.has(node)||terminals.has(node)||
                pairedStationJunctions.has(node)||sharedStationFans.has(node))continue;
            const ids=sortedIncident(node,incident);
            if(!ids.every(i=>[2,4].includes(edges[i].lanes.length))||
                ids.some(i=>edges[i].separateLevels?.has(node)))continue;
            const references=ids.filter(i=>edges[i].lanes.length===4);
            if(!references.length)continue;
            const ref=references[0],p=nodePositions.get(node);
            const endpoint=l=>ends[l.ends[l.to===node?1:0]];
            const groups=edges[ref].lanes.map(l=>({ref:endpoint(l),members:[]}));
            const byRoot=new Map(groups.map(g=>[root(g.ref.lane.ends[g.ref.side]),g]));
            if(byRoot.size!==4)continue;
            let valid=true;
            const signs=new Map();
            for(const i of ids)for(const l of edges[i].lanes){
                const e=endpoint(l),g=byRoot.get(root(l.ends[e.side]));
                if(!g){valid=false;break;}
                const side=e.side===g.ref.side?1:-1;
                if(signs.has(i)&&signs.get(i)!==side){valid=false;break;}
                signs.set(i,side);g.members.push(e);
            }
            if(!valid||groups.some(g=>!g.members.some(e=>e.side!==g.ref.side)))continue;
            // Respect already-fitted paired centre curves. Their exact 4 m
            // spacing and deduplicated leads are stronger than inference.
            const fitted=groups.flatMap(g=>g.members.filter(e=>e.lane.leads[e.side]?.curve).map(e=>({g,e})));
            const shortest=Math.min(...ids.map(i=>edges[i].length)),
                maximum=Math.min(Math.max(PLATFORM_HALF[category]||88,(trainLength+6)/2)+4,shortest*.32),
                minimum=Math.min(maximum,Math.max(24,trainLength/2+4));
            if(maximum<24)continue;
            const preferred=unit(...ids.reduce(([x,z],i)=>{const v=outward(node,i),sign=signs.get(i);return [x+v[0]*sign,z+v[1]*sign];},[0,0]));
            const reference=outward(node,ref);
            const seed=fitted.length?(()=>{const {g,e}=fitted[0],a=e.lane.leads[e.side],sign=g.ref.side?-1:1;return [a.fx*sign,a.fz*sign];})():preferred;
            const headings=fitted.length?[seed]:[preferred,reference,...[5,-5,10,-10,15,-15,20,-20].map(deg=>{
                const a=deg*RAD;return [preferred[0]*Math.cos(a)-preferred[1]*Math.sin(a),preferred[0]*Math.sin(a)+preferred[1]*Math.cos(a)];
            })];
            let chosen=null;
            const lengths=[maximum];
            for(let d=maximum-4;d>minimum;d-=4)lengths.push(d);
            if(minimum<maximum)lengths.push(minimum);
            // A candidate is atomic: every real arm must fit a transition
            // out of the same station footprint without consuming the
            // next station's reserved half of the interstation segment.
            outer:for(const radius of [INFERRED_RADIUS.subway,45,25]){
                for(const length of lengths)for(const [dx,dz] of headings){
                    if(ids.some(i=>{const v=outward(node,i);return (v[0]*dx+v[1]*dz)*signs.get(i)<.02;}))continue;
                    const arms=[];
                    for(const g of groups){
                        const travel=g.ref.side?-1:1,fx=dx*travel,fz=dz*travel,
                            anchor={x:p.x-fz*g.ref.lane.offset,z:p.z+fx*g.ref.lane.offset};
                        for(const side of [0,1]){
                            const members=g.members.filter(e=>e.side===side);
                            const owner=members.find(e=>e.lane.leads[side]?.owner===e.lane)?.lane||
                                members.slice().sort((a,b)=>b.lane.length-a.lane.length||a.lane.id.localeCompare(b.lane.id))[0]?.lane;
                            for(const e of members){
                                const lane=e.lane,old=lane.leads[side],sign=side?-1:1;
                                if(old?.curve){
                                    if(old.length<length||old.owner!==owner||Math.hypot(old.anchor.x-anchor.x,old.anchor.z-anchor.z)>.03||
                                        Math.hypot(old.fx-fx,old.fz-fz)>.001)break;
                                    arms.push({e,owner,anchor,fx,fz,keep:true,length:old.length});continue;
                                }
                                const reach=lane.length*.46;
                                if(reach-length<20)break;
                                const at=d=>side?lane.length-d:d,start={x:anchor.x+fx*sign*length,z:anchor.z+fz*sign*length};
                                const end=baseLaneCenter(lane,at(reach)),a=baseLaneCenter(lane,at(reach-1.5)),b=baseLaneCenter(lane,at(reach+1.5));
                                const [ex,ez]=unit(b.x-a.x,b.z-a.z),curve=transitionCurve(start,end,fx*sign,fz*sign,ex,ez,reach-length);
                                if(!curveFits(curve,radius))break;
                                arms.push({e,owner,anchor,fx,fz,length,reach,curve});
                            }
                        }
                    }
                    if(arms.length===groups.reduce((sum,g)=>sum+g.members.length,0)){chosen={length,arms,dx,dz};break outer;}
                }
            }
            if(!chosen)continue;
            const sides=[-1,1].map(sign=>groups.map(g=>{
                const a=chosen.arms.find(a=>g.members.includes(a.e)&&signs.get(a.e.lane.edge)===sign&&a.e.lane===a.owner);
                return a&&{lane:a.e.lane,side:a.e.side};
            }));
            if(!sides.every(side=>side.every(Boolean)))continue;
            // A kept fitted pair may extend farther; sample only the common
            // guaranteed straight region. New shared leads are meshed once.
            for(const a of chosen.arms){
                if(a.keep)continue;
                const {e,owner,anchor,fx,fz,length,reach,curve}=a,lane=e.lane,side=e.side;
                lane.delta[side]=[anchor.x-e.x,anchor.z-e.z];lane.tangent[side]=[fx,fz];
                lane.leads[side]={owner,length,reach,anchor,fx,fz};
                lane.stationApproaches[side]={anchor,fx,fz,length,reach,curve};
            }
            stationThroats.set(node,{length:chosen.length,reference:ref,sides,signs});
        }
        // Authored mixed station: legal through movements own two tracks;
        // the ending service owns one center/outer berth, plus an optional
        // second berth. Both directions of an ending service meet the same
        // berth, so changing cabs is a physical reversal rather than a
        // jump across the platform. No passenger service is added.
        const mixedStations=new Map(),mixedBuffers=[],mixedVariants=[];
        for(const [node,roles] of explicitMixed){
            const d=designs.get(node)?.requested,incident=nodes.get(node);
            if(!d||!incident||requested(node)!=='mixed')continue;
            const entries=[...incident].flatMap(i=>edges[i].lanes.map(l=>{
                const side=l.to===node?1:0,role=l.services.every(id=>roles.ending.has(id))?'end':
                    l.services.every(id=>roles.through.has(id))?'through':null;
                const at=dist=>side?l.length-dist:dist;
                const a=polyAt(l.base,at(0)),b=polyAt(l.base,at(Math.min(100,l.length*.25)));
                return {lane:l,side,role,at,vec:unit(b.x-a.x,b.z-a.z)};
            }));
            const ending=entries.filter(e=>e.role==='end'),through=entries.filter(e=>e.role==='through');
            if(entries.some(e=>!e.role)||!ending.some(e=>e.side===0)||!ending.some(e=>e.side===1)||through.length<4)continue;
            const raw=through[0].vec,preferred=unit(...through.reduce(([x,z],e)=>{
                const sign=raw[0]*e.vec[0]+raw[1]*e.vec[1]>=0?1:-1;
                return [x+sign*e.vec[0],z+sign*e.vec[1]];
            },[0,0]));
            let [dx,dz]=d.bearing===null?preferred:[Math.sin(d.bearing*RAD),-Math.cos(d.bearing*RAD)];
            if(ending.reduce((sum,e)=>sum+e.vec[0]*dx+e.vec[1]*dz,0)>0){dx=-dx;dz=-dz;}
            const sideSign=e=>e.vec[0]*dx+e.vec[1]*dz>=0?1:-1;
            if(ending.some(e=>sideSign(e)!==-1)||![1,-1].every(sign=>[0,1].every(side=>through.some(e=>sideSign(e)===sign&&e.side===side))))continue;
            // Do not silently cross a configured through route: the
            // permitted through links must actually span opposite sides.
            if(stitched.some(([a,b])=>{
                const x=through.find(e=>e.lane.id===a&&e.side===1),y=through.find(e=>e.lane.id===b&&e.side===0);
                return x&&y&&sideSign(x)===sideSign(y);
            }))continue;
            const count=d.tracks===4?4:3,outer=d.terminalPosition==='outer',
                position=nodePositions.get(node),origin={x:position.x-dz*d.offset,z:position.z+dx*d.offset},
                wanted=Math.max((requiredLength(node)+8)/2,(d.length||0)/2),
                shortest=Math.min(...entries.map(e=>e.lane.length)),maxReach=shortest*.48,
                // Favor a complete berth; only shorten if mapped arms
                // physically cannot fit. Report the constrained length.
                half=Math.min(wanted,Math.max(0,maxReach-20));
            if(half<12)continue;
            const lateral=ending.reduce((sum,e)=>sum-e.vec[0]*dz+e.vec[1]*dx,0)>=0?1:-1;
            const throughX=outer?4.12:count===4?12.36:8.24,
                terminalXs=count===4?(outer?[-12.36,12.36]:[-4.12,4.12]):[outer?lateral*12.36:0],
                primary=terminalXs.slice().sort((a,b)=>b*lateral-a*lateral)[0],
                xs=[-throughX,throughX,...terminalXs].sort((a,b)=>a-b);
            const point=(x,t=0)=>({x:origin.x-dz*x+dx*t,z:origin.z+dx*x+dz*t});
            const plans=[];
            function approach(e,x){
                const sign=sideSign(e),l=e.lane,reach=l.length*.48,anchor=point(x),
                    start=point(x,sign*half),end=baseLaneCenter(l,e.at(reach)),
                    a=baseLaneCenter(l,e.at(reach-1.5)),b=baseLaneCenter(l,e.at(reach+1.5)),[ex,ez]=unit(b.x-a.x,b.z-a.z),
                    curve=transitionCurve(start,end,dx*sign,dz*sign,ex,ez,reach-half);
                if(reach-half<12||!curve||!curveFits(curve,12))return null;
                return {...e,x,anchor,dx:dx*sign,dz:dz*sign,length:half,reach,curve,node};
            }
            for(const e of entries){
                // Right-hand running relative to travel, regardless of
                // selected route direction or edge ordering.
                const travel=sideSign(e)*(e.side?-1:1);
                const x=e.role==='end'?primary:throughX*travel;
                const a=approach(e,x);
                if(a)plans.push(a);
            }
            if(plans.length!==entries.length)continue;
            const terminalOwner=plans.filter(p=>p.role==='end'&&p.side===1).sort((a,b)=>b.lane.length-a.lane.length||a.lane.id.localeCompare(b.lane.id))[0];
            const extras=[];
            for(const x of terminalXs.filter(x=>x!==primary)){const a=approach(terminalOwner,x);if(a)extras.push(a);}
            if(extras.length!==terminalXs.length-1)continue;
            const continuation=d.terminalContinuation==='merge'?'merge':'buffered';
            function beyond(x){
                const anchor=point(x),flat=half+6;
                if(continuation==='buffered')return {anchor,dx,dz,flat,length:flat+4};
                const far=plans.filter(e=>e.role==='through'&&sideSign(e)===1&&Math.sign(e.x)===Math.sign(x||lateral))
                    .sort((a,b)=>b.lane.length-a.lane.length||a.lane.id.localeCompare(b.lane.id))[0];
                if(!far)return null;
                const reach=Math.min(far.lane.length*.46,flat+Math.max(68,Math.abs(x-far.x)*8));
                if(reach-flat<22)return null;
                // Use the same straight lead followed by the same adopted
                // approach curve, so the branch actually meets its target.
                const q=dist=>dist<=half?point(far.x,dist):curvePoint(far.curve,clamp((dist-half)/(far.reach-half),0,1));
                const end=q(reach),a=q(reach-1),b=q(reach+1),[ex,ez]=unit(b.x-a.x,b.z-a.z),
                    curve=transitionCurve(point(x,flat),end,dx,dz,ex,ez,reach-flat);
                if(!curve||!curveFits(curve,10))return null;
                return {anchor,dx,dz,flat,length:reach,curve,mergeInto:far.lane.id};
            }
            const extensions=new Map(terminalXs.map(x=>[x,beyond(x)]));
            if([...extensions.values()].some(v=>!v))continue;
            function setApproach(a,l=a.lane){
                const side=a.side,e=ends[a.lane.ends[side]];
                l.delta[side]=[a.anchor.x-e.x,a.anchor.z-e.z];
                l.tangent[side]=[a.dx*(side?-1:1),a.dz*(side?-1:1)];
                l.leads[side]=null;l.pairedApproaches[side]=null;l.stationApproaches[side]=null;
                (l.designApproaches||(l.designApproaches=[null,null]))[side]=a;
                if(a.role==='end'){
                    const ext=extensions.get(a.x);
                    (l.mixedEnds||(l.mixedEnds=[null,null]))[side]=ext;
                    if(l===terminalOwner.lane||l.mixedVariant){
                        (l.partialEnds||(l.partialEnds=[0,0]))[side]=ext.length;
                        if(continuation==='buffered')mixedBuffers.push({node,lane:l,at:side?l.length+ext.length-1:-ext.length+1,out:side?1:-1,partial:true});
                    }else (l.mixedSkip||(l.mixedSkip=[0,0]))[side]=half;
                }
            }
            // Deduplicate real coincident rails through the platform but
            // retain each service's independent approach beyond its throat.
            const groupOwners=new Map();
            for(const a of plans){
                setApproach(a);
                if(a.role==='end')continue;
                const key=sideSign(a)+':'+a.x;
                if(groupOwners.has(key))(a.lane.mixedSkip||(a.lane.mixedSkip=[0,0]))[a.side]=half;
                else groupOwners.set(key,a.lane);
            }
            for(const a of extras){
                const l=a.lane,clone={...l,id:l.id+':mixed:'+node+':'+a.x,mixedVariant:true,delta:l.delta.map(v=>v.slice()),tangent:l.tangent.map(v=>v.slice()),
                    leads:[null,null],stationApproaches:[null,null],pairedApproaches:[null,null],designApproaches:[null,null],mixedEnds:[null,null],partialEnds:[0,0],mixedSkip:[0,0]};
                setApproach(a,clone);
                clone.mixedSegment=a.side?[clone.length-a.reach,clone.length+extensions.get(a.x).length]:[-extensions.get(a.x).length,a.reach];
                mixedVariants.push(clone);
            }
            const term={node,origin,dx,dz,half,tracks:xs,ending:terminalXs,continuation,extensions,lanes:plans.map(p=>p.lane),endingLanes:ending.map(e=>e.lane),primary};
            mixedStations.set(node,term);junctions.add(node);
            const design=designs.get(node);design.actualTracks=count;design.placed=true;design.axis=[dx,dz];design.actualLength=2*half;
        }
        // Explicit station rails are built transactionally. Directional
        // service slots select a real track; the original path and stops
        // stay untouched. A track end can join only a proved approach.
        const advancedStations=new Map(),advancedErrors=new Map(),advancedVariants=[];
        for(const [node,config] of advancedNodes){
            const incident=nodes.get(node),result=designs.get(node),d=result?.requested;
            if(!incident)continue;
            const fail=message=>advancedErrors.set(node,message);
            if(config.error){fail(config.error);continue;}
            if(!d?.advanced||!validAdvancedDesign(d)){fail('Invalid advanced track design.');continue;}
            const count=d.tracks,[dx,dz]=[Math.sin(d.bearing*RAD),-Math.cos(d.bearing*RAD)],p=nodePositions.get(node),
                origin={x:p.x-dz*d.offset,z:p.z+dx*d.offset},gaps=new Set(d.advanced.gaps),xs=[0];
            for(let j=1;j<count;j++)xs.push(xs.at(-1)+(gaps.has(j)?8.24:Standard.trackSpacing));
            const mid=(xs[0]+xs.at(-1))/2;xs.forEach((x,i)=>xs[i]=x-mid);
            const point=(track,t=0)=>({x:origin.x-dz*xs[track-1]+dx*t,z:origin.z+dx*xs[track-1]+dz*t});
            const entries=[...incident].flatMap(i=>edges[i].lanes.map(l=>{
                const side=l.to===node?1:0,at=dist=>side?l.length-dist:dist,
                    a=polyAt(l.base,at(0)),b=polyAt(l.base,at(Math.min(100,l.length*.30))),[vx,vz]=unit(b.x-a.x,b.z-a.z),dot=vx*dx+vz*dz;
                return {lane:l,side,at,track:l.advancedTracks?.[side],sign:dot<0?-1:1,dot};
            }));
            if(!entries.length||entries.some(e=>!e.track||e.track>count||Math.abs(e.dot)<.15)){fail('An approach has no assigned track or enters across the station bearing. Adjust the bearing or shape the approach.');continue;}
            const byEnd=new Map(entries.map(e=>[e.lane.id+':'+e.side,e]));
            if(stitched.some(([a,b])=>{const u=byEnd.get(a+':1'),v=byEnd.get(b+':0');return u&&v&&(u.track!==v.track||u.sign===v.sign);})){fail('A through service must use the same assigned track across opposite station ends.');continue;}
            const occupied=(track,sign)=>entries.filter(e=>e.track===track&&e.sign===sign);
            if(entries.some(e=>d.advanced.ends[e.track-1][e.sign===-1?0:1]!=='auto')){fail('A buffer, open end or merge conflicts with a service approach. Set the connected track end to Auto.');continue;}
            // Full train length is mandatory. No distorted deck or shortened
            // route is silently substituted when the mapped lead is too short.
            const half=Math.max((requiredLength(node)+8)/2,(d.length||0)/2,20),plans=[];
            for(const e of entries){
                const l=e.lane,reach=l.length*.48,anchor=point(e.track),start=point(e.track,e.sign*half),end=baseLaneCenter(l,e.at(reach)),
                    a=baseLaneCenter(l,e.at(reach-1.5)),b=baseLaneCenter(l,e.at(reach+1.5)),[ex,ez]=unit(b.x-a.x,b.z-a.z),
                    curve=transitionCurve(start,end,dx*e.sign,dz*e.sign,ex,ez,reach-half);
                if(reach-half>=12&&curveFits(curve,12))plans.push({...e,anchor,dx:dx*e.sign,dz:dz*e.sign,length:half,reach,curve,node,advanced:true});
            }
            if(plans.length!==entries.length){fail('Not enough straight approach to fit the full train and track fan. Adjust the bearing, add space, or shape the approaches.');continue;}
            const owners=new Map();
            for(const a of plans){const key=a.track+':'+a.sign;if(!owners.has(key))owners.set(key,a);}
            const extensions=new Map(),key=(t,sg)=>t+':'+sg;
            for(let track=1;track<=count;track++)for(const sign of [-1,1]){
                const anchor=point(track),fx=dx*sign,fz=dz*sign,owner=owners.get(key(track,sign));
                if(owner){extensions.set(key(track,sign),{anchor,dx:fx,dz:fz,flat:half,length:owner.reach,curve:owner.curve,target:owner,connected:true});continue;}
                const choice=d.advanced.ends[track-1][sign===-1?0:1],flat=half+6;
                if(choice.startsWith('merge:')){
                    const target=owners.get(key(Number(choice.slice(6)),sign));
                    if(!target)continue; // A merge must reach a real service track.
                    const reach=Math.min(target.reach-2,flat+Math.max(68,Math.abs(xs[track-1]-xs[target.track-1])*8));
                    if(reach<flat+22)continue;
                    const q=t=>t<=half?point(target.track,sign*t):curvePoint(target.curve,clamp((t-half)/(target.reach-half),0,1));
                    const end=q(reach),a=q(reach-1),b=q(reach+1),[ex,ez]=unit(b.x-a.x,b.z-a.z),curve=transitionCurve(point(track,sign*flat),end,fx,fz,ex,ez,reach-flat);
                    if(curveFits(curve,10))extensions.set(key(track,sign),{anchor,dx:fx,dz:fz,flat,length:reach,curve,target,mergeInto:target.lane.id});
                }else extensions.set(key(track,sign),{anchor,dx:fx,dz:fz,flat,length:choice==='open'?flat+30:flat+4,buffer:choice!=='open'});
            }
            if(extensions.size!==count*2){fail('A merge must match a connected track on that same end, with enough room beyond the platform.');continue;}
            // All geometry was checked before modifying a single live lane.
            // Sharing a rail is allowed; its straight platform portion is
            // meshed once, while separate approaches diverge outside it.
            for(const a of plans){
                const l=a.lane,side=a.side,e=ends[l.ends[side]];
                l.delta[side]=[a.anchor.x-e.x,a.anchor.z-e.z];l.tangent[side]=[a.dx*(side?-1:1),a.dz*(side?-1:1)];
                l.leads[side]=null;l.pairedApproaches[side]=null;l.stationApproaches[side]=null;l.terminalApproaches[side]=null;
                (l.designApproaches||(l.designApproaches=[null,null]))[side]=a;
                (l.mixedEnds||(l.mixedEnds=[null,null]))[side]=extensions.get(key(a.track,-a.sign));
                if(owners.get(key(a.track,a.sign))!==a)(l.mixedSkip||(l.mixedSkip=[0,0]))[side]=half;
            }
            // Unused, buffered and merging ends are real renderable rail
            // pieces, never new passenger links. A train can only follow its
            // actual service path or reverse along its assigned berth.
            const reference=plans[0];
            for(let track=1;track<=count;track++)for(const sign of [-1,1]){
                const ext=extensions.get(key(track,sign));if(ext.connected)continue;
                const lane={...reference.lane,id:'advanced:'+node+':'+track+':'+sign,advancedWorld:ext,advancedSource:reference,
                    from:node,to:node,length:ext.length,services:[],leads:[null,null],pairedApproaches:[null,null],stationApproaches:[null,null],terminalApproaches:[null,null],designApproaches:[null,null],mixedEnds:[null,null],mixedSegment:[0,ext.length]};
                advancedVariants.push(lane);
                if(ext.buffer)mixedBuffers.push({node,lane,at:ext.length-1,out:1,advanced:true});
            }
            const term={node,origin,dx,dz,half,tracks:xs,gaps,ends:extensions,owners,plans};
            advancedStations.set(node,term);junctions.add(node);
            result.actualTracks=count;result.placed=true;result.axis=[dx,dz];result.actualLength=2*half;
        }
        // Each lane appears once in the spatial renderer, including a
        // repeatedly traveled trunk and opposite-direction shared loops.
        const cells=new Map(),SIZE=120;
        for(const lane of [...lanes.values(),...terminalVariants,...mixedVariants,...advancedVariants]){
            lane.selected=used.has(lane.edge);
            // The shared through lead is rendered once by its owner.
            // Stop a secondary mesh exactly at the point where it diverges.
            const skip=side=>Math.max(lane.mixedSkip?.[side]||0,...[lane.leads[side],lane.terminalApproaches[side]].filter(a=>a&&a.owner!==lane).map(a=>a.length));
                        const variant=lane.terminalVariant,term=variant===undefined?null:lane.terminalApproaches[variant];
            const start=lane.mixedSegment?.[0]??(term?(variant?lane.length-term.reach:term.length):skip(0)-(lane.partialEnds?.[0]||0)-(lane.fanEnds?.[0]||0)),
                end=lane.mixedSegment?.[1]??(term?(variant?lane.length+12:term.reach):lane.length-skip(1)+(lane.terminalApproaches[1]?.owner===lane?12:0)+(lane.partialEnds?.[1]||0)+(lane.fanEnds?.[1]||0));
            // Multiple assigned berths can fan out from a single mapped
            // running track. Mesh that common base rail once where the
            // actual geometry coincides, not once for every service slot.
            const peers=!lane.advancedWorld&&edges[lane.edge].advanced&&lanes.get(lane.id)===lane?
                edges[lane.edge].lanes.filter(l=>l.dir===lane.dir&&l.baseSlot===lane.baseSlot&&l.slot<lane.slot):[];
            for(let s=start;s<end;){
                let e=Math.min(s+Standard.meshMaxStep,end);
                const a=lanePose(lane,s);let b=lanePose(lane,e);
                while(e-s>Standard.meshMinStep&&a.fx*b.fx+a.fz*b.fz<Math.cos(Math.PI/45)){
                    e=(s+e)/2;b=lanePose(lane,e);
                }
                const p=lanePose(lane,(s+e)/2);
                const common=peers.some(peer=>{
                    // Never hide a divergent turnout, assigned station
                    // berth, or an interval omitted by the owner.
                    if(s<Math.max(peer.designApproaches?.[0]?.reach||0,lane.designApproaches?.[0]?.reach||0,peer.mixedSkip?.[0]||0)||
                        e>lane.length-Math.max(peer.designApproaches?.[1]?.reach||0,lane.designApproaches?.[1]?.reach||0,peer.mixedSkip?.[1]||0))return false;
                    return [[s,a],[(s+e)/2,p],[e,b]].every(([at,q])=>{const r=lanePose(peer,at);return Math.hypot(q.x-r.x,q.z-r.z)<.005;});
                });
                if(common){s=e;continue;}
                const ix=Math.floor(p.x/SIZE),iz=Math.floor(p.z/SIZE),key=ix+','+iz;
                if(!cells.has(key))cells.set(key,{key,ix,iz,pieces:[]});
                cells.get(key).pieces.push({lane,lo:s,hi:e,x:p.x,z:p.z,ax:a.x,az:a.z,bx:b.x,bz:b.z});s=e;
            }
        }
        for(const buffer of [...terminalBuffers,...partialBuffers,...fanBuffers,...mixedBuffers]){
            const p=lanePose(buffer.lane,buffer.at),ix=Math.floor(p.x/SIZE),iz=Math.floor(p.z/SIZE),key=ix+','+iz;
            if(!cells.has(key))cells.set(key,{key,ix,iz,pieces:[]});
            const cell=cells.get(key);(cell.bumpers||(cell.bumpers=[])).push(buffer);
        }
        const nodeVisits=new Map(),edgeVisits=new Map();
        for(const v of visits){
            if(!edgeVisits.has(v.lane.edge))edgeVisits.set(v.lane.edge,v);
            for(const [node,s] of [[v.lane.from,v.lo],[v.lane.to,v.hi]])if(!nodeVisits.has(node))nodeVisits.set(node,s);
        }
        return {lanes,edges,visits,stitched,cells,cellSize:SIZE,nodes,junctions,layoutJunctions,nodePositions,nodeVisits,edgeVisits,pairedStationJunctions,sharedStationFans,straightStations,terminalFans,fanBuffers,terminalBuffers,openSingleEnds,designs,designedEnds,partialTerminals,partialBuffers,terminals,stationThroats,mixedStations,mixedBuffers,advancedStations,advancedErrors,stationLengths,stationServices:new Map(data.stationServices||[]),complexNodes:new Map((data.complexNodes||[]).map(([id,station,level,terminalLayout,design])=>[id,{station,level,terminalLayout,design:validStationDesign(design)?design:undefined}]))};
    }
    function networkVisit(route,s){
        const net=route.network,vs=net?.visits;
        if(s<0&&net?.before?.length)return net.before.find(v=>s>=v.lo)||net.before.at(-1);
        if(s>route.total&&net?.after?.length)return net.after.find(v=>s<=v.hi)||net.after.at(-1);
        if(!vs?.length)return null;
        let lo=0,hi=vs.length;
        while(lo<hi){const m=(lo+hi)>>1;if(vs[m].hi<=s)lo=m+1;else hi=m;}
        return vs[Math.min(vs.length-1,lo)];
    }
    function extendNetwork(route){
        // A run can end at a physically through station. Follow the
        // actual connected rail beyond the itinerary for scenery and the
        // train body at departures; never change the stops or scoring.
        const net=route.network;
        for(const before of [true,false]){
            let v=before?net.visits[0]:net.visits.at(-1),at=before?0:route.total,out=[],seen=new Set([v.lane.id]);
            while(Math.abs(at-(before?0:route.total))<180){
                const candidates=net.stitched.filter(pair=>pair[before?1:0]===v.lane.id)
                    .map(pair=>net.lanes.get(pair[before?0:1])).filter(l=>!seen.has(l.id));
                if(!candidates.length)break;
                const tangent=v.lane.tangent[before?0:1];
                candidates.sort((a,b)=>{
                    const score=l=>l.tangent[before?1:0][0]*tangent[0]+l.tangent[before?1:0][1]*tangent[1];
                    const other=l=>before?l.from:l.to;
                    return score(b)-score(a)||String(other(a)).localeCompare(String(other(b)));
                });
                const lane=candidates[0],next=at+(before?-lane.length:lane.length);
                v={lane,lo:Math.min(at,next),hi:Math.max(at,next)};out.push(v);seen.add(lane.id);at=next;
            }
            net[before?'before':'after']=out;
        }
    }
    function networkPosition(route,s){
        const v=networkVisit(route,s);
        if(!v)return null;
        const at=(s-v.lo)/(v.hi-v.lo)*v.lane.length;
        return lanePose(v.lane,at);
    }
    function networkPoseAt(route,s){
        const d=route.wrapLoop&&(s<0||s>=route.total)?((s%route.total)+route.total)%route.total:s;
        return networkPosition(route,d);
    }
    // Train/cab samples must remain on the current approach when a
    // look-ahead or car-length sample crosses an instantaneous turnback.
    // The scenery sampler still follows the entire authored itinerary.
    function vehiclePoseAt(route,s,anchor,berths){
        if(!route.useNetwork)return null;
        let chosen=null,stChosen=null;
        for(const st of route.turnbackStops){
            const at=st.s,term=route.network.terminals.get(st.node??st.id);
            if(Math.abs(anchor-at)>Math.max(160,(term?.reach||0)+route.trainLength+20))continue;
            const arriving=at>0&&anchor<=at, v=networkVisit(route,arriving?at-.00001:at+.00001);
            if(arriving&&s>=at||!arriving&&s<=at){chosen=v;stChosen=st;break;}
            if(term?.count>1&&berths?.[at]>0&&s>=v.lo-.001&&s<=v.hi+.001){chosen=v;stChosen=st;break;}
        }
        if(chosen){
            const berth=berths?.[stChosen.s]||0,lane=chosen.lane.berthVariants?.get(stChosen.node??stChosen.id)?.[berth-1]||chosen.lane;
            return lanePose(lane,(s-chosen.lo)/(chosen.hi-chosen.lo)*lane.length);
        }
        return networkPoseAt(route,s);
    }
    // Ordinary end-of-line terminals are different from authored
    // reversing loop visits. Keep a separate return itinerary for AI,
    // without extending or changing the player's selected service.
    function oppositePoseAt(route,s){
        if(route.useNetwork){
            const v=networkVisit(route,s),lane=v.lane,peers=route.network.edges[lane.edge].lanes.filter(l=>l.dir!==lane.dir),
                opposite=peers.find(l=>l.services.includes(route.serviceId))||peers.find(l=>l.services.some(id=>lane.services.includes(id)));
            if(!opposite)return null;
            const f=(s-v.lo)/(v.hi-v.lo),q=lanePose(opposite,(1-f)*opposite.length);
            return {x:q.x,z:q.z,fx:-q.fx,fz:-q.fz,rx:-q.rx,rz:-q.rz};
        }
        const geo=trackGeometryAt(route,s),other=geo.rails.find(r=>r.id==='other'&&Math.abs(r.y)<.1);
        if(!other)return null;
        const p=forwardPoseAt(route,s);
        return {...p,x:p.x+p.rx*other.x,z:p.z+p.rz*other.x};
    }
    function forwardPoseAt(route,s){
        if(route.useNetwork)return networkPoseAt(route,s);
        const p=samplesAt(route,s),a=samplesAt(route,s-1.5),b=samplesAt(route,s+1.5),[fx,fz]=unit(b.x-a.x,b.z-a.z);
        return {...p,fx,fz,rx:-fz,rz:fx};
    }
    function terminalReturnPlan(route){
        const partial=route.partialEnd?.stubs.every(l=>l.slot===1)?route.partialEnd:null;
        if(route.closed||route.serviceReturns===false||!route.terminalEnds.end&&!partial&&!route.mixedEnd&&!route.advancedEnd&&route.serviceReturns!==true&&route.stops.at(-1).terminalLayout!=='open')return null;
        const T=route.total,L=route.trainLength-.30,previous=route.stopD.at(-2),end=route.runEnd??T,
            endpoint=route.network?.terminals.get(route.stops.at(-1).node);
        // A real shared terminal lead (including triple stubs and mixed
        // berths) already has an outgoing path on the same rail. Verify
        // the entire parked consist can reverse without any lateral jump.
        const sharedAt=s=>{
            const a=forwardPoseAt(route,s),b=oppositePoseAt(route,s);
            return b&&Math.hypot(a.x-b.x,a.z-b.z)<.10;
        };
        const shared=Array.from({length:Math.ceil(L/5)+1},(_,i)=>end-L*i/Math.ceil(L/5)).every(sharedAt);
        if(shared){
            let throat=Math.max(0,T-(endpoint?.reach||route.mixedEnd?.half||L+20)),limit=0;
            if(route.useNetwork){
                const v=route.network.visits.at(-1),reach=v.lane.designApproaches?.[1]?.reach||endpoint?.reach;
                if(reach)throat=Math.max(0,T-reach*(v.hi-v.lo)/v.lane.length);
            }
            for(let s=throat;s>0;s-=5)if(!oppositePoseAt(route,s)){limit=Math.min(throat,s+L+10);break;}
            return {kind:'native',lo:throat,hi:T,length:L,limit};
        }
        // A stub has its own turnout fan; never stamp a redundant X
        // over three stub tracks (including a geometry-constrained stub).
        const noScissors=endpoint?.layout==='triple'||route.stops.at(-1).terminalLayout==='triple'||route.mixedEnd||route.advancedEnd;
        let hi=T-Math.max(L+18,112);
        if(route.fanEnd){
            const v=route.network.visits.at(-1);
            hi=Math.min(hi,T-route.fanEnd.reach*(v.hi-v.lo)/v.lane.length-26);
        }
        const lo=hi-64;
        let fits=!noScissors&&lo>=Math.max(0,previous+100);
        if(fits)for(let s=lo;s<=hi+.01;s+=4){
            const g=trackGeometryAt(route,s),a=forwardPoseAt(route,s),b=oppositePoseAt(route,s);
            const onPartial=partial&&networkVisit(route,s).lane.edge===partial.four;
            if(g.layout!=='double'&&!(onPartial&&g.layout==='four')||g.transition||!b||!onPartial&&nearNetworkJunction(route,s,75)||Math.abs(Math.hypot(a.x-b.x,a.z-b.z)-4)>.65){fits=false;break;}
        }
        if(fits){
            let limit=0;
            for(let s=lo;s>0;s-=10)if(!oppositePoseAt(route,s)){
                limit=route.stopD.find(d=>d>s&&d<lo)??lo;break;
            }
            if(lo-limit>=L+20)return {kind:'crossover',lo,hi,length:L,limit};
        }
        // A short final approach may have an unobstructed two-track
        // section a stop or two earlier. Keep the switch outside every
        // platform and real junction; do not give up merely because the
        // final station's approach is short.
        if(!noScissors){
            const furthest=Math.max(0,T-1400);
            const clearStation=s=>!route.visualStations.some(st=>{
                const ranges=route.platformPlans?.get(st.s);
                return ranges?.length?ranges.some(p=>s>=p.lo-12&&s<=p.hi+12):Math.abs(s-st.s)<route.platformHalf+12;
            });
            outer:for(let upper=hi;upper-48>=furthest;upper-=20){
                const lower=upper-48;
                for(let s=lower;s<=upper+.01;s+=4){
                    const g=trackGeometryAt(route,s),p=forwardPoseAt(route,s),q=oppositePoseAt(route,s);
                    if(g.layout!=='double'||g.transition||!q||nearNetworkJunction(route,s,55)||!clearStation(s)||Math.abs(Math.hypot(p.x-q.x,p.z-q.z)-4)>.65)continue outer;
                }
                let limit=0;
                for(let s=lower;s>0;s-=10)if(!oppositePoseAt(route,s)){limit=Math.min(lower,s+L+10);break;}
                if(lower-limit>=L+20)return {kind:'crossover',lo:lower,hi:upper,length:L,limit};
            }
        }
        // Short, single-track or service-only terminals have no proven
        // crossover. Reverse on the occupied rail and protect the return
        // as a single-track movement, rather than deleting the train or
        // teleporting it to an unrelated running lane.
        return {kind:'same-track',lo:0,hi:T,length:L,limit:0};
    }
    function crossoverCentre(route,s,alternate=false){
        const a=forwardPoseAt(route,s),b=oppositePoseAt(route,s);
        if(!b)return a;
        const plan=route.terminalReturn,w=smooth((plan.hi-s)/(plan.hi-plan.lo)),t=alternate?1-w:w;
        return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};
    }
    function terminalCrossoverPose(route,s,alternate=false){
        const p=crossoverCentre(route,s,alternate),a=crossoverCentre(route,s-1.5,alternate),b=crossoverCentre(route,s+1.5,alternate),[fx,fz]=unit(b.x-a.x,b.z-a.z);
        return {...p,fx,fz,rx:-fz,rz:fx};
    }
    function trafficTrackS(route,train,s=train.s){return train.returning?2*route.total-s:s;}
    function trafficPoseAt(route,train,s){
        if(!train.returning)return route.useNetwork?vehiclePoseAt(route,s,train.s,train.berths):forwardPoseAt(route,s);
        const at=trafficTrackS(route,train,s),plan=route.terminalReturn;
        const p=plan?.kind==='native'?(oppositePoseAt(route,at)||forwardPoseAt(route,at)):
            plan?.kind==='same-track'?forwardPoseAt(route,at):terminalCrossoverPose(route,at);
        return {...p,fx:-p.fx,fz:-p.fz,rx:-p.rx,rz:-p.rz};
    }
    function turnbackDeparture(route,index,arrival=(route.stopTargets||route.stopD)[index]){
        const st=route.stops[index],next=(route.stopTargets||route.stopD)[index+1];
        if(index===0&&route.fanStart&&Number.isFinite(next)){
            // The same two buffer tips serve arriving and departing trains.
            // Put a departing consist completely inside the platform,
            // rather than extending fictitious rails behind its rear cab.
            const v=route.network.visits[0],length=route.trainLength-route.fanStart.extension+4;
            return Math.max(route.stopTargets?.[0]??0,Math.max(0,Math.min(length*(v.hi-v.lo)/v.lane.length,next-1.5)));
        }
        if(!st?.turnback||!Number.isFinite(next))return route.stopTargets?.[index]??st?.s??0;
        let distance=route.trainLength-.55+Math.max(0,st.s-arrival);
        if(route.useNetwork){
            const depart=networkVisit(route,st.s+.00001),arrive=networkVisit(route,Math.max(0,st.s-.00001));
            distance=(route.trainLength-.55+Math.max(0,st.s-arrival)*arrive.lane.length/(arrive.hi-arrive.lo))*(depart.hi-depart.lo)/depart.lane.length;
        }
        return st.s+Math.min(distance,Math.max(.01,next-st.s-1.5));
    }
    function networkEnvironment(route,lane,s){
        if(route.terrain!=='auto')return undefined;
        if(lane.advancedWorld)return stationEnvironment(route.network.complexNodes.get(lane.advancedSource.node)?.design?.environment);
        const v=route.network.edgeVisits.get(lane.edge);
        if(v)return environmentAt(route,v.lo+(v.hi-v.lo)*(lane.dir===v.lane.dir?s/lane.length:1-s/lane.length));
        const a=stationEnvironment(route.network.complexNodes.get(lane.from)?.design?.environment),
            b=stationEnvironment(route.network.complexNodes.get(lane.to)?.design?.environment);
        // Matching authored platform groups on an unvisited branch also
        // describe the whole edge, not just its two station approaches.
        if(a&&a===b)return a;
        if(a&&b){
            const before=s<lane.length/2,env=before?a:b;
            const node=before?lane.from:lane.to,level=route.network.complexNodes.get(node)?.level||0;
            return env!=='underground'&&env!=='open_cut'&&STATION_ENV[env]+level*7>=-.65&&networkGrade(route,lane,s)<-.65?'open_cut':env;
        }
        return Math.min(s,lane.length-s)<Math.min(160,lane.length*.45)?(s<lane.length-s?a:b):undefined;
    }
    function networkGrade(route,lane,s){
        if(lane.advancedWorld){const a=lane.advancedSource,e=lane.advancedWorld,y=networkGrade(route,a.lane,a.side?a.lane.length:0),target=e.target;
            if(!target||s<=e.flat)return y;
            const z=networkGrade(route,target.lane,target.side?target.lane.length-e.length:e.length);
            return y+(z-y)*smooth((s-e.flat)/(e.length-e.flat));}
        const net=route.network,v=net.edgeVisits.get(lane.edge);
        if(v){
            const fraction=clamp(s/lane.length,0,1),t=lane.dir===v.lane.dir?fraction:1-fraction;
            return elevation(route,v.lo+(v.hi-v.lo)*t);
        }
        const fallback=route.terrain!=='auto'?baseElevation(route,0):route.defaultTerrain==='elevated'?9:route.defaultTerrain==='tunnel'?-8:0;
        const gradeAt=node=>{
            if(net.nodeVisits.has(node))return elevation(route,net.nodeVisits.get(node));
            const complex=net.complexNodes.get(node);
            if(!complex)return fallback;
            const peer=route.visualStations.find(st=>st.id===complex.station);
            const env=stationEnvironment(complex.design?.environment);
            return (route.terrain==='auto'&&env?STATION_ENV[env]:peer?baseElevation(route,peer.s):fallback)+complex.level*7;
        };
        const a=gradeAt(lane.from),b=gradeAt(lane.to);
        let grade=a+(b-a)*smooth(s/lane.length);
        const from=stationEnvironment(net.complexNodes.get(lane.from)?.design?.environment),
            to=stationEnvironment(net.complexNodes.get(lane.to)?.design?.environment);
        if(route.terrain==='auto'&&from&&to&&from!==to){
            const clear=node=>Terrain.guard(route.platformHalf,net.stationLengths.get(node),net.complexNodes.get(node)?.design?.length);
            const transitions=net.terrainTransitions||(net.terrainTransitions=new Map());
            let plan=transitions.get(lane.id);
            if(!plan){plan=Terrain.plan(0,lane.length,from,to,a,b,clear(lane.from),clear(lane.to));transitions.set(lane.id,plan);}
            if(plan)return Terrain.grade(plan,s);
        }
        for(const side of [0,1]){
            const approach=lane.designApproaches?.[side];if(!approach?.advanced)continue;
            const distance=side?lane.length-s:s,w=1-smooth((distance-approach.length)/Math.max(1,approach.reach-approach.length));
            grade+=(side?b-grade:a-grade)*w;
        }
        const separate=net.edges[lane.edge].separateLevels;
        if(separate)for(const side of [0,1]){
            if(!separate.has(side?lane.to:lane.from))continue;
            const d=side?lane.length-s:s,flat=Math.min(95,lane.length*.45),reach=Math.min(240,lane.length*.95);
            grade-=6.8*(1-smooth((d-flat)/Math.max(1,reach-flat)));
        }
        return grade;
    }
    function airportZone(route,s){
        if(!route.useNetwork||route.category!=='airtrain'||route.terrain!=='auto')return false;
        const p=samplesAt(route,s);
        return [...route.network.junctions].some(id=>{
            if(typeof id!=='string')return false;
            const q=route.network.nodePositions.get(id);
            return q&&Math.hypot(q.x-p.x,q.z-p.z)<460;
        })||route.visualStations.some(st=>/terminal\s*\d|federal circle|lefferts boulevard/i.test(st.name)&&Math.abs(st.s-s)<240);
    }
    function nearNetworkJunction(route,s,radius=48){
        if(!route.useNetwork)return false;
        const v=networkVisit(route,s),js=route.network.junctions;
        if(!v)return false;
        const l=v.lane,scale=(v.hi-v.lo)/l.length;
        // Enclose the entire physical fan, not a fixed 68 m around the
        // node. Otherwise an approaching branch wall can cut through rails.
        const reach=side=>Math.max(radius,(l.leads[side]?.reach||0)*scale+18,(l.pairedApproaches[side]?.reach||0)*scale+18,
            (route.network.mixedStations.get(side?l.to:l.from)?(l.designApproaches?.[side]?.reach||0)*scale+18:0),
            route.network.partialTerminals.get(side?l.to:l.from)?.two===l.edge?(route.network.partialTerminals.get(side?l.to:l.from).reach*scale+18):0);
        const transition=route.network.layoutJunctions;
        return (js.has(l.from)||transition.has(l.from))&&Math.abs(s-v.lo)<reach(0)||
            (js.has(l.to)||transition.has(l.to))&&Math.abs(s-v.hi)<reach(1);
    }
    function build(snapshot) {
        if (!snapshot || snapshot.version !== 1 || !snapshot.service ||
            !Array.isArray(snapshot.path) || snapshot.path.length < 2 ||
            !snapshot.path.every(coord) || !Array.isArray(snapshot.stops) || snapshot.stops.length < 2)
            throw new Error('Invalid driving route snapshot.');
        const service = snapshot.service, first = snapshot.path[0];
        const originCos = Math.max(.001, Math.cos(first[0] * RAD));
        const project = p => [(p[1] - first[1]) * 111320 * originCos, -(p[0] - first[0]) * 111132];
        const samples = [], atIndex = [];
        let length = 0, prev = null;
        for (const p of snapshot.path) {
            const xy = project(p), delta = prev ? Math.hypot(xy[0] - prev[0], xy[1] - prev[1]) : 0;
            if (!prev || delta > 1e-5) {
                length += delta;
                samples.push({s: length, x: xy[0], z: xy[1]});
                prev = xy;
            }
            atIndex.push(length);
        }
        if (samples.length < 2 || length < .1 || !Number.isFinite(length))
            throw new Error('The selected service has no usable track length.');
        let previous = -1, previousDistance = -1;
        const stops = snapshot.stops.map((stop, i) => {
            if (!stop || typeof stop.name !== 'string' || !Number.isInteger(stop.pointIndex) ||
                stop.pointIndex <= previous || stop.pointIndex >= atIndex.length ||
                atIndex[stop.pointIndex] <= previousDistance || !coord([stop.lat, stop.lng]))
                throw new Error('The service contains disconnected or coincident stopping points.');
            if ((i === 0 && stop.pointIndex !== 0) ||
                (i === snapshot.stops.length - 1 && stop.pointIndex !== atIndex.length - 1))
                throw new Error('The selected service has incomplete terminal geometry.');
            previous = stop.pointIndex;
            previousDistance = atIndex[stop.pointIndex];
            return {id: stop.id, node:stop.node??stop.id, level:Number.isInteger(stop.level)&&Math.abs(stop.level)<=3?stop.level:0, name: stop.name, lat: stop.lat, lng: stop.lng,terminalLayout: ['through','single','double','triple','mixed','open','advanced'].includes(stop.terminalLayout)?stop.terminalLayout:undefined,
                platformHeight:['low','high'].includes(stop.platformHeight)?stop.platformHeight:undefined,environment:stationEnvironment(stop.environment),
                s: previousDistance, pointIndex: stop.pointIndex,terminal:stop.terminal===true,turnback:stop.turnback===true,bufferStop:stop.bufferStop===true&&stop.turnback===true};
        });
        const category = ['subway','commuter_rail','light_rail','airtrain'].includes(service.category) ?
            service.category : 'unassigned';
        const name = String(service.name || 'Rail service');
        const sir=Fleet.isSir(name,service.bullet);
        const route = {
            name, line: String(service.bullet || name), color: color(service.color, '#476b87'),
            textColor: color(service.textColor, '#ffffff'), diamond: !!service.diamond,
            category, sir, serviceId:service.id, closed: !!service.closed, reverse: !!service.reverse,serviceReturns:service.returns,
            stops, samples, origin: first.slice(), originCos, stopD: stops.map(st => st.s), total: length,
            terrain: 'auto'
        };
        route.defaultTerrain = category === 'airtrain' ? 'elevated' :
            (category === 'commuter_rail' || category === 'light_rail' || sir) ? 'surface' : 'tunnel';
        const legacyCount=sir?4:category==='airtrain'||category==='light_rail'?2:5;
        route.fleet=Fleet.resolve(service.fleet,category,sir,legacyCount);
        route.consist=Fleet.consist(route.fleet);
        route.trainLength=route.consist.length;
        route.carCount=route.fleet.units.length;
        route.vehicleCount=route.fleet.vehicles;
        route.platformHalf=Math.max(PLATFORM_HALF[category]||42,(route.trainLength+6)/2);
        route.maxVehicleHeight=Math.max(...route.fleet.units.map(u=>u.height));
        // Match nearby station records by the service's actual bullet,
        // allowing spelling differences but rejecting unrelated platforms.
        // MTA describes station structure, not interstation elevations.
        const token = sir ? 'SIR' : route.line.trim().toUpperCase();
        const eligible = category === 'subway' || token === 'SIR';
        const fallback = route.defaultTerrain === 'surface' ? 0 : route.defaultTerrain === 'elevated' ? 9 : -8;
        const matches = stops.map(st => eligible ? matchStructure(st, token) : null);
        route.structureMatches = matches.filter(Boolean).length;
        route.terminalEnds = {start: !route.closed && snapshot.terminalEnds?.start===true,
            end: !route.closed && snapshot.terminalEnds?.end===true};
        route.trackStart=route.terminalEnds.start?-Math.max(110,route.trainLength+18):-Math.max(144,route.trainLength+18);
        // A long consist needs platform and stopping room beyond the
        // station's centre anchor. Keep the short legacy nose extension
        // when it is sufficient; never force a long commuter train to
        // stop with half its body behind the platform.
        const terminalExtension=route.trainLength>route.platformHalf+17?route.platformHalf+12:26;
        route.trackEnd=route.terminalEnds.end?length+terminalExtension:length+160;
        const spans=value=>(Array.isArray(value)?value:[])
            .filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)&&p[0]>=0&&p[1]>p[0]&&p[1]<atIndex.length)
            .map(p=>({lo:atIndex[p[0]],hi:atIndex[p[1]]})).filter(z=>z.hi>z.lo);
        route.singleZones=spans(snapshot.singleSpans);
        route.pairedZones=spans(snapshot.pairedSpans);
        // Only a genuine one-way balloon with both stem traversals and a
        // fully represented alignment uses physical, spatially streamed rails.
        const coverage=[...route.singleZones,...route.pairedZones].sort((a,b)=>a.lo-b.lo);
        route.separateLoop=route.closed&&route.defaultTerrain==='surface'&&route.singleZones.length>0&&route.pairedZones.length>=2&&
            coverage[0].lo<.01&&Math.abs(coverage.at(-1).hi-length)<.01&&coverage.every((z,i)=>i===0||Math.abs(z.lo-coverage[i-1].hi)<.01);
        // A circuit may start mid-loop. Its end is then the same physical
        // rail as its start; do not extrapolate two new dead-end stubs.
        // A retraced terminal (e.g. Newark Penn) is a real direction change.
        const startT=rawSamplesAt(route,Math.min(5,length*.25)),endT=rawSamplesAt(route,Math.max(0,length-5)),origin=rawSamplesAt(route,0);
        const dx=startT.x-origin.x,dz=startT.z-origin.z,ex=origin.x-endT.x,ez=origin.z-endT.z;
        const reverseTangent=dx*ex+dz*ez<-.7*Math.hypot(dx,dz)*Math.hypot(ex,ez);
        const sameStem=route.separateLoop&&route.pairedZones.some(z=>z.lo<.01)&&route.pairedZones.some(z=>Math.abs(z.hi-length)<.01);
        const retracedTerminal=stops[0].turnback||reverseTangent&&(sameStem||Math.hypot(startT.x-endT.x,startT.z-endT.z)<.25&&!route.separateLoop);
        route.wrapLoop=route.closed&&Math.hypot(samples.at(-1).x-origin.x,samples.at(-1).z-origin.z)<.1&&!retracedTerminal;
        if(route.wrapLoop||route.closed&&stops[0].bufferStop){route.trackStart=0;route.trackEnd=length;}
        route.turnbacks=route.separateLoop?route.pairedZones.flatMap((z,i,a)=>{
            const next=a[i+1];if(!next||Math.abs(z.hi-next.lo)>.01)return [];
            const p=rawSamplesAt(route,z.hi-4),q=rawSamplesAt(route,z.hi),r=rawSamplesAt(route,z.hi+4);
            return (q.x-p.x)*(r.x-q.x)+(q.z-p.z)*(r.z-q.z)<0?[z.hi]:[];
        }):[];
        route.autoGrade = matches.map((m,i) => {
            if(m) return STRUCTURE_HEIGHT[m[3]];
            // Between nearby matched stops, use interpolation of reference
            // anchors. Unmatched extensions keep a category-based fallback.
            let a=i-1,b=i+1;
            while(a>=0&&!matches[a])a--;
            while(b<stops.length&&!matches[b])b++;
            if(a>=0&&b<stops.length&&stops[b].s-stops[a].s<3500){
                const t=(stops[i].s-stops[a].s)/(stops[b].s-stops[a].s);
                return STRUCTURE_HEIGHT[matches[a][3]]*(1-t)+STRUCTURE_HEIGHT[matches[b][3]]*t;
            }
            const near=a>=0&&stops[i].s-stops[a].s<650?a:b<stops.length&&stops[b].s-stops[i].s<650?b:-1;
            return near>=0?STRUCTURE_HEIGHT[matches[near][3]]:fallback;
        });
        route.autoGround=matches.map((m,i)=>{
            if(m)return m[3]==='Subway';
            const nearest=matches.map((v,j)=>v?{v,dist:Math.abs(stops[i].s-stops[j].s)}:null)
                .filter(Boolean).sort((a,b)=>a.dist-b.dist)[0];
            return nearest&&nearest.dist<1800?nearest.v[3]==='Subway':fallback===-8;
        });
        stops.forEach((stop,i)=>{
            const match=matches[i];
            stop.structure=match?match[3]:null;
            stop.structureId=match?match[0]:null;
        });
        // Landmarks preserve express pass-through station geometry without
        // ever adding a dwell, boarding location or navigation target.
        const servedIndices = new Set(stops.map(st=>st.pointIndex)), seen = new Set();
        route.landmarks = (Array.isArray(snapshot.landmarks) ? snapshot.landmarks : [])
            .filter(st => st && typeof st.name === 'string' && Number.isInteger(st.pointIndex) &&
                st.pointIndex > 0 && st.pointIndex < atIndex.length-1 &&
                !servedIndices.has(st.pointIndex) && coord([st.lat,st.lng]) &&
                Math.abs(snapshot.path[st.pointIndex][0]-st.lat)<1e-6 &&
                Math.abs(snapshot.path[st.pointIndex][1]-st.lng)<1e-6)
            .filter(st=>{if(seen.has(st.pointIndex))return false;seen.add(st.pointIndex);return true;})
            .map(st=>({id:st.id,node:st.node??st.id,level:Number.isInteger(st.level)&&Math.abs(st.level)<=3?st.level:0,name:st.name,lat:st.lat,lng:st.lng,s:atIndex[st.pointIndex],
                pointIndex:st.pointIndex,served:false,environment:stationEnvironment(st.environment),platformHeight:['low','high'].includes(st.platformHeight)?st.platformHeight:undefined,terminalLayout: ['through','single','double','triple','mixed','open','advanced'].includes(st.terminalLayout)?st.terminalLayout:undefined}));
        route.visualStations = [...stops.map(st=>({...st,served:true})),...route.landmarks].sort((a,b)=>a.s-b.s);
        // Consecutive physical stations (including passed platforms) with
        // the same explicit environment establish a continuous corridor.
        // Never bridge an Automatic or differently configured station.
        // Coalesce runs so long corridors are inexpensive to sample.
        route.environmentSpans=[];
        for(let i=1;i<route.visualStations.length;i++){
            const a=route.visualStations[i-1],b=route.visualStations[i];
            if(!a.environment||a.environment!==b.environment)continue;
            const last=route.environmentSpans.at(-1);
            if(last?.hi===a.s&&last.environment===a.environment)last.hi=b.s;
            else route.environmentSpans.push({lo:a.s,hi:b.s,environment:a.environment});
        }
        // Grade offsets follow the chosen platform group, not the passenger
        // complex. Keep the station flat, taper to the existing alignment
        // before the next visual station, and preserve terminal extensions.
        route.complexZones=route.visualStations.flatMap((st,i,all)=>{
            if(!st.level&&!st.environment)return [];
            const before=i?st.s-all[i-1].s:Infinity,after=i+1<all.length?all[i+1].s-st.s:Infinity;
            const reach=Math.min(240,before*.48,after*.48);
            return reach>0?[{s:st.s,level:st.level,environment:st.environment,reach,flat:Math.min(88,reach*.55)}]:[];
        });
        route.sceneryZones = [];
        // Anchor broad scenery types to matched public station IDs, not
        // route length, drawing order or station name alone. Distances
        // approaching shorelines are illustrative, not surveyed boundaries.
        const addZone=(kind,a,b,from=0,to=0)=>{
            const lo=Math.min(a.s,b.s)+from,hi=Math.max(a.s,b.s)-to;
            if(hi>lo)route.sceneryZones.push({kind,lo,hi});
        };
        const hNum=st=>/^H\d+$/.test(st.structureId||'')?+st.structureId.slice(1):0;
        const aNum=st=>/^A\d+$/.test(st.structureId||'')?+st.structureId.slice(1):0;
        const referenced=stops.filter(st=>st.structureId);
        for(let i=1;i<referenced.length;i++){
            const a=referenced[i-1],b=referenced[i],ha=hNum(a),hb=hNum(b),aa=aNum(a),ab=aNum(b);
            // Bridge a single unmatched nearby transfer record rather than
            // punching a hole in the middle of a recognized corridor.
            if(b.s-a.s>3500&&stops.some(st=>st.s>a.s&&st.s<b.s))continue;
            if(ha&&hb){
                const min=Math.min(ha,hb),max=Math.max(ha,hb);
                if(min===4&&(max===6||max===12)||min===3&&max===4){
                    const north=min===3, coastA=ha===4?235:north?275:500,
                        coastB=hb===4?235:north?275:500;
                    if(Math.abs(a.s-b.s)>coastA+coastB+250)addZone('water',a,b,coastA,coastB);
                }
                addZone(min>=6?'coastal':min<=3&&max<=3?'open':'coastal',a,b);
            }else if((ha>=1&&ha<=3&&ab===61)||(hb>=1&&hb<=3&&aa===61))addZone('open',a,b);
            if(token==='A'&&aa&&ab){
                const min=Math.min(aa,ab),max=Math.max(aa,ab);
                if(min>=42&&max<=55||min>=24&&max<=34||min>=12&&max<=15)
                    addZone('four',a,b);
                else if(min>=15&&max<=24){
                    // Along Central Park West, the directions generally
                    // occupy separate levels. Keep two tracks on the
                    // visible level, with the local platform on the west.
                    addZone('stacked',a,b);
                }
                else if(min>=9&&max<=12)addZone('heights',a,b);
                else if(min>=59&&max<=65)addZone('elevatedQueens',a,b);
            }
        }
        route.waterZones=route.sceneryZones.filter(z=>z.kind==='water');
        route.heightsZones=route.sceneryZones.filter(z=>z.kind==='heights');
        route.trackSections=buildTrackSections(route);
        route.trackJunctions=(route.separateLoop?[]:route.trackSections.slice(1)).map((b,i)=>{
            const a=route.trackSections[i],at=b.lo;
            return {at,lo:at-Math.min(72,(a.hi-a.lo)*.35),hi:at+Math.min(72,(b.hi-b.lo)*.35),from:a,to:b};
        }).filter(j=>j.hi-j.lo>.01);
        route.network=route.sceneryZones.length&&snapshot.network?.explicitSharing!==true?null:buildSharedNetwork(snapshot.network,project,atIndex,category,new Set(stops.filter(st=>st.bufferStop).map(st=>st.node??st.id)),snapshot.terminalTracks,route.trainLength,[...(route.terminalEnds.start?[stops[0].node]:[]),...(route.terminalEnds.end?[stops.at(-1).node]:[])]);
        // Preserve the source-informed A express/stacked cross-sections
        // rather than overwriting them with inferred two-track geometry,
        // unless the user explicitly requests physical running-track sharing.
        route.useNetwork=!!route.network;
        for(const st of route.visualStations)if(st.terminalLayout==='advanced'||snapshot.network?.advancedNodes?.some(r=>r[0]===st.node)){
            if(!route.network?.advancedStations.has(st.node))throw new Error(st.name+': '+(route.network?.advancedErrors.get(st.node)||'Advanced track assignment could not be fitted to the route.')+' Open Edit to correct the track design.');
            const term=route.network.advancedStations.get(st.node),zone=route.complexZones.find(z=>z.s===st.s);
            if(zone){zone.reach=Math.max(zone.reach,Math.min(...term.plans.map(a=>a.reach)));zone.flat=Math.max(zone.flat,term.half);}
        }
        if(route.useNetwork&&route.separateLoop)route.separateLoop=false;
        route.turnbackStops=stops.filter(st=>st.turnback);
        if(route.useNetwork){
            const actual=new Set(route.network.terminalBuffers.map(b=>b.node));
            for(const st of route.turnbackStops)st.bufferStop=actual.has(st.node??st.id);
        }
        if(route.useNetwork){
            const partial=(st,lane)=>{const term=route.network.partialTerminals.get(st.node??st.id);return term?.stubs.includes(lane)?term:null;};
            route.partialStart=partial(stops[0],route.network.visits[0].lane);
            route.partialEnd=partial(stops.at(-1),route.network.visits.at(-1).lane);
            route.fanStart=route.network.designedEnds.get(stops[0].node)||(route.terminalEnds.start?(route.network.terminalFans.get(stops[0].node)||route.network.openSingleEnds.get(stops[0].node)):null);
            route.fanEnd=route.network.designedEnds.get(stops.at(-1).node)||(route.terminalEnds.end?(route.network.terminalFans.get(stops.at(-1).node)||route.network.openSingleEnds.get(stops.at(-1).node)):null);
            if(route.fanStart)route.trackStart=-route.fanStart.extension;
            if(route.fanEnd)route.trackEnd=length+route.fanEnd.extension;
            if(!route.closed)extendNetwork(route);
            if(route.partialStart)route.trackStart=-route.partialStart.extension;
            if(route.partialEnd)route.trackEnd=length+route.partialEnd.extension;
            const mixed=(st,lane)=>{
                const term=route.network.mixedStations.get(st.node);
                return term?.endingLanes.includes(lane)?term:null;
            };
            route.mixedStart=mixed(stops[0],route.network.visits[0].lane);
            route.mixedEnd=mixed(stops.at(-1),route.network.visits.at(-1).lane);
            if(route.mixedStart)route.trackStart=-route.mixedStart.extensions.get(route.mixedStart.primary).length;
            if(route.mixedEnd)route.trackEnd=length+route.mixedEnd.extensions.get(route.mixedEnd.primary).length;
            const advanced=(st,v,side)=>{
                const term=route.network.advancedStations.get(st.node),a=v.lane.designApproaches?.[side];
                if(!term||!a?.advanced)return null;
                return {term,track:a.track,extension:term.ends.get(a.track+':'+(-a.sign))};
            };
            route.advancedStart=advanced(stops[0],route.network.visits[0],0);
            route.advancedEnd=advanced(stops.at(-1),route.network.visits.at(-1),1);
            if(route.advancedStart){route.trackStart=-route.advancedStart.extension.length;route.network.before=[];}
            if(route.advancedEnd){route.trackEnd=length+route.advancedEnd.extension.length;route.network.after=[];}


        }
        // Plan differently configured interstations after physical group
        // geometry is known, but before checking platform clearance.
        buildEnvironmentTransitions(route,snapshot.terrainTransitions,snapshot.path,atIndex);
        if(route.useNetwork&&PLATFORM_HALF[route.category]){route.platformExtent=Math.max(route.platformHalf,...Array.from(route.network.designs.values(),d=>(d.requested.length||0)/2),
            ...Array.from(route.network.terminals.values(),t=>t.length),...Array.from(route.network.mixedStations.values(),t=>t.half),...Array.from(route.network.advancedStations.values(),t=>t.half),
            ...Array.from(route.network.stationLengths.values(),l=>(l+8)/2));route.platformPlans=planNetworkPlatforms(route);}
        if(!route.useNetwork)route.stationCurves=planFallbackStationCurves(route);
        route.terminalLayouts=new Map();
        for(const st of route.visualStations){
            const node=st.node,requested=route.network?.complexNodes.get(node)?.terminalLayout||st.terminalLayout||'auto';
            if(requested==='auto')continue;
            const term=route.network?.terminals.get(node),partial=route.network?.partialTerminals.get(node);
            const endpoint=st.s===0&&route.terminalEnds.start||st.s===route.total&&route.terminalEnds.end;
            const actual=!route.useNetwork?'auto':route.network.advancedStations.has(node)?'advanced':route.network.mixedStations.has(node)||partial?'mixed':term?term.count===3?'triple':term.count===2?'double':'single':route.network.terminalFans.has(node)?'double':
                endpoint?(trackGeometryAt(route,st.s).layout==='single'?'single':'double'):requested==='open'?'open':'through';
            route.terminalLayouts.set(node,{requested,actual});
        }
        planStopMarkers(route);
        route.terminalReturn=terminalReturnPlan(route);
        route.points=stops.map(st=>{const p=samplesAt(route,st.s);return [p.x,p.z];});
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        samples.forEach(p => { minX = Math.min(minX, p.x); minZ = Math.min(minZ, p.z);
            maxX = Math.max(maxX, p.x); maxZ = Math.max(maxZ, p.z); });
        route.bounds = {minX, maxX, minZ, maxZ};
        return route;
    }

    function rawSamplesAt(route, s) {
        const a = route.samples, last = a.length - 1;
        let lo = 0, hi = last;
        if (s <= a[0].s) hi = 1;
        else if (s >= a[last].s) lo = last - 1;
        else while (hi - lo > 1) {
            const m = (lo + hi) >> 1;
            if (a[m].s <= s) lo = m;
            else hi = m;
        }
        const p = a[lo], q = a[hi], t = (s - p.s) / (q.s - p.s);
        return {x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t};
    }

    function planFallbackStationCurves(route){
        if(route.closed||route.separateLoop)return [];
        const radius=INFERRED_RADIUS[route.category]||45,half=route.platformHalf,stations=route.visualStations;
        const curves=[];
        for(let i=0;i<stations.length;i++){
            const st=stations[i],at=st.s,centre=rawSamplesAt(route,at);
            const room=[Math.min(half+180,(at-(stations[i-1]?.s??0))*.46),
                Math.min(half+180,((stations[i+1]?.s??route.total)-at)*.46)];
            const a=rawSamplesAt(route,at-room[0]),b=rawSamplesAt(route,at+room[1]),[fx,fz]=unit(b.x-a.x,b.z-a.z);
            const flat=Math.min(half,...room.filter(r=>r>0).map(r=>r*.58));
            if(!Number.isFinite(flat)||flat<16||Math.hypot(fx,fz)<.5)continue;
            const arms=[];let valid=true;
            for(const side of [0,1]){
                const reach=room[side],sign=side?1:-1;
                if(!reach)continue;
                if(reach<flat+12){valid=false;break;}
                const endAt=at+sign*reach,end=rawSamplesAt(route,endAt),
                    a=rawSamplesAt(route,endAt-1.5),b=rawSamplesAt(route,endAt+1.5),[ex,ez]=unit(b.x-a.x,b.z-a.z);
                const start={x:centre.x+sign*fx*flat,z:centre.z+sign*fz*flat},
                    curve=transitionCurve(start,end,sign*fx,sign*fz,sign*ex,sign*ez,reach-flat);
                if(!curveFits(curve,radius)){valid=false;break;}
                arms.push({sign,reach,curve});
            }
            if(valid&&arms.length)curves.push({at,centre,fx,fz,flat,lo:at-room[0],hi:at+room[1],arms});
        }
        return curves;
    }
    function fallbackPosition(route,s){
        const zones=route.stationCurves;
        if(zones?.length){
            const end=s<0&&zones[0].at===0?zones[0]:s>route.total&&zones.at(-1).at===route.total?zones.at(-1):null;
            if(end)return {x:end.centre.x+end.fx*(s-end.at),z:end.centre.z+end.fz*(s-end.at)};
            let lo=0,hi=zones.length;
            while(lo<hi){const m=(lo+hi)>>1;if(zones[m].hi<s)lo=m+1;else hi=m;}
            const z=zones[lo];
            if(z&&s>=z.lo){
                const d=s-z.at;
                if(Math.abs(d)<=z.flat)return {x:z.centre.x+z.fx*d,z:z.centre.z+z.fz*d};
                const arm=z.arms.find(a=>a.sign===Math.sign(d));
                if(arm)return curvePoint(arm.curve,clamp((Math.abs(d)-z.flat)/(arm.reach-z.flat),0,1));
            }
        }
        return rawSamplesAt(route,s);
    }
    // Offset each actual traversal onto its own right-hand rail. The
    // paired stem is 4 m centre-to-centre; each rail follows its own route
    // around the loop, so neither tapers toward or crosses the other.
    function samplesAt(route,s){
        const wrap=d=>route.wrapLoop&&(d<0||d>route.total)?((d%route.total)+route.total)%route.total:d;
        if(route.useNetwork){const q=networkPoseAt(route,s);return {x:q.x,z:q.z};}
        const at=clamp(wrap(s),0,route.total),p=fallbackPosition(route,wrap(s));
        if(!route.separateLoop)return p;
        let weight=0;
        for(const z of route.pairedZones){
            const dist=a=>Math.max(0,z.lo-a,a-z.hi);
            const distance=route.wrapLoop?Math.min(dist(at),dist(at-route.total),dist(at+route.total)):dist(at);
            weight=Math.max(weight,1-smooth(distance/90));
        }
        for(const turn of route.turnbacks)weight*=smooth(Math.abs(at-turn)/14);
        if(weight<=0)return p;
        const a=rawSamplesAt(route,wrap(s-2)),b=rawSamplesAt(route,wrap(s+2));
        const dx=b.x-a.x,dz=b.z-a.z,n=Math.hypot(dx,dz);
        return n>.001?{x:p.x-dz/n*2*weight,z:p.z+dx/n*2*weight}:p;
    }

    function upperDistance(d,s) {
        let lo = 0, hi = d.length;
        while (lo < hi) {
            const m = (lo + hi) >> 1;
            if (d[m] <= s) lo = m + 1;
            else hi = m;
        }
        return lo;
    }
    const upperStop=(route,s)=>upperDistance(route.stopD,s);
    const upperTarget=(route,s)=>upperDistance(route.stopTargets||route.stopD,s);

    function nearStop(route, s, radius) {
        const d = route.stopD, i = upperStop(route, s);
        const targets=route.stopTargets||d,j=upperDistance(targets,s);
        return (i < d.length && Math.abs(d[i] - s) < radius) ||
            (i > 0 && Math.abs(d[i-1] - s) < radius) ||
            (j < targets.length && Math.abs(targets[j]-s)<radius) ||
            (j > 0 && Math.abs(targets[j-1]-s)<radius);
    }

    function baseElevation(route, s) {
        if (route.terrain !== 'auto') return {tunnel: -8, elevated: 9, surface: 0, open_cut: -4.5}[route.terrain] ?? -8;
        const d = route.stopD, y = route.autoGrade, i = upperStop(route, s);
        if (i === 0) return y[0];
        if (i === d.length) return y.at(-1);
        const length = d[i] - d[i-1], buffer = Math.min(90, length * .20);
        const base = y[i-1] + (y[i] - y[i-1]) * smooth((s - d[i-1] - buffer) / (length - 2 * buffer));
        const water=route.waterZones.find(z=>s>=z.lo-180&&s<=z.hi+180);
        let y0=base;
        if(water){
            const weight=smooth((s-water.lo+180)/300)*smooth((water.hi-s+180)/300);
            y0+=Math.max(0,4.8-base)*weight;
        }
        const lower=route.heightsZones.find(z=>s>=z.lo&&s<=z.hi);
        if(lower)y0-=6.4*smooth((s-lower.lo-105)/235)*smooth((lower.hi-s-105)/235);
        return y0;
    }

    function buildEnvironmentTransitions(route,authored,path,atIndex){
        const items=Terrain.validList(authored)?authored:[],byKey=new Map(items.map(t=>[Terrain.key(t.from,t.to),t])),visits=route.visualStations,counts=new Map();
        for(let i=1;i<visits.length;i++){
            const k=Terrain.key(visits[i-1].id,visits[i].id);counts.set(k,(counts.get(k)||0)+1);
        }
        const clearance=st=>{
            const node=st.node??st.id,net=route.network,group=net?.complexNodes.get(node);
            return Terrain.guard(route.platformHalf,Math.max(route.trainLength,net?.stationLengths.get(node)||0),group?.design?.length);
        };
        route.environmentTransitions=[];
        const symmetric=Terrain.distances(path,true);
        for(let i=1;i<visits.length;i++){
            const a=visits[i-1],b=visits[i];if(!a.environment||!b.environment||a.environment===b.environment||a.s>=b.s)continue;
            const k=Terrain.key(a.id,b.id),saved=counts.get(k)===1?byKey.get(k):null;
            const config=Terrain.oriented(saved,a.id,b.id);
            const requested=Terrain.metricPosition(a.pointIndex,b.pointIndex,config.position,symmetric,atIndex);
            config.position=(requested-a.s)/(b.s-a.s)*100;
            const plan=Terrain.plan(a.s,b.s,a.environment,b.environment,STATION_ENV[a.environment]+a.level*7,STATION_ENV[b.environment]+b.level*7,clearance(a),clearance(b),config);
            if(plan)route.environmentTransitions.push({...plan,fromId:a.id,toId:b.id,custom:!!saved});
        }
    }
    function environmentTransitionAt(route,at){
        if(route.terrain!=='auto')return undefined;
        const list=route.environmentTransitions||[];let lo=0,hi=list.length;
        while(lo<hi){const m=(lo+hi)>>1;if(list[m].hi<at)lo=m+1;else hi=m;}
        const t=list[lo];return t&&t.lo<=at?t:undefined;
    }
    function daylightAt(route,s){
        const t=environmentTransitionAt(route,clamp(s,0,route.total));
        return t?Terrain.daylight(t,s):undefined;
    }
    function corridorEnvironment(route,at){
        if(route.terrain!=='auto')return undefined;
        const spans=route.environmentSpans||[];
        let lo=0,hi=spans.length;
        while(lo<hi){const m=(lo+hi)>>1;if(spans[m].hi<at)lo=m+1;else hi=m;}
        const span=spans[lo];
        return span&&span.lo<=at?span.environment:undefined;
    }

    function elevation(route,s){
        const at=clamp(s,0,route.total),transition=environmentTransitionAt(route,at),corridor=corridorEnvironment(route,at);
        // Both endpoints are already authored terrain. A single continuous
        // ramp replaces the two fading station islands and includes their
        // level offsets; never fall back to the inferred baseline between.
        if(transition)return Terrain.grade(transition,at);
        const base=corridor?STATION_ENV[corridor]:baseElevation(route,s);
        let grade=base;
        for(const z of route.complexZones||[]){
            const d=Math.abs(at-z.s);
            if(d<z.reach){const w=1-smooth((d-z.flat)/(z.reach-z.flat));
                // A continuous corridor already supplies the environment
                // elevation. Relative platform levels remain independent.
                grade+=(z.level*7+(!corridor&&route.terrain==='auto'&&z.environment?STATION_ENV[z.environment]-base:0))*w;}
        }
        return grade;
    }

    // Open cuts remain outside even when the track lies below street level.
    // Roof/sky classification is independent of elevation.
    function environmentAt(route,s){
        if(route.terrain!=='auto')return undefined;
        const at=clamp(s,0,route.total);
        const transition=environmentTransitionAt(route,at);
        if(transition)return Terrain.kind(transition,at);
        return corridorEnvironment(route,at)||
            route.complexZones?.find(z=>z.environment&&Math.abs(at-z.s)<=z.flat+(z.reach-z.flat)*.5)?.environment;
    }
    function isUnderground(route,s){
        if(route.terrain!=='auto')return route.terrain==='tunnel';
        const environment=environmentAt(route,s);if(environment)return environment==='underground';
        if(elevation(route,s)>=-2.3)return false;
        const i=upperStop(route,s),d=route.stopD;
        if(i===0)return route.autoGround[0];
        if(i===d.length)return route.autoGround.at(-1);
        return route.autoGround[s-d[i-1]<=d[i]-s?i-1:i];
    }
    function surfaceMode(route,s) {
        if(route.terrain!=='auto')return route.terrain==='surface'||route.terrain==='open_cut';
        if(s===undefined)return route.defaultTerrain==='surface';
        const y=elevation(route,s);return !isUnderground(route,s)&&y<4.1;
    }
    function sceneStationAt(route,s,radius=88){
        const a=route.visualStations;
        let lo=0,hi=a.length;
        while(lo<hi){const m=(lo+hi)>>1;if(a[m].s<s)lo=m+1;else hi=m;}
        const next=a[lo],prev=a[lo-1];
        const st=!next?prev:!prev?next:next.s-s<s-prev.s?next:prev;
        return st&&Math.abs(s-st.s)<radius?st:null;
    }
    // A continuous visual cross-section schedule. Physical track topology
    // is not in the save format; these are corridor-informed representations.
    function buildTrackSections(route){
        const bands=[];
        const add=(layout,lo,hi,priority)=>{if(hi>lo)bands.push({layout,lo:Math.max(-144,lo),hi:Math.min(route.total+160,hi),priority});};
        for(const z of route.sceneryZones){
            if(z.kind==='four')add('four',z.lo-152,z.hi+152,3);
            if(z.kind==='stacked')add('stacked',z.lo,z.hi,1);
            if(z.kind==='elevatedQueens')add('three',z.lo-152,z.hi+152,3);
            if(z.kind==='heights')add('lower-express',z.lo,z.hi,1);
        }
        for(const st of route.stops){
            if(route.sceneryZones.some(z=>z.kind==='stacked'&&(Math.abs(st.s-z.lo)<1||Math.abs(st.s-z.hi)<1)))
                add('four',st.s-152,st.s+152,4);
            if(route.heightsZones.some(z=>Math.abs(st.s-z.lo)<1||Math.abs(st.s-z.hi)<1))
                add(st.structureId==='A09'?'outside-express':'four',st.s-152,st.s+152,5);
        }
        for(const z of route.singleZones)add('single',z.lo<.01?-144:z.lo,Math.abs(z.hi-route.total)<.01?route.total+160:z.hi,10);
        const breaks=[...new Set([-144,route.total+160,...bands.flatMap(z=>[z.lo,z.hi])])].sort((a,b)=>a-b),sections=[];
        for(let i=1;i<breaks.length;i++){
            const lo=breaks[i-1],hi=breaks[i],mid=(lo+hi)/2;
            const winner=bands.filter(z=>z.lo<=mid&&z.hi>=mid).sort((a,b)=>b.priority-a.priority)[0];
            const layout=winner?.layout||'double',last=sections.at(-1);
            if(last&&last.layout===layout)last.hi=hi;
            else sections.push({lo,hi,layout});
        }
        sections.forEach(z=>{z.north=samplesAt(route,z.hi-1).z<samplesAt(route,z.lo+1).z;});
        return sections;
    }
    function sectionAt(route,s){
        if(route.terrain!=='auto'&&route.terrain!=='open_cut'){
            // Authored one-way geometry still applies under a scenery override.
            const at=clamp(s,0,route.total),single=route.singleZones.some(z=>at>=z.lo&&at<=z.hi);
            return {layout:single?'single':'double',north:false};
        }
        return route.trackSections.find(z=>s>=z.lo&&s<z.hi)||route.trackSections[s<0?0:route.trackSections.length-1];
    }
    function sectionRails(section){
        const rail=(id,x,y=0)=>({id,x,y});
        const main=rail('main',0),other=rail('other',-Standard.trackSpacing);
        switch(section.layout){
            case 'single': return [main];
            case 'four': return [rail('localLeft',-11.5),other,main,rail('localRight',7.5)];
            case 'three': return [rail('localLeft',-8),other,main];
            case 'stacked': return section.north?[main,other]:[main,rail('localRight',4)];
            // The local pair rises away from the player's lower express level.
            // Its invisible endpoints preserve continuity at the flying junction.
            case 'lower-express': return [other,main,rail('localLeft',-4,6.4),rail('localRight',0,6.4)];
            case 'outside-express': return [rail('other',-19),rail('localLeft',-11.5),rail('localRight',-7.5),main];
            default:return [other,main];
        }
    }
    function nearestRail(rails,point){
        return rails.reduce((best,r)=>!best||Math.hypot(r.x-point.x,r.y-point.y)<Math.hypot(best.x-point.x,best.y-point.y)?r:best,null);
    }
    function partialTerminalAt(route,s,v){
        const lane=v.lane,net=route.network,scale=lane.length/(v.hi-v.lo);
        for(const side of [0,1]){
            const term=net.partialTerminals.get(side?lane.to:lane.from);
            if(!term)continue;
            const distance=(side?v.hi-s:s-v.lo)*scale;
            if(lane.edge===term.two&&distance>=-1e-5&&distance<=term.reach+1||
               lane.edge===term.four&&distance<0)return {term,distance:Math.abs(distance)};
        }
        return null;
    }
    function partialTerminalGeometry(route,s,v){
        const info=partialTerminalAt(route,s,v);if(!info)return null;
        const {term,distance}=info,p=networkPoseAt(route,s),
            through=route.network.edges[term.two].lanes,
            all=distance<=term.extension+.001?[...through,...term.stubs]:through;
        const rails=all.map(l=>{
            const isStub=l.edge===term.four;
            const at=l.to===term.node?(l.length+(isStub?distance:-distance)):(isStub?-distance:distance),
                q=lanePose(l,at);
            return {id:l.id,x:(q.x-p.x)*p.rx+(q.z-p.z)*p.rz,y:0};
        }).sort((a,b)=>a.x-b.x);
        return {layout:rails.length===4?'four':'double',rails,transition:distance>term.extension&&distance<term.reach};
    }
    function trackGeometryAt(route,s){
        if(route.useNetwork){
            const d=route.wrapLoop?((s%route.total)+route.total)%route.total:s,v=networkVisit(route,d),lane=v.lane;
            const at=(d-v.lo)/(v.hi-v.lo)*lane.length;
            for(const side of [0,1]){
                const term=route.network.advancedStations.get(side?lane.to:lane.from),distance=side?lane.length-at:at;
                if(!term||Math.abs(distance)>term.half+.001)continue;
                const p=networkPoseAt(route,d),along=(p.x-term.origin.x)*term.dx+(p.z-term.origin.z)*term.dz;
                const rails=term.tracks.map((x,i)=>{const q={x:term.origin.x-term.dz*x+term.dx*along,z:term.origin.z+term.dx*x+term.dz*along};return {id:'advanced:'+term.node+':'+(i+1),track:i+1,x:(q.x-p.x)*p.rx+(q.z-p.z)*p.rz,y:0};}).sort((a,b)=>a.x-b.x);
                return {layout:'advanced',rails,transition:false,advanced:true};
            }
            const partial=partialTerminalGeometry(route,d,v);if(partial)return partial;
            for(const side of [0,1]){
                const term=route.network.mixedStations.get(side?lane.to:lane.from);
                const distance=side?lane.length-at:at;
                if(!term||Math.abs(distance)>term.half+.001)continue;
                const p=networkPoseAt(route,d),along=(p.x-term.origin.x)*term.dx+(p.z-term.origin.z)*term.dz;
                const rails=term.tracks.map((x,i)=>{
                    const q={x:term.origin.x-term.dz*x+term.dx*along,z:term.origin.z+term.dx*x+term.dz*along};
                    return {id:'mixed:'+term.node+':'+i,x:(q.x-p.x)*p.rx+(q.z-p.z)*p.rz,y:0};
                }).sort((a,b)=>a.x-b.x);
                return {layout:rails.length===3?'three':'four',rails,transition:false,mixed:true};
            }

            // A station fan's section belongs to the physical station, not
            // to the selected edge's track count. Sample actual owned lanes
            // on both sides until the shared straight throat ends.
            for(const side of [0,1]){
                const throat=route.network.stationThroats.get(side?lane.to:lane.from);
                const distance=side?lane.length-at:at;
                if(!throat||distance>throat.length+.0001||distance<-.0001)continue;
                const arm=throat.sides[throat.signs.get(lane.edge)===1?1:0];
                if(!arm)continue;
                const p=networkPoseAt(route,d),rails=arm.map(({lane:l,side:k})=>{
                    const q=lanePose(l,k?l.length-distance:distance);
                    return {id:l.id,x:(q.x-p.x)*p.rx+(q.z-p.z)*p.rz,y:0};
                }).sort((a,b)=>a.x-b.x);
                return {layout:'four',rails,transition:false};
            }
            const lead=lane.leads[0]&&at<=lane.leads[0].length?lane.leads[0]:
                lane.leads[1]&&lane.length-at<=lane.leads[1].length?lane.leads[1]:null;
            const paired=lane.pairedApproaches.some((a,side)=>a&&(side?lane.length-at:at)<=a.length);
            const terminal=lane.terminalApproaches.some((a,side)=>a&&(side?lane.length-at:at)<=a.length+.0001);
            const term=lane.terminalApproaches.find((a,side)=>a?.count===3&&(side?lane.length-at:at)<=a.length+.0001);
            if(term){
                const p=networkPoseAt(route,d),rails=[lane,...lane.berthVariants.get(term.node)].map(l=>{const q=lanePose(l,at);return {id:l.id,x:(q.x-p.x)*p.rx+(q.z-p.z)*p.rz,y:0};}).sort((a,b)=>a.x-b.x);
                return {layout:'three',rails,transition:false,terminal:true};
            }
            const edge=route.network.edges[lane.edge];
            if(edge.advanced||edge.four||edge.lanes.length===2&&edge.lanes.some(l=>l.designApproaches?.some(Boolean))){
                // Project physical lane positions into the travelling train's
                // local cross-section. Nominal offsets are wrong where a
                // turnout, curve or approach changes the lane geometry.
                const p=networkPoseAt(route,d),fraction=(d-v.lo)/(v.hi-v.lo);
                const rails=edge.lanes.map(l=>{
                    const q=lanePose(l,l.length*(l.dir===lane.dir?fraction:1-fraction));
                    return {id:l.id,x:(q.x-p.x)*p.rx+(q.z-p.z)*p.rz,y:0};
                }).sort((a,b)=>a.x-b.x);
                if(edge.advanced){
                    const unique=rails.filter((r,i)=>!i||Math.abs(r.x-rails[i-1].x)>.12);
                    return {layout:unique.length===1?'single':unique.length===2?'double':unique.length===3?'three':unique.length===4?'four':'advanced',rails:unique,transition:true};
                }
                return {layout:rails.length===4?'four':'double',rails,transition:false};
            }
            const layout=!terminal&&(paired||route.network.edges[(lead?.owner||lane).edge].lanes.length===2)?'double':'single';
            return {layout,rails:sectionRails({layout}),transition:false};
        }
        const section=sectionAt(route,s);
        if(route.separateLoop)return {layout:section.layout,rails:sectionRails(section),transition:false};
        const keepLayout=route.terrain==='auto'||route.terrain==='open_cut';
        const j=route.trackJunctions.find(j=>s>=j.lo&&s<=j.hi&&
            (keepLayout||j.from.layout==='single'||j.to.layout==='single'));
        if(!j){
            const rails=sectionRails(section).filter(r=>r.y<5.5);
            return {layout:section.layout,rails,transition:false};
        }
        const a=sectionRails(keepLayout?j.from:{...j.from,layout:j.from.layout==='single'?'single':'double'}),
            b=sectionRails(keepLayout?j.to:{...j.to,layout:j.to.layout==='single'?'single':'double'}),t=smooth((s-j.lo)/(j.hi-j.lo));
        const ids=[...new Set([...a,...b].map(r=>r.id))],rails=[];
        for(const id of ids){
            const from=a.find(r=>r.id===id),to=b.find(r=>r.id===id),
                left=from||nearestRail(a,to),right=to||nearestRail(b,from);
            rails.push({id,x:left.x+(right.x-left.x)*t,y:left.y+(right.y-left.y)*t});
        }
        // Keep the upper tracks out of the completed lower tunnel; a junction
        // samples the graded approach before the tracks disappear overhead.
        return {layout:section.layout,rails,transition:true};
    }
    // Platform safety is based on actual neighbouring rail centre lines,
    // not simply the number of tracks belonging to the selected edge.
    // Clearance queries use segments, not the midpoint of a rail piece.
    // Include neighbouring branches from both travel directions; ignore
    // genuinely grade-separated tracks.
    function networkClearWorld(route,px,pz,grade,radius){
        const net=route.network,size=net.cellSize,ix=Math.floor(px/size),iz=Math.floor(pz/size);
        for(let i=ix-1;i<=ix+1;i++)for(let j=iz-1;j<=iz+1;j++){
            const cell=net.cells.get(i+','+j);if(!cell)continue;
            for(const q of cell.pieces){
                if(Math.abs(q.x-px)>radius+4||Math.abs(q.z-pz)>radius+4)continue;
                const dx=q.bx-q.ax,dz=q.bz-q.az,t=clamp(((px-q.ax)*dx+(pz-q.az)*dz)/(dx*dx+dz*dz||1),0,1);
                if(Math.hypot(px-q.ax-dx*t,pz-q.az-dz*t)<radius&&
                    Math.abs(networkGrade(route,q.lane,q.lo+(q.hi-q.lo)*t)-grade)<4.5)return false;
            }
        }
        return true;
    }
    // Test the entire swept wall/slab against the physical train envelope,
    // including other services and grade-separated approaches. A centre
    // sample alone misses oblique intersections and roofs over lower roads.
    function structureClear(route,bottom,top,radius=1.52){
        const poly=bottom.map(p=>[p[0],p[2]]),xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]),
            x0=Math.min(...xs)-radius,x1=Math.max(...xs)+radius,z0=Math.min(...zs)-radius,z1=Math.max(...zs)+radius,
            y0=Math.min(...bottom.map(p=>p[1])),y1=Math.max(...top.map(p=>p[1]));
        // Fallback scenes do not have a physical network of branching
        // tracks. Their local corridor already follows the selected route.
        if(!route.useNetwork)return true;
        const net=route.network,size=net.cellSize;
        const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
        const distance=(p,a,b)=>{const x=b[0]-a[0],z=b[1]-a[1],t=clamp(((p[0]-a[0])*x+(p[1]-a[1])*z)/(x*x+z*z||1),0,1);
            return (p[0]-a[0]-x*t)**2+(p[1]-a[1]-z*t)**2;};
        const inside=p=>{
            let yes=false;
            for(let i=0,j=poly.length-1;i<poly.length;j=i++){
                const a=poly[i],b=poly[j];
                if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;
            }return yes;
        };
        const intersects=(a,b,c,d)=>{
            if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.min(a[0],b[0])>Math.max(c[0],d[0])||
                Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.min(a[1],b[1])>Math.max(c[1],d[1]))return false;
            return cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0;
        };
        const r2=radius*radius;
        for(let i=Math.floor((x0-5)/size);i<=Math.floor((x1+5)/size);i++)for(let j=Math.floor((z0-5)/size);j<=Math.floor((z1+5)/size);j++){
            const cell=net.cells.get(i+','+j);if(!cell)continue;
            for(const q of cell.pieces){
                if(Math.max(q.ax,q.bx)<x0||Math.min(q.ax,q.bx)>x1||Math.max(q.az,q.bz)<z0||Math.min(q.az,q.bz)>z1)continue;
                const a=[q.ax,q.az],b=[q.bx,q.bz];
                if(!inside(a)&&!inside(b)&&!poly.some((c,k)=>{
                    const d=poly[(k+1)%poly.length];
                    return intersects(a,b,c,d)||distance(a,c,d)<r2||distance(b,c,d)<r2||distance(c,a,b)<r2||distance(d,a,b)<r2;
                }))continue;
                const grades=[q.lo,(q.lo+q.hi)/2,q.hi].map(at=>networkGrade(route,q.lane,at));
                // Track bed and normal high tunnel roofs remain legal.
                if(y1>Math.min(...grades)+.10&&y0<Math.max(...grades)+3.75)return false;
            }
        }
        return true;
    }
    function platformClear(route,s,x,radius=3.15){
        if(!Number.isFinite(x))return false;
        const p=networkPoseAt(route,s);
        return networkClearWorld(route,p.x+p.rx*x,p.z+p.rz*x,elevation(route,s),radius);
    }
    // Keep the same physical gap or outside track throughout a station,
    // including across edges. The plan's reference x is a stable fixture
    // identifier, not the centre coordinate on every cross-section.
    function platformOffsetAt(route,s,plan){
        if(!plan.railSide)return plan.x;
        const geo=trackGeometryAt(route,s),rails=geo.rails;
        if(!(['double','four'].includes(geo.layout)||geo.terminal||geo.mixed||geo.advanced)||rails.length<=plan.railIndex)return NaN;
        const i=plan.railIndex;
        if(plan.railSide==='island'){
            if(!rails[i+1]||rails[i+1].x-rails[i].x<6.3)return NaN;
            return (rails[i].x+rails[i+1].x)/2;
        }
        return rails[i].x+(plan.railSide==='left'?-4.12:4.12);
    }
    function planNetworkPlatforms(route){
        const plans=new Map(),defaultExtent=route.platformHalf;
        route.trackLabels=new Map();route.platformConstraints=new Map();
        for(const st of route.visualStations){
            const design=route.network.designs.get(st.node??st.id),d=design?.requested;
            const extent=Math.max(d?.length?d.length/2:defaultExtent,((route.network.stationLengths.get(st.node??st.id)||route.trainLength)+6)/2);
            const layout=trackGeometryAt(route,st.s).layout;
            // A light-rail platform need not extend 176 m like a subway.
            // Try the normal platform side first, then an alternate or a
            // shortened platform that never extends across a branch.
            const geo=trackGeometryAt(route,st.s);
            const lane=networkVisit(route,st.s).lane,served=route.network.stationServices.get(st.node??st.id);
            if(design?.placed&&d.labels.length===2){
                const [fx,fz]=design.axis,physical=route.network.edges[lane.edge].lanes;
                if(physical.length===2){
                    const ordered=physical.map(l=>{const p=lanePose(l,l.to===(st.node??st.id)?l.length:0);return {l,x:-fz*p.x+fx*p.z};}).sort((a,b)=>a.x-b.x);
                    const index=ordered.findIndex(p=>p.l===lane);
                    if(index>=0)route.trackLabels.set(st.s,d.labels[index]);
                }
            }
            const advanced=route.network.advancedStations.get(st.node??st.id);
            if(advanced){
                const selected=geo.rails.find(r=>Math.abs(r.x)<.12),forward=networkPoseAt(route,st.s),same=forward.fx*advanced.dx+forward.fz*advanced.dz>=0,
                    rails=geo.rails,candidates=[],ranges=[];
                if(selected)route.trackLabels.set(st.s,d.labels[selected.track-1]||String(selected.track));
                for(const physical of advanced.gaps){
                    const gap=same?physical:rails.length-physical;
                    if(gap===0)candidates.push({x:rails[0].x-4.12,railSide:'left',railIndex:0});
                    else if(gap===rails.length)candidates.push({x:rails.at(-1).x+4.12,railSide:'right',railIndex:rails.length-1});
                    else candidates.push({x:(rails[gap-1].x+rails[gap].x)/2,railSide:'island',railIndex:gap-1});
                }
                for(const candidate of candidates){
                    const ok=at=>at>=route.trackStart+.2&&at<=route.trackEnd-.2&&trackGeometryAt(route,at).advanced&&platformClear(route,at,platformOffsetAt(route,at,candidate));
                    if(!ok(st.s))continue;
                    let lo=st.s,hi=st.s;while(lo-2>=st.s-advanced.half&&ok(lo-2))lo-=2;while(hi+2<=st.s+advanced.half&&ok(hi+2))hi+=2;
                    if(hi-lo>=16)ranges.push({...candidate,lo,hi});
                }
                plans.set(st.s,ranges);
                const adjacent=ranges.filter(p=>Math.abs(p.x)>=2.4&&Math.abs(p.x)<=5.1),longest=Math.max(0,...adjacent.map(p=>p.hi-p.lo));
                design.actualPlatform=ranges.some(p=>p.railSide==='island')?'island':ranges.length?'side':'none';design.actualLength=Math.max(0,...ranges.map(p=>p.hi-p.lo));
                if(st.served&&longest<Math.max(route.trainLength,route.network.stationLengths.get(st.node)||0)-4)route.platformConstraints.set(st.s,{length:longest,shift:0,requested:2*advanced.half});
                continue;
            }
            const throat=route.network.stationThroats.get(st.node??st.id);
            const stationEdge=throat?.reference??route.network.partialTerminals.get(st.node??st.id)?.four??lane.edge;
            const expressServed=served?route.network.edges[stationEdge].lanes.some(l=>l.slot===1&&l.services.some(id=>served.includes(id))):st.served;
            let candidates=layout==='four'&&geo.rails.length===4?
                (expressServed?geo.rails.slice(1).map((r,i)=>({x:(r.x+geo.rails[i].x)/2,railSide:'island',railIndex:i})).filter(p=>geo.rails[p.railIndex+1].x-geo.rails[p.railIndex].x>6.3):
                    [ {x:geo.rails[0].x-4.12,railSide:'left',railIndex:0},{x:geo.rails[3].x+4.12,railSide:'right',railIndex:3} ]):
                (layout==='double'?[4.12,-8.12]:[4.12,-4.12]).map(x=>({x}));
            if(d?.platform==='island'&&['double','four'].includes(layout)){
                candidates=geo.rails.slice(1).map((r,i)=>({x:(r.x+geo.rails[i].x)/2,railSide:'island',railIndex:i})).filter(p=>geo.rails[p.railIndex+1].x-geo.rails[p.railIndex].x>6.3);
            }else if(d?.platform==='side'&&['double','four'].includes(layout)){
                candidates=[{x:geo.rails[0].x-4.12,railSide:'left',railIndex:0},{x:geo.rails.at(-1).x+4.12,railSide:'right',railIndex:geo.rails.length-1}];
            }
            // A clearance-constrained design may fall back to existing
            // platform candidates; keep the actual result visible to the UI.
            if(!candidates.length)candidates=(layout==='double'?[4.12,-8.12]:[4.12,-4.12]).map(x=>({x}));
            const ranges=[];
            const mixed=route.network.mixedStations.get(st.node??st.id);
            if(mixed){
                const rails=geo.rails,ordered=rails.map((r,i)=>({r,i}));
                // Two island platforms serve all three/four rail centers.
                // Explicit side platforms add the middle island where
                // necessary so the inner through pair still has a deck.
                const gaps=ordered.slice(0,-1).filter(({i})=>rails[i+1].x-rails[i].x>=6.3);
                const islands=gaps.filter(({i})=>rails.length!==4||i!==1).map(({r,i})=>({x:(r.x+rails[i+1].x)/2,railSide:'island',railIndex:i}));
                const selected=d?.platform==='side'?
                    [{x:rails[0].x-4.12,railSide:'left',railIndex:0},
                    {x:rails.at(-1).x+4.12,railSide:'right',railIndex:rails.length-1},
                    ...gaps.filter(({i})=>i===1||rails.length===3).map(({r,i})=>({x:(r.x+rails[i+1].x)/2,railSide:'island',railIndex:i}))]:islands;
                for(const candidate of selected){
                    let lo=st.s,hi=st.s;
                    const ok=at=>{
                        if(at<route.trackStart||at>route.trackEnd)return false;
                        const g=trackGeometryAt(route,at);
                        if(!g.mixed)return false;
                        return platformClear(route,at,platformOffsetAt(route,at,candidate));
                    };
                    if(!ok(st.s))continue;
                    while(st.s-lo+1<=mixed.half&&ok(lo-1))lo--;
                    while(hi-st.s+1<=mixed.half&&ok(hi+1))hi++;
                    if(hi-lo>=16)ranges.push({...candidate,lo,hi});
                }
                const labelIndex=geo.rails.findIndex(r=>Math.abs(r.x)<.1);
                if(labelIndex>=0&&d?.labels.length===geo.rails.length){
                    // Saved labels are physically ordered along the station
                    // axis, not reversed with the driving direction.
                    const forward=networkPoseAt(route,st.s);
                    const sameDirection=forward.fx*mixed.dx+forward.fz*mixed.dz>=0;
                    route.trackLabels.set(st.s,d.labels[sameDirection?labelIndex:geo.rails.length-1-labelIndex]);
                }
                plans.set(st.s,ranges);
                const longest=Math.max(0,...ranges.map(p=>p.hi-p.lo));
                if(design){design.actualPlatform=ranges.some(p=>p.railSide==='left')?'side':ranges.length?'island':'none';design.actualLength=longest;}
                if(longest<Math.max(route.trainLength,route.network.stationLengths.get(st.node)||0)-4)route.platformConstraints.set(st.s,{length:longest,shift:0,requested:2*extent});
                continue;
            }
            const tripleTerm=route.network.terminals.get(st.node??st.id);
            if(tripleTerm?.count===3){
                const extent=tripleTerm.length,
                    candidates=d?.platform==='side'?[-12.36,12.36,-4.12,4.12]:[-4.12,4.12];
                for(const x of candidates){
                    let lo=st.s,hi=st.s;
                    const ok=at=>at>=route.trackStart+2&&at<=route.trackEnd-2&&trackGeometryAt(route,at).terminal&&platformClear(route,at,x);
                    while(st.s-lo+2<=extent&&ok(lo-2))lo-=2;
                    while(hi-st.s+2<=extent&&ok(hi+2))hi+=2;
                    if(hi-lo>=18)ranges.push({x,lo,hi,railSide:Math.abs(x)<6?'island':x<0?'left':'right',railIndex:x< -6||x<0?0:x>6?2:1});
                }
                plans.set(st.s,ranges);
                const actualLength=Math.max(0,...ranges.map(p=>p.hi-p.lo));
                if(design){design.actualPlatform=ranges.some(p=>p.railSide==='left')?'side':ranges.length?'island':'none';design.actualLength=actualLength;}
                if(actualLength<Math.max(route.trainLength,route.network.stationLengths.get(st.node)||0)-4)route.platformConstraints.set(st.s,{length:actualLength,shift:0,requested:extent});
                continue;
            }
            if(st.turnback&&route.network.terminalBuffers.some(b=>b.node===(st.node??st.id))){
                // A terminal nose marker lies near the buffer end of the
                // platform, not at the middle of a U-turn. Plan each
                // approach independently, avoiding a deck over the tip.
                for(const sign of [-1,1]){
                    if(st.s+sign*2<0||st.s+sign*2>route.total)continue;
                    const extent=Math.min(route.platformExtent||42,sign<0?st.s:route.total-st.s);
                    const dual=route.network.terminals.get(st.node??st.id)?.count===2;
                    for(const x of dual?[-sign*4.12]:[4.12,-4.12]){
                        let d=2;
                        while(d+2<=extent&&[-1,0,1].every(q=>{
                            const at=st.s+sign*(d+2+q);
                            return trackGeometryAt(route,at).layout==='single'&&platformClear(route,at,x);
                        }))d+=2;
                        if(d>=18){ranges.push({x,lo:st.s+(sign<0?-d:2),hi:st.s+(sign<0?-2:d)});break;}
                    }
                }
                plans.set(st.s,ranges);if(design){design.actualPlatform=ranges.length?(route.network.terminals.get(st.node??st.id)?.count===2?'island':'side'):'none';design.actualLength=ranges.length?Math.max(...ranges.map(p=>p.hi-p.lo)):0;}continue;
            }
            const through=st.s>2&&st.s<route.total-2&&!st.turnback;
            const evaluate=candidate=>{
                const paired=route.network.pairedStationJunctions.has(st.node??st.id);
                const fan=route.network.junctions.has(st.node??st.id)&&layout==='four'||
                    (route.network.sharedStationFans.has(st.node??st.id)||route.network.straightStations.has(st.node??st.id));
                const joined=at=>{if(route.wrapLoop)at=((at%route.total)+route.total)%route.total;const v=networkVisit(route,at),l=v.lane,side=l.to===(st.node??st.id)?1:l.from===(st.node??st.id)?0:-1;
                    if(side<0)return false;const lead=l.leads[side];
                    if(throat&&Math.abs(at-(side?v.hi:v.lo))*l.length/(v.hi-v.lo)>throat.length-.5)return false;
                    return !lead||route.category==='light_rail'&&lead.fanArms===1&&lead.length<route.platformExtent||Math.abs(at-(side?v.hi:v.lo))*l.length/(v.hi-v.lo)<=lead.length-.5;};
                const ok=d=>[-2,0,2].every(q=>(!design||st.s+d+q>=route.trackStart&&st.s+d+q<=route.trackEnd)&&(!route.fanStart||st.s+d+q>=route.trackStart+3)&&(!route.fanEnd||st.s+d+q<=route.trackEnd-3)&&(!paired||trackGeometryAt(route,st.s+d+q).layout==='double')&&(!fan||joined(st.s+d+q))&&platformClear(route,st.s+d+q,platformOffsetAt(route,st.s+d+q,candidate)));
                if(!ok(0))return null;
                let a=0,b=0;
                while(a-2>=-extent&&ok(a-2))a-=2;
                while(b+2<=extent&&ok(b+2))b+=2;
                const half=Math.min(-a,b);
                if(through&&2*half>=Math.min(extent*2,route.trainLength)){
                    a=-half;b=half;
                }
                return b-a>=16?{...candidate,lo:st.s+a,hi:st.s+b}:null;
            };
            for(const candidate of candidates){const plan=evaluate(candidate);if(plan)ranges.push(plan);}
            // An inferred island may be impossible when the physical
            // junction cannot fit a common throat. A side deck alongside
            // the selected running rail is still usable if the entire
            // interval clears ALL actual lines. Never move a saved island
            // design or invent a deck away from the stopping track.
            if(!ranges.length&&through&&st.served&&(!d||d.platform==='auto')&&
                (route.network.junctions.has(st.node??st.id)||route.network.layoutJunctions.has(st.node??st.id))){
                for(const x of [4.12,-4.12]){
                    const plan=evaluate({x});
                    if(plan)ranges.push(plan);
                }
            }
            // A single-track station uses a single platform on its best
            // clear side. Both outer sides of a double track can be used.
            if(layout==='single')ranges.sort((a,b)=>(b.hi-b.lo)-(a.hi-a.lo)||b.x-a.x);
            const actual=layout==='single'?ranges.slice(0,1):ranges;
            plans.set(st.s,actual);
            if(st.served){
                const length=actual.length?Math.max(...actual.map(p=>p.hi-p.lo)):0,
                    shift=actual.length?Math.max(...actual.map(p=>Math.abs((p.lo+p.hi)/2-st.s))):0;
                if(!length||length<Math.min(2*extent,route.trainLength)-4||through&&shift>12)
                    route.platformConstraints.set(st.s,{length,shift,requested:2*extent});
            }
            if(design){
                design.actualPlatform=ranges.some(p=>p.railSide==='island')?'island':ranges.length?'side':'none';
                design.actualLength=ranges.length?Math.max(...ranges.map(p=>p.hi-p.lo)):0;
            }
        }
        return plans;
    }
    // Height belongs to the physical platform group, not the whole
    // passenger station or its relative level. The selected stop also
    // carries the choice for specialized/fallback scenery without a graph.
    function platformHeight(route,station){
        const requested=route.network?.complexNodes.get(station?.node??station?.id)?.design?.height;
        const mode=requested==='low'||requested==='high'?requested:station?.platformHeight;
        if(mode==='low'||mode==='high')return Standard.platformHeights[mode];
        if(route.fleet?.preview){
            const sill=route.fleet.units.find(u=>u.doors.length)?.sill;
            if(Number.isFinite(sill))return {type:route.fleet.platform,deck:.24+sill,top:.26+sill};
        }
        return Standard.platformHeights[route.category==='light_rail'&&!route.sir?'low':'high'];
    }
    function sceneAt(route,s) {
        let station=sceneStationAt(route,s,route.platformPlans?route.platformExtent+2:route.fleet.preview?route.platformHalf:Math.max(route.platformHalf,88));
        if(station&&!route.useNetwork){
            const straight=route.stationCurves?.find(z=>z.at===station.s);
            if(straight&&Math.abs(s-station.s)>straight.flat)station=null;
        }
        const zones=route.terrain==='auto'?route.sceneryZones.filter(z=>s>=z.lo&&s<=z.hi):[];
        const under=isUnderground(route,s),y=elevation(route,s),environment=environmentAt(route,s);
        let kind=under?'tunnel':route.terrain==='open_cut'||y<-.65?'cut':surfaceMode(route,s)?'surface':'urban';
        const geom=trackGeometryAt(route,s),layout=geom.layout;
        if(environment)kind=({overground:'surface',underground:'tunnel',elevated:'urban',street:'street',open_cut:'cut'})[environment];
        if(!environment&&!under&&kind!=='cut'){
            if(zones.some(z=>z.kind==='water'))kind='water';
            else if(layout==='three'&&!geom.terminal)kind='queens';
            else if(zones.some(z=>z.kind==='open'))kind='open';
            else if(zones.some(z=>z.kind==='coastal'))kind='coastal';
            else if(airportZone(route,s))kind='airport';
        }
        if(layout==='lower-express'&&station&&!station.served)station=null;
        let tracks=geom.rails.filter(r=>r.y<.45).map(r=>r.x),platforms=[],platformEntries=[];
        if(station&&s>=route.trackStart&&s<=route.trackEnd){
            if(layout==='four'&&!station.served)platforms=[-15.7,11.7];
            else if(layout==='stacked'&&!station.served)platforms=[sectionAt(route,s).north?-8.12:8.12];
            else if(layout==='three')platforms=[-12.12,4.12];
            else if(layout==='outside-express')platforms=[-15.25,-3.75];
            else if(layout==='single')platforms=[4.12];
            else platforms=[-8.12,4.12];
            if(route.platformPlans){
                platformEntries=(route.platformPlans.get(station.s)||[]).filter(p=>s>=p.lo&&s<=p.hi)
                    .map(plan=>({key:plan.x,x:platformOffsetAt(route,s,plan),plan})).filter(p=>Number.isFinite(p.x));
                platforms=platformEntries.map(p=>p.x);
            }else platformEntries=platforms.map(x=>({key:x,x}));
            const height=platformHeight(route,station);
            platformEntries.forEach(entry=>entry.height=height);
        }
        // Tunnel envelopes include the junction's moving tracks, even before
        // their centre lines are fully separated.
        const left=Math.min(...geom.rails.map(r=>r.x))-2.25,right=Math.max(...geom.rails.map(r=>r.x))+2.25;
        return {kind,environment,layout,station,tracks,platforms,platformEntries,left,right,rails:geom.rails,transition:geom.transition};
    }
    // The map point remains the station/geometry anchor. The stopping
    // target is the front of the train near the departure edge of a deck
    // that actually serves its running rail. Never aim at an adjacent
    // corridor or across a turnout just because a longer deck exists.
    function planStopMarkers(route){
        const visual=route.visualStations,visualIndex=new Map(visual.map((st,i)=>[st.s,i]));
        const adjacent=(profile,rail=0)=>profile.platformEntries.filter(e=>{
            const delta=e.x-rail;
            return Math.abs(delta)>=2.4&&Math.abs(delta)<=5.1&&
                !profile.rails.some(r=>r.y<.45&&Math.abs(r.x-rail)>.25&&
                    Math.sign(r.x-rail)===Math.sign(delta)&&Math.abs(r.x-rail)<Math.abs(delta)-.25);
        });
        const stopAt=(st,i,dir=1)=>{
            const centre=st.s,p=sceneAt(route,centre);
            // Reversing visits already locate the cab at the track nose.
            // Moving them beyond the reversal would put the cab on the
            // departing leg and break the physical turnback/berth lock.
            if(st.turnback||route.network?.terminals.get(st.node??st.id)?.count===3)return {s:centre,side:1};
            const opposite=dir===-1&&route.network?.advancedStations.has(st.node)?oppositePoseAt(route,centre):null,here=opposite?networkPoseAt(route,centre):null;
            const rail=dir===1?0:opposite?(opposite.x-here.x)*here.rx+(opposite.z-here.z)*here.rz:p.rails.filter(r=>r.y<.45&&r.x<-.5).sort((a,b)=>b.x-a.x)[0]?.x;
            if(!Number.isFinite(rail))return {s:centre,side:1};
            const v=visualIndex.get(centre);
            const neighbour=visual[v+dir],next=route.stops[i+dir];
            const room=Math.min(neighbour?Math.abs(neighbour.s-centre)*.49:Infinity,
                next?Math.abs(next.s-centre)*.45:Infinity,
                dir>0?route.trackEnd-centre-9:centre-route.trackStart-9);
            const extent=route.platformPlans?route.platformExtent:Math.min(route.fleet.preview?route.platformHalf:Math.max(route.platformHalf,88),route.stationCurves?.find(z=>z.at===centre)?.flat??(route.fleet.preview?route.platformHalf:Math.max(route.platformHalf,88)));
            const options=adjacent(p,rail).map(e=>{
                const end=e.plan?(dir===1?e.plan.hi:e.plan.lo):centre+dir*extent;
                return {entry:e,distance:Math.max(0,Math.min(room,Math.abs(end-centre)-3))};
            }).sort((a,b)=>b.distance-a.distance||b.entry.x-a.entry.x);
            for(const {entry,distance} of options){
                for(let d=distance;d>=0;d-=2){
                    const at=centre+dir*d,scene=sceneAt(route,at);
                    if(scene.station?.s!==centre||!adjacent(scene,rail).some(e=>e.key===entry.key))continue;
                    return {s:at,side:Math.sign(entry.x-rail)||1};
                }
            }
            // A clearance-constrained or zero-deck station remains at its
            // authored anchor rather than inventing a stopping position.
            return {s:centre,side:1};
        };
        route.stopMarkers=route.stops.map((st,i)=>stopAt(st,i));
        // A complete circuit visits the same physical platform twice.
        // Render one board, but stop at its corresponding lap distance.
        if(route.closed&&route.stops[0].id===route.stops.at(-1).id&&route.wrapLoop){
            route.stopMarkers.at(-1).s=route.total+route.stopMarkers[0].s;
            route.stopMarkers.at(-1).side=route.stopMarkers[0].side;
            route.stopMarkers.at(-1).duplicate=true;
        }
        route.stopTargets=route.stopMarkers.map(m=>m.s);
        route.reverseStopTargets=route.stops.map((st,i)=>stopAt(st,i,-1).s);
        route.runEnd=route.stopTargets.at(-1);
        for(let i=0;i<route.stops.length;i++)route.stops[i].stopTarget=route.stopTargets[i];
    }
    function separatorColumns(route,s){
        const p=sceneAt(route,s);
        if(p.kind!=='tunnel')return [];
        const tracks=p.rails.filter(r=>r.y<.45).sort((a,b)=>a.x-b.x),out=[];
        for(let i=1;i<tracks.length;i++){
            const gap=tracks[i].x-tracks[i-1].x,x=(tracks[i].x+tracks[i-1].x)/2;
            if(gap<3.5||p.platforms.some(c=>Math.abs(c-x)<1.6))continue;
            if([-1,1].some(d=>trackGeometryAt(route,s+d).rails.some(r=>r.y<4.2&&Math.abs(r.x-x)<1.72)))continue;
            out.push(x);
        }
        return out;
    }
    return {trackStandard:Standard,fleet:Fleet,build, rotateSnapshot,lanePose,networkVisit,networkGrade,networkEnvironment,networkPoseAt,vehiclePoseAt,trafficPoseAt,trafficTrackS,terminalCrossoverPose,terminalReturnPlan,turnbackDeparture,nearNetworkJunction,networkClearWorld,structureClear,platformClear,platformHeight,platformOffsetAt,samplesAt, upperStop, upperTarget, nearStop, elevation, daylightAt, surfaceMode,isUnderground,sceneAt,sceneStationAt,trackGeometryAt,separatorColumns};
});
