/* ============================================================
   core/texture-cache.js — 程序化纹理预编译缓存
   所有 procedural texture（木纹/墙纸/天花板/证书/红包正面）走这里：
     - 相同 key 只生成一次，后续直接复用（省掉重复 canvas 绘制）
     - 统一设置各向异性、mipmap、SRGB 色彩空间
     - 支持带 key 变体（normal/penalty/premium 各一套贴图）
   ============================================================ */
const _cache=new Map();

/** 生成或复用一张程序化纹理
    @param key        唯一键（含变体，如 'wall:normal'）
    @param w/h        画布尺寸
    @param painter    绘制函数 (ctx,w,h)=>void
    @param opts       {repeat:[rx,ry], aniso:number, filter:'linear'|'nearest'}
    @returns {THREE.CanvasTexture} */
export function texFromCanvas(THREE,key,w,h,painter,opts={}){
  if(_cache.has(key)) return _cache.get(key);
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  const x=c.getContext('2d');
  painter(x,w,h);
  const t=new THREE.CanvasTexture(c);
  t.colorSpace=THREE.SRGBColorSpace;
  // 各向异性过滤：长走廊的墙/地都是大掠射角，默认 1 会糊成一片
  t.anisotropy=opts.aniso||8;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  if(opts.repeat) t.repeat.set(opts.repeat[0],opts.repeat[1]);
  t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipmapLinearFilter;
  t.magFilter=opts.filter==='nearest'?THREE.NearestFilter:THREE.LinearFilter;
  t.needsUpdate=true;
  _cache.set(key,t);
  return t;
}

/** 预编译一批纹理（应用启动/阶段切换前调用，把绘制成本移出渲染循环） */
export function precompile(THREE,specs){
  for(const s of specs) texFromCanvas(THREE,s.key,s.w,s.h,s.painter,s.opts||{});
}

/** 释放缓存（重启整局时调用，避免旧贴图占显存） */
export function clearCache(prefix){
  if(!prefix){ for(const [,t] of _cache) t.dispose?.(); _cache.clear(); return; }
  for(const [k,t] of [..._cache.entries()]){
    if(k.startsWith(prefix)){ t.dispose?.(); _cache.delete(k); }
  }
}
export function cacheStats(){ return {count:_cache.size,keys:[..._cache.keys()]}; }
