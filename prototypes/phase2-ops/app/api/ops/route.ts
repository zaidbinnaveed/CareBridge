import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {ROLES,requireRule} from '../../../lib/domain';
import {execute,view} from '../../../lib/service';
import {load,save} from '../../../lib/store';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({type:z.string().max(50),id:z.string().optional()}).passthrough();
function actor(req:NextRequest){return req.cookies.get('cb-demo-role')?.value==='MA'?ROLES.MEDICAL_ASSISTANT:ROLES.CARE_COORDINATOR;}
export async function GET(req:NextRequest){try{const a=actor(req),s=load();s.audit.push({at:new Date().toISOString(),actor:a.id,action:'read scoped operational workspace',record:'workspace'});save(s);return NextResponse.json(view(s,a),{headers:{'Cache-Control':'no-store'}});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Unavailable'},{status:500});}}
export async function POST(req:NextRequest){try{const origin=req.headers.get('origin');requireRule(!origin||new URL(origin).host===req.headers.get('host'),'Cross-origin requests blocked.');const c=schema.parse(await req.json());const s=load();if(c.type==='switchRole'){requireRule(c.role==='MA'||c.role==='CC','Invalid demo role.');const a=c.role==='MA'?ROLES.MEDICAL_ASSISTANT:ROLES.CARE_COORDINATOR;s.audit.push({at:new Date().toISOString(),actor:a.id,action:'demo role selected (not authentication)',record:'session'});save(s);const response=NextResponse.json(view(s,a));response.cookies.set('cb-demo-role',String(c.role),{httpOnly:true,sameSite:'strict',path:'/'});return response;}const a=actor(req);const result=execute(s,a,c);save(s);return NextResponse.json({...view(s,a),result});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Request failed'},{status:400});}}
