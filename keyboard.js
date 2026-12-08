// Keyboard movement never steals native input/slider/button behavior.
const interactiveSelector='input,select,textarea,button,a[href],[contenteditable]:not([contenteditable="false"]),[role="button"],[role="slider"],[role="checkbox"]';
const movementKeys=new Set(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright']);
export function isInteractiveTarget(target){return Boolean(target?.closest?.(interactiveSelector));}
export function routeKeyDown(event,status,keys){
 if(event.isComposing||event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey){keys.clear();return null;}
 // since v12.11.0: a held key's auto-repeat never toggles pause, stats or a choice, and a
 // held Enter on a focused dialog button cannot click through the next dialog.
 // Movement keys are a held Set, so their repeats stay harmless.
 if(event.repeat){
  if(event.key==='Escape'||event.key==='F3'||/^[1-4]$/.test(event.key)){if(status!=='running'||event.key!=='Escape')event.preventDefault();return null;}
  if((event.key==='Enter'||event.key===' ')&&event.target?.closest?.('button,[role="button"]')){event.preventDefault();return null;}
 }
 // V12: 1–4 pick a level-up card. Focus normally sits on a choice button, so
 // this runs before the interactive-target guard but never inside text fields.
 if(status==='upgrade'&&/^[1-4]$/.test(event.key)&&!event.target?.closest?.('input,select,textarea,[contenteditable]:not([contenteditable="false"])')){event.preventDefault();keys.clear();return 'upgrade:'+event.key;}
 if(event.key==='Escape'){
  keys.clear();
  // Buttons retain focus after Space/click, but Escape remains a global close.
  // Inputs/selects keep Escape for native editing and popup cancellation.
  if(isInteractiveTarget(event.target)&&!event.target?.closest?.('button,[role="button"],a[href]'))return null;
 if(status==='running'||status==='paused'){event.preventDefault();return status==='running'?'pause':'resume';}return null;
 }
 if(isInteractiveTarget(event.target)){keys.clear();return null;}
 if(event.key==='F3'){event.preventDefault();return 'stats';}
 if(status!=='running'){keys.clear();return null;}
 const key=event.key.toLowerCase();
 if(movementKeys.has(key)){event.preventDefault();keys.add(key);}
 else if(event.key===' ')event.preventDefault();
 return null;
}
