import { getStore } from '@netlify/blobs';
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { analyseCSV } from './analysis.mjs';
const requests = getStore('skyline-data-intelligence-requests');
const jobs = getStore('skyline-data-intelligence-jobs');
const files = getStore('skyline-data-intelligence-files');
const accounts = getStore('skyline-data-intelligence-accounts');
const sessions = getStore('skyline-data-intelligence-sessions');
const controls = getStore('skyline-data-intelligence-security');
const RETENTION_DAYS = Math.max(7, Math.min(365, Number(process.env.DATA_RETENTION_DAYS || 90)));
const hour = 60 * 60 * 1000;
async function rateLimit(req, bucket, max, windowMs) {
  const forwarded = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for') || 'unknown';
  const ip = String(forwarded).split(',')[0].trim().slice(0,100);
  const key = `rate:${sha(`${bucket}:${ip}`)}`;
  const t = Date.now();
  const old = await controls.get(key, { type: 'json' }).catch(() => null);
  const events = (old?.events || []).filter(x => Number(x) > t - windowMs);
  if (events.length >= max) return false;
  events.push(t);
  await controls.setJSON(key, { events, expires_at: t + windowMs });
  return true;
}
async function rateLimitContact(bucket, contact, max, windowMs) {
  const key = `rate:${sha(`${bucket}:${String(contact).toLowerCase()}`)}`;
  const t = Date.now();
  const old = await controls.get(key, { type: 'json' }).catch(() => null);
  const events = (old?.events || []).filter(x => Number(x) > t - windowMs);
  if (events.length >= max) return false;
  events.push(t); await controls.setJSON(key, { events, expires_at: t + windowMs }); return true;
}
async function sendResetEmail(email, token) {
  const apiKey = process.env.RESEND_API_KEY, from = process.env.FROM_EMAIL;
  if (!apiKey || !from) throw new Error('Password recovery email is not configured.');
  const base = (process.env.PUBLIC_SITE_URL || process.env.URL || '').replace(/\/$/, '');
  if (!base) throw new Error('PUBLIC_SITE_URL is not configured.');
  const link = `${base}/?resetToken=${encodeURIComponent(token)}`;
  const resp = await fetch('https://api.resend.com/emails', { method:'POST', headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':'application/json'}, body:JSON.stringify({from,to:[email],subject:'Reset your Skyline Data Intelligence Pro password',text:`We received a request to reset your password. This link expires in 30 minutes and can be used once:\n\n${link}\n\nIf you did not request this, ignore this email.`}) });
  if (!resp.ok) throw new Error('Recovery email provider rejected the request.');
}

const now = () => new Date().toISOString();
const clean = (x,n=500) => String(x ?? '').trim().slice(0,n);
const sha = s => createHash('sha256').update(s).digest('hex');
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
async function getRequest(id){return await requests.get(`request:${id}`,{type:'json'});}
async function saveRequest(r){await requests.setJSON(`request:${r.id}`,r);}
async function getJob(id){return await jobs.get(`job:${id}`,{type:'json'});}
async function saveJob(j){await jobs.setJSON(`job:${j.id}`,j);}
function passwordHash(password, salt=randomBytes(16).toString('hex')) { return `${salt}:${scryptSync(password,salt,64).toString('hex')}`; }
function passwordMatches(password, stored) { try { const [salt,hex]=String(stored||'').split(':'); if(!salt||!hex)return false; const a=scryptSync(password,salt,64),b=Buffer.from(hex,'hex'); return a.length===b.length&&timingSafeEqual(a,b); } catch { return false; } }
function bearer(req){return (req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'').trim();}
async function createSession(user){const token=randomBytes(32).toString('hex');await sessions.setJSON(`session:${sha(token)}`,{...user,created_at:now(),expires_at:Date.now()+7*24*60*60*1000});return token;}
async function sessionFor(req,role){const token=bearer(req);if(!token)return null;const s=await sessions.get(`session:${sha(token)}`,{type:'json'});if(!s||s.expires_at<Date.now()||(role&&s.role!==role))return null;return s;}
async function authorizedAdmin(req){return !!(await sessionFor(req,'admin'));}
async function authorizedClient(req){return await sessionFor(req,'client');}
async function requestWithKey(id,key){const r=await getRequest(id);return r&&sha(key)===r.access_key_hash?r:null;}
export default async (req) => {
 try {
  const u=new URL(req.url), route=u.searchParams.get('route')||'/';
  const path=new URL(route,'https://local.invalid').pathname;
  const q=new URL(route,'https://local.invalid').searchParams;
  if (req.method !== 'OPTIONS') {
   const globalOK = await rateLimit(req, 'global', 180, 60 * 1000);
   if (!globalOK) return json({error:'Too many requests from this connection. Wait a minute and try again.'},429);
   if (['/api/auth/register','/api/auth/login','/api/admin/login','/api/auth/recovery','/api/auth/reset'].includes(path)) {
    const limit = await rateLimit(req, `auth:${path}`, path==='/api/auth/register'?5:8, path==='/api/auth/register'?hour:15*60*1000);
    if (!limit) return json({error:'Too many attempts. Please wait before trying again.'},429);
   }
  }
  if(path==='/api/auth/register'&&req.method==='POST'){
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const name=clean(b.name,120),contact=clean(b.contact,180).toLowerCase(),password=String(b.password||'');
   if(!name||!contact||password.length<10)return json({error:'Name, email/phone, and a password of at least 10 characters are required.'},400);
   if(!/[a-zA-Z0-9]/.test(contact)||!contact.includes('@')&&!/^[+0-9 ()-]{7,25}$/.test(contact))return json({error:'Enter a valid email address or phone number.'},400);
   if (!(await rateLimitContact('register-contact', contact, 3, 24*hour))) return json({error:'Too many registration attempts for this contact. Try again later.'},429);
   const key=`account:${sha(contact)}`;if(await accounts.get(key,{type:'json'}))return json({error:'An account with that email or phone already exists. Please sign in.'},409);
   const user={id:randomBytes(12).toString('hex'),name,contact,password_hash:passwordHash(password),role:'client',created_at:now(),last_login_at:now()};await accounts.setJSON(key,user);
   const token=await createSession({id:user.id,name:user.name,contact:user.contact,role:'client'});return json({token,user:{id:user.id,name:user.name,contact:user.contact,role:'client'}},201);
  }
  if(path==='/api/auth/login'&&req.method==='POST'){
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);const contact=clean(b.contact,180).toLowerCase(),password=String(b.password||'');
   const user=await accounts.get(`account:${sha(contact)}`,{type:'json'});if(!user||!passwordMatches(password,user.password_hash))return json({error:'Invalid login details.'},401);
   user.last_login_at=now();await accounts.setJSON(`account:${sha(contact)}`,user);const token=await createSession({id:user.id,name:user.name,contact:user.contact,role:'client'});return json({token,user:{id:user.id,name:user.name,contact:user.contact,role:'client'}});
  }
  if(path==='/api/admin/login'&&req.method==='POST'){
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const username=String(process.env.ADMIN_USERNAME||''),password=String(process.env.ADMIN_PASSWORD||'');
   if(!username||!password||String(b.username||'')!==username){return json({error:'Invalid administrator login. Check Netlify ADMIN_USERNAME and ADMIN_PASSWORD variables.'},401);}
   const a=Buffer.from(String(b.password||'')),z=Buffer.from(password);if(a.length!==z.length||!timingSafeEqual(a,z))return json({error:'Invalid administrator login.'},401);
   const token=await createSession({id:'site-admin',name:'Administrator',role:'admin'});return json({token,user:{name:'Administrator',role:'admin'}});
  }
  if(path==='/api/auth/recovery'&&req.method==='POST'){
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const contact=clean(b.contact,180).toLowerCase();
   if(!contact || !contact.includes('@')) return json({message:'If this is a registered email account, recovery instructions will be sent when email recovery is configured.'});
   if(!(await rateLimitContact('recovery-contact',contact,3,hour))) return json({error:'Too many recovery requests. Try again later.'},429);
   const user=await accounts.get(`account:${sha(contact)}`,{type:'json'});
   // Return the same public response whether or not the account exists.
   if(user){
    const token=randomBytes(32).toString('hex');
    await controls.setJSON(`reset:${sha(token)}`,{account_key:`account:${sha(contact)}`,created_at:now(),expires_at:Date.now()+30*60*1000});
    try{await sendResetEmail(contact,token);}catch(e){await controls.delete(`reset:${sha(token)}`);return json({error:'Password recovery email is not ready. The site owner must configure RESEND_API_KEY, FROM_EMAIL and PUBLIC_SITE_URL in Netlify.'},503);}
   }
   return json({message:'If the email belongs to an account, a password reset link will be sent. Check your inbox and spam folder.'});
  }
  if(path==='/api/auth/reset'&&req.method==='POST'){
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const token=clean(b.token,200),password=String(b.password||'');
   if(!token||password.length<10)return json({error:'A valid reset link and a password of at least 10 characters are required.'},400);
   const resetKey=`reset:${sha(token)}`,record=await controls.get(resetKey,{type:'json'});
   if(!record||Number(record.expires_at)<Date.now())return json({error:'This reset link is invalid or expired. Request a new one.'},400);
   const user=await accounts.get(record.account_key,{type:'json'});if(!user)return json({error:'Account not found. Request a new reset link.'},400);
   user.password_hash=passwordHash(password);user.password_changed_at=now();await accounts.setJSON(record.account_key,user);await controls.delete(resetKey);
   const list=await sessions.list({prefix:'session:'});for(const item of list.blobs||[]){const ss=await sessions.get(item.key,{type:'json'}).catch(()=>null);if(ss&&ss.id===user.id)await sessions.delete(item.key);}
   return json({ok:true,message:'Password updated. Please sign in with your new password.'});
  }
  if(path==='/api/auth/me'&&req.method==='GET'){const s=await sessionFor(req);if(!s)return json({error:'Please sign in again.'},401);return json({user:{id:s.id,name:s.name,contact:s.contact,role:s.role}});}
  if(path==='/api/auth/logout'&&req.method==='POST'){const token=bearer(req);if(token)await sessions.delete(`session:${sha(token)}`);return json({ok:true});}
  if(path==='/api/client/requests'&&req.method==='GET'){
   const user=await authorizedClient(req);if(!user)return json({error:'Client login required.'},401);
   const listing=await requests.list({prefix:'request:'}),own=[];for(const item of listing.blobs||[]){const r=await requests.get(item.key,{type:'json'});if(r&&r.client_id===user.id)own.push({id:r.id,name:r.name,contact:r.contact,problem:r.problem,service:r.service,status:r.status,payment_ref:r.payment_ref,created_at:r.created_at});}
   own.sort((a,b)=>b.created_at.localeCompare(a.created_at));return json({requests:own.slice(0,100)});
  }
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization,X-Admin-Token','Access-Control-Allow-Origin':'*'}});
  if(path==='/api/requests'&&req.method==='POST'){
   const client=await authorizedClient(req);if(!client)return json({error:'Please register or sign in before submitting an analysis request.'},401);
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const name=clean(b.name,120),contact=clean(b.contact,180),problem=clean(b.problem,5000),service=clean(b.service,20);
   if(!name||!problem)return json({error:'Name and problem are required.'},400);
   if(!['standard','advanced','research'].includes(service))return json({error:'Invalid service.'},400);
   const id=randomBytes(6).toString('hex').toUpperCase(),accessKey=randomBytes(24).toString('hex');
   await saveRequest({id,client_id:client.id,name,contact:contact||client.contact,problem,service,status:'awaiting_reference',payment_ref:'',access_key_hash:sha(accessKey),created_at:now(),updated_at:now(),reviewed_at:null});
   return json({id,accessKey,status:'awaiting_reference'},201);
  }
  if(path==='/api/payment-reference'&&req.method==='POST'){
   if(!(await rateLimit(req,'payment-reference',10,hour)))return json({error:'Too many payment-reference submissions. Try again later.'},429);
   const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const id=clean(b.id,30),key=clean(b.accessKey,100),ref=clean(b.paymentRef,120);if(!id||!key||!ref)return json({error:'Request ID, access key and payment reference are required.'},400);
   const r=await requestWithKey(id,key);if(!r)return json({error:'Request not found or access key invalid.'},404);if(!['awaiting_reference','pending'].includes(r.status))return json({error:'This request has already been reviewed.'},409);
   const listing=await requests.list({prefix:'request:'});for(const item of listing.blobs||[]){const other=await requests.get(item.key,{type:'json'});if(other&&other.id!==id&&other.payment_ref&&other.payment_ref.toLowerCase()===ref.toLowerCase())return json({error:'This payment reference is already attached to another request.'},409);}
   r.payment_ref=ref;r.status='pending';r.updated_at=now();await saveRequest(r);return json({ok:true,status:'pending'});
  }
  if(path==='/api/status'&&req.method==='GET'){
   const r=await requestWithKey(clean(q.get('id'),30),clean(q.get('key'),100));if(!r)return json({error:'Request not found or access key invalid.'},404);return json({status:r.status});
  }
  if(path==='/api/admin/requests'&&req.method==='GET'){
   if(!(await authorizedAdmin(req)))return json({error:'Administrator login required.'},401);
   const listing=await requests.list({prefix:'request:'}),pending=[];for(const item of listing.blobs||[]){const r=await requests.get(item.key,{type:'json'});if(r&&['pending','awaiting_reference'].includes(r.status))pending.push({id:r.id,name:r.name,contact:r.contact,problem:r.problem,service:r.service,payment_ref:r.payment_ref,status:r.status,created_at:r.created_at});}
   pending.sort((a,b)=>a.created_at.localeCompare(b.created_at));return json({requests:pending.slice(0,200)});
  }
  if(path==='/api/admin/decision'&&req.method==='POST'){
   if(!(await authorizedAdmin(req)))return json({error:'Administrator login required.'},401);const b=await req.json().catch(()=>null);if(!b)return json({error:'Invalid JSON.'},400);
   const id=clean(b.id,30),decision=clean(b.decision,10);if(!id||!['approve','reject'].includes(decision))return json({error:'Valid request ID and decision required.'},400);
   const r=await getRequest(id);if(!r||r.status!=='pending'||!r.payment_ref)return json({error:'Request not found, payment reference missing, or request already reviewed.'},404);
   r.status=decision==='approve'?'approved':'rejected';r.reviewed_at=now();r.updated_at=now();await saveRequest(r);return json({ok:true,status:r.status});
  }
  if(path==='/api/jobs'&&req.method==='POST'){
   if(!(await rateLimit(req,'analysis-job',5,hour)))return json({error:'Analysis job limit reached for this connection. Try again later.'},429);
   const form=await req.formData().catch(()=>null);if(!form)return json({error:'Expected multipart form data.'},400);
   const id=clean(form.get('requestId'),30),key=clean(form.get('accessKey'),100),target=clean(form.get('target'),150),file=form.get('dataset');
   if(!file||typeof file.arrayBuffer!=='function')return json({error:'Choose a CSV dataset.'},400);
   const r=await requestWithKey(id,key);if(!r)return json({error:'Request not found or access key invalid.'},403);if(r.status!=='approved')return json({error:'Payment has not been approved. Server analysis is locked.'},403);
   if(!/\.csv$/i.test(file.name||'')&&file.type!=='text/csv'&&file.type!=='application/vnd.ms-excel')return json({error:'Upload a CSV file only.'},400);
   if(file.size<1||file.size>4*1024*1024)return json({error:'For this Netlify starter, CSV files must be 4 MB or smaller because serverless upload limits vary by plan.'},413);
   const jobId=randomBytes(10).toString('hex').toUpperCase(),bytes=Buffer.from(await file.arrayBuffer());
   await files.set(`dataset:${jobId}`,bytes.toString('base64'));
   await saveJob({id:jobId,request_id:id,status:'queued',target,created_at:now(),updated_at:now(),error:null,result_key:null});
   const siteUrl=process.env.URL||process.env.DEPLOY_PRIME_URL;
   if(!siteUrl||!process.env.INTERNAL_JOB_TOKEN){await files.delete(`dataset:${jobId}`);await jobs.delete(`job:${jobId}`);return json({error:'Background processing is not configured. Set INTERNAL_JOB_TOKEN and ensure the Netlify site URL is available.'},500);}
   try{const trigger=await fetch(`${siteUrl.replace(/\/$/,'')}/.netlify/functions/process-job-background`,{method:'POST',headers:{'content-type':'application/json','x-internal-token':process.env.INTERNAL_JOB_TOKEN},body:JSON.stringify({jobId,requestId:id})});if(!trigger.ok&&trigger.status!==202)throw new Error(`Background function returned ${trigger.status}`);}catch(e){await files.delete(`dataset:${jobId}`);await jobs.delete(`job:${jobId}`);return json({error:'Could not start background processing. Check Netlify function deployment and INTERNAL_JOB_TOKEN.'},502);}
   return json({jobId,status:'queued',message:'Dataset securely stored. Netlify background function has been triggered.'},202);
  }
  if(path==='/api/jobs/status'&&req.method==='GET'){
   const id=clean(q.get('id'),30),key=clean(q.get('key'),100),jobId=clean(q.get('jobId'),30),r=await requestWithKey(id,key);if(!r)return json({error:'Request not found or access key invalid.'},403);if(r.status!=='approved')return json({error:'Payment approval is no longer active.'},403);const j=await getJob(jobId);if(!j||j.request_id!==id)return json({error:'Job not found.'},404);return json({job:{id:j.id,status:j.status,error:j.error,created_at:j.created_at,updated_at:j.updated_at}});
  }
  if(path==='/api/jobs/result'&&req.method==='GET'){
   const id=clean(q.get('id'),30),key=clean(q.get('key'),100),jobId=clean(q.get('jobId'),30),r=await requestWithKey(id,key);if(!r)return json({error:'Request not found or access key invalid.'},403);if(r.status!=='approved')return json({error:'Payment approval is no longer active.'},403);const j=await getJob(jobId);if(!j||j.request_id!==id)return json({error:'Job not found.'},404);if(j.status!=='completed'||!j.result_key)return json({error:'Analysis is not complete yet.'},409);const result=await files.get(j.result_key,{type:'json'});if(!result)return json({error:'Result file is missing.'},404);return json(result);
  }
  return json({error:'API route not found.'},404);
 } catch(e) { console.error('Skyline API failure:', clean(e?.message||'Unknown error',300)); return json({error:'A server error occurred. Please try again later.'},500); }
};
