/* BNS Drive 3D simulated operation. Speeds are game rules, not actual rail instructions. */
(function(root,factory){
    const api=factory(typeof module==='object'&&module.exports?require('./route'):root.BNSDriveRoute);
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.BNSDriveOps=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Route){
    'use strict';
    const MPH=.44704, clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), STEP=20;
    const PROFILES={
        subway:{max:50,accel:1.10,brake:1.12,dwell:12,platform:25},
        commuter_rail:{max:65,accel:.83,brake:1.0,dwell:16,platform:30},
        light_rail:{max:35,accel:1.20,brake:1.18,dwell:10,platform:20},
        airtrain:{max:40,accel:1.0,brake:1.10,dwell:10,platform:25},
        unassigned:{max:35,accel:1.0,brake:1.10,dwell:12,platform:25}
    };
    function curveLimit(route,s,max){
        // Estimate heading change over 36 m from sampled authored curves.
        const a=Route.samplesAt(route,s-18),b=Route.samplesAt(route,s),c=Route.samplesAt(route,s+18);
        const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-b.x,vz=c.z-b.z;
        const l=Math.hypot(ux,uz),r=Math.hypot(vx,vz);
        if(l<.001||r<.001)return 10;
        const angle=Math.acos(clamp((ux*vx+uz*vz)/(l*r),-1,1));
        if(angle<.025)return max;
        const radius=(l+r)/(2*angle);
        return clamp(Math.floor(Math.sqrt(radius*1.05)/MPH/5)*5,10,max);
    }
    function build(route){
        const profile={...PROFILES[route.category]||PROFILES.unassigned};
        const spacing=Math.max(150,route.carCount*16.65+50);
        const n=Math.ceil(route.total/STEP)+1;
        const limits=new Float32Array(n),envelope=new Float32Array(n);
        for(let i=0;i<n;i++){
            const s=Math.min(route.total,i*STEP),c=curveLimit(route,s,profile.max);
            // The platform approach restriction is based on served visits only.
            limits[i]=Math.min(c,Route.nearStop(route,s,80)?profile.platform:profile.max)*MPH;
            envelope[i]=limits[i];
        }
        // Backward propagation ensures automation brakes before lower limits,
        // rather than waiting until it has already entered the restricted curve.
        for(let i=n-2;i>=0;i--)envelope[i]=Math.min(limits[i],Math.sqrt(envelope[i+1]**2+2*.65*STEP));
        return {profile,spacing,limits,envelope,route};
    }
    function limitAt(ops,s){
        const i=clamp(Math.floor(s/STEP),0,ops.limits.length-1);
        return ops.limits[i];
    }
    function permittedAt(ops,s){
        const i=clamp(Math.floor(s/STEP),0,ops.envelope.length-1);
        return ops.envelope[i];
    }
    function signalAspect(ops,boundary,lead){
        if(!lead||!lead.active)return 'clear';
        const rear=lead.s-ops.route.carCount*16.65,front=lead.s;
        const occupied=(a,b)=>front>=a && rear<b;
        if(occupied(boundary,boundary+ops.spacing))return 'stop';
        if(occupied(boundary+ops.spacing,boundary+2*ops.spacing))return 'caution';
        return 'clear';
    }
    function nextSignal(ops,s,lead){
        const boundary=(Math.floor((s+.001)/ops.spacing)+1)*ops.spacing;
        if(boundary>=ops.route.total)return {s:null,aspect:'clear',distance:Infinity};
        return {s:boundary,aspect:signalAspect(ops,boundary,lead),distance:boundary-s};
    }
    function authority(ops,s,lead){
        const next=nextSignal(ops,s,lead);
        let stop=Infinity;
        if(lead&&lead.active){
            // Protect the rear of the leading train even on a very short
            // block or when it is in the same block as the player.
            stop=lead.s-ops.route.carCount*16.65-25;
            // A train departing a dead-end stub physically approaches
            // the next arriving train on the shared terminal lead.
            // Reserve the complete throat until the leading consist clears.
            for(const st of ops.route.turnbackStops){
                if(!st.bufferStop||st.s<=s||st.s>=ops.route.total||!ops.route.useNetwork)continue;
                const v=Route.networkVisit(ops.route,st.s-.001),a=v.lane.terminalApproaches[1];
                const w=Route.networkVisit(ops.route,st.s+.001),b=w.lane.terminalApproaches[0];
                if(!a||!b)continue;
                const enter=st.s-a.reach*(v.hi-v.lo)/v.lane.length,clear=st.s+(b.reach+ops.route.carCount*16.65)*(w.hi-w.lo)/w.lane.length;
                if(lead.s>=enter&&lead.s<clear)stop=Math.min(stop,enter-5);
            }
            if(next.s!==null){
                for(let b=next.s;b<ops.route.total&&b<=next.s+ops.spacing*3;b+=ops.spacing){
                    if(signalAspect(ops,b,lead)==='stop'){stop=Math.min(stop,b-4);break;}
                }
            }
        }
        return {next,stop,remaining:stop-s};
    }
    function stopSpeed(distance,margin=.8){
        if(!Number.isFinite(distance))return Infinity;
        if(distance<=margin)return 0;
        return Math.sqrt(2*.64*Math.max(0,distance-margin));
    }
    function targetSpeed(ops,s,station,lead){
        const auth=authority(ops,s,lead);
        let speed=Math.min(permittedAt(ops,s)-.22,stopSpeed(station-s),stopSpeed(auth.remaining,1.2));
        // Approach a yellow aspect at a restrained speed. It is then safe to
        // obey the red block further ahead without abrupt emergency braking.
        if(auth.next.aspect==='caution')speed=Math.min(speed,20*MPH);
        return Math.max(0,speed);
    }
    function autoNotch(speed,desired){
        const e=desired-speed;
        if(desired<.025)return -3;
        if(e<-.65)return -3;
        if(e<-.16)return -1;
        if(e<.13)return 0;
        if(e<.75)return 1;
        if(e<1.7)return 2;
        return 3;
    }
    function stepMotion(ops,train,notch,dt,emergency=false){
        const speed=train.speed,profile=ops.profile;
        const grade=clamp((Route.elevation(ops.route,train.s+5)-Route.elevation(ops.route,train.s-5))/10,-.035,.035);
        const drag=speed>0?.045+.0009*speed*speed:0;
        const force=emergency?-2.2:notch<0?notch*profile.brake/3:notch>0?notch*profile.accel/3:0;
        const want=force-drag-grade*9.81;
        let accel=emergency?want:clamp(want,(train.accel||0)-1.8*dt,(train.accel||0)+1.8*dt);
        // A stopped train coasting or braking is held, even on a grade.
        if(speed<=0&&notch<=0)accel=0;
        const v=clamp(speed+accel*dt,0,(profile.max+10)*MPH);
        train.s+=(speed+v)*.5*dt;train.speed=v;train.accel=v===0?0:accel;
    }
    function createLead(ops,start){
        const d=ops.route.stopD,trainLength=ops.route.carCount*16.65;
        if(ops.route.total-start<trainLength+170)return null;
        // Prefer a stationary train at a platform a safe distance ahead.
        const next=nextSignal(ops,start,null);
        if(next.s===null)return null;
        const min=Math.max(start+trainLength+55,next.s+trainLength+8);
        if(min>=ops.route.total-10)return null;
        const i=Route.upperStop(ops.route,min);
        if(i<d.length&&d[i]-start<365&&i<d.length-1&&!ops.route.stops[i].turnback)
            return {s:d[i],speed:0,accel:0,target:i+1,dwell:ops.profile.dwell+5,doors:true,doorAnim:1,active:true,finishing:false,turnbackPending:null};
        const front=Math.min(ops.route.total-5,Math.max(min,start+trainLength+150));
        // Do not initialize a train halfway through a terminal's shared
        // throat or on its returning lane while the player is approaching.
        if(ops.route.turnbackStops.some(st=>st.s>start&&Math.abs(front-st.s)<trainLength+135))return null;
        return {s:front,speed:0,accel:0,target:Route.upperStop(ops.route,front),dwell:0,doors:false,doorAnim:0,active:true,finishing:false,turnbackPending:null};
    }
    function updateLead(ops,lead,dt){
        if(!lead||!lead.active)return;
        let goal=lead.doors?1:0;
        lead.doorAnim=clamp(lead.doorAnim+Math.sign(goal-lead.doorAnim)*Math.min(Math.abs(goal-lead.doorAnim),dt*1.8),0,1);
        if(lead.doors){
            lead.dwell-=dt;
            if(lead.dwell<=0){lead.doors=false;if(lead.finishing){lead.active=false;return;}}
            return;
        }
        if(lead.doorAnim>.025)return;
        if(lead.turnbackPending!=null){
            if((lead.turnbackDelay-=dt)>0)return;
            lead.s=Route.turnbackDeparture(ops.route,lead.turnbackPending,lead.s);
            lead.turnbackPending=null;lead.speed=0;lead.accel=0;return;
        }
        const d=ops.route.stopD,station=d[lead.target];
        if(lead.target>=d.length){lead.active=false;return;}
        if(station-lead.s<=1.3&&lead.speed<.28){
            lead.s=station;lead.speed=0;lead.accel=0;lead.doors=true;lead.dwell=ops.profile.dwell+3;
            const visit=lead.target++;lead.finishing=lead.target>=d.length;
            if(!lead.finishing&&ops.route.stops[visit].turnback){lead.turnbackPending=visit;lead.turnbackDelay=2;}
            return;
        }
        stepMotion(ops,lead,autoNotch(lead.speed,targetSpeed(ops,lead.s,station,null)),dt);
        // Low-speed final approach is deliberately clamped to the stopping
        // marker. This also handles extremely close authored stations.
        if(lead.s>=station){lead.s=station;lead.speed=0;lead.accel=0;}
    }
    return {MPH,build,limitAt,permittedAt,signalAspect,nextSignal,authority,stopSpeed,targetSpeed,autoNotch,stepMotion,createLead,updateLead};
});
