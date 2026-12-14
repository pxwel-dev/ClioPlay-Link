/** Per-page Open-Meteo rate-limit guard. No automatic retries or persistent telemetry. */
export function weatherFetchGuard(fetcher=globalThis.fetch,now=Date.now){
 let until=0;
 return async (url,options)=>{
  if(now()<until)throw Error('Weather provider cooldown');
  const response=await fetcher(url,options);
  if(response.status===429||response.status===503){
   const value=response.headers?.get('Retry-After');
   const n=value==null?NaN:Number(value),date=value==null?NaN:Date.parse(value);
   const delay=Number.isFinite(n)&&n>=0?n*1000:Number.isFinite(date)?date-now():60000;
   until=Math.max(until,now()+Math.max(60000,delay));
  }
  return response;
 };
}
export const guardedWeatherFetch=weatherFetchGuard();
