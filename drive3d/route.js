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
            stops, samples, stopD: stops.map(st => st.s), total: length,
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
        return y[i-1] + (y[i] - y[i-1]) * smooth((s - d[i-1] - buffer) / (length - 2 * buffer));
    }

    function surfaceMode(route,s) {
        if(route.terrain!=='auto')return route.terrain==='surface';
        if(s===undefined)return route.defaultTerrain==='surface';
        const y=elevation(route,s);return y>=-2.3&&y<4.1;
    }
    return {build, samplesAt, upperStop, nearStop, elevation, surfaceMode};
});
