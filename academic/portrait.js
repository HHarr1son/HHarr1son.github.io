// The static photo needs neither WebGL nor a download of the 3D renderer.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const host = byId('portrait'), photo = host.querySelector('.portrait-card');
  const enter = byId('show-3d'), back = byId('show-photo'), panel = byId('model-panel');
  const canvas = byId('avatar-canvas'), zoom = byId('avatar-zoom');
  const glasses = byId('avatar-glasses'), eeg = byId('avatar-eeg'), reset = byId('avatar-reset');
  const status = byId('model-status'), modal = document.createElement('dialog');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  modal.id = 'model-modal';
  document.body.appendChild(modal);
  if (!modal.showModal) zoom.hidden = true;
  const zh = () => document.documentElement.lang === 'zh-CN';
  function labels() {
    const label = (el, en, cn) => {
      el.setAttribute('aria-label', zh() ? cn : en);
      el.title = zh() ? cn : en;
    };
    label(enter,'Open interactive 3D portrait','打开可互动的 3D 分身');
    label(back,'Return to photo','切换回照片');
    label(canvas,'Shuai Huang in 3D. Use the arrow keys to turn, Enter to smile and Home to reset.',
      '黄帅的 3D 分身。方向键旋转，回车微笑，Home 键复位。');
    label(glasses,'Glasses','眼镜');
    label(eeg,'EEG headset','脑电头戴设备');
    label(reset,'Reset portrait','恢复初始状态');
    if (modal.open) label(zoom,'Close enlarged view','关闭放大视图');
    else label(zoom,'Enlarge portrait','放大查看');
    modal.setAttribute('aria-label',zh()?'黄帅的 3D 分身':'3D portrait of Shuai Huang');
    zoom.querySelector('use').setAttribute('href',modal.open ? '#close':'#expand');
  }
  labels();
  new MutationObserver(labels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  function script(src, ready) {
    if (ready()) return Promise.resolve();
    return new Promise((resolve,reject) => {
      const tag = document.createElement('script');
      tag.onload = () => ready() ? resolve() : reject(new Error('Renderer not available'));
      tag.onerror = () => {tag.remove();reject(new Error('Resource not available'));};
      tag.src = src;
      document.head.append(tag);
    });
  }
  let renderer, camera, scene, pose;
  let active=false, visible=true, loop=0, last=0, then=0, nextBlink=0, smileAt=-3000;
  let drag=null, velocity=0, wantSpin=0, wantTilt=0, lookX=0, lookY=0, lastGaze=0;
  const state={spin:0,tilt:0,nod:0,yaw:0,lookX:0,lookY:0,blink:0,breath:0,joy:0,specs:true,eeg:false};
  const clamp = (x,limit) => Math.max(-limit,Math.min(limit,x));
  const focus = el => el.focus({preventScroll:true});
  function sync() {
    glasses.setAttribute('aria-pressed',String(state.specs));
    eeg.setAttribute('aria-pressed',String(state.eeg));
    if (camera) {
      camera.zoom = state.eeg ? .904 : 1;
      camera.updateProjectionMatrix();
    }
  }
  function render() {
    pose(state);
    renderer.render(scene,camera);
  }
  function fit() {
    if (!active || !renderer) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const density = Math.min(2,Math.max(1.75,devicePixelRatio||1),960/box.height);
    renderer.setSize(Math.round(box.width*density),Math.round(box.height*density),false);
    camera.left = -2.38*box.width/box.height;
    camera.right = -camera.left;
    camera.updateProjectionMatrix();
    render();
  }
  function stop() {
    cancelAnimationFrame(loop);loop=0;
    last=0;velocity=0;
  }
  function request() {
    if (!loop && active && visible && !document.hidden) loop=requestAnimationFrame(frame);
  }
  function frame(ms) {
    loop=0;
    if (!active || !visible || document.hidden) return;
    const motion = !reduced.matches;
    const busy = drag || Math.abs(velocity)>.01 || Math.abs(wantSpin-state.spin)>.002 ||
      Math.abs(wantTilt-state.tilt)>.002 || (ms-smileAt)<1500 || ms>nextBlink || ms-lastGaze<500;
    if (ms-last < (busy ? 15 : 43)) {request();return;}
    const dt=last?Math.min(.065,(ms-last)*.001):.034;
    last=ms;
    if (!drag) {
      wantSpin+=velocity*dt;
      velocity*=Math.exp(-7*dt);
    }
    const ease=motion?1-Math.exp(-16*dt):1;
    state.spin+=(wantSpin-state.spin)*(drag?1:ease);
    state.tilt+=(wantTilt-state.tilt)*(drag?1:ease);
    const since=ms-smileAt;
    const joy=Math.max(0,Math.min(1,since/172,(1340-since)/456));
    state.joy=joy*joy*(3-2*joy);
    const seconds=(ms-then)*.001;
    if (ms-lastGaze>1350) {lookX=0;lookY=0;}
    state.lookX+=((motion?lookX:0)-state.lookX)*ease;
    state.lookY+=((motion?lookY:0)-state.lookY)*ease;
    state.breath=motion ? .78*Math.sin(2.05*seconds):0;
    state.yaw=motion?state.lookX*.103+.003*Math.sin(1.13*seconds):0;
    state.nod=motion?-state.lookY*.067+.004*state.breath+.073*state.joy:0;
    const blinking=ms-nextBlink;
    if (blinking>190) nextBlink=ms+2750+Math.random()*2700;
    state.blink=motion?Math.max(0,1-Math.abs(blinking-91)/87,Math.min(1,(since-148)/110,(783-since)/178)):0;
    render();
    if (motion || (since>=0 && since<1370)) request();
  }
  function restore(instant=false) {
    velocity=0;drag=null;canvas.classList.remove('dragging');
    wantSpin=wantTilt=lookX=lookY=0;
    state.spin%=Math.PI*2;
    if (state.spin>Math.PI) state.spin-=Math.PI*2;
    if (state.spin<-Math.PI) state.spin+=Math.PI*2;
    if (instant) Object.assign(state,{spin:0,tilt:0,yaw:0,nod:0,lookX:0,lookY:0});
    state.specs=true;state.eeg=false;state.joy=0;state.blink=0;
    smileAt=-3000;nextBlink=performance.now()+2450;
    sync();request();
  }
  function exit(failed=false) {
    active=false;stop();
    if(modal.open) modal.close();
    if(panel.parentNode!==host)host.insertBefore(panel,status);
    host.classList.remove('is-3d');
    panel.hidden=true;photo.hidden=false;
    enter.setAttribute('aria-expanded','false');
    status.hidden=!failed;
    if(failed)status.textContent=zh()?'3D 暂不可用，已保留照片。':'3D is unavailable. Showing the photo.';
    if(!failed && location.hash==='#3d') {
      try { history.replaceState(null,'',location.pathname+location.search); } catch {}
    }
    if(!enter.disabled)focus(enter);
  }
  enter.addEventListener('click',async()=>{
    if(enter.disabled||active)return;
    const fromKeyboard=enter.matches(':focus-visible');
    enter.disabled=true;
    enter.setAttribute('aria-busy','true');
    const timer=setTimeout(()=>{
      status.hidden=false;
      status.textContent=zh()?'正在加载 3D 分身…':'Loading 3D portrait…';
    },180);
    try{
      if(!pose){
        await Promise.all([
          script('academic/vendor/three.min.js',()=>!!window.THREE),
          script('academic/portrait-model.js?v=2',()=>!!window.createShuaiModel),
          script('academic/portrait-atlas.js',()=>!!window.shuaiAtlas).then(()=>window.shuaiAtlas.decode())
        ]);
        const T=window.THREE;
        const options={antialias:true,alpha:true,powerPreference:'low-power'};
        const context=canvas.getContext('webgl2',options)||canvas.getContext('webgl',options);
        if(!context||context.isContextLost())throw new Error('WebGL unavailable');
        renderer=new T.WebGLRenderer({...options,canvas,context});
        camera=new T.OrthographicCamera(-1.904,1.904,2.38,-2.38,.1,40);
        camera.position.set(0,-.155,12);camera.lookAt(0,-.155,0);
        scene=new T.Scene();
        pose=window.createShuaiModel(T,scene,window.shuaiAtlas);
      }
      if(renderer.getContext().isContextLost())throw new Error('Lost context');
      status.hidden=true;photo.hidden=true;panel.hidden=false;
      enter.setAttribute('aria-expanded','true');
      host.classList.add('is-3d');
      active=visible=true;then=performance.now();
      restore(true);fit();canvas.dataset.ready='true';
      if(matchMedia('(max-width:760px)').matches && panel.getBoundingClientRect().bottom>innerHeight)
        panel.scrollIntoView({block:'center',behavior:'instant'});
      if(fromKeyboard)focus(canvas);
      request();
    }catch(error){exit(true);}
    finally{clearTimeout(timer);enter.disabled=false;enter.removeAttribute('aria-busy');}
  });
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();if(active)exit(true);});
  back.addEventListener('click',()=>exit());
  glasses.addEventListener('click',()=>{state.specs=!state.specs;sync();request();});
  eeg.addEventListener('click',()=>{state.eeg=!state.eeg;sync();request();});
  reset.addEventListener('click',()=>restore());
  zoom.addEventListener('click',()=>{
    if(modal.open){modal.close();return;}
    modal.appendChild(panel);modal.showModal();
    visible=true;labels();fit();focus(canvas);request();
  });
  modal.addEventListener('click',event=>{if(event.target===modal)modal.close();});
  modal.addEventListener('close',()=>{
    if(modal.open)return;
    if(panel.parentNode!==host)host.insertBefore(panel,status);
    labels();
    if(active){visible=true;fit();focus(zoom);request();}
  });
  function smile(){
    smileAt=performance.now();
    velocity=0;nextBlink=smileAt+2400;request();
  }
  canvas.addEventListener('pointerdown',event=>{
    if(drag || event.button!==0)return;
    canvas.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,prev:event.clientX,time:event.timeStamp,
      spin:state.spin,tilt:state.tilt,width:canvas.clientWidth,moved:false};
    canvas.classList.add('dragging');velocity=lookX=lookY=0;
    request();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag || drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<4)return;
    drag.moved=true;
    const scale=4.47/drag.width;
    wantSpin=drag.spin+dx*scale;wantTilt=clamp(drag.tilt+dy*scale*.38,.315);
    const dt=Math.max(8,event.timeStamp-drag.time);
    velocity=clamp((event.clientX-drag.prev)*scale*1000/dt,4.6);
    drag.prev=event.clientX;drag.time=event.timeStamp;
    request();
  });
  function release(event){
    if(!drag||event.pointerId!==drag.id)return;
    const tap=!drag.moved&&event.type==='pointerup';
    if(reduced.matches||event.timeStamp-drag.time>84||event.type!=='pointerup')velocity=0;
    canvas.classList.remove('dragging');
    drag=null;
    if(tap)smile();
    request();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,release);
  window.addEventListener('pointermove',e=>{
    if(!active||!visible||reduced.matches||drag||e.pointerType==='touch')return;
    const b=canvas.getBoundingClientRect();
    lookX=clamp((e.clientX-b.left-b.width*.5)/b.width,1);
    lookY=clamp((b.top+b.height*.44-e.clientY)/b.height,1);
    lastGaze=performance.now();request();
  },{passive:true});
  canvas.addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey)return;
    switch(e.key){
      case 'ArrowLeft':wantSpin-=Math.PI/8;break;
      case 'ArrowRight':wantSpin+=Math.PI/8;break;
      case 'ArrowUp':wantTilt=clamp(wantTilt-.119,.315);break;
      case 'ArrowDown':wantTilt=clamp(wantTilt+.119,.315);break;
      case 'Home':restore();break;
      case 'Enter':case ' ':smile();break;
      default:return;
    }
    e.preventDefault();velocity=0;request();
  });
  document.addEventListener('visibilitychange',()=>document.hidden?stop():request());
  if('ResizeObserver' in window)new ResizeObserver(fit).observe(canvas);
  else window.addEventListener('resize',fit);
  if('IntersectionObserver' in window)new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible)request();else stop();
  }).observe(canvas);
  reduced.addEventListener?.('change',request);
  function openDeepLink(){
    if(location.hash!=='#3d')return;
    byId('about').scrollIntoView({block:'start',behavior:'instant'});
    if(!active)enter.click();
  }
  window.addEventListener('hashchange',openDeepLink);
  openDeepLink();
})();
