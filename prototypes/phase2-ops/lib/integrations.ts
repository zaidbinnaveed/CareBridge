// Synthetic adapter boundary. Replace these implementations with shared vendor interfaces.
import {currentQuote,requireRule} from './domain.ts';
import type {Episode} from './domain.ts';
export function fakeSignature(e:Episode){const q=currentQuote(e);requireRule(q&&e.agreement==='Sent','No agreement awaiting signature.');q.locked=true;e.agreement='Signed';}
export function fakePayment(e:Episode,verified:boolean,cents:number){requireRule(Number.isSafeInteger(cents)&&cents>=0,'Retainer must be a nonnegative integer in cents.');e.paymentVerified=verified;e.retainerCents=cents;}
export function fakeClinicalFlag(e:Episode){e.carePlanCreated=true;}
