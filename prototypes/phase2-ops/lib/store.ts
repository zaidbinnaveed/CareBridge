import {mkdirSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import type {State} from './domain.ts';
import {seed} from './seed.ts';
const folder=join(process.cwd(),'.demo-data'),file=join(folder,'state.json');
export function load():State{if(process.env.ALLOW_REAL_PHI==='true')throw new Error('Prototype prohibits real patient data.');if(!existsSync(file)){const state=seed();save(state);return state;}return JSON.parse(readFileSync(file,'utf8'));}
export function save(s:State){mkdirSync(folder,{recursive:true});const tmp=file+'.tmp';writeFileSync(tmp,JSON.stringify(s,null,2),{mode:0o600});renameSync(tmp,file);}
