/* Saved route terrain controls and the direction-independent ramp planner.
 * Positions are percentages of the sampled track distance between two
 * consecutive physical station visits, not coordinates or passenger stops. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.BNSDriveTerrain=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
    'use strict';
    const heights=Object.freeze({overground:0,underground:-8,elevated:9,street:0,open_cut:-4.5});
    const names=Object.freeze({overground:'Overground',underground:'Underground',elevated:'Elevated',street:'Street running',open_cut:'Open cut'});
    const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
    const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
    const key=(a,b)=>a<b?a+':'+b:b+':'+a;
    const environment=v=>typeof v==='string'&&Object.hasOwn(heights,v);
    function validEntry(v){
        return !!v&&Number.isInteger(v.from)&&v.from>=0&&Number.isInteger(v.to)&&v.to>=0&&v.from!==v.to&&
            Number.isInteger(v.position)&&v.position>=0&&v.position<=100&&Number.isInteger(v.ramp)&&
            (v.ramp===0||v.ramp>=20&&v.ramp<=5000)&&['smooth','hillside'].includes(v.style);
    }
    function validList(list,stations){
        return Array.isArray(list)&&list.length<=4096&&list.every(v=>validEntry(v)&&(!stations||stations[v.from]&&stations[v.to]))&&
            new Set(list.map(v=>key(v.from,v.to))).size===list.length;
    }
    function oriented(v,from,to){
        return v&&validEntry(v)&&key(v.from,v.to)===key(from,to)?
            {...v,from,to,position:v.from===from?v.position:100-v.position}:{from,to,position:50,ramp:0,style:'smooth'};
    }
    const guard=(platformHalf,servingLength,requestedLength)=>Math.max(platformHalf||0,(servingLength||0)/2+4,(requestedLength||0)/2,20)+5;
    // Fit the requested transition and ramp entirely between two protected
    // station zones. Very short sections retain as much level deck as fits
    // and report a constraint instead of introducing a height discontinuity.
    function plan(lo,hi,from,to,fromY,toY,guardA,guardB,config){
        const span=hi-lo;if(!(span>0)||!environment(from)||!environment(to)||from===to)return null;
        const gA=Math.min(span*.42,guardA),gB=Math.min(span*.42,guardB),left=lo+gA,right=hi-gB,room=right-left;
        const style=config?.style==='hillside'?'hillside':'smooth',requested=lo+span*(config?.position??50)/100;
        const margin=Math.min(2,room*.1),at=clamp(requested,left+margin,right-margin);
        const target=config?.ramp||Math.min(room,style==='hillside'?Math.max(60,Math.abs(toY-fromY)*25):Math.max(180,Math.abs(toY-fromY)*45,room*.55));
        const length=clamp(target,Math.min(1,room),room),rampLo=clamp(at-length/2,left,right-length),rampHi=rampLo+length;
        const result={lo,hi,at,requested,rampLo,rampHi,from,to,fromY,toY,style,
            constrained:Math.abs(at-requested)>.01||length+0.01<target||gA+.01<guardA||gB+.01<guardB};
        // A daylight portal to a street/above-ground line can be below
        // street level. Keep the exposed ramp in a trench until it clears
        // the ground plane. Otherwise a sheet of terrain covers the train.
        if((fromY<-.65)!==(toY<-.65)){
            let a=rampLo,b=rampHi;
            for(let i=0;i<28;i++){const m=(a+b)/2;if((grade(result,m)<-.65)===(fromY<-.65))a=m;else b=m;}
            result.surfaceAt=(a+b)/2;
        }
        return result;
    }
    function grade(t,s){return t.fromY+(t.toY-t.fromY)*smooth((s-t.rampLo)/(t.rampHi-t.rampLo));}
    function kind(t,s){
        const before=s<t.at,env=before?t.from:t.to,target=before?t.fromY:t.toY;
        return env!=='underground'&&env!=='open_cut'&&target>=-.65&&grade(t,s)<-.65?'open_cut':env;
    }
    function daylight(t,s){
        if((t.from==='underground')===(t.to==='underground'))return undefined;
        const reach=t.style==='hillside'?8:38,w=smooth((s-t.at+reach)/(reach*2));
        return t.from==='underground'?w:1-w;
    }
    function distances(path,symmetric=false){
        const cos=Math.max(.001,Math.cos(path[0][0]*Math.PI/180)),out=[0];
        for(let i=1;i<path.length;i++){
            const scale=symmetric?Math.max(.001,Math.cos((path[i][0]+path[i-1][0])*Math.PI/360)):cos;
            out.push(out[i-1]+Math.hypot((path[i][1]-path[i-1][1])*111320*scale,(path[i][0]-path[i-1][0])*111132));
        }
        return out;
    }
    // Use a direction-symmetric metric for the user's percentage, then
    // map the same sampled physical point into the drive's metric axis.
    function metricPosition(a,b,position,symmetric,projected){
        const target=symmetric[a]+(symmetric[b]-symmetric[a])*position/100;
        let lo=a,hi=b;while(hi-lo>1){const m=(lo+hi)>>1;if(symmetric[m]<=target)lo=m;else hi=m;}
        const f=clamp((target-symmetric[lo])/Math.max(.000001,symmetric[hi]-symmetric[lo]),0,1);
        return projected[lo]+(projected[hi]-projected[lo])*f;
    }
    function pointAt(path,d,s){
        let lo=0,hi=d.length-1;
        while(hi-lo>1){const m=(lo+hi)>>1;if(d[m]<=s)lo=m;else hi=m;}
        const f=clamp((s-d[lo])/Math.max(.000001,d[hi]-d[lo]),0,1);
        return path[lo].map((p,i)=>p+(path[hi][i]-p)*f);
    }
    return {heights,names,environment,key,validEntry,validList,oriented,guard,plan,grade,kind,daylight,distances,metricPosition,pointAt};
});
