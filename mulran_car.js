import * as T from "three";

// Metres, X forward, Z up. Build from pavement level, then register the scanner.
let vehicle;
export function mulranCar() {
  if (vehicle) return vehicle;
  const P=[], N=[], C=[], I=[];
  const {sin,cos,PI,sqrt,abs}=Math, V=T.Vector3;
  const silver=0xbac5ce, chrome=0xe8f1fa, black=0x11151b, glass=0x1c303e,
    rubber=0x202227, red=0xc51018, steel=0x697480, white=0xf8ffff;
  // Batch all static parts. Color alpha carries the reflection strength.
  function bake(g,c,x=0,y=0,z=0,rx=0,ry=0,rz=0) {
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz))).translate(x,y,z);
    const a=g.attributes.position, n=g.attributes.normal, base=P.length/3;
    const col=new T.Color(c), shine=c===0x11192c?.278:c===glass?.402:c===chrome?.78:c===silver?.39:c===rubber?.015:c===black?.055:.26;
    for(let i=0;i<a.count;i++) {
      P.push(a.getX(i),a.getY(i),a.getZ(i));
      N.push(n.getX(i),n.getY(i),n.getZ(i));
      C.push(col.r,col.g,col.b,shine);
    }
    if(g.index) for(const i of g.index.array) I.push(i+base);
    else for(let i=0;i<a.count;i++) I.push(i+base);
    g.dispose();
  }
  function box(c,x,y,z,l,w,h,rx,ry,rz){ bake(new T.BoxGeometry(l,w,h),c,x,y,z,rx,ry,rz); }
  function cyl(c,x,y,z,r,h,axis='z',r2=r){
    bake(new T.CylinderGeometry(r,r2,h,32),c,x,y,z,axis==='z'?PI/2:0,0,axis==='x'?-PI/2:0);
  }
  function oval(c,x,y,z,l,w,h){bake(new T.SphereGeometry(1,24,12).scale(l,w,h),c,x,y,z);}
  function line(c,r,...points){
    const curve=new T.CatmullRomCurve3(points.map(p=>new V(...p)));
    bake(new T.TubeGeometry(curve,points.length===2?1:points.length*3,r,6),c);
  }
  function skin(c,m,n,fn) {
    const p=[], idx=[], g=new T.BufferGeometry();
    for(let j=0;j<=n;j++) for(let i=0;i<=m;i++){
      const k=p.length/3;
      p.push(...fn(i/m,j/n));
      if(i<m && j<n) idx.push(k,k+1,k+m+1,k+1,k+m+2,k+m+1);
    }
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setIndex(idx); g.computeVertexNormals(); bake(g,c);
  }
  const mix=(a,b,t)=>a+(b-a)*t;
  function profile(x,pts){
    for(let i=1;i<pts.length;i++){
      const [a,b]=pts[i-1], [d,e]=pts[i];
      if(x<=d) return mix(b,e,(x-a)/(d-a));
    }
    return pts.at(-1)[1];
  }
  const pearl=0xf6f9ff, tint=0x11192c, sides=[-1,1], axles=[0,2.78];
  const front=3.74, back=-.89;
  const lid=[1.7042,-.021,1.8047];
  const belt=x=>profile(x,[[back,1.095],[-.55,1.127],[0,1.105],[1.45,1.013],[2.65,.956],[2.9,.906],[3.29,.812],[3.56,.737],[front,.697]]);
  const width=x=>profile(x,[[back,.855],[-.42,.904],[0,.909],[1.48,.895],[2.78,.91],[3.35,.889],[front,.847]]);
  const end=(s,t)=>s>0?front-.38*t**4:back+.188*t**4;
  const xs=[back,-.62,-.54,.55,1,1.45,2,2.65,2.9,3.29,3.32,front];
  for(const a of axles){
    xs.push(a-.38,a+.38);
    for(let i=0;i<=40;i++) xs.push(a-.37799*cos(PI*i/40));
  }
  xs.sort((a,b)=>a-b);
  const at=u=>xs[Math.round(u*(xs.length-1))];
  function edge(x,t){
    return x===front?end(1,t):x===back?end(-1,t):x;
  }
  function flank(x,s,i){
    const d=Math.min(abs(x),abs(x-2.78)), b=belt(x);
    const low=d<.378?.333+sqrt(.378**2-d*d):.16;
    const z=[low,low+.023,mix(low,b,.28),mix(low,b,.56),mix(low,b,.74),mix(low,b,.81),mix(low,b,.94),b][i];
    const y=width(x)+[-.039,-.018,-.009,0,-.001,-.006,-.012,-.054][i];
    return [edge(x,1),s*y,z];
  }
  for(const s of sides){
    skin(pearl,xs.length-1,7,(u,v)=>flank(at(u),s,Math.round(7*v)));
    for(const a of axles){
      cyl(black,a,s*.715,.405,.306,.17,'y');
      skin(pearl,40,6,(u,v)=>{
        const x=a+(.377+.044*v)*cos(u*PI);
        return [x,s*(width(x)-.037+.032*v+.016*sin(PI*v)),.333+(.377+.044*v)*sin(u*PI)];
      });
    }
    line(pearl,.027,[.39,s*.865,.179],[2.39,s*.865,.179]);
    line(steel,.007,[.39,s*.89,.207],[2.39,s*.89,.207]);
    skin(pearl,64,7,(u,v)=>{
      const x=s>0?front:back, t=u*2-1, i=Math.round(7*v), [,y,z]=flank(x,1,i);
      return [end(s,t)+s*[-.055,0,.022,.017,-.012,-.023,-.033,-.063][i]*(1-t*t),t*y,z+.045*(1-t*t)*v**5];
    });
  }
  box(black,1.39,0,.214,4.14,1.54,.104);
  skin(pearl,xs.length-1,40,(u,v)=>{
    const x=at(u), t=v*2-1;
    return [edge(x,t)+(x===front?-.063:x===back?.063:0)*(1-t*t),t*(width(x)-.054),belt(x)+.045*(1-t*t)];
  });
  // Long sloping windshield, tapered D pillars and panoramic roof
  const fw=v=>2.71-1.18*v+.118*sin(PI*v),rw=v=>-.695+.432*v-.053*sin(PI*v);
  const half=v=>.841-.176*v+.034*sin(PI*v);
  const roof=x=>1.522-.086*(x-.73)**2;
  const height=(x,v)=>mix(belt(x),roof(x),v);
  const pt=(x,s,v,o=0)=>[x,s*(half(v)+o),height(x,v)];
  for(const s of sides){
    skin(pearl,52,20,(u,v)=>pt(mix(rw(v),fw(v),u),s,v));
    function pane(c,l,r,b,t,o,k){
      skin(c,32,22,(u,w)=>{
        const v=mix(b,t,w), q=k*(2*w-1)**8;
        return pt(mix(l(v)+q,r(v)-q,u),s,v,o);
      });
    }
    pane(black,v=>rw(v)+.055,v=>fw(v)-.081,.027,.977,.004,.094);
    for(const [a,b] of [[v=>rw(v)+.088,v=>.146+.198*v],[v=>.188+.198*v,v=>1.108-.092*v],[v=>1.199-.092*v,v=>2.142-.76*v],[v=>2.186-.76*v,v=>fw(v)-.12]]){
      pane(tint,a,b,.061,.92,.011,.046);
    }
    for(const [x,low] of [[.155,.707],[1.159,.209],[2.168,.209]]){
      const z=belt(x);
      line(0x58606a,.005,...[low,.76,.85,.95,1].map((k,i)=>[x+(i===0&&x<1?.19:0),s*(width(x)+[-.008,.003,.001,-.01,-.046][i]),i===0?low:k*z]));
    }
    for(const x of [.355,1.334]){
      oval(steel,x,s*(width(x)-.008),belt(x)-.123,.106,.016,.041);
      oval(pearl,x,s*(width(x)+.007),belt(x)-.117,.099,.023,.025);
    }
    line(black,.029,[2.079,s*.827,.937],[2.079,s*.97,1.052]);
    oval(black,2.078,s*.987,1.065,.097,.13,.059);
    oval(pearl,2.093,s*.987,1.091,.089,.132,.067);
    oval(chrome,2.101,s*1.01,1.058,.082,.116,.014);
    oval(steel,2.004,s*.987,1.072,.017,.101,.045);
    const wind=(u,v,o=0)=>{
      const x=s>0?fw(v):rw(v), t=u*2-1;
      return [x+s*(o+(.114-.085*v)*(1-t*t)),t*half(v),height(x,v)+(.045+.011*v)*(1-t*t)];
    };
    skin(pearl,40,24,wind);
    skin(black,40,24,(u,v)=>wind(.022+.956*u,.035+.956*v,.009));
    skin(glass,40,24,(u,v)=>wind(.048+.904*u,.094+.86*v,.017));
    for(const a of s>0?[.09,.49]:[.33])line(black,.009,...[0,.25,.5,.75,1].map(u=>wind(a+.392*u,.119+.055*u,.026)));
    line(steel,.005,...[2.764,2.908,3.29,3.489,3.596].map(x=>[x,s*.538,belt(x)+.028]));
  }
  skin(pearl,48,32,(u,v)=>{
    const x=mix(rw(1),fw(1),u),t=v*2-1;
    return [x+.029*(2*u-1)*(1-t*t),t*half(1),roof(x)+.056*(1-t*t)];
  });
  skin(tint,36,32,(u,v)=>{
    const x=mix(-.128,1.537,u),t=(v*2-1)*.892;
    return [x,t*half(1),roof(x)+.056*(1-t*t)+.006];
  });

  // Swept projector lights and hybrid grille
  function face(c,s,l,r,b,h,o,taper=0){
    skin(c,48,10,(u,v)=>{
      const y=mix(l,r,u)*(1-taper*v);
      return [end(s,y/.839)+s*o,y,b+h*v];
    });
  }
  function emblem(s,x,z){
    oval(0x092955,x,0,z,.025,.094,.067);
    for(const [a,b,d] of [[.091,.064,0],[.035,.06,0],[.076,.024,.022]]){
      line(chrome,.006,...Array.from({length:29},(_,i)=>[x+s*.027,a*cos(PI*i/14),z+d+b*sin(PI*i/14)]));
    }
  }
  face(black,1,-.674,.674,.154,.326,.04,.281);
  face(0x222936,1,-.661,.661,.151,.04,.049);
  for(let i=0;i<6;i++)face(0x303439,1,-.446,.446,.209+i*.041,.01,.049);
  face(black,1,-.381,.381,.545,.074,.004,-.085);
  face(steel,1,-.357,.357,.554,.011,.011);
  emblem(1,3.748,.651);
  for(const s of sides){
    function lamp(u,v,k,o){
      const y=.406+.384*u, h=(.008+.165*sin(PI*u)**.72)*k;
      return [end(1,y/.827)+o-.022+.039*u-.044*v*u,s*y,.612+.143*u**2+(v-.5)*h];
    }
    for(const b of [0,1])skin(steel,42,4,(u,v)=>{
      const p=lamp(u,b,1,.004);p[0]-=.14*v;p[2]-=.094*v;return p;
    });
    for(const [c,k,o] of [[black,1,.004],[chrome,.912,.012],[steel,.699,.019]]){
      skin(c,42,12,(u,v)=>lamp(u,v,k,o));
    }
    for(const [y,r,z] of [[.578,.062,.639],[.487,.025,.621]]){
      const a=s*.61, x=end(1,y/.827)+.014;
      for(const [c,k,d] of [[black,1,0],[white,.82,.012],[y>.5?0x89aac2:0xffa728,.58,.021],[white,.2,.029]])
        bake(new T.CylinderGeometry(r*k,r*k,.018,24),c,x+d*cos(a),s*y+d*sin(a),z,0,0,a-PI/2);
    }
    line(black,.031,...[0,.33,.67,1].map(t=>[end(1,(.739-.05*t)/.84)+.017,s*(.739-.05*t),.237+.278*t]));
    line(white,.022,[end(1,.739/.84)+.036,s*.739,.231],[end(1,.716/.84)+.036,s*.716,.355]);
    oval(steel,end(1,.559/.839)+.048,s*.559,.255,.026,.047,.048);
    // Tall wraparound rear clusters
    skin(red,24,22,(u,v)=>{
      const y=.559+.101*v+u*(.248-.173*v);
      return [end(-1,y/.839)-.034+.051*v**2,s*y,.786+.308*v];
    });
    for(const [z,c] of [[.83,0xe82326],[.916,chrome],[.976,0xec272b],[1.044,chrome]]){
      const v=(z-.786)/.308;
      line(c,.023,...[0,.25,.5,.75,1].map(u=>{
        const y=.577+.101*v+u*(.214-.173*v);
        return [end(-1,y/.839)-.044+.051*v**2,s*y,z];
      }));
    }
    face(red,-1,s*.546,s*.743,.285,.044,.027);
  }
  face(black,-1,-.64,.64,.157,.091,.026);
  face(steel,-1,-.504,.504,.727,.023,.032);
  emblem(-1,-.92,.897);
  for(const s of sides){
    const x=s>0?3.815:-.932;
    box(black,x,0,s>0?.389:.595,.021,.521,.121);
    box(white,x+s*.013,0,s>0?.389:.595,.011,.502,.103);
  }
  box(pearl,-.35,0,1.459,.36,1.393,.046);
  box(black,-.52,0,1.428,.037,1.326,.023);
  box(red,-.543,0,1.438,.015,.492,.019);

  // Aluminium roof frame. The white radome is behind the Ouster.
  const alu=0xabb4bd;
  for(const x of [.38,1.325]){
    for(const s of sides){
      const h=roof(x)+.009;
      box(black,x,s*.58,(h+1.644)/2,.158,.113,1.644-h);
      box(steel,x,s*.58,1.64,.169,.119,.033);
    }
    box(alu,x,0,1.671,.072,1.493,.046);
    box(black,x,0,1.695,.034,1.49,.005);
    for(const s of sides)box(black,x,s*.748,1.671,.071,.014,.046);
  }
  for(const y of [-.604,-.21,.21,.604]){
    box(alu,.992,y,1.723,1.612,.041,.055);
    box(steel,.992,y,1.752,1.616,.012,.004);
    for(const s of sides)box(steel,.992,y+s*.021,1.723,1.612,.002,.01);
    for(const x of [.38,1.325])cyl(black,x,y,1.759,.015,.011);
  }
  for(const x of [.219,.84,1.68])box(alu,x,0,1.722,.054,1.179,.052);
  const [lx,ly,lz]=lid, rx=lx-.385, ry=ly+.015;
  box(steel,1.46,0,1.754,.704,.491,.013);
  cyl(black,rx,ry,1.772,.164,.025);
  cyl(alu,rx,ry,1.795,.158,.021);
  cyl(white,rx,ry,1.958,.125,.308,'z',.154);
  oval(white,rx,ry,2.108,.125,.125,.045);
  for(let i=0;i<12;i++)cyl(steel,rx+.156*cos(PI*i/6),ry+.156*sin(PI*i/6),1.788,.006,.013);
  cyl(steel,lx,ly,lz-.036,.061,.015);
  cyl(black,lx,ly,lz,.045,.047);
  for(const s of sides){
    cyl(alu,lx,ly,lz+s*.031,.044,.017);
    for(let i=0;i<32;i++){
      const a=i*PI/16;
      box(chrome,lx+.045*cos(a),ly+.045*sin(a),lz+s*.032,.011,.004,.023,0,0,a);
    }
  }
  cyl(black,lx,ly,lz+.041,.039,.004);
  cyl(steel,lx,ly,lz+.044,.031,.003);
  line(black,.007,[lx,ly-.05,1.776],[1.596,-.149,1.773],[1.455,-.216,1.767],[.76,-.255,1.714],[.36,-.305,1.683],[.251,-.501,1.556]);
  line(black,.009,[rx-.15,ry,1.783],[.938,.069,1.729],[.752,.209,1.775],[.295,.307,1.688],[.19,.585,1.525]);
  // Door lettering, projected only onto the painted side panels.
  const canvas=document.createElement('canvas');
  canvas.width=2048;canvas.height=384;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#11347b';ctx.fillRect(38,66,258,219);
  ctx.fillStyle='white';ctx.font='italic bold 155px Georgia';ctx.fillText('KI',74,229);
  ctx.fillStyle='#121922';ctx.font='bold 131px Arial';ctx.fillText('ROBOTICS',310,225,730);
  ctx.font='bold 173px Arial';ctx.fillText('LABS',1170,223);
  ctx.font='bold 46px Arial';ctx.fillText('K A I S T    L A B S',1190,283);
  ctx.font='bold 31px Arial';ctx.fillText('KAIST INSTITUTE',38,332,266);
  const decal=new T.CanvasTexture(canvas);
  decal.colorSpace=T.SRGBColorSpace;
  decal.anisotropy=4;

  // Cast wheels, recessed brakes and machined lips.
  for(const x of axles) for(const s of sides){
    const y=s*.789;
    cyl(rubber,x,y,.333,.325,.176,'y');
    const ring=(r,d,h,c)=>bake(new T.TorusGeometry(r,d,10,48),c,x,s*h,.333,PI/2);
    ring(.288,.045,.851,rubber);
    ring(.287,.045,.73,rubber);
    ring(.248,.004,.897,black);
    cyl(black,x,s*.881,.333,.225,.019,'y');
    cyl(steel,x,s*.892,.333,.173,.008,'y');
    ring(.217,.013,.899,chrome);
    ring(.204,.005,.899,steel);
    for(let j=0;j<10;j++){
      const a=PI*Math.floor(j/2)*.4+(j%2?.125:-.125);
      box(silver,x+.131*cos(a),s*.903,.333+.131*sin(a),.162,.024,.039,0,-a);
      if(j%2===0) cyl(black,x+.047*cos(a),s*.922,.333+.047*sin(a),.009,.012,'y');
    }
    cyl(silver,x,s*.905,.333,.072,.029,'y');
    cyl(black,x,s*.923,.333,.031,.009,'y');
    ring(.029,.004,.93,chrome);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(P,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(N,3));
  geo.setAttribute('finish',new T.Float32BufferAttribute(C,4));
  geo.setIndex(I);
  // Analytic sky and horizon reflections stay local to the car in the unlit map.
  const mat=new T.ShaderMaterial({
    side:T.DoubleSide, uniforms:{mark:{value:decal}},
    vertexShader:`
      attribute vec4 finish;
      varying vec4 paint;
      varying vec3 n, eye, localPt;
      void main(){
        paint=finish;localPt=position;
        n=normalMatrix*normal;
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform sampler2D mark;
      varying vec4 paint;
      varying vec3 n, eye, localPt;
      void main(){
        vec3 V=normalize(eye), N=normalize(n);
        if(dot(V,N)<0.) N=-N;
        vec3 R=reflect(-V,N)*mat3(viewMatrix);
        vec3 W=N*mat3(viewMatrix);
        float sun=max(0.,dot(W,normalize(vec3(.6,.45,1.))));
        float gloss=paint.a, rim=pow(1.-max(dot(N,V),0.),4.);
        vec3 base=paint.rgb*(.255+.26*W.z+.51*sun+.115*abs(W.y));
        vec3 env=mix(vec3(.038,.046,.06),vec3(.52,.67,.84),smoothstep(.02,.24,R.z));
        env*=1.-.67*smoothstep(.25,.98,R.z);
        env+=vec3(1.,.96,.87)*(pow(max(0.,dot(R,normalize(vec3(.5,.45,1.)))),80.)*3.
          +.29*exp(-1500.*pow(abs(R.z-.19),2.))+.19*exp(-480.*pow(abs(R.z+.27),2.)));
        vec3 rgb=base+env*(gloss*gloss*.72+rim*gloss*.7);
        if(abs(localPt.y)>.85 && paint.r>.87){
          vec2 uv=vec2(.5-sign(localPt.y)*(localPt.x-1.214)/1.83,(localPt.z-.483)/.343);
          if(all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))){
            vec4 logo=texture2D(mark,uv);
            rgb=mix(rgb,logo.rgb+.014*env,logo.a);
          }
        }
        gl_FragColor=vec4(rgb,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  vehicle=new T.Mesh(geo,mat);
  vehicle.name='MulRan | OS1-64 + CIR204-H';
  vehicle.position.set(-lx,-ly,-lz);
  vehicle.userData={lidar:lid,radar:[rx,ry,1.958]};
  return vehicle;
}
