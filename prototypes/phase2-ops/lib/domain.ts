// Pure Phase 2 prototype domain. Move to packages/domain when the shared foundation arrives.
export type Role='MEDICAL_ASSISTANT'|'CARE_COORDINATOR';
export type Stage='Intake'|'Discovery'|'Quoted'|'Contracted'|'Active'|'Paused'|'Closed';
export type Tier='RN'|'LPN'|'CNA';
export type Actor={id:string;role:Role};
export type Quote={version:number;hours:number;tier:Tier;rateCents:number;addonRateCents:number;addonQty:0;weeklyCents:number;nteCents:number;createdAt:string;locked:boolean};
export type Episode={id:string;name:string;phone:string;zip:string;address:string;source:string;consent:boolean;stage:Stage;coordinator:string;createdAt:string;callbackDue:string;screened:boolean;assessed:boolean;carePlanCreated:boolean;complexity:'Green'|'Yellow'|'Red'|null;quotes:Quote[];agreement:'Not sent'|'Sent'|'Signed';paymentVerified:boolean;retainerCents:number;spentCents:number;legalHold:boolean;messages:{by:string;body:string;at:string;warning:boolean}[]};
export type Nurse={id:string;name:string;tier:Tier;stage:'Bench Approved'|'Bench Hold'|'Inactive';zone:string};
export type Shift={id:string;episodeId:string;nurseId:string;start:string;end:string;replacementRequired:boolean};
export type Task={id:string;episodeId:string;title:string;due:string;done:boolean};
export type Timesheet={id:string;episodeId:string;nurseId:string;clinicalMinutes:number;nonClinicalMinutes:number;clinicalApproved:boolean;nonClinicalApproved:boolean;ccApproved:boolean;documentationComplete:boolean;exception:boolean};
export type Audit={at:string;actor:string;action:string;record:string;before?:unknown;after?:unknown};
export type State={episodes:Episode[];nurses:Nurse[];shifts:Shift[];tasks:Task[];timesheets:Timesheet[];audit:Audit[]};
export const RATES:Record<Tier,number>={RN:8500,LPN:6500,CNA:4500}; // illustrative only; not approved business rates
export const ROLES:Record<Role,Actor>={MEDICAL_ASSISTANT:{id:'demo-ma',role:'MEDICAL_ASSISTANT'},CARE_COORDINATOR:{id:'demo-cc',role:'CARE_COORDINATOR'}};
export const money=(c:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
export function requireRule(condition:unknown,message:string):asserts condition {if(!condition)throw new Error(message);}
export function canRead(a:Actor,e:Episode){return a.role==='CARE_COORDINATOR'?e.coordinator===a.id:['Intake','Discovery'].includes(e.stage);}
export function requireCC(a:Actor,e:Episode){requireRule(a.role==='CARE_COORDINATOR'&&canRead(a,e),'Care Coordinator permission and assigned episode required.');}
export function currentQuote(e:Episode){return e.quotes.at(-1);}
export function createQuote(e:Episode,tier:Tier,hours:number,nteCents:number,now:string):Quote{
 requireRule(e.stage==='Discovery'||e.stage==='Quoted','Quotation allowed only during Discovery or Quoted.');
 requireRule(e.screened&&e.assessed&&e.complexity,'Complete screening, assessment and complexity first.');
 requireRule(e.agreement==='Not sent'&&!currentQuote(e)?.locked,'Sent or signed rates cannot be edited. Signed change orders are not implemented in this MVP.');
 requireRule(Object.hasOwn(RATES,tier)&&Number.isInteger(hours)&&hours>0&&hours<=168,'Enter 1–168 whole weekly hours.');
 const weeklyCents=RATES[tier]*hours;
 requireRule(Number.isSafeInteger(nteCents)&&nteCents>=weeklyCents,'NTE cap must cover the weekly quote.');
 return {version:e.quotes.length+1,tier,hours,rateCents:RATES[tier],addonRateCents:2500,addonQty:0,weeklyCents,nteCents,createdAt:now,locked:false};
}
export function activationBlockers(e:Episode){return [!currentQuote(e)?.locked?'Locked signed rate sheet':null,e.agreement!=='Signed'?'Signed agreement':null,!e.paymentVerified?'Verified payment method':null,e.retainerCents<(currentQuote(e)?.weeklyCents??1)?'Funded retainer (demo: one quoted week)':null,!e.carePlanCreated?'Care plan created flag (demo assumption)':null].filter(Boolean) as string[];}
export function transition(e:Episode,target:Stage){
 const allowed:Record<Stage,Stage[]>={Intake:['Discovery'],Discovery:['Quoted'],Quoted:['Contracted'],Contracted:['Active'],Active:['Paused','Closed'],Paused:['Active','Closed'],Closed:[]};
 requireRule(allowed[e.stage].includes(target),`Cannot move ${e.stage} to ${target}.`);
 if(target==='Discovery')requireRule(e.screened,'Complete initial screening first.');
 if(target==='Quoted')requireRule(e.assessed&&currentQuote(e),'Assessment and quotation required.');
 if(target==='Contracted')requireRule(e.agreement==='Signed'&&currentQuote(e)?.locked,'Signed agreement required.');
 if(target==='Active')requireRule(activationBlockers(e).length===0,'Activation blocked: '+activationBlockers(e).join(', '));
 e.stage=target;
}
export function validateShift(e:Episode,n:Nurse,start:string,end:string,existing:Shift[]){
 requireRule(e.stage==='Active','Only active episodes can receive shifts in this demo.');
 requireRule(n.stage==='Bench Approved','Only Bench Approved nurses can receive assignments.');
 const s=Date.parse(start),t=Date.parse(end),hours=(t-s)/3600000;
 requireRule(Number.isFinite(hours)&&hours>=8&&hours<=16,'Shift duration must be 8–16 hours.');
 requireRule(!existing.some(x=>x.nurseId===n.id&&Date.parse(x.start)<t&&Date.parse(x.end)>s),'Nurse already has an overlapping shift.');
 return existing.filter(x=>x.nurseId===n.id&&x.episodeId===e.id).length>=6?'Review potential fatigue / long same-nurse streak.':null;
}
export function finalSignoff(t:Timesheet){requireRule(!t.exception,'Resolve the exception first.');requireRule((t.clinicalMinutes===0||t.clinicalApproved)&&(t.nonClinicalMinutes===0||t.nonClinicalApproved),'Required executive approvals are missing.');t.ccApproved=true;}
export function timesheetStatus(t:Timesheet){return t.exception?'Exception':!t.ccApproved?'In review':!t.documentationComplete?'Held for documentation':'Approved';}
export function ntePercent(e:Episode){const cap=currentQuote(e)?.nteCents??0;return cap?Math.round(e.spentCents/cap*100):0;}
export function clinicalWarning(body:string){return /\b(diagnos(?:is|ed)|medications?|vitals?|allerg(?:y|ies)|lab results?|blood pressure|clinical notes?)\b/i.test(body);}
