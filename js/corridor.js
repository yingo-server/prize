/* 走廊场景（Three.js）：
   木质地板 + 暗纹墙纸 + 天花板 + 壁灯 + 尽头台座与邀请函
   相机匀加速→匀速→匀减速推进；射灯物理照亮邀请函 */
import * as THREE from './three.module.js';

class CorridorScene{
  constructor(canvas){
    this.canvas=canvas;
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    this.renderer.setSize(innerWidth,innerHeight);
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.05;
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;

    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color(0x050403);
    this.scene.fog=new THREE.FogExp2(0x050403,0.055);   // 走廊纵深雾

    this.camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,0.05,80);

    this.W=3.2;      // 走廊宽
    this.H=3.4;      // 走廊高
    this.LEN=30;     // 走廊长

    this._build();
    this.running=false;
    this.walkT=0;            // 前进进度 0..1
    this.walking=false;
    this.walkDone=false;
    this.spotT=0;this.spotDone=false;
    this.focusT=0;this.focusing=false;
    this.tearT=0;this.tearing=false;
    this.paperT=0;
    this.clock=new THREE.Clock();
    this._loop=this._loop.bind(this);
  }

  _build(){
    /* ----- 材质纹理 ----- */
    const floorTex=this._wood();
    floorTex.wrapS=floorTex.wrapT=THREE.RepeatWrapping;
    floorTex.repeat.set(1,12);
    const wallTex=this._wallpaper();
    wallTex.wrapS=wallTex.wrapT=THREE.RepeatWrapping;
    wallTex.repeat.set(4,2);
    const ceilTex=this._ceiling();

    /* ----- 地板 ----- */
    this.floor=new THREE.Mesh(
      new THREE.PlaneGeometry(this.W,this.LEN),
      new THREE.MeshStandardMaterial({map:floorTex,roughness:0.55,metalness:0.12})
    );
    this.floor.rotation.x=-Math.PI/2;
    this.floor.position.set(0,0,-this.LEN/2+2);
    this.floor.receiveShadow=true;
    this.scene.add(this.floor);

    /* ----- 天花板 ----- */
    this.ceil=new THREE.Mesh(
      new THREE.PlaneGeometry(this.W,this.LEN),
      new THREE.MeshStandardMaterial({map:ceilTex,roughness:0.9,color:0x8a8078})
    );
    this.ceil.rotation.x=Math.PI/2;
    this.ceil.position.set(0,this.H,-this.LEN/2+2);
    this.scene.add(this.ceil);

    /* ----- 左右墙（墙纸） ----- */
    const wallMat=new THREE.MeshStandardMaterial({map:wallTex,roughness:0.92,metalness:0,color:0xbfb2a4});
    const left=new THREE.Mesh(new THREE.PlaneGeometry(this.LEN,this.H),wallMat);
    left.rotation.y=Math.PI/2;
    left.position.set(-this.W/2,this.H/2,-this.LEN/2+2);
    left.receiveShadow=true;
    this.scene.add(left);
    const right=new THREE.Mesh(new THREE.PlaneGeometry(this.LEN,this.H),wallMat);
    right.rotation.y=-Math.PI/2;
    right.position.set(this.W/2,this.H/2,-this.LEN/2+2);
    right.receiveShadow=true;
    this.scene.add(right);

    /* ----- 尽头墙 ----- */
    const endWall=new THREE.Mesh(new THREE.PlaneGeometry(this.W,this.H),wallMat);
    endWall.position.set(0,this.H/2,-this.LEN+2);
    endWall.receiveShadow=true;
    this.scene.add(endWall);

    /* ----- 踢脚线与墙裙（增加建筑细节） ----- */
    const skirtMat=new THREE.MeshStandardMaterial({color:0x2a1a10,roughness:0.6});
    [[-1,Math.PI/2],[1,-Math.PI/2]].forEach(([side,rot])=>{
      const s=new THREE.Mesh(new THREE.BoxGeometry(0.02,0.22,this.LEN),skirtMat);
      s.position.set(side*(this.W/2-0.01),0.11,-this.LEN/2+2);
      this.scene.add(s);
      const mid=new THREE.Mesh(new THREE.BoxGeometry(0.015,0.5,this.LEN),
        new THREE.MeshStandardMaterial({color:0x4a3828,roughness:0.7}));
      mid.position.set(side*(this.W/2-0.008),1.1,-this.LEN/2+2);
      this.scene.add(mid);
    });

    /* ----- 壁灯：左右对称成对排列，壁灯样式（托架+灯罩），靠近邀请函的更暗 ----- */
    this.lamps=[];
    const shadeGeo=new THREE.CylinderGeometry(0.075,0.115,0.14,16,1,true);  // 灯罩（开口朝下）
    const shadeMat=new THREE.MeshStandardMaterial({
      color:0xffe8c0,emissive:0xffb865,emissiveIntensity:1.8,roughness:0.35,
      side:THREE.DoubleSide
    });
    const armGeo=new THREE.BoxGeometry(0.02,0.02,0.16);   // 弯臂
    const armMat=new THREE.MeshStandardMaterial({color:0x6a4a22,roughness:0.3,metalness:0.8});
    const baseGeo=new THREE.CylinderGeometry(0.045,0.055,0.03,12);
    for(let i=0;i<6;i++){          // 3 对，从 z=-6 开始向深处
      const z=-6-i*4.2;
      // 越靠近邀请函（i 越大）越暗
      const dim=1-(i/5)*0.45;      // 最里一对亮度 55%
      const pair=[-1,1];
      for(const side of pair){
        const x=side*(this.W/2-0.05);
        const y=2.18;
        // 底座（贴墙）
        const base=new THREE.Mesh(baseGeo,armMat);
        base.rotation.z=Math.PI/2;
        base.position.set(x-side*0.02,y,z);
        this.scene.add(base);
        // 弯臂（伸向走廊内侧）
        const arm=new THREE.Mesh(armGeo,armMat);
        arm.position.set(x-side*0.07,y,z);
        this.scene.add(arm);
        // 灯罩（在臂端）
        const shade=new THREE.Mesh(shadeGeo,shadeMat.clone());
        shade.material.emissiveIntensity=1.8*dim;
        shade.position.set(x-side*0.16,y-0.02,z);
        this.scene.add(shade);
        // 光源（罩下方）
        const pt=new THREE.PointLight(0xffb060,3.4*dim,8,1.7);
        pt.position.set(x-side*0.2,y-0.16,z);
        this.scene.add(pt);
        this.lamps.push({lamp:shade,pt,flicker:Math.random()*10,dim});
      }
    }

    /* ----- 尽头台座（木质基座+大理石台面） ----- */
    const pedMat=new THREE.MeshStandardMaterial({color:0x3a2818,roughness:0.65});
    const pedestal=new THREE.Mesh(new THREE.BoxGeometry(1.1,1.0,0.7),pedMat);
    pedestal.position.set(0,0.5,-this.LEN+2.8);
    pedestal.castShadow=true;pedestal.receiveShadow=true;
    this.scene.add(pedestal);
    const marble=new THREE.Mesh(
      new THREE.BoxGeometry(1.22,0.06,0.8),
      new THREE.MeshStandardMaterial({color:0x2e2a26,roughness:0.28,metalness:0.35})
    );
    marble.position.set(0,1.03,-this.LEN+2.8);
    marble.castShadow=true;
    this.scene.add(marble);

    /* ----- 邀请函（信封形态，直接平放在台面上） ----- */
    this.env=this._envelope();
    // 台面顶部 y=1.06，信封厚 0.02+盖 0.008 → 半躺厚度约 0.015
    this.env.position.set(0,1.06+0.02,-this.LEN+2.8);
    this.env.rotation.set(-Math.PI/2,0,0);          // 完全平躺，正面朝上
    this.scene.add(this.env);
    this.envHomePos=this.env.position.clone();
    this.envHomeRot=this.env.rotation.clone();
    this.paper=this._paper();
    this.paper.visible=false;
    this.scene.add(this.paper);

    /* ----- 射灯（主光）：柔和暖光，宽衰减 ----- */
    this.spot=new THREE.SpotLight(0xffdf9e,0,22,Math.PI/6.2,0.75,0.9);
    this.spot.castShadow=true;
    this.spot.shadow.mapSize.set(1024,1024);
    this.spot.shadow.bias=-0.0003;
    this.scene.add(this.spot);
    this.spotTarget=new THREE.Object3D();
    this.scene.add(this.spotTarget);
    this.spot.target=this.spotTarget;
    // 尽头引导光：让台座剪影隐约可见（目标暗示）
    this.endGlow=new THREE.PointLight(0xffc070,2.2,7,1.9);
    this.endGlow.position.set(0,2.4,-this.LEN+3.2);
    this.scene.add(this.endGlow);
    // 台座轮廓微光（自发光边缘条，很弱）
    const rimMat=new THREE.MeshStandardMaterial({color:0x110a04,emissive:0x33220e,emissiveIntensity:0.8,roughness:0.7});
    const rim=new THREE.Mesh(new THREE.BoxGeometry(1.14,1.02,0.72),rimMat);
    rim.position.set(0,0.51,-this.LEN+2.8);
    this.scene.add(rim);
    // 台座区域底光（让台面有轻微反光层次）
    this.baseLight=new THREE.PointLight(0xff9a50,0.5,3.5,2);
    this.baseLight.position.set(0,0.4,-this.LEN+3.4);
    this.scene.add(this.baseLight);

    /* 环境微光（射灯外"稍微亮一点点"） */
    this.scene.add(new THREE.AmbientLight(0x2a1c10,0.5));

    /* 相机初始：走廊入口（低视角平视） */
    this.camera.position.set(0,1.55,0);
    this.camera.lookAt(0,1.3,-8);
    this.camStart=this.camera.position.clone();
    // 中段高点（快抵达时上摇升高）
    this.camRise=new THREE.Vector3(0,2.6,-this.LEN+8.5);
    // 终点：抬升至 2.2 高、距台 2.2，俯视台面邀请函
    this.camEnd=new THREE.Vector3(0,2.3,-this.LEN+5.6);
  }

  _wood(){
    const c=document.createElement('canvas');c.width=512;c.height=512;
    const x=c.getContext('2d');
    x.fillStyle='#4a2f18';x.fillRect(0,0,512,512);
    for(let i=0;i<8;i++){        // 横向板条（沿走廊方向）
      const py=i*64,shade=0.88+((i*53)%9)/50;
      x.fillStyle=`rgb(${74*shade|0},${47*shade|0},${24*shade|0})`;
      x.fillRect(0,py,512,62);
      x.fillStyle='rgba(0,0,0,0.5)';x.fillRect(0,py+62,512,2);
      x.strokeStyle='rgba(140,95,48,0.25)';
      for(let k=0;k<4;k++){
        x.beginPath();
        const by=py+8+k*14+Math.random()*6;
        x.moveTo(0,by);
        for(let xx=0;xx<=512;xx+=32) x.lineTo(xx,by+Math.sin(xx*0.015+k)*2.5);
        x.lineWidth=1+Math.random();x.stroke();
      }
    }
    const t=new THREE.CanvasTexture(c);
    t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
    return t;
  }
  _wallpaper(){
    const c=document.createElement('canvas');c.width=256;c.height=256;
    const x=c.getContext('2d');
    x.fillStyle='#5a4436';x.fillRect(0,0,256,256);
    // 暗纹大马士革风菱形花纹
    x.strokeStyle='rgba(120,95,70,0.35)';x.lineWidth=1.5;
    for(let gy=0;gy<4;gy++)for(let gx=0;gx<4;gx++){
      const cx=gx*64+32,cy=gy*64+32;
      x.beginPath();
      x.moveTo(cx,cy-22);x.quadraticCurveTo(cx+16,cy,cx,cy+22);
      x.quadraticCurveTo(cx-16,cy,cx,cy-22);x.stroke();
      x.beginPath();x.arc(cx,cy,5,0,Math.PI*2);x.stroke();
    }
    // 竖细条纹
    x.fillStyle='rgba(0,0,0,0.08)';
    for(let i=0;i<8;i++) x.fillRect(i*32,0,10,256);
    const t=new THREE.CanvasTexture(c);
    t.colorSpace=THREE.SRGBColorSpace;
    return t;
  }
  _ceiling(){
    const c=document.createElement('canvas');c.width=128;c.height=128;
    const x=c.getContext('2d');
    x.fillStyle='#4a4238';x.fillRect(0,0,128,128);
    x.strokeStyle='rgba(0,0,0,0.3)';
    for(let i=0;i<4;i++){x.strokeRect(i*32+1,1,30,126);}
    const t=new THREE.CanvasTexture(c);
    t.colorSpace=THREE.SRGBColorSpace;
    return t;
  }

  _envelope(){
    const g=new THREE.Group();
    const paper=new THREE.MeshStandardMaterial({color:0xf2e8cf,roughness:0.7,metalness:0.04});
    const flapM=new THREE.MeshStandardMaterial({color:0xeadfc4,roughness:0.75,side:THREE.DoubleSide});
    const waxM=new THREE.MeshStandardMaterial({color:0x8c1a1a,roughness:0.3,metalness:0.25});
    const gold=new THREE.MeshStandardMaterial({color:0xd4af5e,roughness:0.22,metalness:0.9});
    const W=0.72,H=0.5,D=0.02;
    const body=new THREE.Mesh(new THREE.BoxGeometry(W,H,D),paper);
    body.castShadow=true;body.receiveShadow=true;
    g.add(body);
    const shape=new THREE.Shape();
    shape.moveTo(-W/2,-H/2);shape.lineTo(W/2,-H/2);shape.lineTo(0,-H/2+H*0.58);shape.closePath();
    const flap=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth:0.008,bevelEnabled:false}),flapM);
    flap.position.z=D/2;flap.castShadow=true;
    g.add(flap);
    const wax=new THREE.Mesh(new THREE.CylinderGeometry(0.062,0.062,0.01,24),waxM);
    wax.rotation.x=Math.PI/2;
    wax.position.set(0,-H/2+H*0.53,D/2+0.012);
    wax.castShadow=true;
    g.add(wax);
    // 金边框
    [[0,H*0.42,W*0.9,0.008],[0,-H*0.42,W*0.9,0.008]].forEach(([ex,ey,w,h])=>{
      const l=new THREE.Mesh(new THREE.BoxGeometry(w,h,0.004),gold);
      l.position.set(ex,ey,D/2+0.003);g.add(l);
    });
    [[-W*0.45,0],[W*0.45,0]].forEach(([ex,ey])=>{
      const l=new THREE.Mesh(new THREE.BoxGeometry(0.008,H*0.84,0.004),gold);
      l.position.set(ex,ey,D/2+0.003);g.add(l);
    });
    // 铰链枢轴：原点在盖子直边（本地 y=-H/2，即封口贴合线）
    // flap 几何顶点已在 y=-H/2 到 -H/2+0.58H，相对 pivot 需上移 H/2
    const lid=new THREE.Group();
    lid.position.set(0,-H/2,0);            // 枢轴移到直边
    flap.position.set(0,H/2,0);            // flap 相对枢轴回原位
    wax.position.set(0,H*0.53,0.012);      // wax 原位 y=-H/2+0.53H → 相对枢轴 +0.53H
    wax.rotation.x=Math.PI/2;
    lid.add(flap);lid.add(wax);
    g.remove(flap);g.remove(wax);
    g.add(lid);
    g.userData.lid=lid;
    return g;
  }

  _paper(){
    const g=new THREE.Group();
    this.paperCanvas=document.createElement('canvas');
    this.paperCanvas.width=512;this.paperCanvas.height=700;
    this._drawPaper();
    this.paperTex=new THREE.CanvasTexture(this.paperCanvas);
    this.paperTex.colorSpace=THREE.SRGBColorSpace;this.paperTex.anisotropy=8;
    const mesh=new THREE.Mesh(
      new THREE.PlaneGeometry(0.82,1.12),
      new THREE.MeshStandardMaterial({map:this.paperTex,roughness:0.94,
        emissive:0x554433,emissiveIntensity:0.42,side:THREE.DoubleSide})
    );
    mesh.castShadow=true;
    g.add(mesh);
    g.userData.mesh=mesh;
    return g;
  }
  _drawPaper(){
    const x=this.paperCanvas.getContext('2d');
    const W=512,H=700;
    const g=x.createLinearGradient(0,0,W,H);
    g.addColorStop(0,'#fdfaf2');g.addColorStop(1,'#f3ecd9');
    x.fillStyle=g;x.fillRect(0,0,W,H);
    x.strokeStyle='#b08d48';x.lineWidth=5;x.strokeRect(28,28,W-56,H-56);
    x.strokeStyle='rgba(176,141,72,0.45)';x.lineWidth=2;x.strokeRect(42,42,W-84,H-84);
    x.textAlign='center';x.fillStyle='#5a4628';
    x.font='600 42px "Noto Sans SC",serif';
    x.fillText('恭 喜 获 得',W/2,190);
    x.font='700 72px "Noto Sans SC",serif';
    x.fillStyle='#8c1a1a';
    x.fillText(this.prizeName||'',W/2,330);
    x.font='56px serif';
    x.fillText(this.prizeEmoji||'',W/2,460);
    x.font='26px "Noto Sans SC",serif';
    x.fillStyle='#9c7a4a';
    x.fillText('— 新 年 大 吉 —',W/2,600);
    if(this.paperTex) this.paperTex.needsUpdate=true;
  }
  setPrize(name,emoji){
    this.prizeName=name;this.prizeEmoji=emoji;
    this._drawPaper();
    this.paperTex.needsUpdate=true;
  }

  /* ---- 对外控制 ---- */
  show(){
    this.running=true;
    this.walkT=0;this.walking=false;this.walkDone=false;
    this.spotT=0;this.spotDone=false;
    this.focusT=0;this.focusing=false;
    this.tearT=0;this.tearing=false;this.paperT=0;
    this.camera.position.copy(this.camStart);
    this.camera.lookAt(0,1.3,-8);
    this.env.position.copy(this.envHomePos);
    this.env.rotation.copy(this.envHomeRot);
    this.env.userData.lid.rotation.set(0,0,0);
    this.env.userData.lid.position.set(0,0,0);
    this.env.scale.setScalar(1);
    // 恢复上一轮拆开时被渐隐的盖/火漆材质
    this.env.userData.lid.traverse(o=>{
      if(o.material){
        o.material.opacity=1;
        o.material.transparent=false;
        o.material.needsUpdate=true;
      }
    });
    this.paper.visible=false;
    this.paper.position.set(0,1.14,-this.LEN+2.8);
    this.paper.rotation.set(-Math.PI/2,0,0);
    this.orbited=false;
    this._tearDoneFired=false;
    // 射灯状态完整重置（position/angle/target），防第二轮光柱闪跳
    this.spot.intensity=0;
    this.spotDone=false;
    this.spot.angle=Math.PI/6.2;
    this.spot.position.set(0,3.1,-this.LEN+1.6);
    this.spotTarget.position.set(0,1.06,-this.LEN+2.8);
    // 相机朝向也复位
    this.camera.lookAt(0,1.3,-8);
    if(!this._started){this._started=true;this._loop();}
  }
  hide(){ this.running=false; }
  startWalk(){ this.walking=true; }
  startSpotlight(){
    this.spotT=0.0001;this.spotDone=false;
    this.spot.position.set(0,3.1,-this.LEN+1.6);
  }
  focus(){ this.focusing=true; }
  open(){ this.tearing=true; }

  /* 解析 S 曲线：梯形速度剖面（accel 0→v, cruise v, decel v→0），保证位移连续 */
  _trapezoidPos(t){
    const A=0.30,D=0.30;                // 加速/减速时间占比
    const C=1-A-D;                      // 匀速占比
    if(t<=A){
      const u=t/A;
      return u*u*A/2 / (A/2 + C + D/2);   // 位移占比（未归一化，下面统一除）
    }
    const totalWeight=A/2+C+D/2;
    if(t<=A+C){
      const u=(t-A);
      return (A/2 + u)/totalWeight;
    }
    const u=(t-A-C)/D;
    return (A/2 + C + (u - u*u/2)*D)/totalWeight;
  }

  _loop(){
    requestAnimationFrame(this._loop);
    if(!this.running) return;
    const dt=Math.min(this.clock.getDelta(),0.05);
    const t=this.clock.elapsedTime;

    /* 壁灯轻微闪烁（火光感），按各自 dim 缩放 */
    for(const L of this.lamps){
      const f=0.88+0.12*Math.sin(t*7+L.flicker)+0.05*Math.sin(t*23+L.flicker*2);
      L.pt.intensity=3.4*L.dim*f;
      L.lamp.material.emissiveIntensity=1.8*L.dim*f;
    }

    /* 走廊穿行：匀加速→匀速→匀减速；相机三段轨迹 */
    if(this.walking&&!this.walkDone){
      this.walkT=Math.min(this.walkT+dt/4.2,1);
      const p=this._trapezoidPos(this.walkT);
      const mid=0.62;   // 上摇转折点（快抵达时）
      if(p<mid){
        // 第一段：贴地平视前进（正常走廊视角）
        const u=p/mid;
        const pos=new THREE.Vector3().lerpVectors(this.camStart,this.camRise,u);
        // 高度用 easeIn 让"上摇"感觉在加速后段才明显
        pos.y=this.camStart.y+(this.camRise.y-this.camStart.y)*u*u;
        this.camera.position.copy(pos);
        // 视线从平视前方渐抬（上摇）
        const lookY=1.3+u*1.6;
        this.camera.lookAt(0,lookY,-this.LEN+4);
      }else{
        // 第二段：一边前进一边低头，滑向终点俯视台面
        const u=(p-mid)/(1-mid);
        const pos=new THREE.Vector3().lerpVectors(this.camRise,this.camEnd,u);
        this.camera.position.copy(pos);
        // 视线渐渐收到台面邀请函上
        const look=new THREE.Vector3(0,1.3+0.7*(1-u),-this.LEN+4).lerp(
          new THREE.Vector3(0,1.08,-this.LEN+2.8),u);
        this.camera.lookAt(look);
      }
      if(this.walkT>=1){
        this.walkDone=true;
        if(this.onWalkDone){ const cb=this.onWalkDone; this.onWalkDone=null; cb(); }
      }
    }

    /* 射灯扫入：与相机减速段同步启动，相机到位瞬间灯光正好全亮 */
    if(this.walking&&this.walkT>0.62&&this.spotT===0){ this.spotT=0.0001; }
    if(this.spotT>0&&!this.spotDone){
      this.spotT=Math.min(this.spotT+dt/1.6,1);   // 时长与相机减速段匹配
      const e=1-Math.pow(1-this.spotT,3);
      this.spot.intensity=130*e;
      // 终点：正前方偏上，光线垂直打在信封表面
      const tx=0, ty=3.3, tz=-this.LEN+2.8;   // 终点：正上台面正上方
      const sx=0, sy=3.2, sz=-this.LEN+1.2;
      this.spot.position.set(
        sx+(tx-sx)*e,
        sy+(ty-sy)*e,
        sz+(tz-sz)*e
      );
      this.spotTarget.position.set(0,1.06,-this.LEN+2.8);
      if(this.spotT>=1){
        this.spotDone=true;
        this.spot.position.set(tx,ty,tz);
        this.spotTarget.position.set(0,this.envHomePos.y,this.envHomePos.z);
      }
    }

    /* 点击邀请函 → 轻微浮起放大（俯视构图不变，光随动） */
    if(this.focusing){
      this.focusT=Math.min(this.focusT+dt/0.5,1);
      const e=1-Math.pow(1-this.focusT,3);
      const target=new THREE.Vector3(0,1.22,-this.LEN+2.8);
      this.env.position.lerpVectors(this.envHomePos,target,e);
      this.env.scale.setScalar(1+e*0.35);
      this.spotTarget.position.copy(this.env.position);
    }

    /* 拆开：平躺信封盖向后翻开渐隐 + 信纸升起转 45° 面向相机；完成态保持可读 */
    if(this.tearing){
      this.tearT=Math.min(this.tearT+dt/3.4,1);
      // 幕一：盖向后翻开（绕后边缘，平躺坐标系下绕本地 X）
      const lidPhase=Math.min(this.tearT/0.3,1);
      const le=1-Math.pow(1-lidPhase,3);
      const lid=this.env.userData.lid;
      // 绕铰链（直边）向上掀开约 150°，掀开方向=朝走廊深处立起
      lid.rotation.x=le*2.6;
      lid.position.z=le*0.02;
      lid.traverse(o=>{
        if(o.material){ o.material.transparent=true; o.material.opacity=1-Math.min(le*1.5,1); }
      });
      // 幕二：信纸从信封上方升起，转到面向相机的展示角（贴近台座正上方）
      if(this.tearT>0.2){
        const pe=Math.min((this.tearT-0.2)/0.5,1);
        const ee=1-Math.pow(1-pe,3);
        this.paper.visible=true;
        // 展示位：台座正上方 0.45，向相机偏 0.35
        this.paper.position.set(
          this.env.position.x,
          this.env.position.y+0.15+ee*0.45,
          this.env.position.z+0.10+ee*0.35
        );
        // 姿态：从平躺立起 35° 朝相机（YXZ 欧拉，yaw 固定小角度）
        this.paper.rotation.order='YXZ';
        const yaw=Math.PI/8;
        // 负向 = 向相机方向翘起（纸面朝上偏相机），俯视机位正对文字
        this.paper.rotation.set(-0.95*ee, yaw, 0);
        this.paperT=ee;
      }
      // 幕三：相机绕转配合 45°，随后归位俯视
      if(this.tearT>0.25&&this.tearT<0.85){
        const ce=Math.min((this.tearT-0.25)/0.4,1);
        const cse=Math.sin(ce*Math.PI);
        const ang=cse*0.66;
        const pp=this.paper.visible?this.paper.position:this.env.position;
        const focusP=new THREE.Vector3(pp.x,pp.y,pp.z);
        const dx=this.camEnd.z-focusP.z;
        this.camera.position.set(
          focusP.x+Math.sin(ang)*dx,
          this.camEnd.y+cse*0.1,
          focusP.z+Math.cos(ang)*dx
        );
        this.camera.lookAt(focusP);
        this.orbited=true;
      }else if(this.tearT>=0.85){
        // 归位：平滑回到俯视机位
        this.camera.position.lerp(this.camEnd,0.12);
        const lookP=this.orbited
          ?new THREE.Vector3(this.env.position.x,this.env.position.y+0.3,this.env.position.z)
          :new THREE.Vector3(0,1.1,-this.LEN+2.8);
        this.camera.lookAt(lookP);
        if(this.camera.position.distanceTo(this.camEnd)<0.05) this.orbited=false;
      }
      // 幕四（tearT>=0.72 完成态）：保持展示，光锁定信纸中心
      if(this.tearT>=0.72){
        // 光落回台面（信纸借上方溢光，避免直射白纸过曝）
        this.spotTarget.position.set(0,1.06,-this.LEN+2.8);
        this.spot.angle=Math.PI/6.5;
        this.spot.intensity=Math.min(this.spot.intensity,34);
        this.spot.penumbra=0.9;
        if(this.onTearDone&&!this._tearDoneFired){ this._tearDoneFired=true; this.onTearDone(); }
      }
      // 升起过程中光也随之过渡
      else if(this.paper.visible){
        const pp=this.paper.position;
        this.spotTarget.position.lerp(new THREE.Vector3(pp.x,pp.y,pp.z),0.06);
      }else{
        this.spotTarget.position.copy(this.env.position);
      }
    }

    this.renderer.render(this.scene,this.camera);
  }

  onResize(){
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth,innerHeight);
  }
}
export {CorridorScene};
