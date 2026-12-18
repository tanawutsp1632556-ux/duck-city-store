
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { createClient } from "@supabase/supabase-js";
import promptpay from "promptpay-qr";
import QRCode from "qrcode";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 10000);

//==================================================
// DUCK CITY STORE V3.1
// ROOT FILE STRUCTURE
//==================================================

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const required = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "ADMIN_PASSWORD",
    "ROBLOX_INGEST_KEY",
    "PROMPTPAY_ID"
];

for (const key of required) {
    if (!process.env[key]) {
        console.warn(`[CONFIG] Missing ${key}`);
    }
}

//==================================================
// SUPABASE
//==================================================

const supabase =
    process.env.SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
        ? createClient(
            process.env.SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY,
            {
                auth: {
                    persistSession: false
                }
            }
        )
        : null;

//==================================================
// MIDDLEWARE
//==================================================

app.set("trust proxy", 1);

app.use(helmet({
    contentSecurityPolicy: false
}));

app.use(express.json({
    limit: "30kb"
}));

const limiter = rateLimit({
    windowMs: 60000,
    limit: 35,
    standardHeaders: true,
    legacyHeaders: false
});

app.use("/api", limiter);

//==================================================
// HELPERS
//==================================================

const clean = (value, max = 100) =>
    String(value ?? "").trim().slice(0, max);

const hash = value =>
    crypto.createHash("sha256")
        .update(value)
        .digest("hex");

