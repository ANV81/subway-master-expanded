/* Shared BNS map/Drive 3D geometry policy. All dimensions are simulator
 * design targets in metres, not certified railway engineering limits. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.BNSTrackStandard=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
    'use strict';
    const profiles=Object.freeze({
        subway:Object.freeze({radius:70,platformHalf:88}),
        commuter_rail:Object.freeze({radius:100,platformHalf:105}),
        light_rail:Object.freeze({radius:45,platformHalf:42}),
        airtrain:Object.freeze({radius:45,platformHalf:42})
    });
    const profile=category=>profiles[category]||profiles.light_rail;
    // Increase the handle on a sharp bend when the chord affords it.
    // Never let one long adjacent segment consume the shorter one.
    function handleReach(shortest,cosHalf,sharpness,radius){
        const cap=shortest*.32;
        const nominal=cap*Math.max(0,Math.min(1,sharpness))*cosHalf;
        if(!sharpness)return 0;
        const sinHalf=Math.sqrt(Math.max(0,1-cosHalf*cosHalf));
        // Cubic endpoint-radius estimate, with proportional cap. A fixed
        // station location can make the requested radius unattainable.
        const desired=Math.sqrt(2*radius*shortest*sinHalf/3);
        return Math.min(cap,Math.max(nominal,desired));
    }
    // Estimate the radius of the same proportional cubic interpolation
    // used by ordinary map tracks. An ideal circular fillet by itself is
    // insufficient: uneven chords at its ends can tighten the actual bend.
    function approachCurveRadius(points,radius,sharpness){
        const add=(a,b,s=1)=>({x:a.x+b.x*s,y:a.y+b.y*s}),norm=v=>Math.hypot(v.x,v.y);
        const handles=points.map((p,i)=>{
            const unit=q=>{if(!q)return null;const v=add(q,p,-1),len=norm(v);return len>1e-6?{x:v.x/len,y:v.y/len,len}:null;};
            const prev=unit(points[i-1]),next=unit(points[i+1]);
            if(!prev||!next)return [prev?add(p,prev,prev.len*sharpness/3):p,next?add(p,next,next.len*sharpness/3):p];
            const t=add(next,prev,-1),m=norm(t);if(m<1e-6)return [p,p];
            const r=handleReach(Math.min(prev.len,next.len),m/2,sharpness,radius)/m;
            return [add(p,t,-r),add(p,t,r)];
        });
        let minimum=Infinity;
        for(let i=0;i<points.length-1;i++){
            const a=points[i],b=handles[i][1],c=handles[i+1][0],d=points[i+1],chord=add(d,a,-1);
            for(let j=0;j<=24;j++){
                const t=j/24,u=1-t,diff=k=>3*(u*u*(b[k]-a[k])+2*u*t*(c[k]-b[k])+t*t*(d[k]-c[k])),acc=k=>6*(u*(c[k]-2*b[k]+a[k])+t*(d[k]-2*c[k]+b[k]));
                const dx=diff('x'),dy=diff('y'),speed=Math.hypot(dx,dy),cross=Math.abs(dx*acc('y')-dy*acc('x'));
                if(speed<1e-5||dx*chord.x+dy*chord.y<=0)return 0;
                if(cross>1e-8)minimum=Math.min(minimum,speed**3/cross);
            }
        }
        return minimum;
    }
    // Build a station-outward tangent/arc/tangent path in local metres.
    // A fillet is fitted outside the platform instead of introducing a
    // corner directly at the station. Return nothing when there is no
    // room for the category radius and straight leads; never invent a
    // tighter curve or move either station to make a proposal fit.
    function fitStationApproach(station,neighbor,bearing,category,platformLength=0,sharpness=.6,minimumFirst=0){
        if(!station||!neighbor||![station.lat,station.lng,neighbor.lat,neighbor.lng,bearing].every(Number.isFinite))return null;
        const p=profile(category),latScale=111132,lngScale=111320*Math.cos(station.lat*Math.PI/180);
        if(lngScale<1000)return null;
        const end={x:(neighbor.lng-station.lng)*lngScale,y:(neighbor.lat-station.lat)*latScale};
        const dist=Math.hypot(end.x,end.y),a=bearing*Math.PI/180,u={x:Math.sin(a),y:Math.cos(a)};
        const half=Number.isFinite(platformLength)&&platformLength>0?platformLength/2:p.platformHalf;
        // Extra straight run keeps the first interpolated bend away from
        // the platform. Preserve a straight section at the other anchor too.
        const ordinaryLead=half+Math.max(12,p.radius*.6),otherLead=p.platformHalf;
        if(dist<Math.max(ordinaryLead,minimumFirst)+otherLead)return null;
        const scale=(v,s)=>({x:v.x*s,y:v.y*s}),add=(x,y)=>({x:x.x+y.x,y:x.y+y.y});
        const dot=(x,y)=>x.x*y.x+x.y*y.y,cross=(x,y)=>x.x*y.y-x.y*y.x;
        const rotate=(v,t)=>({x:v.x*Math.cos(t)-v.y*Math.sin(t),y:v.x*Math.sin(t)+v.y*Math.cos(t)});
        // Prefer a generous radius; use the category target as the lower
        // bound for the authored arc. Allow only a single ordinary bend.
        for(const radius of [p.radius*1.85,p.radius*2,p.radius*1.65,p.radius*1.5,p.radius*1.25,p.radius]){
            let best=null;
            // The 3D advanced station fan occupies the beginning of the
            // physical edge. Reserve that first edge before the first
            // geometry-only point, not merely before the circular bend.
            const lead=Math.max(ordinaryLead,minimumFirst+radius*.35);
            const maxT=Math.min(dist*.85,lead+radius*5);
            if(maxT<=lead)continue;
            for(let k=0;k<=100;k++){
                const t=lead+(maxT-lead)*k/100,vertex=scale(u,t),delta=add(end,scale(vertex,-1));
                const len=Math.hypot(delta.x,delta.y);if(len<otherLead)continue;
                const v=scale(delta,1/len),theta=Math.acos(Math.max(-1,Math.min(1,dot(u,v))));
                if(theta>Math.PI*5/6)continue; // not a U-turn or a switchback
                const setback=radius*Math.tan(theta/2),straight=t-setback,tail=len-setback;
                if(straight<lead||tail<otherLead)continue;
                const length=straight+radius*theta+tail;
                if(length>dist*1.65)continue;
                if(!best||length<best.length)best={t,v,theta,straight,tail,length};
            }
            if(!best)continue;
            const start=scale(u,best.straight),sign=cross(u,best.v)<0?-1:1;
            const center=add(start,scale({x:-u.y,y:u.x},sign*radius)),radial=add(start,scale(center,-1));
            const count=Math.max(1,Math.ceil(best.theta/(Math.PI/9)));
            const step=Math.max(8,2*radius*Math.sin(best.theta/(2*count)));
            // Keep neighboring chords at the arc endpoints similar in
            // length. Without these tangent points, a long straight chord
            // and a short arc chord can create a tight spline kink.
            const points=[scale(u,Math.max(best.straight*.5,best.straight-step)),start];
            if(best.theta>1e-3){
                // Arc samples are geometric-only waypoints, spaced by angle
                // rather than dense mesh steps. Existing map and 3D spline
                // renderers interpolate the same authored centerline.
                for(let i=1;i<=count;i++)points.push(add(center,rotate(radial,sign*best.theta*i/count)));
            }
            const arcEnd=points.at(-1);
            if(best.tail>step*2)points.push(add(arcEnd,scale(best.v,step)));
            if(best.tail>otherLead+step*2)points.push(add(end,scale(best.v,-otherLead)));
            // Avoid nearly coincident waypoints when the arc is almost straight.
            const clean=[];
            for(const pt of points){const prev=clean.at(-1);if(!prev||Math.hypot(pt.x-prev.x,pt.y-prev.y)>2)clean.push(pt);}
            if(Math.hypot(end.x-arcEnd.x,end.y-arcEnd.y)<otherLead-.1)continue;
            const waypoints=clean.map(pt=>({lat:Number((station.lat+pt.y/latScale).toFixed(7)),lng:Number((station.lng+pt.x/lngScale).toFixed(7))}));
            if(waypoints.some(pt=>Math.abs(pt.lat)>90||Math.abs(pt.lng)>180))continue;
            const minRadius=approachCurveRadius([{x:0,y:0},...clean,end],p.radius,sharpness);
            if(minRadius<p.radius*1.01)continue;
            return {waypoints,radius,minRadius,straight:best.straight,length:best.length,turn:best.theta*180/Math.PI};
        }
        return null;
    }
    return Object.freeze({profiles,profile,handleReach,fitStationApproach,gauge:1.435,railHeadWidth:.082,
        // The lowest deck is 0.35 m above the simulated rail top (0.24 m).
        // Preserve the existing high platform height and tactile strip.
        platformHeights:Object.freeze({
            low:Object.freeze({type:'low',deck:.59,top:.61}),
            high:Object.freeze({type:'high',deck:1.14,top:1.19})
        }),trackSpacing:4,mapSampleMetres:3,meshMaxStep:4,meshMinStep:1,
        trainClearance:1.85,curveAcceleration:1.05});
});
