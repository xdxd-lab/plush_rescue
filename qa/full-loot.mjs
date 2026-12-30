// Geometry assertions exercise the same incremental preparation as a fully
// loaded browser, without timers or a network in Node.
import {createWeaponVisuals} from '../weapon-visuals.js';
import * as weapons from '../loot-weapon-detail.js';
import * as rewards from '../loot-reward-detail.js';

export function fullLoot(THREE,scene){
 const visuals=createWeaponVisuals(THREE,scene);
 for(const module of [weapons,rewards])Array.from(visuals.prepareDetails(module));
 return visuals;
}
