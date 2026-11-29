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
    this.camRise=new THREE.Vector3(0,2.55,-this.LEN+8.0);
    // 终点：证书正上方（正俯视、近距离）
    this.camEnd=new THREE.Vector3(0,2.05,-this.LEN+3.1);
    // 位置样条（Catmull-Rom 经过 3 个控制点）
    this._camSpline=new THREE.CatmullRomCurve3([
      this.camStart.clone(),
      this.camRise.clone(),
      this.camEnd.clone()
    ],false,'catmullrom',0.5);
    // 视线样条：平视前方 → 上摇扫过走廊上部 → 收到台面信封
    this._lookSpline=new THREE.CatmullRomCurve3([
      new THREE.Vector3(0,1.3,-this.LEN+4),
      new THREE.Vector3(0,2.5,-this.LEN+4.2),   // 上摇经过的高点
      new THREE.Vector3(0,1.07,-this.LEN+2.8)   // 最终垂直锁定证书
    ],false,'catmullrom',0.5);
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
    // 证书形态：单块面板，正面直接绘制奖品内容（无盖/无火漆/无信纸）
    const g=new THREE.Group();
    const W=0.78,H=0.54,D=0.035;
    const paper=new THREE.MeshStandardMaterial({color:0xf2e8cf,roughness:0.7,metalness:0.04});
    const body=new THREE.Mesh(new THREE.BoxGeometry(W,H,D),paper);
    body.castShadow=true;body.receiveShadow=true;
    g.add(body);
    // 正面贴图：证书版面（金框+双线+文字），运行时 setPrize 重绘
    this.certCanvas=document.createElement('canvas');
    this.certCanvas.width=512;this.certCanvas.height=360;
    this._drawCert();
    this.certTex=new THREE.CanvasTexture(this.certCanvas);
    this.certTex.colorSpace=THREE.SRGBColorSpace;this.certTex.anisotropy=8;
    const frontMat=new THREE.MeshStandardMaterial({map:this.certTex,roughness:0.96,metalness:0.0,
      emissive:0x2a2418,emissiveIntensity:0.5});
    body.material=frontMat;
    return g;
  }
  _drawCert(){
    const x=this.certCanvas.getContext('2d');
    const W=512,H=360;
    const g=x.createLinearGradient(0,0,W,H);
    g.addColorStop(0,'#fdfaf2');g.addColorStop(1,'#f0e7d0');
    x.fillStyle=g;x.fillRect(0,0,W,H);
    x.strokeStyle='#b08d48';x.lineWidth=5;x.strokeRect(22,22,W-44,H-44);
    x.strokeStyle='rgba(176,141,72,0.45)';x.lineWidth=2;x.strokeRect(36,36,W-72,H-72);
    x.textAlign='center';
    x.fillStyle='#5a4628';
    x.font='600 44px "Noto Sans SC",serif';
    x.fillText('恭 喜 获 得',W/2,120);
    x.font='700 66px "Noto Sans SC",serif';
    x.fillStyle='#8c1a1a';
    x.fillText(this.prizeName||'',W/2,215);
    x.font='46px serif';
    x.fillText(this.prizeEmoji||'',W/2,280);
    x.font='24px "Noto Sans SC",serif';
    x.fillStyle='#9c7a4a';
    x.fillText('— 新 年 大 吉 —',W/2,325);
    if(this.certTex) this.certTex.needsUpdate=true;
  }

  setPrize(name,emoji){
    this.prizeName=name;this.prizeEmoji=emoji;
    this._drawCert();
    this.certTex.needsUpdate=true;
  }

  /* ---- 对外控制 ---- */
  show(){
    this.running=true;
    this.walkT=0;this.walking=false;this.walkDone=false;
    this.spotT=0;this.spotDone=false;
    this.focusT=0;this.focusing=false;
    this.tearT=0;this.tearing=false;
    this.camera.position.copy(this.camStart);
    this.camera.lookAt(0,1.3,-8);
    this.env.position.copy(this.envHomePos);
    this.env.rotation.copy(this.envHomeRot);
    this.env.scale.setScalar(1);
    this.orbited=false;
    this._tearDoneFired=false;
    this._snapped=false;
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

    /* 走廊穿行：样条轨迹（位置连续 C1）+ 视线样条（无跳变） */
    if(this.walking&&!this.walkDone){
      this.walkT=Math.min(this.walkT+dt/4.6,1);
      const p=this._trapezoidPos(this.walkT);
      // 位置样条：入口→中段高点→终点的 Catmull-Rom（自动平滑，无折角）
      const pos=this._camSpline.getPoint(p);
      // 视线样条：前方远处 → 台座上方 → 台面信封（同一 splines 家族，速率一致）
      const look=this._lookSpline.getPoint(p);
      // 轻微手持感（极小幅度晃动，随行进速度衰减）
      const sway=Math.sin(t*2.1)*0.012*(1-p*0.5);
      this.camera.position.set(pos.x,pos.y+sway,pos.z);
      this.camera.lookAt(look.x,look.y+sway*0.6,look.z);
      if(this.walkT>=1){
        this.walkDone=true;
        if(this.onWalkDone){ const cb=this.onWalkDone; this.onWalkDone=null; cb(); }
      }
    }

    /* 射灯扫入：与相机减速段同步；光强曲线与 snap 音效严格对齐 */
    if(this.walking&&this.walkT>0.62&&this.spotT===0){
      this.spotT=0.0001;
      if(this.onSpotStart) this.onSpotStart();     // 通知 rain.js 播电流嗡鸣起音
    }
    if(this.spotT>0&&!this.spotDone){
      this.spotT=Math.min(this.spotT+dt/1.6,1);
      const e=1-Math.pow(1-this.spotT,3);
      this.spot.intensity=130*e;
      const tx=0, ty=3.3, tz=-this.LEN+2.8;
      const sx=0, sy=3.2, sz=-this.LEN+1.2;
      this.spot.position.set(sx+(tx-sx)*e,sy+(ty-sy)*e,sz+(tz-sz)*e);
      this.spotTarget.position.set(0,1.06,-this.LEN+2.8);
      // 光强达到 92% 的那一帧触发 snap（声画同帧）
      if(!this._snapped&&e>0.92){
        this._snapped=true;
        if(this.onSpotFull) this.onSpotFull();     // rain.js 里播 snap
      }
      if(this.spotT>=1){
        this.spotDone=true;
        this.spot.position.set(tx,ty,tz);
        this.spotTarget.position.set(0,this.envHomePos.y,this.envHomePos.z);
        // 到位稳态：压光强防证书白纸过曝（哑光材质+柔光）
        this.spot.intensity=26;
        this.spot.penumbra=0.92;
      }
    }


    /* 证书完成态：光稳定在台面（无拆除动作） */
    if(this.tearing){ this.spotTarget.position.set(0,1.06,-this.LEN+2.8); }

    this.renderer.render(this.scene,this.camera);
  }

  onResize(){
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth,innerHeight);
  }
}
export {CorridorScene};
