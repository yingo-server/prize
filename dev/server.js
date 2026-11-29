/* 本地验证服务：静态托管 workspace + 接收录制上传
   用法：node dev/server.js [port] */
const http=require('http');
const fs=require('fs');
const path=require('path');
const ROOT='/var/minis/workspace';
const OUT=path.join(ROOT,'dev','out');
fs.mkdirSync(OUT,{recursive:true});

const MIME={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8',
  '.css':'text/css;charset=utf-8','.json':'application/json','.mp4':'video/mp4',
  '.webm':'video/webm','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};

const port=Number(process.argv[2]||8099);

const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');
  if(req.method==='POST'&&u.pathname==='/upload'){
    const name=(req.headers['x-filename']||'up.bin').replace(/[^\w.\-]/g,'_');
    const chunks=[];
    req.on('data',c=>chunks.push(c));
    req.on('end',()=>{
      const buf=Buffer.concat(chunks);
      const p=path.join(OUT,name);
      fs.writeFileSync(p,buf);
      res.writeHead(200,{'Access-Control-Allow-Origin':'*','Content-Type':'text/plain'});
      res.end(`${name} ${buf.length}`);
      console.log('upload:',name,buf.length);
    });
    return;
  }
  if(req.method==='OPTIONS'){
    res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'});
    res.end();return;
  }
  let p=path.join(ROOT,decodeURIComponent(u.pathname));
  if(u.pathname==='/')p=path.join(ROOT,'index.html');
  fs.readFile(p,(e,d)=>{
    if(e){res.writeHead(404);res.end('404');return;}
    res.writeHead(200,{'Access-Control-Allow-Origin':'*','Content-Type':MIME[path.extname(p)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(d);
  });
});
server.listen(port,'127.0.0.1',()=>console.log('dev server on http://127.0.0.1:'+port));
