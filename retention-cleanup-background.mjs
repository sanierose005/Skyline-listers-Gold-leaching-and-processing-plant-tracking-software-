export const config = { schedule: "0 3 * * *" };
import { getStore } from '@netlify/blobs';
const requests=getStore('skyline-data-intelligence-requests');
const jobs=getStore('skyline-data-intelligence-jobs');
const files=getStore('skyline-data-intelligence-files');
const sessions=getStore('skyline-data-intelligence-sessions');
const accounts=getStore('skyline-data-intelligence-accounts');
const controls=getStore('skyline-data-intelligence-security');
const now=Date.now();
const days=Math.max(7,Math.min(365,Number(process.env.DATA_RETENTION_DAYS||90)));
const cutoff=now-days*24*60*60*1000;
const older=(v)=>{const t=Date.parse(v||'');return Number.isFinite(t)&&t<cutoff;};
export default async()=>{
 let deletedRequests=0,deletedJobs=0,deletedSessions=0,deletedTemp=0;
 const reqList=await requests.list({prefix:'request:'});
 for(const item of reqList.blobs||[]){
  const r=await requests.get(item.key,{type:'json'}).catch(()=>null);
  if(r&&older(r.created_at)){
   const all=await jobs.list({prefix:'job:'});
   for(const ji of all.blobs||[]){const j=await jobs.get(ji.key,{type:'json'}).catch(()=>null);if(j&&j.request_id===r.id){if(j.result_key)await files.delete(j.result_key).catch(()=>{});await files.delete(`dataset:${j.id}`).catch(()=>{});await jobs.delete(ji.key);deletedJobs++;}}
   await requests.delete(item.key);deletedRequests++;
  }
 }
 const jobList=await jobs.list({prefix:'job:'});
 for(const item of jobList.blobs||[]){const j=await jobs.get(item.key,{type:'json'}).catch(()=>null);if(j&&older(j.created_at)){if(j.result_key)await files.delete(j.result_key).catch(()=>{});await files.delete(`dataset:${j.id}`).catch(()=>{});await jobs.delete(item.key);deletedJobs++;}}
 const sessionList=await sessions.list({prefix:'session:'});
 for(const item of sessionList.blobs||[]){const s=await sessions.get(item.key,{type:'json'}).catch(()=>null);if(!s||Number(s.expires_at)<now){await sessions.delete(item.key).catch(()=>{});deletedSessions++;}}
 // Expired rate-limit counters and one-time password reset tokens are disposable.
 const ctlList=await controls.list();
 for(const item of ctlList.blobs||[]){if(!item.key.startsWith('rate:')&&!item.key.startsWith('reset:'))continue;const v=await controls.get(item.key,{type:'json'}).catch(()=>null);if(!v||Number(v.expires_at)<now){await controls.delete(item.key).catch(()=>{});deletedTemp++;}}
 console.log(JSON.stringify({event:'retention_cleanup',retention_days:days,deletedRequests,deletedJobs,deletedSessions,deletedTemp,at:new Date().toISOString()}));
 return new Response('Retention cleanup completed',{status:200});
};
