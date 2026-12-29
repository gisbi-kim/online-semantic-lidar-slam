import * as T from "three";

// Metres, X forward, Z up. Build from pavement level, then register the scanner.
let wagon;
export function kittiWagon() {
  if (wagon) return wagon;
  const P=[], N=[], C=[], I=[];
  const {sin,cos,PI,sqrt,abs}=Math, V=T.Vector3;
  const silver=0xbac5ce, chrome=0xe8f1fa, black=0x11151b, glass=0x1c303e,
    rubber=0x202227, red=0xc51018, steel=0x697480, white=0xf8ffff;
  // Batch all static parts. Color alpha carries the reflection strength.
  function bake(g,c,x=0,y=0,z=0,rx=0,ry=0,rz=0) {
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz))).translate(x,y,z);
    const a=g.attributes.position, n=g.attributes.normal, base=P.length/3;
    const col=new T.Color(c), shine=c===glass?.52:c===chrome?.78:c===silver?.39:c===rubber?.015:c===black?.055:.26;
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
  const front=2.04, back=-2.73, axles=[-1.61,1.10], sides=[-1,1];
  const belt=x=>profile(x,[[back,.965],[-2.45,1.006],[-1.7,1.01],[.91,.958],[1.42,.908],[1.84,.837],[front,.785]]);
  const width=x=>profile(x,[[back,.821],[-2.49,.901],[-1.64,.913],[0,.898],[1.1,.916],[1.83,.888],[front,.815]]);
  const end=(s,t)=>s>0?front-.17*t**6:back+.135*t**6;
  function arch(x) {
    const d=Math.min(...axles.map(a=>abs(x-a)));
    return d<.377?.333+sqrt(.377**2-d*d):.19;
  }
  // Include vertical cuts at the wheel openings.
  const xs=[back,-2.52,-2.49,-2.22,0,.91,1.42,1.84,front];
  for(const a of axles){
    xs.push(a-.378,a+.378);
    for(let i=0;i<=40;i++) xs.push(a-.376999*cos(PI*i/40));
  }
  xs.sort((a,b)=>a-b);
  function side(x,v,s){
    const b=belt(x), low=arch(x);
    const z=[low,low+.036,mix(low,b,.35),b-.175,b-.116,b-.09,b-.06,b-.021,b][v];
    const y=width(x)+[-.043,-.017,-.004,0,-.002,-.009,-.004,-.025,-.061][v];
    return [x===front?end(1,1):x===back?end(-1,1):x,s*y,z];
  }
  for(const s of sides){
    skin(silver,xs.length-1,8,(u,v)=>side(xs[Math.round(u*(xs.length-1))],Math.round(v*8),s));
    for(const a of axles){
      const arc=(r,t)=>[a+r*cos(t),s*(width(a+r*cos(t))-.024),.333+r*sin(t)];
      skin(silver,40,4,(u,v)=>{const p=arc(.374+.043*v,u*PI);p[1]+=s*.03*sin(PI*v);return p;});
      cyl(black,a,s*.72,.333,.38,.15,'y');
      for(const d of sides) line(silver,.017,[a+d*.39,s*.88,.208],arc(.391,d>0?0:PI));
    }
    line(black,.021,[-1.22,s*.86,.196],[.71,s*.86,.196]);
    line(chrome,.009,[-1.22,s*.883,.251],[.71,s*.883,.251]);
  }
  box(black,-.35,0,.237,4.44,1.47,.114);
  // Crown of hood and shoulders
  skin(silver,xs.length-1,30,(u,v)=>{
    const x=xs[Math.round(u*(xs.length-1))], t=2*v-1;
    const X=x===front?end(1,t)-.035*(1-t*t):x===back?end(-1,t)+.035*(1-t*t):x;
    return [X,t*(width(x)-.061),belt(x)+.037*(1-t*t)];
  });
  // Swept front and rear bumper faces
  for(const s of sides){
    const x=s>0?front:back;
    skin(silver,56,8,(u,v)=>{
      const i=Math.round(v*8), t=u*2-1, [,w,z]=side(x,i,1);
      return [end(s,t)+s*[-.06,-.008,0,-.026,-.022,-.018,-.012,-.017,-.035][i]*(1-t*t),t*w,z+.037*(1-t*t)*v**6];
    });
  }
  // Greenhouse with curved pillars, inset side lights and a continuous roof.
  const fw=v=>.94-.89*v+.038*sin(v*PI), rw=v=>-2.61+.317*v-.036*sin(v*PI);
  const half=v=>.838-.169*v+.024*sin(PI*v);
  const top=(x,v)=>mix(belt(x),1.465-.024*(x+1)**2,v);
  function windowPt(x,v,s,off=0){return [x,s*(half(v)+off),top(x,v)];}
  for(const s of sides){
    skin(silver,48,14,(u,v)=>windowPt(mix(rw(v),fw(v),u),v,s));
    const pane=(c,l,r,b,t,o)=>skin(c,32,12,(u,w)=>{
      const v=mix(b,t,w);
      const corner=.042*(abs(2*w-1)**8);
      return windowPt(mix(l(v)+corner,r(v)-corner,u),v,s,o);
    });
    pane(black,v=>rw(v)+.126,v=>fw(v)-.068,.035,.93,.004);
    for(const [l,r] of [[v=>rw(v)+.16,v=>-1.765+.09*v],[v=>-1.69+.09*v,v=>-.64-.08*v],[v=>-.518-.08*v,v=>fw(v)-.102]])
      pane(glass,l,r,.082,.867,.009);
    line(chrome,.012,...[0,.2,.4,.6,.8,1].map(u=>windowPt(mix(-2.427,.816,u),.05,s,.012)));
    line(chrome,.01,...[0,.2,.4,.6,.8,1].map(u=>windowPt(mix(-2.164,.044,u),.925,s,.009)));
    for(const [x,low] of [[.672,.23],[-.584,.223],[-1.73,.728]]){
      line(0x39424a,.006,...[low,.79,.88,.94,1].map((k,i)=>[x+(i===0&&x<-1?.196:0),s*(width(x)+[-.008,.005,.004,.003,-.043][i]),k*belt(x)]));
    }
    for(const x of [-1.53,-.419]){
      oval(steel,x,s*width(x),belt(x)-.125,.107,.009,.025);
      oval(chrome,x,s*(width(x)+.008),belt(x)-.117,.088,.018,.017);
    }
    line(black,.028,[.56,s*.813,1.04],[.544,s*.976,1.071]);
    oval(black,.55,s*.986,1.092,.086,.116,.057);
    oval(silver,.564,s*.987,1.11,.08,.117,.053);
    oval(steel,.487,s*.987,1.096,.012,.095,.043);
    const wind=(u,v,o=0)=>{
      const x=s>0?fw(v):rw(v),t=u*2-1;
      return [x+s*(o+(.101-.056*v)*(1-t*t)),t*half(v),top(x,v)+(.037+.015*v)*(1-t*t)];
    };
    skin(silver,32,16,wind);
    skin(black,32,16,(u,v)=>wind(.026+.948*u,.04+.903*v,.008));
    skin(glass,32,16,(u,v)=>wind(.053+.894*u,.097+.806*v,.015));
    for(const t of s>0?[.095,.51]:[.32]) line(black,.009,...[0,.25,.5,.75,1].map(u=>wind(t+.39*u,.128+.05*u,.023)));
    line(0x515c65,.006,...[.94,1.25,1.6,1.85,2.016].map(x=>[x,s*.56,belt(x)+.023]));
  }
  skin(silver,44,28,(u,v)=>{
    const x=mix(rw(1),fw(1),u), t=2*v-1;
    return [x+.045*(2*u-1)*(1-t*t),t*half(1),top(x,1)+.052*(1-t*t)];
  });

  // Close the rear header and windshield footing.
  for(const s of sides){
    skin(silver,32,3,(u,v)=>{
      const t=2*u-1, x=s>0?fw(0):rw(0);
      return [x+s*.101*(1-t*t),t*half(0),belt(x)+.037*(1-t*t)-.068*v];
    });
  }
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
      const a=PI*j/5;
      box(silver,x+.131*cos(a),s*.903,.333+.131*sin(a),.162,.024,.033,0,-a);
      if(j%2===0) cyl(black,x+.047*cos(a),s*.922,.333+.047*sin(a),.009,.012,'y');
    }
    cyl(silver,x,s*.905,.333,.072,.029,'y');
    cyl(black,x,s*.923,.333,.031,.009,'y');
    ring(.029,.004,.93,chrome);
  }
  function badge(x,z,r,s){
    cyl(black,x,0,z,r,.017,'x');
    bake(new T.TorusGeometry(r,.006,8,40),chrome,x+s*.012,0,z,0,PI/2);
    for(const pts of [[[-.49,.81],[0,-.02],[.49,.81]],[[-.89,.35],[-.39,-.81],[0,-.16],[.39,-.81],[.89,.35]]]){
      for(let i=1;i<pts.length;i++) line(chrome,.075*r,...pts.slice(i-1,i+1).map(([y,h])=>[x+s*.014,y*r,z+h*r]));
    }
  }
  function plate(x,z,s){
    box(black,x,0,z,.022,.544,.136);
    box(white,x+s*.013,0,z,.011,.518,.111);
    box(0x104ba2,x+s*.021,-s*.232,z,.005,.05,.109);
    // KA · KIT 42
    const letters=['0600 0326 0320','0016 1620 0323','0600 0326 0320','1610','0626 1610','0602 0222 2620','0626 2623 2303 0300 0020'];
    letters.forEach((glyph,j)=>glyph.split(' ').forEach(seg=>{
      const pt=i=>[x+s*.024,-s*(.18-j*.054-(j>1?.018:0)-Number(seg[i])*.016),z-.036+Number(seg[i+1])*.012];
      line(black,.005,pt(0),pt(2));
    }));
  }
  function fascia(c,s,y0,y1,z,h,o,taper=0){
    skin(c,32,6,(u,v)=>{
      const y=mix(y0,y1,u)*(1-taper*(1-v));
      return [end(s,y/(s>0?.793:.812))+s*o,y,z+h*v];
    });
  }
  fascia(chrome,1,-.466,.466,.249,.544,.008,.365);
  fascia(black,1,-.442,.442,.572,.207,.016,.13);
  fascia(black,1,-.333,.333,.285,.211,.018,.165);
  for(let i=0;i<5;i++){
    const w=.38+.012*i;
    fascia(0x39404a,1,-w,w,.581+.043*i,.012,.024);
    fascia(steel,1,-.278,.278,.301+.036*i,.007,.026);
  }
  badge(2.078,.668,.085,1);
  plate(2.073,.498,1);
  for(const s of sides){
    fascia(black,1,s*.425,s*.745,.291,.128,.022,.069);
    fascia(0xff922e,1,s*.566,s*.734,.419,.024,.024);
    fascia(steel,1,s*.463,s*.762,.595,.161,.012,-.014);
    fascia(chrome,1,s*.48,s*.746,.608,.135,.016,-.014);
    for(const y of [.545,.676]){
      const x=end(1,y/.793)+.016;
      const a=Math.atan(1.02*(y/.793)**5/.793);
      function lens(c,r,d,h){
        bake(new T.CylinderGeometry(r,r,h,28),c,x+d*cos(a),s*(y+d*sin(a)),.683,0,0,s*a-PI/2);
      }
      lens(steel,.062,.001,.021);
      lens(white,.049,.014,.009);
      lens(0x7694ac,.031,.021,.008);
      lens(white,.013,.026,.004);
    }
    fascia(red,-1,s*.426,s*.798,.714,.195,.017);
    oval(red,-2.503,s*.843,.808,.143,.06,.096);
    for(const y of [.531,.704]){
      const x=end(-1,y/.812)-.019;
      cyl(0x840918,x,s*y,.811,.082,.043,'x');
      bake(new T.TorusGeometry(.063,.014,8,32),0xff3431,x-.022,s*y,.811,0,PI/2);
      cyl(y>.6?white:0xeb2421,x-.028,s*y,.811,.037,.016,'x');
    }
    fascia(red,-1,s*.51,s*.743,.338,.031,.014);
    line(chrome,.019,[-2.26,s*.566,1.44],[-2.09,s*.566,1.514],[-1,s*.566,1.541],[-.32,s*.566,1.525],[-.135,s*.566,1.448]);
  }
  plate(-2.745,.612,-1);
  badge(-2.749,.83,.066,-1);
  fascia(chrome,-1,-.77,.77,.468,.018,.011);
  fascia(black,-1,-.73,.73,.183,.101,.007);
  box(silver,-2.318,0,1.437,.156,1.329,.038);
  box(red,-2.399,0,1.429,.013,.53,.018);
  for(const y of [.489,.575]){
    cyl(chrome,-2.641,y,.186,.041,.186,'x');
    cyl(black,-2.739,y,.186,.033,.01,'x');
  }

  // Crossbars, stereo pairs, scanner cradle and navigation antenna
  for(const x of [-1.19,-.18]){
    for(const s of sides) box(black,x,s*.566,1.549,.146,.088,.081);
    box(steel,x,0,1.586,.084,1.42,.044);
    box(chrome,x,0,1.612,.081,1.411,.009);
  }
  for(const s of sides){
    box(chrome,-.505,s*.309,1.638,1.531,.047,.047);
    box(black,-.505,s*.309,1.662,1.5,.014,.005);
    box(steel,.237,s*.309,1.605,.063,.068,.091);
    for(const y of [.215,.536]){
      box(black,.266,s*y,1.606,.133,.089,.083);
      cyl(chrome,.337,s*y,1.606,.044,.04,'x');
      cyl(black,.364,s*y,1.606,.036,.025,'x');
      cyl(0x285078,.38,s*y,1.606,.023,.009,'x');
    }
    box(0xff8416,-.18,s*.659,1.645,.089,.091,.064);
    line(black,.009,[.244,s*.52,1.638],[.069,s*.418,1.68],[-.35,s*.36,1.63],[-1.224,s*.351,1.652],[-1.48,s*.318,1.517]);
  }
  box(silver,.238,0,1.558,.109,1.32,.039);
  box(steel,0,0,1.631,.268,.676,.037);
  for(const [z,r,h,c] of [[1.661,.105,.026,black],[1.678,.113,.022,chrome],[1.73,.111,.082,black],[1.776,.119,.012,steel],[1.814,.116,.065,silver],[1.85,.12,.009,chrome]])
    cyl(c,0,0,z,r,h);
  for(let i=0;i<4;i++) box(steel,0,0,1.73,.225,.009,.081,0,0,i*PI/4);
  cyl(black,-1.19,0,1.67,.065,.105);
  oval(white,-1.19,0,1.724,.104,.104,.043);
  cyl(black,-1.18,-.565,1.824,.006,.407);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(P,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(N,3));
  geo.setAttribute('finish',new T.Float32BufferAttribute(C,4));
  geo.setIndex(I);
  // Analytic sky and horizon reflections stay local to the car in the unlit map.
  const mat=new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`
      attribute vec4 finish;
      varying vec4 paint;
      varying vec3 n, eye;
      void main(){
        paint=finish;
        n=normalMatrix*normal;
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec4 paint;
      varying vec3 n, eye;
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
        gl_FragColor=vec4(rgb,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  wagon=new T.Mesh(geo,mat);
  wagon.name='KITTI Passat Variant';
  wagon.position.z=-1.73;
  return wagon;
}
