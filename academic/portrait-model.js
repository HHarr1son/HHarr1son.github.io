// Multi-view 3D portrait with the supplied four views as the original material atlas.
// The reference image is projected onto independent, jointed surfaces.
window.createShuaiModel = function (T, scene, atlas) {
  'use strict';
  const {sin,cos,abs,pow,max,min,exp,PI}=Math, tau=2*PI;
  const mix=(a,b,t)=>a+(b-a)*t, sat=t=>min(1,max(0,t)), bell=v=>exp(-v*v);
  const smooth=x=>sat(x)**2*(3-2*sat(x));
  const v3=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  const group=(parent,x=0,y=0,z=0)=>{
    const g=new T.Group();parent.add(g);g.position.set(x,y,z);return g;
  };
  const model=group(scene),root=group(model),neckJoint=group(model,0,-.94,0);
  const head=group(neckJoint,0,.84,.09);
  // Soft studio light, graduated skin shadows and a narrow cool edge light.
  const surfaceVS=`
    varying vec3 n,base,V;
    attribute vec3 paint;
    void main(){
      vec4 pos=modelViewMatrix*vec4(position,1.);
      n=normalMatrix*normal;
      V=vec3(0.,0.,1.);
      base=paint/255.;
      gl_Position=projectionMatrix*pos;
    }`;
  const surfaceFS=`
    varying vec3 n,base,V;
    uniform vec3 finish;
    void main(){
      vec3 N=normalize(n),eye=normalize(V);
      if(!gl_FrontFacing)N=-N;
      vec3 K=normalize(vec3(-.31,.61,.92));
      vec3 R=normalize(vec3(.76,.56,-.45));
      float diffuse=clamp((dot(N,K)+.26)/1.26,0.,1.);
      float fres=pow(1.-clamp(dot(N,eye),0.,1.),3.);
      float rim=pow(max(dot(N,R),0.),2.4);
      float shine=pow(max(dot(N,normalize(K+eye)),0.),finish.y);
      float fill=pow(max(dot(N,normalize(eye+vec3(.82,.42,.36))),0.),finish.y*.8);
      vec3 shadow=mix(vec3(.52,.56,.67),vec3(.71,.583,.518),finish.z);
      vec3 lit=mix(shadow,vec3(1.07,1.055,1.035),diffuse);
      vec3 c=base*lit;
      c+=vec3(1.,.92,.85)*shine*finish.x+vec3(.79,.89,1.)*fill*.40*finish.x;
      c+=vec3(.97,.87,.746)*(rim*.30+fres*(.039+.11*max(0.,N.y)))*smoothstep(-.45,.16,N.y);
      c+=base*(.065+.039*finish.z)*max(0.,-N.y);
      gl_FragColor=vec4(c,1.);
    }`;
  function material(gloss=.03,power=18,warm=0){
    return new T.ShaderMaterial({vertexShader:surfaceVS,fragmentShader:surfaceFS,
      uniforms:{finish:{value:v3(gloss,power,warm)}},side:T.DoubleSide});
  }
  function add(parent,geo,mat){
    const m=new T.Mesh(geo,mat);parent.add(m);return m;
  }
  // Parametric patches. For smooth closed surfaces the last column shares its normals with the first.
  function patch(parent,mat,w,h,fn,wrap=false){
    const geo=new T.BufferGeometry(),P=[],C=[],idx=[],UV=[];
    for(let j=0;j<=h;j++) for(let i=0;i<=w;i++){
      const u=i/w,v=j/h, [x,y,z,c]=fn(u,v);
      P.push(x,y,z);C.push(...(c||[255,255,255]));UV.push(u,v);
      if(i<w&&j<h){
        const k=j*(w+1)+i;
        idx.push(k,k+1,k+w+1,k+1,k+w+2,k+w+1);
      }
    }
    geo.setAttribute('position',new T.Float32BufferAttribute(P,3));
    geo.setAttribute('paint',new T.Float32BufferAttribute(C,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(UV,2));
    geo.setIndex(idx);geo.computeVertexNormals();
    if(wrap){
      const n=geo.attributes.normal;
      for(let j=0;j<=h;j++){
        const a=j*(w+1),b=a+w,dir=v3().fromBufferAttribute(n,a).add(v3().fromBufferAttribute(n,b)).normalize();
        n.setXYZ(a,dir.x,dir.y,dir.z);n.setXYZ(b,dir.x,dir.y,dir.z);
      }
    }
    return add(parent,geo,mat);
  }
  function oval(parent,mat,paint,x,y,z,rx,ry,rz,tilt=0,rot=0){
    const m=patch(parent,mat,22,14,(u,v)=>{
      const a=u*tau,b=(v-.5)*3.1414;
      return [rx*sin(a)*cos(b),ry*sin(b),rz*cos(a)*cos(b),paint];
    },true);
    m.position.set(x,y,z);m.rotation.set(0,rot,tilt);return m;
  }
  function stroke(parent,mat,paint,path,radius,n=24,sides=9){
    const axes=[],bin=[],ps=[];
    for(let j=0;j<=n;j++)ps.push(v3(...path(j/n)));
    for(let j=0;j<=n;j++){
      const a=ps[min(n,j+1)].clone().sub(ps[max(0,j-1)]).normalize();
      const b=j?bin[j-1]:abs(a.z)<.93?v3(0,0,1):v3(1,0,0);
      axes.push(v3().crossVectors(b,a).normalize());bin.push(v3().crossVectors(a,axes[j]).normalize());
    }
    return patch(parent,mat,sides,n,(u,t)=>{
      const j=Math.round(t*n),r=typeof radius==='number'?radius:radius(t);
      return [...ps[j].clone().addScaledVector(axes[j],r*cos(u*tau)).addScaledVector(bin[j],r*sin(u*tau)).toArray(),paint];
    },true);
  }
  // Monotone-height cross sections, interpolated with nonuniform cubic Hermite tangents.
  function curve(rows,y){
    const last=rows.length-1;
    let i=0;while(i<last-1 && rows[i+1][0]<y)i++;
    const a=rows[max(0,i-1)],b=rows[i],c=rows[i+1],d=rows[min(i+2,last)];
    const len=c[0]-b[0], t=sat((y-b[0])/len), q=1-t;
    const result=[];
    for(let k=1;k<b.length;k++){
      const l=(c[k]-a[k])/(c[0]-a[0]),r=(d[k]-b[k])/(d[0]-b[0]);
      result.push(mix(b[k],c[k],smooth(t))+len*t*q*(l*q-r*t));
    }
    return result;
  }

  // Model units are reference pixels. The object, joints and all UVs live in
  // object space. The origin is at the eye line, with positive Z facing out.
  const scale=4.76/645;
  root.scale.setScalar(scale);
  const headRig=group(root,0,-128,15),cranium=group(headRig,0,128,-15);
  const jumper=group(root);
  const map=new T.Texture(atlas);
  map.flipY=false;
  map.colorSpace=T.NoColorSpace;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.anisotropy=4;map.needsUpdate=true;
  const params={atlas:{value:map},gaze:{value:new T.Vector2()},joy:{value:0},wear:{value:1},aperture:{value:1}};
  const vs=`
    varying vec3 p, viewDir, N;
    varying vec2 st;
    void main(){
      p=vec3(position.x,300.-position.y,position.z);
      st=uv;
      N=normalMatrix*normal;
      viewDir=normalize(vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z));
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`;
  const shader=`
    varying vec3 p,viewDir,N;
    varying vec2 st;
    uniform sampler2D atlas;
    uniform float joy,wear,aperture;
    uniform vec2 gaze;
    vec3 ref(float x,float y){return texture2D(atlas,vec2(x,y)/vec2(1199.,1312.)).rgb;}
    float sat(float v){return clamp(v,0.,1.);}
    float ga(float x){return exp(-x*x);}
    float ell(vec2 v,float a,float b){return length(v/vec2(a,b));}
    vec3 front(vec2 v){return ref(v.x+326.,v.y);}
    // Camera calibration from the bridge, temple hinges and lower ear lobes.
    // Projections have different yaw and scales. Texture coordinates are not
    // derived from screen pixels, and remain attached during pitch and yaw.
    float leftU(vec3 q){return 930.+q.x*.327-q.z*.945;}
    float rightU(vec3 q){return 871.+q.x*.21+q.z*.978;}
    vec4 weights(vec3 q){
      vec2 a=normalize(viewDir.xz);
      vec2 b=normalize(q.xz+vec2(.001,0.));
      vec2 L=vec2(.945,.327),R=vec2(-.978,.21);
      vec4 v=vec4(a.y,dot(a,L),-a.y,dot(a,R));
      vec4 g=vec4(b.y,dot(b,L),-b.y,dot(b,R));
      // The vertex relief determines occlusion. Correct the foreshortening of
      // glancing texture projections with the calibrated neighbouring view.
      vec4 k=pow(max(vec4(.028),v*.88+.12),vec4(4.1));
      vec4 face=smoothstep(vec4(-.08),vec4(.83),g);
      return k*(.035+.965*face)+.001*face;
    }
    vec3 colorMix(vec4 w,vec3 F,vec3 L,vec3 B,vec3 R){
      return (F*w.x+L*w.y+B*w.z+R*w.w)/max(.00001,w.x+w.y+w.z+w.w);
    }
    vec3 skinTone(float x,float y){
      float cheek=ga((abs(x)-84.)/39.)*ga((y-356.)/29.);
      vec3 C=mix(vec3(1.,.842,.691),vec3(.975,.612,.477),cheek*.66);
      return C*(1.-.145*smoothstep(385.,451.,y));
    }
    // Evaluate a local albedo gradient in the skin's own coordinates.
    // The slopes follow the unobstructed skin around each area. No extra
    // texture taps: even a tiny, foreshortened cheek stays stable at low LOD.
    vec3 evenSkin(vec3 c,vec2 uv,vec2 ctr,vec2 radius,vec3 base,vec2 slopes){
      vec2 p=uv-ctr;
      float k=smoothstep(.63,1.,length(p/radius));
      vec3 tone=base+vec3(.34,.90,1.)*dot(p,slopes);
      return mix(tone/255.,c,k);
    }
    vec3 skinDetail(vec3 c,vec2 a){
      vec2 uv=a+vec2(326.,0.);
      c=evenSkin(c,uv,vec2(296.52,188.09),vec2(14.,9.),vec3(248.,212.,181.),vec2(.14,.31));
      c=evenSkin(c,uv,vec2(325.63,198.28),vec2(16.,10.),vec3(249.,212.,182.),vec2(-.12,.17));
      c=evenSkin(c,uv,vec2(366.89,378.42),vec2(11.,8.),vec3(244.,201.,166.),vec2(-.36,-.64));
      c=evenSkin(c,uv,vec2(391.74,364.78),vec2(8.,7.),vec3(249.,194.,162.),vec2(-.71,-.09));
      c=evenSkin(c,uv,vec2(419.03,332.07),vec2(5.5),vec3(246.,191.,161.),vec2(-.42,-1.26));
      c=evenSkin(c,uv,vec2(434.03,342.19),vec2(6.),vec3(246.,191.,161.),vec2(1.37,-.23));
      return c;
    }
    vec3 templeDetail(vec3 c,vec3 pos){
      if(pos.x>0.){
        vec2 uv=vec2(leftU(pos),pos.y);
        c=evenSkin(c,uv,vec2(765.60,202.65),vec2(7.),vec3(243.,210.,183.),vec2(.15,.03));
        c=evenSkin(c,uv,vec2(755.86,378.11),vec2(6.),vec3(244.,204.,173.),vec2(-.22,-.48));
        c=evenSkin(c,uv,vec2(811.12,337.40),vec2(6.),vec3(248.,193.,163.),vec2(1.04,.14));
        c=evenSkin(c,uv,vec2(799.45,342.45),vec2(5.),vec3(246.,182.,150.),vec2(1.26,-.72));
      }else{
        vec2 uv=vec2(rightU(pos),pos.y+646.);
        c=evenSkin(c,uv,vec2(1030.66,840.34),vec2(6.),vec3(238.,201.,171.),vec2(.03,.85));
        c=evenSkin(c,uv,vec2(1039.6,851.6),vec2(5.),vec3(240.,203.,175.),vec2(.05,.12));
      }
      return c;
    }
    // Interpolate the narrow parts of the face that were hidden by the rims.
    // The actual glasses are a separate set of swept tubes and hinges.
    vec3 clearFace(vec2 a){
      vec2 d=a-vec2(a.x>0.?68.7:-65.9,301.);
      float r=ell(d,49.65,46.2);
      vec3 c=front(a);
      if(abs(r-1.)<.185){
        vec2 n=d/r;
        vec3 lo=front(a+n*(.875-r)),hi=front(a+n*(1.118-r));
        if(lo.r<.7)lo=skinTone(a.x,a.y);
        if(hi.r<.7)hi=skinTone(a.x,a.y);
        vec3 patchColor=mix(lo,hi,smoothstep(.875,1.118,r));
        c=mix(patchColor,c,smoothstep(.074,.112,abs(r-1.)));
      }
      if(abs(a.x-2.)<24.&&a.y>274.&&a.y<323.){
        float u=abs(a.x-2.);
        float bridge=1.-smoothstep(3.3,6.,abs(a.y-283.8-.017*u*u));
        float pads=smoothstep(11.,17.,u)*(1.-smoothstep(19.,23.,u));
        float z=max(bridge,pads*(1.-smoothstep(13.,17.,abs(a.y-305.))));
        c=mix(c,skinTone(a.x,a.y)*vec3(.972,.931,.899),z);
      }
      if(abs(a.x)>108.&&abs(a.y-290.)<17.){
        float k=smoothstep(108.,115.,abs(a.x))*(1.-smoothstep(6.,12.,abs(a.y-289.)));
        c=mix(c,skinTone(a.x,a.y)*vec3(.922,.864,.812),k);
      }
      return c;
    }`;
  function coat(body,options={}){
    return new T.ShaderMaterial({uniforms:params,side:T.DoubleSide,vertexShader:vs,
      fragmentShader:shader+'\nvoid main(){\n'+body+'\n}',...options});
  }
  const point=(x,y,z)=>[x,300-y,z];
  const shape=[
    [68,2,16,2,2],[110,81,28,112,97],[150,118,23,149,127],
    [172,135,19,163,148],[197,144,14,173,160],[225,148,10,178,167],
    [251,147,11,179,174],[281,143,13,178,174],[300,141,15,177,169],
    [335,138,21,186,162],[357,135,24,194,151],[373,131,26,195,139],
    [385,126,27,194,126],[398,119,31,191,110],[411,108,36,185,92],
    [422,95,42,177,69],[431,79,51,167,47],[438,60,65,151,24],
    [443,43,85,136,1],[447,20,102,119,-64],[448,.1,107,109,-105]
  ];
  function faceDepth(x,y,line=curve(shape,y)){
    const [r,m,f]=line;
    const ax=abs(x-1.8);
    const z=m+(f-m)*pow(max(0,1-(ax/r)**2),.429);
    return z+1.1*bell(ax/14)*bell((y-303)/32)-4.4*bell((ax-54)/33)*bell((y-296)/25)
      +4.2*bell((ax-84)/43)*bell((y-354)/28)+3.1*bell((ax-65)/32)*bell((y-233)/20);
  }
  const cheeks=coat(`
    vec2 a=p.xy;
    float x=abs(a.x-1.8);
    float y=a.y;
    vec3 color=skinDetail(clearFace(a),a);
    if(wear<.5){
      vec3 clear=skinTone(x,y)*mix(vec3(.936,.853,.802),vec3(1.),smoothstep(240.,347.,y));
      clear*=1.-.055*ga((x-55.)/55.)*ga((y-277.)/24.);
      float mask=smoothstep(235.,268.,y)*(1.-smoothstep(330.,371.,y))*(1.-smoothstep(113.,137.,x));
      float lower=ga((y-343.)/15.)*ga((x-68.)/38.);
      color=mix(color,clear,max(lower,mask)*.996);
    }
    // Never project a dark edge of the source fringe onto a forehead.
    float hairline=1.-smoothstep(205.,219.,y);
    hairline=max(hairline,smoothstep(97.,115.,x)*(1.-smoothstep(255.,275.,y)));
    float shade=1.-smoothstep(.28,.61,color.r);
    color=mix(color,skinTone(x,y)*vec3(.60,.459,.379),hairline*shade);
    float socket=ell(vec2(x-54.3,y-299.2),30.4,27.6);
    float eyeMask=1.-smoothstep(.977,1.12,socket);
    vec3 eyelid=skinTone(x,y)*mix(vec3(.945,.897,.835),vec3(.996,1.,1.),smoothstep(266.,321.,y));
    color=mix(color,eyelid,eyeMask);
    float lips=ell(a-vec2(2.95,388.4),8.5,9.9);
    color=mix(color,front(vec2(16.,y)),1.-smoothstep(.93,1.34,lips));

    float bridge=ell(a-vec2(2.3,334.3),18.9,16.9);
    color=mix(color,skinTone(x,y)*vec3(.994,.943,.924),1.-smoothstep(.9,1.23,bridge));
    float rim=1.-smoothstep(0.,.47,abs(normalize(N).z));
    float underHair=smoothstep(119.,138.,x)*(1.-smoothstep(319.,368.,y));

    vec3 side=mix(skinTone(x,y),vec3(.894,.652,.471),.4+.32*rim);
    float edge=1.-smoothstep(0.,.19,normalize(abs(N)).z);
    color=mix(color,side,max(underHair,1.-smoothstep(39.,100.,p.z)));

    // Softly terminate the face albedo at the jaw before the adjacent collar.
    float bottom=smoothstep(405.,448.,y);
    vec3 jaw=mix(vec3(.939,.736,.543),vec3(.49,.304,.176),smoothstep(418.,452.,y));
    float outMask=(1.-smoothstep(.20,.59,color.r))*smoothstep(370.,400.,y);
    color=mix(color,jaw,outMask);
    color=mix(color,side*.87,(1.-smoothstep(.212,.65,color.r))*smoothstep(121.,139.,x)*smoothstep(219.,281.,y));
    color=mix(color,skinTone(x,y)*.862,edge*.22);
    color=mix(side*(.96+.025*bottom),color,smoothstep(12.,93.,p.z));
    float occlusion=1.-.43*smoothstep(396.,452.,y);
    vec3 backSkin=mix(vec3(.95,.739,.562),vec3(.675,.415,.259),smoothstep(6.,103.,-p.z)*.74)*occlusion;
    color=mix(color,backSkin,1.-smoothstep(-30.,39.,p.z));
    color*=1.-.032*(1.-viewDir.z)*rim;
    // Recover the lit cheek and temple from each three-quarter photograph.
    float nearSide=smoothstep(.32,.897,abs(viewDir.x))*smoothstep(-.36,.21,viewDir.z);
    vec3 profile=p.x>0.?ref(leftU(p),y):ref(rightU(p),y+646.);
    profile=templeDetail(profile,p);
    float clean=smoothstep(.72,.875,profile.r)*smoothstep(.066,.137,profile.r-profile.g);
    float cheekArea=smoothstep(331.,353.,y)*smoothstep(24.,62.,x);
    color=mix(color,profile,clean*nearSide*cheekArea*.9*mix(smoothstep(345.,370.,y),1.,wear));
    float auricle=smoothstep(62.,107.,x)*smoothstep(248.,334.,y)*smoothstep(.0,.82,abs(viewDir.x));
    color*=1.-auricle*(.16*ga((p.z-21.)/33.)+.019*ga((y-382.)/20.));
    if(y>378.&&p.z<28.)color*=1.-.16*smoothstep(378.,424.,y)*(1.-smoothstep(8.,28.,p.z));
    color=mix(color,profile,(1.-smoothstep(23.,66.,p.z))*nearSide*cheekArea*smoothstep(356.,382.,y)*smoothstep(.33,.62,profile.r));
    color*=1.-.32*smoothstep(400.,440.,y)*(1.-smoothstep(49.,88.,p.z));
    gl_FragColor=vec4(color,1.);`);
  patch(cranium,cheeks,168,120,(u,v)=>{
    const angle=(u-.5)*tau,y=mix(68,448,v),r=curve(shape,y);
    const x=1.8+sin(angle)*r[0];
    const rear=smooth((.33-cos(angle))/.54)*smooth((y-230)/90);
    return point(x*(1-rear*(.10+.075*smooth((y-339)/45))),y,cos(angle)>0?faceDepth(x,y,r):r[1]+((.774-.152*smooth((y-339)/49))*r[3]+r[1])*cos(angle));
  },true);

  // Sculpted button nose. It projects beyond the mouth and the plane of the lenses.
  const noseMat=coat(`
    vec3 c=front(p.xy);
    c=mix(c,vec3(1.,.674,.513),.49*(1.-smoothstep(182.,198.,p.z)));
    gl_FragColor=vec4(c,1.);`);
  patch(cranium,noseMat,55,31,(u,v)=>{
    const a=tau*u,b=(v-.5)*3.1414,xx=cos(b)*sin(a);
    return point(2.45+18.44*xx*(1+.115*sin(b)),334.5+15.94*sin(b),189.7+22.9*cos(b)*cos(a));
  },true);
  // Sculpted cups behind the temples, using the near-side view on the helix.
  for(const s of [-1,1]){
    const earMat=coat(`
      float signX=sign(p.x);
      float x=abs(p.x);
      vec3 f=front(p.xy);
      vec3 b=ref(321.-p.x,p.y+641.);
      float u=(x-152.)*.44-(p.z-29.)*.89;
      vec2 v=vec2(947.+.88*u,p.y-1.);
      if(signX<0.)v=vec2(874.-.88*u,p.y+641.);
      vec3 c=ref(v.x,v.y);
      float sl=ga((u+9.)/22.)*ga((p.y-333.)/23.);
      vec3 peach=mix(vec3(.999,.806,.635),vec3(.87,.449,.263),.72*sl);
      c=mix(peach,c,smoothstep(.669,.863,c.r)*smoothstep(.05,.126,c.r-c.g));
      f=mix(peach*.955,f,smoothstep(.71,.88,f.r)*smoothstep(.05,.13,f.r-f.g));
      b=mix(vec3(.955,.724,.546),b,smoothstep(.703,.89,b.r)*smoothstep(.07,.15,b.r-b.g));
      float w=smoothstep(.12,.905,abs(viewDir.x));
      vec3 col=mix(viewDir.z>0.?f:b,c,w);
      gl_FragColor=vec4(col,1.);`);
    patch(cranium,earMat,60,34,(u,v)=>{
      const a=tau*u,b=(v-.5)*3.1413;
      const x=sin(a)*cos(b),y=sin(b),z=cos(a)*cos(b);
      const hollow=bell((x+.12)/.53)*bell((y+.09)/.5)*sat(z*4);
      const lobe=bell((x+.27)/.34)*bell((y-.25)/.27)*sat(z*4);
      return point(s*(150.2+28.8*x+13*z-7.45*y),340+44.5*y+3.5*x,34+35*z-18*x-19*hollow+8*lobe);
    },true);
  }

  const lids=[];
  const cornea=coat(`
    float s=sign(p.x);
    vec2 center=vec2(s>0.?48.55:-45.53,300.72);
    // Eyelids close over a round iris. Keep reflected highlights in place.
    vec2 samplePoint=vec2(p.x,300.+(p.y-300.)*aperture);
    vec2 delta=samplePoint-center-gaze;
    float r=ell(delta,16.28,20.84);
    vec2 q=(st-.5)*2.;
    float cr=length(q);
    vec3 c=front(samplePoint);
    vec3 white=mix(vec3(.989,.967,.943),vec3(.853,.746,.685),sat(.31*cr+.5*cr*cr+.30*max(0.,-q.y)));
    float old=ell(samplePoint-center,16.39,21.1);
    vec3 sclera=mix(white,c,smoothstep(1.01,1.22,old));
    vec3 iris=front(center+delta);
    vec3 color=mix(sclera,iris,1.-smoothstep(.96,1.045,r));
    color=mix(c,color,smoothstep(.0,1.6,length(gaze)));
    gl_FragColor=vec4(color,1.);`);
  const dark=material(.043,25,.62);
  for(const s of [-1,1]){
    const x0=s===1?55.74:-53.08;
    const eye=group(cranium,0,1,0);
    patch(eye,cornea,44,18,(u,v)=>{
      const x=(u*2-1),k=pow(max(.00001,1-x*x),.481);
      const dx=x*(29.44-.35*(1-2*v));
      const y=300.45+mix(-27.25,26.75,v)*k+1.7*x*x;
      return point(x0+dx,y,faceDepth(x0+dx,y-1)+1.34+8.75*k*k*sin(v*PI));
    });
    const shut=group(cranium);
    stroke(shut,dark,[75,46,32],t=>{
      const x=x0+(t-.5)*48,y=304-8.45*sin(t*PI);
      return point(x,y,faceDepth(x,y)+1.9);
    },t=>2.29*pow(max(.002,sin(t*PI)),.533),25);
    lids.push({eye,shut});
  }
  const mouthMat=coat(`
    vec2 q=st*2.-1.;
    float h=st.y+.12*q.x*q.x;
    vec3 c=front(p.xy);
    vec3 line=mix(vec3(.379,.122,.078),vec3(.725,.291,.198),smoothstep(.12,.97,h));
    line=mix(line,vec3(.929,.487,.373),smoothstep(.63,.88,h));
    line*=1.-.31*pow(abs(q.x),4.);
    gl_FragColor=vec4(mix(c,line,smoothstep(.0,.095,joy)),1.);`);
  const mouthMesh=patch(cranium,mouthMat,40,16,()=>[0,0,0]);
  mouthMesh.frustumCulled=false;
  let smileCache=-1;
  function smile(v){
    if(abs(smileCache-v)<.002)return;
    params.joy.value=smileCache=v;
    const attr=mouthMesh.geometry.attributes.position;
    for(let i=0;i<=40;i++){
      const q=i/20-1, x=2.91+q*mix(7.67,28.78,v);
      const center=388.3+mix(.65,-11.2*v,q*q);
      const ry=mix(8.36,9.67,v)*pow(max(0,1-q*q),mix(.5,.84,v));
      for(let j=0;j<=16;j++){
        const y=center+ry*(j/8-1);
        attr.setXYZ(j*41+i,x,300-y,faceDepth(x,y)+.67);
      }
    }
    attr.needsUpdate=true;
  }

  const glasses=group(cranium), band=group(head);
  const enamel=material(.23,31,.035);
  const frames=[57,52,49],silver=[202,216,232],shell=[241,247,255],navy=[34,59,97],blue=[44,130,219];
  const pad=(parent,c,x,y,z,w,h,d,mat=enamel)=>oval(parent,mat,c,x,y,z,w,h,d);
  for(const s of [-1,1]){
    const xc=s===1?68.52:-65.75;
    stroke(glasses,enamel,frames,t=>{
      const a=t*tau,x=xc+49.68*cos(a)*(1-.007*sin(a));
      return point(x,300.93+46.29*sin(a),190.6-.00128*x*x);
    },1.966,110,12);
    pad(glasses,frames,xc+s*54.29,12.4,172.4,8.59,3.94,3.87);
    pad(glasses,[51,46,41],xc-s*49.01,-10.39,189.64,2.11,7.76,3.41);
    const temple=new T.CatmullRomCurve3([[124,287,172],[130,287.6,164],[139,292,132],[145,296,84],[150,299,38],[149,310,11]].map(([x,y,z])=>v3(...point(1.4+s*x,y,z))));
    stroke(glasses,enamel,frames,t=>temple.getPoint(t).toArray(),1.986,38,10);
  }
  stroke(glasses,enamel,frames,t=>point(1.71+(t-.5)*39.4,288.1-4.58*pow(sin(PI*t),.81),190.3+1.88*sin(t*PI)),2.148,28,11);

  const hairSkin=coat(`
    // All hair vertices are opaque. Projection weights only change the colour,
    // never which parts of the mesh exist in the depth buffer.
    float y=p.y;
    float rise=1.-smoothstep(45.,147.,y);
    float sideRise=1.-smoothstep(46.,169.,y);
    float coreEdge=1.-smoothstep(255.,308.,y);
    float t=1.-.016*coreEdge-.035*rise;
    float backY=641.+y+30.*rise;
    float sideY=y+27.*sideRise;
    float frontY=y+18.*rise;
    vec3 f=front(vec2(p.x*t+sign(p.x)*2.35*smoothstep(152.,196.,y)*smoothstep(68.,112.,abs(p.x)),frontY));
    // Match the rear foreshortening in the side references. Pull UVs
    // inward before they can cross the silhouette or a visible ear.
    float rear=smoothstep(34.,178.,-p.z);
    float napeBias=smoothstep(290.,436.,y);
    float backArc=smoothstep(14.,78.,-p.z);
    float lcoord=mix(932.,leftU(p),t)-rear*6.-backArc*napeBias*13.;
    float rcoord=mix(868.,rightU(p),t)+rear*21.+backArc*napeBias*28.;
    vec3 l=ref(lcoord,sideY);
    vec3 b=ref(321.6-p.x*t,backY);
    vec3 r=ref(rcoord,sideY+646.);
    vec4 red=vec4(f.r,l.r,b.r,r.r);
    vec4 green=vec4(f.g,l.g,b.g,r.g);
    vec4 valid=(1.-smoothstep(vec4(.403),vec4(.59),red))*
               (1.-smoothstep(vec4(.283),vec4(.48),green));
    vec2 n=normalize(p.xz+vec2(.001,.001));
    vec2 up=normalize(viewDir.xz);
    vec2 L=vec2(.945,.327),R=vec2(-.978,.21);
    vec4 facing=vec4(n.y,dot(n,L),-n.y,dot(n,R));
    vec4 fit=vec4(up.y,dot(up,L),-up.y,dot(up,R));
    vec4 aligned=smoothstep(vec4(.785),vec4(.995),fit);
    float crown=1.-smoothstep(55.,144.,y);
    vec4 support=smoothstep(vec4(.08),vec4(.77),facing);
    vec4 w=weights(p);
    // Keep fine fibres at the outline at the matching source angle, but
    // gradually replace foreshortened UVs with their neighbours on a turn.
    vec4 normalWeight=max(support,.013+aligned*.93);
    w=w*normalWeight+support*.085*(1.-max(max(aligned.x,aligned.y),max(aligned.z,aligned.w)));
    w=mix(w,.05*support+pow(max(fit,vec4(.0)),vec4(5.)),crown*.84);
    w*=valid;
    vec3 source=colorMix(w,f,l,b,r);
    // Use inward UVs in zones that none of the four cameras can see.
    vec3 top=ref(325.+p.x*.65,766.+p.z*.265+y*.16);
    vec3 back=ref(322.-.61*p.x,746.+.53*y);
    float id=smoothstep(-10.,10.,p.x);
    vec3 side=mix(ref(792.+p.z*.29,718.+.597*y),ref(1012.-p.z*.3,71.+.61*y),id);
    vec3 core=mix(back,side,smoothstep(.24,.86,abs(n.x)));
    core=mix(core,top,1.-smoothstep(75.,152.,y));
    core*=1.-.26*smoothstep(182.,365.,y);
    vec3 c=mix(core,source,smoothstep(.006,.15,dot(w,vec4(1.))));
    float brow=smoothstep(132.,157.,y)*(1.-smoothstep(167.,207.,y))*smoothstep(132.,164.,p.z);
    c=mix(c,front(vec2(p.x*.83,129.+.079*p.z)),.71*brow);
    float helix=smoothstep(264.,305.,y)*(1.-smoothstep(340.,361.,y))*smoothstep(109.,142.,abs(p.x));
    c=mix(c,core*1.05,helix*(1.-smoothstep(42.,92.,abs(p.z-38.)))*.996);
    // Nape and temple share the same calibrated side UVs.
    vec3 temple=p.x>0.?ref(leftU(p),y):ref(rightU(p),y+646.);
    vec3 neckHair=ref(1028.-p.z*.24,295.+(y-344.)*.47);
    float nape=smoothstep(294.,371.,y)*smoothstep(-132.,-14.,p.z);
    c=mix(c,neckHair*.96,nape*.88);
    c=mix(c,temple,smoothstep(355.,385.,y)*smoothstep(-44.,-17.,p.z)*
      smoothstep(.48,.935,abs(viewDir.x))*smoothstep(-.38,.02,viewDir.z));
    gl_FragColor=vec4(c,1.);
`);
  // One continuous head of hair from the parting to the nape. Each half
  // shares both its centre lines with its neighbour, including the crown.
  const crownRows=[
    [38,.01,53.01,-52.99,29],[40,19,72,-34,30],[44,37,88,-17,30],
    [50,58,104,0,28],[57,79,120,16,20],[66,110,127,49,2],[78,129,145,85,-3],
    [94,147,163,112,-2],[113,163,181,133,-2],[130,174,189,156,-3],
    [148,185,196,167,-3],[170,191,198,183,-2],[194,196,194,191,-1],
    [212,197,187,197,-2],[243,188,177,195,-2],[274,174,165,188,-2],[298,164,156,183,-1],
    [324,151,132,171,0],[348,143,112,157,0],[380,130,94,130,0],[404,121,82,105,0],
    [430,100,59,78,0],[443,83,46,57,0]];
  const edgeProfile=[[38,0,0,53],[154,0,0,185],[160,0,0,171],[162,10,4,169],[166,50,43,166],
    [170,63,55,160],[180,80,77,151],[190,92,90,145],[201,101,99,139],[220,113,111,128],[240,119,120,119],
    [254,124,126,113],[270,130,131,105],[285,134,135,98],[303,136,137,94],[327,136,138,92],[336,137,138,88],
    [342,137,137,54],[348,133,133,46],[351,131,131,41],[363,125,125,35],[381,113,113,25],
    [399,98,98,21],[420,78,78,19],[443,59,59,18]];
  function hairPoint(s,u,y){
    const [radius,front,rear,c]=curve(crownRows,y);
    const [el,er,ez]=curve(edgeProfile,y),edge=s>0?er:el;
    const start=y<=160?0:Math.asin(max(-1,min(1,(edge-s*c)/radius)));
    const taper=smooth((y-326)/20);
    const a=mix(mix(start,PI/2,taper),PI,u);
    const phi=cos(a),full=sin(PI*u);
    const x=mix(c+s*radius*sin(a),s*edge*pow(max(0,cos(u*PI/2)),.94)*(1-.035*bell(u/.092)),taper);
    const w=smooth((y-38)/27);
    const wave=s*.75*sin(a*21+y*.019)*sin(a*9+y*.029);
    const lift=full*(1.5*sin(18*a+.029*y)+1.38*cos(10*a-.031*y));
    const hub=(front-rear)*.5*(1-smooth((y-61)/90));
    let z=hub+phi*(phi>0?front-hub:rear+hub);
    z=mix(z,ez-(rear+ez)*sin(PI*u*.5),taper);
    z=mix(z,max(ez,faceDepth(x,y)+1.3),smooth((y-144)/16)*bell(u/.144)*(1-taper));
    const top=(1-smooth((y-58)/70))*w;
    const ridges=2.6*sin(x*.106+z*.039)+1.55*sin(z*.15-x*.09)+1.1*cos(.19*x-.04*z);
    const part=9*bell((x+29-.093*z)/16)*smooth((z-34)/30);
    // A small central peak overlaps the skin at the base of the parting.
    const peak=5.4*bell((x-1.)/17)*bell((y-162)/12)*smooth((z-121)/25);
    return point(x+wave*full*w,y+top*(ridges+part)+peak,z+lift*w);
  }
  for(const s of [-1,1]){
    patch(cranium,hairSkin,96,208,(u,v)=>hairPoint(s,u,38+405*v));
    // Roll the inside edge into the skin so even a grazing view or a nod
    // never exposes a crack between the cheek, sideburn and collar.
    patch(cranium,hairSkin,9,208,(u,v)=>{
      const y=38+405*v,[x,h,z]=hairPoint(s,0,y);
      const inset=faceDepth(x,y);
      const depth=mix(min(inset-12,z-8),z-12,smooth((y-326)/15));
      const t=smooth((y-152)/7)*u;
      return [x*(1-t*(.011+.21*smooth((y-326)/19))),h,mix(z,depth,t)];
    });
  }

  // Tapered flyaways follow splines in object space. Each strand has a
  // 3D centreline and a subpixel width even from a grazing angle.
  function addFibres(){
    const pts=[],tgt=[],sizes=[],tints=[],indices=[];
    let seed=6149;
    function random(){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      return seed/4294967296;
    }
    const rnd=()=>2*random()-1;
    function strand(fn,radius,light,count=22){
      const base=pts.length/3;
      const warm=1+.05*rnd(),phase=rnd()*PI;
      for(let i=0;i<=count;i++){
        const t=i/count,xyz=fn(t),a=fn(max(0,t-.002)),b=fn(min(1,t+.002));
        const d=[b[0]-a[0],a[1]-b[1],b[2]-a[2]];
        const length=Math.hypot(...d)||1;
        const w=radius*pow(max(1-t,.003),.72)*(.8+.28*sin(t*PI));
        const c=light*(.77+.23*sin(t*PI)+.13*sin(t*7+phase));
        for(const sign of [-1,1]){
          pts.push(...point(...xyz));tgt.push(...d.map(n=>n/length));
          sizes.push(w*sign);
          tints.push(c*warm,c*.775,c*.665);
        }
        if(i<count){
          const j=base+2*i;indices.push(j,j+1,j+2,j+1,j+3,j+2);
        }
      }
    }
    function lock(a,b,c,d,num,spread,thickness){
      for(let i=0;i<num;i++){
        const off=rnd(),twist=rnd(),drift=rnd();
        const path=(t)=>{
          const u=1-t;
          const q=k=>u*u*u*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t*t*t*d[k];
          return [q(0)+spread*(drift*t+twist*.45),q(1)+spread*(off*.65+twist*t*.54)+.6*sin(t*6+off),q(2)+spread*(twist*1.4+drift*t)];
        };
        strand(path,thickness*(random()*.56+.47),35+random()*36,30);
      }
    }
    // Parting, two main sweeps, cowlick, and the two front temple curls.
    lock([-36,81,74],[-14,37,69],[30,19,40],[82,53,22],24,7,.97);
    lock([-31,75,74],[-14,31,56],[18,11,36],[57,33,19],11,4,.82);
    lock([-41,89,66],[-27,44,58],[-27,32,50],[3,19,42],5,4,.73);
    lock([-23,78,61],[-11,37,33],[3,26,22],[24,36,12],5,5,.74);
    lock([-11,65,85],[19,28,62],[70,26,56],[110,67,47],16,6,1.05);
    lock([-24,92,55],[-40,54,61],[-65,53,55],[-94,65,52],10,5,.95);
    lock([-27,84,72],[-38,50,61],[-47,48,56],[-69,39,44],6,5,.72);
    lock([-43,79,43],[-62,51,55],[-103,58,36],[-134,92,22],12,6,.87);
    lock([15,69,-7],[0,42,-12],[-33,36,-15],[-59,58,-25],7,3,.69);
    lock([0,61,9],[6,38,3],[-8,36,-7],[-29,42,-16],3,3,.55);
    lock([-15,66,8],[11,39,-6],[43,39,-16],[67,71,-30],11,5,.75);
    lock([-25,78,82],[-28,55,66],[-40,51,62],[-55,39,52],6,4,.62);
    for(const s of [-1,1]){
      lock([s*87,159,129],[s*74,115,161],[s*35,117,186],[s*10,149,194],8,5,.68);
      lock([s*134,141,69],[s*159,91,12],[s*190,144,2],[s*188,194,-11],10,6,.70);
      lock([s*161,143,54],[s*188,157,31],[s*202,177,23],[s*194,217,10],6,5,.61);
      lock([s*137,293,84],[s*143,302,85],[s*142,330,74],[s*137,338,70],11,3,.94);
    }
    // Soft silhouette at the temples and back. All roots pierce the shell.
    for(const s of [-1,1])for(let j=0;j<315;j++){
      const u0=.15+.71*random(), y0=71+random()*186;
      const len=21+23*random(),amount=1+random()*3.8,drift=.015+.062*random();
      const bend=1.1+rnd()*.46;
      strand(t=>{
        const u=max(.002,min(.995,u0+drift*t));
        const [x,h,z]=hairPoint(s,u,y0+len*t);
        const k=(-5+amount*1.7*sin(t*2.8)+3.5*t)/Math.hypot(x,z);
        return [x*(1+k),300-h-2.1*sin(t*bend),z*(1+k)];
      },.24+random()*.48,39+random()*28,9);
    }
    const fibres=new T.BufferGeometry();
    fibres.setAttribute('position',new T.Float32BufferAttribute(pts,3));
    fibres.setAttribute('along',new T.Float32BufferAttribute(tgt,3));
    fibres.setAttribute('strandWidth',new T.Float32BufferAttribute(sizes,1));
    fibres.setAttribute('shade',new T.Float32BufferAttribute(tints,3));
    fibres.setIndex(indices);
    const satin=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:`
      attribute vec3 along,shade;
      attribute float strandWidth;
      varying vec3 colorRGB;
      void main(){
        vec4 view=modelViewMatrix*vec4(position,1.);
        vec3 tangent=mat3(modelViewMatrix)*along;
        vec2 normal=vec2(-tangent.y,tangent.x)/max(.0001,length(tangent.xy));
        view.xy+=normal*strandWidth*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*view;
        colorRGB=shade/255.;
      }`,fragmentShader:`varying vec3 colorRGB;
      void main(){gl_FragColor=vec4(colorRGB,1.);}`});
    add(cranium,fibres,satin);
  }
  addFibres();

  // Garment: the sloping shoulder shell, standing collar, nape and folded knit
  // have their own projections to avoid sampling the face above the neckline.
  const fleece=coat(`
    float t=640.-abs(640.-p.y);
    float taper=1.-.00215*max(p.y-642.,0.);
    vec3 f=front(vec2(p.x*taper,t));
    vec3 b=ref(321.-p.x*taper,1306.-abs(665.-p.y));
    vec3 l=ref(leftU(p*vec3(taper,1.,taper))-29.,t);
    vec3 r=ref(rightU(p*vec3(taper,1.,taper))+30.,1306.-abs(660.-p.y));
    vec4 w=weights(p);
    vec4 valid=1.-smoothstep(vec4(.217),vec4(.325),vec4(f.r,l.r,b.r,r.r));
    vec2 n=normalize(p.xz);
    vec4 sides=vec4(n.y,dot(n,vec2(.945,.327)),-n.y,dot(n,vec2(-.978,.21)));
    float snap=smoothstep(.94,.995,max(max(viewDir.z,-viewDir.z),max(dot(viewDir.xz,vec2(.945,.327)),dot(viewDir.xz,vec2(-.978,.21)))));
    w*=mix(smoothstep(vec4(.10),vec4(.7),sides),vec4(1.),snap);
    w+=.255*(1.-snap)*smoothstep(vec4(.18),vec4(.77),sides);
    w*=valid;
    vec3 c=colorMix(w,f,l,b,r);
    vec3 cloth=front(vec2(.28*p.x,592.+21.*sin(.04*p.y)))*1.04;
    float drift=1.-snap;
    float edge=abs(normalize(N).z);
    vec3 knit=front(vec2(p.x*.63,clamp(t,566.,644.)));
    if(p.y>527.){
      float k=smoothstep(527.,574.,p.y);
      c=mix(c,knit*(.87+.12*edge),k*drift*.14);
    }
    c=mix(cloth,c,smoothstep(.0,.095,dot(w,vec4(1.))));
    gl_FragColor=vec4(c,1.);`);
  const shoulderRings=[[460,80,84],[480,111,103],[495,139,114],[510,157,112],[532,181,112],
    [556,205,121],[585,223,131],[607,234,140],[646,251,152],[748,272,170],[811,274,170]];
  patch(jumper,fleece,120,59,(u,v)=>{
    const a=(u-.5)*tau,y=mix(460,811,v),[r,d]=curve(shoulderRings,y);
    const seam=bell((abs(sin(a))-.64)/.049);
    return point(2.4+r*sin(a),y,cos(a)*(d-6.5*seam));
  },true);
  const neckMat=material(.003,9,1);
  oval(jumper,neckMat,[75,45,32],1,-135,23,67,63,70);
  const turn=x=>Math.sign(x)*pow(abs(x),.612);
  patch(jumper,fleece,180,42,(u,v)=>{
    const a=tau*u,k=tau*v,r=103.6+23.9*turn(cos(k))+.88*cos(53*a+k*.37);
    const dy=cos(a)>0?31*pow(cos(a),1.45):-3*cos(a);
    const y=465+dy+39.8*turn(sin(k))+3.7*cos(k)+.4*sin(31*a);
    return point(2.7+r*sin(a),y,cos(a)*(r+1)+2);
  },true);

  // The front and back rails meet above each ear.
  function rail(t,k,r=0){
    const a=PI*t;
    return [(1.578+r)*cos(a),.322+(1.819+r)*sin(a),.093+k*(.155+.242*sin(a))];
  }
  for(const k of [-1,1]){
    stroke(band,enamel,silver,t=>rail(t,k),.055,64,12);
    stroke(band,enamel,navy,t=>rail(t,k,.04),.021,64,10);
    for(const i of [.146,.334,.5,.666,.854]){
      const m=group(band,...rail(i,k));m.rotation.z=PI*(i-.5);
      pad(m,navy,0,-.015,0,.124,.09,.122);
      pad(m,shell,0,.051,0,.112,.068,.11);
      pad(m,blue,0,.086,0,.073,.045,.074);
      pad(m,[131,237,255],0,.126,0,.041,.011,.042);
    }
  }
  for(const s of [-1,1]){
    const e=group(band,1.51*s,.296,.085);
    e.rotation.z=-s*.114;
    pad(e,navy,0,0,0,.098,.257,.303);
    pad(e,shell,.058*s,.012,0,.133,.236,.281);
    pad(e,navy,.152*s,.006,0,.059,.179,.211);
    pad(e,blue,.194*s,.005,0,.044,.122,.144);
    pad(e,[137,245,255],.232*s,.004,0,.016,.056,.071);
    pad(e,[65,196,236],s*.07,.044,.266,.032,.068,.019);
  }
  glasses.visible=band.visible=false;

  function pose({spin=0,nod=0,yaw=0,tilt=0,lookX=0,lookY=0,blink=0,joy=0,breath=0,specs=true,eeg=false}={}){
    model.position.y=22.5*scale-.155;
    model.rotation.set(tilt,spin,0,'XYZ');
    glasses.visible=specs;band.visible=eeg;
    params.wear.value=specs?1:0;
    params.gaze.value.set(lookX*6.3,-lookY*3.7);
    headRig.rotation.set(nod,yaw,-.051*joy,'YXZ');
    headRig.position.y=-128+1.57*breath+1.23*joy;
    neckJoint.rotation.copy(headRig.rotation);
    neckJoint.position.y=-.94+scale*(1.57*breath+1.23*joy);
    jumper.scale.y=1-.007*breath;
    params.aperture.value=(1-.21*joy)*(1-blink);
    for(const e of lids){
      e.eye.visible=blink<.85;
      e.eye.scale.y=params.aperture.value;
      e.shut.visible=!e.eye.visible;
    }
    smile(joy);
  }
  pose();
  return pose;
};
