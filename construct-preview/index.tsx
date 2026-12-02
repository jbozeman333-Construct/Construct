
import postgres from "postgres@3.4.7";
import { randomBytes, createHash } from "node:crypto";
const origin = Bun.env.APP_ORIGIN || "https://construct-preview-production.up.railway.app";
const db = postgres(Bun.env.DATABASE_URL, { max: 5, idle_timeout: 20, connect_timeout: 10 });
const trades = ["Electrical","Plumbing","HVAC","Carpentry","Concrete","Drywall","Painting","Roofing","Masonry","Welding","Steel","Excavation","Equipment Operation","Flooring","Tile","Fire Protection","Low Voltage","Insulation","Landscaping","General Contracting","Other"];
const roles = ["contract","hire","both"];
let initialized;
async function init() {
 await db.unsafe('CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())');
 await db.unsafe("CREATE TABLE IF NOT EXISTS profiles (account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, display_name TEXT NOT NULL DEFAULT '', headline TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'contract', trades JSONB NOT NULL DEFAULT '[]', location TEXT NOT NULL DEFAULT '', years_experience INTEGER DEFAULT 0, bio TEXT NOT NULL DEFAULT '', skills TEXT NOT NULL DEFAULT '', certifications TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', visibility BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL)');
 await db.unsafe("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, title TEXT NOT NULL, trade TEXT NOT NULL, location TEXT NOT NULL, budget_min INTEGER, budget_max INTEGER, description TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE INDEX IF NOT EXISTS password_resets_account_idx ON password_resets(account_id)");
 await db.unsafe("CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, user_a TEXT NOT NULL REFERENCES accounts(id), user_b TEXT NOT NULL REFERENCES accounts(id), created_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE(user_a,user_b))");
 await db.unsafe("CREATE TABLE IF NOT EXISTS direct_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id), sender_id TEXT NOT NULL REFERENCES accounts(id), body TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE INDEX IF NOT EXISTS direct_messages_conv ON direct_messages(conversation_id,created_at)");
 await db.unsafe("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE");
 await db.unsafe("CREATE TABLE IF NOT EXISTS login_failures (id TEXT PRIMARY KEY, account_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("ALTER TABLE projects ADD COLUMN IF NOT EXISTS start_on DATE");
 await db.unsafe("ALTER TABLE projects ADD COLUMN IF NOT EXISTS end_on DATE");
 await db.unsafe("ALTER TABLE projects ADD COLUMN IF NOT EXISTS recurrence TEXT NOT NULL DEFAULT 'once'");
 await db.unsafe("CREATE TABLE IF NOT EXISTS availability (account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, available_from DATE, preferred_location TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS schedule_blocks (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, title TEXT NOT NULL, start_on DATE NOT NULL, end_on DATE NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE INDEX IF NOT EXISTS login_failures_account_idx ON login_failures(account_hash,created_at)");
 await db.unsafe("CREATE TABLE IF NOT EXISTS email_verifications (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS credentials (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, issuing_body TEXT NOT NULL DEFAULT '', reference TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'self_reported', created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE INDEX IF NOT EXISTS credentials_owner_idx ON credentials(account_id)");
 await db.unsafe("CREATE TABLE IF NOT EXISTS offers (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, bidder_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, amount_cents BIGINT NOT NULL, scope TEXT NOT NULL, inclusions TEXT NOT NULL DEFAULT '', exclusions TEXT NOT NULL DEFAULT '', milestones TEXT NOT NULL DEFAULT '', schedule TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'submitted', last_actor TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE(project_id,bidder_id))");
 await db.unsafe("CREATE INDEX IF NOT EXISTS offers_project_idx ON offers(project_id)");
 await db.unsafe("CREATE TABLE IF NOT EXISTS offer_history (id TEXT PRIMARY KEY, offer_id TEXT NOT NULL REFERENCES offers(id) ON DELETE CASCADE, actor_id TEXT NOT NULL REFERENCES accounts(id), event_type TEXT NOT NULL, amount_cents BIGINT NOT NULL, terms JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS agreements (id TEXT PRIMARY KEY, offer_id TEXT NOT NULL UNIQUE REFERENCES offers(id), owner_id TEXT NOT NULL REFERENCES accounts(id), contractor_id TEXT NOT NULL REFERENCES accounts(id), amount_cents BIGINT NOT NULL, terms JSONB NOT NULL, platform_fee_cents BIGINT NOT NULL, status TEXT NOT NULL DEFAULT 'pending_acceptance', owner_acknowledged_at TIMESTAMPTZ, contractor_acknowledged_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, offer_id TEXT NOT NULL UNIQUE REFERENCES offers(id) ON DELETE CASCADE, owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, contractor_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, start_on DATE NOT NULL, end_on DATE NOT NULL, expires_at TIMESTAMPTZ NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS engagement_schedules (agreement_id TEXT PRIMARY KEY REFERENCES agreements(id) ON DELETE CASCADE, start_on DATE NOT NULL, end_on DATE NOT NULL, progress INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'scheduled', updated_at TIMESTAMPTZ DEFAULT NOW())");
 await db.unsafe("CREATE TABLE IF NOT EXISTS schedule_changes (id TEXT PRIMARY KEY, agreement_id TEXT NOT NULL REFERENCES agreements(id) ON DELETE CASCADE, requested_by TEXT NOT NULL REFERENCES accounts(id), start_on DATE NOT NULL, end_on DATE NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT NOW())");
}
const ready = () => initialized ||= init();
const json=(obj,status=200,headers={})=>new Response(JSON.stringify(obj),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff",...headers}});
const failure=(msg,status=400)=>json({error:msg},status);
const sha=s=>createHash("sha256").update(s).digest("hex");
const cookie=(token,expires=60*60*24*14)=>"construct_session="+token+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+expires;
const sessionToken=()=>randomBytes(32).toString("base64url");
const getCookies=req=>Object.fromEntries((req.headers.get("cookie")||"").split(";").map(x=>x.trim().split("=")).filter(x=>x.length===2));
async function userFor(req) {
 const token=getCookies(req).construct_session;
 if(!token||token.length>128) return null;
 const rows=await db.unsafe("SELECT a.id,a.email,a.email_verified,p.display_name,p.headline,p.role,p.trades,p.location,p.years_experience,p.bio,p.skills,p.certifications,p.company,p.website,p.visibility FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN profiles p ON p.account_id=a.id WHERE s.token_hash=$1 AND s.expires_at>NOW() LIMIT 1",[sha(token)]);
 return rows[0]||null;
}
const publicProfile=u=>({id:u.id,displayName:u.display_name,headline:u.headline,role:u.role,trades:u.trades,location:u.location,yearsExperience:u.years_experience,bio:u.bio,skills:u.skills,certifications:u.certifications,company:u.company,website:u.website,visibility:u.visibility});
const me=u=>({...publicProfile(u),email:u.email,emailVerified:u.email_verified===true});
const clean=(v,max=150)=>typeof v==="string"?v.trim().slice(0,max):"";
const safeTr = v => Array.isArray(v)?[...new Set(v.filter(t=>trades.includes(t)))].slice(0,12):[];
const amountCents=v=>{const n=Number(v);return Number.isFinite(n)&&n>=1&&n<=100000000&&Math.abs(Math.round(n*100)-n*100)<0.000001?Math.round(n*100):null};
const offerTerms=d=>({scope:clean(d.scope,3000),inclusions:clean(d.inclusions,1500),exclusions:clean(d.exclusions,1500),milestones:clean(d.milestones,1500),schedule:clean(d.schedule,300)});
const feeCents=n=>Math.round(n*.005);
const dateOnly=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:null;
const dateRange=d=>{const start=dateOnly(d.startOn),end=dateOnly(d.endOn);return start&&end&&end>=start&&Date.parse(end)-Date.parse(start)<=366*86400000?{start,end}:null};
async function conflictsFor(id,start,end,omitAgreement=null,omitOffer=null){
 const rows=await db.unsafe("SELECT title,start_on,end_on FROM schedule_blocks WHERE account_id=$1 AND start_on<=$3::date AND end_on>=$2::date",[id,start,end]);
 const awards=await db.unsafe("SELECT p.title,e.start_on,e.end_on FROM engagement_schedules e JOIN agreements a ON a.id=e.agreement_id JOIN offers o ON o.id=a.offer_id JOIN projects p ON p.id=o.project_id WHERE a.contractor_id=$1 AND e.status NOT IN ('completed','cancelled') AND e.start_on<=$3::date AND e.end_on>=$2::date AND ($4::text IS NULL OR e.agreement_id<>$4)",[id,start,end,omitAgreement]);
 const held=await db.unsafe("SELECT 'Reserved commitment' AS title,start_on,end_on FROM reservations WHERE contractor_id=$1 AND status='accepted' AND start_on<=$3::date AND end_on>=$2::date AND expires_at>NOW() AND ($4::text IS NULL OR offer_id<>$4)",[id,start,end,omitOffer]);
 return [...rows,...awards,...held].map(x=>({title:x.title,startOn:x.start_on,endOn:x.end_on}));
}
const ipFailures=new Map();
function allowed(req){
 const key=req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
 const entry=ipFailures.get(key);
 if(entry && Date.now()-entry.start<600000 && entry.count>=20) return false;
 return true;
}
function failed(req) {
 const key=req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
 const x=ipFailures.get(key);
 if(!x||Date.now()-x.start>=600000) ipFailures.set(key,{start:Date.now(),count:1}); else x.count++;
 if(ipFailures.size>2000) ipFailures.clear();
}
async function handle(req){
 const path=new URL(req.url).pathname;
 if(path==="/health") {try{await ready();await db.unsafe("SELECT 1");return new Response("ok")}catch{return new Response("not ready",{status:503})}}
 if(path==="/" && req.method==="GET")return new Response(PAGE,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin","content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"}});
 if(!path.startsWith("/api/"))return new Response("Not found",{status:404});
 if(req.method!=="GET"&&req.headers.get("origin")!==origin)return failure("Invalid request origin",403);
 try {await ready()}catch(e){console.error("database unavailable",e?.message);return failure("Service temporarily unavailable",503)}
 if(path==="/api/me" && req.method==="GET"){const u=await userFor(req);return u?json({user:me(u)}):failure("Please sign in",401)}
 if(path==="/api/register" && req.method==="POST"){
  if(!allowed(req))return failure("Too many requests. Try again later.",429);
  const data=await input(req);const email=clean(data.email,254).toLowerCase(),pass=data.password, name=clean(data.displayName,70);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!name||typeof pass!=="string"||pass.length<12||pass.length>128)return failure("Enter a valid email, name, and password of at least 12 characters.");
  if(!roles.includes(data.role))return failure("Choose your account type");
  const id=crypto.randomUUID(),hash=await Bun.password.hash(pass,{algorithm:"argon2id"});
  try{await db.unsafe("INSERT INTO accounts (id,email,password_hash) VALUES ($1,$2,$3)",[id,email,hash]);await db.unsafe("INSERT INTO profiles (account_id,display_name,role) VALUES ($1,$2,$3)",[id,name,data.role])}catch(e){if(e?.code==="23505")return failure("This email is already registered",409);throw e}
  const token=sessionToken();await db.unsafe("INSERT INTO sessions (token_hash,account_id,expires_at) VALUES ($1,$2,NOW()+INTERVAL '14 days')",[sha(token),id]);
  const u=await userForTokenHash(sha(token));
  return json({user:me(u)},201,{"set-cookie":cookie(token)});
 }
 if(path==="/api/login"&&req.method==="POST"){
  if(!allowed(req))return failure("Too many requests. Try again later.",429);
  const data=await input(req),email=clean(data.email,254).toLowerCase(),pass=data.password;
  if(typeof pass!=="string"||pass.length>128)return failure("Invalid credentials",401);
  const key=sha(email),attempts=await db.unsafe("SELECT COUNT(*)::int AS n FROM login_failures WHERE account_hash=$1 AND created_at>NOW()-INTERVAL '15 minutes'",[key]);
  if(attempts[0].n>=10)return failure("Too many attempts. Try again in 15 minutes.",429);
  const r=await db.unsafe("SELECT * FROM accounts WHERE email=$1 LIMIT 1",[email]);
  const valid=r.length>0&&await Bun.password.verify(pass,r[0].password_hash);
  if(!valid){failed(req);await db.unsafe("INSERT INTO login_failures(id,account_hash) VALUES($1,$2)",[crypto.randomUUID(),key]);return failure("Invalid email or password",401)}
  await db.unsafe("DELETE FROM login_failures WHERE account_hash=$1",[key]);
  const token=sessionToken();await db.unsafe("INSERT INTO sessions (token_hash,account_id,expires_at) VALUES ($1,$2,NOW()+INTERVAL '14 days')",[sha(token),r[0].id]);
  const u=await userForTokenHash(sha(token));
  return json({user:me(u)},200,{"set-cookie":cookie(token)});
 }
 if(path==="/api/password-reset-request"&&req.method==="POST"){
  if(!allowed(req))return failure("Too many attempts. Try again later.",429);
  const sender=Bun.env.RESET_EMAIL_FROM,apiKey=Bun.env.RESEND_API_KEY;
  if(!sender||!apiKey)return failure("Email password recovery is not yet available. Contact the site administrator.",503);
  const data=await input(req),email=clean(data.email,254).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return failure("Enter a valid email address");
  const ok={message:"If this email is registered, a password reset link will be sent."};
  const rows=await db.unsafe("SELECT id,email FROM accounts WHERE email=$1 LIMIT 1",[email]);
  if(!rows.length)return json(ok);
  const account=rows[0];
  const recent=await db.unsafe("SELECT COUNT(*)::int AS n FROM password_resets WHERE account_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[account.id]);
  if(recent[0].n>=3)return json(ok);
  const raw=sessionToken(),hashed=sha(raw),link=origin+"/?reset="+encodeURIComponent(raw);
  await db.unsafe("INSERT INTO password_resets (token_hash,account_id,expires_at) VALUES ($1,$2,NOW()+INTERVAL '30 minutes')",[hashed,account.id]);
  const resp=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json"},body:JSON.stringify({from:sender,to:[account.email],subject:"Reset your Construct Free Agent password",text:"Use this link to reset your Construct password. It expires in 30 minutes and works once:\n\n"+link+"\n\nIf you did not request this, you may ignore this email."})});
  if(!resp.ok){console.error("password reset email failed",resp.status);await db.unsafe("DELETE FROM password_resets WHERE token_hash=$1",[hashed]);return failure("Unable to send the reset email. Try again later.",503)}
  return json(ok);
 }
 if(path==="/api/password-reset-confirm"&&req.method==="POST"){
  if(!allowed(req))return failure("Too many attempts. Try again later.",429);
  const data=await input(req),token=data.token,pass=data.password;
  if(typeof token!=="string"||token.length<30||token.length>128||typeof pass!=="string"||pass.length<12||pass.length>128)return failure("Enter a valid reset link and password of at least 12 characters");
  const newHash=await Bun.password.hash(pass,{algorithm:"argon2id"});
  const result=await db.begin(async tx=>{
   const rows=await tx.unsafe("DELETE FROM password_resets WHERE token_hash=$1 AND expires_at>NOW() RETURNING account_id",[sha(token)]);
   if(!rows.length)return false;
   await tx.unsafe("UPDATE accounts SET password_hash=$1 WHERE id=$2",[newHash,rows[0].account_id]);
   await tx.unsafe("DELETE FROM sessions WHERE account_id=$1",[rows[0].account_id]);
   await tx.unsafe("DELETE FROM password_resets WHERE account_id=$1",[rows[0].account_id]);
   return true;
  });
  if(!result){failed(req);return failure("This reset link is invalid or expired. Request a new one.",400)}
  return json({message:"Password updated. Please sign in."});
 }

 if(path==="/api/email-verification-request"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  if(u.email_verified)return json({message:"Already verified"});
  const key=Bun.env.RESEND_API_KEY,from=Bun.env.RESET_EMAIL_FROM;
  if(!key||!from)return failure("Email delivery is not configured yet.",503);
  const n=await db.unsafe("SELECT COUNT(*)::int AS n FROM email_verifications WHERE account_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[u.id]);
  if(n[0].n>=3)return failure("Try again later",429);
  const token=sessionToken();
  await db.unsafe("INSERT INTO email_verifications(token_hash,account_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 minutes')",[sha(token),u.id]);
  const link=origin+"/?verify="+encodeURIComponent(token);
  let sent=false;
  try{const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({from,to:[u.email],subject:"Verify your Construct Free Agent email",text:"Verify your email by opening this one-time link within 30 minutes: "+link})});sent=response.ok}catch(e){console.error("email delivery failed")}
  if(!sent){await db.unsafe("DELETE FROM email_verifications WHERE token_hash=$1",[sha(token)]);return failure("Unable to send verification email",503)}
  return json({message:"Verification email sent"});
 }
 if(path==="/api/email-verification-confirm"&&req.method==="POST"){
  const d=await input(req);if(typeof d.token!=="string"||d.token.length<30||d.token.length>128)return failure("Invalid link");
  const ok=await db.begin(async tx=>{
   const rows=await tx.unsafe("DELETE FROM email_verifications WHERE token_hash=$1 AND expires_at>NOW() RETURNING account_id",[sha(d.token)]);
   if(!rows.length)return false;
   await tx.unsafe("UPDATE accounts SET email_verified=TRUE WHERE id=$1",[rows[0].account_id]);
   await tx.unsafe("DELETE FROM email_verifications WHERE account_id=$1",[rows[0].account_id]);return true;
  });
  return ok?json({message:"Email verified successfully"}):failure("Link expired or invalid",400);
 }
 if(path==="/api/credentials"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const d=await input(req),kind=clean(d.kind,30),title=clean(d.title,120),issuer=clean(d.issuer,120),reference=clean(d.reference,90);
  if(!["license","insurance","certification","business"].includes(kind)||title.length<3)return failure("Choose a type and title");
  const count=await db.unsafe("SELECT COUNT(*)::int AS n FROM credentials WHERE account_id=$1",[u.id]);
  if(count[0].n>=20)return failure("Maximum 20 credentials",429);
  await db.unsafe("INSERT INTO credentials(id,account_id,kind,title,issuing_body,reference) VALUES($1,$2,$3,$4,$5,$6)",[crypto.randomUUID(),u.id,kind,title,issuer,reference]);
  return json({message:"Saved as self-reported, not verified"},201);
 }
 if(path==="/api/credentials"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const rows=await db.unsafe("SELECT id,kind,title,issuing_body AS issuer,reference,status,created_at FROM credentials WHERE account_id=$1 ORDER BY created_at DESC LIMIT 20",[u.id]);return json({credentials:rows});
 }
 if(path==="/api/logout"&&req.method==="POST"){
  const token=getCookies(req).construct_session;if(token)await db.unsafe("DELETE FROM sessions WHERE token_hash=$1",[sha(token)]);
  return json({ok:true},200,{"set-cookie":cookie("",0)});
 }
 if(path==="/api/profile"&&req.method==="PUT"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const p=await input(req),role=roles.includes(p.role)?p.role:null;
  if(!role)return failure("Choose hire, contract, or both");
  const name=clean(p.displayName,70);if(!name)return failure("Name is required");
  const yrs=Number(p.yearsExperience);if(!Number.isInteger(yrs)||yrs<0||yrs>75)return failure("Experience must be between 0 and 75 years");
  await db.unsafe("UPDATE profiles SET display_name=$1,headline=$2,role=$3,trades=$4::jsonb,location=$5,years_experience=$6,bio=$7,skills=$8,certifications=$9,company=$10,website=$11,visibility=$12,updated_at=NOW() WHERE account_id=$13",[name,clean(p.headline,100),role,JSON.stringify(safeTr(p.trades)),clean(p.location,100),yrs,clean(p.bio,1200),clean(p.skills,400),clean(p.certifications,400),clean(p.company,120),clean(p.website,180),p.visibility===true,u.id]);
  return json({user:me(await userFor(req))});
 }

 if(path==="/api/continuity/availability"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const rows=await db.unsafe("SELECT available_from,preferred_location FROM availability WHERE account_id=$1",[u.id]);
  return json({availableFrom:rows[0]?.available_from||null,preferredLocation:rows[0]?.preferred_location||""});
 }
 if(path==="/api/continuity/availability"&&req.method==="PUT"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const d=await input(req),date=d.availableFrom?dateOnly(d.availableFrom):null,location=clean(d.preferredLocation,100);
  if(d.availableFrom&&!date)return failure("Enter a valid availability date");
  await db.unsafe("INSERT INTO availability(account_id,available_from,preferred_location) VALUES($1,$2::date,$3) ON CONFLICT(account_id) DO UPDATE SET available_from=EXCLUDED.available_from,preferred_location=EXCLUDED.preferred_location,updated_at=NOW()",[u.id,date,location]);
  return json({message:"Availability saved"});
 }
 if(path==="/api/continuity/blocks"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const rows=await db.unsafe("SELECT id,title,start_on,end_on FROM schedule_blocks WHERE account_id=$1 ORDER BY start_on DESC LIMIT 100",[u.id]);
  return json({blocks:rows});
 }
 if(path==="/api/continuity/blocks"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const d=await input(req),range=dateRange(d),title=clean(d.title,100);
  if(!range||title.length<3)return failure("Enter valid dates and a title");
  const count=await db.unsafe("SELECT COUNT(*)::int AS n FROM schedule_blocks WHERE account_id=$1",[u.id]);
  if(count[0].n>=100)return failure("Schedule limit reached",429);
  await db.unsafe("INSERT INTO schedule_blocks(id,account_id,title,start_on,end_on) VALUES($1,$2,$3,$4::date,$5::date)",[crypto.randomUUID(),u.id,title,range.start,range.end]);
  return json({message:"Commitment added"},201);
 }
 if(path.startsWith("/api/continuity/blocks/")&&req.method==="DELETE"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  await db.unsafe("DELETE FROM schedule_blocks WHERE id=$1 AND account_id=$2",[clean(path.slice(23),80),u.id]);
  return json({message:"Commitment removed"});
 }
 if(path==="/api/projects"&&req.method==="GET"){
  const trade=clean(new URL(req.url).searchParams.get("trade"),60);
  const rows=await db.unsafe("SELECT j.id,j.title,j.trade,j.location,j.budget_min,j.budget_max,j.description,j.created_at,j.start_on,j.end_on,j.recurrence,p.display_name AS poster,p.company,j.owner_id FROM projects j JOIN profiles p ON p.account_id=j.owner_id WHERE ($1='' OR j.trade=$1) ORDER BY j.created_at DESC LIMIT 100",[trade]);
  return json({projects:rows.map(x=>({id:x.id,title:x.title,trade:x.trade,location:x.location,budgetMin:x.budget_min,budgetMax:x.budget_max,description:x.description,poster:x.company||x.poster,ownerId:x.owner_id,createdAt:x.created_at,startOn:x.start_on,endOn:x.end_on,recurrence:x.recurrence}))});
 }
 if(path==="/api/projects"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  if(u.role!=="hire"&&u.role!=="both")return failure("Update your profile to Hire or Both to post projects",403);
  const data=await input(req);
  const title=clean(data.title,110),trade=clean(data.trade,65),location=clean(data.location,100),description=clean(data.description,1500);
  const range=(data.startOn||data.endOn)?dateRange(data):null;
  if((data.startOn||data.endOn)&&!range)return failure("Provide valid project start and end dates, within one year");
  const recurrence=["once","weekly","monthly","ongoing"].includes(data.recurrence)?data.recurrence:"once";
  const min=(data.budgetMin===""||data.budgetMin==null)?null:Number(data.budgetMin),max=(data.budgetMax===""||data.budgetMax==null)?null:Number(data.budgetMax);
  if(title.length<5||!trades.includes(trade)||!location||description.length<20)return failure("Enter a project title, trade, location and description (at least 20 characters)");
  if([min,max].some(x=>x!==null&&(!Number.isInteger(x)||x<0||x>100000000)))return failure("Enter valid budget amounts");
  if(min!==null&&max!==null&&min>max)return failure("Maximum budget must not be less than minimum");
  const count=await db.unsafe("SELECT COUNT(*)::int AS n FROM projects WHERE owner_id=$1 AND created_at > NOW()-INTERVAL '24 hours'",[u.id]);
  if(count[0].n>=10)return failure("Daily limit of 10 listings reached",429);
  const id=crypto.randomUUID();
  await db.unsafe("INSERT INTO projects (id,owner_id,title,trade,location,budget_min,budget_max,description,start_on,end_on,recurrence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10::date,$11)",[id,u.id,title,trade,location,min,max,description,range?.start||null,range?.end||null,recurrence]);
  return json({id},201);
 }




 if(path==="/api/continuity/reservations"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const d=await input(req),range=dateRange(d),offerId=clean(d.offerId,80);
  if(!range)return failure("Choose a valid reservation date range");
  if(Date.parse(range.end)<Date.now()-86400000)return failure("Reservations must be in the future");
  const rows=await db.unsafe("SELECT o.id,o.bidder_id,p.owner_id,o.status FROM offers o JOIN projects p ON p.id=o.project_id WHERE o.id=$1",[offerId]);
  if(!rows.length)return failure("Proposal not found",404);const o=rows[0];
  if(o.owner_id!==u.id)return failure("Only the project owner can propose a reservation",403);
  if(!["submitted","countered"].includes(o.status))return failure("This proposal is no longer open",409);
  const n=await db.unsafe("SELECT COUNT(*)::int AS n FROM reservations WHERE owner_id=$1 AND created_at>NOW()-INTERVAL '24 hours'",[u.id]);if(n[0].n>=30)return failure("Daily reservation limit reached",429);
  try{
   await db.unsafe("INSERT INTO reservations(id,offer_id,owner_id,contractor_id,start_on,end_on,expires_at) VALUES($1,$2,$3,$4,$5::date,$6::date,NOW()+INTERVAL '7 days')",[crypto.randomUUID(),offerId,u.id,o.bidder_id,range.start,range.end]);
  }catch(e){if(e?.code==="23505")return failure("A reservation already exists for this proposal",409);throw e}
  return json({message:"Tentative reservation sent for contractor approval. This is not guaranteed work."},201);
 }
 if(path.startsWith("/api/continuity/reservations/")&&req.method==="POST"){
  const parts=path.split("/");if(parts.length!==6||!["accept","decline","cancel"].includes(parts[5]))return failure("Not found",404);
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const id=clean(parts[4],80),action=parts[5];
  const rows=await db.unsafe("SELECT * FROM reservations WHERE id=$1",[id]);if(!rows.length)return failure("Reservation not found",404);
  const r=rows[0];
  if(action==="cancel"){
   if(u.id!==r.owner_id)return failure("Only project owners can cancel requests",403);
   await db.unsafe("UPDATE reservations SET status='cancelled' WHERE id=$1 AND status IN ('pending','accepted')",[id]);return json({message:"Reservation cancelled"});
  }
  if(u.id!==r.contractor_id)return failure("Only the invited contractor can respond",403);
  if(r.status!=="pending"||new Date(r.expires_at)<new Date())return failure("Reservation no longer pending",409);
  if(action==="decline"){await db.unsafe("UPDATE reservations SET status='declined' WHERE id=$1 AND status='pending'",[id]);return json({message:"Reservation declined"})}
  const conflict=await conflictsFor(u.id,new Date(r.start_on).toISOString().slice(0,10),new Date(r.end_on).toISOString().slice(0,10));
  if(conflict.length)return json({error:"Dates overlap existing commitments",conflicts:conflict},409);
  await db.unsafe("UPDATE reservations SET status='accepted' WHERE id=$1 AND status='pending' AND expires_at>NOW()",[id]);
  return json({message:"Tentative dates accepted. The project is not yet awarded."});
 }
 if(path==="/api/continuity/matches"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const v=await db.unsafe("SELECT available_from,preferred_location FROM availability WHERE account_id=$1",[u.id]);
  const available=v[0]?.available_from||null,area=(v[0]?.preferred_location||u.location||"").trim();
  const rows=await db.unsafe("SELECT j.id,j.title,j.trade,j.location,j.start_on,j.end_on,j.recurrence,j.budget_min,j.budget_max,j.owner_id FROM projects j WHERE j.owner_id<>$1 AND (j.end_on IS NULL OR j.end_on>=CURRENT_DATE) AND NOT EXISTS (SELECT 1 FROM agreements a JOIN offers o ON o.id=a.offer_id WHERE o.project_id=j.id) ORDER BY j.created_at DESC LIMIT 100",[u.id]);
  const matches=rows.map(x=>{
   const own=(Array.isArray(u.trades)?u.trades:[]).includes(x.trade),loc=!!area&&x.location.toLowerCase().includes(area.toLowerCase().split(",")[0]),begin=x.start_on?new Date(x.start_on).toISOString().slice(0,10):null,ready=available?new Date(available).toISOString().slice(0,10):null;
   const timing=!begin||!ready||begin>=ready,score=(own?55:0)+(loc?25:0)+(timing?20:0);
   return {id:x.id,title:x.title,trade:x.trade,location:x.location,startOn:x.start_on,endOn:x.end_on,recurrence:x.recurrence,budgetMin:x.budget_min,budgetMax:x.budget_max,score,tradeMatch:own,locationMatch:loc,availabilityMatch:timing};
  }).filter(x=>x.tradeMatch).sort((a,b)=>b.score-a.score).slice(0,25);
  return json({matches,availableFrom:available,preferredLocation:area});
 }
 if(path==="/api/continuity/pipeline"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const bids=await db.unsafe("SELECT o.id,o.status,p.title,p.start_on,p.end_on FROM offers o JOIN projects p ON p.id=o.project_id WHERE o.bidder_id=$1 ORDER BY o.updated_at DESC LIMIT 30",[u.id]);
  const awarded=await db.unsafe("SELECT a.id,a.status,p.title,e.start_on,e.end_on,e.progress,e.status AS schedule_status FROM agreements a JOIN offers o ON o.id=a.offer_id JOIN projects p ON p.id=o.project_id LEFT JOIN engagement_schedules e ON e.agreement_id=a.id WHERE a.contractor_id=$1 ORDER BY a.created_at DESC LIMIT 30",[u.id]);
  const holds=await db.unsafe("SELECT r.id,r.status,r.start_on,r.end_on,r.expires_at,p.title FROM reservations r JOIN offers o ON o.id=r.offer_id JOIN projects p ON p.id=o.project_id WHERE r.contractor_id=$1 OR r.owner_id=$1 ORDER BY r.created_at DESC LIMIT 30",[u.id]);
  return json({bids,awards:awarded,reservations:holds});
 }
 if(path==="/api/offers"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Sign in to bid",401);
  if(u.role!=="contract"&&u.role!=="both")return failure("Select Contract or Both in your profile",403);
  const d=await input(req),projectId=clean(d.projectId,80),amount=amountCents(d.amount),t=offerTerms(d);
  if(!amount||t.scope.length<15)return failure("Enter a valid price and scope (15+ characters)");
  const p=await db.unsafe("SELECT owner_id FROM projects WHERE id=$1",[projectId]);
  if(!p.length)return failure("Project not found",404);
  if(p[0].owner_id===u.id)return failure("You cannot bid on your own project",403);
  const daily=await db.unsafe("SELECT COUNT(*)::int AS n FROM offers WHERE bidder_id=$1 AND created_at>NOW()-INTERVAL '24 hours'",[u.id]);
  if(daily[0].n>=30)return failure("Daily bid limit reached",429);
  const id=crypto.randomUUID();
  try{
   await db.begin(async tx=>{
    await tx.unsafe("INSERT INTO offers(id,project_id,bidder_id,amount_cents,scope,inclusions,exclusions,milestones,schedule,last_actor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[id,projectId,u.id,amount,t.scope,t.inclusions,t.exclusions,t.milestones,t.schedule,u.id]);
    await tx.unsafe("INSERT INTO offer_history(id,offer_id,actor_id,event_type,amount_cents,terms) VALUES($1,$2,$3,'submitted',$4,$5::jsonb)",[crypto.randomUUID(),id,u.id,amount,JSON.stringify(t)]);
   });
  }catch(e){if(e?.code==="23505")return failure("You already bid on this project",409);throw e}
  return json({id,message:"Proposal submitted"},201);
 }
 if(path==="/api/offers"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const projectId=clean(new URL(req.url).searchParams.get("projectId"),80);
  const rows=await db.unsafe("SELECT o.id,o.project_id,o.bidder_id,o.amount_cents,o.scope,o.inclusions,o.exclusions,o.milestones,o.schedule,o.status,o.last_actor,o.version,p.title AS project_title,p.owner_id,b.display_name AS bidder_name FROM offers o JOIN projects p ON p.id=o.project_id JOIN profiles b ON b.account_id=o.bidder_id WHERE (o.bidder_id=$1 OR p.owner_id=$1) AND ($2='' OR o.project_id=$2) ORDER BY o.updated_at DESC LIMIT 100",[u.id,projectId]);
  return json({offers:rows.map(x=>({id:x.id,projectId:x.project_id,bidderId:x.bidder_id,ownerId:x.owner_id,bidderName:x.bidder_name,projectTitle:x.project_title,amount:x.amount_cents/100,scope:x.scope,inclusions:x.inclusions,exclusions:x.exclusions,milestones:x.milestones,schedule:x.schedule,status:x.status,lastActor:x.last_actor,version:x.version}))});
 }
 if(path.startsWith("/api/offers/")){
  const bits=path.split("/"),id=clean(bits[3],80),action=bits[4];
  if(bits.length!==5||req.method!=="POST"||!["counter","award"].includes(action))return failure("Not found",404);
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  if(action==="counter"){
   const d=await input(req),amount=amountCents(d.amount),t=offerTerms(d);
   if(!amount||t.scope.length<15)return failure("Enter a valid amount and scope");
   const response=await db.begin(async tx=>{
    const rows=await tx.unsafe("SELECT o.*,p.owner_id FROM offers o JOIN projects p ON p.id=o.project_id WHERE o.id=$1 FOR UPDATE OF o",[id]);
    if(!rows.length)return "notfound";
    const o=rows[0];if(o.owner_id!==u.id&&o.bidder_id!==u.id)return "forbidden";
    if(!["submitted","countered"].includes(o.status))return "closed";
    if(o.last_actor===u.id)return "turn";
    if(o.version>=30)return "limit";
    await tx.unsafe("UPDATE offers SET amount_cents=$1,scope=$2,inclusions=$3,exclusions=$4,milestones=$5,schedule=$6,status='countered',last_actor=$7,version=version+1,updated_at=NOW() WHERE id=$8",[amount,t.scope,t.inclusions,t.exclusions,t.milestones,t.schedule,u.id,id]);
    await tx.unsafe("INSERT INTO offer_history(id,offer_id,actor_id,event_type,amount_cents,terms) VALUES($1,$2,$3,'countered',$4,$5::jsonb)",[crypto.randomUUID(),id,u.id,amount,JSON.stringify(t)]);
    return "ok";
   });
   return response==="ok"?json({message:"Counteroffer recorded"}):failure(({notfound:"Offer not found",forbidden:"Not a participant",closed:"Offer is closed",turn:"Await the other party's response",limit:"Negotiation limit reached"})[response]||"Cannot counter",response==="forbidden"?403:409);
  }
  const result=await db.begin(async tx=>{
   const r=await tx.unsafe("SELECT o.*,p.owner_id,p.title AS project_title FROM offers o JOIN projects p ON p.id=o.project_id WHERE o.id=$1 FOR UPDATE OF p,o",[id]);
   if(!r.length)return "notfound";const o=r[0];
   if(o.owner_id!==u.id)return "forbidden";
   if(!["submitted","countered"].includes(o.status))return "closed";
   const used=await tx.unsafe("SELECT a.id FROM agreements a JOIN offers f ON f.id=a.offer_id WHERE f.project_id=$1 LIMIT 1",[o.project_id]);
   if(used.length)return "awarded";
   const terms={projectTitle:o.project_title,scope:o.scope,inclusions:o.inclusions,exclusions:o.exclusions,milestones:o.milestones,schedule:o.schedule};
   const agreementId=crypto.randomUUID();
   await tx.unsafe("INSERT INTO agreements(id,offer_id,owner_id,contractor_id,amount_cents,platform_fee_cents,terms,owner_acknowledged_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,NOW())",[agreementId,o.id,o.owner_id,o.bidder_id,o.amount_cents,feeCents(Number(o.amount_cents)),JSON.stringify(terms)]);
   await tx.unsafe("UPDATE offers SET status='awarded',updated_at=NOW() WHERE id=$1",[o.id]);
   await tx.unsafe("UPDATE offers SET status='not_selected',updated_at=NOW() WHERE project_id=$1 AND id<>$2 AND status IN ('submitted','countered')",[o.project_id,o.id]);
   await tx.unsafe("INSERT INTO offer_history(id,offer_id,actor_id,event_type,amount_cents,terms) VALUES($1,$2,$3,'awarded',$4,$5::jsonb)",[crypto.randomUUID(),o.id,u.id,o.amount_cents,JSON.stringify(terms)]);
   return agreementId;
  });
  return ["notfound","forbidden","closed","awarded"].includes(result)?failure("Cannot award: "+result,result==="forbidden"?403:409):json({agreementId:result,message:"Award issued; awaiting contractor acknowledgment"});
 }
 if(path==="/api/payment-readiness"&&req.method==="GET"){
  return json({feePercent:0.5,providerConnected:false,collectionEnabled:false,payoutsEnabled:false,message:"Contract fees are estimates only. Secure processing, payout onboarding, compliance review, and dispute handling are required before payments can be enabled."});
 }
 if(path.startsWith("/api/offer-history/")&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const id=clean(path.slice("/api/offer-history/".length),80);
  const permitted=await db.unsafe("SELECT o.id FROM offers o JOIN projects p ON p.id=o.project_id WHERE o.id=$1 AND (o.bidder_id=$2 OR p.owner_id=$2)",[id,u.id]);
  if(!permitted.length)return failure("Offer not found",404);
  const rows=await db.unsafe("SELECT event_type,amount_cents,terms,created_at FROM offer_history WHERE offer_id=$1 ORDER BY created_at ASC",[id]);
  return json({history:rows.map(x=>({event:x.event_type,amount:Number(x.amount_cents)/100,terms:x.terms,at:x.created_at}))});
 }
 if(path==="/api/agreements"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const rows=await db.unsafe("SELECT a.id,a.owner_id,a.contractor_id,a.amount_cents,a.platform_fee_cents,a.terms,a.status,a.owner_acknowledged_at,a.contractor_acknowledged_at,p.title FROM agreements a JOIN offers o ON o.id=a.offer_id JOIN projects p ON p.id=o.project_id WHERE a.owner_id=$1 OR a.contractor_id=$1 ORDER BY a.created_at DESC LIMIT 100",[u.id]);
  return json({agreements:rows.map(x=>({id:x.id,ownerId:x.owner_id,contractorId:x.contractor_id,amount:x.amount_cents/100,fee:x.platform_fee_cents/100,terms:x.terms,status:x.status,ownerAcknowledgedAt:x.owner_acknowledged_at,contractorAcknowledgedAt:x.contractor_acknowledged_at,projectTitle:x.title}))});
 }
 if(path.startsWith("/api/agreements/")&&req.method==="POST"){
  const parts=path.split("/");if(parts.length!==5||parts[4]!=="acknowledge")return failure("Not found",404);
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const rows=await db.unsafe("UPDATE agreements SET contractor_acknowledged_at=NOW(),status='acknowledged' WHERE id=$1 AND contractor_id=$2 AND status='pending_acceptance' RETURNING id",[clean(parts[3],80),u.id]);
  return rows.length?json({message:"Scope and award acknowledged. This is not a signed contract or a payment authorization."}):failure("Agreement unavailable or already acknowledged",409);
 }
 if(path==="/api/chats"&&req.method==="POST"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const d=await input(req),to=clean(d.recipientId,80),project=clean(d.projectId,80);
  if(!to||to===u.id)return failure("Invalid recipient");
  const [a,b]=[u.id,to].sort();
  const existing=await db.unsafe("SELECT id FROM conversations WHERE user_a=$1 AND user_b=$2",[a,b]);
  if(!existing.length){
   let eligible=false;
   if(project){const v=await db.unsafe("SELECT owner_id FROM projects WHERE id=$1",[project]);eligible=v.length>0&&v[0].owner_id===to}
   else{const v=await db.unsafe("SELECT visibility FROM profiles WHERE account_id=$1",[to]);eligible=v.length>0&&v[0].visibility===true}
   if(!eligible)return failure("Recipient not available",403);
   const n=await db.unsafe("SELECT COUNT(*)::int AS n FROM conversations WHERE (user_a=$1 OR user_b=$1) AND created_at>NOW()-INTERVAL '24 hours'",[u.id]);
   if(n[0].n>=30)return failure("Daily conversation limit reached",429);
  }
  const v=await db.unsafe("INSERT INTO conversations(id,user_a,user_b) VALUES($1,$2,$3) ON CONFLICT(user_a,user_b) DO UPDATE SET user_a=EXCLUDED.user_a RETURNING id",[crypto.randomUUID(),a,b]);
  return json({id:v[0].id});
 }
 if(path==="/api/chats"&&req.method==="GET"){
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const v=await db.unsafe("SELECT c.id,p.display_name AS name,(SELECT body FROM direct_messages m WHERE m.conversation_id=c.id ORDER BY created_at DESC LIMIT 1) AS last FROM conversations c JOIN profiles p ON p.account_id=CASE WHEN c.user_a=$1 THEN c.user_b ELSE c.user_a END WHERE c.user_a=$1 OR c.user_b=$1 ORDER BY c.created_at DESC LIMIT 100",[u.id]);
  return json({chats:v});
 }
 if(path.startsWith("/api/chats/")){
  const part=path.split("/");if(part.length!==5||part[4]!=="messages")return failure("Not found",404);
  const u=await userFor(req);if(!u)return failure("Please sign in",401);
  const id=clean(part[3],80);
  const v=await db.unsafe("SELECT id FROM conversations WHERE id=$1 AND (user_a=$2 OR user_b=$2)",[id,u.id]);if(!v.length)return failure("Conversation not found",404);
  if(req.method==="GET"){const msgs=await db.unsafe("SELECT sender_id,body,created_at FROM (SELECT id,sender_id,body,created_at FROM direct_messages WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 100) q ORDER BY created_at ASC",[id]);return json({messages:msgs})}
  if(req.method==="POST"){
   const d=await input(req),body=clean(d.body,2000);if(!body)return failure("Message is required");
   const n=await db.unsafe("SELECT COUNT(*)::int AS n FROM direct_messages WHERE sender_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[u.id]);if(n[0].n>=90)return failure("Message limit reached",429);
   await db.unsafe("INSERT INTO direct_messages(id,conversation_id,sender_id,body) VALUES($1,$2,$3,$4)",[crypto.randomUUID(),id,u.id,body]);return json({ok:true},201);
  }
 }
 if(path==="/api/directory"&&req.method==="GET"){
  const trade=clean(new URL(req.url).searchParams.get("trade"),60);
  const rows=await db.unsafe("SELECT account_id AS id,display_name,headline,role,trades,location,years_experience,bio,skills,certifications,company,website,visibility FROM profiles WHERE visibility=TRUE AND ($1='' OR trades ? $1) ORDER BY updated_at DESC LIMIT 60",[trade]);
  return json({profiles:rows.map(publicProfile)});
 }
 return failure("Not found",404);
}
async function userForTokenHash(hash){
 const rows=await db.unsafe("SELECT a.id,a.email,a.email_verified,p.display_name,p.headline,p.role,p.trades,p.location,p.years_experience,p.bio,p.skills,p.certifications,p.company,p.website,p.visibility FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN profiles p ON p.account_id=a.id WHERE s.token_hash=$1 LIMIT 1",[hash]);
 return rows[0];
}
async function input(req){const size=Number(req.headers.get("content-length")||0);if(size>16000)throw Error("Request too large");const raw=await req.text();if(raw.length>16000)throw Error("Request too large");return JSON.parse(raw)}
const PAGE=String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#10231e"><title>Construct Free Agent | Work. Without the gaps.</title><style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0b1714;color:#eef8ed}header{background:#11231d;position:sticky;top:0;border-bottom:1px solid #315247;z-index:10}nav{max-width:1120px;margin:auto;display:flex;align-items:center;justify-content:space-between;padding:17px 20px;gap:14px}.brand{font-size:26px;font-weight:900;letter-spacing:-1.4px}.brand span{color:#c7ef74}nav .actions{display:flex;gap:8px}button{font:inherit;cursor:pointer;border-radius:11px;border:1px solid #507461;background:#1a3c30;color:#ecf8e9;padding:11px 16px;font-weight:700}button:hover{filter:brightness(1.1)}button.primary{background:#c7ef74;color:#13251d;border-color:#c7ef74}.wrap{max-width:1120px;margin:auto;padding:0 20px}main{padding:30px 0 90px}h1{font-size:clamp(34px,6vw,62px);line-height:1.1;letter-spacing:-2px;margin:10px 0 20px}h2{font-size:27px;letter-spacing:-.7px;margin-top:0}h3{margin:5px 0 12px}p{line-height:1.6;color:#b9d0c2}.hero{padding:35px 0 25px}.kicker{font-size:12px;letter-spacing:1.8px;color:#c7ef74;text-transform:uppercase;font-weight:900}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.card{background:#152b23;border:1px solid #36594a;border-radius:18px;padding:23px;margin-bottom:16px}.panel{max-width:620px}.hidden{display:none!important}.input{width:100%;background:#0b1c16;border:1px solid #436454;padding:13px;border-radius:10px;color:#f0f7f0;font:inherit;outline:none}.input:focus{border-color:#c7ef74}label{display:block;margin:14px 0 7px;font-size:13px;color:#d2e6d9;font-weight:700}.hint{font-size:12px;color:#a3c0ac}.chips{display:flex;flex-wrap:wrap;gap:8px}.chip{font:inherit;border:1px solid #50705e;background:#142a20;padding:9px 12px;font-size:13px;border-radius:99px}.chip.active{background:#c7ef74;color:#183021;border-color:#c7ef74}.roles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.role{padding:15px 8px;font-size:13px}.role.active{background:#c7ef74;color:#14261c}textarea{min-height:110px;resize:vertical}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.muted{color:#a8c4b2}.tag{display:inline-block;color:#c7ef74;background:#254533;padding:5px 10px;border-radius:99px;font-size:12px;margin-right:4px;margin-top:5px}a{color:#c7ef74}.flex{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.msg{padding:12px;border-radius:10px;margin:13px 0;background:#29452c;color:#d8f0d3}.msg.error{background:#4d2929;color:#fbe4e4}.profilehero{background:linear-gradient(120deg,#254d39,#10221c);border-radius:18px;padding:24px;margin:17px 0 25px;border:1px solid #446551}.avatar{width:55px;height:55px;border-radius:15px;background:#c7ef74;color:#173025;display:grid;place-items:center;font-size:25px;font-weight:900}.top{display:flex;justify-content:space-between;align-items:center;gap:16px}.side{display:grid;grid-template-columns:1.1fr .9fr;gap:16px}.mini{font-size:12px;color:#b9ccbf}.summary{color:#fff;font-size:18px}.logout{background:transparent}.empty{padding:25px;border:1px dashed #52725e;border-radius:14px}.profile-card{padding:17px;border:1px solid #35584a;border-radius:14px;background:#172d24;margin:12px 0}footer{border-top:1px solid #294537;padding:22px;color:#98b7a2;text-align:center;font-size:12px}@media(max-width:700px){.grid,.side,.two{grid-template-columns:1fr}.roles{grid-template-columns:1fr}.brand{font-size:23px}.card{padding:18px}nav button{padding:9px 10px;font-size:13px}main{padding-top:16px}}
.chatLog{height:44vh;min-height:250px;overflow:auto;background:#10241c;border:1px solid #385d49;border-radius:12px;padding:12px}.chatBubble{max-width:88%;padding:10px;margin:9px 0;border-radius:13px;background:#244633;white-space:pre-wrap;overflow-wrap:anywhere}.chatBubble.mine{background:#40663d;margin-left:auto}.chatBubble small{display:block;color:#b4c9b5;font-size:10px}.bottomnav{display:none}.progressTrack{height:10px;background:#284939;border-radius:99px;overflow:hidden;margin:12px 0}.progressFill{height:100%;background:#c7ef74;transition:width .3s}.sectionlink{display:flex;justify-content:space-between;align-items:center;text-align:left;width:100%;margin:9px 0;padding:15px;border:1px solid #41624e;border-radius:12px;background:#173429;color:#e4f5de}.sectionlink strong{color:#c7ef74}.sectionlink small{display:block;margin-top:5px;color:#a8c4b2}.count{font-size:13px;color:#b0cbbb;margin:12px 0}.flash{background:#284c36;border:1px solid #4d7753;border-radius:11px;padding:14px;margin:12px 0}.heroActions{display:flex;gap:10px;flex-wrap:wrap}.profile-card p{overflow-wrap:anywhere}button:focus-visible,.input:focus-visible{outline:2px solid #c7ef74;outline-offset:2px}button:disabled{opacity:.5}
@media(max-width:700px){body{padding-bottom:85px}.bottomnav{display:grid;grid-template-columns:repeat(5,1fr);position:fixed;left:0;right:0;bottom:0;background:#11271f;border-top:1px solid #3b654d;z-index:20;padding:7px 5px calc(8px + env(safe-area-inset-bottom));box-shadow:0 -8px 25px #0005}.bottomnav button{padding:5px 1px;border:0;background:transparent;font-size:11px;border-radius:8px;color:#b9cfbf;min-height:45px}.bottomnav button.active{color:#c7ef74;background:#264b35}.bottomnav span{display:block;font-size:20px;line-height:23px}.actions button:not(.primary):not(#topLogout){display:none}.heroActions button{flex:1;min-width:135px}.profilehero{padding:17px}.top{align-items:flex-start}.top>.primary{font-size:12px}.input{font-size:16px}}
.brandFree{font-size:.63em;letter-spacing:-.6px;font-weight:750;color:#c7ef74}@media(max-width:520px){.brandFree{font-size:.55em}}</style></head><body><header><nav><button type="button" class="brand" onclick="view('home')" aria-label="Construct Free Agent home" style="border:0;background:transparent;padding:0;text-align:left;color:inherit">construct<span class="brandFree"> free agent</span><span>.</span></button><div class="actions"><button onclick="view('discover')">Tradespeople</button><button onclick="view('projects')">Projects</button><button type="button" onclick="location.href='https://construct-procurement-production.up.railway.app/'" title="Open Construct Procurement">Procurement ↗</button><button onclick="view(current?'inbox':'auth')">Inbox</button><button onclick="view(current?'offers':'auth')">Bids</button><button onclick="view(current?'continuity':'auth')">Continuity</button><button class="primary" id="topAuth" onclick="view('auth')">Sign in</button><button class="logout hidden" id="topLogout" onclick="logout()">Log out</button></div></nav></header><div class="bottomnav" role="navigation" aria-label="Main navigation"><button data-page="home" onclick="view('home')"><span>⌂</span>Home</button><button data-page="projects" onclick="view('projects')"><span>▤</span>Projects</button><button data-page="discover" onclick="view('discover')"><span>♧</span>Trades</button><button data-page="inbox" onclick="view(current?'inbox':'auth')"><span>✉</span>Inbox</button><button data-page="dashboard" onclick="view(current?'dashboard':'auth')"><span>◉</span>Profile</button></div><main class="wrap"><div id="notice" class="flash hidden" role="status"></div><section id="home"><div class="hero"><div class="kicker">A marketplace built for the trades</div><h1>Your skills.<br><span style="color:#c7ef74">Your next opportunity.</span></h1><p style="max-width:640px;font-size:18px">Build your professional trade profile, show what you do, and connect with others who hire or take on project-based work.</p><div class="heroActions"><button class="primary" id="homePrimary" onclick="view(current?'dashboard':'auth')">Create free account</button><button onclick="view('projects')">Explore projects</button><button onclick="view('discover')">Explore tradespeople</button></div><p class="hint" id="homeGreeting">Build a free trade profile in minutes.</p></div><div class="grid" style="margin-top:35px"><div class="card"><h3>🦺 Showcase your experience</h3><p>Create a professional profile with trades, skills, experience and certifications.</p></div><div class="card"><h3>🤝 Hire or contract</h3><p>Choose whether you're looking for projects, looking to hire, or both.</p></div><div class="card"><h3>🔒 Control your visibility</h3><p>Your profile is private until you choose to appear in the directory.</p></div></div><p class="hint">Early access beta. No contracts or payments are conducted on this website yet. Trades and credentials are self-reported, not verified.</p></section>
<section id="auth" class="hidden"><div class="panel card"><div class="kicker">Welcome to Construct Free Agent</div><h2 id="authTitle">Create account</h2><p class="muted">One account works for hiring and independent contract work.</p><div class="flex"><button id="regTab" class="primary" onclick="setAuth('register')">Create account</button><button id="logTab" onclick="setAuth('login')">Log in</button></div><form id="authForm" onsubmit="submitAuth(event)"><div id="regFields"><label>Your full name or business name</label><input id="regName" class="input" autocomplete="name" maxlength="70"><label>How will you use Construct Free Agent?</label><div class="roles" id="registerRoles"><button type="button" class="role active" data-role="contract" onclick="chooseRole(this,'register')">Find contract work</button><button type="button" class="role" data-role="hire" onclick="chooseRole(this,'register')">Hire tradespeople</button><button type="button" class="role" data-role="both" onclick="chooseRole(this,'register')">Both</button></div></div><label>Email address</label><input id="authEmail" class="input" type="email" autocomplete="email" required maxlength="254"><label>Password</label><input id="authPassword" class="input" type="password" autocomplete="new-password" required minlength="12"><label class="flex" style="font-weight:400"><input type="checkbox" onchange="el('authPassword').type=this.checked?'text':'password'"> Show password</label><p class="hint" id="passHint">Use at least 12 characters. Do not reuse a password.</p><div id="authMsg"></div><div style="margin-top:14px"><button type="button" class="logout" id="forgotLink" onclick="view('forgot')">Forgot password?</button></div><button class="primary" id="authSubmit" style="width:100%;margin-top:12px">Create account</button></form></div></section>
<section id="forgot" class="hidden"><div class="card panel"><div class="kicker">Account recovery</div><h2>Reset your password</h2><p>Enter your Construct Free Agent account email. If email recovery is configured, you'll receive a one-time reset link valid for 30 minutes.</p><form onsubmit="requestReset(event)"><label>Email</label><input id="forgotEmail" class="input" type="email" required autocomplete="email"><div id="forgotMsg"></div><button class="primary" style="margin-top:14px">Send reset link</button><button type="button" onclick="view('auth');setAuth('login')" style="margin-left:8px">Back to sign in</button></form></div></section><section id="reset" class="hidden"><div class="card panel"><div class="kicker">Account recovery</div><h2>Choose a new password</h2><p>Your link expires after 30 minutes and can only be used once.</p><form onsubmit="confirmReset(event)"><label>New password (12+ characters)</label><input id="newPassword" class="input" type="password" autocomplete="new-password" minlength="12" required><label>Confirm new password</label><input id="confirmPassword" class="input" type="password" autocomplete="new-password" minlength="12" required><div id="resetMsg"></div><button class="primary" style="margin-top:14px">Reset password</button></form></div></section><section id="dashboard" class="hidden"><div class="profilehero"><div class="top"><div class="flex"><div class="avatar" id="avatar">C</div><div><div class="kicker">My Construct Free Agent account</div><h2 id="welcome" style="margin:5px 0">Profile</h2><div id="roleLabel" class="muted"></div></div></div><button class="primary" onclick="view('edit')">Edit profile</button></div></div><div class="card"><div class="flex" style="justify-content:space-between"><div><h2 style="margin-bottom:3px">Profile completeness</h2><p class="muted" style="margin:0">Make it easier for clients to evaluate your experience.</p></div><strong id="progressPct" style="font-size:25px;color:#c7ef74">0%</strong></div><div class="progressTrack"><div class="progressFill" id="progressFill" style="width:0%"></div></div><div id="profileSteps"></div></div><div class="card"><h3>Account security</h3><p id="emailVerifyStatus"></p><button onclick="requestEmailVerification()">Send verification email</button><p id="verifyMessage" class="hint"></p></div><div class="card"><h3>Trade and business credentials</h3><p class="hint">Self-reported only; not independently verified. Do not enter sensitive private identification numbers.</p><form onsubmit="addCredential(event)"><label>Type</label><select id="credentialKind" class="input"><option value="license">License</option><option value="insurance">Insurance</option><option value="certification">Certification</option><option value="business">Business registration</option></select><label>Name</label><input id="credentialTitle" class="input" maxlength="120" required><label>Issuer</label><input id="credentialIssuer" class="input" maxlength="120"><label>Public reference (optional)</label><input id="credentialReference" class="input" maxlength="90"><p id="credentialMessage" class="hint"></p><button class="primary">Add credential</button></form><div id="credentialList"></div></div><div class="card"><div class="kicker">Quick actions</div><div id="quickActions"></div></div><div class="side"><div class="card"><h2>Professional resume</h2><div id="profilePreview"></div></div><div class="card"><h2>Your next steps</h2><p>Complete your profile with your work history, specialties, location, and qualifications.</p><button class="primary" onclick="view('edit')">Build my profile</button><p class="mini">Public directory visibility is off by default. Contracts, messaging, and bid submissions will be added in a later phase.</p></div></div></section>
<section id="edit" class="hidden"><div class="flex" style="justify-content:space-between"><div><div class="kicker">Resume builder</div><h1 style="font-size:38px">Your Construct Free Agent profile</h1></div><button onclick="view('dashboard')">Back</button></div><form id="profileForm" onsubmit="saveProfile(event)"><div class="card"><h2>About you</h2><div class="two"><div><label>Display name</label><input id="pName" class="input" maxlength="70" required></div><div><label>City / service area</label><input id="pLocation" class="input" maxlength="100" placeholder="e.g. Atlanta, GA"></div></div><label>Professional headline</label><input id="pHeadline" class="input" maxlength="100" placeholder="e.g. Licensed electrician | Commercial projects"><label>Company / business (optional)</label><input id="pCompany" class="input" maxlength="120" placeholder="Business name"><label>Years of experience</label><input id="pYears" class="input" type="number" min="0" max="75" value="0"></div><div class="card"><h2>How you use Construct Free Agent</h2><div class="roles" id="profileRoles"><button type="button" class="role" data-role="contract" onclick="chooseRole(this,'profile')">Find contract work</button><button type="button" class="role" data-role="hire" onclick="chooseRole(this,'profile')">Hire tradespeople</button><button type="button" class="role" data-role="both" onclick="chooseRole(this,'profile')">Both</button></div></div><div class="card"><h2>Select your trades</h2><p>Choose as many specialties as apply to your work or hiring needs.</p><div id="trades" class="chips"></div></div><div class="card"><h2>Experience & credentials</h2><label>Professional summary / work history</label><textarea id="pBio" class="input" maxlength="1200" placeholder="Describe projects completed, the scope you specialize in, and the work you're looking for."></textarea><label>Skills and equipment</label><textarea id="pSkills" class="input" maxlength="400" placeholder="e.g. Conduit bending, plan reading, forklifts"></textarea><label>Licenses / certifications (self-reported)</label><textarea id="pCerts" class="input" maxlength="400" placeholder="e.g. OSHA 30, state license number (do not enter private ID numbers)"></textarea><p class="hint">Construct Free Agent does not currently verify licenses or credentials. Do not upload sensitive personal documents.</p><label>Business website (optional)</label><input id="pWebsite" class="input" maxlength="180" placeholder="https://example.com"></div><div class="card"><h2>Directory visibility</h2><label class="flex"><input type="checkbox" id="pVisible" style="width:20px;height:20px"> Show my profile to visitors in the public trade directory</label><p class="hint">When enabled, your display name, service area, trades, professional summary, skills, and company details can be seen by anyone visiting Construct Free Agent. Your email and password are never displayed.</p><div id="profileMsg"></div><button class="primary" style="width:100%">Save my Construct Free Agent profile</button></div></form></section>
<section id="offers" class="hidden"><div class="kicker">Construct Free Agent Bidding</div><h1>Bids & awards</h1><p>Submit scopes, exchange counteroffers, award work, and acknowledge terms. These are records, not signed legal contracts.</p><div class="card"><button onclick="loadOffers()">Refresh bids</button><button onclick="loadAgreements()">Refresh awards</button><p class="hint">A proposed 0.5% fee is estimated on award. No payments are collected.</p></div><h2>Proposals</h2><div id="offerList"></div><h2>Awards</h2><div id="agreementList"></div></section><section id="bid" class="hidden"><div class="kicker">Construct Free Agent Proposal</div><h1 id="bidHeading">Submit bid</h1><form class="card panel" onsubmit="submitBid(event)"><label>Price ($)</label><input id="bidAmount" class="input" type="number" min="1" step="0.01" required><label>Scope of work</label><textarea id="bidScope" class="input" minlength="15" maxlength="3000" required></textarea><label>Inclusions</label><textarea id="bidInclusions" class="input" maxlength="1500"></textarea><label>Exclusions</label><textarea id="bidExclusions" class="input" maxlength="1500"></textarea><label>Milestones and payment terms</label><textarea id="bidMilestones" class="input" maxlength="1500"></textarea><label>Proposed schedule</label><input id="bidSchedule" class="input" maxlength="300"><p class="hint">Check all scope terms before submitting.</p><p id="bidError"></p><button id="bidButton" class="primary">Submit proposal</button><button type="button" onclick="view('offers')">Cancel</button></form></section><section id="continuity" class="hidden"><div class="kicker">Construct Free Agent Continuity</div><h1>Keep your next project lined up</h1><p>Manage available dates, upcoming jobs, tentative reservations and schedule changes. Listed opportunities are not guaranteed contracts.</p><div class="card"><h2>My availability</h2><form onsubmit="saveAvailability(event)"><label>Available from</label><input type="date" id="availableFrom" class="input"><label>Preferred work area</label><input id="preferredArea" class="input" maxlength="100" placeholder="e.g. Atlanta, GA"><button class="primary">Save availability</button></form><p id="availabilityMsg" class="hint"></p></div><div class="card"><h2>Other commitments</h2><form onsubmit="addScheduleBlock(event)"><label>Commitment name</label><input class="input" id="blockTitle" required maxlength="100" placeholder="Existing project or time off"><div class="two"><div><label>Start</label><input class="input" id="blockStart" type="date" required></div><div><label>End</label><input class="input" id="blockEnd" type="date" required></div></div><button>Add commitment</button></form><p id="blockMsg" class="hint"></p><div id="blockList"></div></div><h2>My work pipeline</h2><div id="continuityPipeline"></div><h2>Matching upcoming projects</h2><div id="continuityMatches"></div></section><section id="inbox" class="hidden"><div class="kicker">Construct Free Agent messaging</div><h1 style="font-size:40px">Messages</h1><p>Private conversations between contractors and hiring companies.</p><div class="side"><div class="card"><div class="flex" style="justify-content:space-between"><h3>Conversations</h3><button onclick="loadInbox()">Refresh</button></div><div id="chatList"></div></div><div class="card"><h3 id="chatTitle">Select a conversation</h3><div id="chatPanel" class="hidden"><div id="chatLog" class="chatLog" role="log"></div><form onsubmit="sendChat(event)"><label>New message</label><textarea id="chatInput" class="input" maxlength="2000" required style="min-height:80px"></textarea><p id="chatError" class="hint"></p><button id="chatSend" class="primary" type="submit">Send</button></form></div><p id="chatHint">Choose a contact or message someone from a trade profile or project listing.</p></div></div></section><section id="discover" class="hidden"><div class="kicker">Trade directory</div><h1 style="font-size:40px">Discover professionals</h1><p>Browse people who have chosen to make their profiles visible. Qualifications are not yet verified.</p><div class="card"><div class="two"><div><label>Search people, skills, or location</label><input class="input" id="peopleSearch" type="search" placeholder="Search tradespeople" oninput="filterDirectory()"></div><div><label>Filter by trade</label><select class="input" id="tradeFilter" onchange="directory()"><option value="">All trades</option></select></div></div><button style="margin-top:12px" onclick="clearFilters('people')">Clear filters</button></div><p id="peopleCount" class="count"></p><div id="directoryResults"></div></section><section id="projects" class="hidden"><div class="kicker">Explore projects</div><h1 style="font-size:40px">Find your next project</h1><p>Browse projects posted by members looking to hire tradespeople. Listings are user-submitted and not independently verified.</p><div class="card"><div class="flex" style="justify-content:space-between"><div><h3>Open project board</h3><p class="muted">Filter opportunities by trade.</p></div><button class="primary" id="postProjectButton" onclick="view('postproject')">Post a project</button></div><div class="two"><div><label>Search by project, scope, or city</label><input class="input" id="projectSearch" type="search" placeholder="Search projects" oninput="filterProjects()"></div><div><label>Filter by trade</label><select class="input" id="projectTradeFilter" onchange="loadProjects()"><option value="">All trades</option></select></div></div><div class="flex" style="margin-top:14px"><button onclick="clearFilters('projects')">Clear filters</button><button onclick="loadProjects()">Refresh</button></div></div><p id="projectCount" class="count"></p><div id="projectResults"></div></section><section id="postproject" class="hidden"><div class="flex" style="justify-content:space-between"><h1 style="font-size:38px">Post a project</h1><button onclick="view('projects')">Back to projects</button></div><p>Publish a clear scope so independent tradespeople can discover the opportunity. Direct messages and bids are available.</p><form id="projectForm" class="card panel" onsubmit="submitProject(event)"><label>Project title</label><input class="input" id="jTitle" maxlength="110" required placeholder="e.g. Commercial electrical rough-in"><label>Trade required</label><select class="input" id="jTrade" required><option value="">Select trade</option></select><label>Project location</label><input class="input" id="jLocation" maxlength="100" required placeholder="e.g. Atlanta, GA"><div class="two"><div><label>Minimum budget ($, optional)</label><input class="input" id="jMin" type="number" min="0" max="100000000"></div><div><label>Maximum budget ($, optional)</label><input class="input" id="jMax" type="number" min="0" max="100000000"></div></div><div class="two"><div><label>Estimated start (optional)</label><input id="jStart" type="date" class="input"></div><div><label>Estimated finish (optional)</label><input id="jEnd" type="date" class="input"></div></div><label>Work frequency</label><select id="jRecurrence" class="input"><option value="once">One-time</option><option value="weekly">Weekly recurring</option><option value="monthly">Monthly recurring</option><option value="ongoing">Ongoing contract opportunity</option></select><label>Scope and project requirements</label><textarea class="input" id="jDescription" maxlength="1500" minlength="20" required placeholder="Describe scope, expected schedule, site conditions and required qualifications."></textarea><div id="postMsg"></div><button type="submit" class="primary">Publish project</button></form></section></main><footer>Construct Free Agent beta · Independent contracting marketplace · © 2026 · No live transactions</footer><script>
const TRADES=['Electrical','Plumbing','HVAC','Carpentry','Concrete','Drywall','Painting','Roofing','Masonry','Welding','Steel','Excavation','Equipment Operation','Flooring','Tile','Fire Protection','Low Voltage','Insulation','Landscaping','General Contracting','Other'];let current=null,authMode='register',registerRole='contract',profileRole='contract',selected=new Set(),resetToken=new URLSearchParams(location.search).get('reset')||'';
const el=id=>document.getElementById(id), esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),roles={contract:'Looking for contract work',hire:'Hiring tradespeople',both:'Hiring and contracting'};
async function api(path,opts={}){let r=await fetch('/api/'+path,{credentials:'same-origin',headers:{'content-type':'application/json'},...opts});let d=await r.json();if(!r.ok)throw Error(d.error||'Something went wrong');return d}
function showMsg(id,msg,error=false){el(id).innerHTML=msg?'<div class="msg'+(error?' error':'')+'">'+esc(msg)+'</div>':''}
function view(name){if(name==='dashboard'&&!current)name='auth';if(name==='edit'&&!current)name='auth';if(name==='inbox'&&!current)name='auth';if((name==='offers'||name==='bid'||name==='continuity')&&!current)name='auth';if(name==='postproject'&&(!current||(current.role!=='hire'&&current.role!=='both')))name=current?'dashboard':'auth';['home','auth','forgot','reset','dashboard','edit','discover','projects','postproject','inbox','offers','bid','continuity'].forEach(n=>el(n).classList.toggle('hidden',n!==name));window.scrollTo(0,0);if(name==='dashboard')renderProfile();if(name==='edit')loadEditor();if(name==='discover')directory();if(name==='projects')loadProjects();if(name==='inbox')loadInbox();if(name==='offers'){loadOffers();loadAgreements()}if(name==='continuity')loadContinuity();document.querySelectorAll('.bottomnav button').forEach(b=>b.classList.toggle('active',b.dataset.page===(name==='edit'?'dashboard':name)));if(name==='home')renderHome()}
function chooseRole(button,area){let holder=area==='register'?'registerRoles':'profileRoles';el(holder).querySelectorAll('button').forEach(b=>b.classList.remove('active'));button.classList.add('active');if(area==='register')registerRole=button.dataset.role;else profileRole=button.dataset.role}
function setAuth(mode){authMode=mode;el('authTitle').textContent=mode==='register'?'Create your account':'Welcome back';el('regFields').classList.toggle('hidden',mode==='login');el('authSubmit').textContent=mode==='register'?'Create account':'Log in';el('passHint').textContent=mode==='register'?'Use at least 12 characters. Do not reuse a password.':'Enter your password';el('authPassword').minLength=mode==='register'?12:1;el('authPassword').autocomplete=mode==='register'?'new-password':'current-password';el('regTab').classList.toggle('primary',mode==='register');el('logTab').classList.toggle('primary',mode==='login');showMsg('authMsg','')}
async function submitAuth(e){e.preventDefault();const button=el('authSubmit');button.disabled=true;try{const body={email:el('authEmail').value,password:el('authPassword').value};if(authMode==='register'){body.displayName=el('regName').value;body.role=registerRole}const d=await api(authMode==='register'?'register':'login',{method:'POST',body:JSON.stringify(body)});current=d.user;el('authPassword').value='';signed();view(authMode==='register'?'edit':'dashboard')}catch(e){showMsg('authMsg',e.message,true)}finally{button.disabled=false}}
async function requestReset(e){e.preventDefault();try{const d=await api('password-reset-request',{method:'POST',body:JSON.stringify({email:el('forgotEmail').value})});showMsg('forgotMsg',d.message)}catch(err){showMsg('forgotMsg',err.message,true)}}
async function confirmReset(e){e.preventDefault();if(el('newPassword').value!==el('confirmPassword').value){showMsg('resetMsg','Passwords do not match',true);return}try{const d=await api('password-reset-confirm',{method:'POST',body:JSON.stringify({token:resetToken,password:el('newPassword').value})});resetToken='';history.replaceState({},'',location.pathname);el('newPassword').value='';el('confirmPassword').value='';showMsg('resetMsg',d.message);setTimeout(()=>{view('auth');setAuth('login')},1200)}catch(err){showMsg('resetMsg',err.message,true)}}
function signed(){el('topAuth').classList.toggle('hidden',!!current);el('topLogout').classList.toggle('hidden',!current);el('topAuth').textContent='Sign in';renderHome()}
function renderHome(){el('homePrimary').textContent=current?'Go to my profile':'Create free account';el('homeGreeting').textContent=current?'Welcome back, '+current.displayName+'. Find projects or browse skilled professionals.':'Create your free professional profile in minutes.'}
function clearFilters(kind){if(kind==='projects'){el('projectSearch').value='';el('projectTradeFilter').value='';loadProjects()}else{el('peopleSearch').value='';el('tradeFilter').value='';directory()}}
function scoreItems(u){return [{ok:(u.trades||[]).length>0,label:'Choose your trades'},{ok:!!u.location,label:'Add your service area'},{ok:!!u.headline,label:'Add a professional headline'},{ok:!!u.bio,label:'Describe your work experience'},{ok:!!u.skills,label:'List your skills'},{ok:!!u.certifications,label:'Add your qualifications'}]}
function renderOnboarding(){const items=scoreItems(current),done=items.filter(x=>x.ok).length,pct=Math.round(100*done/items.length);el('progressPct').textContent=pct+'%';el('progressFill').style.width=pct+'%';el('profileSteps').innerHTML=items.filter(x=>!x.ok).slice(0,3).map(x=>'<button class="sectionlink" onclick="view(\'edit\')"><strong>＋ '+esc(x.label)+'</strong><span>›</span></button>').join('')||(pct===100?'<p class="muted">Your profile is complete. You can update it anytime.</p>':'');el('quickActions').innerHTML='<button class="sectionlink" onclick="view(\'continuity\')"><strong>My work pipeline & availability</strong><span>›</span></button><button class="sectionlink" onclick="view(\'offers\')"><strong>My bids and awards</strong><span>›</span></button><button class="sectionlink" onclick="view(\'projects\')"><strong>Browse projects</strong><span>›</span></button><button class="sectionlink" onclick="view(\'discover\')"><strong>Find tradespeople</strong><span>›</span></button>'+(current.role==='hire'||current.role==='both'?'<button class="sectionlink" onclick="view(\'postproject\')"><strong>Post a project</strong><span>›</span></button>':'')}

async function logout(){try{await api('logout',{method:'POST'})}catch{}current=null;signed();view('home')}
function renderProfile(){if(!current)return;renderOnboarding();el('emailVerifyStatus').textContent=current.emailVerified?'Verified email':'Email not verified';loadCredentials();el('welcome').textContent=current.displayName||'Your profile';el('avatar').textContent=(current.displayName||'C')[0].toUpperCase();el('roleLabel').textContent=roles[current.role];const tag=(current.trades||[]).map(t=>'<span class="tag">'+esc(t)+'</span>').join('');el('profilePreview').innerHTML='<h3>'+esc(current.headline||'Add your professional headline')+'</h3><div class="muted">'+esc(current.location||'Add your service area')+' · '+esc(String(current.yearsExperience||0))+' years experience</div><p>'+tag+'</p><h3>About</h3><p>'+esc(current.bio||'Add a professional summary in your profile editor.')+'</p><h3>Skills</h3><p>'+esc(current.skills||'Not added')+'</p><h3>Certifications</h3><p>'+esc(current.certifications||'Not added')+'</p><h3>Business</h3><p>'+esc(current.company||'Not added')+'</p><p class="mini">Directory status: '+(current.visibility?'Public':'Private')+'</p>'}
function loadEditor(){if(!current)return;const m={pName:current.displayName,pLocation:current.location,pHeadline:current.headline,pCompany:current.company,pYears:current.yearsExperience,pBio:current.bio,pSkills:current.skills,pCerts:current.certifications,pWebsite:current.website};Object.entries(m).forEach(([id,v])=>el(id).value=v??'');el('pVisible').checked=current.visibility;profileRole=current.role;el('profileRoles').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.role===profileRole));selected=new Set(current.trades||[]);renderTrades();showMsg('profileMsg','')}
function renderTrades(){el('trades').innerHTML=TRADES.map(t=>'<button type="button" class="chip '+(selected.has(t)?'active':'')+'" data-trade="'+esc(t)+'">'+esc(t)+'</button>').join('');el('trades').querySelectorAll('button').forEach(b=>b.onclick=()=>{const t=b.dataset.trade;selected.has(t)?selected.delete(t):selected.add(t);renderTrades()})}
async function saveProfile(e){e.preventDefault();const data={displayName:el('pName').value,location:el('pLocation').value,headline:el('pHeadline').value,company:el('pCompany').value,yearsExperience:Number(el('pYears').value),bio:el('pBio').value,skills:el('pSkills').value,certifications:el('pCerts').value,website:el('pWebsite').value,role:profileRole,trades:[...selected],visibility:el('pVisible').checked};try{let r=await api('profile',{method:'PUT',body:JSON.stringify(data)});current=r.user;view('dashboard')}catch(err){showMsg('profileMsg',err.message,true)}}
let cachedPeople=[],cachedProjects=[];
async function directory(){el('directoryResults').innerHTML='<p class="muted">Loading tradespeople...</p>';try{const d=await api('directory?trade='+encodeURIComponent(el('tradeFilter').value));cachedPeople=d.profiles;filterDirectory()}catch(e){el('directoryResults').textContent='Unable to load tradespeople. Please try again.'}}
function filterDirectory(){const q=el('peopleSearch').value.trim().toLowerCase();const items=cachedPeople.filter(p=>[p.displayName,p.headline,p.location,p.bio,p.skills,p.company,...(p.trades||[])].join(' ').toLowerCase().includes(q));el('peopleCount').textContent=items.length+' professional'+(items.length===1?'':'s')+' found';el('directoryResults').innerHTML=items.length?items.map(p=>'<div class="profile-card"><div class="flex" style="justify-content:space-between"><h3>'+esc(p.displayName)+'</h3><span class="tag">'+esc(roles[p.role])+'</span></div><strong>'+esc(p.headline||'Construct Free Agention professional')+'</strong><p class="mini">'+esc(p.location||'Service area not listed')+' · '+esc(String(p.yearsExperience||0))+' years experience</p><p>'+(p.trades||[]).map(t=>'<span class="tag">'+esc(t)+'</span>').join('')+'</p><p>'+esc(p.bio)+'</p><p class="mini">Credentials are self-reported and unverified.</p>'+(current&&current.id!==p.id?'<button class="primary" onclick="startChat(\''+esc(p.id)+'\',null)">Message</button>':'')+'</div>').join(''):'<div class="empty"><h3>No matching tradespeople</h3><p>Try clearing your filters or searching another location.</p><button onclick="clearFilters(\'people\')">Clear filters</button></div>'}
TRADES.forEach(t=>{for(const id of ['tradeFilter','projectTradeFilter','jTrade']){let o=document.createElement('option');o.value=t;o.textContent=t;el(id).appendChild(o)}});
async function loadProjects(){el('postProjectButton').style.display=current&&(current.role==='hire'||current.role==='both')?'':'none';el('projectResults').innerHTML='<p class="muted">Loading projects...</p>';try{const d=await api('projects?trade='+encodeURIComponent(el('projectTradeFilter').value));cachedProjects=d.projects;filterProjects()}catch(e){el('projectResults').textContent='Unable to load projects. Try again.'}}
function filterProjects(){const q=el('projectSearch').value.trim().toLowerCase();const items=cachedProjects.filter(p=>[p.title,p.trade,p.location,p.description,p.poster].join(' ').toLowerCase().includes(q));el('projectCount').textContent=items.length+' project'+(items.length===1?'':'s')+' found';const money=n=>n==null?'Open':'$'+Number(n).toLocaleString();el('projectResults').innerHTML=items.length?items.map(p=>'<div class="profile-card"><span class="tag">'+esc(p.trade)+'</span><h3 style="margin-top:12px">'+esc(p.title)+'</h3><p class="mini">'+esc(p.location)+' · Posted by '+esc(p.poster)+'</p><p>'+esc(p.description)+'</p><p class="muted">'+(p.budgetMin!=null||p.budgetMax!=null?'Budget: '+money(p.budgetMin)+' – '+money(p.budgetMax):'Budget not specified')+'</p><p class="hint">Agree on the scope before work begins.</p>'+(current&&(current.role==='contract'||current.role==='both')&&current.id!==p.ownerId?'<button class="primary" onclick="prepareBid(\''+esc(p.id)+'\')">Submit bid</button>':'')+(current&&current.id!==p.ownerId?'<button class="primary" onclick="startChat(\''+esc(p.ownerId)+'\',\''+esc(p.id)+'\')">Message project owner</button>':'')+'</div>').join(''):'<div class="empty"><h3>No matching projects</h3><p>Try another trade or search term. New opportunities appear when members publish them.</p><button onclick="clearFilters(\'projects\')">Clear filters</button></div>'}

let chatId=null;
async function startChat(recipientId,projectId){if(!current){view('auth');setAuth('login');return}try{const r=await api('chats',{method:'POST',body:JSON.stringify({recipientId,projectId})});view('inbox');await openChat(r.id)}catch(e){alert(e.message)}}
async function loadInbox(){
if(!current)return;
el('chatList').innerHTML='<p>Loading conversations...</p>';
try{const r=await api('chats');el('chatList').innerHTML=r.chats.length?r.chats.map(x=>'<button style="width:100%;text-align:left;margin:5px 0" onclick="openChat(\''+esc(x.id)+'\')"><strong>'+esc(x.name)+'</strong><div class="hint">'+esc(x.last||'No messages yet')+'</div></button>').join(''):'<p>No conversations yet. Browse Tradespeople or Projects to start one.</p>';if(chatId){const x=r.chats.find(v=>v.id===chatId);if(x)el('chatTitle').textContent=x.name}}
catch(e){el('chatList').textContent='Unable to load conversations.'}
}
async function openChat(id){chatId=id;el('chatPanel').classList.remove('hidden');el('chatHint').classList.add('hidden');await refreshChat()}
async function refreshChat(){if(!chatId)return;try{const r=await api('chats/'+encodeURIComponent(chatId)+'/messages');const box=el('chatLog');box.innerHTML=r.messages.length?r.messages.map(m=>'<div class="chatBubble '+(m.sender_id===current.id?'mine':'')+'"><div>'+esc(m.body)+'</div><small>'+esc(new Date(m.created_at).toLocaleString())+'</small></div>').join(''):'<p>No messages yet. Start the conversation.</p>';box.scrollTop=box.scrollHeight}catch(e){el('chatError').textContent='Messages could not be loaded.'}}
async function sendChat(e){e.preventDefault();if(!chatId)return;const body=el('chatInput').value.trim();if(!body)return;el('chatSend').disabled=true;try{await api('chats/'+encodeURIComponent(chatId)+'/messages',{method:'POST',body:JSON.stringify({body})});el('chatInput').value='';el('chatError').textContent='';await refreshChat();await loadInbox()}catch(e){el('chatError').textContent=e.message}finally{el('chatSend').disabled=false}}

let bidContext=null;
function prepareBid(projectId,offer=null){
 if(!current){view('auth');setAuth('login');return}
 bidContext={projectId,offerId:offer?.id||null};
 el('bidHeading').textContent=offer?'Send counteroffer':'Submit project bid';
 el('bidAmount').value=offer?.amount||'';
 for(const [id,key] of [['bidScope','scope'],['bidInclusions','inclusions'],['bidExclusions','exclusions'],['bidMilestones','milestones'],['bidSchedule','schedule']])el(id).value=offer?.[key]||'';
 el('bidError').textContent='';view('bid');
}
async function submitBid(e){e.preventDefault();if(!bidContext)return;const d={amount:Number(el('bidAmount').value),scope:el('bidScope').value,inclusions:el('bidInclusions').value,exclusions:el('bidExclusions').value,milestones:el('bidMilestones').value,schedule:el('bidSchedule').value};
const button=el('bidButton');button.disabled=true;
try{let path='offers',action='POST';if(bidContext.offerId)path='offers/'+encodeURIComponent(bidContext.offerId)+'/counter';else d.projectId=bidContext.projectId;
await api(path,{method:action,body:JSON.stringify(d)});bidContext=null;view('offers')}
catch(err){el('bidError').textContent=err.message}finally{button.disabled=false}
}
const money=n=>Number(n).toLocaleString('en-US',{style:'currency',currency:'USD'});
async function loadOffers(){if(!current)return;el('offerList').innerHTML='<p>Loading proposals...</p>';try{const data=await api('offers');el('offerList').innerHTML=data.offers.length?data.offers.map(o=>{
const open=['submitted','countered'].includes(o.status),owner=o.ownerId===current.id,canCounter=open&&o.lastActor!==current.id;
return '<div class="card"><div class="flex"><h3>'+esc(o.projectTitle)+'</h3><span class="tag">'+esc(o.status)+'</span></div><p><strong>'+money(o.amount)+'</strong> · Bidder: '+esc(o.bidderName)+'</p><p><strong>Scope:</strong> '+esc(o.scope)+'</p><p><strong>Includes:</strong> '+esc(o.inclusions||'Not specified')+'</p><p><strong>Excludes:</strong> '+esc(o.exclusions||'Not specified')+'</p><p><strong>Milestones:</strong> '+esc(o.milestones||'Not specified')+'</p><p><strong>Schedule:</strong> '+esc(o.schedule||'Not specified')+'</p><p class="hint">Version '+o.version+' · This is a proposal, not an executed subcontract.</p>'+(canCounter?'<button onclick="counterFromId(\''+esc(o.id)+'\')">Counteroffer</button>':'')+(owner&&open?'<button class="primary" onclick="awardOffer(\''+esc(o.id)+'\')">Award project</button>':'')+'<button onclick="showOfferHistory(\''+esc(o.id)+'\')">View bid history</button></div>'
}).join(''):'<div class="empty"><p>No bids yet. Browse projects to submit your first proposal.</p><button onclick="view(\'projects\')">Browse projects</button></div>';window.latestOffers=data.offers}
catch(e){el('offerList').textContent='Could not load proposals: '+e.message}}
function counterFromId(id){const o=(window.latestOffers||[]).find(v=>v.id===id);if(o)prepareBid(o.projectId,o)}
async function showOfferHistory(id){try{const d=await api('offer-history/'+encodeURIComponent(id));const txt=d.history.map(x=>new Date(x.at).toLocaleString()+' — '+x.event+' — '+money(x.amount)).join('\n');alert(txt||'No bid history recorded')}catch(e){alert(e.message)}}
async function awardOffer(id){if(!confirm('Award this proposal? The contractor must acknowledge the award. No payment will be processed.'))return;try{const d=await api('offers/'+encodeURIComponent(id)+'/award',{method:'POST',body:'{}'});alert(d.message);loadOffers();loadAgreements()}catch(e){alert(e.message)}}
async function loadAgreements(){if(!current)return;el('agreementList').innerHTML='<p>Loading awards...</p>';
try{const d=await api('agreements');el('agreementList').innerHTML=d.agreements.length?d.agreements.map(a=>'<div class="card"><h3>'+esc(a.projectTitle)+'</h3><span class="tag">'+esc(a.status.replaceAll('_',' '))+'</span><p><strong>Agreed amount:</strong> '+money(a.amount)+'</p><p><strong>Construct Free Agent fee estimate (0.5%):</strong> '+money(a.fee)+'</p><p><strong>Scope:</strong> '+esc(a.terms.scope||'')+'</p><p><strong>Inclusions:</strong> '+esc(a.terms.inclusions||'Not specified')+'</p><p><strong>Exclusions:</strong> '+esc(a.terms.exclusions||'Not specified')+'</p><p><strong>Milestones:</strong> '+esc(a.terms.milestones||'Not specified')+'</p><p><strong>Schedule:</strong> '+esc(a.terms.schedule||'Not specified')+'</p><p class="hint">The scope and award acknowledgment do not replace legal review, a signed subcontract, insurance, licensing, or required bonds. Payments are disabled.</p>'+(current.id===a.contractorId&&a.status==='pending_acceptance'?'<button class="primary" onclick="ackAward(\''+esc(a.id)+'\')">Acknowledge award and scope</button>':'')+'</div>').join(''):'<div class="empty"><p>No project awards yet.</p></div>'}
catch(e){el('agreementList').textContent='Could not load awards: '+e.message}}
async function ackAward(id){if(!confirm('Acknowledge that you reviewed the award terms? This is not an electronic signature or authorization to begin work.'))return;try{const d=await api('agreements/'+encodeURIComponent(id)+'/acknowledge',{method:'POST',body:'{}'});alert(d.message);loadAgreements()}catch(e){alert(e.message)}}
async function requestEmailVerification(){try{const d=await api('email-verification-request',{method:'POST',body:'{}'});el('verifyMessage').textContent=d.message}catch(e){el('verifyMessage').textContent=e.message}}
async function loadCredentials(){if(!current)return;try{const d=await api('credentials');el('credentialList').innerHTML=d.credentials.length?d.credentials.map(x=>'<div class="profile-card"><strong>'+esc(x.title)+'</strong><p class="hint">'+esc(x.kind)+' · '+esc(x.issuer||'No issuer listed')+' · Self-reported (not verified)</p></div>').join(''):'<p class="hint">No credential details added.</p>'}catch(e){el('credentialList').textContent='Unable to load credentials.'}}
async function addCredential(e){e.preventDefault();try{const d=await api('credentials',{method:'POST',body:JSON.stringify({kind:el('credentialKind').value,title:el('credentialTitle').value,issuer:el('credentialIssuer').value,reference:el('credentialReference').value})});el('credentialMessage').textContent=d.message;el('credentialTitle').value='';el('credentialIssuer').value='';el('credentialReference').value='';loadCredentials()}catch(e){el('credentialMessage').textContent=e.message}}
async function loadContinuity(){if(!current)return;try{const d=await api('continuity/availability');el('availableFrom').value=d.availableFrom?String(d.availableFrom).slice(0,10):'';el('preferredArea').value=d.preferredLocation||''}catch(e){el('availabilityMsg').textContent=e.message}await loadScheduleBlocks();await loadPipeline();await loadMatches()}
async function saveAvailability(e){e.preventDefault();try{const d=await api('continuity/availability',{method:'PUT',body:JSON.stringify({availableFrom:el('availableFrom').value,preferredLocation:el('preferredArea').value})});el('availabilityMsg').textContent=d.message;await loadMatches()}catch(e){el('availabilityMsg').textContent=e.message}}
async function addScheduleBlock(e){e.preventDefault();try{const d=await api('continuity/blocks',{method:'POST',body:JSON.stringify({title:el('blockTitle').value,startOn:el('blockStart').value,endOn:el('blockEnd').value})});el('blockMsg').textContent=d.message;el('blockTitle').value='';loadScheduleBlocks()}catch(e){el('blockMsg').textContent=e.message}}
const dshow=v=>v?String(v).slice(0,10):'Not scheduled';
async function loadScheduleBlocks(){try{const d=await api('continuity/blocks');el('blockList').innerHTML=d.blocks.length?d.blocks.map(x=>'<div class="profile-card"><strong>'+esc(x.title)+'</strong><p>'+dshow(x.start_on)+' – '+dshow(x.end_on)+'</p></div>').join(''):'<p>No outside commitments added.</p>'}catch(e){el('blockList').textContent=e.message}}
async function loadMatches(){try{const d=await api('continuity/matches');el('continuityMatches').innerHTML=d.matches.length?d.matches.map(x=>'<div class="profile-card"><h3>'+esc(x.title)+'</h3><p>'+esc(x.trade)+' · '+esc(x.location)+' · '+dshow(x.startOn)+'</p><p>Match: '+x.score+'/100</p></div>').join(''):'<p>No matching opportunities yet.</p>'}catch(e){el('continuityMatches').textContent=e.message}}
async function loadPipeline(){try{const d=await api('continuity/pipeline');el('continuityPipeline').innerHTML='<div class="card"><h3>Proposals: '+d.bids.length+'</h3><h3>Awards: '+d.awards.length+'</h3><h3>Reservations: '+d.reservations.length+'</h3></div>'}catch(e){el('continuityPipeline').textContent=e.message}}
async function requestReservation(offerId){const startOn=prompt('Tentative start date (YYYY-MM-DD)');if(!startOn)return;const endOn=prompt('Tentative end date (YYYY-MM-DD)');if(!endOn)return;try{const d=await api('continuity/reservations',{method:'POST',body:JSON.stringify({offerId,startOn,endOn})});alert(d.message);view('continuity')}catch(e){alert(e.message)}}
async function submitProject(e){e.preventDefault();const b=el('projectForm').querySelector('button[type=submit]');b.disabled=true;try{await api('projects',{method:'POST',body:JSON.stringify({title:el('jTitle').value,trade:el('jTrade').value,location:el('jLocation').value,budgetMin:el('jMin').value,budgetMax:el('jMax').value,description:el('jDescription').value,startOn:el('jStart').value,endOn:el('jEnd').value,recurrence:el('jRecurrence').value})});el('projectForm').reset();showMsg('postMsg','');view('projects')}catch(err){showMsg('postMsg',err.message,true)}finally{b.disabled=false}}
(async()=>{const verify=new URLSearchParams(location.search).get('verify');if(verify){try{const d=await api('email-verification-confirm',{method:'POST',body:JSON.stringify({token:verify})});alert(d.message)}catch(e){alert(e.message)}history.replaceState({},'',location.pathname)}if(resetToken){signed();view('reset');return}try{const d=await api('me');current=d.user;signed();view('dashboard')}catch{signed();view('home')}})();
</script></body></html>`;
Bun.serve({port:Number(Bun.env.PORT||3000),fetch:async req=>{try{return await handle(req)}catch(e){console.error("request failed",e?.message);return failure("Unable to process request",500)}}});
