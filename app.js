
const $ = id => document.getElementById(id);

let products = [];
let selected = null;
let currentOrder = null;

//==================================================
// HELPERS
//==================================================

function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function money(value) {
    return Number(value || 0).toLocaleString("th-TH");
}

function toast(message) {
    const element = $("toast");
    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toast.timer);

    toast.timer = setTimeout(() => {
        element.classList.remove("show");
    }, 2800);
}

async function api(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "content-type": "application/json",
            ...(options.headers || {})
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.error || "REQUEST_FAILED");
    }

    return data;
}

//==================================================
// MOUSE LIGHT
//==================================================

document.addEventListener("mousemove", event => {
    document.documentElement.style.setProperty(
        "--mouse-x",
        event.clientX + "px"
    );

    document.documentElement.style.setProperty(
        "--mouse-y",
        event.clientY + "px"
    );
});

//==================================================
// NAVIGATION
//==================================================

function showView(name) {
    $("checkout").classList.add("hidden");
    $("orders").classList.add("hidden");

    $("productGrid").classList.toggle(
        "hidden",
        name !== "shop"
    );

    $("products").classList.toggle(
        "hidden",
        name !== "shop"
    );

    document.querySelectorAll(".nav").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.view === name
        );
    });

    if (name === "shop") {
        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    } else {
        $(name).classList.remove("hidden");

        $(name).scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }
}

document.querySelectorAll(".nav").forEach(button => {
    button.addEventListener("click", () => {
        showView(button.dataset.view);
    });
});

$("exploreButton").addEventListener("click", () => {
    $("products").scrollIntoView({
        behavior: "smooth"
    });
});

//==================================================
// LOAD PRODUCTS
//==================================================

async function loadProducts() {
    const grid = $("productGrid");

    try {
        const data = await api("/api/products");

        products = data.products || [];

        if (!products.length) {
            grid.innerHTML = `
                <div class="loading">
                    NO PRODUCTS AVAILABLE
                </div>
            `;
            return;
        }

        grid.innerHTML = products.map((product, index) => `
            <article class="product">
                <div class="product-icon">
                    ${String(index + 1).padStart(2, "0")}
                </div>

                <h3>${esc(product.name)}</h3>

                <p>
                    ${esc(
                        product.description ||
                        "DUCK CITY PREMIUM ITEM"
                    )}
                </p>

                <div class="price-row">
                    <div class="price">
                        ฿${money(product.price)}
                        <small>THB</small>
                    </div>

                    <button
                        class="buy"
                        data-id="${esc(product.id)}"
                    >
                        SELECT ↗
                    </button>
                </div>
            </article>
        `).join("");

        grid.querySelectorAll(".buy").forEach(button => {
            button.addEventListener("click", () => {
                chooseProduct(button.dataset.id);
            });
        });

    } catch (error) {
        console.error("PRODUCT ERROR:", error);

        grid.innerHTML = `
            <div class="loading">
                ไม่สามารถโหลดสินค้าได้ กรุณาลองใหม่
            </div>
        `;
    }
}

//==================================================
// SELECT PRODUCT
//==================================================

