const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const requireChat = createRequire(path.resolve(__dirname, '..', 'package.json'));
const { parse } = requireChat('@vue/compiler-sfc');
const shared = requireChat('@dcloudio/uni-cli-shared');
shared.initPreContext('h5');
function script(file) { return shared.preJs(parse(shared.preHtml(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'))).descriptor.script.content).replace(/^import .*$/mg, '').replace('export default', 'return'); }
function deferred() { let resolve, reject; const promise = new Promise((yes,no) => {resolve=yes; reject=no;}); return {promise,resolve,reject}; }
const refreshes = [];
global.uni = { $emit: event => refreshes.push(event) };
const source = script('components/CreateGroupDialog.vue');
const people = [ {id:'contact-a',contactUserId:'a',nickname:'陈明',username:'chen'}, {id:'contact-b',contactUserId:'b',nickname:'林悦',username:'lin'}, {id:'own',contactUserId:'self'}, {id:'blocked',contactUserId:'blocked',isBlocked:true} ];
function instance(api = {}, contactsApi = {getMine:async()=>people}) {
  const options = new Function('UiIcon','contactApi','conversationApi','getUserInfo','GroupAvatar',source)({},contactsApi,api,()=>({id:'self'}),{});
  const state = {...options.data(), $emit:(...args)=>state.events.push(args), events:[]};
  Object.entries(options.methods).forEach(([name,fn])=>state[name]=fn.bind(state));
  Object.entries(options.computed).forEach(([name,fn])=>Object.defineProperty(state,name,{get:fn.bind(state)}));
  state.contacts=people;
  state.groups=[{id:'group',title:'已有群',type:2}];
  return state;
}
(async()=>{
  let createCalls=0, detailCalls=0;
  const state=instance({getDetail:async id=>(detailCalls++,{id,title:'群详情'}),createGroup:async()=>{createCalls++; throw new Error('should not create');}});
  for (const file of ['pages/contacts/contacts.vue','pages/group/create/create.vue']) {
    const body=script(file).match(/getInitialLetter\(value\)\s*\{([\s\S]*?)\n        \},/)[1];
    const letter=new Function('value',body);
    for (const [name,expected] of [['交','J'],['林','L'],['刘','L'],['妈','M'],['陈','C'],['赵','Z']]) assert.equal(letter(name),expected);
  }
  assert.equal(state.initialLetter('林'),'L'); assert.equal(state.initialLetter('交'),'J');
  assert.deepEqual(state.availableContacts.map(x=>x.contactUserId),['a','b']);
  assert.equal(state.canConfirm,false);
  state.toggleContact(people[0]); assert.equal(state.canConfirm,true);
  state.selectGroup(state.groups[0]); assert.deepEqual(state.selectedMemberIds,[]);
  await state.confirmSelection();
  assert.equal(detailCalls,1); assert.equal(createCalls,0); assert.equal(state.events[0][1].id,'group');
  state.toggleContact(people[1]); assert.equal(state.selectedGroupId,'');
  state.toggleContact(people[1]); assert.equal(state.canConfirm,false);
  console.log('PASS: excludes self/blocked, empty state, mutually exclusive existing group/contacts, entering existing group never creates another');

  const pending=deferred(); let payload; createCalls=0;
  const creating=instance({createGroup:async body=>{createCalls++;payload=body;return pending.promise;}});
  creating.toggleContact(people[0]); creating.toggleContact(people[1]);
  const first=creating.confirmSelection(); await creating.confirmSelection();
  creating.toggleContact(people[0]); creating.closeDialog();
  assert.equal(createCalls,1); assert.deepEqual(payload.initialMembers,['a','b']); assert.ok(payload.title.length>0&&payload.title.length<=200);
  assert.deepEqual(creating.selectedMemberIds,['a','b']); assert.equal(creating.events.length,0);
  pending.resolve({id:'new',title:payload.title,type:2}); await first;
  assert.deepEqual(creating.events[0],['open-chat',{id:'new',title:payload.title,type:2}]);
  assert.ok(refreshes.includes('conversation-refresh')&&refreshes.includes('contacts-refresh'));
  console.log('PASS: double confirmation sends one create request, pending selection/close cannot race, real IDs and generated title used');

  const failed=instance({createGroup:async()=>{throw new Error('服务暂不可用');}});
  failed.toggleContact(people[0]); await failed.confirmSelection();
  assert.equal(failed.error,'服务暂不可用'); assert.equal(failed.submitting,false); assert.deepEqual(failed.selectedMemberIds,['a']); assert.equal(failed.events.length,0);
  const missing=instance({getDetail:async()=>{throw new Error('你已不在当前会话中');},createGroup:async()=>{createCalls++;}});
  missing.selectGroup(missing.groups[0]); await missing.confirmSelection();
  assert.equal(missing.error,'你已不在当前会话中'); assert.equal(missing.events.length,0); assert.equal(createCalls,1);
  console.log('PASS: failed creation preserves selection, inaccessible group cannot navigate or create');

  const old=deferred(),recent=deferred(); let reads=0;
  const race=instance({}, {getMine:()=>++reads===1?old.promise:recent.promise});
  const oldRead=race.loadContacts(), recentRead=race.loadContacts();
  recent.resolve([people[1]]); await recentRead; old.resolve([people[0]]); await oldRead;
  assert.equal(race.contacts[0].contactUserId,'b');
  console.log('PASS: stale directory response cannot replace latest contacts');

  const listPending=deferred(); const indexState={conversations:[],activeConversation:{id:'old'},conversationOpenRevision:0,loading:false,reloadRequested:false,conversationRefreshTimer:null,conversationRefreshStartedAt:0,showAddFriendDialog:false,showCreateGroupDialog:true,refreshing:false,queueConversationRefresh:()=>indexState.queued=true};
  const indexSource=script('pages/index/index.vue').replace('let observingPage = null;', '');
  const names=['ContextMenu','UiIcon','ChatPanel','DesktopRailProfile','AddFriendDialog','CreateGroupDialog','conversationApi','getTimeValue','syncTabBarBadges','showToast','observingPage'];
  let listReads=0;
  const values=[{},{},{},{},{},{},{getMine:()=>++listReads===1?listPending.promise:Promise.resolve([{id:'new',title:'New'}])},()=>0,()=>{},error=>{throw new Error(error);},indexState];
  const badgeCount = new Function(fs.readFileSync(path.resolve(__dirname, '../utils/conversationUnread.js'),'utf8').replace(/export /g,'')+';return conversationBadgeCount;')();
  indexState.cacheOwner = 'test-session';
  const cache = { owner: 'test-session', revision: 0, loaded: false, dirty: false, items: [] };
  const indexOptions=new Function(...names,'GroupAvatar','conversationBadgeCount','DesktopResizeHandle','syncConversationBadges','conversationCache','getToken','EmojiText',indexSource)(...values,{},badgeCount,{},()=>{},cache,()=> 'test-token',{});
  indexState.loadConversations=indexOptions.methods.loadConversations.bind(indexState);
  indexState.openDialogConversation=indexOptions.methods.openDialogConversation.bind(indexState);
  const staleList=indexState.loadConversations(); indexState.openDialogConversation({id:'new',title:'New'});
  listPending.resolve([]); await staleList;
  assert.equal(indexState.activeConversation.id,'new'); assert.equal(indexState.queued,true);
  await indexState.loadConversations(); assert.equal(indexState.activeConversation.id,'new');
  console.log('PASS: stale in-flight conversation list cannot close a newly opened/created chat');
})().catch(error=>{console.error(error);process.exit(1);});
