/* 走廊场景（Three.js）：
   木质地板 + 暗纹墙纸 + 天花板 + 壁灯 + 尽头台座与邀请函
   相机匀加速→匀速→匀减速推进；射灯物理照亮邀请函 */
import * as THREE from '../three.module.js';

class CorridorScene{
  constructor(canvas){
    this.canvas=canvas;
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true});
    // 同上：DPR 1.5 + 更省的阴影类型
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
    this.renderer.setSize(innerWidth,innerHeight);
    this.renderer.shadowMap.enabled=true;
    // PCFShadowMap 比 PCFSoftShadowMap 便宜（少多次采样），
    // 走廊只有射灯一个投影源，柔化程度差别几乎看不出
    this.renderer.shadowMap.type=THREE.PCFShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.05;
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;

    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color(0x050403);
    // 雾密度 0.018：0.028 时 60 单位外透过率仅 6%（彻底吞掉），
    // 0.018 时约 19%，远处仍有逐段变暗的层次
    this.scene.fog=new THREE.FogExp2(0x030201,0.018);

    this.camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,0.05,80);

    this.W=3.2;      // 走廊宽
    this.H=3.4;      // 走廊高
    this.LEN=120;    // 走廊长（4倍：前段无光黑暗区营造悬念）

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
      new THREE.MeshStandardMaterial({map:floorTex,color:0xffffff,roughness:0.55,metalness:0.05})
    );
    this.floor.rotation.x=-Math.PI/2;
    this.floor.position.set(0,0,-this.LEN/2+2);
    this.floor.receiveShadow=true;
    this.scene.add(this.floor);

    /* ----- 天花板 ----- */
    this.ceil=new THREE.Mesh(
      new THREE.PlaneGeometry(this.W,this.LEN),
      new THREE.MeshStandardMaterial({map:ceilTex,roughness:0.9,color:0xffffff})
    );
    this.ceil.rotation.x=Math.PI/2;
    this.ceil.position.set(0,this.H,-this.LEN/2+2);
    this.scene.add(this.ceil);

    /* ----- 左右墙（墙纸） ----- */
    const wallMat=new THREE.MeshStandardMaterial({map:wallTex,roughness:0.92,metalness:0,color:0xffffff});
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
    /* 壁灯：外观 14 对（灯具本体不发光，靠 emissive 表现「亮/灭」）
       【光池方案】光源不再一盏一盏实点（28 盏 PointLight 超移动端 GPU 预算），
       改为 4 盏「滑动主灯」跟随相机，只照亮相机附近的一段走廊。
       灯的「点亮节奏」由灯具的 emissiveIntensity 表现（零光源开销）。 */
    this.lamps=[];
    const shadeGeo=new THREE.CylinderGeometry(0.075,0.115,0.14,16,1,true);  // 灯罩（开口朝下）
    const shadeMat=new THREE.MeshStandardMaterial({
      color:0xffe8c0,emissive:0xffb865,emissiveIntensity:1.8,roughness:0.35,
      side:THREE.DoubleSide
    });
    const armGeo=new THREE.BoxGeometry(0.02,0.02,0.16);   // 弯臂
    const armMat=new THREE.MeshStandardMaterial({color:0x8a6230,roughness:0.3,metalness:0.6});
    const baseGeo=new THREE.CylinderGeometry(0.045,0.055,0.03,12);
    this.lampZ=[];                     // 每盏灯的 z（用于点亮判定）
    /* 底座与弯臂：28 套完全相同的静态几何/材质，
       用 InstancedMesh 合成 2 次 draw call（原本 56 次）。 */
    const baseInst=new THREE.InstancedMesh(baseGeo,armMat,28);
    const armInst=new THREE.InstancedMesh(armGeo,armMat,28);
    baseInst.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    armInst.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const _m4=new THREE.Matrix4(), _q=new THREE.Quaternion(), _s=new THREE.Vector3(1,1,1), _p=new THREE.Vector3();
    let instIdx=0;
    for(let i=0;i<14;i++){         // 14 对，覆盖走廊 25%→92%（黑区尽头开始）
      // 起始位置 0.12（原来 0.25）：入口黑暗区缩短，
      // 否则开场 1~2 秒画面全黑，用户会以为卡住
      const z=-(0.12+i*(0.80/13))*this.LEN;
      const dim=1;
      const pair=[-1,1];
      for(const side of pair){
        const x=side*(this.W/2-0.05);
        const y=2.18;
        // 底座（贴墙）→ 实例
        _q.setFromAxisAngle(new THREE.Vector3(0,0,1),Math.PI/2);
        _p.set(x-side*0.02,y,z);
        _m4.compose(_p,_q,_s);
        baseInst.setMatrixAt(instIdx,_m4);
        // 弯臂（伸向走廊内侧）→ 实例
        _q.identity();
        _p.set(x-side*0.07,y,z);
        _m4.compose(_p,_q,_s);
        armInst.setMatrixAt(instIdx,_m4);
        instIdx++;
        // 灯罩（在臂端）
        const shade=new THREE.Mesh(shadeGeo,shadeMat.clone());
        shade.material.emissiveIntensity=1.35*dim;
        shade.position.set(x-side*0.16,y-0.02,z);
        this.scene.add(shade);
        // 只有灯具本体，无独立光源（光源由滑动主灯承担）
        this.lamps.push({lamp:shade,pt:null,flicker:Math.random()*10,dim,z});
        this.lampZ.push(z);
      }
    }
    /* 壁灯实际位置（成对分组，按 z 从近到远排序）：
       光池的 PointLight 必须钉在这些真实坐标上 ——
       按「相对相机固定偏移」放置会让光晕跟着摄像头游动。 */
    this.wallPairs=[];
    {
      const byZ=new Map();
      for(const L of this.lamps){
        const p=L.lamp.position;
        if(!byZ.has(L.z)) byZ.set(L.z,[]);
        byZ.get(L.z).push({x:p.x,y:p.y-0.14,z:p.z});
      }
      for(const [z,arr] of [...byZ.entries()].sort((a,b)=>b[0]-a[0])){
        // 记住这一对灯的引用，运行时把 lit/flick 写回来
        const lampsHere=this.lamps.filter(L=>L.z===z);
        this.wallPairs.push({z,left:arr[0],right:arr[1]||arr[0],
          lamps:lampsHere});
      }
    }
    baseInst.count=instIdx; armInst.count=instIdx;
    baseInst.instanceMatrix.needsUpdate=true;
    armInst.instanceMatrix.needsUpdate=true;
    baseInst.frustumCulled=false; armInst.frustumCulled=false;
    this.scene.add(baseInst); this.scene.add(armInst);

    /* ----- 滑动主灯（光池）：4 盏，跟随相机，只照亮近处走廊 ----- */
    this.pool=[];
    for(let i=0;i<4;i++){
      const pt=new THREE.PointLight(0xffb060,0,14,1.35);
      pt.position.set(0,2.0,0);
      this.scene.add(pt);
      this.pool.push(pt);
    }
    /* 走廊主光：一盏跟随相机的平行光（无衰减，照亮前方地面与墙壁，
       避免物理单位下 PointLight 衰减过快导致全黑） */
    this.keyLight=new THREE.DirectionalLight(0xffc890,0.85);
    this.keyLight.position.set(0,4,0);
    this.keyLight.target.position.set(0,0,0);
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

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

    /* ----- 射灯（主光）：颜色随奖品等级切换（setPrizeColor） ----- */
    this.spot=new THREE.SpotLight(0xffdf9e,0,22,Math.PI/6.2,0.75,0.9);
    this.spot.castShadow=true;
    this.spot.shadow.mapSize.set(512,512);   // 1024→512：阴影贴图只有射灯一个源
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

    /* 环境微光（动态：黑暗区近零，随行进无极恢复） */
    this.ambLight=new THREE.AmbientLight(0x2a1c10,0.05);
    this.scene.add(this.ambLight);

    /* 相机初始：走廊入口（低视角平视） */
    this.camera.position.set(0,1.55,0);
    this.camera.lookAt(0,1.3,-8);
    this.camStart=this.camera.position.clone();
    // 中段高点：减速段开始处（3/5）开始上摇
    this.camRise=new THREE.Vector3(0,2.4,-79);          // ≈2/3 等距
    /* 终点：证书正上方正俯视。
       距离必须够远 —— 竖屏 aspect≈0.46，相机高 2.05 时水平视野只有 0.50，
       而证书宽 0.78 → 占画面 157%，左右各裁掉约 28%。
       y=2.9 时距离 1.82，水平视野 0.93 → 证书占 84%，四周留出走廊边框。 */
    this.camEnd=new THREE.Vector3(0,2.9,-this.LEN+3.35);
    // 位置样条（4 控制点：入口→黑暗区直线→减速上摇→正俯视）
    this._camSpline=new THREE.CatmullRomCurve3([
      this.camStart.clone(),
      new THREE.Vector3(0,1.62,-40),            // ≈1/3 等距
      this.camRise.clone(),
      this.camEnd.clone()
    ],false,'catmullrom',0.5);
  }

  _wood(){
    const c=document.createElement('canvas');c.width=512;c.height=512;
    const x=c.getContext('2d');
    // 反照率要够高（物理光照下 #4a2f18 × 低光 = 纯黑），
    // 但也不能过亮 —— 过亮会变成「灯通明的酒店走廊」，失去暗纹走廊的氛围。
    // 现在照明由光池承担，材质可以回调到中间值。
    x.fillStyle='#6f4726';x.fillRect(0,0,512,512);
    for(let i=0;i<8;i++){        // 横向板条（沿走廊方向）
      const py=i*64,shade=0.86+((i*53)%9)/60;
      x.fillStyle=`rgb(${111*shade|0},${71*shade|0},${38*shade|0})`;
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
  /* 墙纸：暗纹大马士革风（菱形 + 暗点），必须比底色暗才看得见 */
  _wallpaper(){
    const c=document.createElement('canvas');c.width=256;c.height=256;
    const x=c.getContext('2d');
    x.fillStyle='#7d6650';x.fillRect(0,0,256,256);
    // 暗纹大马士革风菱形花纹 —— 比底色暗，才看得见
    x.strokeStyle='rgba(40,28,18,0.55)';x.lineWidth=1.5;
    for(let gy=0;gy<4;gy++)for(let gx=0;gx<4;gx++){
      const cx=gx*64+32,cy=gy*64+32;
      x.beginPath();
      x.moveTo(cx,cy-22);x.quadraticCurveTo(cx+16,cy,cx,cy+22);
      x.quadraticCurveTo(cx-16,cy,cx,cy-22);x.stroke();
      x.beginPath();x.arc(cx,cy,5,0,Math.PI*2);x.stroke();
    }
    // 竖细条纹
    x.fillStyle='rgba(0,0,0,0.16)';
    for(let i=0;i<8;i++) x.fillRect(i*32,0,10,256);
    const t=new THREE.CanvasTexture(c);
    t.colorSpace=THREE.SRGBColorSpace;
    return t;
  }

  /* 天花板：平板方格 */
  _ceiling(){
    const c=document.createElement('canvas');c.width=128;c.height=128;
    const x=c.getContext('2d');
    x.fillStyle='#6b6259';x.fillRect(0,0,128,128);
    x.strokeStyle='rgba(0,0,0,0.3)';
    for(let i=0;i<4;i++) x.strokeRect(i*32+1,1,30,126);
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
    this._frontMat=frontMat;
    body.material=frontMat;
    return g;
  }
  /* 正式证书版面（无 emoji、无口语化文案）：
     英文小字抬头 + 中文主标题 + 兹授予 + 奖品名 + 颁发信息 + 落款印
     惩罚项的版面转为「罚单」样式（冷调 + 编号 + 处罚措辞）。 */
  _drawCert(){
    const x=this.certCanvas.getContext('2d');
    const W=512,H=360;
    const penalty=this.certTier==='penalty';
    const g=x.createLinearGradient(0,0,W,H);
    if(penalty){ g.addColorStop(0,'#f2f0ee');g.addColorStop(1,'#dcd8d4'); }
    else { g.addColorStop(0,'#fdfaf2');g.addColorStop(1,'#f0e7d0'); }
    x.fillStyle=g;x.fillRect(0,0,W,H);

    if(penalty){
      /* 罚单：冷灰底 + 深红框 + 编号 + 处罚措辞 */
      x.strokeStyle='#8c1a1a';x.lineWidth=5;x.strokeRect(20,20,W-40,H-40);
      x.strokeStyle='rgba(140,26,26,0.4)';x.lineWidth=2;x.strokeRect(32,32,W-64,H-64);
      x.textAlign='center';
      x.fillStyle='#8c1a1a';
      x.font='600 20px "Noto Sans SC",serif';
      x.fillText('P E N A L T Y   N O T I C E',W/2,72);
      x.fillStyle='#3a3a3a';
      x.font='700 46px "Noto Sans SC",serif';
      x.fillText('罚  单',W/2,132);
      x.font='600 22px "Noto Sans SC",serif';
      x.fillStyle='#5a5a5a';
      x.fillText('兹证明持卡人违反活动规则，应予处罚如下：',W/2,178);
      x.font='700 52px "Noto Sans SC",serif';
      x.fillStyle='#8c1a1a';
      x.fillText(this.prizeName||'',W/2,240);
      x.strokeStyle='rgba(140,26,26,0.55)';x.lineWidth=3;
      x.beginPath();x.moveTo(W/2-140,262);x.lineTo(W/2+140,262);x.stroke();
      x.font='20px "Noto Sans SC",serif';
      x.fillStyle='#6a6a6a';
      x.fillText('本罚单由活动组委会签发，请即刻履行',W/2,296);
      x.font='17px "Noto Sans SC",serif';
      x.fillStyle='#8a8a8a';
      x.fillText(`编号 ${this.certNo||'—'}    ${this.certDate||''}`,W/2,326);
    }else{
      x.strokeStyle='#b08d48';x.lineWidth=5;x.strokeRect(22,22,W-44,H-44);
      x.strokeStyle='rgba(176,141,72,0.45)';x.lineWidth=2;x.strokeRect(36,36,W-72,H-72);
      x.textAlign='center';
      // 英文小字抬头
      x.fillStyle='#a08050';
      x.font='600 15px Georgia,"Times New Roman",serif';
      x.fillText('C E R T I F I C A T E   O F   A W A R D',W/2,68);
      x.fillStyle='#5a4628';
      x.font='700 44px "Noto Sans SC",serif';
      x.fillText('获 奖 证 书',W/2,124);
      // 分隔线
      x.strokeStyle='rgba(176,141,72,0.5)';x.lineWidth=1.5;
      x.beginPath();x.moveTo(W/2-110,146);x.lineTo(W/2+110,146);x.stroke();
      x.font='22px "Noto Sans SC",serif';
      x.fillStyle='#6a5a40';
      x.fillText('兹授予',W/2,182);
      x.font='700 58px "Noto Sans SC",serif';
      x.fillStyle='#8c1a1a';
      x.fillText(this.prizeName||'',W/2,238);
      x.font='19px "Noto Sans SC",serif';
      x.fillStyle='#7a6a50';
      x.fillText('在本次活动中表现优异，特发此证以资鼓励',W/2,278);
      x.font='16px "Noto Sans SC",serif';
      x.fillStyle='#a08a60';
      x.fillText(`编号 ${this.certNo||'—'}`,W/2,314);
      // 落款印（圆形印章）
      x.save();
      x.globalAlpha=0.75;
      x.strokeStyle='#b03a2e';x.lineWidth=3;
      x.beginPath();x.arc(W-96,306,30,0,Math.PI*2);x.stroke();
      x.fillStyle='#b03a2e';
      x.font='700 13px "Noto Sans SC",serif';
      x.textAlign='center';
      x.fillText('组委会',W-96,302);
      x.font='11px "Noto Sans SC",serif';
      x.fillText('专用章',W-96,318);
      x.restore();
    }
    if(this.certTex) this.certTex.needsUpdate=true;
  }

  /* tier → 灯光配色（三档）
     normal  : 暖金   —— 普通奖
     premium : 品红   —— 大额奖
     penalty : 血赤   —— 惩罚奖（冷调压抑 + 强烈红光）
     壁灯（shade 的 emissive）也随 tier 变色，让整个走廊的氛围跟着结果走。 */
  setPrize(name,emoji,tier){
    this.prizeName=name;this.prizeEmoji=emoji;
    this.certTier=tier||'normal';
    // 证书编号与日期（正式感）
    const d=new Date();
    const pad=n=>String(n).padStart(2,'0');
    this.certNo=`${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${String(Math.floor(Math.random()*9000)+1000)}`;
    this.certDate=`${d.getFullYear()} 年 ${d.getMonth()+1} 月 ${d.getDate()} 日`;
    this._drawCert();
    this.certTex.needsUpdate=true;

    const P={
      normal :{emissive:0x2a2418,ei:0.5, spot:0xffdf9e,base:0xff9a50,glow:0xffc070,lamp:0xffb865,lampEI:1.35},
      premium:{emissive:0x3a1020,ei:0.65,spot:0xE91E63,base:0xC2185B,glow:0xAD1457,lamp:0xff5a9e,lampEI:1.7},
      penalty:{emissive:0x2a0a0a,ei:0.8, spot:0xd32029,base:0x8b0000,glow:0xb00000,lamp:0xff2a1a,lampEI:2.0}
    };
    const P2=P[this.certTier]||P.normal;
    if(this._frontMat){
      this._frontMat.emissive.set(P2.emissive);
      this._frontMat.emissiveIntensity=P2.ei;
    }
    this.spot.color.set(P2.spot);
    this.baseLight.color.set(P2.base);
    this.endGlow.color.set(P2.glow);
    // 壁灯罩色随 tier（每盏灯有独立材质克隆，逐个设置）
    this.lampColor=P2.lamp;
    this.lampEmissiveBase=P2.lampEI;
    for(const L of this.lamps){
      L.lamp.material.color.set(P2.lamp);
      L.lamp.material.emissive.set(P2.lamp);
    }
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
    this._settleT=undefined;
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

  /* 速度剖面：起步极慢（≈1秒一盏灯，K=0.75 指数缓起）→ 前 3/5 持续加速
     → 后 2/5 线性减速。速度峰值控制在均匀位移的 2.2 倍内（避免结尾瞬移感） */
  _buildSpeedTable(){
    const N=600;
    const VMAX=2.2;                     // 峰值速度/平均速度 比（抑制结尾冲刺感）
    // 分段速度设计：
    //  t∈[0,0.05] 极慢（1秒一盏灯）
    //  t∈[0.05,0.6] 指数加速到 VMAX
    //  t∈[0.6,1.0] 线性减速到 0.35VMAX（不是 0——末段仍需滑行到台前）
    this._speedTable=[];
    for(let i=0;i<=N;i++){
      const t=i/N;
      let v;
      if(t<0.05){
        // 极慢起步：v 从 0.18 升到 0.5（平均速度=1）
        v=0.18+(t/0.05)*0.32;
      }else if(t<0.6){
        // 指数加速：0.5 → VMAX
        const u=(t-0.05)/0.55;
        v=0.5+(VMAX-0.5)*(1-Math.pow(1-u,2.2));   // 末端斜率→0，C1 对接减速段
      }else{
        // 线性减速：VMAX → 0.35
        const u=(t-0.6)/0.4;
        v=VMAX-(VMAX-0.35)*u;
      }
      this._speedTable.push(v);
    }
    // 积分归一化
    this._posTable=[0];
    let acc=0;
    for(let i=1;i<=N;i++){
      acc+=(this._speedTable[i-1]+this._speedTable[i])/2/N;
      this._posTable.push(acc);
    }
    const total=this._posTable[N];
    this._posTable=this._posTable.map(p=>p/total);
    // 速度表也归一化（峰值=VMAX 保持相对关系）
    const vTotal=total*N;   // 平均速度=1
    // 不再缩放 speedTable（保留真实比例），位移归一即可
  }
  _trapezoidPos(t){
    if(!this._posTable) this._buildSpeedTable();
    const N=this._posTable.length-1;
    const idx=Math.min(Math.floor(t*N),N-1);
    const u=t*N-idx;
    return this._posTable[idx]+(this._posTable[idx+1]-this._posTable[idx])*u;
  }
  /* 当前归一化速度（供音乐节奏联动） */
  _currentSpeed(t){
    if(!this._speedTable) this._buildSpeedTable();
    const N=this._speedTable.length-1;
    const idx=Math.min(Math.floor(t*N),N-1);
    const u=t*N-idx;
    return this._speedTable[idx]+(this._speedTable[idx+1]-this._speedTable[idx])*u;
  }

  _loop(){
    requestAnimationFrame(this._loop);
    if(!this.running) return;
    const dt=Math.min(this.clock.getDelta(),0.05);
    const t=this.clock.elapsedTime;

    /* 壁灯逐盏点亮：灯亮速度=移动速度×2；点亮前走廊全黑 */
    // 相机当前所在深度（0=入口，1=尽头）
    const camDepth=Math.min(Math.max(-this.camera.position.z/this.LEN,0),1);
    /* 灯头 = 相机曲线深度 + 超前偏移（超前量随 walkT 收窄）
       灯亮速度恒等于相机速度（曲线）+恒定空间超前 → 相对移动永远线性、无瞬移 */
    const camD=Math.min(Math.max(camDepth,0),1);
    // 超前量收窄：0.35 → 0.22。原来的 0.35 让前方 42 单位全灭，
    // 而滑动主灯只照 14 单位 → 中间出现「无光真空带」（用户看到全黑）
    const ahead=0.30-0.18*Math.min(this.walkT/0.85,1);   // 0.30 → 0.12
    const head=Math.min(camD+ahead,1.0);
    let anyLit=0;
    for(const L of this.lamps){
      const lampDepth=Math.min(Math.max(-L.z/this.LEN,0),1);
      // 渐亮带：灯头经过后 0.07 深度内无极渐亮
      const d=head-lampDepth;
      const lit=Math.min(Math.max(d/0.10,0),1);
      anyLit=Math.max(anyLit,lit);
      const f=0.88+0.12*Math.sin(t*7+L.flicker)+0.05*Math.sin(t*23+L.flicker*2);
      // 光池方案：灯具本体用 emissive 表现亮/灭（零光源开销）
      L.lamp.material.emissiveIntensity=(this.lampEmissiveBase||1.35)*L.dim*f*lit;
      L.lit=lit; L.flick=f;          // 供光池同步（灯罩亮 → 光晕也亮）
    }
    // 环境光跟随已点亮范围
    // 下限不能太低：0.05 时走廊前段近乎全黑，用户会以为「卡住/黑屏」。
    // 0.14 足以让墙线可见，又不破坏「黑暗中走向尽头」的悬念。
    this.ambLight.intensity=0.22+0.30*anyLit;
    // 惩罚档：环境光偏冷赤 → 整个走廊笼罩在血色里
    if(this.certTier==='penalty'){
      this.ambLight.color.set(0x3a1414);
      this.ambLight.intensity*=0.85;
    }else{
      this.ambLight.color.set(0x2a1c10);
    }
    // 把点亮状态回写给光池（灯罩亮 → 对应光晕也亮）
    if(this.wallPairs){
      for(const pair of this.wallPairs){
        const L=pair.lamps&&pair.lamps[0];
        pair.lit=L?L.lit:0;
        pair.flick=L?L.flick:1;
      }
    }

    /* 光池：4 盏滑动主灯跟随相机，只照亮近处（替代 28 盏独立 PointLight）
       布置：相机前方 4/10/16/22 单位处各一盏，交替左右，靠墙照射 */
    if(this.pool){
      const camZ=this.camera.position.z;
      const backZ=-this.LEN+2.4;
      /* 滑动窗口：池灯绑定到「相机前方最近的若干盏真实壁灯」。
         关键 —— 光源必须落在灯的实际坐标上。
         之前按「相对相机固定偏移」放置（camZ-4-i*6），
         光晕会随相机游动，看起来像灯在滑动而不是灯固定不动。 */
      if(this.wallPairs&&this.wallPairs.length){
        // wallPairs 已按 z 从近到远排序；找相机前方第一盏
        let base=0;
        while(base<this.wallPairs.length && this.wallPairs[base].z>camZ) base++;
        /* 窗口钳制：相机接近尽头时 base+i 会越界 →
           池灯全部 intensity=0 → 尽头附近反而没有壁灯光。
           让窗口整体前移，始终有 4 盏在范围内。 */
        const maxBase=Math.max(0,this.wallPairs.length-this.pool.length);
        if(base>maxBase) base=maxBase;
        for(let i=0;i<this.pool.length;i++){
          const p=this.pool[i];
          const pair=this.wallPairs[base+i];
          if(!pair){ p.intensity=0; continue; }
          // 交替取左/右，让两侧墙面都被照到
          const src=(i%2===0)?pair.left:pair.right;
          /* 强度跟随该壁灯的点亮状态（lit）与焰火抖动（flick）——
             否则会出现「灯罩还是暗的，墙上却有光晕」的割裂感。 */
          const litSrc=pair.lit!==undefined?pair.lit:1;
          const flickSrc=pair.flick!==undefined?pair.flick:1;
          let inten=11*litSrc*flickSrc;
          if(src.z<backZ){
            const over=backZ-src.z;
            inten*=Math.max(0,1-over/6);   // 越过尽头墙则淡出
          }
          // 平滑移动：槽位换绑到另一盏灯时不瞬移
          if(!p.userData) p.userData={};
          const ud=p.userData;
          if(ud.tx===undefined){ ud.tx=src.x; ud.ty=src.y; ud.tz=src.z; }
          const k=Math.min(1,dt*6);
          ud.tx+=(src.x-ud.tx)*k; ud.ty+=(src.y-ud.ty)*k; ud.tz+=(src.z-ud.tz)*k;
          p.position.set(ud.tx,ud.ty,ud.tz);
          p.intensity=inten;
        }
      }
      /* 主光（平行光）必须**跟随相机** ——
         之前只在构建时设了一次位置，一直停在 (0,4,0) 走廊入口，
         导致整条走廊被均匀照亮、失去方向感。
         现在跟随相机前方，且越接近尽头越弱（焦点自然前移到射灯/证书）。 */
      if(this.keyLight){
        this.keyLight.position.set(0,3.6,camZ+1);
        this.keyLight.target.position.set(0,0.6,Math.max(camZ-9,backZ));
        this.keyLight.target.updateMatrixWorld();
        const near=Math.min(Math.max(-camZ/this.LEN,0),1);
        this.keyLight.intensity=1.15*(1-0.45*near);   // 平行光无衰减，是保证前方可见的底线
        // 惩罚档：主光转冷赤且更暗（压抑感）
        if(this.certTier==='penalty'){
          this.keyLight.color.set(0xff6a5a);
          this.keyLight.intensity*=0.72;
        }else{
          this.keyLight.color.set(0xffc890);
        }
      }
      /* 尽头引导光：随相机接近逐渐增强 ——
         黑暗的走廊尽头始终有一团暖光作为「目标」，
         用户不会觉得走到一半没路了。 */
      if(this.endGlow){
        const near=Math.min(Math.max(-camZ/this.LEN,0),1);
        const e=Math.max(0,(near-0.28)/0.72);      // 后 72% 路程开始渐强
        this.endGlow.intensity=1.6+7.5*e*e;         // 二次缓入，接近时猛亮
        this.endGlow.distance=8+10*e;
      }
    }

    /* 走廊穿行：样条轨迹（位置连续 C1）+ 视线样条（无跳变） */
    if(this.walking&&!this.walkDone){
      this.walkT=Math.min(this.walkT+dt/5.5,1);
      const p=this._trapezoidPos(this.walkT);
      // 位置样条：入口→中段高点→终点的 Catmull-Rom（自动平滑，无折角）
      const pos=this._camSpline.getPointAt(p);   // 弧长均匀：空间速度=设计速度
      if(this.onSpeed) this.onSpeed(this._currentSpeed(this.walkT));  // 速度→音乐节奏
      // 轻微手持感（极小幅度晃动，随行进速度衰减）
      const sway=Math.sin(t*2.1)*0.012*(1-p*0.5);
      this.camera.position.set(pos.x,pos.y+sway,pos.z);
      // 视线独立推进：前 70% 直视走廊深处固定锚点，后 30% smoothstep 拉到证书（无急坠）
      const lookP=THREE.MathUtils.clamp((this.walkT-0.7)/0.3,0,1);
      const lookPv=lookP*lookP*(3-2*lookP);
      const lookA=new THREE.Vector3(0,1.35,-(this.LEN-2));      // 远处锚点
      const lookB=new THREE.Vector3(0,1.07,-(this.LEN-2.8));    // 证书
      const look=lookA.clone().lerp(lookB,lookPv);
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
      this.spot.intensity=150*e;                      // 峰值 130→150，冲击更强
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
        // 走一段回落缓冲（150ms）再降到稳态 —— 从 150 直接掉到 26
        // 视觉上像「闪了一下然后灯坏了」
        this._settleT=0;
      }
    }


    /* 射灯回落缓冲：从峰值平滑落到稳态（150ms） */
    if(this.spotDone&&this._settleT!==undefined&&this._settleT<1){
      this._settleT=Math.min(this._settleT+dt/0.15,1);
      const q=1-Math.pow(1-this._settleT,2);
      this.spot.intensity=150+(26-150)*q;
      this.spot.penumbra=0.75+0.17*q;
      if(this._settleT>=1){ this.spot.intensity=26; this.spot.penumbra=0.92; }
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
