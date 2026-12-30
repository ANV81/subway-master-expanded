/* Original procedural effects: rolling noise and electric traction, no recordings. */
(function (root) {
    'use strict';
    let audio=null,master=null,rumble=null,motor=null,traction=null,filter=null,noiseSource=null,enabled=false;
    function supported(){return !!(root.AudioContext||root.webkitAudioContext);}
    function start(){
        if(!supported())return false;
        if(!audio){
            const Context=root.AudioContext||root.webkitAudioContext;
            audio=new Context();master=audio.createGain();master.gain.value=0;master.connect(audio.destination);
            // Looping band-limited noise creates a rail-bed sound; the motor
            // oscillator is a continuous mechanical effect, not music.
            const buffer=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate),samples=buffer.getChannelData(0);
            let last=0;for(let i=0;i<samples.length;i++){last=.72*last+.28*(Math.random()*2-1);samples[i]=last;}
            noiseSource=audio.createBufferSource();noiseSource.buffer=buffer;noiseSource.loop=true;
            filter=audio.createBiquadFilter();filter.type='lowpass';filter.frequency.value=170;
            rumble=audio.createGain();rumble.gain.value=0;noiseSource.connect(filter);filter.connect(rumble);rumble.connect(master);noiseSource.start();
            motor=audio.createOscillator();motor.type='triangle';motor.frequency.value=45;
            traction=audio.createGain();traction.gain.value=0;motor.connect(traction);traction.connect(master);motor.start();
        }
        enabled=true;audio.resume().catch(()=>{});master.gain.setTargetAtTime(.32,audio.currentTime,.08);return true;
    }
    function stop(){enabled=false;if(audio&&master)master.gain.setTargetAtTime(0,audio.currentTime,.06);}
    function toggle(){if(enabled){stop();return false;}return start();}
    function update(state){
        if(!enabled||!audio||!state)return;
        const t=audio.currentTime,speed=state.paused||state.ended?0:Math.max(0,state.speed);
        rumble.gain.setTargetAtTime(Math.min(.32,speed*.016),t,.11);
        filter.frequency.setTargetAtTime(110+speed*22,t,.11);
        motor.frequency.setTargetAtTime(43+speed*6.5,t,.09);
        traction.gain.setTargetAtTime(speed>0&&state.notch>0&&!state.protected?.04+.012*state.notch:0,t,.12);
    }
    function close(){
        enabled=false;if(audio){audio.close().catch(()=>{});audio=null;master=null;}
    }
    root.BNSDriveSound={supported,toggle,update,close,isEnabled:()=>enabled};
})(typeof window!=='undefined'?window:globalThis);
