// Vercel Node function. Keep the feed address in server configuration.
// Do not send client IP headers, cookies, search strings or credentials upstream.
module.exports = async function live(req, res) {
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  const send=(code,data)=>{res.statusCode=code;res.end(JSON.stringify(data))};
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'GET required'})}
  let target;
  try{
    target=new URL(process.env.INK_FEED_URL);
    if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||target.pathname!=='/api/live')
      throw Error('Invalid feed');
  }catch{return send(503,{error:'Configure INK_FEED_URL'})}
  const incoming=new URL(req.url,'https://site.invalid').searchParams;
  for(const key of ['status','cached','version','after','offset']){
    const raw=incoming.get(key);
    if(raw===null)continue;
    if(!/^(?:-1|\d{1,12})$/.test(raw) || (raw==='-1'&&key!=='version'))return send(400,{error:'Invalid query'});
    target.searchParams.set(key,raw);
  }
  try {
    const r=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(24500),headers:{Accept:'application/json'}});
    if(!r.ok)throw Error('Feed unavailable');
    const data=await r.json();
    if(data?.chainId!==57073 || !Number.isSafeInteger(data.block) || !Number.isSafeInteger(data.version))throw Error('Invalid response');
    return send(200,data);
  } catch {return send(502,{error:'Feed unavailable'})}
};
