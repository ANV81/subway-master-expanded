/* Fleet foundation: original simulator profiles, not engineering drawings.
 * Dimensions are nominal metre envelopes until individual drawings are verified.
 * Length is coupling pitch; a section is a rigid part of an articulated vehicle. */
(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.BNSDriveFleet=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
    'use strict';
    const ft=n=>n*.3048;
    const frozen=x=>Object.freeze(x);
    const rgb=(r,g,b)=>frozen([r,g,b]);
    const paint={steel:rgb(.68,.72,.73),blue:rgb(.12,.29,.51),red:rgb(.72,.12,.16),
        yellow:rgb(.94,.72,.15),nj:rgb(.23,.30,.35),black:rgb(.12,.16,.19)};
    function unit(id,role,pitch,width,height,sill,doors,options={}){
        const gap=options.gap??.32,bodyLength=pitch-gap;
        const doorWidth=options.doorWidth??1.28;
        const positions=Array.isArray(doors)?doors:Array.from({length:doors},(_,i)=>(i-(doors-1)/2)*bodyLength/(doors+1));
        const pivots=options.pivots??[-bodyLength*.34,bodyLength*.34];
        return frozen({id,role,pitch,width,height,sill,bodyLength,doorWidth,
            doors:frozen(positions.map(z=>frozen({z,width:doorWidth,sill,leaves:options.leaves??2}))),
            bogies:frozen(pivots),poseHalf:options.poseHalf??Math.max(1.2,bodyLength*.38),
            color:options.color??paint.blue,pantograph:options.pantograph??false,
            decks:options.decks??1,gangway:options.gangway??false,
            cab:role==='cab'||role==='locomotive',family:options.family??'metro',
            driverless:options.driverless??false,panoramicEnds:options.panoramicEnds??null,
            runningGear:options.runningGear??'rail',doorHeight:options.doorHeight??null,
            confidence:options.confidence??'nominal',legacy:options.legacy??false});
    }
    const catalog=Object.create(null),specs=Object.create(null);
    function add(id,label,category,units,options={}){
        const entry=frozen({id,label,category,units:frozen(units.slice()),vehicles:options.vehicles??units.length,
            platform:options.platform??'high',speed:options.speed,accel:options.accel,brake:options.brake,
            guideway:options.guideway??'rail',sharedBogie:options.sharedBogie??false,
            reference:options.reference??'Fleet master reference, 2027-01-01',preview:true});
        catalog[id]=entry;return entry;
    }
    function family(id,pitch,width,height,sill,doors,opts={}){
        const cab=unit(id+'-cab','cab',pitch,width,height,sill,doors,opts),
            mid=unit(id+'-mid','intermediate',pitch,width,height,sill,doors,opts);
        specs[id]=frozen({cab,mid});return specs[id];
    }
    const block=(f,n)=>[f.cab,...Array(n-2).fill(f.mid),f.cab];
    const pair=(f,n)=>Array.from({length:n},()=>[f.cab,f.cab]).flat();
    function metro(id,label,length,width,doors,counts,opts={}){
        const f=family(id,ft(length),ft(width),opts.height??3.45,1.14,doors,opts);
        for(const n of counts){
            let formation=n===10?block(f,5).concat(block(f,5)):n===8?block(f,4).concat(block(f,4)):
                n===11?block(f,5).concat(block(f,6)):block(f,n);
            add(id+'-'+n,label+' · '+n+' cars',opts.category??'subway',formation);
        }
    }
    metro('r62a','R62A',51+4/12,8.75,3,[5,10],{color:paint.steel});
    metro('r142','R142',51+4/12,8.75,3,[5,10]);
    metro('r188','R188',51+4/12,8.75,3,[11]);
    metro('r46','R46',75,10,4,[4,8],{color:paint.black});
    metro('r68','R68',75,10,4,[4,8],{color:paint.steel});
    metro('r160','R160',60.5,10,4,[4,5,8,10],{color:paint.black});
    metro('r211a','R211A',60.21,10,4,[5,10],{doorWidth:1.4732,color:paint.black});
    metro('r211t','R211T',60.21,10,4,[5,10],{doorWidth:1.4732,gangway:true,color:paint.black});
    metro('r211s','R211S (SIR)',60.21,10,4,[5],{doorWidth:1.4732,category:'sir',color:paint.black});
    metro('pa5','PATH PA5',51,9.2,3,[6,8,9],{color:paint.blue});
    // Exact total lengths of the two Kinki Sharyo families are documented;
    // section lengths/door offsets are illustrative, pending dimensioned drawings.
    function light(id,label,n){
        const total=ft(n===3?90:127),end=n===3?10.1:9.8,
            remainder=(total-2*end)/(n-2);
        const shape=Array.from({length:n},(_,i)=>{
            const isEnd=i===0||i===n-1,pitch=isEnd?end:remainder;
            return unit(id+'-'+i,isEnd?'cab':'articulated',pitch,2.679,3.74,.35,isEnd?2:(n===5&&i===2?2:0),{
                gap:.18,doorWidth:1.25,color:paint.nj,poseHalf:pitch*.34,
                pivots:isEnd||n===3||i===1||i===3?[0]:[],pantograph:i===Math.floor(n/2),family:'light',gangway:true});
        });
        add(id,label+' · '+n+' sections','light_rail',shape,{platform:'low',vehicles:1,speed:35,accel:1.2,brake:1.18,
            reference:'Kinki Sharyo NJT technical sheet + NJDOT NLR engineering summary'});
        add(id+'-double',label+' · 2 × '+n+' sections','light_rail',shape.concat(shape),{platform:'low',vehicles:2,speed:35,accel:1.2,brake:1.18});
    }
    for(const n of [3,5]){light('hblr-'+n,'Hudson-Bergen Kinki Sharyo',n);light('nlr-'+n,'Newark Kinki Sharyo',n);}
    // JFK: manufacturer ART data sheet (17.602 m over couplers, 3.2 m
    // overall width, 3.810 m height, 1.118 m floor, 1.83 m doorway).
    // Independent, non-articulated, double-ended, unattended vehicles.
    const jfk=unit('jfk-airtrain','passenger',17.602,3.20,3.810,1.118,[-4.45,4.45],{
        driverless:true,panoramicEnds:'both',runningGear:'lim',family:'airport',
        gap:.34,pivots:[-6,6],poseHalf:6,doorWidth:1.83,doorHeight:1.91,color:paint.blue,
        confidence:'manufacturer envelope; door offsets illustrative'});
    for(const n of [1,2,3,4])add('jfk-airtrain-'+n,'JFK AirTrain ART 200 · '+n+' '+(n===1?'car':'cars'),
        'airtrain',Array(n).fill(jfk),{guideway:'lim',speed:62,accel:1.34,brake:1,
        reference:'Bombardier ART JFK technical characteristics / TRB LRT News'});
    // EWR: PANYNJ 100 ft six-car, seven-bogie permanently coupled Von
    // Roll Mk III. The individual pitches and floor/width/height below are
    // representative estimates, not verified drawings. Five shared bogies
    // are drawn between sections; the two outer bogies belong to end cars.
    const ewrEndPitch=5.55,ewrMidPitch=(ft(100)-2*ewrEndPitch)/4;
    const ewrOptions={driverless:true,runningGear:'monorail',family:'airport',color:paint.red,
        gap:.16,doorWidth:1.06,doorHeight:1.78,confidence:'100 ft consist verified; section envelope nominal'};
    const ewrEnd=unit('ewr-airtrain-cab','cab',ewrEndPitch,2.06,2.85,.50,[0],{
        ...ewrOptions,panoramicEnds:'outer',pivots:[ewrEndPitch/2-.42]});
    const ewrMid=unit('ewr-airtrain-mid','intermediate',ewrMidPitch,2.06,2.85,.50,[0],{
        ...ewrOptions,pivots:[]});
    add('ewr-airtrain-6','Newark AirTrain Von Roll Mk III · 6 cars','airtrain',
        [ewrEnd,...Array(4).fill(ewrMid),ewrEnd],{guideway:'straddle',sharedBogie:true,speed:25,accel:.75,brake:.9,
        reference:'PANYNJ EWR Program Briefing Book / 2026 Final EA'});
    function emu(id,label,opts={}){
        const f=family(id,ft(85),opts.width??3.20,opts.height??3.95,1.14,[-7.7,7.7],{
            family:'commuter',leaves:1,color:opts.color??paint.blue,pantograph:opts.pantograph,doorWidth:1.02});
        for(const n of [4,8])add(id+'-'+n,label+' · '+n+' cars','commuter_rail',pair(f,n/2),{speed:opts.speed??65,accel:.83,brake:1});
        return f;
    }
    emu('m3a','Metro-North M3A');emu('m7a','Metro-North M7A');emu('m8','Metro-North M8',{color:paint.red,height:4.12,pantograph:true});
    emu('m3','LIRR M3',{color:paint.yellow});emu('m7','LIRR M7',{color:paint.yellow});emu('m9','LIRR M9',{color:paint.yellow});
    emu('arrow3','NJT Arrow III',{color:paint.nj,height:4.28,pantograph:true});
    function coach(id,width,height,doors,opts={}){
        const cab=unit(id+'-cab','cab',ft(85),width,height,1.14,doors,{family:'commuter',...opts}),
            mid=unit(id+'-trailer','trailer',ft(85),width,height,1.14,doors,{family:'commuter',...opts});
        return {cab,mid};
    }
    function loco(id,length,width,height,opts={}){
        return unit(id,'locomotive',ft(length),width,height,1.14,0,{family:'locomotive',color:paint.nj,...opts});
    }
    const shore=coach('shoreliner',3.2,3.92,[-9,9],{color:paint.blue,leaves:1}),
        c3=coach('c3',3.0,4.40,[-9,9],{decks:2,color:paint.yellow,leaves:1}),
        comet=coach('comet5',3.2,3.98,[-9,0,9],{color:paint.nj,leaves:1}),
        multi=coach('multilevel',3.048,4.42,[-9.2,-5.2,5.2,9.2],{decks:2,color:paint.nj,leaves:1});
    function push(id,label,l,coaches,n){
        add(id,label+' · '+n+' coaches + locomotive','commuter_rail',[l,...Array(n-1).fill(coaches.mid),coaches.cab],
            {speed:65,accel:.62,brake:.96,vehicles:n+1});
    }
    push('p32-shoreliner','P32AC-DM / Shoreliner',loco('p32ac-dm',69,3.1,4.37,{color:paint.blue}),shore,5);
    push('sc42-shoreliner','SC42-DM / Shoreliner',loco('sc42-dm',71,3.1,4.4,{color:paint.blue}),shore,5);
    push('de30-c3','DE30AC / C3',loco('de30ac',75,3.07,4.41,{color:paint.yellow}),c3,5);
    push('dm30-c3','DM30AC / C3',loco('dm30ac',75,3.07,4.41,{color:paint.yellow}),c3,5);
    push('alp46-multi','ALP-46 / MultiLevel',loco('alp46',64,2.95,4.48,{pantograph:true}),multi,6);
    push('alp45-multi','ALP-45DP / MultiLevel',loco('alp45dp',71.52,2.95,4.40,{pantograph:true}),multi,6);
    push('pl42-comet','PL42AC / Comet V',loco('pl42ac',69+10/12,3.25,4.7),comet,5);
    push('alp46-comet','ALP-46 / Comet V',loco('alp46',64,2.95,4.48,{pantograph:true}),comet,5);
    const legacy=unit('legacy','cab',16.65,2.94,3.55,1.14,[-4,0,4],{
        gap:.15,poseHalf:6.7,pivots:[-5.45,5.45],legacy:true});
    function valid(id){return typeof id==='string'&&(id==='legacy'||Object.hasOwn(catalog,id));}
    function mode(category,sir){return sir?'sir':category;}
    function matches(id,category,sir=false){return id==='legacy'||valid(id)&&catalog[id].category===mode(category,sir);}
    function options(category,sir=false){return Object.values(catalog).filter(f=>f.category===mode(category,sir));}
    function resolve(id,category,sir,legacyCount){
        if(id!=='legacy'&&matches(id,category,sir))return catalog[id];
        return frozen({id:'legacy',label:'Classic train',units:frozen(Array(legacyCount).fill(legacy)),vehicles:legacyCount,preview:false});
    }
    function layout(units,original=null){
        let cursor=0,cabs=0;
        const poses=units.map((unit,i)=>{
            const prior=original?.[units.length-1-i];
            const facing=prior?-prior.facing:unit.role==='locomotive'?1:
                unit.cab?(cabs++%2===0&&i!==units.length-1?1:-1):1;
            const mid=cursor+unit.pitch/2-(unit.legacy ? .175 : 0);
            const pose={unit,offset:mid,front:cursor,back:cursor+unit.pitch,
                facing,canonicalIndex:prior?.canonicalIndex??i,openFront:false,openBack:false};
            cursor+=unit.pitch;return pose;
        });
        for(let i=1;i<poses.length;i++){
            const a=poses[i-1],b=poses[i];
            // A pair of outward-facing cabs marks a separate set, not a gangway.
            if(a.unit.gangway&&b.unit.gangway&&!(a.unit.cab&&a.facing===-1&&b.unit.cab&&b.facing===1)){
                a.openBack=true;b.openFront=true;
            }
        }
        return frozen(poses.map(frozen));
    }
    function consist(fleet){
        const forward=layout(fleet.units),reverse=layout(fleet.units.slice().reverse(),forward);
        return frozen({fleet,forward,reverse,length:fleet.units.reduce((sum,u)=>sum+u.pitch,0)});
    }
    function unitsFor(route,train){
        const backward=Boolean(route.reverse)!==Boolean(train?.consistReversed);
        return backward?route.consist.reverse:route.consist.forward;
    }
    function isSir(name,bullet){return /^(?:SIRR?|Staten Island Railway)(?:$|[-\s])/i.test(String(name))||/^SI(?:RR?)?$/i.test(String(bullet||'').trim());}
    return frozen({catalog:frozen(catalog),valid,matches,options,resolve,consist,unitsFor,isSir});
});
