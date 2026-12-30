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

    const STRUCTURE_HEIGHT = {'Subway':-8,'Elevated':9,'Viaduct':9,'Open Cut':-1.9,'At Grade':0,'Embankment':3.6};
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
        route.points = stops.map(st => [samplesAt(route, st.s).x, samplesAt(route, st.s).z]);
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
                    addZone('stacked',a,b,108,108);
                }
                else if(min>=59&&max<=65)addZone('elevatedQueens',a,b);
            }
        }
        route.waterZones=route.sceneryZones.filter(z=>z.kind==='water');
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        samples.forEach(p => { minX = Math.min(minX, p.x); minZ = Math.min(minZ, p.z);
            maxX = Math.max(maxX, p.x); maxZ = Math.max(maxZ, p.z); });
        route.bounds = {minX, maxX, minZ, maxZ};
        return route;
    }

    function samplesAt(route, s) {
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
        if(!water)return base;
        const weight=smooth((s-water.lo+180)/300)*smooth((water.hi-s+180)/300);
        return base+Math.max(0,4.8-base)*weight;
    }

    function surfaceMode(route,s) {
        if(route.terrain!=='auto')return route.terrain==='surface';
        if(s===undefined)return route.defaultTerrain==='surface';
        const y=elevation(route,s);return y>=-2.3&&y<4.1;
    }
    function sceneStationAt(route,s,radius=88){
        const a=route.visualStations;
        let lo=0,hi=a.length;
        while(lo<hi){const m=(lo+hi)>>1;if(a[m].s<s)lo=m+1;else hi=m;}
        const next=a[lo],prev=a[lo-1];
        const st=!next?prev:!prev?next:next.s-s<s-prev.s?next:prev;
        return st&&Math.abs(s-st.s)<radius?st:null;
    }
    function sceneAt(route,s) {
        const station=sceneStationAt(route,s);
        const zones=route.terrain==='auto'?route.sceneryZones.filter(z=>s>=z.lo&&s<=z.hi):[];
        const under=elevation(route,s)<-2.3;
        let kind=under?'tunnel':surfaceMode(route,s)?'surface':'urban';
        let layout='double';
        if(!under){
            if(zones.some(z=>z.kind==='water'))kind='water';
            else if(zones.some(z=>z.kind==='elevatedQueens')||route.terrain==='auto'&&station&&/^A(?:59|60|61|63|64|65)$/.test(station.structureId||'')&&elevation(route,s)>4.1){kind='queens';layout='three';}
            else if(zones.some(z=>z.kind==='open'))kind='open';
            else if(zones.some(z=>z.kind==='coastal'))kind='coastal';
        }else if(zones.some(z=>z.kind==='four'))layout='four';
        else if(zones.some(z=>z.kind==='stacked'))layout='stacked';
        // Station approaches sit on the same illustrative cross section as
        // their platform, including boundary stations of four-track zones.
        if(under&&!zones.some(z=>z.kind==='stacked')&&station&&route.terrain==='auto'&&
            route.sceneryZones.some(z=>(z.kind==='four'||z.kind==='stacked')&&
                station.served&&station.s>=z.lo-110&&station.s<=z.hi+110))layout='four';
        const northbound=samplesAt(route,s+4).z<samplesAt(route,s-4).z;
        let tracks=layout==='four'?[-11.5,-4,0,7.5]:layout==='stacked'?[0,northbound?-4:4]:layout==='three'?[-8,-4,0]:[-4,0];
        let platforms=[];
        if(station){
            if(layout==='four'&&!station.served)platforms=[-15.7,11.7];
            else if(layout==='stacked'&&!station.served)platforms=[northbound?-8.12:8.12];
            else if(layout==='three')platforms=[-12.12,4.12];
            else platforms=[-8.12,4.12];
        }
        const left=Math.min(...tracks)-2.25,right=Math.max(...tracks)+2.25;
        return {kind,layout,station,tracks,platforms,left,right};
    }
    return {build, samplesAt, upperStop, nearStop, elevation, surfaceMode,sceneAt,sceneStationAt};
});
