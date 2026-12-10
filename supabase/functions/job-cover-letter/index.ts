import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
async function requirePro(req:Request):Promise<Response|null>{
 const auth=req.headers.get("Authorization");if(!auth)return json({error:"Sign in required",code:"AUTH_REQUIRED"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!anon||!service)return json({error:"Supabase configuration missing"},503);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});const {data:{user}}=await userClient.auth.getUser();if(!user)return json({error:"Sign in required",code:"AUTH_REQUIRED"},401);
 const admin=createClient(url,service);const [{data:profile},{data:isAdmin}]=await Promise.all([admin.from("profiles").select("subscription_tier,is_premium,trial_active,trial_ends_at").eq("id",user.id).maybeSingle(),admin.rpc("has_role",{_user_id:user.id,_role:"admin"})]);
 const trial=Boolean(profile?.trial_active)&&(!profile?.trial_ends_at||new Date(profile.trial_ends_at).getTime()>Date.now());if(!(Boolean(isAdmin)||Boolean(profile?.is_premium)||["pro","business"].includes(profile?.subscription_tier??"")||trial))return json({error:"This workflow is included with AI Hustle Hub Premium",code:"UPGRADE_REQUIRED",required:"pro"},403);
 const {data:usage,error}=await admin.rpc("check_and_increment_usage_v2",{p_user_id:user.id,p_tool_id:"job-cover-letter",p_required_plan:"pro"});if(error)return json({error:"Could not verify your Premium allowance"},500);if(usage&&!usage.allowed){const code=usage.code||"UPGRADE_REQUIRED";return json({error:usage.error||"Premium allowance reached",code,required:usage.required,trial_available:usage.trial_available},code==="UPGRADE_REQUIRED"||code==="TRIAL_EXHAUSTED"?403:429);}
 return null;
}
type Provider={name:string,url:string,model:string,key:string};
function providers():Provider[]{const list:Provider[]=[];const lovable=Deno.env.get("LOVABLE_API_KEY")?.trim(),groq=Deno.env.get("GROQ_API_KEY")?.trim(),together=Deno.env.get("TOGETHER_API_KEY")?.trim();if(lovable?.startsWith("sk_"))list.push({name:"lovable",url:"https://ai.gateway.lovable.dev/v1/chat/completions",model:"openai/gpt-5-mini",key:lovable});if(groq)list.push({name:"groq",url:"https://api.groq.com/openai/v1/chat/completions",model:"llama-3.3-70b-versatile",key:groq});if(together)list.push({name:"together",url:"https://api.together.xyz/v1/chat/completions",model:"meta-llama/Llama-3.3-70B-Instruct-Turbo",key:together});return list;}
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response(null,{headers:corsHeaders});if(req.method!=="POST")return json({error:"POST required"},405);try{
 const gate=await requirePro(req);if(gate)return gate;
 const body=await req.json(),job=body.job,cvText=typeof body.cvText==="string"?body.cvText:"";if(!job?.title||cvText.trim().length<50)return json({error:"job and a usable cvText are required"},400);
 const fullName=String(body.fullName||"").slice(0,120),tone=String(body.tone||"Professional").slice(0,50);
 const system=`You write tailored, specific job application cover letters. Output only the letter in plain text, 250-380 words, ${tone} tone. Connect the candidate's real experience from their CV to the job's requirements with concrete examples. Never invent employers, degrees or numbers not in the CV. Do not use placeholders. Sign off with the candidate's name.`;
 const input=`JOB TITLE: ${String(job.title).slice(0,180)}\nCOMPANY: ${String(job.company??"Unknown").slice(0,180)}\nLOCATION: ${String(job.location??"").slice(0,180)}\nJOB DESCRIPTION:\n${String(job.description??"").slice(0,4000)}\n\nCANDIDATE NAME: ${fullName||"(use name from CV)"}\nCANDIDATE CV:\n${cvText.slice(0,9000)}`;
 const available=providers();if(!available.length)return json({error:"No valid AI provider is configured in Supabase. Add LOVABLE_API_KEY (sk_...), GROQ_API_KEY or TOGETHER_API_KEY to Edge Function secrets.",code:"AI_PROVIDER_NOT_CONFIGURED"},503);
 const failures:string[]=[];
 for(const p of available){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),35000);try{
  const res=await fetch(p.url,{method:"POST",signal:controller.signal,headers:{Authorization:`Bearer ${p.key}`,"Content-Type":"application/json"},body:JSON.stringify({model:p.model,stream:false,temperature:0.5,messages:[{role:"system",content:system},{role:"user",content:input}]})});
  if(!res.ok){failures.push(`${p.name} HTTP ${res.status}: ${(await res.text()).slice(0,180)}`);continue;}
  const data=await res.json(),letter=data.choices?.[0]?.message?.content;if(typeof letter==="string"&&letter.trim())return json({coverLetter:letter.trim(),provider:p.name});
  failures.push(`${p.name} returned empty content`);
 }catch(e){failures.push(`${p.name}: ${e instanceof Error?e.message:String(e)}`);}finally{clearTimeout(timer);}}
 console.error("[job-cover-letter] all providers failed",failures);return json({error:"All configured AI providers failed to generate the cover letter.",code:"AI_PROVIDERS_FAILED",details:failures},502);
}catch(e){console.error("job-cover-letter error",e);return json({error:e instanceof Error?e.message:"Generation failed"},500);}});