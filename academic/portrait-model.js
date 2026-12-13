// A procedural portrait. The face, hair, eyes and clothes are all 3D surfaces.
// Coordinates are in head radii, with the eye line at y=0 and +z toward the lens.
window.createShuaiModel = function (T, scene) {
  'use strict';
  const {sin,cos,abs,sqrt,pow,max,min,exp,PI}=Math, tau=2*PI;
  const mix=(a,b,t)=>a+(b-a)*t, sat=t=>min(1,max(0,t)), bell=v=>exp(-v*v);
  const smooth=x=>sat(x)**2*(3-2*sat(x));
  const v3=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  const group=(parent,x=0,y=0,z=0)=>{
    const g=new T.Group();parent.add(g);g.position.set(x,y,z);return g;
  };
  const root=group(scene), torso=group(root), neckJoint=group(root,0,-.84,-.09);
  const head=group(neckJoint,0,.84,.09);
  const col=(base,other,t)=>[mix(base[0],other[0],t),mix(base[1],other[1],t),mix(base[2],other[2],t)];
  const tone=(base,t)=>base.map(x=>x*t);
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
  const skin=material(.036,16,1),matte=material(.014,18,.6);
  const flesh=[255,221,181],salmon=[249,135,120],espresso=[40,30,34];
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
  // The sculpt is built around the eye line in the four-view reference.
  // Cross sections describe height, cheek radius and front and back extents.
  const rings=[
    [-1.053,.001,.396,.394],[-1.035,.306,.737,.054],[-.98,.530,1.01,-.28],
    [-.864,.760,1.203,-.62],[-.71,.885,1.268,-.835],[-.50,.964,1.300,-.994],
    [-.29,.994,1.287,-1.104],[-.05,1.003,1.273,-1.149],[.19,1.027,1.283,-1.17],
    [.46,1.064,1.292,-1.19],[.76,1.10,1.239,-1.164],[1.02,1.045,1.098,-1.031],
    [1.26,.912,.923,-.902],[1.5,.635,.62,-.66],[1.67,.003,.017,.012]
  ];
  function relief(x,y){
    const ax=abs(x);
    return .041*bell(x/.119)*bell((y+.113)/.23)
      -.045*bell((ax-.393)/.239)*bell(y/.192)
      +.019*bell((ax-.429)/.311)*bell((y-.397)/.173)
      +.055*bell((ax-.614)/.247)*bell((y+.349)/.20)
      +.024*bell(x/.265)*bell((y+.604)/.178);
  }
  const depth=(x,y,r=curve(rings,y))=>r[1]*pow(max(0,1-(x/r[0])**2),.420)+relief(x,y);
  const face=(x,y,extra=0)=>[x,y,depth(x,y)+extra];
  patch(head,skin,152,118,(u,v)=>{
    const a=(u-.5)*tau,y=mix(-1.053,1.67,v),r=curve(rings,y);
    const x=sin(a)*r[0],z=cos(a)>=0?depth(x,y,r):r[2]*-cos(a), ax=abs(x);
    let c=flesh;
    if(z>0){
      const cheeks=bell((ax-.61)/.253)*bell((y+.424)/.17);
      c=col(c,salmon,.53*cheeks);
      const edge=1.022-.075*ax-.96*ax**7-.046*bell(x/.16);
      const shadow=.156*bell((ax-.386)/.229)*bell((y-.106)/.213)+.26*bell(x/.127)*bell((y+.348)/.059)
        +.56*smooth((y-edge+.195)/.36)+.22*smooth((ax-.89)/.128);
      c=col(c,[148,84,45],sat(shadow));
      c=col(c,[158,91,43],.105*bell((Math.hypot((ax-.476)*.935,y+.049)-.331)/.055));
      c=col(c,[249,159,125],.28*bell(x/.113)*bell((y+.626)/.089));
    }
    const ao=.335*smooth((-y-.821)/.21)+.27*smooth((.20-z)/.59)*smooth((-y-.39)/.51);
    return [x,y,z,tone(c,(1-ao)*(1-.21*smooth((-y-.994)/.073)))];
  },true);
  for(const side of [-1,1]){
    const ear=group(head,side*1.073,-.279,-.07);
    ear.rotation.y=.65*side;ear.rotation.z=-.26*side;
    patch(ear,skin,46,28,(u,v)=>{
      const a=tau*u,b=(v-.5)*3.1415,x=sin(a)*cos(b),y=sin(b),z=cos(a)*cos(b);
      const bowl=bell((x+.07*side)/.54)*bell((y-.08)/.57)*sat(z*3);
      const lobe=bell((x+.32*side)/.25)*bell((y+.24)/.26)*sat(z*4);
      return [.271*x,.329*y,.203*z-.154*bowl+.076*lobe,
        col([255,207,166],[202,91,51],.72*bowl+.1-.18*lobe)];
    },true);
  }
  // Button nose and the small facial marks in the supplied frontal view.
  oval(head,skin,[255,176,132],0,-.242,1.335,.133,.113,.139);
  for(const [x,y,r,c] of [[-.214,.799,.009,.68],[-.012,.725,.014,.90],[.281,-.552,.010,.79],
    [.765,-.309,.007,.52],[.464,-.47,.006,.32]]){
    oval(head,matte,col(flesh,[100,48,25],c),...face(x,y,.002),r,r,r*.67,0,x*.81);
  }
  const gaze=new T.Vector2();
  const eyes=[],brows=[];
  const eyeShader=new T.ShaderMaterial({
    uniforms:{gaze:{value:gaze}},side:T.DoubleSide,
    vertexShader:`varying vec2 xy, st;
      void main(){xy=position.xy;st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
    varying vec2 xy, st;
    uniform vec2 gaze;
    void main(){
      vec2 uv=(vec2(abs(xy.x),xy.y)-vec2(.347,.0)-vec2(sign(xy.x)*gaze.x,gaze.y))/vec2(.112,.145);
      float d=length(uv);
      float stripe=sin(atan(uv.y,uv.x)*44.+.5*cos(uv.x*13.));
      vec3 c=mix(vec3(.996,.985,.971),vec3(.66,.49,.398),
       .45*pow(2.*abs(st.x-.5),2.7)+.72*pow(st.y,4.)+.20*pow(1.-st.y,3.));
      float light=1.-smoothstep(-.9,.55,uv.y);
      vec3 iris=mix(vec3(.185,.115,.08),vec3(.527,.331,.205),light);
      iris+=.024*stripe*d;
      iris=mix(iris,vec3(.137,.079,.046),smoothstep(.79,.997,d));
      iris=mix(vec3(.088,.064,.063),iris,smoothstep(.485,.54,d));
      iris+=vec3(.108,.095,.088)*smoothstep(.02,.85,uv.y);
      c=mix(iris,c,smoothstep(.950,1.03,d));
      vec2 h=uv-vec2(.356*sign(xy.x),.596);
      c+=vec3(.57)*exp(-dot(h,h)*64.)+vec3(.14)*exp(-dot(h,h)*8.);
      c*=1.-.115*pow(st.y,7.);
      gl_FragColor=vec4(c,1.);
    }`});
  for(const side of [-1,1]){
    const opening=group(head), closed=group(head);
    const point=(u,v)=>{
      const t=u*2-1,x=side*.383+.218*t,k=max(0,1-t*t);
      const y=mix(-.184,.199,v)*pow(k,.473)-.011*t*t;
      return face(x,y,.009+.094*k*sin(v*PI));
    };
    patch(opening,eyeShader,40,18,point);
    stroke(opening,matte,[148,82,49],t=>point(t,1),t=>.008*pow(sin(PI*t),.35),30);
    stroke(closed,matte,espresso,t=>face(side*.384+.387*(t-.5),.065*sin(t*PI)-.038,.014),
      t=>.017*pow(sin(PI*t),.417));
    eyes.push({opening,closed});
    const brow=group(head);
    patch(brow,matte,12,32,(u,t)=>{
      const x=.229+.484*t,y=.48+.059*sin(t*3.33+.44)-.075*t*t;
      const r=.055*pow(sin(t*PI),.308)*(1.10-.533*t);
      const a=u*tau,yy=y+r*cos(a),z=depth(x,yy)+.007+r*sin(a)*.42;
      return [side*x,yy,z,[62,42,36]];
    },true);
    brows.push(brow);
  }
  // Morph the surprised "o" into a smile without changing the rest of the face.
  const mouth=group(head);
  let lastSmile=-1;
  const lip=patch(mouth,matte,40,14,(u,v)=>[u,v,0,espresso]);
  lip.frustumCulled=false;
  function smile(value){
    if(abs(lastSmile-value)<.002)return;
    lastSmile=value;
    const geo=lip.geometry,pos=geo.attributes.position,pa=geo.attributes.paint;
    for(let i=0;i<=40;i++){
      const t=i/20-1,k=pow(max(0,1-t*t),.5+.3*value),x=(.052+.175*value)*t;
      const mid=-.628+.061*value+.087*value*t*t;
      for(let j=0;j<=14;j++){
        const v=j/14,y=mid+(.057+.011*value)*k*(2*v-1),idx=j*41+i;
        const c=col([222,104,81],[104,39,24],smooth(.88*v+.32*t*t));
        pos.setXYZ(idx,...face(x,y,.005));
        pa.setXYZ(idx,...c);
      }
    }
    pos.needsUpdate=true;pa.needsUpdate=true;geo.computeVertexNormals();
  }
  smile(0);
  // Hair follows the silhouette of the four views. Each sweep has a longitudinal
  // tangent, a strand shader and a few escaping filaments at the contour.
  const locks=group(head);
  let state=731;
  const rand=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
  const fiberVS=surfaceVS.replace('attribute vec3 paint;', 'attribute vec3 paint; varying vec2 tex;').replace('n=normalMatrix','tex=uv; n=normalMatrix');
  const hairFS=`
    varying vec3 n,base,V; varying vec2 tex;
    float rand1(float p){return fract(sin(p*12.5292)*4137.138);}
    float fib(float x){float k=floor(x);return mix(rand1(k),rand1(k+1.),smoothstep(0.,1.,fract(x)));}
    void main(){
      vec3 N=normalize(n),eye=normalize(V);
      if(!gl_FrontFacing)N=-N;
      float U=tex.x,VV=tex.y;
      float sw=U*6.283+.077*sin(VV*6.3+U*3.14);
      float s=sw*44.+.55*sin(8.*sw+VV*5.);
      float strands=.42*fib(s)+.33*fib(2.24*s)+.25*fib(s*.48)-.50;
      vec3 key=normalize(vec3(-.52,.85,.58));
      float shine=pow(max(dot(N,normalize(eye+key)),0.),4.);
      float luma=.74+.30*max(dot(N,key),0.)+.088*max(dot(N,eye),0.);
      float rim=pow(1.-max(0.,dot(N,eye)),2.7)*(.075+.047*N.y);
      vec3 c=base*luma;
      c+=vec3(1.,.87,.81)*shine*.086;
      c+=vec3(1.,.88,.82)*(.156*strands+.013*sin(s*.22))*(.64+.53*shine);
      c+=vec3(1.,.93,.86)*rim;
      gl_FragColor=vec4(c,1.);
    }`;
  const strand=new T.ShaderMaterial({vertexShader:fiberVS,fragmentShader:hairFS,side:T.DoubleSide});
  const shellRows=[[-1.01,.53,.53],[-.85,.74,.86],[-.62,.922,1.059],[-.3,1.044,1.21],[.006,1.122,1.244],
    [.34,1.254,1.347],[.67,1.306,1.376],[.94,1.269,1.33],[1.25,1.15,1.209],
    [1.57,.894,.939],[1.75,.541,.628],[1.855,.001,.001]];
  const hairline=p=>curve([[0,.968],[.225,.997],[.511,.91],[.707,.757],[.94,.494],[1.073,.149],[1.16,-.206],
    [1.214,-.271],[1.301,-.093],[1.45,.001],[1.63,-.07],[1.845,-.46],[2.03,-.748],[2.33,-.904],[PI,-1.006]],p)[0];
  function scalp(a,y,extra=0){
    const [rx,rz]=curve(shellRows,y), b=a+.021*sin(4*y+3*a);
    return [(rx+extra)*sin(b),y,(rz+extra)*cos(b)-.052];
  }
  patch(locks,strand,138,42,(u,t)=>{
    const a=(u-.5)*tau,p=abs(a), y=mix(hairline(p),1.855,t);
    const pt=scalp(a,y,.018+.007*sin(29*a+2.7*y));
    return [...pt,tone([38,26,20],.84+.11*sin(a*19+5*t)+.20*t)];
  },true);
  const fibers=[],colors=[];
  function lock(points,w,h,light=1,loose=2){
    const guide=new T.CatmullRomCurve3(points.map(p=>v3(...p)));
    const slices=24, per=[];
    for(let i=0;i<=slices;i++){
      const t=i/slices,c=guide.getPoint(t),tan=guide.getTangent(t);
      const out=c.clone().sub(v3(0,.32,0)).normalize();
      const across=v3().crossVectors(out,tan).normalize(),n=v3().crossVectors(tan,across).normalize();
      const edge=pow(max(.00001,sin(t*PI)),.59),width=w*edge*(1.18-.51*t);
      per.push({c,across,n,width,height:h*edge});
    }
    const variation=rand()*tau;
    function track(t,a,offset){
      const {c,across,n,width,height}=per[Math.round(t*slices)];
      const k=1-.062*sin(6*a+variation+t*3.1)**2;
      return c.clone().addScaledVector(across,width*sin(a)*k).addScaledVector(n,(height*k+offset)*cos(a));
    }
    patch(locks,strand,16,slices,(u,t)=>{
      const a=u*tau+.48*(t-.5);
      const C=tone([40,28,24],(.65+.38*max(cos(a),0)+.09*sin(t*PI)+.055*cos(a*7))*light);
      return [...track(t,a,0).toArray(),C];
    },true);
    for(let i=0;i<loose;i++){
      const off=.013+.043*rand(),swing=(rand()-.5)*1.65,drift=.045*rand(),color=.090+rand()*.172;
      let prev;
      for(let j=1;j<=slices;j++){
        const t=j/slices,pt=track(t,swing+.17*sin(6*t+variation),off*pow(sin(t*PI),.63)+t*t*drift);
        if(prev){
          fibers.push(...prev.toArray(),...pt.toArray());
          for(let r=0;r<2;r++)colors.push(color,color*.77,color*.63);
        }
        prev=pt;
      }
    }
  }
  // Layers sweep up and away from the part and down to the nape.
  for(const s of [-1,1]){
    for(let i=0;i<9;i++){
      const a=1.05+i*.244;
      const bottom=hairline(min(PI,a))+.031+rand()*.16;
      const start=1.51+.25*sin(a-.47);
      const pts=[];
      for(let j=0;j<=5;j++){
        const t=j/5;
        pts.push(scalp(s*(a-.22*(1-t)+.055*sin(6*t+i)),mix(start,bottom,t),-.018+.045*sin(t*PI)));
      }
      lock(pts,.234,.077,.67+rand()*.25,4);
    }
    for(let i=0;i<7;i++){
      const a=1.40+.271*i;
      const pts=[];
      for(let j=0;j<=5;j++){
        const t=j/5;
        pts.push(scalp(s*(a-.47*(1-t)+.066*sin(t*5.1+i)),mix(1.79,.17+rand()*.33,t),.075*sin(t*PI)-.009));
      }
      lock(pts,.294,.108,.73+.21*rand(),4);
    }
    for(let i=0;i<5;i++){
      const z=.58-i*.344;
      lock([[-.14,1.63,z],[s*.17,1.795+.035*s,z+.14],[s*.649,1.601+.033*cos(i*2),z+.066],[s*1.076,1.322,z-.105],[s*1.161,.84,z-.145]],.265,.107,.88+.11*rand(),4);
    }
    const m=(x,y,z)=>[s*x-.105*(1-abs(x)),y,z];
    for(let i=0;i<5;i++){
      const t=i/4;
      lock([m(.02,1.25+.106*t,.927-.16*t),m(.228,1.525+.177*t+.064*s,.967-.20*t),
        m(.668,1.498+.191*t+.08*s,.859-.30*t),m(1.055,1.228+.166*t,.692-.52*t),
        m(1.242,.86+.147*t,.407-.674*t),m(1.151,.195+.34*t,.207-.72*t)],.193+.048*t,.139,.88+.19*rand(),6);
    }
    for(let i=0;i<4;i++){
      const q=i/3;
      lock([m(.026,1.029+.1*q,1.02),m(.197,1.207+.218*q+.06*s,1.135-.12*q),m(.501,1.259+.24*q+.047*s,1.137-.129*q),
        m(.816,1.034+.223*q,.93-.094*q),m(1.056,.702+.221*q,.709-.118*q),m(1.126,.225+.223*q,.308-.105*q)],
        .154+.034*q,.103+.031*q,.89+.141*rand(),4);
    }
    lock([m(.014,.976,1.134),m(.198,1.121,1.167),m(.51,1.124,1.162),
      m(.811,.903,.953),m(.979,.49,.738),m(1.04,.113,.495)],.136,.08,.88,6);
    for(let i=0;i<5;i++){
      const k=i/4;
      lock([m(.028,1.564,.32),m(.147,1.797,.415),m(.381+.116*k,1.925-.073*k,.305),
        m(.655+.17*k,1.801-.099*k,.101)],.053+.045*k,.047,.93,4);
    }
  }
  for(const side of [-1,1]){
    for(let i=0;i<6;i++){
      const a=i*.48+.711;
      const path=Array.from({length:6},(_,j)=>{
        const t=j/5, angle=side*(a+.37*t+.046*sin(PI*t*2))-.098;
        return scalp(angle,1.842-t*(.956+.223*sin(a*3.44)),.133*sin(PI*t)+.058);
      });
      lock(path,.164,.086,.98,3);
    }
    for(let i=0;i<3;i++){
      const t=i/3;
      lock([[-.144,1.035+.207*t,1.103],[-.117+side*.198,1.384+.245*t,1.173-.249*t],
      [side*.512,1.406+.261*t,1.142-.27*t],[side*.978,1.061+.259*t,.866-.174*t],
      [side*1.304,.672+.242*t,.384-.281*t],[side*1.241,.424,.235-.1*t]],.143,.065,1.08,5);
    }
    for(let j=0;j<4;j++){
      const a=2.152+j*.257+.093*sin(j*6.93+side);
      lock([scalp(side*(a-.51),1.776,.102),scalp(side*(a-.21),1.643,.18),
        scalp(side*(a+.03),1.33,.245),scalp(side*(a+.056*cos(j+.44)),.94+.074*sin(j*9),.139),
        scalp(side*(a+.122*cos(j*2)),.411+.12*j,.1),scalp(side*(a+.193),-.15,.06)],.226,.081,.92,4);
    }
    lock([[-.093,.967,1.138],[side*.177,1.116,1.252],[side*.458,1.128,1.166],
      [side*.763,.923,.972],[side*.98,.477,.697]],.062,.053,1.06,4);
  }
  for(let i=0;i<4;i++){
    const q=i/4;
    lock([[-.017,.94+.14*q,1.125],[-.133,1.065+.28*q,1.202],[-.48,1.104+.26*q,1.195-.07*q],
      [-.813,.921+.252*q,.973],[-1.072,.622+.174*q,.603]],.077+.03*q,.061,.92+.05*q,3);
    lock([[-.033,.944+.187*q,1.12],[.114,1.086+.25*q,1.219],[.453,1.137+.30*q,1.186],
      [.792,.984+.31*q,.988],[1.083,.619+.32*q,.673]],.08+.036*q,.054,.975,4);
  }
  // Short wisps at the crown, batched for one draw call.
  for(let i=0;i<28;i++){
    const sign=rand()<.35?-1:1,span=sign*(.147+.719*rand()),height=.21+.253*rand(),z=rand()*.58;
    const curve=new T.QuadraticBezierCurve3(v3(-.16,1.623,z),v3(-.19+span*.16,1.733+height,z+.216),v3(-.12+span,2.018-.16*abs(span)+.10*(rand()-.5),z+.037));
    let old=curve.getPoint(0);
    for(let j=1;j<=16;j++){
      const q=curve.getPoint(j/16);fibers.push(...old.toArray(),...q.toArray());
      colors.push(.153,.105,.082,.153,.105,.082);old=q;
    }
  }
  const strands=new T.BufferGeometry();
  strands.setAttribute('position',new T.Float32BufferAttribute(fibers,3));
  strands.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  locks.add(new T.LineSegments(strands,new T.ShaderMaterial({
    vertexShader:`attribute vec3 color;varying vec3 c; void main(){c=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 c; void main(){gl_FragColor=vec4(c,.46);}`,transparent:true,depthWrite:false})));

  // Charcoal roll-neck with knitted stitches in material space.
  function knit(frequency,vertical){
    return new T.ShaderMaterial({vertexShader:fiberVS,fragmentShader:`
    varying vec3 n,base,V; varying vec2 tex;
    uniform vec2 scale;
    float noise(vec2 p){return fract(sin(dot(p,vec2(46.81,73.71)))*43758.453);}
    void main(){
      vec3 N=normalize(n);
      vec3 eye=normalize(V);if(!gl_FrontFacing)N=-N;
      vec2 thread=tex*scale;
      float rib=fract(thread.x)-.5;
      float stitches=sin(thread.y*6.283+abs(rib)*5.);
      float facing=max(0.,dot(N,normalize(vec3(-.57,.766,.51))));
      float rim=pow(1.-max(0.,dot(N,eye)),2.6);
      float grain=(noise(floor(thread*3.))-.5)*.046;
      float loops=stitches*.014+sin(12.566*rib)*.006;
      vec3 C=base*(.66+.7*facing)+vec3(loops+grain+rim*.115);
      gl_FragColor=vec4(C,1.);
    }`,uniforms:{scale:{value:new T.Vector2(frequency,vertical)}},side:T.DoubleSide});
  }
  const sweater=knit(320,95),roll=knit(210,66);
  oval(torso,skin,[146,89,56],0,-1.085,.22,.498,.53,.465);
  const bodyRows=[[-3.7,1.58,1.17],[-2.49,1.354,1.042],[-2.11,1.269,.961],[-1.751,1.153,.817],[-1.493,.951,.764],[-1.297,.708,.617],[-1.192,.508,.428]];
  patch(torso,sweater,102,48,(u,v)=>{
    const a=u*tau,y=mix(-3.7,-1.192,v),[w,d]=curve(bodyRows,y);
    const x=w*sin(a),z=d*cos(a);
    const shadow=.53*smooth((y+1.92)/.42)+.29*bell((abs(x)-1.072)/.13);
    return [x,y,z,tone([42,39,40],1-shadow)];
  },true);
  for(const s of [-1,1]){
    patch(torso,sweater,62,36,(u,v)=>{
      const a=u*tau,b=PI*(v-.5),r=.476*cos(b);
      return [s*(1.355-.478*sin(b))+r*sin(a),-2.696+1.34*sin(b),-.035+r*cos(a)*1.327,tone([42,38,40],1-.31*max(0,-s*sin(a)))];
    },true);
  }
  const semi=x=>Math.sign(x)*pow(abs(x),.644);
  patch(torso,roll,352,39,(u,v)=>{
    const a=u*tau,b=v*tau,r=.716+.196*semi(cos(b))+.014*sin(58*a+.24*cos(b*3))+.007*cos(33*a);
    const y=-1.208-.125*cos(a)+.312*semi(sin(b))+.012*sin(a*9);
    const ao=.69+.31*smooth((y+1.78)/.32)-.37*smooth((y+1.16)/.185);
    return [r*sin(a),y,r*cos(a)*1.07+.022,tone([45,41,43],ao*(.947+.1*sin(a*58)))];
  },true);

  // Circular dark frames, fine bridge, temple arms and optional EEG headset.
  const glasses=group(head), band=group(head);
  const enamel=material(.193,29,.08);
  const frames=[49,45,43],silver=[202,216,232],shell=[241,247,255],navy=[34,59,97],blue=[44,130,219];
  const pad=(parent,c,x,y,z,w,h,d,mat=enamel)=>oval(parent,mat,c,x,y,z,w,h,d);
  for(const s of [-1,1]){
    stroke(glasses,enamel,frames,t=>{
      const a=tau*t,x=.475+.350*cos(a);
      return [x*s,-.009+.328*sin(a),1.431-.134*x*x];
    },.016,72,11);
    pad(glasses,frames,.861*s,.072,1.336,.057,.031,.021);
    const arm=new T.CatmullRomCurve3([[.84,.074,1.336],[.925,.070,1.249],[1.008,.045,.918],[1.06,.018,.476],[1.108,-.012,.02],[1.113,-.122,-.129]].map(([x,y,z])=>v3(s*x,y,z)));
    stroke(glasses,enamel,frames,t=>arm.getPoint(t).toArray(),.016,36);
    pad(glasses,[72,62,58],s*.133,-.074,1.408,.021,.064,.041);
  }
  stroke(glasses,enamel,frames,t=>[(t-.5)*.278,.062+.053*pow(sin(t*PI),.75),1.428+.027*sin(t*PI)],.016);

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
    glasses.visible=specs;band.visible=eeg;
    root.rotation.y=spin;root.rotation.x=tilt;
    neckJoint.rotation.set(nod,yaw,-.075*joy,'YXZ');
    neckJoint.position.y=-.84+.014*breath+.015*joy;
    torso.scale.y=1-.004*breath;
    gaze.set(lookX*.068,lookY*.054);
    for(const e of eyes){
      e.opening.visible=blink<.81;
      e.opening.scale.y=(1-.26*joy)*(1-blink);
      e.closed.visible=!e.opening.visible;
    }
    for(const b of brows)b.position.y=.032*joy-.008*blink+(specs ? .021 : 0);
    smile(joy);
  }
  pose();
  return pose;
};
