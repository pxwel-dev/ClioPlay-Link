/** Explicit foreground controls. No historical coordinates, automatic sends,
 * background acquisition, or route-engine claims. */
import {WeatherSession} from './weather-session.js';
import {refreshHabitualWeather} from "./habitual-weather.js";
import {t} from "./i18n.js";
import {sampleForecastRoute} from './adaptive-weather.js';
// Fallback messages for legacy weather status keys.
const messages={
  "aw_busy": "Another car operation is active or the browser is unsupported.",
  "aw_commit_unverified": "Could not verify the update. Try Sync to Car again.",
  "aw_failed": "Could not send forecasts. Try Sync to Car again.",
  "aw_working": "Updating forecasts…",
  "aw_replace_confirm": "The car’s forecast storage is full. Replace older route forecasts?",
  "aw_cancelled": "Forecast update cancelled.",
  "aw_committed": "Forecasts sent.",
  "aw_reused": "Forecasts are up to date.",
  "aw_unknown": "Could not check existing forecasts. Try Sync to Car again.",
  "aw_recover_confirm": "Link can’t check the existing route forecasts. Replace them with forecasts for this route?",
  "aw_offline": "Online services are disabled; no forecast requested.",
  "aw_storage_off": "Phone forecasts forgotten.",
  "aw_capacity": "Forecast storage is full.",
  "aw_conflict": "Forecasts could not be updated. Try Sync to Car again.",
  "aw_expiry_boundary": "Try again in a few minutes.",
  "aw_clock": "Waiting for GPS time. Try again once GPS is ready.",
  "aw_unavailable": "No usable forecasts; check online access and retry.",
  "aw_unsupported": "This car connection doesn’t support forecast updates.",
  "aw_denied": "Forecast updates are off.",
  "aw_clear_confirm": "Clear forecasts from the car on the next sync?",
  "aw_cleared": "Car forecasts cleared.",
  "aw_clear_failed": "Could not clear car forecasts. Try Sync to Car again.",
  "aw_pref_pending": "Sync to Car to apply.",
  "aw_pref_synced": "Weather setting sent.",
  "aw_pref_unknown": "Car weather preference not confirmed; no forecast refresh sent."
};
export function weatherText(key){
 const translated=t(key);
 return translated!==key?translated:messages[key]??key;
}
export function forecastCorridor(stops){
 if(!Array.isArray(stops)||!stops.length||stops.length>64)throw RangeError('Forecast stops');
 return sampleForecastRoute(stops.map(p=>[p.lat,p.lon]));
}
export function mountWeatherControls({root,transport,storage,getStops=()=>[],getScannedRegions=()=>null,getHabitualAreas=()=>[],isOnlineAllowed,isOtherBusy,isVisible=()=>!document.hidden,onRender=()=>{},onPreference=()=>{},onHabitualOff=()=>{},now=Date.now,confirmAction=message=>globalThis.confirm(message),sessionFactory=options=>new WeatherSession(options)}){
 if(!root)throw Error('Weather controls missing');
 const el=id=>root.querySelector('#'+id),enable=el('adaptiveWeatherEnable'),cancel=el('adaptiveWeatherCancel'),clearCar=el('adaptiveWeatherClear');
 const storageToggle=el('adaptiveWeatherStorage');
 const habitToggle=el('habitualWeatherEnable');
 const key='clp-adaptive-weather-optin',storeKey='clp-adaptive-weather-storage';
 const read=k=>{try{return storage?.getItem(k)==='1';}catch{return false;}};
 const write=(k,v)=>{try{storage?.setItem(k,v?'1':'0');}catch{}};
 const offKey='clp-weather-clear-pending',prefPendingKey='clp-weather-pref-pending',prefKnownKey='clp-weather-pref-known';
 const get=k=>{try{return storage?.getItem(k)??null;}catch{return null;}};
 let enabled=false,preferenceReadable=false;try{preferenceReadable=!!storage;enabled=preferenceReadable&&storage.getItem(key)!=='0';}catch{preferenceReadable=false;}
 // Migrate explicit old opt-outs as pending; default-on is not a local edit.
 let preferencePending=get(prefPendingKey)===null?get(key)==='0':read(prefPendingKey);
 let preferenceKnown=read(prefKnownKey),generation=0;
 const setPreferencePending=v=>{preferencePending=v;write(prefPendingKey,v);};
 const setPreferenceKnown=()=>{preferenceKnown=true;write(prefKnownKey,true);};
 let pendingClear=read(offKey);
 const setPending=v=>{pendingClear=v;write(offKey,v);};
 let abort=null,habitAbort=null,working=false;
 const habitualKey='clp-habitual-link-state';
 const savedHabitual=get(habitualKey);
 let habitualEnabled=enabled&&(savedHabitual==='on'||savedHabitual==='enable');
 let habitualNeedsSync=habitualEnabled&&savedHabitual==='enable';

 const setStatus=()=>{};
 const habitText=()=>{};
 const clearNotice=()=>{};
 const session=sessionFactory({transport,storage,isAllowed:()=>enabled,isStorageAllowed:()=>enabled&&read(storeKey),isOnlineAllowed:()=>isOnlineAllowed()===true});
 const render=()=>{
  if(storageToggle){
   storageToggle.disabled=working||!enabled;
   storageToggle.setAttribute('aria-checked',String(enabled&&read(storeKey)));
  }
  if(habitToggle){
   habitToggle.disabled=!preferenceReadable||(!enabled&&!habitualEnabled);
   habitToggle.setAttribute('aria-checked',String(habitualEnabled));
  }
  enable.setAttribute('aria-checked',String(enabled));
  cancel.disabled=cancel.hidden=!working;
  clearCar.disabled=working;
  onRender();
 };
 const stop=()=>{abort?.abort();habitAbort?.abort();if(working)transport.cancel();};
 const chooseHabitual=on=>{
  if(habitualEnabled===on)return;
  habitualEnabled=on;
  habitualNeedsSync=on;
  try{storage?.setItem(habitualKey,on?'on':'off');}catch{}
  clearNotice();
  if(!on){habitAbort?.abort();onHabitualOff();habitText('habitual_off');}
 };
 habitToggle?.addEventListener('click',()=>{
  if(!preferenceReadable||(!enabled&&!habitualEnabled))return;
  chooseHabitual(!habitualEnabled);
  render();
 });

 const changePreference=(value,local)=>{
  if(enabled!==value){generation++;enabled=value;write(key,value);if(!value){chooseHabitual(false);if(local)stop();write(storeKey,false);session.forget();setPending(true);}onPreference(enabled);}
  if(local)setPreferencePending(true);render();
 };
 const acceptCarPreference=value=>{
  if(typeof value!=='boolean'||value&&!preferenceReadable)return false;
  setPreferenceKnown();
  if(preferencePending&&value!==enabled){setStatus('aw_pref_pending');return false;}
  changePreference(value,false);setPreferencePending(false);return true;
 };
 const reconcilePreference=async io=>{
  if(!preferenceReadable)return false;
  const stamp=generation;
  const remote=await io.read();
  if(stamp!==generation||typeof remote!=='boolean'){setStatus('aw_pref_unknown');return false;}
  setPreferenceKnown();
  const pending=preferencePending;
  if(pending&&remote!==enabled){
   const desired=enabled;
   if(!await io.write(remote,desired)||stamp!==generation){setStatus('aw_pref_pending');return false;}
   // A successful setting write is followed by a positive readback, not
   // inference from a NACK or a generic route acknowledgement.
   if(await io.read()!==desired||stamp!==generation){setStatus('aw_pref_pending');return false;}
   setPreferencePending(false);
  }else acceptCarPreference(remote);
  if(pending)setStatus('aw_pref_synced');
  return enabled;
 };
 const reconcileTransport=async()=>{
  if(typeof transport.syncWeatherPreference!=='function')return enabled;
  let entered=false;const result=await transport.syncWeatherPreference(io=>{entered=true;return reconcilePreference(io);});
  if(!entered)setStatus('aw_pref_unknown');return result;
 };
 enable.addEventListener('click',()=>{
  if(!preferenceReadable){setStatus('aw_pref_unknown');return;}
  changePreference(!enabled,true);setStatus('aw_pref_pending');
 });
 storageToggle?.addEventListener('click',()=>{
  if(working||!enabled)return;
  const value=!read(storeKey);
  write(storeKey,value);
  if(!value){session.forget();}
  render();
 });
 cancel.addEventListener('click',stop);
 const run=async fn=>{
  if(working||transport.busy||transport.sessionOpen||isOtherBusy()||!isVisible()){setStatus('aw_busy');return {ok:false,status:'busy'};}
  working=true;
  abort=new AbortController();
  render();
  try{
   const result=await transport.withWeatherForeground(()=>fn(abort.signal));
   if(result?.status==='busy')setStatus('aw_busy');
   return result;
  }catch{setStatus('aw_failed');return {ok:false,status:'failed'};}
  finally{
   working=false;
   abort=null;
   render();
  }
 };
 const syncHabitual=async signal=>{
  const points=getHabitualAreas(now());
  if(!points.length){habitualNeedsSync=false;habitText('habitual_no_areas');return {ok:true,status:'noop'};}
  const acquisition=new AbortController();
  habitAbort=acquisition;
  const allowed=()=>enabled&&habitualEnabled&&isVisible()&&!signal.aborted&&!acquisition.signal.aborted;
  habitText('habitual_working');
  try{
   const r=await refreshHabitualWeather(points,{transport,isAllowed:allowed,isOnlineAllowed,signal:acquisition.signal,now});
   if(acquisition.signal.aborted)return {ok:true,status:'noop'};
   if(r.ok)habitualNeedsSync=false;
   habitText(r.ok?'habitual_committed':'habitual_failed');
   return r;
  }catch{
   if(acquisition.signal.aborted)return {ok:true,status:'noop'};
   habitText('habitual_failed');return {ok:false,status:'failed'};
  }finally{habitAbort=null;}
 };
 const syncDynamic=async (points,signal)=>{
  setStatus('aw_working');
  // Explicit foreground sync already authorises replacing stale, full, or
  // unverifiable dynamic route forecasts on the car without a blocking prompt.
  const canReplace=()=>!signal.aborted&&enabled&&isVisible();
  const result=await session.refresh(points,{signal,
   confirmReplacement:canReplace,
   confirmUnknownReplacement:canReplace});
  if(signal.aborted){setStatus(preferencePending?'aw_pref_pending':'aw_cancelled');return {ok:false,status:'cancelled'};}
  const names={committed:'aw_committed',replaced:'aw_committed','confirmed-reuse':'aw_reused','inventory-unknown':'aw_unknown','receiver-capacity':'aw_capacity','receiver-conflict':'aw_conflict','expiry-boundary':'aw_expiry_boundary','clock-unconfirmed':'aw_clock','commit-unverified':'aw_commit_unverified','no-usable-forecast':'aw_unavailable',unsupported:'aw_unsupported',denied:'aw_denied',busy:'aw_busy'};
  setStatus(names[result.status]??'aw_failed');
  return result;
 };
 const sync=(selectedStops=null,{regions,origin,requestOrigin,skipReconcile=false}={})=>run(async signal=>{
  const allowed=skipReconcile&&preferenceKnown&&!preferencePending?enabled:await reconcileTransport();
  if(signal.aborted)return {ok:false,status:'cancelled'};
  if(pendingClear&&!preferencePending){
   const result=await session.clear({isClearAllowed:()=>!signal.aborted&&isVisible()});
   if(result.ok)setPending(false);
   setStatus(result.ok?'aw_cleared':'aw_clear_failed');
   return result;
  }
  if(preferencePending)return {ok:false,status:'preference-pending'};
  if(!enabled)return {ok:!habitualNeedsSync,status:'noop'};
  if(allowed!==true)return {ok:false,status:'preference-unconfirmed'};
  if(isOnlineAllowed()!==true){setStatus('aw_offline');return {ok:true,status:'offline'};}
  const stops=selectedStops??getStops();
  const scannedPoints=regions??(selectedStops===null?getScannedRegions():null);
  // Only ask for a missing fix during an explicit, consented foreground
  // sync. A single point uses the same hourly H2 acquisition as a trip.
  if(!origin&&!stops.length&&!scannedPoints?.length&&requestOrigin){
   origin=await requestOrigin();
   if(signal.aborted||!enabled||!isVisible()||!isOnlineAllowed())return {ok:false,status:'cancelled'};
  }
  const route=origin?[origin,...stops]:stops;
  const points=scannedPoints?.length
   ? (origin?[[origin.lat,origin.lon],...scannedPoints]:scannedPoints)
   : (route.length?forecastCorridor(route):null);
  const dynamic=points?await syncDynamic(points,signal):null;
  const habitual=habitualEnabled&&!signal.aborted?await syncHabitual(signal):null;
  if(!points&&requestOrigin&&!habitual)return {ok:false,status:'location-unavailable'};
  if(dynamic?.ok&&habitual?.status==='committed'){
   setStatus('aw_committed');
  }
  return {ok:dynamic?.ok!==false&&habitual?.ok!==false&&!signal.aborted,
   status:dynamic?.status??habitual?.status??'noop',dynamic,habitual};
 });
 clearCar.addEventListener('click',()=>{
  if(!confirmAction(weatherText('aw_clear_confirm')))return;

  setPending(true);
  setStatus('aw_clear_pending');
  render();
 });
 if(!enabled){session.forget();if(get(offKey)===null)setPending(true);}
 render();
 return {
  get busy(){return working;},get enabled(){return enabled;},
  get preferencePending(){return preferencePending;},get preferenceKnown(){return preferenceKnown;},
  get pending(){return preferencePending||pendingClear||habitualNeedsSync;},
  get habitualEnabled(){return habitualEnabled;},
  disableHabitual(){chooseHabitual(false);render();},
  acceptCarPreference,reconcilePreference,stop,render,sync
 };
}
