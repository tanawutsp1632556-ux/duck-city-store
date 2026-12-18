const $ = id => document.getElementById(id);
let products = [], selected = null, currentOrder = null;

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[c]);
}
function money(value) { return Number(value || 0).toLocaleString("th-TH"); }
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {"content-type":"application/json", ...(options.headers || {})}
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "REQUEST_FAILED");
  return data;
}

// Mouse-following golden light
document.addEventListener("mousemove", event => {
  document.documentElement.style.setProperty("--mouse-x", event.clientX + "px");
  document.documentElement.style.setProperty("--mouse-y", event.clientY + "px");
});

// Each view is a separate page; only one is visible at a time.
function showView(name) {
  $("shopPage").classList.toggle("hidden", name !== "shop");
  $("checkout").classList.toggle("hidden", name !== "checkout");
  $("orders").classList.toggle("hidden", name !== "orders");
  document.querySelectorAll(".nav").forEach(button => {
    button.classList.toggle("active", button.dataset.view === name);
  });
  window.scrollTo({top:0, behavior:"smooth"});
}
document.querySelectorAll(".nav").forEach(button => {
  button.addEventListener("click", () => showView(button.dataset.view));
});
document.querySelector("[data-home]").addEventListener("click", event => {
  event.preventDefault();
  showView("shop");
});
$("exploreButton").addEventListener("click", () => {
  $("products").scrollIntoView({behavior:"smooth"});
});

async function loadProducts() {
  const grid = $("productGrid");
  try {
    const data = await api("/api/products");
    products = data.products || [];
    if (!products.length) {
      grid.innerHTML = '<div class="loading">NO PRODUCTS AVAILABLE</div>';
      return;
    }
    grid.innerHTML = products.map((p, i) => `
      <article class="product">
        <div class="product-icon">${String(i+1).padStart(2,"0")}</div>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.description || "DUCK CITY PREMIUM ITEM")}</p>
        <div class="price-row">
          <div class="price">฿${money(p.price)} <small>THB</small></div>
          <button class="buy" data-id="${esc(p.id)}">SELECT ↗</button>
        </div>
      </article>`).join("");
    grid.querySelectorAll(".buy").forEach(button => {
      button.addEventListener("click", () => chooseProduct(button.dataset.id));
    });
  } catch (error) {
    console.error("PRODUCT ERROR:", error);
    grid.innerHTML = '<div class="loading">ไม่สามารถโหลดสินค้าได้ กรุณาลองใหม่</div>';
  }
}

function chooseProduct(id) {
  selected = products.find(p => String(p.id) === String(id));
  if (!selected) return;
  currentOrder = null;
  $("summary").textContent = `${selected.name} — ฿${money(selected.price)}`;
  $("paymentArea").innerHTML = `
    <div class="payment-placeholder">
      <div class="payment-symbol">DC</div>
      <strong>PAYMENT METHOD</strong>
      <span>QR PromptPay จะแสดงหลังสร้างคำสั่งซื้อ</span>
    </div>`;
  $("createOrder").disabled = false;
  $("createOrder").textContent = "CREATE ORDER ↗";
  showView("checkout");
}
$("closeCheckout").addEventListener("click", () => showView("shop"));

$("createOrder").addEventListener("click", async () => {
  if (!selected) return;
  const buyerName = $("buyerName").value.trim();
  const robloxUsername = $("robloxUsername").value.trim();
  if (!buyerName || !robloxUsername) return toast("กรุณากรอกข้อมูลให้ครบ");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(robloxUsername)) return toast("Roblox Username ไม่ถูกต้อง");

  const button = $("createOrder");
  button.disabled = true;
  button.textContent = "CREATING ORDER...";
  try {
    currentOrder = await api("/api/orders", {
      method:"POST",
      body:JSON.stringify({productId:selected.id, buyerName, robloxUsername})
    });
    renderPayment();
  } catch (error) {
    console.error(error);
    toast("สร้างคำสั่งซื้อไม่สำเร็จ: " + error.message);
  } finally {
    button.disabled = false;
    button.textContent = "CREATE ORDER ↗";
  }
});

