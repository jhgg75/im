const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const {spawn} = require('node:child_process');
const {createWriteStream} = require('node:fs');
(async()=>{
 const work=await fs.mkdtemp(path.resolve('.dbg/load-protocol-'));
 const python=process.env.IM_LOAD_PYTHON || 'python';
 function run(args,env=process.env){return new Promise((resolve,reject)=>{const child=spawn(python,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);child.on('exit',code=>code===0?resolve(output):reject(Error('Protocol command failed: '+output.slice(-1800))));child.on('error',reject);});}
 await run(['tests/load/initialize.py','--root',work,'--image','local-protocol-smoke']);
 const secrets=JSON.parse(await fs.readFile(path.join(work,'state/secrets.json'),'utf8'));
 const reservation=net.createServer();await new Promise(done=>reservation.listen(0,'127.0.0.1',done));const base='http://127.0.0.1:'+reservation.address().port;await new Promise(done=>reservation.close(done));
 const env={...process.env,ASPNETCORE_ENVIRONMENT:'Production',ASPNETCORE_URLS:base,DatabaseProvider:'SQLite',Networking__InsecureHttpOrigin:base,
  ConnectionStrings__DefaultConnection:'Data Source='+path.join(work,'data/IMDatabase.db'),ChatEncryption__Key:secrets.encryptionKey,ChatEncryption__MediaPath:path.join(work,'media'),Jwt__Key:secrets.jwtKey,
  IM_LOAD_WORK:path.join(work,'state'),IM_LOAD_DATA:path.join(work,'data'),IM_LOAD_BASE_URL:base};
 let host;
 async function stop(){if(host?.exitCode===null){const ended=new Promise(done=>host.once('exit',done));host.kill();await ended;}}
 async function start(){const log=createWriteStream(path.join(work,'host.log'),{flags:'a'});host=spawn('dotnet',[path.resolve('backend/IMApp/src/IMApp.HttpApi.Host/bin/Release/net8.0/IMApp.HttpApi.Host.dll')],{cwd:work,env,windowsHide:true,stdio:['ignore','pipe','pipe']});host.stdout.pipe(log,{end:false});host.stderr.pipe(log,{end:false});host.once('exit',()=>log.end());for(let i=0;i<240;i++){if(host.exitCode!==null)throw Error('Isolated protocol API exited');try{if((await fetch(base+'/api/auth/github/status')).ok)return;}catch{}await new Promise(done=>setTimeout(done,100));}throw Error('Protocol API not ready');}
 try{
  await start();await run(['tests/load/seed.py','bootstrap'],env);await stop();await run(['tests/load/seed.py','seed','20'],env);await start();
  for(const [name,extra] of [['private',['--stages','2','--active-ratio','1']],['group',['--stages','20','--active-ratio','.1','--workload-share','1']],['idle',['--stages','20','--idle']]]){
   await run(['tests/load/benchmark.py','--send-interval','1','--final-seconds','10','--confirm-seconds','10','--skip-mixed',...extra],env);
   const report=JSON.parse(await fs.readFile(path.join(work,'state/report.json'),'utf8'));
   assert(report.stages.length>0 && report.stages.every(stage=>stage.stable),'Local '+name+' protocol smoke failed; '+work);
   await fs.writeFile(path.join(work,name+'-report.json'),JSON.stringify(report,null,2));console.log('PASS: real HTTP/AES-GCM send, SignalR delivery and persisted IDs: '+name);
  }
  console.log('PASS: isolated protocol diagnostics '+work);
 }finally{await stop();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