function chooseProduct(id) {
    selected = products.find(product =>
        String(product.id) === String(id)
    );

    if (!selected) return;

    currentOrder = null;

    $("summary").textContent =
        `${selected.name} — ฿${money(selected.price)}`;

    $("paymentArea").innerHTML = `
        <div class="payment-placeholder">
            <div class="payment-symbol">DC</div>
            <strong>PAYMENT METHOD</strong>
            <span>QR PromptPay จะแสดงหลังสร้างคำสั่งซื้อ</span>
        </div>
    `;

    $("checkout").classList.remove("hidden");

    $("createOrder").disabled = false;
    $("createOrder").textContent = "CREATE ORDER ↗";

    $("checkout").scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

$("closeCheckout").addEventListener("click", () => {
    $("checkout").classList.add("hidden");
});

//==================================================
// CREATE ORDER
//==================================================

$("createOrder").addEventListener("click", async () => {
    if (!selected) return;

    const buyerName = $("buyerName").value.trim();
    const robloxUsername = $("robloxUsername").value.trim();

    if (!buyerName || !robloxUsername) {
        toast("กรุณากรอกข้อมูลให้ครบ");
        return;
    }

    if (!/^[A-Za-z0-9_]{3,20}$/.test(robloxUsername)) {
        toast("Roblox Username ไม่ถูกต้อง");
        return;
    }

    const button = $("createOrder");

    button.disabled = true;
    button.textContent = "CREATING ORDER...";

    try {
        currentOrder = await api("/api/orders", {
            method: "POST",
            body: JSON.stringify({
                productId: selected.id,
                buyerName,
                robloxUsername
            })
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

//==================================================
// PAYMENT
//==================================================

function renderPayment() {
    const order = currentOrder;
    const area = $("paymentArea");

    area.innerHTML = `
        <div class="eyebrow">PROMPTPAY PAYMENT</div>

        <div class="order-code">
            ${esc(order.orderNo)}
        </div>

        <p>
            TOTAL PAYMENT
            <strong>฿${money(order.amount)}</strong>
        </p>

        ${
            order.qrDataUrl
                ? `
                    <img
                        src="${esc(order.qrDataUrl)}"
                        alt="PromptPay QR"
                    >
                `
                : `
                    <p class="hint">
                        ไม่สามารถสร้าง QR ได้
                        กรุณาติดต่อผู้ดูแลระบบ
                    </p>
                `
        }

        <label>
            เลขอ้างอิงการโอน

            <input
                id="paymentRef"
                maxlength="120"
                placeholder="กรอกเลขอ้างอิงจากสลิป"
            >
        </label>

        <button id="submitRef" class="main-button">
            SUBMIT PAYMENT ↗
        </button>

        <p class="hint">
            หลังแจ้งชำระเงิน กรุณารอผู้ดูแลตรวจสอบ
        </p>
    `;

    $("submitRef").addEventListener("click", submitPayment);
}

//==================================================
// SUBMIT PAYMENT REFERENCE
//==================================================

async function submitPayment() {
    if (!currentOrder) return;

    const reference = $("paymentRef").value.trim();

    if (reference.length < 4) {
        toast("กรุณากรอกเลขอ้างอิงให้ถูกต้อง");
        return;
    }

    const button = $("submitRef");

    button.disabled = true;
    button.textContent = "SUBMITTING...";

    try {
        await api(
            `/api/orders/${encodeURIComponent(currentOrder.orderNo)}/payment-reference`,
            {
                method: "POST",
                body: JSON.stringify({ reference })
            }
        );

        $("paymentArea").innerHTML = `
            <div class="eyebrow">PAYMENT SUBMITTED</div>

            <div class="order-code">
                ${esc(currentOrder.orderNo)}
            </div>

            <strong>WAITING FOR REVIEW</strong>

            <p class="hint">
                ส่งข้อมูลเรียบร้อยแล้ว
                กรุณารอผู้ดูแลตรวจสอบยอดโอน
            </p>

            <button id="trackCurrentOrder" class="main-button">
                TRACK MY ORDER ↗
            </button>
        `;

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

//==================================================
// ORDER TRACKING
//==================================================

async function lookupOrder() {
    const orderNo = $("lookupOrder").value.trim();

    if (!orderNo) {
        toast("กรุณากรอกเลขคำสั่งซื้อ");
        return;
    }

    const result = $("orderResult");

    result.innerHTML = `
        <div class="result">กำลังตรวจสอบคำสั่งซื้อ...</div>
    `;

    try {
        const data = await api(
            `/api/orders/${encodeURIComponent(orderNo)}`
        );

        const order = data.order;

        const statusNames = {
            PENDING_PAYMENT: "รอชำระเงิน",
            WAITING_REVIEW: "รอตรวจสอบการชำระเงิน",
            APPROVED: "อนุมัติแล้ว",
            REJECTED: "คำสั่งซื้อถูกปฏิเสธ",
            COMPLETED: "สำเร็จ"
        };

        result.innerHTML = `
            <div class="result">
                <div class="section-kicker">ORDER DETAILS</div>

                <h3>${esc(order.product_name)}</h3>

                <p>
                    ORDER NUMBER:
                    <b>${esc(order.order_no)}</b>
                </p>

                <p>
                    ROBLOX USERNAME:
                    <b>${esc(order.roblox_username)}</b>
                </p>

                <p>
                    TOTAL:
                    <b>฿${money(order.amount)}</b>
                </p>

                <p>
                    STATUS:
                    <span class="status">
                        ${esc(statusNames[order.status] || order.status)}
                    </span>
                </p>

                ${
                    order.status === "APPROVED"
                        ? `
                            <p>
                                คำสั่งซื้อได้รับอนุมัติแล้ว
                                กรุณาตรวจสอบข้อมูลรับสิทธิ์
                                จากช่องทางที่ร้านค้ากำหนด
                            </p>
                        `
                        : ""
                }
            </div>
        `;

    } catch (error) {
        console.error(error);

        result.innerHTML = `
            <div class="result">
                ไม่พบคำสั่งซื้อ หรือระบบไม่พร้อมใช้งาน
            </div>
        `;
    }
}

$("lookupBtn").addEventListener("click", lookupOrder);

$("lookupOrder").addEventListener("keydown", event => {
    if (event.key === "Enter") {
        lookupOrder();
    }
});

//==================================================
// START
//==================================================

loadProducts();

console.log("DUCK CITY PREMIUM STORE READY");
