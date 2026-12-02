const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{_electron:electron}=require('playwright');
(async()=>{
 const profile=await fs.mkdtemp(path.resolve('.dbg/update-welcome-'));
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const application=await electron.launch({executablePath:path.resolve(process.env.IM_DESKTOP_TEST_EXECUTABLE),args:['--user-data-dir='+profile,'--updated'],env});
 try{
  const page=await application.firstWindow();await page.getByText('欢迎回来',{exact:true}).waitFor();
  let welcome;for(let i=0;i<100;i++){welcome=application.windows().find(window=>window.url().includes('/update-window/'));if(welcome)break;await page.waitForTimeout(50);}assert(welcome,'An older updater restart without a receipt still shows the installed version');
  const version=await application.evaluate(({app})=>app.getVersion());await welcome.getByText('IM '+version,{exact:true}).waitFor();
  await welcome.getByRole('button',{name:'开始使用',exact:true}).click();await welcome.locator('body.release-notes').waitFor();
  const releaseNotes=await application.evaluate(({app})=>process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json')(app.getAppPath()+'/package.json').desktopReleaseNotes.join('\n'));
  assert.equal(await welcome.locator('#notes').textContent(),releaseNotes);
  const closed=welcome.waitForEvent('close');await welcome.getByRole('button',{name:'开始使用',exact:true}).click();await closed;
  const strip=await page.evaluate(()=>{const style=getComputedStyle(document.documentElement,'::after');return{right:style.right,left:style.left,background:style.backgroundColor,pointerEvents:style.pointerEvents};});assert.deepEqual(strip,{left:'0px',right:'0px',background:'rgb(224, 224, 224)',pointerEvents:'none'});
  await application.evaluate(({app})=>process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json')(app.getAppPath()).getUpdateWindow().showInstalledRelease());
  assert.equal(application.windows().filter(window=>window.url().includes('/update-window/')).length,0);
  console.log('PASS: actual --updated startup from an older updater opens completion and packaged release notes once; caption background spans the full native-button seam');
 }finally{await application.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
