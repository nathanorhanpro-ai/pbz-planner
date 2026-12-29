/* L'entrée à l'épée : une épée 3D suit le visiteur, tranche l'écran, et les deux moitiés tombent sur la vraie page.
   WebGL 2 écrit à la main, sans bibliothèque ni image. Chargé seulement quand l'entrée doit jouer (voir INTRO dans build.mjs). */
(() => {
  const root = document.documentElement, X = window.EPEE || {};
  if (X.late) return;
  let over = false;
  const box = document.createElement("div");
  const quit = () => { if (over) return; over = true; root.classList.remove("epee", "epee-open"); try { box.hidePopover(); } catch (_) {} box.remove(); removeEventListener("resize", size); removeEventListener("keydown", key); };
  const cv = document.createElement("canvas");
  const gl = cv.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance", preserveDrawingBuffer: !!X.test });
  if (!gl) { root.classList.remove("epee"); return; }

  /* ---------- petits outils ---------- */
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a, k) => a.map((x) => x * k);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1)), lerp3 = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
  const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const h = gl.createShader(t); gl.shaderSource(h, "#version 300 es\nprecision highp float;\n" + s); gl.compileShader(h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h));
      gl.attachShader(p, h);
    }
    gl.linkProgram(p);
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  };
  const mesh = (sizes, data, usage = gl.STATIC_DRAW) => {
    const vao = gl.createVertexArray(), b = gl.createBuffer(), stride = sizes.reduce((a, c) => a + c) * 4;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    let o = 0; sizes.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, o); o += n * 4; });
    return { vao, b, n: data.length / (stride / 4) };
  };
  const texture = (src, repeat) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return t;
  };

  /* ---------- l'épée : une jian, lame à gorge, garde en ailes, poignée cordée ---------- */
  const LEN = 3.05;
  const sword = (() => {
    const v = [], tri = (a, b, c, na, nb, nc, m) => { for (const [p, n] of [[a, na], [b, nb], [c, nc]]) v.push(...p, ...n, m); };
    const flat = (a, b, c, d, m) => { const n = norm(cross(add(b, a, -1), add(d, a, -1))); if (!n.some(isNaN)) { tri(a, b, c, n, n, n, m); tri(a, c, d, n, n, n, m); } };
    // lame : [x en part de la largeur, z en part de l'épaisseur]
    const prof = [[-1, 0], [-.6, .82], [-.26, 1], [-.17, .5], [.17, .5], [.26, 1], [.6, .82], [1, 0], [.6, -.82], [.26, -1], [.17, -.5], [-.17, -.5], [-.26, -1], [-.6, -.82]];
    const ring = (y) => { const t = y / LEN, tip = ss(1, .86, t), w = mix(.165, .118, t) * Math.pow(tip, .62), h = mix(.046, .022, t) * Math.pow(tip, .5), g = ss(.8, .7, t);
      return prof.map(([x, z], i) => [x * w, y, z * h * ([3, 4, 10, 11].includes(i) ? mix(1.95, 1, g) : 1)]); };
    const N = 64; for (let i = 0; i < N; i++) { const f = (k) => LEN * (k < 48 ? k / 48 * .84 : .84 + .16 * (k - 48) / 16), a = ring(f(i)), b = ring(f(i + 1));
      for (let j = 0; j < prof.length; j++) { const k = (j + 1) % prof.length; flat(a[j], a[k], b[k], b[j], j === 3 || j === 10 ? 1 : 0); } }
    // solides lisses : suite d'ellipses [centre, rayon a, rayon b] dans le plan (axe a, z)
    const loft = (secs, ax, m, seg = 28, sq = 1) => {
      const R = secs.map(([c, a, b]) => Array.from({ length: seg }, (_, j) => { const t = j / seg * 6.2832, C = Math.cos(t), S = Math.sin(t), p = (x) => Math.sign(x) * Math.abs(x) ** sq; return add(add(c, ax, p(C) * a), [0, 0, 1], p(S) * b); }));
      const nrm = (i, j) => { const a = R[Math.min(i + 1, R.length - 1)][j], b = R[Math.max(i - 1, 0)][j], c = R[i][(j + 1) % seg], d = R[i][(j + seg - 1) % seg]; let n = norm(cross(add(a, b, -1), add(c, d, -1))); const o = add(R[i][j], secs[i][0], -1); return dot(n, o) < 0 ? mul(n, -1) : n; };
      const nn = R.map((r, i) => r.map((_, j) => nrm(i, j)));
      for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % seg; tri(R[i][j], R[i][k], R[i + 1][k], nn[i][j], nn[i][k], nn[i + 1][k], m); tri(R[i][j], R[i + 1][k], R[i + 1][j], nn[i][j], nn[i + 1][k], nn[i + 1][j], m); }
    };
    const guard = []; for (let i = 0; i <= 40; i++) { const x = i / 20 - 1, a = Math.abs(x), end = Math.sqrt(clamp(1 - ((a - .86) / .14) ** 2 * (a > .86 ? 1 : 0))); guard.push([[x * .47, .0 + .17 * a ** 2.4, 0], (.052 + .06 * ss(.4, 0, a) + .034 * ss(.62, .9, a)) * end + .001, (.1 * (1 - .45 * a)) * end + .001]); }
    loft(guard, [0, 1, 0], 2, 24, .8);
    const y = (l, m, sq) => loft(l.map(([h, a, b = a]) => [[0, h, 0], a, b]), [1, 0, 0], m, 28, sq);
    y([[.2, .001], [.2, .15, .06], [.12, .19, .085], [.02, .19, .1]], 2, .7);
    y([[-.07, .001], [-.07, .105, .09], [-.1, .112, .095], [-.15, .1, .085], [-.16, .08, .07]], 2);
    y([[-.15, .078, .066], [-.4, .092, .076], [-.62, .088, .073], [-.98, .074, .063]], 3);
    y([[-.97, .08, .07], [-.99, .1, .085], [-1.03, .1, .085], [-1.06, .075, .066], [-1.1, .12, .09], [-1.2, .15, .1], [-1.28, .11, .08], [-1.33, .04, .035], [-1.335, .001]], 2);
    return mesh([3, 3, 1], new Float32Array(v));
  })();
  const POMMEL = [0, -1.32, 0];

  /* ---------- textures dessinées sur place : bruit, colosse, titre ---------- */
  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const noiseTex = (() => { const c = canvas(256, 256), g = c.getContext("2d"), d = g.createImageData(256, 256); let s = 7; for (let i = 0; i < d.data.length; i++) { s = (s * 16807) % 2147483647; d.data[i] = i % 4 === 3 ? 255 : s & 255; } g.putImageData(d, 0, 0); return texture(c, true); })();
  const giant = (() => {
    const c = canvas(1024, 1024), g = c.getContext("2d"); g.translate(512, 0); g.fillStyle = g.strokeStyle = "#fff"; g.lineJoin = "round";
    const P = (s) => g.fill(new Path2D(s)), both = (s) => { P(s); g.save(); g.scale(-1, 1); P(s); g.restore(); };
    // hallebarde plantée derrière lui
    g.save(); g.translate(330, 560); g.rotate(.1); g.fillRect(-7, -330, 14, 900);
    P("M-14-262 L14-262 L20-286 L-20-286Z M-12-286 L12-286 L16-318 C46-344 74-392 72-452 C70-498 48-534 8-560 C22-520 18-492 4-470 L-26-486 L-14-446 C-22-412-22-352-16-318Z"); P("M16-300 C44-300 58-282 54-250 C44-272 30-280 14-280Z"); g.restore();
    // casque : bombe, cornes, couvre-nuque
    P("M0 196 C46 196 74 226 78 276 L84 322 C60 372 34 398 0 410 C-34 398-60 372-84 322 L-78 276 C-74 226-46 196 0 196Z");
    P("M-9 200 L0 118 L9 200Z");
    both("M48 232 C104 226 150 190 164 128 C170 98 166 66 148 30 C200 78 214 138 190 192 C166 244 118 270 70 276Z");
    both("M70 270 C96 300 124 330 160 346 C130 366 92 372 62 366Z"); both("M76 318 C106 350 132 374 168 386 C134 408 84 408 48 396Z");
    // épaulières à lames superposées
    both("M40 380 C110 366 190 372 250 414 C290 442 322 420 352 382 C350 446 330 486 300 508 C318 514 336 510 352 500 C340 548 312 572 280 578 C294 588 312 588 326 584 C308 632 268 650 226 640 L60 560Z");
    both("M150 384 L196 306 L200 398Z"); both("M216 404 L276 334 L262 432Z");
    P("M-130 340 L130 340 L150 470 L-150 470Z");
    // torse, ceinture, manteau en lambeaux
    P("M-170 420 L170 420 L196 640 L150 800 L-150 800 L-196 640Z");
    both("M160 560 C250 640 300 780 330 1024 L300 1024 L286 960 L268 1024 L0 1024 L0 700Z"); both("M270 610 C330 700 390 850 402 1024 L380 1024 L362 930 L344 1024 L250 1024Z");
    // bras et poing sur la hampe
    P("M250 560 C330 590 372 650 370 720 C368 752 330 764 306 742 C280 700 240 680 200 670Z");
    return texture(c, false);
  })();
  let titleTex = null;
  const title = () => {
    const c = canvas(cv.width, cv.height), g = c.getContext("2d"), W = c.width, H = c.height, tall = H > W * 1.05;
    const lines = tall ? ["Phantom", "Blade Zero"] : ["Phantom Blade Zero"], fam = `"Marcellus SC", "Trajan Pro", Georgia, serif`;
    g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
    let s = 100; g.font = `${s}px ${fam}`; s *= (W * (tall ? .88 : .9)) / Math.max(...lines.map((l) => g.measureText(l).width)); s = Math.min(s, H * .26);
    g.font = `${s}px ${fam}`; const base = H * (tall ? .84 : .93);
    lines.forEach((l, i) => g.fillText(l, W / 2, base - (lines.length - 1 - i) * s * .95));
    if (titleTex) gl.deleteTexture(titleTex); titleTex = texture(c, false);
  };

  /* ---------- shaders ---------- */
  const NOISE = `uniform sampler2D uN; float n1(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return textureLod(uN,(i+f+.5)/256.,0.).r; }
    float fbN(vec2 p,int n){ float a=0.,w=.5; for(int i=0;i<n;i++){ a+=w*n1(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; w*=.5; } return a; } float fbm(vec2 p){ return fbN(p,4); }`;
  const back = prog(`layout(location=0) in vec2 a; out vec2 p; uniform float uA; void main(){ p=a*vec2(uA,1.); gl_Position=vec4(a,0.,1.); }`, `
    in vec2 p; out vec4 o; ${NOISE}
    uniform sampler2D uG,uT; uniform float uA,uTime,uSun,uTitle,uEyes,uCold,uTip,uLine,uOpen,uHeat,uZoom; uniform vec2 uC,uD,uM;
    vec3 scene(vec2 q){
      vec2 s=q/uZoom, par=uM*.03;
      vec2 w=vec2(fbN(s*2.2+uTime*.05,3),fbN(s*2.2+9.-uTime*.04,3))-.5;
      float fog=fbm(s*1.3+w*1.6+vec2(uTime*.06,0.));
      vec3 c=mix(vec3(.02,.02,.024),vec3(.098,.088,.092),smoothstep(.3,.85,fog)*smoothstep(1.5,.1,length(s-vec2(0.,.1))*.8));
      // le soleil d'encre
      float R=min(.66,uA*.86); vec2 sc=s-vec2(0.,.2)-par*.4; float r=length(sc);
      c+=vec3(.5,.07,.07)*exp(-max(r-R,0.)*3.6)*.36*uSun*(1.-smoothstep(.03,-.03,r-R));
      if(r<R*1.12){
      float rough=(fbm(sc*7.+3.)-.5)*.1+(fbm(sc*22.)-.5)*.035;
      float burn=uSun*1.35-(r/R)*.85-(fbm(sc*5.+20.)-.5)*.7;
      float disc=smoothstep(.012,-.012,r-R+rough)*smoothstep(0.,.03,burn);
      float brush=fbm(vec2(r*30.,0.)+sc/max(r,.02)*1.7)*.55+fbm(sc*mat2(.8,.6,-.6,.8)*vec2(5.,22.))*.45;
      vec3 sun=mix(vec3(.42,.055,.07),vec3(.93,.17,.13),smoothstep(.25,.72,brush))*(1.12-.45*r/R);
      c=mix(c,sun,disc*.96);
      c+=vec3(1.,.5,.22)*smoothstep(.09,0.,abs(burn-.03))*step(r,R*1.02)*(1.-smoothstep(.8,1.,uSun))*1.3; }
      // le colosse, à contre-jour
      float gs=min(1.72,uA*2.3); vec2 gq=(s-par-vec2(0.,-.1))/gs; gq.y*=1.-.008*sin(uTime*1.3);
      if(max(abs(gq.x),abs(gq.y))<.53&&uSun>.3){
      vec2 gu=gq+.5+(w*.012+(vec2(fbm(s*14.),fbm(s*14.+4.))-.5)*.011);
      float in01=step(0.,gu.x)*step(gu.x,1.)*step(gu.y,1.)*step(0.,gu.y);
      float a=texture(uG,gu).a*in01; float a2=texture(uG,gu+normalize(vec2(-gq.x,.18-gq.y)+1e-4)*.012).a*in01;
      float low=smoothstep(-.5,.12,gq.y), show=smoothstep(.35,.95,uSun);
      float body=a*show*mix(.35,1.,low);
      c=mix(c,vec3(.012,.01,.013)+vec3(.05,.012,.014)*fbm(s*10.),body);
      c+=vec3(1.,.26,.16)*a*(1.-a2)*show*low*.75;
      vec2 e=vec2(abs(gq.x)-.029,gq.y-.196-abs(gq.x)*.28);
      float eye=exp(-dot(e*vec2(70.,190.),e*vec2(70.,190.))), halo=exp(-length(e)*26.);
      c+=(vec3(1.,.78,.5)*eye*2.2+vec3(1.,.13,.06)*halo*.5)*uEyes; }
      // brume au premier plan, titre, grain
      if(s.y<.35){ float mist=smoothstep(.35,-1.,s.y)*smoothstep(.25,.75,fbm(s*vec2(1.6,2.6)+w*2.+vec2(-uTime*.09,3.)));
      c=mix(c,vec3(.06,.055,.06),mist*.72); }
      float t=texture(uT,vec2(q.x/uA,q.y)*.5+.5).a;
      if(t>.002){ float ink=smoothstep(0.,.22,uTitle*1.25-fbm(q*5.+40.));
      c=mix(c,vec3(.925,.9,.855)*(.84+.22*fbm(q*vec2(9.,14.))),t*ink*.97); }
      float v=1.-.42*dot(q/vec2(uA,1.),q/vec2(uA,1.))*.6; c*=v;
      float l=dot(c,vec3(.3,.59,.11)); c=mix(c,vec3(l)*vec3(.95,.98,1.06),uCold);
      return c+(textureLod(uN,gl_FragCoord.xy/256.+fract(uTime*7.31),0.).r-.5)*.035;
    }
    void main(){
      vec2 n=vec2(-uD.y,uD.x), x=p-uC; float h=dot(x,n), side=h>0.?1.:-1.; vec3 c; float al=1.;
      if(uOpen<=0.){
        c=scene(p); float s=dot(x,uD);
        float on=step(s,uTip)*uLine, k=abs(h);
        c+=(vec3(1.)*smoothstep(.0045,.0008,k)*1.6+vec3(1.,.42,.3)*exp(-k*70.)*.55+vec3(.9,.12,.1)*exp(-k*12.)*.2)*on;
      } else {
        float g=uOpen, sl=.10*smoothstep(0.,.18,g)+.75*g*g, gap=2.35*g*g*(.35+.65*g)+.012*smoothstep(0.,.06,g), ro=.16*g*g*side;
        vec2 y=x-side*(uD*sl+n*gap); y=mat2(cos(ro),-sin(ro),sin(ro),cos(ro))*y; float m=dot(y,n)*side;
        if(m>0.){ c=scene(y+uC); c*=1.-.35*g; c+=(vec3(1.,.9,.8)*smoothstep(.006,.001,m)*1.1+vec3(1.,.3,.18)*exp(-m*38.)*.7)*uHeat; al=1.; }
        else { c=vec3(0.); al=.72*exp(m*5.)*(1.-g*.7); float q=smoothstep(.12,0.,g); al=mix(al,1.,q*0.); c+=vec3(1.,.55,.4)*exp(m*26.)*.35*uHeat; }
      }
      o=vec4(c,al);
    }`);
  const steel = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in float m; uniform mat4 uP; uniform mat3 uR; uniform vec3 uO; out vec3 w,nn,l; flat out float k;
    void main(){ l=a; w=uR*a+uO; nn=uR*b; k=m; gl_Position=uP*vec4(w,1.); }`, `
    in vec3 w,nn,l; flat in float k; out vec4 o; ${NOISE} uniform vec3 uE; uniform float uLit,uCharge,uSweep,uTime; uniform mat3 uR;
    float bar(float x,float c,float h,float f){ return smoothstep(h+f,h-f*.4,abs(x-c)); }
    // studio imaginaire : deux longs panneaux blancs, un plafond, et le soleil rouge derrière
    vec3 env(vec3 d,float r){ float f=.05+r*.7; vec3 c=vec3(.018,.02,.026);
      c+=vec3(1.,.97,.92)*2.7*bar(d.x,-.55,.17,f)*bar(d.y,.1,.75,.2+r)*step(-.6,d.z);
      c+=vec3(.82,.88,1.)*1.3*bar(d.x,.78,.055,f)*bar(d.y,0.,.85,.2+r);
      c+=vec3(.9,.92,1.)*.55*smoothstep(.62-r*.3,1.,d.y); c+=vec3(1.,.1,.07)*1.5*smoothstep(.1,-.75,d.z);
      c+=vec3(1.,.96,.9)*3.2*bar(d.x,uSweep,.05,f*.8); c+=vec3(.05,.045,.05)*(1.+d.y); return c/(1.+r*1.2); }
    void main(){
      vec3 n=normalize(nn), v=normalize(uE-w); if(dot(n,v)<0.) n=-n; vec3 c;
      if(k<1.5){ // lame : acier plié, gorge gravée
        float fold=fbm(vec2(l.x*26.+fbm(l.xy*vec2(9.,5.))*7.,l.y*3.2)); float lay=.5+.5*sin(fold*44.);
        float br=n1(vec2(l.x*900.,l.y*5.))-.5; n=normalize(n+uR*vec3(br*.035,(fold-.5)*.05,0.));
        float edge=smoothstep(.55,.98,abs(l.x)/mix(.165,.118,l.y/3.05)); float r=mix(.2+.14*lay,.07,edge); if(k>.5) r=.42;
        float F=pow(1.-max(dot(n,v),0.),5.); c=env(reflect(-v,n),r)*mix(mix(vec3(.5,.5,.52),vec3(.8,.8,.82),lay),vec3(1.),max(edge,F));
        c+=vec3(1.,.97,.93)*smoothstep(.93,1.,abs(l.x)/(mix(.165,.118,l.y/3.05)))*.12*uLit;
        if(k>.5){ c*=.4; float g=smoothstep(.5,.62,n1(vec2(floor(l.x*70.)*3.1,floor(l.y*46.)*2.7+5.)))*smoothstep(.026,.018,abs(l.x))*step(fract(l.y*2.6),.72)*step(l.y,2.05)*step(.25,l.y);
          c+=vec3(1.,.16,.09)*g*(.1+uCharge*2.2*smoothstep(0.,.25,uCharge*1.4-l.y/3.05)); }
      } else if(k<2.5){ // bronze vieilli
        float d=fbm(l.xy*17.), yy=l.y-.17*pow(abs(l.x)/.47,2.4), pat=l.y>-.08?smoothstep(.0,.35,abs(sin(yy*58.+sin(abs(l.x)*42.)*1.2))):smoothstep(0.,.3,abs(sin(l.y*70.))); n=normalize(n+uR*(vec3(n1(l.xy*120.),n1(l.yx*120.),.5)-.5)*.07);
        float F=pow(1.-max(dot(n,v),0.),4.); c=env(reflect(-v,n),.26+.35*d)*mix(vec3(.62,.44,.22),vec3(1.,.86,.62),F)*(.45+.75*smoothstep(.3,.62,d))*(.78+.22*pat)*smoothstep(-.02,.3,dot(n,v)); c+=vec3(.05,.03,.012);
      } else { // cordage noir croisé
        float t=atan(l.z,l.x), a=sin(l.y*62.+t*2.), b=sin(l.y*62.-t*2.), h=max(a,b), th=n1(vec2(t*60.,l.y*420.));
        n=normalize(n+uR*vec3(0.,cos(l.y*62.+(a>b?t:-t)*2.)*.6,0.)); float D=max(dot(n,normalize(vec3(-.6,.5,.7))),0.);
        c=mix(vec3(.09,.012,.016),vec3(.055,.05,.055),smoothstep(-.1,.35,h))*(D*1.7+.18)*(.6+.8*th)+env(reflect(-v,n),.9)*.035;
      }
      c*=uLit; c=c/(1.+c*.32); o=vec4(pow(c,vec3(.86)),1.);
    }`);
  const cloth = prog(`layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec2 t; uniform mat4 uP; out vec3 n,w; out vec2 q; void main(){ n=b; w=a; q=t; gl_Position=uP*vec4(a,1.); }`, `
    in vec3 n,w; in vec2 q; out vec4 o; ${NOISE} uniform vec3 uE; uniform float uLit;
    void main(){ float fray=smoothstep(.72,1.,q.y); if(n1(vec2(q.x*26.,q.y*8.))<fray*.95-.1) discard;
      vec3 m=normalize(n), v=normalize(uE-w); float d=dot(m,normalize(vec3(-.55,.5,.7))), wv=.85+.3*n1(vec2(q.x*140.,q.y*900.));
      float D=abs(d)*.75+.2, sh=pow(1.-abs(dot(m,v)),3.);
      vec3 c=vec3(.62,.045,.065)*D*wv*(1.-.35*smoothstep(.6,1.,abs(q.x*2.-1.)))+vec3(1.,.3,.22)*sh*.3; o=vec4(c*uLit,1.); }`);
  const trail = prog(`layout(location=0) in vec3 a; layout(location=1) in vec2 t; uniform mat4 uP; out vec2 q; void main(){ q=t; gl_Position=uP*vec4(a,1.); }`, `
    in vec2 q; out vec4 o; ${NOISE} uniform float uK;
    void main(){ float age=1.-q.y, r=q.x; float st=.35+.95*n1(vec2(r*46.,q.y*1.6)); float e=pow(r,2.6)*pow(age,1.7)*st;
      vec3 c=mix(vec3(.85,.09,.07),vec3(1.,.96,.93),smoothstep(.25,.95,r*age)); c*=e; c+=vec3(1.)*smoothstep(.965,.99,r)*pow(age,1.1)*1.2; o=vec4(c*uK,e*.35*uK); }`);
  const dust = prog(`layout(location=0) in vec2 a; layout(location=1) in vec2 t; layout(location=2) in vec4 c; out vec2 q; out vec4 k; void main(){ q=t; k=c; gl_Position=vec4(a,0.,1.); }`, `
    in vec2 q; in vec4 k; out vec4 o; void main(){ float d=1.-smoothstep(k.a>.5?.72:0.,1.,length(q)); o=vec4(k.rgb*d,k.a*d); }`);
  const quad = mesh([2], new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));

  /* ---------- caméra ---------- */
  const CAM = 9, FOV = Math.tan(.262), VH = CAM * FOV; let A = 1, P;
  let scale = 1, dpr = 1;
  function size() {
    dpr = Math.min(devicePixelRatio || 1, innerWidth < 700 ? 2 : 1.75) * scale;
    dpr *= Math.min(1, Math.sqrt(2.3e6 / (innerWidth * innerHeight * dpr * dpr))); // jamais plus de 2,3 millions de pixels à peindre
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); A = cv.width / cv.height;
    const n = .5, f = 40, s = 1 / FOV; P = new Float32Array([s / A, 0, 0, 0, 0, s, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, -2 * f * n / (f - n) + CAM * (f + n) / (f - n), CAM]);
    gl.viewport(0, 0, cv.width, cv.height); title();
  }

  /* ---------- mise en scène ---------- */
  const IN = 1.5, T = { wind: .42, cut: .56, hold: .86, open: 1.75 };
  let t0 = 0, last = 0, now = 0, hit = -1, C = [0, 0], D = [1, 0], S0 = 2, S1 = 2;
  const mouse = [0, 0], soft = [0, 0], vel = [0, 0];
  // pose = main, direction de la lame, normale du plat
  const idle = (t) => {
    const k = 1 - (1 - clamp(t / IN)) ** 4, small = A < .8;
    const ang = (small ? -.36 : -.5) - soft[0] * .22 - vel[0] * .5 + Math.sin(t * .9) * .018, tilt = -.12 + soft[1] * .16 + vel[1] * .35;
    const d = norm([-Math.sin(ang), Math.cos(ang), tilt]), spin = mix(-3.4, .32, k) + Math.sin(t * .55) * .34 + soft[0] * .5;
    const x = norm(cross(d, [0, 0, 1])), n = norm(add(mul(cross(x, d), Math.cos(spin)), x, Math.sin(spin)));
    const at = [(small ? .16 : A * VH * .2) + soft[0] * A * VH * .16, (small ? -.42 : -.62) - (1 - k) * 4.6 + soft[1] * .38 + Math.sin(t * 1.15) * .045, small ? -.9 : .3];
    return { o: at, d, n };
  };
  const slash = (u) => { // u : 0 → 1, la pointe suit exactement la ligne de coupe
    const s = mix(-S0, S1, u), nx = [-D[1], D[0]], up = nx[1] >= 0 ? 1 : -1, f = mix(1.02, -1.15, u), lean = .5;
    const e = [nx[0] * up * Math.cos(f) - D[0] * Math.sin(f), nx[1] * up * Math.cos(f) - D[1] * Math.sin(f)], d = norm([e[0] * Math.cos(lean), e[1] * Math.cos(lean), -Math.sin(lean)]);
    const tip = [(C[0] + D[0] * s) * VH, (C[1] + D[1] * s) * VH, 0], x = norm(add([D[0], D[1], .25], d, -dot([D[0], D[1], .25], d)));
    return { o: add(tip, d, -LEN * .97), d, n: cross(x, d), s };
  };
  const cutU = (h) => { const x = clamp((h - T.wind) / (T.cut - T.wind)); return x < .5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2; };
  const pose = (t) => {
    if (hit < 0) return idle(t);
    const h = t - hit;
    if (h < T.wind) { const a = idle(hit), b = slash(0), k = ss(0, T.wind, h) ** 1.25, m = { o: lerp3(a.o, b.o, k), d: norm(lerp3(a.d, b.d, k)), n: lerp3(a.n, b.n, k) }; m.o[2] += Math.sin(k * 3.14) * .8; m.n = norm(add(m.n, m.d, -dot(m.n, m.d))); return m; }
    return slash(cutU(h) + Math.max(0, h - T.cut) * .5);
  };
  const strike = (from, to) => {
    if (hit >= 0 || now < .35) return; hit = Math.max(now, .9); if (now < hit) now = hit; t0 = last - now * 1000;
    let a = -.33, c = [0, .2]; if (A < .8) a = -.5;
    if (from && to) { const dx = to[0] - from[0], dy = to[1] - from[1]; if (Math.hypot(dx, dy) > .16) { a = Math.atan2(dy, dx); c = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]; } else c = [to[0] * .2, .2 + (to[1] - .2) * .3]; }
    D = [Math.cos(a), Math.sin(a)]; C = c;
    // la ligne sort de l'écran des deux côtés
    const R = Math.hypot(A, 1) + .25, k = C[0] * D[0] + C[1] * D[1]; S0 = R + k; S1 = R - k; box.classList.add("go");
  };

  /* ---------- rubans de soie (verlet) ---------- */
  const RIB = [{ n: 22, l: .078, w: .1, z: .03 }, { n: 17, l: .078, w: .075, z: -.03 }].map((r) => ({ ...r, p: null, q: null, m: null }));
  RIB.forEach((r) => { r.m = mesh([3, 3, 2], new Float32Array((r.n) * 2 * 8), gl.DYNAMIC_DRAW); });
  const M3 = (q) => { const x = norm(cross(q.d, q.n)); return [...x, ...q.d, ...q.n]; };
  const world = (q, p) => { const m = M3(q); return [0, 1, 2].map((i) => m[i] * p[0] + m[3 + i] * p[1] + m[6 + i] * p[2] + q.o[i]); };
  const wind = (q, dt, t) => {
    const a = world(q, POMMEL);
    RIB.forEach((r, ri) => {
      const top = add(a, [0, 0, r.z]);
      if (!r.p) { r.p = Array.from({ length: r.n }, (_, i) => add(top, [i * .02, -i * r.l, 0])); r.q = r.p.map((x) => x.slice()); }
      const st = Math.max(1, Math.min(6, Math.ceil(dt / .008))), h = dt / st;
      for (let s = 0; s < st; s++) {
        for (let i = 1; i < r.n; i++) { const p = r.p[i], o = r.q[i], k = i / r.n, f = [Math.sin(t * 1.7 + i * .42 + ri) * 1.5 * k + .7, -5.2 + Math.sin(t * 2.3 + i * .3) * .8, Math.cos(t * 1.4 + i * .5 + ri * 2) * 1.7 * k];
          const nx = [0, 1, 2].map((j) => p[j] + (p[j] - o[j]) * (1 - 2.2 * h) + f[j] * h * h); r.q[i] = p; r.p[i] = nx; }
        for (let it = 0; it < 7; it++) { r.p[0] = top; for (let i = 1; i < r.n; i++) { const d = add(r.p[i], r.p[i - 1], -1), L = Math.hypot(...d) || 1e-5, e = (L - r.l) / L; if (i === 1) r.p[i] = add(r.p[i], d, -e); else { r.p[i] = add(r.p[i], d, -e * .5); r.p[i - 1] = add(r.p[i - 1], d, e * .5); } } }
      }
      const v = []; for (let i = 0; i < r.n; i++) { const tg = norm(add(r.p[Math.min(i + 1, r.n - 1)], r.p[Math.max(i - 1, 0)], -1)), tw = i * .13 + Math.sin(t * .9 + i * .22 + ri) * .7, sd = norm(cross(tg, [Math.sin(tw), .15, Math.cos(tw)])), nn = cross(sd, tg), w = r.w * (.55 + .45 * ss(0, .3, i / r.n)) / 2 * (1 + .15 * Math.sin(i * .9));
        v.push(...add(r.p[i], sd, -w), ...nn, 0, i / (r.n - 1), ...add(r.p[i], sd, w), ...nn, 1, i / (r.n - 1)); }
      gl.bindBuffer(gl.ARRAY_BUFFER, r.m.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(v));
    });
  };

  /* ---------- étincelles et gouttes d'encre ---------- */
  let bits = []; const bm = mesh([2, 2, 4], new Float32Array(420 * 6 * 8), gl.DYNAMIC_DRAW); let spat = 0;
  const spit = (u0, u1) => { const n = [-D[1], D[0]]; for (let i = 0; i < Math.round((u1 - u0) * 230); i++) { if (bits.length > 410) return; const s = mix(-S0, S1, mix(u0, u1, Math.random())), ink = Math.random() < .42, sd = Math.random() < .5 ? -1 : 1, v = ink ? rnd(1.3, .15) : rnd(2.6, .4), al = rnd(2.4, .3);
    bits.push({ x: C[0] + D[0] * s, y: C[1] + D[1] * s, vx: D[0] * al + n[0] * sd * v, vy: D[1] * al + n[1] * sd * v, r: ink ? .0022 + .0105 * Math.random() ** 3.2 * (Math.random() < .1 ? 2 : 1) : rnd(.0034, .0012), l: ink ? rnd(1.5, .7) : rnd(.8, .2), a: 0, ink, red: Math.random() < .55 }); } };
  const drawBits = (dt) => {
    const v = []; bits = bits.filter((b) => (b.a += dt) < b.l && b.y > -1.2);
    for (const b of bits) { const dr = Math.exp(-(b.ink ? 1.1 : 2.6) * dt); b.vx *= dr; b.vy = b.vy * dr - (b.ink ? 2.6 : 1.5) * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      const sp = Math.hypot(b.vx, b.vy) || 1, ux = b.vx / sp, uy = b.vy / sp, L = b.r * (1 + Math.min(b.ink ? 1.6 : 15, sp * (b.ink ? .7 : 9))), k = 1 - (b.a / b.l) ** 3, w = b.r * (b.ink ? Math.sqrt(k) : k);
      const c = b.ink ? (b.red ? [.42 * k, .03 * k, .045 * k, k] : [.015, .013, .016, k]) : [1.5 * k, mix(.95, .3, b.a / b.l) * k, mix(.7, .08, b.a / b.l) * k, 0];
      const q = (i, j) => [(b.x + ux * L * i - uy * w * j) / A, b.y + uy * L * i + ux * w * j, i, j, ...c]; v.push(...q(-1, -1), ...q(1, -1), ...q(1, 1), ...q(-1, -1), ...q(1, 1), ...q(-1, 1)); }
    if (!v.length) return; gl.useProgram(dust.p); gl.bindVertexArray(bm.vao); gl.bindBuffer(gl.ARRAY_BUFFER, bm.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(v)); gl.drawArrays(gl.TRIANGLES, 0, v.length / 8);
  };
  const TR = 40, tm = mesh([3, 2], new Float32Array(TR * 2 * 5), gl.DYNAMIC_DRAW);

  /* ---------- une image ---------- */
  const bind = (unit, t, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); };
  let slow = 0, seen = 0, late = 0;
  function frame(ms) {
    if (over) return;
    if (!last) { t0 = ms; last = ms; } const raw = (ms - last) / 1000, dt = Math.min(raw, .05); if (raw > .05) t0 += (raw - .05) * 1000; last = ms; now = (ms - t0) / 1000;
    // appareil lent : on baisse la définition, jamais la fluidité
    if (!X.test && hit < 0 && ++seen > 8) { slow = mix(slow, raw, .15); if (slow > .0205 && scale > .6 && seen > 22) { scale = Math.max(.5, scale * .75); seen = 0; slow = 0; size(); } }
    // appareil vraiment trop faible, ou onglet resté bloqué : on ouvre la page sans insister
    if (!X.test) { late = raw > .11 && raw < 4 ? late + 1 : 0; if (late > 7) return quit(); }
    if (hit < 0 && now > (X.auto || 4.6)) strike();
    const h = hit < 0 ? -1 : now - hit;
    for (const i of [0, 1]) { const o = soft[i]; if (hit < 0) soft[i] += (mouse[i] - soft[i]) * (1 - Math.exp(-5 * dt)); vel[i] = mix(vel[i], clamp((soft[i] - o) / (dt || 1) * .16, -1, 1), .12); }
    const open = clamp((h - T.hold) / (T.open - T.hold)), eo = open * open * (1.6 - .6 * open) ;
    if (open > 0) root.classList.add("epee-open");
    if (h > T.open + .35) return quit();
    const u = h < 0 ? 0 : cutU(h), q = pose(now), hold = h > T.wind ? ss(T.wind, T.cut, h) : 0;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    let g = back.u; gl.useProgram(back.p); bind(0, noiseTex, g.uN); bind(1, giant, g.uG); bind(2, titleTex, g.uT);
    const calm = h < 0 ? now : hit + Math.min(h, .3) * .5 + Math.max(0, h - .3) * .08;
    gl.uniform1f(g.uA, A); gl.uniform1f(g.uTime, calm); gl.uniform1f(g.uSun, ss(.15, 1.5, now) * .999 + .001); gl.uniform1f(g.uTitle, ss(.55, 1.7, now));
    gl.uniform1f(g.uEyes, (ss(1, 1.5, now) * (.8 + .2 * Math.sin(now * 5) * Math.sin(now * 3.1)) + (h > 0 ? ss(0, T.wind, h) * 1.1 : 0)) * (h > 0 ? 1 - ss(T.cut + .1, T.hold - .04, h) : 1));
    gl.uniform1f(g.uCold, hold * .55 * (1 - ss(T.hold, T.hold + .3, h))); gl.uniform1f(g.uTip, h < T.wind ? -9 : mix(-S0, S1, u)); gl.uniform1f(g.uLine, h > 0 ? 1 : 0);
    gl.uniform1f(g.uOpen, eo); gl.uniform1f(g.uHeat, 1 - ss(.15, .8, open)); gl.uniform1f(g.uZoom, 1 + .05 * ss(0, 1, now / 5) + (h > 0 ? .05 * ss(0, T.wind, h) : 0)); gl.uniform2f(g.uC, ...C); gl.uniform2f(g.uD, ...D); gl.uniform2f(g.uM, -soft[0], -soft[1]);
    gl.bindVertexArray(quad.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // traînée : les positions passées de la lame, recalculées, donc nette à toute vitesse
    if (h > T.wind && h < T.cut + .2) {
      const v = [], span = .085; for (let i = 0; i < TR; i++) { const hh = Math.max(T.wind, h - span * i / (TR - 1)), z = slash(cutU(hh) + Math.max(0, hh - T.cut) * .5); v.push(...add(z.o, z.d, LEN * .12), 0, i / (TR - 1), ...add(z.o, z.d, LEN * .975), 1, i / (TR - 1)); }
      gl.useProgram(trail.p); bind(0, noiseTex, trail.u.uN); gl.uniformMatrix4fv(trail.u.uP, false, P); gl.uniform1f(trail.u.uK, 1 - ss(T.cut + .02, T.cut + .2, h)); gl.bindVertexArray(tm.vao); gl.bindBuffer(gl.ARRAY_BUFFER, tm.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(v)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, TR * 2);
    }
    if (h < T.cut + .3) {
      gl.enable(gl.DEPTH_TEST); wind(q, dt, now);
      const lit = ss(.05, .9, now), eye = [0, 0, CAM];
      gl.useProgram(cloth.p); bind(0, noiseTex, cloth.u.uN); gl.uniformMatrix4fv(cloth.u.uP, false, P); gl.uniform3f(cloth.u.uE, ...eye); gl.uniform1f(cloth.u.uLit, lit); for (const r of RIB) { gl.bindVertexArray(r.m.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, r.n * 2); }
      g = steel.u; gl.useProgram(steel.p); bind(0, noiseTex, g.uN); gl.uniformMatrix4fv(g.uP, false, P); gl.uniformMatrix3fv(g.uR, false, new Float32Array(M3(q))); gl.uniform3f(g.uO, ...q.o); gl.uniform3f(g.uE, ...eye);
      gl.uniform1f(g.uLit, lit); gl.uniform1f(g.uTime, now); gl.uniform1f(g.uCharge, h < 0 ? 0 : ss(0, T.wind * .8, h)); gl.uniform1f(g.uSweep, now < 2.2 ? mix(-1.4, 1.5, ss(.5, 2.1, now)) : h > 0 ? mix(1.3, -1.3, ss(0, T.wind, h)) : 1.4 - ((now * .55) % 2.9));
      gl.bindVertexArray(sword.vao); gl.drawArrays(gl.TRIANGLES, 0, sword.n); gl.disable(gl.DEPTH_TEST);
    }
    if (h > T.wind) { if (u > spat) { spit(spat, u); spat = u; } drawBits(h > T.cut && h < T.hold ? dt * .32 : dt); }
    requestAnimationFrame(frame);
  }

  /* ---------- entrées du visiteur ---------- */
  const at = (e) => [(e.clientX / innerWidth * 2 - 1) * (innerWidth / innerHeight), 1 - e.clientY / innerHeight * 2];
  let down = null;
  const key = (e) => { if (e.key === "Escape") quit(); else if (["Enter", " "].includes(e.key) && e.target !== skip) { e.preventDefault(); strike(); } };
  box.className = "epee-box"; box.setAttribute("popover", "manual"); box.setAttribute("role", "dialog"); box.setAttribute("aria-label", X.hint || "Phantom Blade Zero");
  const skip = Object.assign(document.createElement("button"), { type: "button", className: "epee-skip", textContent: X.skip || "Skip" });
  const hint = Object.assign(document.createElement("p"), { className: "epee-hint", textContent: X.hint || "" });
  cv.setAttribute("aria-hidden", "true"); box.append(cv, hint, skip); skip.addEventListener("click", quit);
  cv.addEventListener("pointermove", (e) => { mouse[0] = clamp(e.clientX / innerWidth * 2 - 1, -1, 1); mouse[1] = clamp(1 - e.clientY / innerHeight * 2, -1, 1); if (down) { const p = at(e); if (Math.hypot(p[0] - down[0], p[1] - down[1]) > .5) { strike(down, p); down = null; } } });
  cv.addEventListener("pointerdown", (e) => { down = at(e); try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
  cv.addEventListener("pointerup", (e) => { if (down) strike(down, at(e)); down = null; });
  cv.addEventListener("wheel", (e) => { e.preventDefault(); strike(); }, { passive: false });
  cv.addEventListener("webglcontextlost", quit);
  addEventListener("keydown", key); addEventListener("resize", size);
  const go = () => { if (over) return; window.EPEE.on = true; try { document.body.append(box); if (box.showPopover) box.showPopover(); size(); requestAnimationFrame(frame); setTimeout(() => { if (!document.hidden) quit(); }, 11000); } catch (e) { console.warn(e); quit(); } };
  const font = document.fonts ? Promise.race([document.fonts.load('80px "Marcellus SC"', "Phantom"), new Promise((r) => setTimeout(r, 700))]) : Promise.resolve();
  font.then(go, go);
})();
