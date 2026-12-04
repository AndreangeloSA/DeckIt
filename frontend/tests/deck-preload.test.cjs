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
  const images = [];
  const events = {};
  let timerId = 0;
  const window = {addEventListener(name, handler){events[name]=handler;}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/api.js'),'utf8'), {
    window, URL, URLSearchParams, Headers, FormData, console,
    Image: class { set src(value){this.url=value;images.push(this);} removeAttribute(){this.cancelled=true;} },
    document:{querySelector:()=>null},
    location:{protocol:'http:',port:'8000',origin:'http://localhost:8000',href:'http://localhost:8000/'},
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key),key:index=>[...storage.keys()][index],get length(){return storage.size;}},
    setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),
    fetch:url=>new Promise(resolve=>requests.push({path:new URL(url).pathname,finish:(data={},status=200)=>resolve({ok:status<400,status,text:async()=>JSON.stringify(data)})})),
  });
  return {api:window.DeckItAPI,storage,requests,timers,images,events,runTimer(){const queued=[...timers.values()];timers.clear();queued.forEach(fn=>fn());}};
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

test('card preload is explicit, serial, deduplicated and warms only thumbnails',async()=>{
 const h=harness();h.requests[0].finish();await flush();h.runTimer();
 h.requests[1].finish({decks:[]});await flush();
 assert.equal(h.images.length,0);
 const warming=h.api.preloadDeckCards([{cards:[{id:42},{id:43}]},{cards:[{id:42}]}]);
 h.runTimer();await flush();assert.equal(h.requests.length,3);
 const foreground=h.api.cardById(42);assert.equal(h.requests.length,3);
 h.requests[2].finish({results:[{id:42,small_image_url:'small42',image_url:'large42'}]});await foreground;await flush();
 assert.equal(h.images[0].url,'small42');assert.equal(h.images[0].fetchPriority,'low');
 assert.equal(h.requests.length,3);
 h.images[0].onload();await flush();h.runTimer();await flush();
 assert.equal(h.requests.length,4);
 h.requests[3].finish({results:[{id:43,small_image_url:'small43',image_url:'large43'}]});await flush();
 h.images[1].onerror();await warming;
 assert.deepEqual(h.images.map(image=>image.url),['small42','small43']);
 await h.api.cardById(42);assert.equal(h.requests.length,4);
});
test('foreground work pauses the queue and leaving the page stops remaining cards',async()=>{
 const h=harness();h.requests[0].finish();await flush();h.runTimer();h.requests[1].finish({decks:[]});await flush();
 const warming=h.api.preloadDeckCards([{cards:[{id:42},{id:43}]}]);
 const search=h.api.searchCards('Dragon');h.runTimer();await flush();assert.equal(h.requests.length,3);
 h.requests[2].finish({results:[]});await search;h.runTimer();await flush();
 h.requests[3].finish({results:[{id:42,small_image_url:'small42'}]});await flush();
 h.events.pagehide();await flush();h.runTimer();await warming;
 assert.equal(h.images[0].cancelled,true);assert.equal(h.requests.length,4);
});
