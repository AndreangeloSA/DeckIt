const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness(auth = true) {
  const storage = new Map(auth ? [['deckit.api.session.v1', JSON.stringify({access:'token', user:{username:'user'}})]] : []);
  const timers = new Map();
  const requests = [];
  let timerId = 0;
  const window = {addEventListener(){}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/api.js'),'utf8'), {
    window, URL, URLSearchParams, Headers, FormData, console,
    document:{querySelector:()=>null},
    location:{protocol:'http:',port:'8000',origin:'http://localhost:8000',href:'http://localhost:8000/'},
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key),key:index=>[...storage.keys()][index],get length(){return storage.size;}},
    setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),
    fetch:url=>new Promise(resolve=>requests.push({path:new URL(url).pathname,finish:(data={},status=200)=>resolve({ok:status<400,status,text:async()=>JSON.stringify(data)})})),
  });
  return {api:window.DeckItAPI,storage,requests,timers,runTimer(){const queued=[...timers.values()];timers.clear();queued.forEach(fn=>fn());}};
}
test('preload waits for network inactivity and shares its result with navigation',async()=>{
 const h=harness();
 assert.equal(h.timers.size,0);
 h.requests[0].finish();await flush();
 assert.equal(h.timers.size,1);
 const search=h.api.searchCards('Dragon');
 assert.equal(h.timers.size,0);
 h.requests[1].finish({results:[]});await search;await flush();
 h.runTimer();assert.equal(h.requests[2].path,'/api/decks/decklist/');
 const decks=h.api.listDecks();assert.equal(h.requests.length,3);
 h.requests[2].finish({decks:[{id:1,name:'Deck',card:[]}]});
 assert.equal((await decks)[0].name,'Deck');await flush();
 await h.api.listDecks();assert.equal(h.requests.length,3);assert.equal(h.timers.size,0);
});
test('anonymous visitor does not preload; login schedules it and logout discards late cache writes',async()=>{
 const h=harness(false);h.requests[0].finish();await flush();assert.equal(h.timers.size,0);
 const login=h.api.login('user','password');h.requests[1].finish({access:'token'});await login;
 h.runTimer();assert.equal(h.requests[2].path,'/api/decks/decklist/');
 await h.api.logout();h.requests[2].finish({decks:[{id:1}]});await flush();
 assert.equal([...h.storage.keys()].some(k=>k.includes(':decks:')),false);assert.equal(h.timers.size,0);
});
test('mutation invalidates an in-flight preload and failures do not retry endlessly',async()=>{
 const h=harness();h.requests[0].finish();await flush();h.runTimer();
 const edit=h.api.editDeck(1,{name:'Updated'});h.requests[2].finish({id:1,name:'Updated'});await edit;
 h.requests[1].finish({decks:[{id:1,name:'Old'}]});await flush();
 assert.equal([...h.storage.keys()].some(k=>k.includes(':decks:')),false);
 const decks=h.api.listDecks();assert.equal(h.requests.length,4);h.requests[3].finish({decks:[]});await decks;
 const failed=harness();failed.requests[0].finish();await flush();failed.runTimer();failed.requests[1].finish({},503);await flush();
 assert.equal(failed.timers.size,0);
});
