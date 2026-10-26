import { getStore } from '@netlify/blobs';
import { analyseCSV } from './analysis.mjs';
const requests=getStore('skyline-data-intelligence-requests');
const jobs=getStore('skyline-data-intelligence-jobs');
const files=getStore('skyline-data-intelligence-files');
const now=()=>new Date().toISOString();
const clean=(x,n=500)=>String(x??'').trim().slice(0,n);
export default async (req)=>{
 const expected=process.env.INTERNAL_JOB_TOKEN||'', supplied=req.headers.get('x-internal-token')||'';
 if(!expected||supplied!==expected)return new Response('Unauthorized',{status:401});
 const b=await req.json().catch(()=>null);if(!b?.jobId||!b?.requestId)return new Response('Invalid job',{status:400});
 const job=await jobs.get(`job:${b.jobId}`,{type:'json'});if(!job||job.request_id!==b.requestId)return new Response('Job not found',{status:404});
 try{
  const request=await requests.get(`request:${b.requestId}`,{type:'json'});
  if(!request||request.status!=='approved'){job.status='cancelled';job.error='Payment approval missing or revoked';job.updated_at=now();await jobs.setJSON(`job:${job.id}`,job);await files.delete(`dataset:${job.id}`);return new Response('Cancelled',{status:200});}
  job.status='processing';job.updated_at=now();await jobs.setJSON(`job:${job.id}`,job);
  const encoded=await files.get(`dataset:${job.id}`);if(!encoded)throw new Error('Uploaded dataset is missing.');
  const csv=Buffer.from(encoded,'base64').toString('utf8');const result=analyseCSV(csv,job.target);
  // Check payment again immediately before publishing the result.
  const latest=await requests.get(`request:${b.requestId}`,{type:'json'});if(!latest||latest.status!=='approved')throw new Error('Payment approval was revoked during processing.');
  result.engine='Skyline Data Intelligence Pro — Netlify server-side engine';
  const resultKey=`result:${job.id}`;await files.setJSON(resultKey,result);job.status='completed';job.result_key=resultKey;job.updated_at=now();await jobs.setJSON(`job:${job.id}`,job);await files.delete(`dataset:${job.id}`);
  return new Response('Completed',{status:200});
 }catch(e){job.status='failed';job.error=clean(e?.message||'Processing failed',500);job.updated_at=now();await jobs.setJSON(`job:${job.id}`,job);await files.delete(`dataset:${job.id}`).catch(()=>{});return new Response('Failed',{status:200});}
};
