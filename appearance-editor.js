import { ROLES, preset, toHex, fromHex, validAppearance, equalAppearance } from './appearance.js';
// All previews are live DOM, not a second hard-coded colour system.
export function mountAppearanceEditor(root,{getState,change,send,t}){
 if(!root)return {render(){}};
 const tr=s=>t('ap_'+s), el=(tag,parent,cls)=>{const x=document.createElement(tag);if(cls)x.className=cls;parent.append(x);return x;};
 const label=(parent,tag,key,cls)=>{const x=el(tag,parent,cls);x.dataset.apLabel=key;return x;};
 const controls=el('div',root,'ap-controls');
 const profileLabel=label(controls,'label','Appearance profile');const select=el('select',controls);select.setAttribute('aria-labelledby','apProfileLabel');profileLabel.id='apProfileLabel';
 const presets=['Factory default','Glacier','Amber','Amethyst','Custom'];presets.forEach((p,i)=>{const o=label(select,'option',p);o.value=String(i);});
 const modeGroup=el('div',root,'ap-mode');modeGroup.setAttribute('role','group');
 const modeButtons=['Day','Night'].map(k=>{const b=label(modeGroup,'button',k);b.type='button';return b;});
 const mock=el('div',root,'ap-preview');
 const hud=el('div',mock,'ap-preview-hud');const hudText=el('span',hud);hudText.textContent='12:45';const hudAccent=el('span',hud);hudAccent.textContent='↱ 200 m';
 const panel=el('div',mock,'ap-preview-menu');label(panel,'strong','Personalisation');const muted=label(panel,'small','Secondary text');
 const tabs=el('div',panel,'ap-preview-tabs');const sampleTabs=[4,5,6].map(n=>{const x=el('span',tabs);x.textContent=n+' min';return x;});sampleTabs[0].classList.add('confirmed');sampleTabs[1].classList.add('focused');
 const fields=el('div',root,'ap-fields');
 const inputs=ROLES.map((r,i)=>{const row=el('label',fields,'ap-field');label(row,'span',r);const inp=el('input',row);inp.type='color';inp.dataset.role=String(i);return inp;});
 const status=el('p',root,'ap-status');status.setAttribute('aria-live','polite');
 const actions=el('div',root,'ap-actions');const save=label(actions,'button','Save palette','pill-action pill-action-primary');const reset=label(actions,'button','Reset','pill-action');const apply=label(actions,'button','Apply appearance','pill-action pill-action-accent');
 const conflict=el('div',root,'ap-actions');const useCar=label(conflict,'button','Use car appearance','pill-action');const usePhone=label(conflict,'button','Keep phone appearance','pill-action');
 for(const b of [save,reset,apply,useCar,usePhone])b.type='button';
 let mode=0, source=null, working=null;
 const hasPending=(p,b)=>b?!equalAppearance(p,b):p.enabled;
 const clone=p=>({...p,colors:p.colors.map(c=>c.slice())});
 function render(){
  const car=getState(),p=validAppearance(car.appearance)?car.appearance:preset();
  if(source!==p||!working){source=p;working=clone(p);}
  for(const n of root.querySelectorAll('[data-ap-label]'))n.textContent=tr(n.dataset.apLabel);
  modeButtons.forEach((b,i)=>{b.classList.toggle('selected',i===mode);b.setAttribute('aria-pressed',String(i===mode));});modeGroup.setAttribute('aria-label',tr('Edit palette'));
  let idx=presets.slice(0,4).findIndex((_,i)=>equalAppearance(working,preset(i)));select.value=String(idx<0?4:idx);
  const c=working.colors[mode].map(toHex);inputs.forEach((x,i)=>{x.value=c[i];x.setAttribute('aria-label',tr(ROLES[i]));});
  ['hud','menu','text','muted','focus','focus-text','accent','line','border'].forEach((k,i)=>mock.style.setProperty('--ap-'+k,c[i]));
  const good=validAppearance(working),dirty=!equalAppearance(working,p),pending=hasPending(p,car.appearanceBase),hasBase=validAppearance(car.appearanceBase);
  save.disabled=!good||!dirty;reset.disabled=!dirty;apply.disabled=dirty||!hasBase||!pending||!!car.appearanceConflict;
  conflict.hidden=!car.appearanceConflict;status.textContent=tr(!good?'Low contrast':car.appearanceConflict?'Car appearance changed':!hasBase?'Scan Sync from Car first':pending?'Pending sync':'In sync');
  status.classList.toggle('invalid',!good||!!car.appearanceConflict);
 }
 modeButtons.forEach((b,i)=>b.addEventListener('click',()=>{mode=i;render();}));
 select.addEventListener('change',()=>{const i=Number(select.value);if(i===4)working.enabled=true;else working=preset(i,working.revision);render();});
 inputs.forEach((x,i)=>x.addEventListener('change',()=>{working.enabled=true;working.colors[mode][i]=fromHex(x.value);render();}));
 save.addEventListener('click',()=>{if(validAppearance(working))change(clone(working));});
 reset.addEventListener('click',()=>{working=clone(source);render();});
 apply.addEventListener('click',()=>send());
 useCar.addEventListener('click',()=>{const p=getState().appearanceBase;if(validAppearance(p))change(clone(p),true);});
 usePhone.addEventListener('click',()=>{const p=getState().appearance;if(validAppearance(p))change(clone(p),true);});
 render();return {render};
}
