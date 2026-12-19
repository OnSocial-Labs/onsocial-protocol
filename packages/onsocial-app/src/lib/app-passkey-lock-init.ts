import {
  APP_PASSKEY_LOCK_ATTR,
  APP_PASSKEY_LOCK_SESSION_KEY,
  APP_PASSKEY_LOCK_STORAGE_KEY,
} from '@/lib/app-passkey-lock';

/** Blocking first paint. Closed app stays covered until the passkey unlocks. */
export const appPasskeyLockInitScript = `(function(){
  try{
    var lockRaw=null;
    try{lockRaw=localStorage.getItem(${JSON.stringify(APP_PASSKEY_LOCK_STORAGE_KEY)});}catch(e){}
    if(!lockRaw) return;
    var lock=null;
    try{lock=JSON.parse(lockRaw);}catch(e){return;}
    if(!lock||lock.enabled!==true) return;
    var unlocked=null;
    try{unlocked=sessionStorage.getItem(${JSON.stringify(APP_PASSKEY_LOCK_SESSION_KEY)});}catch(e){}
    if(unlocked) return;
    document.documentElement.setAttribute(${JSON.stringify(APP_PASSKEY_LOCK_ATTR)},'1');
  }catch(e){}
})();`;
