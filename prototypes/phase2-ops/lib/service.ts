import { randomUUID } from 'node:crypto';
import {canRead,requireCC,requireRule,createQuote,currentQuote,transition,validateShift,finalSignoff,clinicalWarning} from './domain.ts';
import type {Actor,State,Tier,Stage,Episode} from './domain.ts';
import {blankEpisode} from './seed.ts';
import {fakeSignature,fakePayment,fakeClinicalFlag} from './integrations.ts';
export type Command={type:string;id?:string;[key:string]:unknown};
const txt=(x:unknown,max=120)=>{requireRule(typeof x==='string'&&x.trim().length>0&&x.length<=max,'Invalid or missing text input.');return x.trim();};
const bool=(x:unknown)=>{requireRule(typeof x==='boolean','Expected boolean.');return x;};
const num=(x:unknown)=>{requireRule(typeof x==='number'&&Number.isSafeInteger(x),'Expected an integer.');return x;};
export function view(s:State,a:Actor){const episodes=s.episodes.filter(e=>canRead(a,e)),ids=new Set(episodes.map(e=>e.id)),cc=a.role==='CARE_COORDINATOR';return {actor:a,episodes:episodes.map(e=>cc?e:({id:e.id,name:e.name,phone:e.phone,zip:e.zip,address:e.address,source:e.source,consent:e.consent,stage:e.stage,coordinator:e.coordinator,createdAt:e.createdAt,callbackDue:e.callbackDue,screened:e.screened,assessed:e.assessed,complexity:e.complexity,carePlanCreated:false,quotes:[],agreement:'Not sent' as const,paymentVerified:false,retainerCents:0,spentCents:0,legalHold:false,messages:[]})),nurses:cc?s.nurses:[],shifts:cc?s.shifts.filter(x=>ids.has(x.episodeId)):[],tasks:s.tasks.filter(x=>ids.has(x.episodeId)),timesheets:cc?s.timesheets.filter(x=>ids.has(x.episodeId)):[],audit:s.audit.filter(x=>x.actor===a.id).map(({at,actor,action,record})=>({at,actor,action,record}))};}
export function execute(s:State,a:Actor,c:Command,now=new Date().toISOString()){
 let record=c.id??'',before:unknown,after:unknown;let warning:string|undefined;
 if(c.type==='createLead'){
  const year=now.slice(0,4),n=Math.max(0,...s.episodes.filter(e=>e.id.startsWith(`EOC-${year}-`)).map(e=>Number(e.id.split('-').at(-1))))+1;
  const e=blankEpisode(`EOC-${year}-${String(n).padStart(4,'0')}`,txt(c.name),now);e.phone=txt(c.phone,40);e.zip=txt(c.zip,10);requireRule(/^\d{5}(-\d{4})?$/.test(e.zip),'Use a five-digit US demo ZIP.');e.address=txt(c.address,180);e.source=txt(c.source,30);requireRule(['Phone','Web','Email','Partner'].includes(e.source),'Invalid lead source.');e.consent=bool(c.consent);s.episodes.push(e);record=e.id;after=e;
 }else{
  const e=s.episodes.find(e=>e.id===c.id);requireRule(e&&canRead(a,e),'Episode not found or outside your scope.');before=structuredClone(e);
  switch(c.type){
   case 'screen':requireRule(e.stage==='Intake','Only intake episodes can be screened.');e.screened=true;transition(e,'Discovery');break;
   case 'assess':requireRule(e.stage==='Discovery','Assessment requires Discovery.');requireRule(['Green','Yellow','Red'].includes(String(c.complexity)),'Choose a complexity band.');e.assessed=true;e.complexity=c.complexity as Episode['complexity'];break;
   case 'quote':requireCC(a,e);e.quotes.push(createQuote(e,c.tier as Tier,num(c.hours),num(c.nteCents),now));if(e.stage==='Discovery')transition(e,'Quoted');break;
   case 'sendAgreement':requireCC(a,e);requireRule(e.stage==='Quoted'&&e.agreement==='Not sent'&&currentQuote(e),'A draft quotation is required.');e.agreement='Sent';break;
   case 'demoSign':requireCC(a,e);requireRule(e.stage==='Quoted'&&e.agreement==='Sent','Send the agreement first.');fakeSignature(e);transition(e,'Contracted');break;
   case 'demoPayment':requireCC(a,e);requireRule(e.stage==='Contracted','Funding requires a contracted episode.');fakePayment(e,bool(c.verified),num(c.amountCents));break;
   case 'demoCarePlan':requireCC(a,e);requireRule(e.stage==='Contracted','Care preparation requires a contract.');fakeClinicalFlag(e);break;
   case 'transition':requireCC(a,e);requireRule(['Active','Paused','Closed'].includes(String(c.target)),'Unsupported transition.');transition(e,c.target as Stage);break;
   case 'shift':{requireCC(a,e);const n=s.nurses.find(n=>n.id===c.nurseId);requireRule(n,'Nurse not found.');const start=txt(c.start),end=txt(c.end);warning=validateShift(e,n,start,end,s.shifts)??undefined;const shift={id:randomUUID(),episodeId:e.id,nurseId:n.id,start:new Date(start).toISOString(),end:new Date(end).toISOString(),replacementRequired:bool(c.replacementRequired)};s.shifts.push(shift);record=shift.id;after=shift;break;}
   case 'task':{requireCC(a,e);const task={id:randomUUID(),episodeId:e.id,title:txt(c.title),due:new Date(txt(c.due)).toISOString(),done:false};requireRule(!clinicalWarning(task.title),'Use operational task text only.');s.tasks.push(task);record=task.id;after=task;break;}
   case 'taskDone':{const t=s.tasks.find(t=>t.id===c.taskId&&t.episodeId===e.id);requireRule(t,'Task not found.');requireCC(a,e);before=structuredClone(t);t.done=true;record=t.id;after=t;break;}
   case 'message':{requireCC(a,e);requireRule(e.stage==='Active'||e.stage==='Paused','Channel available during ongoing care.');const body=txt(c.body,500);const flagged=clinicalWarning(body);requireRule(!flagged,'Clinical keyword detected. Please remove clinical content before saving.');e.messages.push({by:a.id,body,at:now,warning:false});break;}
   case 'resolveException':case 'finalSignoff':{requireCC(a,e);const t=s.timesheets.find(t=>t.id===c.timesheetId&&t.episodeId===e.id);requireRule(t,'Timesheet not found.');before=structuredClone(t);if(c.type==='resolveException'){requireRule(t.exception&&!t.ccApproved,'No open exception.');t.exception=false;}else{requireRule(!t.ccApproved,'Already signed off.');finalSignoff(t);}record=t.id;after=t;break;}
   default:throw new Error('Unsupported action.');
  }after??=e;
 }
 s.audit.push({at:now,actor:c.type.startsWith('demo')?'fake-vendor (requested by '+a.id+')':a.id,action:c.type,record,before:before===undefined?undefined:structuredClone(before),after:structuredClone(after)});return {record,warning};
}
