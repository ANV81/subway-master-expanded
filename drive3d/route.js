/* BNS Drive 3D: immutable route snapshot / metric path model. No DOM or game globals. */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.BNSDriveRoute = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const RAD = Math.PI / 180, clamp = (n, a, b) => Math.min(b, Math.max(a, n));
    const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const coord = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
    const color = (value, fallback) => /^#[\da-f]{6}$/i.test(String(value)) ? value : fallback;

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
        // Only the pilot corridors have approximate authored profiles. The
        // map has no vertical geometry; avoid treating guessed elevations as
        // surveyed infrastructure, especially on custom lines and connectors.
        route.autoGrade = stops.map(st => {
            if (route.defaultTerrain !== 'tunnel') return route.defaultTerrain === 'surface' ? -1 : 9;
            if (category === 'subway' && name === '1' && st.lat >= 40.70 && st.lat <= 40.92 &&
                st.lng > -74.05 && st.lng < -73.88) {
                if ((/^125\s*St/i.test(st.name) && st.lat > 40.81 && st.lat < 40.82) ||
                    st.lat >= 40.86) return 9;
            }
            if (category === 'subway' && name === '7' && st.lat > 40.72 && st.lat < 40.78 &&
                st.lng > -74.03 && st.lng < -73.80)
                return st.lng < -73.9475 || /Flushing\s*[-–]?\s*Main\s*St/i.test(st.name) ? -8 : 9;
            return -8;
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
        if (route.terrain !== 'auto') return {tunnel: -8, elevated: 9, surface: -1}[route.terrain] ?? -8;
        const d = route.stopD, y = route.autoGrade, i = upperStop(route, s);
        if (i === 0) return y[0];
        if (i === d.length) return y.at(-1);
        const length = d[i] - d[i-1], buffer = Math.min(90, length * .20);
        return y[i-1] + (y[i] - y[i-1]) * smooth((s - d[i-1] - buffer) / (length - 2 * buffer));
    }

    function surfaceMode(route) {
        return route.terrain === 'surface' || (route.terrain === 'auto' && route.defaultTerrain === 'surface');
    }
    return {build, samplesAt, upperStop, nearStop, elevation, surfaceMode};
});
