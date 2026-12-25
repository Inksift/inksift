// Public, read-only Ink feed. The worker derives records from chain data only.
import { feed, refresh } from './lib/ink/indexer.mjs';

export default {
  async fetch(request,env) {
    const headers={'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff'};
    const reply=(data,status=200)=>Response.json(data,{status,headers});
    const {pathname,searchParams}=new URL(request.url);
    if(pathname!=='/api/live')return reply({error:'Not found'},404);
    if(request.method!=='GET')return reply({error:'GET required'},405);
    if(!env.DB)return reply({error:'Missing DB binding'},503);
    try {return reply(await feed(env.DB,searchParams))}
    catch {return reply({error:'Feed temporarily unavailable'},503)}
  },
  async scheduled(_event,env,ctx) {
    if(!env.DB)throw Error('Missing DB binding');
    ctx.waitUntil(refresh(env.DB));
  }
};
