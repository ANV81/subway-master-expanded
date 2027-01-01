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
    return Object.freeze({profiles,profile,handleReach,gauge:1.435,railHeadWidth:.082,
        // The lowest deck is 0.35 m above the simulated rail top (0.24 m).
        // Preserve the existing high platform height and tactile strip.
        platformHeights:Object.freeze({
            low:Object.freeze({type:'low',deck:.59,top:.61}),
            high:Object.freeze({type:'high',deck:1.14,top:1.19})
        }),trackSpacing:4,mapSampleMetres:3,meshMaxStep:4,meshMinStep:1,
        trainClearance:1.85,curveAcceleration:1.05});
});
