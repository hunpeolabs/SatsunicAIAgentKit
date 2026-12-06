async function proxy(request,{params}){
 const {path}=await params;const base=process.env.API_ORIGIN||'http://127.0.0.1:8858';const url=new URL(request.url);const upstream=await fetch(`${base}/api/${path.join('/')}${url.search}`,{method:request.method,headers:{'content-type':'application/json'},body:['GET','HEAD'].includes(request.method)?undefined:await request.text(),cache:'no-store'});
 return new Response(await upstream.text(),{status:upstream.status,headers:{'content-type':upstream.headers.get('content-type')||'application/json','cache-control':'no-store'}})
}
export {proxy as GET,proxy as POST,proxy as PUT,proxy as DELETE};
