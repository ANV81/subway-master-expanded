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
        // Check local physical geometry throughout the speed-limit bin.
        // A single broad heading average can hide a short sharp turnout.
        let radius=Infinity;
        for(let d=-4;d<=24;d+=4){
            const at=clamp(s+d,0,route.total);
            if(route.turnbackStops.some(st=>Math.abs(st.s-at)<4.01))continue;
            const a=Route.samplesAt(route,at-4),b=Route.samplesAt(route,at),c=Route.samplesAt(route,at+4);
            const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-b.x,vz=c.z-b.z,
                l=Math.hypot(ux,uz),r=Math.hypot(vx,vz);
            if(l<.001||r<.001){radius=Math.min(radius,5);continue;}
            // Circumradius of three actual points, not a visual map scale.
            const cross=Math.abs(ux*vz-uz*vx);
            if(cross>1e-7)radius=Math.min(radius,l*r*Math.hypot(ux+vx,uz+vz)/(2*cross));
            else if(ux*vx+uz*vz<0)radius=Math.min(radius,5);
        }
        return clamp(Math.floor(Math.sqrt(radius*Route.trackStandard.curveAcceleration)/MPH/5)*5,5,max);
    }

    // Two distant visits can occupy the same physical rail or intersect at
    // a switch. Build paired conflict intervals in world coordinates, not
    // the monotonically increasing itinerary distance. Adjacent 4 m lanes
    // are intentionally separate. Grade-separated crossings are separate.
    function physicalConflicts(route){
        if(!route.useNetwork&&!route.closed)return [];
        const STEP=2.5,R=3.8,CELL=5,grid=new Map(),pairs=new Map(),L=route.trainLength;
        const terminal=route.turnbackStops.filter(st=>st.bufferStop&&route.useNetwork).map(st=>{
            const a=Route.networkVisit(route,Math.max(0,st.s-.001)),b=Route.networkVisit(route,Math.min(route.total,st.s+.001));
            const ar=a.lane.terminalApproaches[1],br=b.lane.terminalApproaches[0];
            return {id:st.id,lo:st.s-(ar?ar.reach*(a.hi-a.lo)/a.lane.length:0)-8,
                hi:st.s+(br?br.reach*(b.hi-b.lo)/b.lane.length:0)+8};
        });
        const nodeAt=s=>terminal.find(t=>s>=t.lo&&s<=t.hi)?.id;
        const n=Math.ceil(route.total/STEP);
        for(let i=0;i<=n;i++){
            const s=Math.min(i*STEP,route.total),p=Route.samplesAt(route,s),y=Route.elevation(route,s);
            const v=route.useNetwork?Route.networkVisit(route,s):null;
            const visit=v?v.lo:Math.floor(s/100);
            const cx=Math.floor(p.x/CELL),cz=Math.floor(p.z/CELL);
            const node=nodeAt(s);
            for(let x=cx-1;x<=cx+1;x++)for(let z=cz-1;z<=cz+1;z++){
                for(const q of grid.get(x+','+z)||[]){
                    if(s-q.s<L+15||Math.abs(y-q.y)>2.8||Math.hypot(p.x-q.x,p.z-q.z)>=R)continue;
                    // Terminal switches and berths have their own lock.
                    if(node!==undefined&&node===q.node)continue;
                    const key=q.visit+':'+visit;
                    let c=pairs.get(key);
                    if(!c){c={a0:q.s,a1:q.s,b0:s,b1:s};pairs.set(key,c);}
                    else {c.a0=Math.min(c.a0,q.s);c.a1=Math.max(c.a1,q.s);c.b0=Math.min(c.b0,s);c.b1=Math.max(c.b1,s);}
                }
            }
            const key=cx+','+cz;if(!grid.has(key))grid.set(key,[]);grid.get(key).push({...p,s,y,visit,node});
        }
        return [...pairs.values()].map(c=>({a0:Math.max(0,c.a0-25),a1:Math.min(route.total,c.a1+25),b0:Math.max(0,c.b0-25),b1:Math.min(route.total,c.b1+25)}));
    }
    function terminalZones(route){
        if(!route.useNetwork)return [];
        const L=route.trainLength;
        return route.turnbackStops.filter(st=>st.bufferStop).map(st=>{
            const term=route.network.terminals.get(st.node??st.id);
            const a=Route.networkVisit(route,Math.max(0,st.s-.001)),b=Route.networkVisit(route,Math.min(route.total,st.s+.001));
            const ar=a.lane.to===(st.node??st.id)?a.lane.terminalApproaches[1]:null,br=b.lane.from===(st.node??st.id)?b.lane.terminalApproaches[0]:null;
            const arScale=ar?(a.hi-a.lo)/a.lane.length:1,brScale=br?(b.hi-b.lo)/b.lane.length:1;
            return {st,count:term?.count||1,enter:st.s-(ar?.reach||0)*arScale-14,
                parkedFrom:st.s-(ar?.length||0)*arScale+L+5,parkedTo:st.s+(br?br.length*brScale-5:.01),
                exit:st.s+((br?.reach||0)+L)*brScale+14};
        });
    }
    const berthAt=(train,z)=>train?.berths?.[z.st.s]||0;
    const inside=(train,z)=>!!train&&train.s>=z.enter&&train.s<=z.exit;
    const parked=(train,z)=>inside(train,z)&&train.s>=z.parkedFrom&&train.s<=z.parkedTo&&train.speed<.3;
    const occupying=(ops,train,z)=>ops.terminals.find(q=>q.st.id===z.st.id&&inside(train,q));
    // The route is locked before entering the turnout. A second berth is
    // granted only if the leader is stopped completely behind the throat.
    function dispatch(ops,player,lead){
        if(!player||!lead?.active)return;
        player.berths||={};lead.berths||={};
        for(const z of ops.terminals){
            if(z.count<2||player.s<z.enter-26||player.s>=z.enter||player.berths[z.st.s]!==undefined)continue;
            const other=occupying(ops,lead,z);
            if(other&&parked(lead,other)&&(lead.doors||lead.turnbackPending!=null)){
                player.berths[z.st.s]=(berthAt(lead,other)+1+(z.count===3&&player.turnbacks%2?1:0))%z.count;
            }
        }
    }
    // The train body is rendered as rigid cars. Use the same car samples
    // to reject physical overlap even when itinerary distances disagree.
    function physicalOverlap(route,a,b){
        if(!a||!b?.active)return false;
        const pose=(train,s)=>Route.trafficPoseAt(route,train,s);
        const p=pose(a,a.s),q=pose(b,b.s),L=route.trainLength;
        if(Math.hypot(p.x-q.x,p.z-q.z)>2*L+20)return false;
        function cars(t){
            const arr=[];
            for(const {unit,offset} of Route.fleet.unitsFor(route,t)){
                const mid=t.s-offset,c=pose(t,mid),u=pose(t,mid-unit.poseHalf),v=pose(t,mid+unit.poseHalf),n=Math.hypot(v.x-u.x,v.z-u.z)||1;
                arr.push({x:c.x,z:c.z,y:Route.elevation(route,Route.trafficTrackS(route,t,mid)),fx:(v.x-u.x)/n,fz:(v.z-u.z)/n,
                    halfLength:unit.bodyLength/2,halfWidth:unit.width/2+(unit.legacy?0:.08),height:unit.height});
            }
            return arr;
        }
        for(const u of cars(a))for(const v of cars(b)){
            if(u.y-v.y>v.height||v.y-u.y>u.height||
                Math.hypot(u.x-v.x,u.z-v.z)>Math.hypot(u.halfLength,u.halfWidth)+Math.hypot(v.halfLength,v.halfWidth)+1.2)continue;
            const axes=[[u.fx,u.fz],[-u.fz,u.fx],[v.fx,v.fz],[-v.fz,v.fx]];
            const projected=(c,x,z)=>c.halfLength*Math.abs(c.fx*x+c.fz*z)+c.halfWidth*Math.abs(-c.fz*x+c.fx*z);
            if(axes.every(([x,z])=>Math.abs((u.x-v.x)*x+(u.z-v.z)*z)<projected(u,x,z)+projected(v,x,z)))return true;
        }
        return false;
    }
    function build(route){
        const profile={...PROFILES[route.category]||PROFILES.unassigned};
        if(route.fleet.speed)profile.max=Math.min(profile.max,route.fleet.speed);
        if(route.fleet.accel)profile.accel=route.fleet.accel;
        if(route.fleet.brake)profile.brake=route.fleet.brake;
        const spacing=Math.max(150,route.trainLength+50);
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
        return {profile,spacing,limits,envelope,route,conflicts:physicalConflicts(route),terminals:terminalZones(route)};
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
        if(lead.returning){
            const c=ops.route.terminalReturn;
            if(c?.kind==='same-track')return boundary<=Route.trafficTrackS(ops.route,lead,lead.s-c.length)&&boundary+ops.spacing>=Route.trafficTrackS(ops.route,lead)?'stop':'clear';
            return c&&Route.trafficTrackS(ops.route,lead,lead.s-c.length)>c.lo&&boundary<=c.hi&&boundary+ops.spacing>=c.lo?'stop':'clear';
        }
        const rear=lead.s-ops.route.trainLength,front=lead.s;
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
    function authority(ops,s,lead,player=null){
        let next=nextSignal(ops,s,lead);
        let stop=Infinity;
        if(lead?.active&&lead.returning){
            const c=ops.route.terminalReturn;
            // The complete returning consist must clear BOTH switch
            // diagonals before an arriving train may enter the throat.
            if(c?.kind==='same-track'){
                stop=Route.trafficTrackS(ops.route,lead)-25;
                next={s:stop,aspect:'stop',distance:stop-s};
            }else if(c&&Route.trafficTrackS(ops.route,lead,lead.s-c.length)>c.lo-5){
                stop=c.lo-10;next={s:stop,aspect:'stop',distance:stop-s};
            }
        }else if(lead&&lead.active){
            // Protect the rear of the leading train even on a very short
            // block or when it is in the same block as the player.
            stop=lead.s-ops.route.trainLength-25;
            const c=ops.route.terminalReturn;
            if(c&&c.kind!=='same-track'&&lead.s>=c.lo)stop=Math.min(stop,c.lo-10);
            let separate=false;
            // Terminal occupancy is physical, including different visits
            // at the start/end seam. Reserve the throat until the train's
            // rear clears it. Opposite berthed trains may coexist.
            for(const z of ops.terminals){
                if(s>z.exit||s<z.enter-ops.spacing*4)continue;
                const other=occupying(ops,lead,z);if(!other)continue;
                const different=z.count>1&&player?.berths?.[z.st.s]!==undefined&&berthAt(player,z)!==berthAt(lead,other);
                if(different&&s<=z.st.s&&(s>=z.parkedFrom||lead.s>=other.parkedFrom&&lead.s<=other.parkedTo)){separate=true;stop=Infinity;next={s:z.st.s,aspect:'clear',distance:z.st.s-s};}
                else if(different&&s>z.st.s&&s<=z.parkedTo){separate=true;stop=z.parkedTo;}
                else if(s<z.enter)stop=Math.min(stop,z.enter-1);
            }
            const L=ops.route.trainLength;
            for(const c of ops.conflicts){
                if(s<c.a0&&lead.s>=c.a0&&lead.s-L<=c.b1)stop=Math.min(stop,c.a0-1);
            }
            if(!separate&&next.s!==null){
                for(let b=next.s;b<ops.route.total&&b<=next.s+ops.spacing*3;b+=ops.spacing){
                    if(signalAspect(ops,b,lead)==='stop'){stop=Math.min(stop,b-4);break;}
                }
            }
        }
        if(Number.isFinite(stop)&&stop>=s&&stop-s<ops.spacing&&
            (next.s===null||stop<next.s-4))return {next:{s:stop,aspect:'stop',distance:stop-s},stop,remaining:stop-s};
        return {next,stop,remaining:stop-s};
    }
    function stopSpeed(distance,margin=.8){
        if(!Number.isFinite(distance))return Infinity;
        if(distance<=margin)return 0;
        return Math.sqrt(2*.64*Math.max(0,distance-margin));
    }
    function targetSpeed(ops,s,station,lead,player=null){
        const auth=authority(ops,s,lead,player);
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
        const grade=clamp((Route.elevation(ops.route,Route.trafficTrackS(ops.route,train,train.s+5))-Route.elevation(ops.route,Route.trafficTrackS(ops.route,train,train.s-5)))/10,-.035,.035);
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
        const d=ops.route.stopTargets,trainLength=ops.route.trainLength;
        if(ops.route.total-start<trainLength+170)return null;
        // Prefer a stationary train at a platform a safe distance ahead.
        const next=nextSignal(ops,start,null);
        if(next.s===null)return null;
        const min=Math.max(start+trainLength+55,next.s+trainLength+8);
        if(min>=ops.route.total-10)return null;
        const unsafe=front=>ops.conflicts.some(c=>start>=c.a0&&start-trainLength<=c.a1&&front>=c.b0&&front-trainLength<=c.b1);
        const i=Route.upperTarget(ops.route,min);
        if(i<d.length&&d[i]-start<365&&i<d.length-1&&!ops.route.stops[i].turnback&&!unsafe(d[i]))
            return {s:d[i],speed:0,accel:0,target:i+1,dwell:ops.profile.dwell+5,doors:true,doorAnim:1,active:true,finishing:false,turnbackPending:null};
        const front=Math.min(ops.route.total-5,Math.max(min,start+trainLength+150));
        // Do not initialize a train halfway through a terminal's shared
        // throat or on its returning lane while the player is approaching.
        if(unsafe(front)||ops.route.turnbackStops.some(st=>st.s>start&&Math.abs(front-st.s)<trainLength+135))return null;
        return {s:front,speed:0,accel:0,target:Route.upperTarget(ops.route,front),dwell:0,doors:false,doorAnim:0,active:true,finishing:false,turnbackPending:null};
    }
    function leadConflictStop(ops,lead,player){
        if(!player)return Infinity;
        let stop=Infinity,L=ops.route.trainLength;
        for(const z of ops.terminals){
            if(!inside(player,z)&&!(player.berths?.[z.st.s]!==undefined&&player.s>=z.enter-26&&player.s<z.enter))continue;
            for(const other of ops.terminals){
                if(other.st.id!==z.st.id||lead.s>other.exit)continue;
                const alt=z.count>1&&player.berths?.[z.st.s]!==undefined&&berthAt(player,z)!==berthAt(lead,other);
                if(alt&&lead.s>=other.parkedFrom&&lead.s<=other.parkedTo&&player.s<z.parkedFrom){
                    stop=Math.min(stop,other.parkedTo);
                }else if(!alt&&lead.s<other.enter&&lead.s>other.enter-ops.spacing*4)stop=Math.min(stop,other.enter-1);
            }
        }
        for(const c of ops.conflicts){
            if(lead.s<c.b0&&player.s>=c.a0&&player.s-L<=c.a1)stop=Math.min(stop,c.b0-1);
        }
        return stop;
    }
    function updateReturningLead(ops,lead,dt,player){
        const route=ops.route,c=route.terminalReturn,T=route.total;
        if(lead.returnParked)return;
        const station=(c.kind==='same-track'?route.stopD:route.reverseStopTargets)[lead.returnIndex],physical=Route.trafficTrackS(route,lead);
        const goal=2*T-Math.max(c.limit,station??c.limit);
        if(goal-lead.s<=1.3&&lead.speed<.28){
            const old=lead.s;lead.s=goal;
            if(player&&physicalOverlap(route,player,lead)){lead.s=old;return;}
            lead.speed=0;lead.accel=0;lead.doors=true;lead.dwell=ops.profile.dwell+3;
            if(goal>=2*T-c.limit-.001||lead.returnIndex<=0)lead.returnParked=true;
            else lead.returnIndex--;
            return;
        }
        const old=lead.s,throat=physical>c.lo-c.length-8;
        const hold=c.kind==='same-track'&&player?Math.max(old,2*T-player.s-25):Infinity;
        const desired=Math.min(limitAt(ops,physical)-.25,throat?12*MPH:Infinity,stopSpeed(goal-lead.s),stopSpeed(hold-lead.s));
        stepMotion(ops,lead,autoNotch(lead.speed,Math.max(0,desired)),dt);
        if(lead.s>=Math.min(goal,hold)){lead.s=Math.min(goal,hold);lead.speed=0;lead.accel=0;}
        if(player&&physicalOverlap(route,player,lead)){lead.s=old;lead.speed=0;lead.accel=0;}
    }
    function updateLead(ops,lead,dt,player=null){
        if(!lead||!lead.active)return;
        let goal=lead.doors?1:0;
        lead.doorAnim=clamp(lead.doorAnim+Math.sign(goal-lead.doorAnim)*Math.min(Math.abs(goal-lead.doorAnim),dt*1.8),0,1);
        if(lead.doors){
            lead.dwell-=dt;
            if(lead.dwell<=0){lead.doors=false;if(lead.finishing&&!ops.route.terminalReturn){lead.active=false;return;}}
            return;
        }
        if(lead.doorAnim>.025)return;
        if(lead.returning){updateReturningLead(ops,lead,dt,player);return;}
        if(lead.finishing&&ops.route.terminalReturn){
            if((lead.endCabDelay=(lead.endCabDelay??3)-dt)>0)return;
            const c=ops.route.terminalReturn,old=lead.s;
            // The new front is the old rear; retain the occupied track.
            lead.s=2*ops.route.total-old+c.length;lead.returning=true;lead.consistReversed=!lead.consistReversed;
            if(player&&physicalOverlap(ops.route,player,lead)){lead.s=old;lead.returning=false;lead.consistReversed=!lead.consistReversed;return;}
            lead.finishing=false;lead.returnIndex=ops.route.stopD.length-2;lead.speed=0;lead.accel=0;
            return;
        }
        if(lead.turnbackPending!=null){
            if((lead.turnbackDelay-=dt)>0)return;
            const old=lead.s;lead.s=Route.turnbackDeparture(ops.route,lead.turnbackPending,lead.s);lead.consistReversed=!lead.consistReversed;
            if(player&&physicalOverlap(ops.route,player,lead)){lead.s=old;lead.consistReversed=!lead.consistReversed;return;}
            lead.turnbackPending=null;lead.speed=0;lead.accel=0;return;
        }
        const d=ops.route.stopTargets,station=d[lead.target];
        if(lead.target>=d.length){lead.active=false;return;}
        if(station-lead.s<=1.3&&lead.speed<.28&&station<=leadConflictStop(ops,lead,player)){
            const old=lead.s;lead.s=station;if(player&&physicalOverlap(ops.route,player,lead)){lead.s=old;return;}
            lead.s=station;lead.speed=0;lead.accel=0;lead.doors=true;lead.dwell=ops.profile.dwell+3;
            const visit=lead.target++;lead.finishing=lead.target>=d.length;
            if(!lead.finishing&&ops.route.stops[visit].turnback){lead.turnbackPending=visit;lead.turnbackDelay=2;}
            return;
        }
        const hold=leadConflictStop(ops,lead,player),old=lead.s;
        stepMotion(ops,lead,autoNotch(lead.speed,Math.min(targetSpeed(ops,lead.s,station,null),stopSpeed(hold-lead.s,1.2))),dt);
        if(lead.s>hold){lead.s=Math.max(old,hold-.1);lead.speed=0;lead.accel=0;}
        if(player&&physicalOverlap(ops.route,player,lead)){lead.s=old;lead.speed=0;lead.accel=0;}
        // Low-speed final approach is deliberately clamped to the stopping
        // marker. This also handles extremely close authored stations.
        if(lead.s>=station){lead.s=station;lead.speed=0;lead.accel=0;}
    }
    return {MPH,build,dispatch,physicalOverlap,limitAt,permittedAt,signalAspect,nextSignal,authority,stopSpeed,targetSpeed,autoNotch,stepMotion,createLead,updateLead};
});
