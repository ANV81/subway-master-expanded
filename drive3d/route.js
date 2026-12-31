/* BNS Drive 3D: immutable route snapshot / metric path model. No DOM or game globals. */
(function (root, factory) {
    var api = factory(typeof module === 'object' && module.exports ? require('./station-structures') : root.BNSStationStructures || []);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.BNSDriveRoute = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (stationStructures) {
    'use strict';
    const RAD = Math.PI / 180, clamp = (n, a, b) => Math.min(b, Math.max(a, n));
    const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const coord = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
    const color = (value, fallback) => /^#[\da-f]{6}$/i.test(String(value)) ? value : fallback;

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
            singleSpans:rotateSpans(snapshot.singleSpans),pairedSpans:rotateSpans(snapshot.pairedSpans),departureIndex:0};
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
            return {id: stop.id, name: stop.name, lat: stop.lat, lng: stop.lng,
                s: previousDistance, pointIndex: stop.pointIndex};
        });
        const category = ['subway','commuter_rail','light_rail','airtrain'].includes(service.category) ?
            service.category : 'unassigned';
        const name = String(service.name || 'Rail service');
        const route = {
            name, line: String(service.bullet || name), color: color(service.color, '#476b87'),
            textColor: color(service.textColor, '#ffffff'), diamond: !!service.diamond,
            category, closed: !!service.closed, reverse: !!service.reverse,
            stops, samples, origin: first.slice(), originCos, stopD: stops.map(st => st.s), total: length,
            terrain: 'auto'
        };
        route.defaultTerrain = category === 'airtrain' ? 'elevated' :
            (category === 'commuter_rail' || category === 'light_rail' || /^SIRR?$/i.test(name)) ? 'surface' : 'tunnel';
        route.carCount = /^SIRR?$/i.test(name) ? 4 :
            category === 'airtrain' || category === 'light_rail' ? 2 : 5;
        // Match nearby station records by the service's actual bullet,
        // allowing spelling differences but rejecting unrelated platforms.
        // MTA describes station structure, not interstation elevations.
        const token = /^SIRR?$/i.test(name) || route.line === 'SI' ? 'SIR' : route.line.trim().toUpperCase();
        const eligible = category === 'subway' || token === 'SIR';
        const fallback = route.defaultTerrain === 'surface' ? 0 : route.defaultTerrain === 'elevated' ? 9 : -8;
        const matches = stops.map(st => eligible ? matchStructure(st, token) : null);
        route.structureMatches = matches.filter(Boolean).length;
        route.terminalEnds = {start: !route.closed && snapshot.terminalEnds?.start===true,
            end: !route.closed && snapshot.terminalEnds?.end===true};
        route.trackStart=route.terminalEnds.start?-Math.max(110,route.carCount*16.65+18):-144;
        route.trackEnd=route.terminalEnds.end?length+26:length+160;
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
        const retracedTerminal=reverseTangent&&(sameStem||Math.hypot(startT.x-endT.x,startT.z-endT.z)<.25&&!route.separateLoop);
        route.wrapLoop=route.closed&&Math.hypot(samples.at(-1).x-origin.x,samples.at(-1).z-origin.z)<.1&&!retracedTerminal;
        if(route.wrapLoop){route.trackStart=0;route.trackEnd=length;}
        route.turnbacks=route.separateLoop?route.pairedZones.flatMap((z,i,a)=>{
            const next=a[i+1];if(!next||Math.abs(z.hi-next.lo)>.01)return [];
            const p=rawSamplesAt(route,z.hi-4),q=rawSamplesAt(route,z.hi),r=rawSamplesAt(route,z.hi+4);
            return (q.x-p.x)*(r.x-q.x)+(q.z-p.z)*(r.z-q.z)<0?[z.hi]:[];
        }):[];
        route.points=stops.map(st=>{const p=samplesAt(route,st.s);return [p.x,p.z];});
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
            .map(st=>({id:st.id,name:st.name,lat:st.lat,lng:st.lng,s:atIndex[st.pointIndex],
                pointIndex:st.pointIndex,served:false}));
        route.visualStations = [...stops.map(st=>({...st,served:true})),...route.landmarks].sort((a,b)=>a.s-b.s);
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

    // Offset each actual traversal onto its own right-hand rail. The
    // paired stem is 4 m centre-to-centre; each rail follows its own route
    // around the loop, so neither tapers toward or crosses the other.
    function samplesAt(route,s){
        const wrap=d=>route.wrapLoop&&(d<0||d>route.total)?((d%route.total)+route.total)%route.total:d;
        const at=clamp(wrap(s),0,route.total),p=rawSamplesAt(route,wrap(s));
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

    function upperStop(route, s) {
        const d = route.stopD;
        let lo = 0, hi = d.length;
        while (lo < hi) {
            const m = (lo + hi) >> 1;
            if (d[m] <= s) lo = m + 1;
            else hi = m;
        }
        return lo;
    }

    function nearStop(route, s, radius) {
        const d = route.stopD, i = upperStop(route, s);
        return (i < d.length && Math.abs(d[i] - s) < radius) ||
            (i > 0 && Math.abs(d[i-1] - s) < radius);
    }

    function elevation(route, s) {
        if (route.terrain !== 'auto') return {tunnel: -8, elevated: 9, surface: 0}[route.terrain] ?? -8;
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

    // Open cuts remain outside even when the track lies below street level.
    // Roof/sky classification is independent of elevation.
    function isUnderground(route,s){
        if(route.terrain!=='auto')return route.terrain==='tunnel';
        if(elevation(route,s)>=-2.3)return false;
        const i=upperStop(route,s),d=route.stopD;
        if(i===0)return route.autoGround[0];
        if(i===d.length)return route.autoGround.at(-1);
        return route.autoGround[s-d[i-1]<=d[i]-s?i-1:i];
    }
    function surfaceMode(route,s) {
        if(route.terrain!=='auto')return route.terrain==='surface';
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
        if(route.terrain!=='auto'){
            // Authored one-way geometry still applies under a scenery override.
            const at=clamp(s,0,route.total),single=route.singleZones.some(z=>at>=z.lo&&at<=z.hi);
            return {layout:single?'single':'double',north:false};
        }
        return route.trackSections.find(z=>s>=z.lo&&s<z.hi)||route.trackSections[s<0?0:route.trackSections.length-1];
    }
    function sectionRails(section){
        const rail=(id,x,y=0)=>({id,x,y});
        const main=rail('main',0),other=rail('other',-4);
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
    function trackGeometryAt(route,s){
        const section=sectionAt(route,s);
        if(route.separateLoop)return {layout:section.layout,rails:sectionRails(section),transition:false};
        const j=route.trackJunctions.find(j=>s>=j.lo&&s<=j.hi&&
            (route.terrain==='auto'||j.from.layout==='single'||j.to.layout==='single'));
        if(!j){
            const rails=sectionRails(section).filter(r=>r.y<5.5);
            return {layout:section.layout,rails,transition:false};
        }
        const a=sectionRails(route.terrain==='auto'?j.from:{...j.from,layout:j.from.layout==='single'?'single':'double'}),
            b=sectionRails(route.terrain==='auto'?j.to:{...j.to,layout:j.to.layout==='single'?'single':'double'}),t=smooth((s-j.lo)/(j.hi-j.lo));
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
    function sceneAt(route,s) {
        let station=sceneStationAt(route,s);
        const zones=route.terrain==='auto'?route.sceneryZones.filter(z=>s>=z.lo&&s<=z.hi):[];
        const under=isUnderground(route,s),y=elevation(route,s);
        let kind=under?'tunnel':y<-.65?'cut':surfaceMode(route,s)?'surface':'urban';
        const geom=trackGeometryAt(route,s),layout=geom.layout;
        if(!under&&kind!=='cut'){
            if(zones.some(z=>z.kind==='water'))kind='water';
            else if(layout==='three')kind='queens';
            else if(zones.some(z=>z.kind==='open'))kind='open';
            else if(zones.some(z=>z.kind==='coastal'))kind='coastal';
        }
        if(layout==='lower-express'&&station&&!station.served)station=null;
        let tracks=geom.rails.filter(r=>r.y<.45).map(r=>r.x),platforms=[];
        if(station&&s>=route.trackStart&&s<=route.trackEnd){
            if(layout==='four'&&!station.served)platforms=[-15.7,11.7];
            else if(layout==='stacked'&&!station.served)platforms=[sectionAt(route,s).north?-8.12:8.12];
            else if(layout==='three')platforms=[-12.12,4.12];
            else if(layout==='outside-express')platforms=[-15.25,-3.75];
            else if(layout==='single')platforms=[4.12];
            else platforms=[-8.12,4.12];
        }
        // Tunnel envelopes include the junction's moving tracks, even before
        // their centre lines are fully separated.
        const left=Math.min(...geom.rails.map(r=>r.x))-2.25,right=Math.max(...geom.rails.map(r=>r.x))+2.25;
        return {kind,layout,station,tracks,platforms,left,right,rails:geom.rails,transition:geom.transition};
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
    return {build, rotateSnapshot,samplesAt, upperStop, nearStop, elevation, surfaceMode,isUnderground,sceneAt,sceneStationAt,trackGeometryAt,separatorColumns};
});
