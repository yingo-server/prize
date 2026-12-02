/* 红包雨 3D 场景（Three.js）：自绘红包模型，与走廊共用渲染语言
   列流动（奇↓偶↑）+ 透视深度 + 点击拾取 + dolly-in 聚焦 */
import * as THREE from '../three.module.js';

class RainScene3D{
  constructor(canvas){
    this.canvas=canvas;
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true});
    // 像素比上限 1.5：DPR 2 时缓冲 750x1624，是 DPR 1.5 的 1.78 倍像素量。
    // 移动端 GPU 填充率是首要瓶颈，1.5 在观感上几乎无损。
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
    this.renderer.setSize(innerWidth,innerHeight);
    // 红包雨**不开阴影**：红包悬浮在空中，没有承接面 → 阴影不可见，
    // 但 shadowMap 会给每个受光物体多加一次深度渲染 pass（纯浪费）。
    this.renderer.shadowMap.enabled=false;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.05;
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;

    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color(0x140d06);
    // 雾 near 7→9：远层（z=-7）原本正好卡在雾的起点，完全看不见
    this.scene.fog=new THREE.Fog(0x140d06,9,28);

    this.camera=new THREE.PerspectiveCamera(55,innerWidth/innerHeight,0.1,60);
    this.camera.position.set(0,0,7);

    /* 灯光语言与走廊一致：暖色主光 + 环境微光 */
    this.scene.add(new THREE.AmbientLight(0x3a2410,0.7));
    const key=new THREE.DirectionalLight(0xffd9a0,1.6);
    key.position.set(2,6,8);
    this.scene.add(key);
    const fill=new THREE.PointLight(0xff8850,0.8,20,2);
    fill.position.set(-4,-2,5);
    this.scene.add(fill);

    /* 红包几何+材质（程序化纹理，与走廊信封同色系） */
    /* 红包几何：BoxGeometry 默认 6 个材质组（每面一组），
       20 个红包 × 6 组 = 120 次 draw call —— 移动端是实打实的开销。
       折中：只分 2 组（正面 / 其余五面）→ 20 个红包 = 40 次 draw call。
       比 120 少 2/3，又保住正面纹理与侧面的纯色质感。 */
    /* BoxGeometry 共 36 个索引（6 面 × 2 三角形 × 3 顶点），
       面顺序：+X(0-5) -X(6-11) +Y(12-17) -Y(18-23) +Z(24-29) -Z(30-35)。
       正面(+Z)=索引 24..29 → 材质1（带纹理）；其余五面 → 材质0（纯色）。
       两组必须覆盖全部 36 个索引，否则部分面不会被渲染。
       结果：20 个红包 × 2 组 = 40 次 draw call（原来 120 次）。 */
    this.envGeo=new THREE.BoxGeometry(0.9,1.26,0.07);
    this.envGeo.clearGroups();
    this.envGeo.addGroup(0,24,0);         // +X(0-5) -X(6-11) +Y(12-17) -Y(18-23)
    this.envGeo.addGroup(24,6,1);         // +Z(24-29) 正面，带纹理
    this.envGeo.addGroup(30,6,0);         // -Z(30-35) 背面，纯色
    this.envMats=this._envMaterials();
    // 所有红包共享细节几何体/材质；只新增实例变换，不重复分配 GPU 资源。
    const flapShape=new THREE.Shape();
    flapShape.moveTo(-0.445,0.625);
    flapShape.lineTo(0.445,0.625);
    flapShape.quadraticCurveTo(0.18,0.28,0,0.15);
    flapShape.quadraticCurveTo(-0.18,0.28,-0.445,0.625);
    this.flapGeo=new THREE.ShapeGeometry(flapShape,8);
    this.flapMat=new THREE.MeshStandardMaterial({
      color:0xb8211b,roughness:0.48,metalness:0.12,side:THREE.DoubleSide
    });
    this.sealGeo=new THREE.CylinderGeometry(0.135,0.135,0.018,32);
    this.sealGeo.rotateX(Math.PI/2);
    this.sealMat=new THREE.MeshStandardMaterial({
      color:0xe8b84d,roughness:0.3,metalness:0.72,
      emissive:0x6b3105,emissiveIntensity:0.12
    });
    // 立体细节按类型实例化：无论 20/40 个红包，都只占 2 次 draw call。
    this.flapInst=new THREE.InstancedMesh(this.flapGeo,this.flapMat,40);
    this.sealInst=new THREE.InstancedMesh(this.sealGeo,this.sealMat,40);
    this.flapInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sealInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flapInst.frustumCulled=false;this.sealInst.frustumCulled=false;
    this.flapInst.renderOrder=998;this.sealInst.renderOrder=999;
    this.scene.add(this.flapInst,this.sealInst);
    this._detailMatrix=new THREE.Matrix4();
    this._flapLocal=new THREE.Matrix4().makeRotationX(-0.035);
    this._flapLocal.setPosition(0,0,0.037);
    this._sealLocal=new THREE.Matrix4().makeTranslation(0,0.37,0.052);
    this.items=[];
    this.switchCount=0;
    this._buildRain();

    /* 拾取 */
    this.ray=new THREE.Raycaster();
    this.pointer=new THREE.Vector2();
    this.picked=null;            // 被选中的红包
    this.focusT=0;               // dolly-in 进度
    this.focusing=false;
    this.focusTargetPos=new THREE.Vector3(0,-0.1,4.7);

    this.clock=new THREE.Clock();
    this.running=false;
    this._raf=0;
    this._loop=this._loop.bind(this);
    // 注意：resize 监听只在 rain.js 装配层注册一次。
    // 场景内再注册一次会导致每次 resize 都重建两遍红包雨（掉帧 + 布局闪跳）。
  }

  /* 红包正面纹理：与走廊信封同语言（红底、金封口、福章、噪点） */
  _envMaterials(){
    const c=document.createElement('canvas');
    c.width=256;c.height=360;
    const x=c.getContext('2d');
    const g=x.createLinearGradient(0,0,256,360);
    g.addColorStop(0,'#f25548');g.addColorStop(0.45,'#d6302a');g.addColorStop(1,'#9e1713');
    x.fillStyle=g;x.fillRect(0,0,256,360);
    // 细纸纤维与边缘烫金：近看有纸张层次，远看保留清晰轮廓。
    for(let i=0;i<360;i+=3){x.fillStyle='rgba(0,0,0,0.025)';x.fillRect(0,i,256,1);}
    const edge=x.createLinearGradient(0,0,256,0);
    edge.addColorStop(0,'#ffe4a0');edge.addColorStop(0.5,'#b77a24');edge.addColorStop(1,'#ffe4a0');
    x.strokeStyle=edge;x.lineWidth=4;x.strokeRect(7,7,242,346);
    x.strokeStyle='rgba(255,225,150,0.42)';x.lineWidth=1;x.strokeRect(13,13,230,334);
    // 封口三角
    x.beginPath();x.moveTo(0,0);x.lineTo(256,0);x.lineTo(128,120);x.closePath();
    const fg=x.createLinearGradient(0,0,0,120);
    fg.addColorStop(0,'#ee4a3c');fg.addColorStop(1,'#a81812');
    x.fillStyle=fg;x.fill();
    x.strokeStyle='rgba(255,210,140,0.5)';x.lineWidth=3;x.stroke();
    // 福章（正圆，同走廊火漆语言但金色）
    x.beginPath();x.arc(128,118,34,0,Math.PI*2);
    const cg=x.createRadialGradient(116,106,4,128,118,34);
    cg.addColorStop(0,'#ffef9e');cg.addColorStop(0.35,'#ffd75e');cg.addColorStop(0.7,'#e0a92e');cg.addColorStop(1,'#b07d10');
    x.fillStyle=cg;x.fill();
    x.strokeStyle='rgba(140,80,0,0.6)';x.lineWidth=2;x.stroke();
    x.fillStyle='#7a1220';x.font='700 40px serif';x.textAlign='center';x.textBaseline='middle';
    x.fillText('福',128,120);
    // 底部传统回纹与竖排祝语，避免大面纯红显空。
    x.strokeStyle='rgba(255,210,115,0.62)';x.lineWidth=2;
    x.beginPath();x.moveTo(30,307);x.lineTo(226,307);x.stroke();
    for(let i=0;i<7;i++){
      const bx=43+i*28;
      x.strokeRect(bx,318,15,15);
      x.strokeRect(bx+4,322,7,7);
    }
    x.fillStyle='rgba(255,225,155,0.9)';
    x.font='600 17px "Noto Serif SC",serif';
    x.fillText('恭 喜 发 财',128,277);
    // 噪点
    for(let i=0;i<500;i++){
      x.fillStyle=`rgba(0,0,0,${Math.random()*0.06})`;
      x.fillRect(Math.random()*256,Math.random()*360,2,2);
    }
    const tex=new THREE.CanvasTexture(c);
    tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
    // 两个材质：正面（带纹理）/ 侧面（纯色深红）
    const front=new THREE.MeshStandardMaterial({map:tex,roughness:0.52,metalness:0.14});
    const side=new THREE.MeshStandardMaterial({color:0x8e1612,roughness:0.72,metalness:0.05});
    return [side,front];
  }

  /* 列布局红包，奇数列向下偶数列向上，三层纵深 */
  _buildRain(){
    while(this.items.length){ const m=this.items.pop(); this.scene.remove(m); }
    // 列数：竖屏 375px 原来只有 3 列 × 4 = 12 个，且 62% 在主层，
    // 加上雾（near 7）吃掉远层 → 首屏肉眼只见 6~7 个。
    // 竖屏至少要 4~5 列 × 5 个 = 20~25 个才有「雨」的感觉。
    const n=innerWidth<400?4:innerWidth<600?5:innerWidth<900?6:8;
    const zMain=1.5;
    const d=this.camera.position.z-zMain;
    const worldW=2*Math.tan(this.camera.fov*Math.PI/360)*d*this.camera.aspect;
    const worldH=2*Math.tan(this.camera.fov*Math.PI/360)*d;
    const colW=worldW/n;
    // 列相位偏移的随机幅度（span 的 12%）
    const spanOffsetRandom=()=>worldH*1.75*0.12*Math.random();
    for(let c=0;c<n;c++){
      const dir=c%2===0?1:-1;
      const count=5;
      // 每列独立的 y 相位偏移：列与列不对齐 → 消除「整齐排队」的栅格感，
      // 这是「不像雨、像散落摆放」的主因
      const colPhase=(c/n)*spanOffsetRandom();
      for(let k=0;k<count;k++){
        const m=new THREE.Mesh(this.envGeo,this.envMats);
        // 封舌与金封由共享 InstancedMesh 根据主体矩阵绘制。
        const layer=Math.random();
        const s=(layer<0.62?0.72:0.56)+Math.random()*0.14;
        m.scale.setScalar(s);
        m.rotation.z=(Math.random()-0.5)*0.16;
        m.rotation.y=(Math.random()-0.5)*0.3;
        // x 抖动加大到 ±0.35 列宽：打破垂直对齐
        m.position.x=-worldW/2+colW*(c+0.5)+(Math.random()-0.5)*colW*0.7;
        m.position.z=layer<0.62?zMain:(layer<0.87?zMain-3.5:zMain-5.5);
        const span=worldH*1.75;
        // 列内 y 用 (0.25~0.75) 的抖动区间，避免同列等距
        let y=-span/2+((k+0.25+Math.random()*0.5)/count)*span+colPhase;
        if(dir<0) y=-y;
        // 环绕时保持 y 在 span 内
        y=((y+span/2)%span+span)%span-span/2;
        m.position.y=y;
        m.userData={dir,speed:1.5+Math.random()*0.9,span,baseRotZ:m.rotation.z,phase:Math.random()*6.28};
        this.scene.add(m);
        this.items.push(m);
      }
    }
    this.span=worldH*1.75;
    this.flapInst.count=this.sealInst.count=this.items.length;
    this._updateDetails();
  }

  _updateDetails(){
    for(let i=0;i<this.items.length;i++){
      const m=this.items[i];m.updateMatrix();
      this._detailMatrix.multiplyMatrices(m.matrix,this._flapLocal);
      this.flapInst.setMatrixAt(i,this._detailMatrix);
      this._detailMatrix.multiplyMatrices(m.matrix,this._sealLocal);
      this.sealInst.setMatrixAt(i,this._detailMatrix);
    }
    this.flapInst.instanceMatrix.needsUpdate=true;
    this.sealInst.instanceMatrix.needsUpdate=true;
  }

  /* 点击拾取：首次=选中；聚焦中再点其他红包=临时切换（旧红包回到雨中下落）
     返回 'new'（首次选中）| 'switch'（切换）| false（未命中） */
  pick(clientX,clientY){
    this.pointer.x=(clientX/innerWidth)*2-1;
    this.pointer.y=-(clientY/innerHeight)*2+1;
    this.ray.setFromCamera(this.pointer,this.camera);
    // 聚焦态：候选 = 全部未被「释放」的红包（含已选中的 —— 点它=确认撕开）
    // 注：不能按 mode==='falling' 过滤 —— 首次选中时其余红包都进入 falling，
    //     那样候选池为空，切换功能形同虚设。
    const candidates=this.focusing
      ?this.items.filter(m=>!m.userData.released)
      :this.items;
    // 封舌/金封是视觉子节点，不独立参与拾取；命中始终归属于红包主体。
    const hits=this.ray.intersectObjects(candidates,false);
    if(!hits.length) return false;
    /* 命中判定优先级：先看有没有命中「非 picked」的红包。
       聚焦后 picked 被 dolly-in 移到屏幕正中并放大 1.15 倍，
       射线几乎必然先命中它 —— 若直接取 hits[0]，
       用户想「切换到旁边那个红包」却总是被判成「点原红包=拆开」，
       切换功能形同虚设。
       故：只要这一射线还打到了别的红包，就优先视为切换目标；
           只有当射线只命中 picked（或别的红包都被遮挡）时才是「拆开」。 */
    /* 命中判定（屏幕空间）：
       聚焦后 picked 被 dolly-in 移到 z=4.7（比其它红包近得多），
       射线必然先命中它 —— 若直接取 hits[0]，
       用户点「旁边那个红包」永远会被判成「点原红包=拆开」，切换形同虚设。
       反过来，若一律优先其它红包，用户想点 picked 拆开又会失效。
       正确做法：按**屏幕位置**判断意图 ——
         点击落在 picked 的屏幕范围内 → 拆开
         否则 → 切换到该位置上的其它红包
       这与用户直觉一致：看着哪个红包就点哪个。 */
    const proj=v=>{const p=v.clone().project(this.camera);return {x:(p.x*0.5+0.5)*innerWidth,y:(-p.y*0.5+0.5)*innerHeight};};
    let obj=null;
    if(this.picked){
      const pp=proj(this.picked.position);
      // picked 的屏幕半径：投影其缩放后的包围盒半宽
      const halfW=this.picked.scale.x*0.45*(innerHeight/2)/
        (Math.tan(this.camera.fov*Math.PI/360)*Math.abs(this.picked.position.z-this.camera.position.z));
      const dx=clientX-pp.x, dy=clientY-pp.y;
      const inPicked=Math.sqrt(dx*dx+dy*dy)<=halfW;
      if(inPicked){
        obj=this.picked;                  // 点在选中红包上 = 确认拆开
      }else{
        // 否则找该屏幕位置上的其它红包（取射线命中里最远的未被 picked 遮挡者）
        const other=hits.find(h=>h.object!==this.picked);
        obj=other?other.object:(hits[0].object===this.picked?null:hits[0].object);
        if(!obj) return 'picked';        // 射线只打到 picked → 视为点它
      }
    }else{
      obj=hits[0].object;
    }
    if(!obj) return false;
    if(this.picked===obj) return 'picked';      // 点原红包=确认拆开
    const isSwitch=!!this.picked;
    if(isSwitch){
      // 旧红包释放：退出画面，不再可被切换回去
      this.picked.userData.mode='falling';
      this.picked.userData.released=true;
      this.picked.renderOrder=0;
    }else{
      // 首次选中：其余红包退到背景（继续流动但压暗压小，保持可见可点）
      for(const m of this.items){
        if(m===obj) continue;
        m.userData.mode='bg';
        if(m.userData.baseScale===undefined) m.userData.baseScale=m.scale.x;
      }
    }
    this.picked=obj;
    obj.userData.mode='picked';
    obj.userData.baseScale=obj.userData.baseScale||obj.scale.x;
    obj.userData.focusStartZ=obj.position.z;
    obj.renderOrder=999;                        // 新选中红包置顶渲染
    this.focusing=true;
    this.focusT=0;                              // 新红包重新 dolly-in
    this.switchCount=(this.switchCount||0)+(isSwitch?1:0);
    return isSwitch?'switch':'new';
  }

  /* dolly-in：选中红包从当前位置飞至相机前方居中放大，相机微推 */
  _updateFocus(dt){
    if(!this.focusing||!this.picked) return;
    this.focusT=Math.min(this.focusT+dt/0.6,1);
    const e=1-Math.pow(1-this.focusT,3);
    const target=this.focusTargetPos;
    this.picked.position.lerp(target,e);
    // z 早期脱离雨场（e*1.7 前置系数），避免穿越同层红包
    this.picked.position.z=THREE.MathUtils.lerp(
      this.picked.userData.focusStartZ!==undefined?this.picked.userData.focusStartZ:3,
      target.z,Math.min(1,e*1.7));
    const bs=this.picked.userData.baseScale||1;
    this.picked.scale.setScalar(bs*1.15);           // 相对自身基准放大
    this.picked.renderOrder=999;
    this.picked.rotation.z*=(1-e);
    this.picked.rotation.y*=(1-e*0.6);
    this.camera.position.z=7-e*0.7;
    this.camera.lookAt(0,-0.1,4.7);
  }

  _loop(){
    this._raf=0;
    if(!this.running) return;
    this._raf=requestAnimationFrame(this._loop);
    const dt=Math.min(this.clock.getDelta(),0.05);
    const t=this.clock.elapsedTime;

    for(const m of this.items){
      const u=m.userData;
      const mode=u.mode||'flow';
      if(mode==='flow'){
        // 未选中前：正常流动（深度分层视差）
        const depthFactor=1+(3-m.position.z)*0.06;
        m.position.y+=u.dir*u.speed*depthFactor*dt;
        if(u.dir>0&&m.position.y>u.span/2) m.position.y-=u.span;
        if(u.dir<0&&m.position.y<-u.span/2) m.position.y+=u.span;
        m.rotation.z=u.baseRotZ+Math.sin(m.position.y*0.8+t*1.4)*0.16;
        m.rotation.y=Math.sin(m.position.y*0.5+t*0.9)*0.38;
        m.rotation.x=Math.sin(t*0.7+u.phase)*0.10;
      }else if(mode==='bg'){
        // 聚焦背景态：继续流动但压暗压小，保持可见可点（供切换）
        const depthFactor=1+(3-m.position.z)*0.06;
        m.position.y+=u.dir*u.speed*0.5*depthFactor*dt;
        if(u.dir>0&&m.position.y>u.span/2) m.position.y-=u.span;
        if(u.dir<0&&m.position.y<-u.span/2) m.position.y+=u.span;
        m.rotation.z=u.baseRotZ+Math.sin(m.position.y*0.8+t*1.4)*0.16;
        m.rotation.y=Math.sin(m.position.y*0.5+t*0.9)*0.38;
        const bs=u.baseScale||1;
        m.scale.setScalar(bs*0.62);            // 缩小让位给聚焦红包
        m.renderOrder=-1;                       // 渲染序在后，不抢焦点
      }else if(mode==='falling'){
        // 下落态：保留各自速度（半速）+ 深度因子，运动连续
        const depthFactor=1+(3-m.position.z)*0.06;
        m.position.y-=dt*u.speed*0.5*depthFactor;
        if(m.position.y<-u.span/2) m.position.y+=u.span;
        const shrink=1-0.55*(this.focusT||0);
        m.scale.setScalar(u.baseScale*Math.max(shrink,0.45));
        m.rotation.z+=dt*0.25;
      }
      // picked 由 _updateFocus 处理
    }
    this._updateFocus(dt);
    this._updateDetails();
    this.renderer.render(this.scene,this.camera);
  }

  start(){
    this.running=true;
    this.clock.getDelta(); // 恢复前台时丢弃暂停期间累计的时间。
    if(!this._raf) this._raf=requestAnimationFrame(this._loop);
  }
  stop(){
    this.running=false;
    if(this._raf) cancelAnimationFrame(this._raf);
    this._raf=0;
  }
  onResize(){
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth,innerHeight);
    // 重建会丢弃所有旧 mesh —— picked 若仍指向旧对象，
    // _updateFocus 会对一个不在场景里的 mesh 做插值（幽灵态），
    // 且相机还停在推近位置（画面歪掉）。必须彻底复位。
    const wasFocused=this.focusing||!!this.picked;
    // 必须保留 switchCount：用户已经切换过 = 已获得「必不出惩罚」的承诺，
    // 转屏不该把这个承诺作废（否则下一局可能中罚款）
    const prevSwitches=this.switchCount||0;
    this._buildRain();
    this.picked=null;
    this.focusing=false;
    this.focusT=0;
    this.switchCount=prevSwitches;
    this.camera.position.z=7;
    this.camera.lookAt(0,0,0);
    if(wasFocused&&this.onFocusInterrupted) this.onFocusInterrupted(prevSwitches);
  }
}
export {RainScene3D};