function renderPayment() {
  const order = currentOrder;
  $("paymentArea").innerHTML = `
    <div class="eyebrow">PROMPTPAY PAYMENT</div>
    <div class="order-code">${esc(order.orderNo)}</div>
    <p>TOTAL PAYMENT <strong>฿${money(order.amount)}</strong></p>
    ${order.qrDataUrl ? `<img src="${esc(order.qrDataUrl)}" alt="PromptPay QR">` : `<p class="hint">ไม่สามารถสร้าง QR ได้ กรุณาตรวจสอบการตั้งค่า PROMPTPAY_ID</p>`}
    <label>เลขอ้างอิงการโอน
      <input id="paymentRef" maxlength="120" placeholder="กรอกเลขอ้างอิงจากสลิป">
    </label>
    <button id="submitRef" class="main-button">SUBMIT PAYMENT ↗</button>
    <p class="hint">ส่งข้อมูลแล้วจะเข้าสู่การตรวจสอบโดยผู้ดูแลระบบ</p>`;
  $("submitRef").addEventListener("click", submitPayment);
}

async function submitPayment() {
  if (!currentOrder) return;
  const reference = $("paymentRef").value.trim();
  if (reference.length < 4) return toast("กรุณากรอกเลขอ้างอิงให้ถูกต้อง");
  const button = $("submitRef");
  button.disabled = true;
  button.textContent = "SUBMITTING...";
  try {
    await api(`/api/orders/${encodeURIComponent(currentOrder.orderNo)}/payment-reference`, {
      method:"POST", body:JSON.stringify({reference})
    });
    $("paymentArea").innerHTML = `
      <div class="eyebrow">PAYMENT SUBMITTED</div>
      <div class="order-code">${esc(currentOrder.orderNo)}</div>
      <strong>WAITING FOR REVIEW</strong>
      <p class="hint">ส่งข้อมูลเรียบร้อยแล้ว กรุณารอผู้ดูแลตรวจสอบยอดโอน</p>
      <button id="trackCurrentOrder" class="main-button">TRACK MY ORDER ↗</button>`;
    $("trackCurrentOrder").addEventListener("click", () => {
      $("lookupOrder").value = currentOrder.orderNo;
      showView("orders");
      lookupOrder();
    });
    toast("แจ้งชำระเงินเรียบร้อย");
  } catch (error) {
    console.error(error);
    toast("ส่งข้อมูลไม่สำเร็จ: " + error.message);
    button.disabled = false;
    button.textContent = "SUBMIT PAYMENT ↗";
  }
}

async function lookupOrder() {
  const orderNo = $("lookupOrder").value.trim();
  if (!orderNo) return toast("กรุณากรอกเลขคำสั่งซื้อ");
  const result = $("orderResult");
  result.innerHTML = '<div class="result">กำลังตรวจสอบคำสั่งซื้อ...</div>';
  try {
    const data = await api(`/api/orders/${encodeURIComponent(orderNo)}`);
    const o = data.order;
    const labels = {
      PENDING_PAYMENT:"รอชำระเงิน",
      WAITING_REVIEW:"รอตรวจสอบการชำระเงิน",
      APPROVED:"อนุมัติแล้ว",
      REJECTED:"คำสั่งซื้อถูกปฏิเสธ",
      COMPLETED:"สำเร็จ"
    };
    result.innerHTML = `
      <div class="result">
        <div class="section-kicker">ORDER DETAILS</div>
        <h3>${esc(o.product_name)}</h3>
        <p>ORDER NUMBER: <b>${esc(o.order_no)}</b></p>
        <p>ROBLOX USERNAME: <b>${esc(o.roblox_username)}</b></p>
        <p>TOTAL: <b>฿${money(o.amount)}</b></p>
        <p>STATUS: <span class="status">${esc(labels[o.status] || o.status)}</span></p>
      </div>`;
  } catch (error) {
    console.error(error);
    result.innerHTML = '<div class="result">ไม่พบคำสั่งซื้อ หรือระบบไม่พร้อมใช้งาน</div>';
  }
}
$("lookupBtn").addEventListener("click", lookupOrder);
$("lookupOrder").addEventListener("keydown", event => {
  if (event.key === "Enter") lookupOrder();
});

loadProducts();
console.log("DUCK CITY PREMIUM STORE READY");
