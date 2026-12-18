DUCK CITY STORE V2 — คู่มือติดตั้ง
=================================

ไฟล์นี้เป็นโปรเจกต์ใหม่แยกจาก DUCK CITY WHITELIST

1) SUPABASE
- สร้าง Supabase Project ใหม่สำหรับร้านค้า
- เข้า SQL Editor แล้วรัน database/schema.sql ทั้งหมด
- เก็บ Project URL และ service_role key ไว้เป็นความลับ ห้ามส่งให้คนอื่น

2) GITHUB
- สร้าง repo ชื่อ duck-city-store
- แตก ZIP แล้วอัปโหลด "ไฟล์ด้านใน" ทั้งหมดขึ้น repo (อย่าอัปโหลด ZIP ซ้อน)

3) RENDER
- New > Web Service แล้วเลือก repo
- Runtime: Node
- Build Command: npm install
- Start Command: npm start
- เพิ่ม Environment Variables:
  SUPABASE_URL = Project URL
  SUPABASE_SERVICE_ROLE_KEY = service_role key
  ADMIN_PASSWORD = รหัสผ่านแอดมินที่ยาวและเดายาก
  ROBLOX_INGEST_KEY = สุ่ม secret ยาว ๆ ใช้เฉพาะเชื่อม Roblox
  PROMPTPAY_ID = เบอร์พร้อมเพย์หรือเลขผู้เสียภาษีที่ผูกพร้อมเพย์
  NODE_ENV = production
- Deploy แล้วทดสอบ /api/health

4) ROBLOX
- เปิด Allow HTTP Requests
- เปิด roblox/RedeemStore.server.lua
- เปลี่ยน STORE_API_URL เป็น URL Render ของร้าน
- เปลี่ยน STORE_API_KEY ให้ตรงกับ ROBLOX_INGEST_KEY ใน Render
- RemoteFunction จะถูกสร้างที่ ReplicatedStorage/StoreRemotes/RedeemCode
- สร้าง UI ฝั่ง client เพื่อเรียก RemoteFunction นี้และแสดงผล
- applyEntitlement() ในสคริปต์เป็นจุดเชื่อมสิทธิ์ ต้องเชื่อมเข้าระบบ DataSave เดิมเพื่อให้สิทธิ์คงอยู่หลังออกเกม

5) อนุมัติคำสั่งซื้อ
- API สำหรับแอดมิน: GET /api/admin/orders
- ส่ง Header: x-admin-password: รหัส ADMIN_PASSWORD
- อนุมัติ: POST /api/admin/orders/{ORDER_NO}/approve
- ปฏิเสธ: POST /api/admin/orders/{ORDER_NO}/reject
- ตอน approve ระบบจะคืน redeemCode ให้แอดมิน "ครั้งเดียว" ต้องส่งโค้ดให้ลูกค้าอย่างปลอดภัย
- ตัวอย่างเรียก API ใช้เครื่องมือ API client เช่น Postman หรือ curl

ข้อจำกัดสำคัญ
- QR PromptPay เป็น QR สำหรับให้ลูกค้าโอนเงินเท่านั้น
- ระบบนี้ยังไม่ได้เชื่อม API ธนาคารเพื่อตรวจสลิป/ยอดเงินจริงอัตโนมัติ
- แอดมินต้องตรวจสอบรายการเงินเข้าในบัญชีจริงก่อนกด approve
- ห้าม approve จากสลิปหรือข้อความที่ยังไม่ได้ตรวจยอด
- Redeem code ใช้ได้ครั้งเดียว และผูกกับ Roblox UserId ที่ตรวจจาก Roblox username ตอน approve
- สินค้าเริ่มต้นเป็นตัวอย่าง แก้ราคา/ชื่อ/รายละเอียดในตาราง store_products ของ Supabase
- ห้ามใส่ service_role key, ADMIN_PASSWORD หรือ ROBLOX_INGEST_KEY ในหน้าเว็บหรือ Roblox LocalScript
