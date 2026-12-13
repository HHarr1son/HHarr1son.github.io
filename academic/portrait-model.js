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
  const params={atlas:{value:map},gaze:{value:new T.Vector2()},joy:{value:0},wear:{value:1}};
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
    uniform float joy,wear;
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
    // Interpolate the narrow parts of the face that were hidden by the rims.
    // The actual glasses are a separate set of swept tubes and hinges.
    vec3 clearFace(vec2 a){
      vec2 d=a-vec2(a.x>0.?68.7:-65.9,301.);
      float r=ell(d,49.65,46.2);
      vec3 c=front(a);
      if(abs(r-1.)<.126){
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
    vec3 color=clearFace(a);
    if(wear<.5){
      vec3 clear=skinTone(x,y)*mix(vec3(.936,.853,.802),vec3(1.),smoothstep(240.,347.,y));
      clear*=1.-.055*ga((x-55.)/55.)*ga((y-277.)/24.);
      float mask=smoothstep(235.,268.,y)*(1.-smoothstep(330.,371.,y))*(1.-smoothstep(113.,137.,x));
      color=mix(color,clear,mask*.98);
    }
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
    float clean=smoothstep(.72,.875,profile.r)*smoothstep(.066,.137,profile.r-profile.g);
    float cheekArea=smoothstep(331.,353.,y)*smoothstep(24.,62.,x);
    color=mix(color,profile,clean*nearSide*cheekArea*.9);
    float auricle=smoothstep(62.,107.,x)*smoothstep(248.,334.,y)*smoothstep(.0,.82,abs(viewDir.x));
    color*=1.-auricle*(.16*ga((p.z-21.)/33.)+.019*ga((y-382.)/20.));
    if(y>378.&&p.z<28.)color*=1.-.16*smoothstep(378.,424.,y)*(1.-smoothstep(8.,28.,p.z));
    color=mix(color,profile,(1.-smoothstep(23.,66.,p.z))*nearSide*cheekArea*smoothstep(356.,382.,y));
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
      if(f.r<.72||f.r-f.g<.052)f=peach*.955;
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
    vec2 delta=p.xy-center-gaze;
    float r=ell(delta,16.28,20.84);
    vec2 q=(st-.5)*2.;
    float cr=length(q);
    vec3 c=front(p.xy);
    vec3 white=mix(vec3(.989,.967,.943),vec3(.853,.746,.685),sat(.31*cr+.5*cr*cr+.30*max(0.,-q.y)));
    float old=ell(p.xy-center,16.39,21.1);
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



  // The crown is a relief shell. The front hairline is traced separately
  // from its outer silhouette, so a turn reveals the forehead and sideburns.
  const hairSkin=coat(`
    float y=p.y;

    vec3 f=front(p.xy);
    vec3 l=ref(leftU(p),y);
    vec3 b=ref(321.6-p.x,y+641.);
    vec3 r=ref(rightU(p),y+646.);
    vec4 w=weights(p);
    vec4 fit=vec4(viewDir.z,dot(viewDir.xz,vec2(.945,.327)),-viewDir.z,dot(viewDir.xz,vec2(-.978,.21)));
    fit/=max(.84,length(viewDir.xz));
    vec4 axis=smoothstep(vec4(.945),vec4(.995),fit);
    float fsum=dot(axis,vec4(1.));
    vec4 mat=vec4(f.g,l.g,b.g,r.g);
    vec4 red=vec4(f.r,l.r,b.r,r.r);
    float outside=dot(axis,mat);
    float edge=abs(normalize(N).z);
    float primary=dot(axis,red);
    // The outline retains fine hair tips. Never cut a hole in the interior
    // of the scalp if a projection walks across a different silhouette.
    float green=dot(axis,mat-red);
    if((y<142. || edge<.67 || y>210.) && green>.011 && outside>.539 && fsum>.93)discard;
    if(y<77. && outside>.558 && fsum>.93)discard;
    if(y<150. && fsum<=.93){
      vec4 key=pow(max(fit,vec4(.0)),vec4(9.));
      float cut=dot(key,mat)/max(.001,dot(key,vec4(1.)));
      float boundary=38.+.0022*p.x*p.x+.0021*(p.z-29.)*(p.z-29.)+2.*sin(p.x*.123+p.z*.061);
      if(cut>.509 && y<boundary)discard;
    }
    if(y>153. && y<342. && p.z>30. && f.r>.56 && axis.x>.84 && abs(p.x)<145.)discard;

    vec4 ok=1.-smoothstep(vec4(.451),vec4(.63),red);
    ok*=1.-smoothstep(vec4(.307),vec4(.55),mat);
    if(y>277.&&y<305.&&abs(p.x)>103.)w.x*=.82;
    // Side photographs are oblique. Taper the weight before their far edge.
    vec2 n=normalize(p.xz+vec2(.001,.001));
    vec4 facing=vec4(n.y,dot(n,vec2(.945,.327)),-n.y,dot(n,vec2(-.978,.21)));
    vec4 safe=smoothstep(vec4(.17),vec4(.69),facing);
    w*=ok*mix(safe,vec4(1.),max(axis,vec4(1.-smoothstep(62.,141.,y))));
    w+=ok*safe*(1.-sat(fsum))*.19;
    vec3 source=colorMix(w,f,l,b,r);
    // Secondary fibre UVs tucked inside each quadrant for crown/temple seams.
    float fall=1.-smoothstep(200.,360.,y);
    vec3 q=vec3(p.x*.725,clamp(y*.59+87.,101.,325.),p.z*.73);
    vec3 back=ref(322.-q.x,q.y+641.);
    vec3 left=ref(1008.-.438*q.z,q.y);
    vec3 right=ref(805.+.39*q.z,q.y+646.);
    vec3 core=mix(back,p.x>0.?left:right,smoothstep(.1,.77,abs(normalize(p.xz).x)));
    core=mix(ref(324.+p.x*.70,778.+p.z*.28+y*.15),core,smoothstep(91.,168.,y));
    if(core.r>.38||core.g>.32)core=ref(322.-q.x,810.+p.z*.29);
    core*=.72+.24*fall;
    float wt=dot(w,vec4(1.));
    vec3 c=mix(core,source,smoothstep(.0,.079,wt));
    if(outside>.13 && fsum>.98 && primary<.586 && y<142. && abs(viewDir.y)<.16){
      vec3 strand=axis.x*f+axis.y*l+axis.z*b+axis.w*r;
      c=mix(c,strand,smoothstep(.98,1.,fsum));
    }
    if(abs(p.x)>54.&&p.z>-80.&&y>330.){
      vec3 nearHair=ref(1015.-.39*p.z,clamp(y-15.,321.,362.));
      if(nearHair.r>.35)nearHair=ref(1042.-p.z*.11,300.+.7*(y-330.));
      c=mix(c,nearHair,smoothstep(330.,349.,y)*smoothstep(-80.,0.,p.z)*.82);
    }
    if(y>353. && p.z>-44.){
      vec3 temple=p.x>0.?l:r;
      float nearSide=smoothstep(.49,.894,abs(viewDir.x))*smoothstep(-.33,.04,viewDir.z);
      c=mix(c,temple,smoothstep(357.,386.,y)*nearSide*smoothstep(-44.,-17.,p.z));
    }
    gl_FragColor=vec4(c,1.);`);
  const crownRows=[
    [14,.1,64,-63.9,3],[24,43,102,-10,12],[36,77,123,24,15],
    [49,107,138,47,6],[63,132,146,69,-2],[82,144,151,105,-3],
    [101,160,177,133,-2],[121,176,188,154,-2],[146,190,197,181,-2],
    [169,197,207,192,-2],[189,199,207,197,-1],[216,200,199,202,-1.7],
    [243,190,183,201,-2.5],[274,177,168,196,-1.8],[298,167,160,187,-1.1],
    [324,153,141,174,0],[348,144,112,157,0],[380,132,94,130,0],[404,125,82,105,0],
    [430,100,59,78,0],[443,83,46,57,0]];
  // Width and depth of the open arch of the fringe, independent on both sides.
  const edgeProfile=[[14,0,0,116],[154,0,0,185],[160,0,0,173],[162,11,3,169],[166,50,43,166],
    [170,64,56,160],[180,81,77,151],[190,93,90,145],[201,102,99,139],[220,114,111,128],[240,120,121,119],
    [254,126,127,113],[270,131,132,105],[285,135,136,98],[303,136,138,94],[327,136,138,92],[339,137,139,91],
    [342,138,138,56],[348,134,134,52],[351,132,132,46],[363,126,126,41],[381,115,115,35],
    [399,99,99,33],[420,79,79,31],[443,59,59,29]];
  for(const s of [-1,1]){
    const cap=patch(cranium,hairSkin,90,165,(u,v)=>{
      const y=mix(14,443,v);
      const [radius,front,rear,c]=curve(crownRows,y);
      const [el,er,ez]=curve(edgeProfile,y), edge=s>0?er:el;
      const start=y<160?0:Math.asin(sat((edge-s*c)/radius));
      const taper=smooth((y-319)/23);
      const startAngle=mix(start,PI/2,taper);
      const a=mix(startAngle,PI,u);
      const phi=cos(a);
      const newX=mix(c+s*radius*sin(a),s*edge*pow(max(0,cos(u*PI/2)),.94)*(1-.037*bell(u/.092)),taper);
      const dx=.75*sin(a*21+y*.019)*sin(a*9+y*.029);
      const full=sin(PI*u);
      const lift=full*(1.76*sin(18*a+.029*y)+1.47*cos(10*a-.031*y));
      const hub=(front-rear)*.5*(1-smooth((y-61)/90));
      let z=hub+phi*(phi>0?front-hub:rear+hub);
      // The nape curves down to the ribbed collar.
      z=mix(z,ez-(rear+ez)*sin(PI*u*.5),taper);
      const edgeDepth=max(ez,faceDepth(newX,y)+1.1);
      const shade=mix(z,edgeDepth,smooth((y-144)/16)*bell(u/.144)*(1-taper));
      return point(newX+dx*full,y,shade+lift);
    });
    cap.material=hairSkin.clone();
    cap.material.uniforms=params;
    cap.material.side=s>0?T.BackSide:T.FrontSide;
    patch(cranium,hairSkin,7,93,(u,v)=>{
      const y=mix(155,336,v)+(1.4*sin(21*u)-4*u)*pow(v,29);
      const [el,er,ez]=curve(edgeProfile,y),x=s*(s>0?er:el);
      const inset=faceDepth(x,y);
      return point(x-s*u*1.2,y,mix(max(ez,inset+1.1)+1,inset-15,u));
    });
  }
  // A second dome under the parting fills areas obscured in every reference
  // camera, such as the crown of the head when looking down.
  const undercoat=coat(`
    vec3 q=vec3(p.x*.76,108.+p.z*.24+.091*p.y,p.z);
    vec3 col=ref(322.+q.x,641.+q.y);
    if(col.g>.32)col=ref(323.+p.x*.56,788.+p.z*.21);
    gl_FragColor=vec4(col*1.06,1.);`);
  patch(cranium,undercoat,92,26,(u,v)=>{
    const a=tau*u, k=v*PI*.5;
    return point(3+sin(k)*sin(a)*161,161-106*cos(k),16+sin(k)*cos(a)*154);
  },true);

  // Garment: the sloping shoulder shell, standing collar, nape and folded knit
  // have their own projections to avoid sampling the face above the neckline.
  const fleece=coat(`
    float t=644.-abs(644.-p.y);
    float taper=1.-.00215*max(p.y-642.,0.);
    vec3 f=front(vec2(p.x*taper,t));
    vec3 b=ref(321.-p.x*taper,1310.-abs(669.-p.y));
    vec3 l=ref(leftU(p*vec3(taper,1.,taper))-29.,t);
    vec3 r=ref(rightU(p*vec3(taper,1.,taper))+30.,1310.-abs(664.-p.y));
    vec4 w=weights(p);
    vec4 valid=1.-smoothstep(vec4(.217),vec4(.325),vec4(f.r,l.r,b.r,r.r));
    vec2 n=normalize(p.xz);
    vec4 sides=vec4(n.y,dot(n,vec2(.945,.327)),-n.y,dot(n,vec2(-.978,.21)));
    float snap=smoothstep(.94,.995,max(max(viewDir.z,-viewDir.z),max(dot(viewDir.xz,vec2(.945,.327)),dot(viewDir.xz,vec2(-.978,.21)))));
    w*=mix(smoothstep(vec4(.10),vec4(.7),sides),vec4(1.),snap);
    w+=.255*(1.-snap)*smoothstep(vec4(.18),vec4(.77),sides);
    w*=valid;
    if(p.y>488.&&p.y<644.&&f.r>.48&&viewDir.z>.965)discard;
    if(p.y>483.&&p.y<666.&&viewDir.z<-.971&&b.r>.48)discard;
    vec3 c=colorMix(w,f,l,b,r);
    vec3 cloth=front(vec2(.28*p.x,590.+mod(p.y,49.)))*1.13;
    float drift=1.-snap;
    float edge=abs(normalize(N).z);
    vec3 knit=front(vec2(p.x*.63,clamp(t,566.,644.)));
    if(p.y>527.){
      float k=smoothstep(527.,574.,p.y);
      c=mix(c,knit*(.87+.12*edge),k*drift*.47);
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
  oval(jumper,neckMat,[106,63,39],1,-135,28,63,63,66);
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
    for(const e of lids){
      e.eye.visible=blink<.84;
      e.eye.scale.y=(1-.21*joy)*(1-blink);
      e.shut.visible=!e.eye.visible;
    }
    smile(joy);
  }
  pose();
  return pose;
};
