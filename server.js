import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createClient } from "@supabase/supabase-js";
import promptpay from "promptpay-qr";
import QRCode from "qrcode";
import crypto from "node:crypto";

const required = ["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","ADMIN_PASSWORD","ROBLOX_INGEST_KEY","PROMPTPAY_ID"];
for (const key of required) if (!process.env[key]) console.warn(`[CONFIG] Missing ${key}`);
const supabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  : null;

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "30kb" }));
app.use(express.static("public"));
const limiter = rateLimit({ windowMs: 60_000, limit: 35, standardHeaders: true, legacyHeaders: false });
app.use("/api", limiter);

const clean = (v, max=100) => String(v ?? "").trim().slice(0,max);
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
const randomCode = () => `DUCK-${crypto.randomBytes(4).toString("hex").toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
const adminOnly = (req,res,next) => {
  const supplied = String(req.headers["x-admin-password"] || "");
  const expected = String(process.env.ADMIN_PASSWORD || "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "UNAUTHORIZED" });
  }
  next();
};
const robloxOnly = (req,res,next) => {
  if (!process.env.ROBLOX_INGEST_KEY || req.headers["x-api-key"] !== process.env.ROBLOX_INGEST_KEY) return res.status(401).json({ error:"UNAUTHORIZED" });
  next();
};
const dbReady = (req,res,next) => {
  if (!supabase) return res.status(503).json({ error:"SERVER_NOT_CONFIGURED" });
  next();
};
async function getRobloxUser(username) {
  const r = await fetch("https://users.roblox.com/v1/usernames/users", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({usernames:[username], excludeBannedUsers:false})
  });
  if (!r.ok) throw new Error("ROBLOX_LOOKUP_FAILED");
  const j = await r.json();
  return j.data?.[0] ?? null;
}

app.get("/api/health", (req,res) => res.json({ok:true, service:"DUCK CITY STORE"}));

app.get("/api/products", dbReady, async (req,res) => {
  const {data,error} = await supabase.from("store_products").select("id,name,description,price,image_url").eq("active",true).order("sort_order");
  if (error) return res.status(500).json({error:"PRODUCT_LOAD_FAILED"});
  res.json({products:data});
});

app.post("/api/orders", dbReady, async (req,res) => {
  const productId = clean(req.body.productId,40);
  const buyerName = clean(req.body.buyerName,80);
  const username = clean(req.body.robloxUsername,40).replace(/^@/,"");
  if (!productId || !buyerName || !/^[A-Za-z0-9_]{3,20}$/.test(username)) return res.status(400).json({error:"INVALID_INPUT"});
  const {data:product,error:pe} = await supabase.from("store_products").select("*").eq("id",productId).eq("active",true).maybeSingle();
  if (pe || !product) return res.status(404).json({error:"PRODUCT_NOT_FOUND"});
  const orderNo = "DC" + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString("hex").toUpperCase();
  const row = {order_no:orderNo, product_id:product.id, product_name:product.name, amount:product.price, buyer_name:buyerName, roblox_username:username, status:"PENDING_PAYMENT"};
  const {error} = await supabase.from("store_orders").insert(row);
  if (error) return res.status(500).json({error:"ORDER_CREATE_FAILED"});
  let qrDataUrl = null;
  try {
    const payload = promptpay(process.env.PROMPTPAY_ID, { amount: product.price });
    qrDataUrl = await QRCode.toDataURL(payload, { width:320, margin:1, errorCorrectionLevel:"M" });
  } catch (e) { console.error("QR generation failed", e); }
  res.status(201).json({orderNo, amount:product.price, productName:product.name, qrDataUrl, status:"PENDING_PAYMENT"});
});

app.post("/api/orders/:orderNo/payment-reference", dbReady, async (req,res) => {
  const ref = clean(req.body.reference,120);
  if (ref.length < 4) return res.status(400).json({error:"REFERENCE_REQUIRED"});
  const {data,error} = await supabase.from("store_orders").update({payment_reference:ref,status:"WAITING_REVIEW",updated_at:new Date().toISOString()})
    .eq("order_no",clean(req.params.orderNo,40)).eq("status","PENDING_PAYMENT").select("order_no").maybeSingle();
  if (error) return res.status(500).json({error:"UPDATE_FAILED"});
  if (!data) return res.status(409).json({error:"ORDER_NOT_PENDING"});
  res.json({ok:true,status:"WAITING_REVIEW"});
});

app.get("/api/orders/:orderNo", dbReady, async (req,res) => {
  const {data,error} = await supabase.from("store_orders").select("order_no,product_name,amount,roblox_username,status,created_at,updated_at")
    .eq("order_no",clean(req.params.orderNo,40)).maybeSingle();
  if (error) return res.status(500).json({error:"ORDER_LOOKUP_FAILED"});
  if (!data) return res.status(404).json({error:"ORDER_NOT_FOUND"});
  res.json({order:data});
});

app.get("/api/admin/orders", dbReady, adminOnly, async (req,res) => {
  const status = clean(req.query.status,30);
  let q = supabase.from("store_orders").select("*").order("created_at",{ascending:false}).limit(100);
  if (status) q = q.eq("status",status);
  const {data,error} = await q;
  if (error) return res.status(500).json({error:"ORDER_LIST_FAILED"});
  res.json({orders:data});
});

app.post("/api/admin/orders/:orderNo/approve", dbReady, adminOnly, async (req,res) => {
  const orderNo = clean(req.params.orderNo,40);
  const {data:order,error:oe} = await supabase.from("store_orders").select("*").eq("order_no",orderNo).maybeSingle();
  if (oe || !order) return res.status(404).json({error:"ORDER_NOT_FOUND"});
  if (order.status !== "WAITING_REVIEW") return res.status(409).json({error:"ORDER_NOT_WAITING_REVIEW"});
  let user;
  try { user = await getRobloxUser(order.roblox_username); } catch { return res.status(502).json({error:"ROBLOX_LOOKUP_FAILED"}); }
  if (!user) return res.status(400).json({error:"ROBLOX_USER_NOT_FOUND"});
  const code = randomCode();
  const {data,error} = await supabase.from("store_orders").update({
    status:"APPROVED", roblox_user_id:user.id, redeem_code_hash:hash(code),
    approved_at:new Date().toISOString(), updated_at:new Date().toISOString()
  }).eq("id",order.id).eq("status","WAITING_REVIEW").select("order_no").maybeSingle();
  if (error || !data) return res.status(409).json({error:"APPROVAL_FAILED"});
  res.json({ok:true,orderNo,robloxUsername:user.name,robloxUserId:user.id,redeemCode:code});
});

app.post("/api/admin/orders/:orderNo/reject", dbReady, adminOnly, async (req,res) => {
  const reason = clean(req.body.reason,200);
  const {data,error} = await supabase.from("store_orders").update({status:"REJECTED",updated_at:new Date().toISOString()})
    .eq("order_no",clean(req.params.orderNo,40)).eq("status","WAITING_REVIEW").select("order_no").maybeSingle();
  if (error) return res.status(500).json({error:"REJECT_FAILED"});
  if (!data) return res.status(409).json({error:"ORDER_NOT_WAITING_REVIEW"});
  res.json({ok:true,reason});
});

app.post("/api/roblox/redeem", dbReady, robloxOnly, async (req,res) => {
  const code = clean(req.body.code,80).toUpperCase();
  const userId = Number(req.body.robloxUserId);
  if (!code || !Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({error:"INVALID_INPUT"});
  const {data,error} = await supabase.rpc("redeem_store_code",{p_code_hash:hash(code),p_roblox_user_id:userId});
  if (error) return res.status(500).json({error:"REDEEM_FAILED"});
  res.json(data);
});

app.use((req,res) => res.sendFile(process.cwd()+"/public/index.html"));
const port = Number(process.env.PORT || 10000);
app.listen(port, () => console.log(`DUCK CITY STORE listening on ${port}`));
