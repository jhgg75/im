const heading=document.querySelector('#heading'),description=document.querySelector('#description'),primary=document.querySelector('#primary'),secondary=document.querySelector('#secondary'),notes=document.querySelector('#notes'),error=document.querySelector('#error');
let primaryAction='check',secondaryAction='close',busy=false;
function render(state){
 document.documentElement.dataset.imTheme=state.theme==='dark'?'dark':'light';
 const status=state.status,version=state.availableVersion||state.version||'';document.body.classList.toggle('release-notes',status==='release-notes');
 heading.textContent=status==='downloading'||status==='installing'?'正在更新…':status==='checking'?'正在检查更新…':status==='current'?'当前已是最新版本':status==='error'?'更新未完成':'IM '+version;
 description.textContent=status==='available'?'发现新版本，下载后可继续聊天':status==='downloaded'?'更新已准备就绪，重启后生效':status==='installed'?'已更新到最新版本':status==='current'?'IM '+state.version:status==='downloading'?'正在下载更新…':status==='installing'?'正在准备重启…':'';
 notes.hidden=!['available','release-notes'].includes(status);notes.textContent=state.notes||'';error.textContent=state.error||'';
 document.querySelector('#progress-wrap').hidden=!['downloading','installing'].includes(status);const percent=Math.max(0,Math.min(100,Number(state.percent)||0));document.querySelector('#progress').value=percent;document.querySelector('#percent').textContent=status==='installing'?'':percent+'%';
 primary.hidden=!['available','downloaded','installed','release-notes','error'].includes(status);primaryAction=status==='available'?'download':status==='downloaded'?'install':status==='installed'?'notes':status==='release-notes'?'start':'check';primary.textContent=({download:'下载更新',install:'重启并更新',notes:'开始使用',start:'开始使用',check:'重新检查'})[primaryAction];primary.disabled=status==='installing';
 secondary.hidden=status==='installed'||status==='release-notes';secondaryAction=status==='downloading'?'cancel':'close';secondary.textContent=status==='downloading'?'取消':status==='available'||status==='downloaded'?'稍后':'关闭';secondary.disabled=status==='installing';
}
async function action(name){if(busy)return;busy=true;try{await window.imUpdateWindow.action(name);}catch(failure){error.textContent=failure.message||'操作未完成，请重试';}finally{busy=false;}}
primary.onclick=()=>action(primaryAction);secondary.onclick=()=>action(secondaryAction);window.imUpdateWindow.onState(render);window.imUpdateWindow.state().then(render).catch(()=>{error.textContent='更新窗口未能初始化，请关闭后重试';});
document.addEventListener('keydown',event=>{if(event.key==='Escape')action('close');});
