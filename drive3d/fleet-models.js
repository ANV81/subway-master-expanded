/* Reference-informed, original metre-scale fleet geometry. No third-party
 * meshes, game assets or photographs are distributed. Dimensions and fittings
 * not backed by factory drawings are representative, not engineering CAD. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BNSFleetModels=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const steel=[.67,.71,.73],bright=[.80,.82,.82],dark=[.10,.14,.17],rubber=[.065,.083,.09],
 blue=[.12,.34,.63],paleBlue=[.24,.48,.68],navy=[.08,.20,.39],orange=[.85,.36,.10],
 yellow=[.96,.74,.16],cream=[.86,.85,.77],white=[.90,.91,.87],red=[.72,.08,.12],
 grey=[.33,.37,.40],nj=[.22,.26,.30],floor=[.29,.32,.35],gold=[.91,.73,.30];
 const profile=(o)=>Object.freeze({body:steel,face:steel,band:null,stripe:null,seat:blue,wall:cream,
    floor,window:1.25,flutes:0,roof:'round',nose:'storm',saloon:'bench',...o});
 const styles=Object.freeze({
  r62a:profile({flutes:6,face:steel,seat:orange,altSeat:yellow,window:1.15,nose:'classic',roof:'round'}),
  r46:profile({flutes:5,face:dark,seat:orange,altSeat:yellow,window:1.5,nose:'classic',saloon:'mixed'}),
  r68:profile({flutes:5,face:steel,seat:orange,altSeat:yellow,window:1.45,nose:'classic',saloon:'mixed'}),
  r142:profile({face:steel,band:[.38,.41,.43],seat:paleBlue,nose:'storm',window:1.19}),
  r188:profile({face:steel,band:[.38,.41,.43],seat:paleBlue,nose:'storm',window:1.19}),
  r160:profile({face:dark,band:[.28,.31,.34],seat:paleBlue,nose:'blackmask',window:1.38}),
  r211a:profile({face:dark,band:dark,seat:blue,nose:'modern',window:1.53,wall:white,floor:[.28,.35,.43]}),
  r211t:profile({face:dark,band:dark,seat:blue,nose:'modern',window:1.53,wall:white,floor:[.28,.35,.43]}),
  r211s:profile({face:dark,band:dark,seat:blue,nose:'modern',window:1.53,wall:white,floor:[.28,.35,.43]}),
  pa5:profile({face:navy,band:[.31,.36,.42],stripe:blue,seat:paleBlue,nose:'blackmask',window:1.32}),
  hblr:profile({body:[.76,.77,.77],face:[.85,.84,.81],band:dark,stripe:nj,seat:navy,wall:white,
    nose:'lrv',roof:'flat',saloon:'light',window:1.18}),
  nlr:profile({body:[.74,.75,.75],face:[.83,.83,.81],band:dark,stripe:nj,seat:navy,wall:white,
    nose:'lrv',roof:'flat',saloon:'light',window:1.18}),
  'jfk-airtrain':profile({body:[.76,.79,.80],face:[.71,.74,.75],band:dark,stripe:blue,seat:[.19,.40,.68],
    wall:[.86,.88,.88],floor:[.28,.33,.37],nose:'jfk',saloon:'airport',window:1.68,roof:'round'}),
  'ewr-airtrain':profile({body:[.90,.89,.84],face:[.88,.88,.84],band:[.23,.17,.19],stripe:[.42,.08,.16],
    seat:[.60,.13,.20],wall:[.84,.82,.79],floor:[.40,.10,.16],nose:'ewr',saloon:'monorail',window:1.18,roof:'round'}),
  m3:profile({face:yellow,stripe:navy,flutes:6,seat:navy,nose:'commuterClassic',saloon:'three',window:1.12}),
  m3a:profile({face:navy,stripe:blue,flutes:6,seat:navy,nose:'commuterClassic',saloon:'three',window:1.12}),
  m7:profile({face:yellow,stripe:blue,band:dark,seat:navy,nose:'emu',saloon:'three',window:1.32}),
  m7a:profile({face:navy,stripe:blue,band:dark,seat:navy,nose:'emu',saloon:'three',window:1.32}),
  m8:profile({face:red,stripe:red,band:dark,seat:[.37,.12,.17],altSeat:[.42,.15,.20],nose:'emu',saloon:'three',window:1.36}),
  m9:profile({face:yellow,stripe:navy,band:dark,seat:blue,nose:'emuModern',saloon:'three',window:1.4}),
  arrow3:profile({face:steel,stripe:nj,flutes:5,seat:navy,nose:'commuterClassic',saloon:'three',window:1.12}),
  shoreliner:profile({face:navy,stripe:blue,flutes:5,seat:navy,nose:'commuterClassic',saloon:'three',window:1.22}),
  comet5:profile({face:steel,stripe:nj,band:dark,seat:navy,nose:'commuterClassic',saloon:'three',window:1.33}),
  c3:profile({face:yellow,stripe:navy,band:dark,seat:navy,nose:'emu',saloon:'two',window:1.28,roof:'flat'}),
  multilevel:profile({face:dark,stripe:nj,band:dark,seat:blue,nose:'multilevel',saloon:'two',window:1.30,roof:'flat'}),
  'p32ac-dm':profile({body:steel,face:navy,stripe:blue,nose:'genesis',roof:'flat',saloon:'engine'}),
  'sc42-dm':profile({body:steel,face:navy,stripe:blue,nose:'charger',roof:'flat',saloon:'engine'}),
  de30ac:profile({body:steel,face:yellow,stripe:navy,nose:'diesel',roof:'flat',saloon:'engine'}),
  dm30ac:profile({body:steel,face:yellow,stripe:navy,nose:'diesel',roof:'flat',saloon:'engine'}),
  alp46:profile({body:steel,face:nj,stripe:nj,nose:'electric',roof:'flat',saloon:'engine'}),
  alp45dp:profile({body:steel,face:nj,stripe:nj,nose:'dual',roof:'flat',saloon:'engine'}),
  pl42ac:profile({body:steel,face:nj,stripe:nj,nose:'diesel',roof:'flat',saloon:'engine'})
 });
 function key(u){return u.id.replace(/-(?:cab|mid|trailer)$/,'').replace(/^(hblr|nlr)-.*$/,'$1')}
 function style(u){const p=styles[key(u)];if(!p)throw Error('Missing fleet model '+u.id);return p;}
 const ground=.24;
 function dimensions(u){
   const half=u.bodyLength/2,deck=ground+u.sill,top=ground+u.height,
       shoulder=top-(style(u).roof==='round'?.34:.22),ceiling=u.family==='light'?Math.min(shoulder-.10,deck+2.30):shoulder-.10;
   const core=Math.max(.8,Math.min(...u.doors.map(d=>Math.abs(d.z)-d.width/2-.9),half-3.7));
   return {half,deck,top,shoulder,ceiling,lower:ground+.30,upper:top-2.03,core};
 }
 // Deform only the leading cab nose; passenger-body station interfaces,
 // coupling pitch and the rigid vehicle pose remain unchanged.
 function noseTransform(u){
   const p=style(u),d=dimensions(u);
   const shapes={jfk:[1.18,.075,.31],ewr:[.77,.10,.16],lrv:[1.4,.15,.43],modern:[.66,.055,.12],blackmask:[.45,.035,.05],
     emu:[.82,.06,.17],emuModern:[1.02,.09,.20],multilevel:[.60,.05,.13],
     genesis:[2.5,.14,.80],charger:[2.4,.17,.69],electric:[1.8,.12,.40],
     dual:[1.75,.11,.37],diesel:[1.65,.10,.28]};
   const config=(u.cab||u.panoramicEnds==='both')&&shapes[p.nose];
   if(!config)return (x,y,z)=>[x,y,z];
   const [length,taper,rake]=config;
   return (x,y,z)=>{
      const end=u.panoramicEnds==='both'&&z<0?-1:1,t=Math.min(1,Math.max(0,(end*z-d.half+length)/length));
      const v=Math.min(1,Math.max(0,(y-d.deck-.45)/(d.top-d.deck-.45)));
      return [x*(1-t*taper),y,z-end*t*v*rake];
   };
 }
 function interiorViews(u){
   if(u.legacy||u.family==='locomotive')return [];
   if(u.decks===2)return ['Lower','Upper','Vestibule'];
   if(u.panoramicEnds)return ['Saloon','Panorama'];
   return ['Saloon'];
 }
 function interiorPose(u,view='Saloon',hasCab=true){
   const d=dimensions(u),cab=hasCab&&!u.driverless?(u.family==='light'?1.35:1.50):.30;
   if(u.decks===2){
      if(view==='Vestibule')return {eye:[0,d.deck+1.45,-d.half+1.05],target:[0,d.deck+1.28,-d.core-.65]};
      const y=(view==='Upper'?d.upper:d.lower)+1.38;
      return {eye:[0,y,-d.core+.48],target:[0,y-.10,d.core-.35]};
   }
   const y=d.deck+Math.min(1.58,d.ceiling-d.deck-.21);
   if(view==='Panorama'&&u.panoramicEnds)return {eye:[0,y,d.half-1.15],target:[0,y-.08,d.half+12]};
   return {eye:[0,y,d.half-cab-.54],target:[0,y-.12,-d.half+.50]};
 }
 // Z spans that exclude the passenger doors. Used by wall panels and furniture.
 function spans(u,half){
   const result=[];let a=-half;
   for(const door of u.doors.slice().sort((x,y)=>x.z-y.z)){
      const b=door.z-door.width/2;
      if(b>a+.02)result.push([a,b]);
      a=door.z+door.width/2;
   }
   if(a<half-.02)result.push([a,half]);
   return result;
 }
 function draw(u,instance,api,opts={}){
   const p=style(u),d=dimensions(u),{half,deck,top,shoulder,ceiling,lower,upper,core}=d;
   const {box:B,quad:Q,glass:G,rod:R,beam:V,sign:S}=api;
   const w=u.width,xw=w/2-.052,cab=u.cab,engine=u.family==='locomotive',
       light=u.family==='light',double=u.decks===2,comm=u.family==='commuter',
       airport=u.family==='airport',mono=u.runningGear==='monorail';
   const wallMat=18,door=opts.door??0,doorSide=opts.doorSide??1;
   const boolOpen=e=>e===1?instance.openFront:instance.openBack;
   const sideBox=(s,y,z,h,l,c,m=6,th=.08)=>{if(h>.008&&l>.008)B(s*xw,y,z,th,h,l,c,m)};
   const roofColor=p.body,wallColor=p.wall,doorHeight=Math.min(u.doorHeight??2.04,shoulder-deck-.07);
   // Underframe, threshold and shaped roof. Bilevel wells are dropped between bogies.
   const base=double?lower:deck;
   B(0,Math.max(.32,base-.22),0,w*.84,.15,half*1.96,dark,1);
   if(!double&&!light&&!mono){
      for(const z of [-half*.22,half*.22]){
         B(0,.49,z,w*.62,Math.max(.09,base-.68),Math.min(2.4,half*.32),grey,1);
         B(w*.29,.55,z,.13,Math.max(.07,base-.75),Math.min(2.0,half*.27),dark,13);
      }
   }
   if(double){
     B(0,lower-.08,0,w*.92,.08,2*core,p.floor,wallMat);
     for(const e of [-1,1])B(0,deck-.08,e*(core+half)/2,w*.91,.08,half-core,p.floor,wallMat);
     B(0,upper-.08,0,w*.91,.08,2*core,p.floor,wallMat);
   }else B(0,deck-.085,0,w*.94,.085,2*half,p.floor,wallMat);
   const cross=[[-xw,shoulder],[-w*.43,top-.08],[-w*.27,top], [w*.27,top],[w*.43,top-.08],[xw,shoulder]];
   for(let i=1;i<cross.length;i++){
      const a=cross[i-1],b=cross[i];Q([a[0],a[1],-half],[b[0],b[1],-half],[b[0],b[1],half],[a[0],a[1],half],roofColor,13);
      for(const e of [-1,1])Q([0,shoulder,e*half],[a[0],a[1],e*half],[b[0],b[1],e*half],[0,shoulder,e*half],roofColor,6);
   }
   B(0,ceiling,0,w*.89,.055,2*half,wallColor,wallMat);
   const bodySpans=spans(u,half);
   // Individual glass openings with separate recessed frames and clear panes.
   function windowRow(s,a,b,y,h,desired){
      if(b-a<.29){sideBox(s,y,(a+b)/2,h,b-a,p.body);return}
      const length=b-a,n=Math.max(1,Math.round(length/(desired+.23))),pitch=length/n;
      const ww=Math.min(desired,pitch-.16),x=s*xw;
      if(ww<.19){sideBox(s,y,(a+b)/2,h,b-a,p.body);return}
      for(let i=0;i<n;i++){
         const z=a+(i+.5)*pitch;
         sideBox(s,y,z-pitch/2+(pitch-ww)/4,h,(pitch-ww)/2,p.band||p.body);
         sideBox(s,y,z+pitch/2-(pitch-ww)/4,h,(pitch-ww)/2,p.band||p.body);
         B(x,y,z,.10,.055,ww,dark);B(x,y+h-.055,z,.10,.055,ww,dark);
         for(const e of [-1,1]){
            B(x,y,z+e*(ww/2-.026),.10,h,.052,dark);
            B(s*(xw-.065),y,z+e*(ww/2+.026),.024,h,.045,wallColor,18);
         }
         G([x,y+.055,z-ww/2+.052],[x,y+.055,z+ww/2-.052],[x,y+h-.055,z+ww/2-.052],[x,y+h-.055,z-ww/2+.052]);
      }
   }
   // Horizontal solid wall courses plus structural mullions, not painted-on windows.
   function wallSpan(s,a,b,base,limit,rows){
      if(b-a<.015)return;
      let y=base; const mid=(a+b)/2,len=b-a;
      for(const row of rows){
         const [bottom,height]=row;
         if(bottom>y)sideBox(s,y,mid,bottom-y,len,p.body);
         windowRow(s,a,b,bottom,height,p.window);
         y=bottom+height;
      }
      sideBox(s,y,mid,limit-y,len,p.body);
      // Interior wall liners beneath and above windows.
      let last=base;
      for(const [bottom,height] of rows.concat([[limit,0]])){
         if(bottom-last>.03)B(s*(xw-.072),last,mid,.026,bottom-last,len,wallColor,wallMat);
         last=bottom+height;
      }
      if(p.stripe)B(s*(xw+.047),base+.14,mid,.017,.13,len,p.stripe);
      const signY=rows.length?rows.at(-1)[0]+rows.at(-1)[1]+.085:limit-.2;
      if(!comm&&len>1.35&&signY+.17<ceiling){
         B(s*(xw-.096),signY,mid,.025,.17,Math.min(len*.7,1.35),grey,18);
         B(s*(xw-.112),signY+.023,mid,.012,.124,Math.min(len*.66,1.28),white,18);
         B(s*(xw-.125),signY+.052,mid,.008,.023,Math.min(len*.52,1.06),p.seat,18);
      }
      for(let j=0;j<p.flutes;j++)B(s*(xw+.047),base+.075+j*.073,mid,.022,.022,len,[.47,.52,.54],6);
   }
   for(const s of [-1,1]){
      if(engine){
         const l=half*2;
         sideBox(s,deck,0,shoulder-deck,l,p.body);
         B(s*(xw+.048),deck+.22,0,.018,.20,l*.97,p.stripe||nj);
         for(let z=-half+1.0;z<half-2.6;z+=.55){
            B(s*(xw+.062),deck+.85,z,.027,.85,.40,dark,13);
            B(s*(xw+.080),deck+1.30,z,.014,.036,.36,grey);
         }
         B(s*(xw+.06),shoulder-.94,half-1.1,.025,.74,.91,[.13,.24,.31],7);
         continue;
      }
      for(const [a,b] of bodySpans){
         // Split the bilevel core from intermediate-floor vestibules.
         if(double){
            const cuts=[a,...[-core,core].filter(z=>z>a+.001&&z<b-.001),b];
            for(let i=1;i<cuts.length;i++){
               const lo=cuts[i-1],hi=cuts[i],isCore=Math.abs((lo+hi)/2)<core;
               wallSpan(s,lo,hi,isCore?lower:deck,shoulder,isCore?[[lower+.56,.80],[upper+.50,.72]]:[[deck+.57,.92]]);
            }
         }else {
            const winBottom=deck+(mono?.55:airport?.64:light?.72:.76),winH=Math.min(airport?1.17:light?1.10:.92,shoulder-winBottom-.16);
            wallSpan(s,a,b,deck,shoulder,[[winBottom,winH]]);
         }
      }
      for(const dd of u.doors){
         const z=dd.z,wide=dd.width,leaf=wide/dd.leaves,open=s===doorSide?door:0;
         const x=s*xw,dh=doorHeight,dy=deck+dh*.49,wh=Math.min(.80,dh*.38);
         sideBox(s,deck+dh,z,shoulder-deck-dh,wide,p.body);
         for(const e of [-1,1]){
            B(x,deck,z+e*(wide/2+.025),.13,dh,.055,dark);
            B(s*(xw-.10),deck,z+e*(wide/2+.06),.025,dh,.06,wallColor,wallMat);
         }
         B(0,deck-.016,z,w*.965,.033,wide,grey,6);
         for(let j=0;j<dd.leaves;j++){
            const sign=dd.leaves===1?(z<0?-1:1):j===0?-1:1;
            const pos=z-wide/2+leaf*(j+.5)+sign*open*(leaf+.015),px=x+(airport?s*open*.055:-s*open*.085),lw=leaf-.027;
            const ww=lw*.61;
            B(px,deck,pos,.085,dy-deck,lw,p.body,6);
            B(px,dy+wh,pos,.085,deck+dh-dy-wh,lw,p.body,6);
            for(const e of [-1,1])B(px,dy,pos+e*(lw+ww)/4,.085,wh,(lw-ww)/2,p.body,6);
            G([px+s*.006,dy,pos-ww/2],[px+s*.006,dy,pos+ww/2],[px+s*.006,dy+wh,pos+ww/2],[px+s*.006,dy+wh,pos-ww/2]);
            B(px+s*.05,deck+.10,pos,.017,.04,lw,grey);
         }
         B(s*(xw-.12),deck+dh+.045,z,.04,.08,wide*.75,white,8);
         // Route-information panel and door caution stripe inside the car.
         const infoY=deck+dh+.16;
         if(infoY+.11<ceiling){
            B(s*(xw-.10),infoY,z,.04,.115,wide*.83,dark,18);
            B(s*(xw-.126),infoY+.033,z,.014,.04,wide*.60,p.nose==='modern'?blue:gold,8);
         }
         B(s*(xw-.12),deck+.026,z,.055,.018,wide*.94,gold,18);
         if(comm)B(s*(xw-.09),deck-.15,z,.13,.13,wide*.88,grey,1);
         else {R([s*(xw-.17),deck+.20,z-wide/2-.12],[s*(xw-.17),deck+dh-.08,z-wide/2-.12],.019,bright,1,6);}
      }
      if(mono)for(const [a,b] of bodySpans)
         B(s*(xw+.05),deck+.02,(a+b)/2,.020,.25,b-a,[.42,.08,.16],6);
      if(p.nose==='jfk')for(const [a,b] of bodySpans)if(b-a>.8)
         B(s*(xw+.05),deck+.31,(a+b)/2,.025,.12,Math.min(b-a,1.60),blue,6);
      if(light||['multilevel','comet5','arrow3'].includes(key(u))) {
        // Original simplified NJT color flashes; no copied logos.
        for(const [j,c] of [[0,[.18,.34,.70]],[1,[.54,.21,.62]],[2,[.92,.42,.13]]])
           B(s*(xw+.054),deck+.31,half-1.5+j*.24,.018,.12,.24,c);
      }
   }
   // Headlight / marker / storm door arrangement varies by generation.
   function endFace(e){
      const z=e*half,front=e===1&&cab||u.panoramicEnds==='both',open=boolOpen(e);
      const fz=z+e*.046,face=front?p.face:p.body;
      const lead=u.driverless?opts.leadingEnd===e:opts.leading&&front,tail=u.driverless?opts.trailingEnd===e:opts.trailing&&front;
      const mark=lead?[1,.96,.75]:tail?[.85,.07,.045]:[.20,.22,.22];
      const center=open?w*.68:(front&&['lrv','genesis','charger','diesel','electric','dual','jfk','ewr'].includes(p.nose)?0:w*.29);
      const y=double?deck:deck,passHeight=Math.min(2.06,shoulder-y-.08);
      // Separate open gangway floor, ceiling and bellows, never a solid end wall.
      if(open){
         for(const side of [-1,1]){
            B(side*(w+center)/4,y,z,(w-center)/2,shoulder-y,.085,p.body,6);
            B(side*(center/2+.045),y,z,.09,passHeight,.115,rubber,13);
         }
         B(0,y+passHeight,z,center,shoulder-y-passHeight,.10,p.body,6);
         B(0,y-.075,z,center,.08,.10,grey,wallMat);
         B(0,y+passHeight,z,center,.09,.10,rubber);
         return;
      }
      const modern=['modern','blackmask','emu','emuModern','multilevel','lrv','charger','electric','dual','jfk','ewr'].includes(p.nose);
      const wy=y+(engine?1.22:airport?.52:light?.68:.83),wh=Math.max(.32,Math.min(engine?.92:airport?1.50:light?1.47:1.02,shoulder-wy-.22));
      // Build a genuine opening for the front windshield. Distinct center storm door
      // and twin side panes on subway and older commuter cars.
      if(front){
         const paneCenter=center?center/2:0,sidePane=(w*.87-center)/2;
         B(0,y,z,w,wy-y,.12,face,6);
         B(0,wy+wh,z,w,shoulder-wy-wh,.12,modern?dark:face,6);
         if(center){
            const midW=center*.79;
            B(0,y+.08,fz,center,passHeight,.035,modern?dark:steel,6);
            B(0,wy+.04,fz+e*.025,midW,wh-.09,.028,[.14,.27,.34],7);
            B(0,y+.45,fz+e*.035,center*.75,.046,.03,bright,1);
         }
         for(const s of [-1,1]){
            const x=s*(paneCenter+sidePane/2);
            B(s*w*.467,wy,z,w*.065,wh,.13,face,6);
            B(x,wy,z,sidePane,.044,.11,rubber);
            B(x,wy+wh-.044,z,sidePane,.044,.11,rubber);
            if(!center&&!airport)B(s*.023,wy,z,.046,wh,.12,dark);
            G([x-sidePane/2+.032,wy+.044,z],[x+sidePane/2-.032,wy+.044,z],[x+sidePane/2-.032,wy+wh-.044,z],[x-sidePane/2+.032,wy+wh-.044,z]);
            if(!u.driverless)V([x-.17,wy+.09,fz+e*.025],[x+.17,wy+wh*.65,fz+e*.025],.023,rubber);
            const lampY=y+(engine?.47:.25),xx=s*w*(modern?.39:.34);
            R([xx,lampY,fz],[xx,lampY,fz+e*.04],modern?.089:.115,dark,1,10);
            R([xx,lampY,fz+e*.042],[xx,lampY,fz+e*.065],modern?.071:.090,mark,8,10);
            if(modern)B(s*w*.455,y+.13,fz,.07,.37,.055,bright,6);
         }
         B(0,y-.16,z,w*.93,.16,.17,mono?[.42,.08,.16]:modern?dark:steel,6);
         const sy=shoulder-.25;
         B(0,sy,fz,w*(modern?.50:.24),.20,.04,rubber);
         if(u.family==='metro'&&S)S(0,sy+.005,fz+e*.028,Math.min(.37,shoulder-sy-.015),e);
         else B(0,sy+.073,fz+e*.027,w*.29,.045,.023,gold,8);
         if(mono)B(0,y+.08,fz+e*.028,w*.91,.21,.035,[.42,.08,.16],6);
         if(p.nose==='jfk')B(0,y+.11,fz+e*.033,w*.71,.08,.035,blue,6);
         if(p.nose==='modern'){
            B(0,y+.07,fz+e*.06,w*.70,.10,.035,blue,6);
            B(0,y+.17,fz+e*.06,w*.70,.032,.035,yellow);
         }
         if(p.nose==='lrv'||p.nose==='electric'||p.nose==='dual'){
            for(const [j,c] of [[0,[.18,.34,.70]],[1,[.54,.21,.62]],[2,[.92,.42,.13]]])
               B(w*.25+j*.12,y+.04,fz+e*.06,.12,.13,.04,c);
         }
         if(engine){
            B(0,y-.04,fz,w*.8,.14,.18,dark,1);
            B(0,.42,fz,w*.94,.24,.20,dark,1);
            for(const s of [-1,1])B(s*w*.37,y+.19,fz,.19,.06,.06,yellow);
         }
      }else {
         B(0,y,z,w,shoulder-y,.10,p.body,6);
         B(0,y+.06,fz,w*.30,passHeight-.10,.043,dark);
         B(0,y+.98,fz+e*.026,w*.21,.77,.025,[.14,.26,.31],7);
      }
      // Draw the draft gear and shank as connected hardware, not a floating knuckle.
      if(mono)return;
      B(0,.43,z-e*.16,.42,Math.max(.09,Math.min(deck-.43,.70)),.40,dark,1);
      B(0,.40,z+e*.055,.18,.18,.36,grey,1);
      B(0,.37,z+e*.175,.31,.21,.26,rubber,1);
   }
   endFace(-1);endFace(1);
   // Cab partition, desk and operator seat visible through windshield.
   if(cab&&!u.driverless){
      const z=half-(light?1.13:1.38);
      B(w*.19,deck,z,w*.52,ceiling-deck,.10,wallColor,wallMat);
      B(-w*.29,deck,z,w*.30,ceiling-deck,.10,wallColor,wallMat);
      B(-w*.22,deck+.70,half-.36,w*.45,.20,.48,dark,18);
      B(-w*.22,deck+.89,half-.47,.29,.08,.15,grey,18);
      B(-w*.22,deck+.40,half-.87,.38,.11,.38,p.seat,18);
      B(-w*.22,deck+.46,half-1.05,.38,.37,.09,p.seat,18);
   }
   // Passenger interior furniture. Seat banks are split into individual molded
   // cushions on older subway cars and distinct 2+3 or 2+2 transverse seats.
   function bench(s,z,length,y,seat,first=true,last=true){
      const x=s*(xw-.29);
      B(x,y+.33,z,.49,.14,length,seat,18);
      B(s*(xw-.082),y+.47,z,.10,.43,length,seat,18);
      B(x,y+.08,z,.34,.25,length,grey,18);
      for(const e of [-1,1]){
         if(e===-1&&!first||e===1&&!last)continue;
         R([s*(xw-.53),y+.39,z+e*(length/2-.04)],[s*(xw-.19),y+.84,z+e*(length/2-.04)],.017,bright,1,6);
      }
   }
   function transverse(z,y,counts,dir=1){
      for(const [s,n] of [[-1,counts[0]],[1,counts[1]]]){
         const width=Math.min(.47,(w*.5-.43)/n),total=width*n,x=s*(xw-.07-total/2);
         B(x,y+.09,z,total*.72,.25,.33,grey,18);
         for(let j=0;j<n;j++){
            const xx=x-total/2+(j+.5)*width,hw=(width-.026)/2,z0=z-dir*.22,z1=z0-dir*.10;
            B(xx,y+.34,z,width-.026,.13,.48,p.seat,18);
            // Tapered, slightly reclined upholstered back with separate shell.
            const low=y+.46,high=y+1.13,topW=hw*.82;
            const a=[xx-hw,low,z0],b=[xx+hw,low,z0],c=[xx+topW,high,z1],d=[xx-topW,high,z1];
            const aa=[a[0],a[1],a[2]-dir*.075],bb=[b[0],b[1],b[2]-dir*.075],
              cc=[c[0],c[1],c[2]-dir*.075],dd=[d[0],d[1],d[2]-dir*.075];
            Q(a,b,c,d,p.altSeat||p.seat,18);Q(aa,dd,cc,bb,p.wall,18);
            Q(a,aa,bb,b,p.seat,18);Q(a,d,dd,aa,p.seat,18);Q(b,bb,cc,c,p.seat,18);Q(d,c,cc,dd,p.seat,18);
         }
         B(s*(xw-.07-total),y+.66,z,.045,.052,.43,grey,18);
      }
   }
   function interiorShell(y,roof,lo,hi){
      const l=hi-lo,m=(lo+hi)/2;
      if(l<=0)return;
      for(const side of [-1,1]){
         B(side*w*.26,roof-.055,m,.16,.045,l*.98,white,8);
         if(comm)B(side*(xw-.26),roof-.28,m,.39,.075,l*.94,grey,18);
         else {
            R([side*w*.22,roof-.16,lo+.15],[side*w*.22,roof-.16,hi-.15],.016,bright,1,6);
         }
      }
   }
   if(!engine){
      if(double){
         // Lower and upper saloons, stairs cut between each deck and mezzanine.
         interiorShell(lower,upper-.10,-core,core);
         interiorShell(upper,ceiling,-core,core);
         for(const y of [lower,upper])for(let z=-core+.78;z<core-.60;z+=.86)transverse(z,y,[2,2],z<0?-1:1);
         for(const e of [-1,1]){
            const a=e*core,b=e*(half-.35);interiorShell(deck,ceiling,Math.min(a,b),Math.max(a,b));
            const steps=5,run=.26;
            for(let j=0;j<steps;j++){
               const t=(j+1)/steps;
               B(-w*.24,lower+(deck-lower)*t-.07,e*(core+run*(j+.5)),w*.38,.075,run,grey,18);
               B(w*.24,upper+(deck-upper)*t-.07,e*(core+run*(j+.5)),w*.38,.075,run,grey,18);
            }
            R([0,deck+.78,e*(core+1.35)],[0,upper+.75,e*core],.019,bright,1,6);
         }
      }else{
         const hi=half-(cab&&!u.driverless?(light?1.35:1.50):.25),lo=-half+.25;
         interiorShell(deck,ceiling,lo,hi);
         for(const [a,b] of bodySpans){
            const l=Math.max(a+.24,lo),h=Math.min(b-.24,hi);
            if(h-l<.4)continue;
            if(airport){
               // Airport interiors keep the middle clear for suitcases and
               // boarding. Newark's short cabins use red/gray side seats;
               // JFK has open end viewing areas, low luggage shelves and seats.
               for(const side of [-1,1]){
                  const length=Math.min(mono?1.12:2.25,h-l),z=(l+h)/2;
                  if(length>.45)bench(side,z,length,deck,p.seat);
                  if(!mono&&h-l>2.85){
                     const rackZ=l+.47;
                     B(side*(xw-.36),deck+.08,rackZ,.57,.12,.76,grey,18);
                     B(side*(xw-.36),deck+.55,rackZ,.58,.075,.76,bright,1);
                     for(const e of [-1,1])R([side*(xw-.64),deck+.12,rackZ+e*.34],[side*(xw-.64),deck+.69,rackZ+e*.34],.022,bright,1,8);
                  }
               }
            }else if(comm){
               for(let z=l+.38;z<h-.24;z+=.84)transverse(z,deck,[2,3],z<0?-1:1);
            }else if(light||p.saloon==='mixed'){
               for(let z=l+.43;z<h-.27;z+=.93){
                  if(light&&u.bogies.some(b=>Math.abs(z-b)<.95)){
                     const yy=deck+.52;B(0,deck,z,w*.88,.52,.82,grey,18);transverse(z,yy,[2,2]);
                     for(const e of [-1,1])B(0,deck,z+e*.53,w*.55,.26,.25,grey,18);
                  }else if(p.saloon==='mixed'&&Math.abs(z)<half*.62)transverse(z,deck,[1,2],z<0?-1:1);
                  else for(const s of [-1,1])bench(s,z,.78,deck,p.seat);
               }
            }else {
               for(const s of [-1,1]){
                  if(p.altSeat||key(u)==='pa5'){
                     const n=Math.max(1,Math.round((h-l)/.49));
                     for(let i=0;i<n;i++)bench(s,l+(i+.5)*(h-l)/n,(h-l)/n-.035,deck,i%3===0&&p.altSeat?p.altSeat:p.seat,i===0,i===n-1);
                  }else bench(s,(l+h)/2,h-l,deck,p.seat);
               }
            }
            if(!comm)for(const z of [l+.12,h-.12])R([mono?.16:.32,deck+.04,z],[mono?.16:.32,ceiling,z],.019,bright,1,6);
         }
         if(comm){
            // Vestibule partitions, end bulkheads and representative restroom enclosure
            // (not a guarantee of a restroom in every prototype car).
            for(const z of [-half+2.1,half-2.1])for(const s of [-1,1])
               B(s*w*.34,deck,z,w*.28,ceiling-deck,.08,wallColor,18);
         }
      }
   }
   // Running gear: straddle beam is left open between the guide tires.
   // End bogies in local coordinates; shared joint bogies are drawn by the
   // consist renderer at the actual connection between cars.
   if(mono){
      for(const z of u.bogies)airtrainBogie(api,z,w);
      for(const side of [-1,1])B(side*w*.39,.21,0,w*.16,Math.max(.10,deck-.23),half*1.80,[.42,.08,.16],6);
   }
   // Railway wheel and motor assemblies (not the Newark monorail).
   if(!mono)for(const z of u.bogies){
      // Open bogie frame, wheel treads, axle boxes and bolster.
      B(0,.38,z,w*.40,.17,1.45,dark,1);
      B(0,.53,z,w*.48,Math.max(.08,base-.66),.55,grey,1);
      B(0,.48,z,w*.54,.13,.72,dark,1);
      for(const k of u.runningGear==='lim'?[-.95,.95]:[-.48,.48]){
         R([-.85,.30,z+k],[.85,.30,z+k],.105,grey,1,8);
         for(const s of [-1,1]){
            R([s*.76-.080,.30,z+k],[s*.76+.080,.30,z+k],u.runningGear==='lim'?.33:.28,[.24,.27,.29],1,12);
            R([s*.76+s*.081,.30,z+k],[s*.76+s*.12,.30,z+k],.135,grey,1,8);
         }
      }
      for(const s of [-1,1]){
         B(s*.94,.41,z,.13,.14,1.41,dark,1);
         for(const k of [-.48,.48])B(s*.91,.29,z+k,.14,.16,.24,grey,1);
      }
   }
   if(u.runningGear==='lim')for(const z of u.bogies)
      B(0,.30,z,.55,.14,1.45,dark,1);
   // HVAC housings stay below the nominal roof envelope for clearance.
   for(const z of [-half*.36,half*.36]){
      B(0,top-.10,z,w*.48,.14,Math.min(2.15,half*.42),grey,13);
      for(let k=0;k<5;k++)B(-w*.19+k*w*.095,top+.042,z,.034,.018,Math.min(1.8,half*.35),dark);
   }
   if(u.pantograph){
      B(0,top-.02,0,w*.60,.09,1.20,rubber);
      for(const s of [-1,1]){
         V([s*.33,top+.06,.62],[s*.33,top+.55,-.20],.049,dark);
         V([s*.33,top+.55,-.20],[s*.33,top+.07,-.56],.049,dark);
      }
      V([-.65,top+.55,-.20],[.65,top+.55,-.20],.05,dark);
   }
 }
 // A load tire above the beam plus horizontal guide/stabilizer tires
 // straddling its sides. The guideway datum is the beam top at y=.24.
 function airtrainBogie(api,z,w){
   const {box:B,rod:R}=api;
   R([-.22,.46,z],[.22,.46,z],.22,rubber,1,14);
   B(0,.51,z,.60,.17,.62,grey,1);
   for(const s of [-1,1]){
      B(s*.47,.04,z,.15,.40,.56,dark,1);
      for(const k of [-.19,.19])R([s*.38,.075,z+k],[s*.38,.18,z+k],.12,rubber,1,10);
      B(s*w*.33,.38,z,.18,.14,.63,grey,1);
   }
 }
 return Object.freeze({style,key,dimensions,noseTransform,interiorViews,interiorPose,draw,airtrainBogie});
});