const randomCode = () =>
    `DUCK-${crypto.randomBytes(4).toString("hex").toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

const sendFile = (res, filename) =>
    res.sendFile(path.join(ROOT, filename));

//==================================================
// AUTH
//==================================================

const adminOnly = (req, res, next) => {
    const supplied = String(
        req.headers["x-admin-password"] || ""
    );

    const expected = String(
        process.env.ADMIN_PASSWORD || ""
    );

    const a = Buffer.from(supplied);
    const b = Buffer.from(expected);

    if (
        !expected ||
        a.length !== b.length ||
        !crypto.timingSafeEqual(a, b)
    ) {
        return res.status(401).json({
            error: "UNAUTHORIZED"
        });
    }

    next();
};

const robloxOnly = (req, res, next) => {
    if (
        !process.env.ROBLOX_INGEST_KEY ||
        req.headers["x-api-key"] !== process.env.ROBLOX_INGEST_KEY
    ) {
        return res.status(401).json({
            error: "UNAUTHORIZED"
        });
    }

    next();
};

const dbReady = (req, res, next) => {
    if (!supabase) {
        return res.status(503).json({
            error: "SERVER_NOT_CONFIGURED"
        });
    }

    next();
};

//==================================================
// WEBSITE FILES
// ทุกไฟล์อยู่หน้าแรก GitHub
//==================================================

app.get("/", (req, res) => {
    sendFile(res, "index.html");
});

app.get("/index.html", (req, res) => {
    sendFile(res, "index.html");
});

app.get("/style.css", (req, res) => {
    sendFile(res, "style.css");
});

app.get("/app.js", (req, res) => {
    sendFile(res, "app.js");
});

//==================================================
// DUCK CITY LOGO
//==================================================

app.get("/duck-city-logo.png", (req, res) => {
    res.type("png");
    sendFile(res, "duck-city-logo.png");
});

//==================================================
// ROBLOX USER LOOKUP
//==================================================

async function getRobloxUser(username) {
    const response = await fetch(
        "https://users.roblox.com/v1/usernames/users",
        {
            method: "POST",
            headers: {
                "content-type": "application/json"
            },
            body: JSON.stringify({
                usernames: [username],
                excludeBannedUsers: false
            })
        }
    );

    if (!response.ok) {
        throw new Error("ROBLOX_LOOKUP_FAILED");
    }

    const data = await response.json();

    return data.data?.[0] ?? null;
}

//==================================================
// HEALTH
//==================================================

app.get("/api/health", (req, res) => {
    res.json({
        ok: true,
        service: "DUCK CITY STORE",
        version: "3.1.0"
    });
});

//==================================================
// PRODUCTS
//==================================================

app.get("/api/products", dbReady, async (req, res) => {
    const { data, error } = await supabase
        .from("store_products")
        .select("id,name,description,price,image_url")
        .eq("active", true)
        .order("sort_order");

    if (error) {
        console.error(error);

        return res.status(500).json({
            error: "PRODUCT_LOAD_FAILED"
        });
    }

    res.json({
        products: data
    });
});

//==================================================
// CREATE ORDER
//==================================================

app.post("/api/orders", dbReady, async (req, res) => {
    const productId = clean(req.body.productId, 40);
    const buyerName = clean(req.body.buyerName, 80);

    const username = clean(
        req.body.robloxUsername,
        40
    ).replace(/^@/, "");

    if (
        !productId ||
        !buyerName ||
        !/^[A-Za-z0-9_]{3,20}$/.test(username)
    ) {
        return res.status(400).json({
            error: "INVALID_INPUT"
        });
    }

    const { data: product, error: productError } =
        await supabase
            .from("store_products")
            .select("*")
            .eq("id", productId)
            .eq("active", true)
            .maybeSingle();

    if (productError || !product) {
        return res.status(404).json({
            error: "PRODUCT_NOT_FOUND"
        });
    }

    const orderNo =
        "DC" +
        Date.now().toString(36).toUpperCase() +
        crypto.randomBytes(2).toString("hex").toUpperCase();

    const row = {
        order_no: orderNo,
        product_id: product.id,
        product_name: product.name,
        amount: product.price,
        buyer_name: buyerName,
        roblox_username: username,
        status: "PENDING_PAYMENT"
    };

    const { error } = await supabase
        .from("store_orders")
        .insert(row);

    if (error) {
        console.error(error);

        return res.status(500).json({
            error: "ORDER_CREATE_FAILED"
        });
    }

    let qrDataUrl = null;

    try {
        const payload = promptpay(
            process.env.PROMPTPAY_ID,
            {
                amount: Number(product.price)
            }
        );

        qrDataUrl = await QRCode.toDataURL(
            payload,
            {
                width: 320,
                margin: 1,
                errorCorrectionLevel: "M"
            }
        );
    } catch (error) {
        console.error("QR generation failed:", error);
    }

    res.status(201).json({
        orderNo,
        amount: product.price,
        productName: product.name,
        qrDataUrl,
        status: "PENDING_PAYMENT"
    });
});

//==================================================
// PAYMENT REFERENCE
//==================================================

app.post(
    "/api/orders/:orderNo/payment-reference",
    dbReady,
    async (req, res) => {
        const reference = clean(
            req.body.reference,
            120
        );

        if (reference.length < 4) {
            return res.status(400).json({
                error: "REFERENCE_REQUIRED"
            });
        }

        const { data, error } = await supabase
            .from("store_orders")
            .update({
                payment_reference: reference,
                status: "WAITING_REVIEW",
                updated_at: new Date().toISOString()
            })
            .eq("order_no", clean(req.params.orderNo, 40))
            .eq("status", "PENDING_PAYMENT")
            .select("order_no")
            .maybeSingle();

        if (error) {
            console.error(error);

            return res.status(500).json({
                error: "UPDATE_FAILED"
            });
        }

        if (!data) {
            return res.status(409).json({
                error: "ORDER_NOT_PENDING"
            });
        }

        res.json({
            ok: true,
            status: "WAITING_REVIEW"
        });
    }
);

//==================================================
// ORDER STATUS
//==================================================

app.get(
    "/api/orders/:orderNo",
    dbReady,
    async (req, res) => {
        const { data, error } = await supabase
            .from("store_orders")
            .select(
                "order_no,product_name,amount,roblox_username,status,created_at,updated_at"
            )
            .eq("order_no", clean(req.params.orderNo, 40))
            .maybeSingle();

        if (error) {
            return res.status(500).json({
                error: "ORDER_LOOKUP_FAILED"
            });
        }

        if (!data) {
            return res.status(404).json({
                error: "ORDER_NOT_FOUND"
            });
        }

        res.json({
            order: data
        });
    }
);

//==================================================
// ADMIN ORDERS
//==================================================

app.get(
    "/api/admin/orders",
    dbReady,
    adminOnly,
    async (req, res) => {
        const status = clean(req.query.status, 30);

        let query = supabase
            .from("store_orders")
            .select("*")
            .order("created_at", {
                ascending: false
            })
            .limit(100);

        if (status) {
            query = query.eq("status", status);
        }

        const { data, error } = await query;

        if (error) {
            return res.status(500).json({
                error: "ORDER_LIST_FAILED"
            });
        }

        res.json({
            orders: data
        });
    }
);

//==================================================
// ADMIN APPROVE
//==================================================

app.post(
    "/api/admin/orders/:orderNo/approve",
    dbReady,
    adminOnly,
    async (req, res) => {
        const orderNo = clean(
            req.params.orderNo,
            40
        );

        const { data: order, error: orderError } =
            await supabase
                .from("store_orders")
                .select("*")
                .eq("order_no", orderNo)
                .maybeSingle();

        if (orderError || !order) {
            return res.status(404).json({
                error: "ORDER_NOT_FOUND"
            });
        }

        if (order.status !== "WAITING_REVIEW") {
            return res.status(409).json({
                error: "ORDER_NOT_WAITING_REVIEW"
            });
        }

        let user;

        try {
            user = await getRobloxUser(
                order.roblox_username
            );
        } catch (error) {
            console.error(error);

            return res.status(502).json({
                error: "ROBLOX_LOOKUP_FAILED"
            });
        }

        if (!user) {
            return res.status(400).json({
                error: "ROBLOX_USER_NOT_FOUND"
            });
        }

        const code = randomCode();

        const { data, error } = await supabase
            .from("store_orders")
            .update({
                status: "APPROVED",
                roblox_user_id: user.id,
                redeem_code_hash: hash(code),
                approved_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            })
            .eq("id", order.id)
            .eq("status", "WAITING_REVIEW")
            .select("order_no")
            .maybeSingle();

        if (error || !data) {
            return res.status(409).json({
                error: "APPROVAL_FAILED"
            });
        }

        res.json({
            ok: true,
            orderNo,
            robloxUsername: user.name,
            robloxUserId: user.id,
            redeemCode: code
        });
    }
);

//==================================================
// ADMIN REJECT
//==================================================

app.post(
    "/api/admin/orders/:orderNo/reject",
    dbReady,
    adminOnly,
    async (req, res) => {
        const reason = clean(
            req.body.reason,
            200
        );

        const { data, error } = await supabase
            .from("store_orders")
            .update({
                status: "REJECTED",
                updated_at: new Date().toISOString()
            })
            .eq("order_no", clean(req.params.orderNo, 40))
            .eq("status", "WAITING_REVIEW")
            .select("order_no")
            .maybeSingle();

        if (error) {
            return res.status(500).json({
                error: "REJECT_FAILED"
            });
        }

        if (!data) {
            return res.status(409).json({
                error: "ORDER_NOT_WAITING_REVIEW"
            });
        }

        res.json({
            ok: true,
            reason
        });
    }
);

//==================================================
// ROBLOX REDEEM
//==================================================

app.post(
    "/api/roblox/redeem",
    dbReady,
    robloxOnly,
    async (req, res) => {
        const code = clean(
            req.body.code,
            80
        ).toUpperCase();

        const userId = Number(
            req.body.robloxUserId
        );

        if (
            !code ||
            !Number.isSafeInteger(userId) ||
            userId <= 0
        ) {
            return res.status(400).json({
                error: "INVALID_INPUT"
            });
        }

        const { data, error } = await supabase.rpc(
            "redeem_store_code",
            {
                p_code_hash: hash(code),
                p_roblox_user_id: userId
            }
        );

        if (error) {
            console.error(error);

            return res.status(500).json({
                error: "REDEEM_FAILED"
            });
        }

        res.json(data);
    }
);

//==================================================
// ERROR HANDLER
//==================================================

app.use((err, req, res, next) => {
    console.error("[SERVER ERROR]", err);

    if (res.headersSent) {
        return next(err);
    }

    res.status(500).json({
        error: "INTERNAL_SERVER_ERROR"
    });
});

//==================================================
// 404
//==================================================

app.use((req, res) => {
    res.status(404).json({
        error: "NOT_FOUND"
    });
});

//==================================================
// START
//==================================================

app.listen(PORT, () => {
    console.log("==================================");
    console.log("DUCK CITY STORE V3.1");
    console.log("Website: ROOT FILE MODE");
    console.log("Logo: duck-city-logo.png");
    console.log("API: READY");
    console.log("PORT:", PORT);
    console.log("==================================");
});
