/* 红包雨 3D 场景（Three.js）：自绘红包模型，与走廊共用渲染语言
   列流动（奇↓偶↑）+ 透视深度 + 点击拾取 + dolly-in 聚焦 */
import * as THREE from './three.module.js';

class RainScene3D{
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
    this.scene.background=new THREE.Color(0x140d06);
    this.scene.fog=new THREE.Fog(0x140d06,7,26);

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
    this.envGeo=new THREE.BoxGeometry(0.9,1.26,0.07);
    this.envMats=this._envMaterials();
    this.items=[];
    this._buildRain();

    /* 拾取 */
    this.ray=new THREE.Raycaster();
    this.pointer=new THREE.Vector2();
    this.picked=null;            // 被选中的红包
    this.focusT=0;               // dolly-in 进度
    this.focusing=false;
    this.focusTargetPos=new THREE.Vector3();

    this.clock=new THREE.Clock();
    this.running=false;
    this._loop=this._loop.bind(this);
    addEventListener('resize',()=>this.onResize());
  }

  /* 红包正面纹理：与走廊信封同语言（红底、金封口、福章、噪点） */
  _envMaterials(){
    const c=document.createElement('canvas');
    c.width=256;c.height=360;
    const x=c.getContext('2d');
    const g=x.createLinearGradient(0,0,256,360);
    g.addColorStop(0,'#f25548');g.addColorStop(0.45,'#d6302a');g.addColorStop(1,'#9e1713');
    x.fillStyle=g;x.fillRect(0,0,256,360);
    // 织物纹理
    for(let i=0;i<360;i+=3){x.fillStyle='rgba(0,0,0,0.03)';x.fillRect(0,i,256,1);}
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
    // 噪点
    for(let i=0;i<500;i++){
      x.fillStyle=`rgba(0,0,0,${Math.random()*0.06})`;
      x.fillRect(Math.random()*256,Math.random()*360,2,2);
    }
    const tex=new THREE.CanvasTexture(c);
    tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
    const front=new THREE.MeshStandardMaterial({map:tex,roughness:0.5,metalness:0.18});
    const side=new THREE.MeshStandardMaterial({color:0xa82018,roughness:0.62,metalness:0.12});
    return [side,side,side,side,front,side];   // Box: +x -x +y -y +z -z
  }

  /* 列布局红包，奇数列向下偶数列向上，三层纵深 */
  _buildRain(){
    while(this.items.length){ const m=this.items.pop(); this.scene.remove(m); }
    const n=innerWidth<400?3:innerWidth<600?4:innerWidth<900?5:7;
    const zMain=3;
    const d=this.camera.position.z-zMain;
    const worldW=2*Math.tan(this.camera.fov*Math.PI/360)*d*this.camera.aspect;
    const worldH=2*Math.tan(this.camera.fov*Math.PI/360)*d;
    const colW=worldW/n;
    for(let c=0;c<n;c++){
      const dir=c%2===0?1:-1;
      const count=4;
      for(let k=0;k<count;k++){
        const m=new THREE.Mesh(this.envGeo,this.envMats);
        const layer=Math.random();
        const s=(layer<0.62?1.0:0.78)+Math.random()*0.18;
        m.scale.setScalar(s);
        m.rotation.z=(Math.random()-0.5)*0.16;
        m.rotation.y=(Math.random()-0.5)*0.3;
        m.position.x=-worldW/2+colW*(c+0.5)+(Math.random()-0.5)*0.3;
        m.position.z=layer<0.62?zMain:(layer<0.87?zMain-3.5:zMain-8);
        const span=worldH*1.75;
        let y=-span/2+((k+Math.random()*0.6)/count)*span;
        if(dir<0) y=-y;
        m.position.y=y;
        m.userData={dir,speed:1.5+Math.random()*0.9,span,baseRotZ:m.rotation.z,phase:Math.random()*6.28};
        this.scene.add(m);
        this.items.push(m);
      }
    }
    this.span=worldH*1.75;
  }

  /* 点击拾取（返回是否命中） */
  pick(clientX,clientY){
    if(this.focusing) return false;
    this.pointer.x=(clientX/innerWidth)*2-1;
    this.pointer.y=-(clientY/innerHeight)*2+1;
    this.ray.setFromCamera(this.pointer,this.camera);
    const hits=this.ray.intersectObjects(this.items);
    if(hits.length){
      this.picked=hits[0].object;
      this.focusTargetPos.copy(this.picked.position);
      this.focusing=true;
      this.focusT=0;
      return true;
    }
    return false;
  }

  /* dolly-in：红包浮起至相机前方 2.2 距离放大居中，相机微推 */
  _updateFocus(dt){
    if(!this.focusing||!this.picked) return;
    this.focusT=Math.min(this.focusT+dt/0.6,1);
    const e=1-Math.pow(1-this.focusT,3);
    // 终点：相机前 2.2（相机 z=7 → 红包 z=4.8），居中略低
    const target=new THREE.Vector3(0,-0.1,4.7);
    this.picked.position.lerp(target,e);
    this.picked.scale.setScalar(1.25);
    this.picked.rotation.z*=(1-e);
    this.picked.rotation.y*=(1-e*0.6);
    // 相机只微推（保持距离感）
    this.camera.position.z=7-e*0.7;
    this.camera.lookAt(0,-0.1,4.7);
    // 其余红包下坠缩小淡出
    for(const m of this.items){
      if(m===this.picked) continue;
      m.position.y-=dt*2.0;
      m.scale.multiplyScalar(1-dt*0.3);
    }
  }

  _loop(){
    requestAnimationFrame(this._loop);
    if(!this.running) return;
    const dt=Math.min(this.clock.getDelta(),0.05);
    const t=this.clock.elapsedTime;

    if(!this.focusing){
      for(const m of this.items){
        const u=m.userData;
        // 速度按深度分层：近层快远层慢（视差感）
        const depthFactor=1+(3-m.position.z)*0.06;
        m.position.y+=u.dir*u.speed*depthFactor*dt;
        if(u.dir>0&&m.position.y>u.span/2) m.position.y-=u.span;
        if(u.dir<0&&m.position.y<-u.span/2) m.position.y+=u.span;
        // 翻转+摆动增强（红包有"翻滚"生命力）
        m.rotation.z=u.baseRotZ+Math.sin(m.position.y*0.8+t*1.4)*0.16;
        m.rotation.y=Math.sin(m.position.y*0.5+t*0.9)*0.38;
        m.rotation.x=Math.sin(t*0.7+u.phase)*0.10;   // 轻微前后倾
      }
    }
    this._updateFocus(dt);
    this.renderer.render(this.scene,this.camera);
  }

  start(){
    this.running=true;
    if(!this._started){this._started=true;this._loop();}
  }
  stop(){ this.running=false; }
  onResize(){
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth,innerHeight);
    this._buildRain();
  }
}
export {RainScene3D};
