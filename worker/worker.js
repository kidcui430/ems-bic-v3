// ====================================================
// CẤU HÌNH TRÊN CLOUDFLARE DASHBOARD (Settings -> Variables and Secrets):
//   AUTH_SECRET     (bắt buộc, kiểu Secret): chuỗi ngẫu nhiên dài >= 32 ký tự, dùng ký token đăng nhập.
//   ALLOWED_ORIGIN  (tùy chọn): ví dụ https://ems-bic.pages.dev. Để trống = cho mọi domain gọi API.
// ====================================================
let corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function applyCors(env) {
  corsHeaders = {
    ...corsHeaders,
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    Vary: "Origin",
  };
}

const TOKEN_TTL_SECONDS = 12 * 60 * 60; // token sống 12 giờ
const REMEMBER_TTL_SECONDS = 30 * 24 * 60 * 60; // "Ghi nhớ đăng nhập": 30 ngày
const PBKDF2_ITERATIONS = 100000; // tối đa Workers cho phép
const MAX_LOGIN_FAILS = 5;
const LOCK_SECONDS = 5 * 60;
const DEFAULT_PASSWORDS = ["000", "0000"]; // mật khẩu mặc định -> bắt buộc đổi

// Danh sách công đoạn chuẩn (dùng để khởi tạo và đồng bộ cả Lines, Stages và Stages_Config)
const DEFAULT_STAGES = [
  { id: "CAT", line_id: "CUTTING", stage_name: "Cắt", sort_order: 1 },
  { id: "NHIET_LUYEN", line_id: "CUTTING", stage_name: "Nhiệt luyện", sort_order: 2 },
  { id: "DO_CUNG", line_id: "CUTTING", stage_name: "Độ cứng", sort_order: 3 },
  { id: "NC1", line_id: "NC", stage_name: "NC1", sort_order: 4 },
  { id: "NC2", line_id: "NC", stage_name: "NC2", sort_order: 5 },
  { id: "NC3", line_id: "NC", stage_name: "NC3", sort_order: 6 },
  { id: "MNC1", line_id: "MNC", stage_name: "MNC1", sort_order: 7 },
  { id: "MNC2", line_id: "MNC", stage_name: "MNC2", sort_order: 8 },
  { id: "MNC3", line_id: "MNC", stage_name: "MNC3", sort_order: 9 },
  { id: "GS", line_id: "GS_GV", stage_name: "GS", sort_order: 10 },
  { id: "GV", line_id: "GS_GV", stage_name: "GV", sort_order: 11 },
  { id: "GP", line_id: "GP_GE_GI", stage_name: "GP", sort_order: 12 },
  { id: "GE", line_id: "GP_GE_GI", stage_name: "GE", sort_order: 13 },
  { id: "GI", line_id: "GP_GE_GI", stage_name: "GI", sort_order: 14 },
  { id: "BARRY", line_id: "BARRY", stage_name: "Bavia (Barry)", sort_order: 15 },
  { id: "XUAT_GCN", line_id: "ASSY", stage_name: "Đi GCN", sort_order: 16 },
  { id: "NHAN_GCN", line_id: "ASSY", stage_name: "Nhận GCN", sort_order: 17 },
  { id: "LAP_RAP", line_id: "ASSY", stage_name: "Lắp ráp", sort_order: 18 },
  { id: "KIEM_TRA", line_id: "KENSA", stage_name: "Kiểm tra", sort_order: 19 },
  { id: "DONG_THUNG", line_id: "ASSY", stage_name: "Đóng thùng", sort_order: 20 },
];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json;charset=utf-8",
    },
  });
}

// ====================================================
// XÁC THỰC: băm mật khẩu (PBKDF2), token ký HMAC, giới hạn đăng nhập sai
// ====================================================
const encoder = new TextEncoder();

function bytesToB64(bytes) {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}
function b64ToBytes(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}
function toB64Url(b64) {
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64Url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return s;
}
function safeEqual(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pbkdf2(password, saltBytes, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
    key,
    256,
  );
  return new Uint8Array(bits);
}

// Định dạng lưu trong cột password_hash: pbkdf2$<số vòng>$<salt b64>$<hash b64>
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToB64(salt)}$${bytesToB64(hash)}`;
}

function isHashed(stored) {
  return String(stored || "").startsWith("pbkdf2$");
}

async function verifyPassword(password, stored) {
  stored = String(stored || "");
  if (!isHashed(stored)) {
    // Mật khẩu cũ còn ở dạng chữ thường: so sánh rồi sẽ được băm lại sau khi đăng nhập đúng
    return stored !== "" && safeEqual(password, stored);
  }
  const [, iterStr, saltB64, hashB64] = stored.split("$");
  const hash = await pbkdf2(password, b64ToBytes(saltB64), Number(iterStr));
  return safeEqual(bytesToB64(hash), hashB64);
}

async function hmacSign(data, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return toB64Url(bytesToB64(new Uint8Array(sig)));
}

async function signToken(payload, secret) {
  const body = toB64Url(btoa(JSON.stringify(payload)));
  return `${body}.${await hmacSign(body, secret)}`;
}

async function verifyToken(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const expected = await hmacSign(parts[0], secret);
  if (!safeEqual(parts[1], expected)) return null;
  try {
    const payload = JSON.parse(atob(fromB64Url(parts[0])));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

// Token chứa: uid, username, role, line, mcp (true = đang phải đổi mật khẩu mặc định), exp
async function issueToken(user, mustChange, env, ttl = TOKEN_TTL_SECONDS) {
  return signToken(
    {
      uid: user.id,
      username: user.username,
      role: user.role,
      line: String(user.line_id || "").toUpperCase(),
      mcp: Boolean(mustChange),
      exp: Math.floor(Date.now() / 1000) + ttl,
    },
    env.AUTH_SECRET,
  );
}

async function authenticate(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  return verifyToken(token, env.AUTH_SECRET);
}

// Phân quyền theo vai trò (kiểm ở server, không tin trình duyệt)
const SHIP_LINE = "ASSY"; // line được giao hàng OK từ kho cho khách

function isAllowed(auth, method, path) {
  if (path === "/api/change-password") return true;
  if (auth.mcp) return false; // chưa đổi mật khẩu mặc định thì không dùng được API khác
  if (auth.role === "ADMIN") return true;
  if (auth.role === "LEADER") {
    if (method === "POST" && path === "/api/move") return true;
    // Chuyển NG đang giữ tại line sang Kho NG Kensa (kiểm line trong handler)
    if (method === "POST" && path === "/api/ng/transfer") return true;
    // Giao hàng cho khách: chỉ Leader line ASSY
    if (auth.line === SHIP_LINE) {
      if (method === "POST" && path === "/api/ship") return true;
      if (method === "GET" && ["/api/customers", "/api/finished", "/api/shipments"].includes(path)) return true;
    }
    // Xử lý NG: chỉ Leader line Kensa, kiểm tiếp trong handler (cần đọc Stages_Config)
    if (method === "POST" && path === "/api/ng/resolve") return true;
    return (
      method === "GET" &&
      [
        "/api/stages",
        "/api/products",
        "/api/leader/pending",
        "/api/history",
        "/api/dashboard/matrix",
        "/api/ng/list",
      ].includes(path)
    );
  }
  return false;
}

// Chạy đúng 1 lần cho mỗi instance của Worker (không chạy lại ở mỗi request).
// Chỉ THÊM bảng/index nếu chưa có (IF NOT EXISTS), không đổi hay xóa dữ liệu hiện có.
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS Login_Attempts (
       username TEXT PRIMARY KEY,
       fails INTEGER DEFAULT 0,
       locked_until INTEGER DEFAULT 0
     )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS Stages_Config (
       id TEXT PRIMARY KEY,
       stage_name TEXT NOT NULL,
       line_id TEXT NOT NULL,
       sort_order INTEGER DEFAULT 0
     )`,
  ).run();
  // Giao hàng cho khách (Leader ASSY): danh sách khách hàng + phiếu giao theo LOT
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS Customers (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       customer_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
       created_at DATETIME DEFAULT CURRENT_TIMESTAMP
     )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS Shipments (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       lot_number TEXT NOT NULL,
       customer_id INTEGER NOT NULL,
       qty INTEGER NOT NULL,
       ship_date TEXT,
       note TEXT,
       user_id INTEGER,
       created_at DATETIME DEFAULT CURRENT_TIMESTAMP
     )`,
  ).run();
  // Index giúp tra cứu theo LOT/công đoạn và sắp xếp lịch sử nhanh hơn
  const indexes = [
    `CREATE INDEX IF NOT EXISTS idx_shipments_lot ON Shipments (lot_number)`,
    `CREATE INDEX IF NOT EXISTS idx_inventory_lot_stage ON Inventory (lot_number, stage_id)`,
    `CREATE INDEX IF NOT EXISTS idx_txlog_timestamp ON Transactions_Log (timestamp)`,
    // Lịch sử theo LOT (tooltip bảng tiến độ) và lọc LOT theo ngày cấp
    `CREATE INDEX IF NOT EXISTS idx_txlog_po_ts ON Transactions_Log (po_id, timestamp)`,
    `CREATE INDEX IF NOT EXISTS idx_po_month ON Production_Orders (month)`,
  ];
  for (const sql of indexes) {
    try {
      await env.DB.prepare(sql).run();
    } catch (e) {
      console.error("Không tạo được index:", sql, e);
    }
  }
  schemaReady = true;
}

// Đọc lộ trình của mã hàng. Trả về mảng stage_id (viết hoa) hoặc null nếu dữ liệu hỏng/rỗng.
function parseRouting(routingMap) {
  try {
    const arr = typeof routingMap === "string" ? JSON.parse(routingMap) : routingMap;
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const ids = arr.map((s) => String((s && s.stage_id) || "").trim().toUpperCase());
    return ids.every(Boolean) ? ids : null;
  } catch (e) {
    return null;
  }
}

// Kiểm tra lộ trình trước khi lưu mã hàng: phải là mảng hợp lệ và các công đoạn phải tồn tại.
// Lộ trình rỗng vẫn được lưu (khai báo sau), nhưng chưa tạo LOT được cho tới khi có lộ trình.
async function validateRoutingForSave(env, routingStr) {
  let arr;
  try {
    arr = JSON.parse(routingStr);
  } catch (e) {
    return "Lộ trình không hợp lệ (sai định dạng)!";
  }
  if (!Array.isArray(arr)) return "Lộ trình không hợp lệ (phải là danh sách công đoạn)!";
  if (arr.length === 0) return null;
  const route = parseRouting(arr);
  if (!route) return "Lộ trình có bước thiếu mã công đoạn!";
  const known = new Set((await getOrInitStages(env)).map((st) => String(st.id).toUpperCase()));
  const unknown = route.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    return `Lộ trình có công đoạn không tồn tại: ${[...new Set(unknown)].join(", ")}`;
  }
  return checkGcnPair(route);
}

// Gia công ngoài: "Đi GCN" (XUAT_GCN) đứng một mình = hàng đang ở nhà gia công (kiểu 1 bước).
// "Nhận GCN" (NHAN_GCN) là tùy chọn, nếu có thì phải đi liền ngay sau "Đi GCN" (kiểu 2 bước).
const GCN_STAGES = ["XUAT_GCN", "NHAN_GCN"];
function checkGcnPair(route) {
  for (let i = 0; i < route.length; i++) {
    if (route[i] === "NHAN_GCN" && route[i - 1] !== "XUAT_GCN") {
      return "Nhận GCN phải đi liền ngay sau Đi GCN trong lộ trình!";
    }
  }
  return null;
}

// Các LOT đã cấp với mã PO này (PO1610 hoặc PO1610-xx), dùng để chống cấp trùng mã PO
async function findLotsByPrefix(env, prefix) {
  const like = prefix.replace(/[%_\\]/g, (c) => "\\" + c) + "-%";
  const { results } = await env.DB.prepare(
    `SELECT po.po_number, COALESCE(p.product_code, po.product_id) AS product_code
     FROM Production_Orders po
     LEFT JOIN Products p ON CAST(p.id AS TEXT) = CAST(po.product_id AS TEXT)
     WHERE UPPER(po.po_number) = ? OR UPPER(po.po_number) LIKE ? ESCAPE '\\'
     UNION
     SELECT DISTINCT i.lot_number, COALESCE(p.product_code, i.product_id)
     FROM Inventory i
     LEFT JOIN Products p ON CAST(p.id AS TEXT) = CAST(i.product_id AS TEXT)
     WHERE UPPER(i.lot_number) = ? OR UPPER(i.lot_number) LIKE ? ESCAPE '\\'`,
  )
    .bind(prefix, like, prefix, like)
    .all();
  return results || [];
}

// LOT "chưa đụng tới": toàn bộ hàng còn nguyên ở 1 công đoạn (công đoạn đầu), đúng bằng Tổng SL,
// và chưa có giao dịch chuyển/NG nào (bỏ qua giao dịch ADJUST do sửa LOT).
async function getLotUntouchedState(env, order) {
  const lot = String(order.po_number).toUpperCase();
  const { results: inv } = await env.DB.prepare(
    `SELECT stage_id, quantity FROM Inventory WHERE UPPER(lot_number) = ? AND quantity > 0`,
  ).bind(lot).all();
  const moved = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM Transactions_Log
     WHERE UPPER(po_id) = ? AND COALESCE(type, '') NOT IN ('ADJUST', 'RENAME_LOT')`,
  ).bind(lot).first();
  const rows = inv || [];
  const untouched =
    rows.length === 1 &&
    Number(rows[0].quantity) === Number(order.total_qty) &&
    !String(rows[0].stage_id).toUpperCase().endsWith("_NG") &&
    Number(moved?.cnt || 0) === 0;
  return { untouched, stage: rows[0]?.stage_id || "" };
}

// ===== Đổi Số LOT =====
// Số LOT là khóa nối 4 bảng: Production_Orders, Inventory, Transactions_Log, Shipments.
const LOT_NAME_RE = /^[A-Z0-9][A-Z0-9._-]*$/;
const RENAME_LOT_MAX = 300;

// Kiểm tra danh sách đổi tên [{ old, new }]; trả chuỗi lỗi hoặc null
async function checkLotRenames(env, pairs) {
  if (pairs.length === 0) return "Không có LOT nào để đổi!";
  if (pairs.length > RENAME_LOT_MAX) return `Mỗi lần chỉ đổi tối đa ${RENAME_LOT_MAX} LOT!`;
  const seen = new Set();
  for (const p of pairs) {
    if (!p.new || p.new.length > 60 || !LOT_NAME_RE.test(p.new)) {
      return `Số LOT mới "${p.new}" không hợp lệ (chỉ dùng chữ, số, dấu - _ .)`;
    }
    if (seen.has(p.new)) return `Số LOT mới bị trùng nhau: ${p.new}`;
    seen.add(p.new);
  }
  const news = JSON.stringify(pairs.map((p) => p.new));
  const { results } = await env.DB.prepare(
    `SELECT po_number AS lot FROM Production_Orders WHERE UPPER(po_number) IN (SELECT value FROM json_each(?1))
     UNION
     SELECT DISTINCT lot_number FROM Inventory WHERE lot_number IN (SELECT value FROM json_each(?1))`,
  ).bind(news).all();
  const dup = (results || []).map((r) => r.lot);
  if (dup.length > 0) {
    return `Số LOT mới đã tồn tại: ${dup.slice(0, 3).join(", ")}${dup.length > 3 ? "..." : ""}`;
  }
  return null;
}

// Các câu lệnh đổi tên (đưa vào batch). old là Số LOT đúng như đang lưu.
function renameLotStmts(env, pairs, uid) {
  const out = [];
  for (const p of pairs) {
    out.push(
      env.DB.prepare(`UPDATE Production_Orders SET po_number = ? WHERE po_number = ?`).bind(p.new, p.old),
      env.DB.prepare(`UPDATE Inventory SET lot_number = ? WHERE lot_number = ?`).bind(p.new, p.old),
      env.DB.prepare(`UPDATE Transactions_Log SET po_id = ? WHERE po_id = ?`).bind(p.new, p.old),
      env.DB.prepare(`UPDATE Shipments SET lot_number = ? WHERE lot_number = ?`).bind(p.new, p.old),
      env.DB.prepare(
        `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
         VALUES (?, ?, ?, ?, 0, 'RENAME_LOT', ?)`,
      ).bind(uid, p.new, p.old, p.new, `Đổi Số LOT ${p.old} -> ${p.new}`),
    );
  }
  return out;
}

// Giờ VN (UTC+7) dạng "dd/mm/yyyy hh:mm" từ timestamp UTC của D1
function vnTime(ts) {
  const d = new Date(String(ts || "").replace(" ", "T") + "Z");
  if (isNaN(d)) return String(ts || "");
  const v = new Date(d.getTime() + 7 * 3600 * 1000).toISOString();
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 16)}`;
}

// Điều kiện "tồn tại trạm nguồn còn đủ số lượng", dùng chung cho các câu lệnh trong 1 batch
const STOCK_OK_SQL = `(SELECT COALESCE(SUM(quantity), 0) FROM Inventory
  WHERE lot_number = ? AND TRIM(UPPER(stage_id)) = ?) >= ?`;

// Tự động đồng bộ bảng Lines, Stages và Stages_Config trong D1 để không bao giờ bị lỗi khóa ngoại (Foreign Key)
let stagesSeeded = false;
async function getOrInitStages(env) {
  await ensureSchema(env);

  // Khởi tạo công đoạn mặc định + đồng bộ Lines/Stages: chỉ làm 1 lần mỗi instance
  if (!stagesSeeded) {
    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM Stages_Config`,
    ).first();

    if (!countRow || Number(countRow.cnt) === 0) {
      const insertStmts = DEFAULT_STAGES.map((s) =>
        env.DB.prepare(
          `INSERT OR IGNORE INTO Stages_Config (id, stage_name, line_id, sort_order) VALUES (?, ?, ?, ?)`,
        ).bind(s.id, s.stage_name, s.line_id, s.sort_order),
      );
      await env.DB.batch(insertStmts);
    }

    // Đảm bảo bảng Lines và bảng Stages gốc trong D1 có đủ Line BARRY và các công đoạn mới.
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR IGNORE INTO Lines (line_id, line_name) VALUES ('BARRY', 'Line Barry')`,
        ),
        env.DB.prepare(
          `INSERT OR IGNORE INTO Stages (stage_id, line_id, stage_name)
           SELECT id, line_id, stage_name FROM Stages_Config`,
        ),
      ]);
    } catch (e) {
      console.error("Đồng bộ Lines/Stages thất bại:", e);
    }
    stagesSeeded = true;
  }

  // Nhớ danh sách công đoạn 60 giây trong bộ nhớ worker (gần như request nào cũng cần, ít khi đổi).
  // Sửa công đoạn thì gọi clearStagesCache(). Instance khác tự cập nhật sau tối đa 60 giây.
  if (stagesCache && Date.now() - stagesCache.at < STAGES_CACHE_MS) {
    return stagesCache.data.slice();
  }
  const { results } = await env.DB.prepare(
    `SELECT id, stage_name, line_id, sort_order FROM Stages_Config ORDER BY sort_order ASC, rowid ASC`,
  ).all();

  const data = results && results.length > 0 ? results : DEFAULT_STAGES;
  stagesCache = { at: Date.now(), data };
  return data.slice();
}
const STAGES_CACHE_MS = 60 * 1000;
let stagesCache = null;
function clearStagesCache() {
  stagesCache = null;
}

// "Phiên bản dữ liệu": đổi mỗi khi tồn/LOT/lịch sử thay đổi (mọi thao tác đều ghi Transactions_Log
// hoặc thêm dòng mới). MAX(id) của khóa chính chỉ đọc ~1 dòng mỗi bảng, nên rất rẻ so với tải lại cả bảng.
// Client gửi ?v=<phiên bản đã có>; trùng thì trả {unchanged:true} thay vì truy vấn nặng.
async function getDataVersion(env) {
  const r = await env.DB.prepare(
    `SELECT (SELECT MAX(id) FROM Transactions_Log) AS t,
            (SELECT MAX(id) FROM Inventory) AS i,
            (SELECT MAX(id) FROM Production_Orders) AS p`,
  ).first();
  return `${r?.t || 0}.${r?.i || 0}.${r?.p || 0}`;
}

// Ghi log khi 1 truy vấn đọc quá nhiều dòng (D1 tính phí/giới hạn theo số dòng đọc). Xem ở Workers → Logs.
const HEAVY_ROWS_READ = 5000;
function logHeavy(label, res) {
  const n = Number(res?.meta?.rows_read) || 0;
  if (n > HEAVY_ROWS_READ) console.log(`[D1 nặng] ${label}: đọc ${n} dòng`);
  return res;
}

// Line Kensa = line của công đoạn Kiểm tra (id KIEM_TRA, hoặc tên "Kiểm tra").
// Mọi NG gom về kho NG của line này, chỉ Leader line này được xử lý.
async function getKensaLine(env) {
  const stages = await getOrInitStages(env);
  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .trim();
  const hub =
    stages.find((s) => String(s.id).toUpperCase() === "KIEM_TRA") ||
    stages.find((s) => norm(s.stage_name) === "kiem tra");
  return hub ? String(hub.line_id || "").toUpperCase() : "KENSA";
}

// ====================================================
// CHỌN LOT CHO BẢNG TIẾN ĐỘ (lọc ở server để dữ liệu không phình mãi)
// scope=active (mặc định): LOT còn hàng đang chạy, còn NG chưa xử lý, hoặc có thay đổi trong 3 ngày.
// scope=all: mọi LOT, kèm bộ lọc ngày cấp / Số LOT / mã hàng / trạng thái. Luôn có trần `limit`.
// Trả về { sql, binds, limit } để ghép vào "WITH sel AS (...)" (không bind danh sách LOT: D1 giới hạn 100 tham số).
// ====================================================
const MATRIX_LIMIT_DEFAULT = 500;
const MATRIX_LIMIT_MAX = 1000;
const NG_STAGE_SQL = `((substr(UPPER(i.stage_id), -3) = '_NG' OR substr(UPPER(i.stage_id), -4) = '_NGK' OR UPPER(i.stage_id) = 'NG') AND UPPER(i.stage_id) != 'SCRAP_NG')`;
const END_STAGE_SQL = `UPPER(i.stage_id) IN ('THANH_PHAM', 'THÀNH_PHẨM', 'DA_GIAO', 'SCRAP_NG', 'DELETED')`;

function likeParam(v) {
  return "%" + String(v).replace(/[%_\\]/g, (c) => "\\" + c) + "%";
}

// ===== Đổi mã công đoạn (X -> NEW) =====
// Mã công đoạn nằm ở: Stages_Config.id, Stages.stage_id, Inventory.stage_id (X, X_NG, X_NGK),
// Transactions_Log.from_stage/to_stage (X, X_NG, X_NGK) và Products.routing_map (JSON).
// LƯU Ý: sau này thêm bảng có cột stage_id (Machines, Production_Plans, BOM...) phải đổi thêm ở đây.
// Mã hệ thống mà code dựa vào thì không cho đổi (chỉ đổi tên hiển thị / Line).
const SYSTEM_STAGE_IDS = [
  "KHO", "XUAT_GCN", "NHAN_GCN", "KIEM_TRA", "THANH_PHAM", "DA_GIAO", "SCRAP_NG", "NG", "DELETED",
];
async function renameStageId(env, oldId, newId, stgName, stgLine, uid) {
  const bad = (error, status = 400) => ({ status, body: { error } });
  if (!/^[A-Z0-9_]+$/.test(newId)) {
    return bad("Mã công đoạn mới chỉ gồm chữ A-Z, số và dấu gạch dưới (_).");
  }
  if (/_NGK?$/.test(newId)) {
    return bad("Mã công đoạn không được kết thúc bằng _NG hoặc _NGK.");
  }
  if (SYSTEM_STAGE_IDS.includes(oldId) || SYSTEM_STAGE_IDS.includes(newId)) {
    return bad(`Mã hệ thống (${SYSTEM_STAGE_IDS.join(", ")}) không đổi được. Chỉ đổi tên hoặc Line.`);
  }
  if (!stgName || !stgLine) return bad("Thiếu Tên công đoạn hoặc Line!");
  const cur = await env.DB.prepare(`SELECT id FROM Stages_Config WHERE UPPER(id) = ?`)
    .bind(oldId)
    .first();
  if (!cur) return bad(`Không tìm thấy công đoạn ${oldId}.`, 404);
  const dup = await env.DB.prepare(
    `SELECT id FROM Stages_Config WHERE UPPER(id) = ?
     UNION ALL SELECT stage_id FROM Inventory WHERE UPPER(stage_id) IN (?, ?, ?) LIMIT 1`,
  )
    .bind(newId, newId, `${newId}_NG`, `${newId}_NGK`)
    .first();
  if (dup) return bad(`Mã công đoạn "${newId}" đã tồn tại hoặc còn dữ liệu cũ, hãy chọn mã khác.`);

  // Lộ trình các mã hàng có dùng công đoạn này
  const prods = (await env.DB.prepare(`SELECT id, routing_map FROM Products`).all()).results || [];
  const prodStmts = [];
  let prodCount = 0;
  for (const p of prods) {
    let steps;
    try {
      steps = JSON.parse(p.routing_map || "[]");
    } catch (e) {
      continue;
    }
    if (!Array.isArray(steps)) continue;
    let hit = false;
    const next = steps.map((s) => {
      if (s && String(s.stage_id || "").trim().toUpperCase() === oldId) {
        hit = true;
        return { ...s, stage_id: newId };
      }
      return s;
    });
    if (!hit) continue;
    prodCount++;
    prodStmts.push(
      env.DB.prepare(`UPDATE Products SET routing_map = ? WHERE id = ?`).bind(
        JSON.stringify(next),
        p.id,
      ),
    );
  }

  const mapCase = (col) => `CASE UPPER(${col})
      WHEN ?1 THEN ?4 WHEN ?2 THEN ?5 WHEN ?3 THEN ?6 ELSE ${col} END`;
  const ids = [oldId, `${oldId}_NG`, `${oldId}_NGK`, newId, `${newId}_NG`, `${newId}_NGK`];
  const invCount = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM Inventory WHERE UPPER(stage_id) IN (?, ?, ?)`,
  )
    .bind(ids[0], ids[1], ids[2])
    .first();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE Stages_Config SET id = ?, stage_name = ?, line_id = ? WHERE UPPER(id) = ?`,
      ).bind(newId, stgName, stgLine, oldId),
      env.DB.prepare(`INSERT OR IGNORE INTO Lines (line_id, line_name) VALUES (?, ?)`).bind(
        stgLine,
        `Line ${stgLine}`,
      ),
      env.DB.prepare(`DELETE FROM Stages WHERE UPPER(stage_id) = ?`).bind(newId),
      env.DB.prepare(
        `UPDATE Stages SET stage_id = ?, stage_name = ?, line_id = ? WHERE UPPER(stage_id) = ?`,
      ).bind(newId, stgName, stgLine, oldId),
      env.DB.prepare(
        `UPDATE Inventory SET stage_id = ${mapCase("stage_id")}
         WHERE UPPER(stage_id) IN (?1, ?2, ?3)`,
      ).bind(...ids),
      env.DB.prepare(
        `UPDATE Transactions_Log
           SET from_stage = ${mapCase("from_stage")}, to_stage = ${mapCase("to_stage")}
         WHERE COALESCE(type, '') NOT IN ('RENAME', 'RENAME_LOT', 'RENAME_STAGE')
           AND (UPPER(from_stage) IN (?1, ?2, ?3) OR UPPER(to_stage) IN (?1, ?2, ?3))`,
      ).bind(...ids),
      ...prodStmts,
      env.DB.prepare(
        `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
         VALUES (?, NULL, ?, ?, 0, 'RENAME_STAGE', ?)`,
      ).bind(uid, oldId, newId, `Đổi mã công đoạn ${oldId} -> ${newId} (${stgName})`),
    ]);
  } catch (e) {
    console.error("Đổi mã công đoạn thất bại:", e);
    return bad("Không đổi được mã công đoạn (dữ liệu vừa thay đổi hoặc bị trùng). Không có gì bị thay đổi, hãy thử lại.", 409);
  }
  return {
    status: 200,
    body: { success: true, renamed: true, id: newId, products: prodCount, inventory_rows: Number(invCount?.n) || 0 },
  };
}

// Chuỗi tìm: viết hoa, bỏ khoảng trắng . _ - / (khớp với normSqlCol)
function normSearchKey(v) {
  return String(v || "").toUpperCase().replace(/[\s._\-\/]/g, "");
}
function normSqlCol(col) {
  return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(UPPER(${col}), ' ', ''), '.', ''), '_', ''), '-', ''), '/', '')`;
}

function buildLotSelection(url, lineStages) {
  const sp = url.searchParams;
  const scope = sp.get("scope") === "all" ? "all" : "active";
  const status = String(sp.get("status") || "").toUpperCase();
  const from = String(sp.get("from") || "").trim();
  const to = String(sp.get("to") || "").trim();
  // So khớp bỏ gạch/chấm/khoảng trắng: "8210" ra HGC-26050082-10
  const lot = normSearchKey(sp.get("lot"));
  const code = normSearchKey(sp.get("code"));
  const q = normSearchKey(sp.get("q"));
  const limit = Math.min(
    MATRIX_LIMIT_MAX,
    Math.max(1, parseInt(sp.get("limit")) || MATRIX_LIMIT_DEFAULT),
  );

  const where = [];
  const binds = [];
  if (scope === "active") {
    where.push(`(b.wip > 0 OR b.ng > 0 OR b.upd >= datetime('now', '-3 days'))`);
  }
  if (status === "WIP") where.push(`b.wip > 0`);
  else if (status === "HAS_NG") where.push(`(b.ng + b.scrap) > 0`);
  else if (status === "DONE") where.push(`(b.done > 0 AND b.wip = 0)`);
  else if (status === "SHIPPED") where.push(`b.shipped > 0`);
  if (from) {
    where.push(`b.month >= ?`);
    binds.push(from);
  }
  if (to) {
    where.push(`b.month <= ?`);
    binds.push(to);
  }
  if (lot) {
    where.push(`${normSqlCol("b.lot_number")} LIKE ? ESCAPE '\\'`);
    binds.push(likeParam(lot));
  }
  if (code) {
    where.push(`${normSqlCol("COALESCE(b.pcode, '')")} LIKE ? ESCAPE '\\'`);
    binds.push(likeParam(code));
  }
  if (q) {
    where.push(`(${normSqlCol("b.lot_number")} LIKE ? ESCAPE '\\' OR ${normSqlCol("COALESCE(b.pcode, '')")} LIKE ? ESCAPE '\\')`);
    binds.push(likeParam(q), likeParam(q));
  }
  if (lineStages && lineStages.length > 0) {
    // LOT đang có hàng / NG ở công đoạn của line, hoặc từng đi qua line (theo lịch sử)
    const ph = lineStages.map(() => "?").join(",");
    where.push(`(b.lot_number IN (
        SELECT lot_number FROM Inventory
        WHERE quantity > 0 AND REPLACE(REPLACE(UPPER(stage_id), '_NGK', ''), '_NG', '') IN (${ph}))
      OR b.lot_number IN (
        SELECT po_id FROM Transactions_Log
        WHERE (REPLACE(REPLACE(UPPER(from_stage), '_NGK', ''), '_NG', '') IN (${ph}) OR UPPER(to_stage) IN (${ph}))
        ${scope === "active" ? "AND timestamp >= datetime('now', '-7 days')" : ""}))`);
    binds.push(...lineStages, ...lineStages, ...lineStages);
  }

  const sql = `
    SELECT b.lot_number, COUNT(*) OVER () AS total
    FROM (
      SELECT a.*, po.month AS month,
        COALESCE(
          (SELECT p.product_code FROM Products p WHERE p.id = COALESCE(po.product_id, a.pid)),
          (SELECT p.product_code FROM Products p WHERE p.product_code = a.pid)
        ) AS pcode
      FROM (
        SELECT i.lot_number,
          MAX(i.product_id) AS pid,
          SUM(CASE WHEN i.quantity > 0 AND NOT ${NG_STAGE_SQL} AND NOT ${END_STAGE_SQL} THEN i.quantity ELSE 0 END) AS wip,
          SUM(CASE WHEN i.quantity > 0 AND ${NG_STAGE_SQL} THEN i.quantity ELSE 0 END) AS ng,
          SUM(CASE WHEN i.quantity > 0 AND UPPER(i.stage_id) = 'SCRAP_NG' THEN i.quantity ELSE 0 END) AS scrap,
          SUM(CASE WHEN i.quantity > 0 AND UPPER(i.stage_id) IN ('THANH_PHAM', 'THÀNH_PHẨM') THEN i.quantity ELSE 0 END) AS done,
          SUM(CASE WHEN i.quantity > 0 AND UPPER(i.stage_id) = 'DA_GIAO' THEN i.quantity ELSE 0 END) AS shipped,
          MAX(i.updated_at) AS upd
        FROM Inventory i
        GROUP BY i.lot_number
      ) a
      LEFT JOIN Production_Orders po ON po.po_number = a.lot_number
    ) b
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY COALESCE(b.month, '') DESC, b.lot_number DESC
    LIMIT ${limit}`;
  return { sql, binds, limit };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    applyCors(env);
    if (method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      if (!env.AUTH_SECRET || String(env.AUTH_SECRET).length < 16) {
        return jsonResponse(
          {
            error:
              "Máy chủ chưa cấu hình AUTH_SECRET (Settings -> Variables and Secrets, tối thiểu 16 ký tự).",
          },
          500,
        );
      }

      await ensureSchema(env);

      // ====================================================
      // 1. API ĐĂNG NHẬP & ĐỔI MẬT KHẨU
      // ====================================================
      if (path === "/api/login" && method === "POST") {
        const body = await request.json();
        const username = String(body.username || "").trim().toUpperCase();
        const password = String(body.password || "");
        const now = Math.floor(Date.now() / 1000);

        const attempt = await env.DB.prepare(
          `SELECT fails, locked_until FROM Login_Attempts WHERE username = ?`,
        )
          .bind(username)
          .first();
        if (attempt && Number(attempt.locked_until) > now) {
          const wait = Math.ceil((Number(attempt.locked_until) - now) / 60);
          return jsonResponse(
            { error: `Đăng nhập sai quá nhiều lần. Thử lại sau ${wait} phút.` },
            429,
          );
        }

        const row = username
          ? await env.DB.prepare(
              `SELECT id, username, full_name, role, line_id, password_hash
               FROM Users WHERE UPPER(username) = ?`,
            )
              .bind(username)
              .first()
          : null;

        const ok = row ? await verifyPassword(password, row.password_hash) : false;
        if (!ok) {
          const fails = (attempt ? Number(attempt.fails) : 0) + 1;
          const lockedUntil = fails >= MAX_LOGIN_FAILS ? now + LOCK_SECONDS : 0;
          await env.DB.prepare(
            `INSERT INTO Login_Attempts (username, fails, locked_until) VALUES (?, ?, ?)
             ON CONFLICT(username) DO UPDATE SET fails = excluded.fails, locked_until = excluded.locked_until`,
          )
            .bind(username, lockedUntil ? 0 : fails, lockedUntil)
            .run();
          return jsonResponse({ error: "Sai tài khoản hoặc mật khẩu!" }, 401);
        }

        await env.DB.prepare(`DELETE FROM Login_Attempts WHERE username = ?`)
          .bind(username)
          .run();

        // Băm lại mật khẩu cũ (chữ thường) ngay lần đăng nhập đúng đầu tiên
        if (!isHashed(row.password_hash)) {
          await env.DB.prepare(`UPDATE Users SET password_hash = ? WHERE id = ?`)
            .bind(await hashPassword(password), row.id)
            .run();
        }

        const mustChange = DEFAULT_PASSWORDS.includes(password);
        return jsonResponse({
          success: true,
          user: {
            id: row.id,
            username: row.username,
            full_name: row.full_name,
            role: row.role,
            line_id: row.line_id,
            must_change_password: mustChange,
            // Ghi nhớ đăng nhập 30 ngày (trừ khi đang phải đổi mật khẩu mặc định)
            token: await issueToken(
              row,
              mustChange,
              env,
              body.remember && !mustChange ? REMEMBER_TTL_SECONDS : TOKEN_TTL_SECONDS,
            ),
          },
        });
      }

      // Mọi API còn lại bắt buộc có token hợp lệ + đúng quyền
      const auth = await authenticate(request, env);
      if (!auth) {
        return jsonResponse(
          { error: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại!" },
          401,
        );
      }
      if (!isAllowed(auth, method, path)) {
        return jsonResponse({ error: "Bạn không có quyền thực hiện thao tác này!" }, 403);
      }

      if (path === "/api/change-password" && method === "POST") {
        const body = await request.json();
        const oldPassword = String(body.old_password || "");
        const newPassword = String(body.new_password || "");
        if (newPassword.length < 4 || DEFAULT_PASSWORDS.includes(newPassword)) {
          return jsonResponse(
            { error: "Mật khẩu mới phải từ 4 ký tự và không được là mật khẩu mặc định!" },
            400,
          );
        }
        const me = await env.DB.prepare(
          `SELECT id, username, role, line_id, password_hash FROM Users WHERE id = ?`,
        )
          .bind(auth.uid)
          .first();
        if (!me || !(await verifyPassword(oldPassword, me.password_hash))) {
          return jsonResponse({ error: "Mật khẩu hiện tại không đúng!" }, 400);
        }
        await env.DB.prepare(`UPDATE Users SET password_hash = ? WHERE id = ?`)
          .bind(await hashPassword(newPassword), me.id)
          .run();
        return jsonResponse({
          success: true,
          token: await issueToken(
            me,
            false,
            env,
            body.remember ? REMEMBER_TTL_SECONDS : TOKEN_TTL_SECONDS,
          ),
        });
      }

      // ====================================================
      // 2. API LUÂN CHUYỂN CÔNG ĐOẠN (/api/move)
      // ====================================================
      if (path === "/api/move" && method === "POST") {
        const body = await request.json();
        const lot_num = String(body.lot_number || body.po_id || "").trim();
        const from_stage = String(body.from_stage || "")
          .trim()
          .toUpperCase();
        const qPass = Math.max(0, parseInt(body.qty_pass) || 0);
        const qNG = Math.max(0, parseInt(body.qty_ng) || 0);
        const totalMove = qPass + qNG;
        const userId = auth.uid; // lấy từ token, không tin dữ liệu client gửi lên
        const isOutsource = Boolean(body.is_outsource);

        if (!lot_num || !from_stage || totalMove <= 0) {
          return jsonResponse(
            { error: "Dữ liệu số lượng hoặc LOT không hợp lệ!" },
            400,
          );
        }

        // LEADER chỉ được thao tác trên công đoạn thuộc line của mình
        if (auth.role === "LEADER") {
          const allStages = await getOrInitStages(env);
          const st = allStages.find(
            (s) => String(s.id).toUpperCase() === from_stage,
          );
          const stageLine = st ? String(st.line_id).toUpperCase() : from_stage;
          if (stageLine !== auth.line) {
            return jsonResponse(
              { error: "Công đoạn này không thuộc line của bạn!" },
              403,
            );
          }
        }

        const currentInv = await env.DB.prepare(
          `SELECT product_id, quantity
           FROM Inventory
           WHERE lot_number = ? AND TRIM(UPPER(stage_id)) = ?
           LIMIT 1`,
        )
          .bind(lot_num, from_stage)
          .first();

        if (!currentInv || Number(currentInv.quantity) < totalMove) {
          const avail = currentInv ? Number(currentInv.quantity) : 0;
          return jsonResponse(
            {
              error: `Số lượng thao tác (${totalMove}) vượt quá tồn thực tế tại trạm (${avail})!`,
            },
            400,
          );
        }

        const final_p_id = currentInv.product_id || body.product_id;

        const product = await env.DB.prepare(
          `SELECT routing_map
           FROM Products
           WHERE CAST(id AS TEXT) = CAST(? AS TEXT) OR UPPER(product_code) = UPPER(?)`,
        )
          .bind(String(final_p_id || ""), String(final_p_id || ""))
          .first();

        if (!product) {
          return jsonResponse({ error: "Không tìm thấy mã sản phẩm!" }, 404);
        }

        // Gia công ngoài (GCN) đi THEO LỘ TRÌNH: ... → XUAT_GCN (chờ đi) → NHAN_GCN (đang GCN) → ...
        let next_stage = "THANH_PHAM";
        const route = parseRouting(product.routing_map);
        if (!route) {
          return jsonResponse(
            { error: "Lộ trình của mã hàng bị trống hoặc hỏng, vui lòng kiểm tra lại ở tab Mã Hàng!" },
            400,
          );
        }
        const currentIndex = route.indexOf(from_stage);
        if (currentIndex !== -1) {
          if (currentIndex < route.length - 1) next_stage = route[currentIndex + 1];
        } else if (GCN_STAGES.includes(from_stage)) {
          // LOT cũ bị đẩy vào GCN dù lộ trình không có GCN: trả về đúng luồng
          // (công đoạn kế tiếp sau công đoạn gốc đã gửi hàng đi), không bao giờ nhảy thẳng vào kho.
          const origin = await env.DB.prepare(
            `SELECT from_stage FROM Transactions_Log
             WHERE po_id = ? AND type = 'PASS' AND UPPER(to_stage) = 'XUAT_GCN'
             ORDER BY timestamp DESC, id DESC LIMIT 1`,
          )
            .bind(lot_num)
            .first();
          const originIdx = origin
            ? route.indexOf(String(origin.from_stage || "").trim().toUpperCase())
            : -1;
          if (originIdx === -1) {
            return jsonResponse(
              {
                error: `LOT ${lot_num} đang ở ${from_stage} nhưng lộ trình mã hàng không có gia công ngoài và không xác định được công đoạn gốc. Nhờ Leader Kiểm tra/Admin xử lý (NG → REWORK về công đoạn đúng).`,
              },
              400,
            );
          }
          next_stage = originIdx < route.length - 1 ? route[originIdx + 1] : "THANH_PHAM";
        } else {
          // Mọi công đoạn khác không có trong lộ trình thì báo lỗi, không tự đẩy vào kho thành phẩm.
          return jsonResponse(
            { error: `Công đoạn ${from_stage} không nằm trong lộ trình của mã hàng này!` },
            400,
          );
        }
        // Client cũ còn gửi is_outsource: chỉ chấp nhận khi bước kế tiếp đúng là Đi GCN
        if (isOutsource && next_stage !== "XUAT_GCN") {
          return jsonResponse(
            { error: "Mã hàng này không có công đoạn Đi GCN ngay sau công đoạn hiện tại trong lộ trình!" },
            400,
          );
        }

        // Chặn bấm 2 lần: cùng người, cùng LOT, cùng công đoạn, cùng số lượng trong 15 giây gần nhất
        const dupMove = await env.DB.prepare(
          `SELECT id FROM Transactions_Log
           WHERE po_id = ? AND user_id = ? AND UPPER(from_stage) = ?
             AND type = ? AND qty = ? AND timestamp >= datetime('now', '-15 seconds')
           LIMIT 1`,
        )
          .bind(lot_num, userId, from_stage, qPass > 0 ? "PASS" : "NG", qPass > 0 ? qPass : qNG)
          .first();
        if (dupMove) {
          return jsonResponse(
            {
              error:
                "LOT này vừa được chuyển với cùng số lượng. Kiểm tra lại bảng, nếu đúng là chuyển thêm thì đợi vài giây rồi bấm lại.",
            },
            409,
          );
        }

        // Toàn bộ batch chạy trong 1 transaction. Mỗi câu lệnh đều kiểm lại "tồn còn đủ"
        // nên nếu 2 người thao tác cùng lúc, người đến sau bị từ chối chứ không làm tồn âm.
        const stockBinds = [lot_num, from_stage, totalMove];
        const stmts = [];

        if (qPass > 0) {
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
               SELECT ?, ?, ?, ?, CURRENT_TIMESTAMP WHERE ${STOCK_OK_SQL}
               ON CONFLICT(product_id, lot_number, stage_id)
               DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
            ).bind(final_p_id, lot_num, next_stage, qPass, ...stockBinds),
          );
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type)
               SELECT ?, ?, ?, ?, ?, 'PASS' WHERE ${STOCK_OK_SQL}`,
            ).bind(userId, lot_num, from_stage, next_stage, qPass, ...stockBinds),
          );
        }

        if (qNG > 0) {
          const ngStageId = `${from_stage}_NG`;
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
               SELECT ?, ?, ?, ?, CURRENT_TIMESTAMP WHERE ${STOCK_OK_SQL}
               ON CONFLICT(product_id, lot_number, stage_id)
               DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
            ).bind(final_p_id, lot_num, ngStageId, qNG, ...stockBinds),
          );
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type)
               SELECT ?, ?, ?, 'KHO_NG', ?, 'NG' WHERE ${STOCK_OK_SQL}`,
            ).bind(userId, lot_num, from_stage, qNG, ...stockBinds),
          );
        }

        // Câu cuối: trừ tồn nguồn (chỉ khi còn đủ). Nếu 0 dòng bị đổi thì các câu trên cũng đã bị bỏ qua.
        stmts.push(
          env.DB.prepare(
            `UPDATE Inventory
             SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
             WHERE lot_number = ? AND TRIM(UPPER(stage_id)) = ? AND quantity >= ?`,
          ).bind(totalMove, lot_num, from_stage, totalMove),
        );

        const batchRes = await env.DB.batch(stmts);
        const deducted = batchRes[batchRes.length - 1];
        if (!deducted || !deducted.meta || Number(deducted.meta.changes) < 1) {
          return jsonResponse(
            { error: "Tồn tại trạm vừa thay đổi (có người khác đang thao tác). Vui lòng tải lại danh sách và thử lại!" },
            409,
          );
        }
        return jsonResponse({ success: true, routed_to: next_stage });
      }

      // Hoàn tác 1 lần chuyển Đạt (PASS) bị nhầm: trả đúng số lượng về công đoạn cũ (chỉ ADMIN, qua isAllowed)
      if (path === "/api/move/undo" && method === "POST") {
        const body = await request.json();
        const logId = parseInt(body.log_id);
        if (!Number.isInteger(logId) || logId <= 0) {
          return jsonResponse({ error: "Thiếu mã giao dịch cần hoàn tác!" }, 400);
        }
        const log = await env.DB.prepare(
          `SELECT id, po_id, from_stage, to_stage, qty, type, timestamp FROM Transactions_Log WHERE id = ?`,
        )
          .bind(logId)
          .first();
        if (!log) return jsonResponse({ error: "Không tìm thấy giao dịch!" }, 404);
        if (log.type !== "PASS" && log.type !== "NG") {
          return jsonResponse({ error: "Chỉ hoàn tác được lần chuyển Đạt (PASS) hoặc ghi NG!" }, 400);
        }
        const isNG = log.type === "NG";
        const lot_num = String(log.po_id);
        const backTo = String(log.from_stage || "").trim().toUpperCase();
        // Ghi NG: hàng nằm ở <STAGE>_NG (to_stage log là chữ cố định KHO_NG) -> trả về tồn OK của STAGE
        const takeFrom = isNG
          ? backTo ? `${backTo}_NG` : ""
          : String(log.to_stage || "").trim().toUpperCase();
        const moved = Number(log.qty) || 0;
        if (!backTo || !takeFrom || moved <= 0) {
          return jsonResponse({ error: "Giao dịch không đủ thông tin để hoàn tác!" }, 400);
        }
        // Cho hoàn tác từng phần: cộng các lần đã hoàn tác của dòng này
        const undoTag = `Hoàn tác #${logId}:`;
        const doneRow = await env.DB.prepare(
          `SELECT COALESCE(SUM(qty), 0) AS q FROM Transactions_Log WHERE po_id = ? AND type = 'UNDO' AND note LIKE ?`,
        )
          .bind(lot_num, `${undoTag}%`)
          .first();
        const remain = moved - (Number(doneRow?.q) || 0);
        if (remain <= 0) return jsonResponse({ error: "Lần chuyển này đã được hoàn tác hết!" }, 400);
        const qty = body.qty === undefined || body.qty === null || body.qty === "" ? remain : Number(body.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > remain) {
          return jsonResponse({ error: `Số lượng trả về phải từ 1 đến ${remain}!` }, 400);
        }

        const stageName = async (id) => {
          const st = (await getOrInitStages(env)).find((s) => String(s.id).toUpperCase() === id);
          return st ? st.stage_name : id;
        };
        const src = await env.DB.prepare(
          `SELECT product_id, quantity FROM Inventory
           WHERE lot_number = ? AND TRIM(UPPER(stage_id)) = ? ORDER BY quantity DESC LIMIT 1`,
        )
          .bind(lot_num, takeFrom)
          .first();
        const have = src ? Number(src.quantity) : 0;
        if (have < qty && isNG) {
          return jsonResponse(
            {
              error: `NG tại line ${await stageName(backTo)} chỉ còn ${have}/${qty} của LOT ${lot_num}: phần còn lại đã chuyển Kho NG Kensa hoặc đã xử lý, không hoàn tác được.`,
            },
            400,
          );
        }
        if (have < qty) {
          return jsonResponse(
            {
              error: `${await stageName(takeFrom)} chỉ còn ${have}/${qty} của LOT ${lot_num}: hàng đã chuyển tiếp. Hãy hoàn tác lần chuyển sau trước.`,
            },
            400,
          );
        }
        const stockBinds = [lot_num, takeFrom, qty];
        const batchRes = await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
             SELECT ?, ?, ?, ?, CURRENT_TIMESTAMP WHERE ${STOCK_OK_SQL}
             ON CONFLICT(product_id, lot_number, stage_id)
             DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
          ).bind(src.product_id, lot_num, backTo, qty, ...stockBinds),
          env.DB.prepare(
            `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
             SELECT ?, ?, ?, ?, ?, 'UNDO', ? WHERE ${STOCK_OK_SQL}`,
          ).bind(
            auth.uid, lot_num, takeFrom, backTo, qty,
            isNG
              ? `${undoTag} trả ${qty}/${moved} NG về tồn ${backTo} (ghi NG lúc ${vnTime(log.timestamp)})`
              : `${undoTag} trả ${qty}/${moved} từ ${takeFrom} về ${backTo} (lần chuyển lúc ${vnTime(log.timestamp)})`,
            ...stockBinds,
          ),
          env.DB.prepare(
            `UPDATE Inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
             WHERE lot_number = ? AND TRIM(UPPER(stage_id)) = ? AND quantity >= ?`,
          ).bind(qty, lot_num, takeFrom, qty),
        ]);
        const last = batchRes[batchRes.length - 1];
        if (!last || !last.meta || Number(last.meta.changes) < 1) {
          return jsonResponse({ error: "Tồn vừa thay đổi (có người đang thao tác). Vui lòng tải lại và thử lại!" }, 409);
        }
        return jsonResponse({ success: true, lot_number: lot_num, back_to: backTo, qty, remain: remain - qty });
      }

      // ====================================================
      // 3. API QUẢN LÝ MÃ HÀNG (GET / POST / PUT / DELETE)
      // ====================================================
      if (path === "/api/products" && method === "GET") {
        const { results } = await env.DB.prepare(
          `SELECT * FROM Products ORDER BY id DESC`,
        ).all();
        return jsonResponse({ products: results || [] });
      }

      if (path === "/api/products" && method === "POST") {
        const body = await request.json();
        const code = String(body.product_code || "")
          .trim()
          .toUpperCase();
        const name = String(body.product_name || "").trim();
        const routingStr =
          typeof body.routing_map === "string"
            ? body.routing_map
            : JSON.stringify(body.routing_map || []);

        if (!code || !name) {
          return jsonResponse(
            { error: "Vui lòng nhập đầy đủ Mã hàng và Tên hàng!" },
            400,
          );
        }

        const routingErr = await validateRoutingForSave(env, routingStr);
        if (routingErr) return jsonResponse({ error: routingErr }, 400);

        const existing = await env.DB.prepare(
          `SELECT id FROM Products WHERE UPPER(product_code) = ?`,
        )
          .bind(code)
          .first();

        if (existing) {
          await env.DB.prepare(
            `UPDATE Products SET product_name = ?, routing_map = ? WHERE id = ?`,
          )
            .bind(name, routingStr, existing.id)
            .run();
          return jsonResponse({ success: true, updated: true });
        }

        await env.DB.prepare(
          `INSERT INTO Products (product_code, product_name, routing_map) VALUES (?, ?, ?)`,
        )
          .bind(code, name, routingStr)
          .run();
        return jsonResponse({ success: true, created: true });
      }

      if (path.startsWith("/api/products/") && method === "PUT") {
        const codeParam = decodeURIComponent(
          path.replace("/api/products/", ""),
        )
          .trim()
          .toUpperCase();
        const body = await request.json();
        const newName = String(body.product_name || "").trim();
        const routingStr =
          typeof body.routing_map === "string"
            ? body.routing_map
            : JSON.stringify(body.routing_map || []);

        const existing = await env.DB.prepare(
          `SELECT id FROM Products WHERE UPPER(product_code) = ?`,
        )
          .bind(codeParam)
          .first();

        if (!existing) {
          return jsonResponse(
            { error: `Không tìm thấy mã hàng ${codeParam} để sửa!` },
            404,
          );
        }

        const routingErr = await validateRoutingForSave(env, routingStr);
        if (routingErr) return jsonResponse({ error: routingErr }, 400);

        // Đổi mã hàng (tùy chọn): LOT/tồn/lịch sử lưu theo Products.id nên tự hiện mã mới.
        const newCode = String(body.product_code || codeParam)
          .trim()
          .toUpperCase();
        if (!newCode) {
          return jsonResponse({ error: "Mã hàng không được để trống!" }, 400);
        }
        if (newCode !== codeParam) {
          const dup = await env.DB.prepare(
            `SELECT id FROM Products WHERE UPPER(product_code) = ? AND id != ?`,
          )
            .bind(newCode, existing.id)
            .first();
          if (dup) {
            return jsonResponse(
              { error: `Mã hàng "${newCode}" đã tồn tại, vui lòng chọn mã khác!` },
              400,
            );
          }
          const pid = String(existing.id);
          try {
            await env.DB.batch([
              env.DB.prepare(
                `UPDATE Products SET product_code = ?, product_name = ?, routing_map = ? WHERE id = ?`,
              ).bind(newCode, newName, routingStr, existing.id),
              // Dữ liệu cũ còn lưu mã hàng dạng chữ thay cho id: chuyển sang id luôn
              env.DB.prepare(
                `UPDATE Inventory SET product_id = ? WHERE UPPER(product_id) = ?`,
              ).bind(pid, codeParam),
              env.DB.prepare(
                `UPDATE Production_Orders SET product_id = ? WHERE UPPER(CAST(product_id AS TEXT)) = ?`,
              ).bind(existing.id, codeParam),
              env.DB.prepare(
                `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
                 VALUES (?, NULL, ?, ?, 0, 'RENAME', ?)`,
              ).bind(auth.uid, codeParam, newCode, `Đổi mã hàng ${codeParam} -> ${newCode}`),
            ]);
          } catch (e) {
            console.error("Đổi mã hàng thất bại:", e);
            return jsonResponse(
              { error: "Không đổi được mã hàng (dữ liệu LOT cũ bị trùng). Không có gì bị thay đổi." },
              409,
            );
          }
          return jsonResponse({ success: true, renamed: true, product_code: newCode });
        }

        await env.DB.prepare(
          `UPDATE Products SET product_name = ?, routing_map = ? WHERE id = ?`,
        )
          .bind(newName, routingStr, existing.id)
          .run();

        return jsonResponse({ success: true });
      }

      if (path.startsWith("/api/products/") && method === "DELETE") {
        const codeParam = decodeURIComponent(
          path.replace("/api/products/", ""),
        )
          .trim()
          .toUpperCase();

        const prod = await env.DB.prepare(
          `SELECT id, product_code FROM Products WHERE UPPER(product_code) = ?`,
        )
          .bind(codeParam)
          .first();

        if (!prod) {
          return jsonResponse({ error: "Mã hàng không tồn tại!" }, 404);
        }

        const activeWip = await env.DB.prepare(
          `SELECT SUM(quantity) as wip_qty
           FROM Inventory
           WHERE (CAST(product_id AS TEXT) = CAST(? AS TEXT) OR UPPER(product_id) = ?)
             AND UPPER(stage_id) NOT IN ('THANH_PHAM', 'THÀNH_PHẨM', 'SCRAP_NG')
             AND quantity > 0`,
        )
          .bind(String(prod.id), codeParam)
          .first();

        if (activeWip && Number(activeWip.wip_qty) > 0) {
          return jsonResponse(
            {
              error: `Không thể xóa! Mã hàng ${codeParam} đang còn ${activeWip.wip_qty} sản phẩm đang chạy trên chuyền.`,
            },
            400,
          );
        }

        await env.DB.prepare(`DELETE FROM Products WHERE id = ?`)
          .bind(prod.id)
          .run();
        return jsonResponse({ success: true });
      }

      // ====================================================
      // 4. API TẠO PO / CHẺ LOT (/api/po/create)
      // ====================================================
      if (path === "/api/po/create" && method === "POST") {
        const body = await request.json();
        const poNumber = String(body.po_number || "")
          .trim()
          .toUpperCase();
        const prodCode = String(body.product_code || "")
          .trim()
          .toUpperCase();
        const totalQty = parseInt(body.total_qty) || 0;
        const prodDate = body.production_date || "";

        if (!poNumber || !prodCode || totalQty <= 0) {
          return jsonResponse(
            { error: "Thông tin tạo LOT không hợp lệ!" },
            400,
          );
        }

        const product = await env.DB.prepare(
          `SELECT * FROM Products WHERE UPPER(product_code) = ?`,
        )
          .bind(prodCode)
          .first();

        if (!product) {
          return jsonResponse(
            { error: `Mã hàng "${prodCode}" chưa được khai báo!` },
            400,
          );
        }

        const existLot = await env.DB.prepare(
          `SELECT lot_number FROM Inventory WHERE UPPER(lot_number) = ? LIMIT 1`,
        )
          .bind(poNumber)
          .first();
        if (existLot) {
          return jsonResponse(
            { error: `Số LOT "${poNumber}" đã tồn tại trên hệ thống!` },
            400,
          );
        }

        // Chống trùng mã PO: lot đầu tiên của 1 lần cấp phát phải dùng mã PO chưa từng cấp
        const prefix = String(body.prefix || "").trim().toUpperCase();
        if (prefix && body.batch_first) {
          const used = await findLotsByPrefix(env, prefix);
          if (used.length > 0) {
            return jsonResponse(
              {
                error: `Mã PO "${prefix}" đã được cấp phát (${used.length} LOT, mã hàng ${[...new Set(used.map((u) => u.product_code))].join(", ")}). Mỗi mã PO chỉ dùng 1 lần!`,
              },
              400,
            );
          }
        }

        const route = parseRouting(product.routing_map);
        if (!route) {
          return jsonResponse(
            { error: `Mã hàng "${prodCode}" chưa có lộ trình hợp lệ, vui lòng khai báo ở tab Mã Hàng trước khi tạo LOT!` },
            400,
          );
        }
        const first_stage = route[0];

        const pId = String(product.id || product.product_code);
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO Production_Orders (po_number, product_id, month, total_qty, status)
             VALUES (?, ?, ?, ?, 'OPEN')`,
          ).bind(poNumber, pId, prodDate, totalQty),
          env.DB.prepare(
            `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          ).bind(pId, poNumber, first_stage, totalQty),
        ]);

        return jsonResponse({ success: true });
      }

      // Kiểm tra mã PO đã cấp phát chưa (trước khi chẻ LOT)
      if (path === "/api/po/check" && method === "GET") {
        const prefix = (url.searchParams.get("prefix") || "").trim().toUpperCase();
        if (!prefix) return jsonResponse({ lots: [] });
        return jsonResponse({ lots: await findLotsByPrefix(env, prefix) });
      }

      // Đổi đầu số cho cả nhóm LOT cùng PO: HGC-26050082-xx -> BIC-26050082-xx
      if (path === "/api/po/rename-prefix" && method === "POST") {
        const body = await request.json();
        const oldPrefix = String(body.old_prefix || "").trim().toUpperCase();
        const newPrefix = String(body.new_prefix || "").trim().toUpperCase();
        if (!oldPrefix || !newPrefix) {
          return jsonResponse({ error: "Thiếu đầu số cũ hoặc đầu số mới!" }, 400);
        }
        if (oldPrefix === newPrefix) return jsonResponse({ error: "Đầu số mới giống đầu số cũ!" }, 400);
        const found = await findLotsByPrefix(env, oldPrefix);
        const olds = [...new Set(found.map((r) => String(r.po_number)))];
        if (olds.length === 0) {
          return jsonResponse({ error: `Không có LOT nào bắt đầu bằng ${oldPrefix}!` }, 404);
        }
        const pairs = olds.map((o) => ({ old: o, new: newPrefix + o.slice(oldPrefix.length).toUpperCase() }));
        const err = await checkLotRenames(env, pairs);
        if (err) return jsonResponse({ error: err }, 400);
        try {
          await env.DB.batch(renameLotStmts(env, pairs, auth.uid));
        } catch (e) {
          return jsonResponse({ error: "Số LOT mới đã tồn tại, vui lòng tải lại và thử lại!" }, 409);
        }
        return jsonResponse({ success: true, count: pairs.length, lots: pairs });
      }

      // Sửa LOT: đổi ngày cấp luôn được; đổi Tổng SL chỉ khi LOT chưa chuyển công đoạn;
      // đổi Số LOT (new_po_number) chạy cuối cùng trong cùng batch
      if (path.startsWith("/api/po/") && method === "PUT") {
        const lot = decodeURIComponent(path.replace("/api/po/", "")).trim().toUpperCase();
        const body = await request.json();
        const order = await env.DB.prepare(
          `SELECT * FROM Production_Orders WHERE UPPER(po_number) = ?`,
        ).bind(lot).first();
        if (!order) return jsonResponse({ error: `Không tìm thấy LOT ${lot}!` }, 404);
        const newLot = String(body.new_po_number || "").trim().toUpperCase();
        const renamePairs =
          newLot && newLot !== String(order.po_number).toUpperCase()
            ? [{ old: String(order.po_number), new: newLot }]
            : [];
        if (renamePairs.length > 0) {
          const err = await checkLotRenames(env, renamePairs);
          if (err) return jsonResponse({ error: err }, 400);
        }

        const newDate = String(body.production_date || order.month || "").trim();
        const newQty = parseInt(body.total_qty);
        const stmts = [
          env.DB.prepare(`UPDATE Production_Orders SET month = ? WHERE id = ?`).bind(newDate, order.id),
        ];

        if (Number.isInteger(newQty) && newQty !== Number(order.total_qty)) {
          if (newQty <= 0) return jsonResponse({ error: "Tổng SL phải lớn hơn 0!" }, 400);
          const state = await getLotUntouchedState(env, order);
          if (!state.untouched) {
            return jsonResponse({ error: `LOT ${lot} đã chuyển công đoạn, không thể đổi Tổng SL. Chỉ sửa được ngày cấp.` }, 400);
          }
          const oldQty = Number(order.total_qty);
          // Mỗi câu tự kiểm tồn còn đúng như lúc đọc, tránh lệch giữa PO và Inventory
          const INV_OLD_OK = `EXISTS (SELECT 1 FROM Inventory WHERE UPPER(lot_number) = ? AND stage_id = ? AND quantity = ?)`;
          stmts.push(
            env.DB.prepare(
              `UPDATE Production_Orders SET total_qty = ? WHERE id = ? AND ${INV_OLD_OK}`,
            ).bind(newQty, order.id, lot, state.stage, oldQty),
            env.DB.prepare(
              `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
               SELECT ?, ?, ?, ?, ?, 'ADJUST', ? WHERE ${INV_OLD_OK}`,
            ).bind(auth.uid, order.po_number, state.stage, state.stage, newQty,
              `Sửa Tổng SL ${oldQty} -> ${newQty}`, lot, state.stage, oldQty),
            env.DB.prepare(
              `UPDATE Inventory SET quantity = ?, updated_at = CURRENT_TIMESTAMP
               WHERE UPPER(lot_number) = ? AND stage_id = ? AND quantity = ?`,
            ).bind(newQty, lot, state.stage, oldQty),
          );
        }
        const qtyCheckIdx = stmts.length > 1 ? stmts.length - 1 : -1; // câu UPDATE Inventory đổi Tổng SL
        stmts.push(...renameLotStmts(env, renamePairs, auth.uid));
        let res;
        try {
          res = await env.DB.batch(stmts);
        } catch (e) {
          if (renamePairs.length > 0) {
            return jsonResponse({ error: "Số LOT mới đã tồn tại, vui lòng tải lại và thử lại!" }, 409);
          }
          throw e;
        }
        if (qtyCheckIdx >= 0 && Number(res[qtyCheckIdx]?.meta?.changes) < 1) {
          const renamed = renamePairs.length > 0 ? ` (Số LOT đã đổi sang ${renamePairs[0].new})` : "";
          return jsonResponse({ error: `Tồn của LOT vừa thay đổi, chưa đổi Tổng SL${renamed}. Vui lòng tải lại và thử lại!` }, 409);
        }
        return jsonResponse({ success: true, po_number: renamePairs[0]?.new || order.po_number });
      }

      // Xóa LOT: chỉ khi LOT chưa chuyển công đoạn (toàn bộ hàng còn ở công đoạn đầu)
      if (path.startsWith("/api/po/") && method === "DELETE") {
        const lot = decodeURIComponent(path.replace("/api/po/", "")).trim().toUpperCase();
        const order = await env.DB.prepare(
          `SELECT * FROM Production_Orders WHERE UPPER(po_number) = ?`,
        ).bind(lot).first();
        if (!order) return jsonResponse({ error: `Không tìm thấy LOT ${lot}!` }, 404);
        const state = await getLotUntouchedState(env, order);
        if (!state.untouched) {
          return jsonResponse({ error: `LOT ${lot} đã chuyển công đoạn hoặc có NG, không thể xóa!` }, 400);
        }
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM Inventory WHERE UPPER(lot_number) = ?`).bind(lot),
          env.DB.prepare(`DELETE FROM Production_Orders WHERE id = ?`).bind(order.id),
          env.DB.prepare(
            `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
             VALUES (?, ?, ?, 'DELETED', ?, 'DELETE_LOT', 'Xóa LOT chưa sản xuất')`,
          ).bind(auth.uid, order.po_number, state.stage || "", Number(order.total_qty)),
        ]);
        return jsonResponse({ success: true });
      }

      // ====================================================
      // 5. API QUẢN LÝ CÔNG ĐOẠN SẢN XUẤT (Đồng bộ cả Lines, Stages & Stages_Config)
      // ====================================================
      if (path === "/api/stages" && method === "GET") {
        const stages = await getOrInitStages(env);
        return jsonResponse({ data: stages });
      }

      if (path === "/api/stages/reorder" && method === "PUT") {
        clearStagesCache(); // công đoạn sắp đổi: lần đọc sau lấy lại từ D1
        await getOrInitStages(env);
        const body = await request.json();
        const orderedIds = Array.isArray(body.ordered_ids)
          ? body.ordered_ids
          : [];
        if (orderedIds.length > 0) {
          const stmts = orderedIds.map((id, idx) =>
            env.DB.prepare(
              `UPDATE Stages_Config SET sort_order = ? WHERE UPPER(id) = UPPER(?)`,
            ).bind(idx + 1, String(id)),
          );
          await env.DB.batch(stmts);
        }
        clearStagesCache();
        return jsonResponse({ success: true });
      }

      if (path === "/api/stages" && method === "POST") {
        clearStagesCache(); // công đoạn sắp đổi: lần đọc sau lấy lại từ D1
        const stages = await getOrInitStages(env);
        const body = await request.json();
        const stgId = String(body.id || "")
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, "");
        const stgName = String(body.stage_name || "").trim();
        const stgLine = String(body.line_id || "")
          .trim()
          .toUpperCase();

        if (!stgId || !stgName || !stgLine) {
          return jsonResponse(
            { error: "Thiếu Mã công đoạn, Tên công đoạn hoặc Line!" },
            400,
          );
        }

        const maxSort = stages.reduce(
          (max, s) => Math.max(max, Number(s.sort_order) || 0),
          0,
        );

        // 1. Tự động thêm Line mới vào bảng Lines nếu chưa có (tránh lỗi khóa ngoại)
        try {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO Lines (line_id, line_name) VALUES (?, ?)`,
          )
            .bind(stgLine, `Line ${stgLine}`)
            .run();
        } catch (e) {}

        // 2. Lưu vào Stages_Config
        await env.DB.prepare(
          `INSERT INTO Stages_Config (id, stage_name, line_id, sort_order)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET stage_name = excluded.stage_name, line_id = excluded.line_id`,
        )
          .bind(stgId, stgName, stgLine, maxSort + 1)
          .run();

        // 3. Đồng bộ sang bảng Stages gốc trong D1
        try {
          await env.DB.prepare(
            `INSERT INTO Stages (stage_id, line_id, stage_name)
             VALUES (?, ?, ?)
             ON CONFLICT(stage_id) DO UPDATE SET line_id = excluded.line_id, stage_name = excluded.stage_name`,
          )
            .bind(stgId, stgLine, stgName)
            .run();
        } catch (e) {}

        clearStagesCache();
        return jsonResponse({ success: true });
      }

      if (path.startsWith("/api/stages/") && method === "PUT") {
        clearStagesCache(); // công đoạn sắp đổi: lần đọc sau lấy lại từ D1
        await getOrInitStages(env);
        const stgId = decodeURIComponent(path.replace("/api/stages/", ""))
          .trim()
          .toUpperCase();
        const body = await request.json();
        const stgName = String(body.stage_name || "").trim();
        const stgLine = String(body.line_id || "")
          .trim()
          .toUpperCase();
        const newId = String(body.new_id || "")
          .trim()
          .toUpperCase();

        if (newId && newId !== stgId) {
          const r = await renameStageId(env, stgId, newId, stgName, stgLine, auth.uid);
          clearStagesCache();
          return jsonResponse(r.body, r.status);
        }

        // 1. Đảm bảo Line tồn tại trong bảng Lines
        try {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO Lines (line_id, line_name) VALUES (?, ?)`,
          )
            .bind(stgLine, `Line ${stgLine}`)
            .run();
        } catch (e) {}

        // 2. Cập nhật Stages_Config
        await env.DB.prepare(
          `UPDATE Stages_Config SET stage_name = ?, line_id = ? WHERE UPPER(id) = ?`,
        )
          .bind(stgName, stgLine, stgId)
          .run();

        // 3. Đồng bộ bảng Stages gốc
        try {
          await env.DB.prepare(
            `UPDATE Stages SET stage_name = ?, line_id = ? WHERE UPPER(stage_id) = ?`,
          )
            .bind(stgName, stgLine, stgId)
            .run();
        } catch (e) {}

        clearStagesCache();
        return jsonResponse({ success: true });
      }

      if (path.startsWith("/api/stages/") && method === "DELETE") {
        clearStagesCache(); // công đoạn sắp đổi: lần đọc sau lấy lại từ D1
        await getOrInitStages(env);
        const stgId = decodeURIComponent(path.replace("/api/stages/", ""))
          .trim()
          .toUpperCase();

        const invCheck = await env.DB.prepare(
          `SELECT SUM(quantity) as qty FROM Inventory WHERE UPPER(stage_id) IN (?, ?) AND quantity > 0`,
        )
          .bind(stgId, `${stgId}_NG`)
          .first();

        if (invCheck && Number(invCheck.qty) > 0) {
          return jsonResponse(
            {
              error: `Không thể xóa công đoạn ${stgId} vì đang còn ${invCheck.qty} sản phẩm tại trạm này!`,
            },
            400,
          );
        }

        await env.DB.prepare(`DELETE FROM Stages_Config WHERE UPPER(id) = ?`)
          .bind(stgId)
          .run();

        try {
          await env.DB.prepare(`DELETE FROM Stages WHERE UPPER(stage_id) = ?`)
            .bind(stgId)
            .run();
        } catch (e) {}

        clearStagesCache();
        return jsonResponse({ success: true });
      }

      // ====================================================
      // 6. API BẢNG TỔNG KẾT MATRIX & TỔNG NG (/api/dashboard/matrix)
      // ====================================================
      if (path === "/api/dashboard/matrix" && method === "GET") {
        // Dữ liệu chưa đổi so với lần client đã tải: trả về ngay, không quét bảng
        const dataV = await getDataVersion(env);
        if (url.searchParams.get("v") === dataV) {
          return jsonResponse({ unchanged: true, v: dataV });
        }
        const dynamicStages = await getOrInitStages(env);

        const stagesList = dynamicStages
          .map((s) =>
            String(s.id || "")
              .trim()
              .toUpperCase()
              .replace(/[^A-Z0-9_]/g, ""),
          )
          .filter(Boolean);

        // Lấy tồn theo từng (LOT, công đoạn) rồi xoay thành bảng bằng JS.
        // Không tạo 4 cột/công đoạn trong SQL nữa: D1 giới hạn số cột kết quả, nhiều công đoạn sẽ lỗi.
        const knownStages = new Set(stagesList);

        // Chỉ lấy các LOT được chọn (mặc định: đang sản xuất), tối đa 1000
        const lineId =
          auth.role === "LEADER"
            ? auth.line
            : String(url.searchParams.get("line") || "").trim().toUpperCase();
        const lineStages = lineId
          ? dynamicStages
              .filter((s) => String(s.line_id).toUpperCase() === lineId)
              .map((s) => String(s.id).toUpperCase())
          : [];
        if (lineId && lineStages.length === 0) lineStages.push(lineId);
        const sel = buildLotSelection(url, lineStages);
        const selRes = logHeavy(
          "matrix chọn LOT",
          await env.DB.prepare(sel.sql).bind(...sel.binds).all(),
        );
        const selRows = selRes.results || [];
        const totalLots = Number(selRows[0]?.total) || 0;
        if (selRows.length === 0) {
          return jsonResponse({ matrix: [], moves: [], total: 0, truncated: false, v: dataV });
        }
        // Danh sách LOT đã chọn truyền bằng 1 tham số JSON (json_each), các truy vấn sau đi theo index LOT
        const lotsJson = JSON.stringify(selRows.map((r) => r.lot_number));

        const invRes = logHeavy("matrix tồn", await env.DB.prepare(`
          SELECT
            i.lot_number,
            COALESCE(p1.product_code, p2.product_code, i.product_id) AS product_code,
            po.month AS production_date,
            po.total_qty AS po_total,
            UPPER(i.stage_id) AS st,
            SUM(i.quantity) AS qty,
            MAX(i.updated_at) AS upd
          FROM Inventory i
          LEFT JOIN Products p1 ON p1.id = i.product_id
          LEFT JOIN Products p2 ON p1.id IS NULL AND p2.product_code = i.product_id
          LEFT JOIN Production_Orders po
            ON po.po_number = i.lot_number
          WHERE i.lot_number IN (SELECT value FROM json_each(?)) AND i.quantity > 0
          GROUP BY i.lot_number, COALESCE(p1.product_code, p2.product_code, i.product_id), po.month, po.total_qty, UPPER(i.stage_id)
        `)
          .bind(lotsJson)
          .all());
        const invRows = invRes.results;

        const lotMap = new Map();
        for (const r of invRows || []) {
          const key = `${r.lot_number}|${r.product_code}|${r.production_date}`;
          let row = lotMap.get(key);
          if (!row) {
            row = {
              lot_number: r.lot_number,
              product_code: r.product_code,
              production_date: r.production_date,
              total_qty: r.po_total,
              _sum: 0,
              total_ng: 0,
              qty_scrap: 0,
              qty_done: 0,
              qty_shipped: 0,
            };
            lotMap.set(key, row);
          }
          const st = String(r.st || "");
          const qty = Number(r.qty) || 0;
          row._sum += qty;
          if (st === "SCRAP_NG") {
            row.qty_scrap += qty;
            row.total_ng += qty;
          } else if (st === "THANH_PHAM" || st === "THÀNH_PHẨM") {
            row.qty_done += qty;
          } else if (st === "DA_GIAO") {
            row.qty_shipped += qty;
          } else if (st === "NG") {
            row.total_ng += qty;
          } else if (st.endsWith("_NGK")) {
            const base = st.slice(0, -4);
            row.total_ng += qty;
            if (knownStages.has(base)) {
              row[`ngk_${base.toLowerCase()}`] = (row[`ngk_${base.toLowerCase()}`] || 0) + qty;
            }
          } else if (st.endsWith("_NG")) {
            const base = st.slice(0, -3);
            row.total_ng += qty;
            if (knownStages.has(base)) {
              row[`ng_${base.toLowerCase()}`] = (row[`ng_${base.toLowerCase()}`] || 0) + qty;
            }
          } else if (knownStages.has(st)) {
            const k = st.toLowerCase();
            row[`qty_${k}`] = (row[`qty_${k}`] || 0) + qty;
            if (!row[`date_${k}`] || String(r.upd) > String(row[`date_${k}`])) row[`date_${k}`] = r.upd;
          }
        }
        const results = [...lotMap.values()]
          .map(({ _sum, ...row }) => ({ ...row, total_qty: row.total_qty ?? _sum }))
          .sort((a, b) =>
            String(b.production_date || "").localeCompare(String(a.production_date || "")) ||
            String(b.lot_number).localeCompare(String(a.lot_number)),
          );

        // Lịch sử chuyển của các LOT đang hiển thị (cho tooltip ô "-" và NG đã báo)
        const movesRes = logHeavy("matrix moves", await env.DB.prepare(`
          SELECT t.po_id, UPPER(t.from_stage) AS from_stage, UPPER(t.to_stage) AS to_stage,
                 t.qty, t.type, t.timestamp, COALESCE(u.full_name, u.username) AS by_name
          FROM Transactions_Log t
          LEFT JOIN Users u ON u.id = t.user_id
          WHERE t.po_id IN (SELECT value FROM json_each(?))
          ORDER BY t.timestamp ASC, t.id ASC
        `)
          .bind(lotsJson)
          .all());
        const moves = movesRes.results;

        return jsonResponse({
          matrix: results || [],
          moves: moves || [],
          total: totalLots,
          truncated: totalLots > selRows.length,
          v: dataV,
        });
      }

      // ====================================================
      // 7. API LEADER PENDING (Tự động theo bảng Stages_Config)
      // ====================================================
      if (path === "/api/leader/pending" && method === "GET") {
        const dataV = await getDataVersion(env);
        if (url.searchParams.get("v") === dataV) {
          return jsonResponse({ unchanged: true, v: dataV });
        }
        // LEADER chỉ xem được line của mình, bất kể client gửi line_id gì
        const line_id =
          auth.role === "LEADER"
            ? auth.line
            : (url.searchParams.get("line_id") || "").trim().toUpperCase();
        const allStages = await getOrInitStages(env);

        let validStages = allStages
          .filter((s) => String(s.line_id).toUpperCase() === line_id)
          .map((s) => String(s.id).toUpperCase());

        if (validStages.length === 0 && line_id) {
          validStages = [line_id];
        }

        if (validStages.length === 0) {
          return jsonResponse({ data: [], v: dataV });
        }

        const placeholders = validStages.map(() => "?").join(",");
        const { results } = logHeavy("leader pending", await env.DB.prepare(`
          SELECT
            i.lot_number AS po_id,
            i.lot_number AS po_number,
            COALESCE(p1.product_code, p2.product_code, i.product_id, 'UNKNOWN') AS product_id,
            COALESCE(p1.product_code, p2.product_code, i.product_id, 'UNKNOWN') AS product_code,
            i.stage_id AS from_stage,
            i.quantity AS qty_available,
            COALESCE(p1.routing_map, p2.routing_map) AS routing_map
          FROM Inventory i
          LEFT JOIN Products p1 ON p1.id = i.product_id
          LEFT JOIN Products p2 ON p1.id IS NULL AND p2.product_code = i.product_id
          WHERE UPPER(i.stage_id) IN (${placeholders}) AND i.quantity > 0
          ORDER BY i.updated_at DESC
        `)
          .bind(...validStages)
          .all());

        const formattedResults = (results || []).map((row) => {
          let to_stage_name = "Hoàn thành (Nhập kho)";
          if (row.routing_map) {
            try {
              const rMap = JSON.parse(row.routing_map);
              const cIdx = rMap.findIndex(
                (st) =>
                  String(st.stage_id).toUpperCase() ===
                  String(row.from_stage).toUpperCase(),
              );
              if (cIdx !== -1 && cIdx < rMap.length - 1) {
                to_stage_name = String(rMap[cIdx + 1].stage_id).toUpperCase();
              } else if (
                cIdx === -1 &&
                GCN_STAGES.includes(String(row.from_stage).toUpperCase())
              ) {
                // LOT cũ kẹt ở GCN (lộ trình không có GCN): khi chuyển sẽ trả về đúng luồng
                to_stage_name = "Trả về đúng lộ trình";
              }
            } catch (e) {}
          }
          return { ...row, to_stage_name };
        });

        return jsonResponse({ data: formattedResults, v: dataV });
      }

      // ====================================================
      // 8. API DANH SÁCH NG & XỬ LÝ HÀNG NG (SCRAP / REWORK)
      // ====================================================
      if (path === "/api/ng/list" && method === "GET") {
        const dataV = await getDataVersion(env);
        if (url.searchParams.get("v") === dataV) {
          return jsonResponse({ unchanged: true, v: dataV });
        }
        const { results } = logHeavy("ng list", await env.DB.prepare(`
          SELECT
            i.lot_number,
            COALESCE(p1.product_code, p2.product_code, i.product_id, 'UNKNOWN') AS product_code,
            UPPER(i.stage_id) AS raw_stage,
            SUM(i.quantity) AS ng_qty
          FROM Inventory i
          LEFT JOIN Products p1 ON p1.id = i.product_id
          LEFT JOIN Products p2 ON p1.id IS NULL AND p2.product_code = i.product_id
          WHERE (substr(UPPER(i.stage_id), -3) = '_NG' OR substr(UPPER(i.stage_id), -4) = '_NGK')
            AND UPPER(i.stage_id) != 'SCRAP_NG'
            AND i.quantity > 0
          GROUP BY i.lot_number, COALESCE(p1.product_code, p2.product_code, i.product_id, 'UNKNOWN'), i.stage_id
          ORDER BY i.lot_number ASC
        `).all());

        const stageLine = {};
        (await getOrInitStages(env)).forEach((st) => {
          stageLine[String(st.id).toUpperCase()] = String(st.line_id || "").toUpperCase();
        });
        let list = (results || []).map((r) => {
          const inKho = r.raw_stage.endsWith("_NGK");
          const base = r.raw_stage.replace(/_NGK?$/, "");
          return {
            lot_number: r.lot_number,
            product_code: r.product_code,
            stage_id: base,
            line_id: stageLine[base] || "",
            location: inKho ? "KHO" : "LINE",
            ng_qty: Number(r.ng_qty) || 0,
          };
        });
        // Leader Kiểm tra: thấy toàn bộ (kho NG chung). Leader khác: chỉ NG đang giữ tại line mình.
        if (auth.role === "LEADER" && auth.line !== (await getKensaLine(env))) {
          list = list.filter((x) => x.location === "LINE" && x.line_id === auth.line);
        }
        return jsonResponse({ data: list, kensa_line: await getKensaLine(env), v: dataV });
      }

      // Chuyển NG đang giữ tại line (<STAGE>_NG) sang Kho NG Kensa (<STAGE>_NGK), giữ công đoạn gốc
      if (path === "/api/ng/transfer" && method === "POST") {
        const body = await request.json();
        const lot_num = String(body.lot_number || "").trim();
        const stage = String(body.stage || "").trim().toUpperCase().replace(/_NGK?$/, "");
        const qty = Math.max(0, parseInt(body.qty) || 0);
        if (!lot_num || !stage || qty <= 0) {
          return jsonResponse({ error: "Thiếu LOT, công đoạn hoặc số lượng NG!" }, 400);
        }
        if (auth.role === "LEADER") {
          const st = (await getOrInitStages(env)).find((x) => String(x.id).toUpperCase() === stage);
          if (!st || String(st.line_id).toUpperCase() !== auth.line) {
            return jsonResponse({ error: "Công đoạn này không thuộc line của bạn!" }, 403);
          }
        }
        const fromId = `${stage}_NG`;
        const toId = `${stage}_NGK`;
        const src = await env.DB.prepare(
          `SELECT product_id, quantity FROM Inventory WHERE lot_number = ? AND UPPER(stage_id) = ? LIMIT 1`,
        )
          .bind(lot_num, fromId)
          .first();
        if (!src || Number(src.quantity) < qty) {
          return jsonResponse(
            { error: `Số NG chuyển (${qty}) vượt quá NG đang giữ tại line (${src ? src.quantity : 0})!` },
            400,
          );
        }
        const OK_SQL = `(SELECT COALESCE(SUM(quantity), 0) FROM Inventory
          WHERE lot_number = ? AND UPPER(stage_id) = ?) >= ?`;
        const okBinds = [lot_num, fromId, qty];
        const batchRes = await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
             SELECT ?, ?, ?, ?, CURRENT_TIMESTAMP WHERE ${OK_SQL}
             ON CONFLICT(product_id, lot_number, stage_id)
             DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
          ).bind(src.product_id, lot_num, toId, qty, ...okBinds),
          env.DB.prepare(
            `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type)
             SELECT ?, ?, ?, ?, ?, 'NG_TRANSFER' WHERE ${OK_SQL}`,
          ).bind(auth.uid, lot_num, fromId, toId, qty, ...okBinds),
          env.DB.prepare(
            `UPDATE Inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
             WHERE lot_number = ? AND UPPER(stage_id) = ? AND quantity >= ?`,
          ).bind(qty, lot_num, fromId, qty),
        ]);
        const last = batchRes[batchRes.length - 1];
        if (!last || !last.meta || Number(last.meta.changes) < 1) {
          return jsonResponse(
            { error: "Tồn NG vừa thay đổi (có người khác đang thao tác). Vui lòng tải lại!" },
            409,
          );
        }
        return jsonResponse({ success: true });
      }

      if (path === "/api/ng/resolve" && method === "POST") {
        if (auth.role !== "LEADER" || auth.line !== (await getKensaLine(env))) {
          return jsonResponse({ error: "Chỉ Leader line Kiểm tra được xử lý hàng NG!" }, 403);
        }
        const body = await request.json();
        const lot_num = String(body.lot_number || body.po_id || "").trim();
        const rawStage = String(
          body.current_stage || body.from_stage || "",
        )
          .trim()
          .toUpperCase()
          .replace(/_NGK?$/, "");
        const ngStageId = `${rawStage}_NG`;
        const ngkStageId = `${rawStage}_NGK`;
        const resolveQty = Math.max(
          0,
          parseInt(body.qty || body.ng_qty) || 0,
        );
        const action = String(body.action || "SCRAP")
          .trim()
          .toUpperCase();
        const returnStage = String(body.return_stage || "")
          .trim()
          .toUpperCase();
        const userId = auth.uid;

        if (!lot_num || !rawStage || resolveQty <= 0) {
          return jsonResponse(
            { error: "Thiếu thông tin LOT, công đoạn lỗi hoặc số lượng NG!" },
            400,
          );
        }

        if (action === "REWORK" && !returnStage) {
          return jsonResponse(
            { error: "Vui lòng chọn công đoạn trả về để làm lại (REWORK)!" },
            400,
          );
        }

        const ngInv = await env.DB.prepare(
          `SELECT product_id, quantity, stage_id
           FROM Inventory
           WHERE lot_number = ? AND UPPER(stage_id) IN (?, ?, 'NG') AND quantity > 0
           ORDER BY CASE UPPER(stage_id) WHEN ? THEN 0 WHEN ? THEN 1 ELSE 2 END
           LIMIT 1`,
        )
          .bind(lot_num, ngkStageId, ngStageId, ngkStageId, ngStageId)
          .first();

        if (!ngInv || Number(ngInv.quantity) < resolveQty) {
          const availNg = ngInv ? Number(ngInv.quantity) : 0;
          return jsonResponse(
            {
              error: `Số lượng xử lý (${resolveQty}) vượt quá số lượng NG hiện có tại công đoạn ${rawStage} (${availNg})!`,
            },
            400,
          );
        }

        const pId = ngInv.product_id;
        const actualNgStageCol = ngInv.stage_id;

        if (action === "REWORK") {
          const known = (await getOrInitStages(env)).some(
            (st) => String(st.id).toUpperCase() === returnStage,
          );
          if (!known) {
            return jsonResponse(
              { error: `Công đoạn trả về "${returnStage}" không tồn tại!` },
              400,
            );
          }
        }

        // Như /api/move: các câu lệnh trong 1 transaction, mỗi câu kiểm lại "tồn NG còn đủ"
        const NG_OK_SQL = `(SELECT COALESCE(SUM(quantity), 0) FROM Inventory
          WHERE lot_number = ? AND stage_id = ?) >= ?`;
        const ngBinds = [lot_num, actualNgStageCol, resolveQty];
        const stmts = [];

        if (action === "REWORK") {
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
               SELECT ?, ?, ?, ?, CURRENT_TIMESTAMP WHERE ${NG_OK_SQL}
               ON CONFLICT(product_id, lot_number, stage_id)
               DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
            ).bind(pId, lot_num, returnStage, resolveQty, ...ngBinds),
          );
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type)
               SELECT ?, ?, ?, ?, ?, 'REWORK' WHERE ${NG_OK_SQL}`,
            ).bind(userId, lot_num, actualNgStageCol, returnStage, resolveQty, ...ngBinds),
          );
        } else {
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
               SELECT ?, ?, 'SCRAP_NG', ?, CURRENT_TIMESTAMP WHERE ${NG_OK_SQL}
               ON CONFLICT(product_id, lot_number, stage_id)
               DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
            ).bind(pId, lot_num, resolveQty, ...ngBinds),
          );
          stmts.push(
            env.DB.prepare(
              `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type)
               SELECT ?, ?, ?, 'SCRAP_NG', ?, 'SCRAP' WHERE ${NG_OK_SQL}`,
            ).bind(userId, lot_num, actualNgStageCol, resolveQty, ...ngBinds),
          );
        }

        stmts.push(
          env.DB.prepare(
            `UPDATE Inventory
             SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
             WHERE lot_number = ? AND stage_id = ? AND quantity >= ?`,
          ).bind(resolveQty, lot_num, actualNgStageCol, resolveQty),
        );

        const batchRes = await env.DB.batch(stmts);
        const deducted = batchRes[batchRes.length - 1];
        if (!deducted || !deducted.meta || Number(deducted.meta.changes) < 1) {
          return jsonResponse(
            { error: "Tồn NG vừa thay đổi (có người khác đang xử lý). Vui lòng tải lại và thử lại!" },
            409,
          );
        }
        return jsonResponse({ success: true, action });
      }

      // ====================================================
      // 8b. GIAO HÀNG CHO KHÁCH (Leader ASSY): THANH_PHAM -> DA_GIAO, vẫn theo LOT ban đầu
      // ====================================================
      if (path === "/api/customers" && method === "GET") {
        const { results } = await env.DB.prepare(
          `SELECT id, customer_name FROM Customers ORDER BY customer_name COLLATE NOCASE ASC`,
        ).all();
        return jsonResponse({ data: results || [] });
      }

      if (path === "/api/finished" && method === "GET") {
        const { results } = await env.DB.prepare(`
          SELECT i.lot_number, COALESCE(p.product_code, i.product_id) AS product_code,
                 SUM(i.quantity) AS qty, po.month AS production_date
          FROM Inventory i
          LEFT JOIN Products p
            ON (CAST(p.id AS TEXT) = CAST(i.product_id AS TEXT) OR UPPER(p.product_code) = UPPER(i.product_id))
          LEFT JOIN Production_Orders po ON po.po_number = i.lot_number
          WHERE UPPER(i.stage_id) IN ('THANH_PHAM', 'THÀNH_PHẨM') AND i.quantity > 0
          GROUP BY i.lot_number, p.product_code, po.month
          ORDER BY i.lot_number ASC
        `).all();
        return jsonResponse({ data: results || [] });
      }

      if (path === "/api/shipments" && method === "GET") {
        const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get("limit")) || 100));
        const { results } = await env.DB.prepare(`
          SELECT s.id, s.lot_number, s.qty, s.ship_date, s.note, s.created_at,
                 c.customer_name,
                 (SELECT COALESCE(p.product_code, i.product_id) FROM Inventory i
                  LEFT JOIN Products p
                    ON (CAST(p.id AS TEXT) = CAST(i.product_id AS TEXT) OR UPPER(p.product_code) = UPPER(i.product_id))
                  WHERE i.lot_number = s.lot_number LIMIT 1) AS product_code,
                 COALESCE(u.full_name, u.username) AS by_name
          FROM Shipments s
          LEFT JOIN Customers c ON c.id = s.customer_id
          LEFT JOIN Users u ON u.id = s.user_id
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ?
        `)
          .bind(limit)
          .all();
        return jsonResponse({ data: results || [] });
      }

      if (path === "/api/ship" && method === "POST") {
        if (auth.role === "LEADER" && auth.line !== SHIP_LINE) {
          return jsonResponse({ error: "Chỉ Leader line ASSY được giao hàng cho khách!" }, 403);
        }
        const body = await request.json();
        const lot_num = String(body.lot_number || "").trim();
        const customer = String(body.customer_name || "").trim().replace(/\s+/g, " ");
        const qty = Math.max(0, parseInt(body.qty) || 0);
        const shipDate = String(body.ship_date || "").trim();
        const note = String(body.note || "").trim().slice(0, 300);
        if (!lot_num || !customer || qty <= 0) {
          return jsonResponse({ error: "Thiếu LOT, tên khách hàng hoặc số lượng giao!" }, 400);
        }
        if (customer.length > 120) {
          return jsonResponse({ error: "Tên khách hàng quá dài!" }, 400);
        }
        const src = await env.DB.prepare(
          `SELECT product_id, stage_id, quantity FROM Inventory
           WHERE lot_number = ? AND UPPER(stage_id) IN ('THANH_PHAM', 'THÀNH_PHẨM') AND quantity > 0
           ORDER BY quantity DESC LIMIT 1`,
        )
          .bind(lot_num)
          .first();
        if (!src || Number(src.quantity) < qty) {
          return jsonResponse(
            { error: `Số lượng giao (${qty}) vượt quá hàng OK trong kho của LOT (${src ? src.quantity : 0})!` },
            400,
          );
        }
        // Khách hàng: tìm theo tên (không phân biệt hoa/thường), chưa có thì lưu mới
        const findCust = () =>
          env.DB.prepare(
            `SELECT id, customer_name FROM Customers WHERE customer_name = ? COLLATE NOCASE LIMIT 1`,
          )
            .bind(customer)
            .first();
        let cust = await findCust();
        if (!cust) {
          await env.DB.prepare(`INSERT OR IGNORE INTO Customers (customer_name) VALUES (?)`)
            .bind(customer)
            .run();
          cust = await findCust();
        }

        const OK_SQL = `(SELECT COALESCE(SUM(quantity), 0) FROM Inventory
          WHERE lot_number = ? AND stage_id = ?) >= ?`;
        const okBinds = [lot_num, src.stage_id, qty];
        const batchRes = await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO Inventory (product_id, lot_number, stage_id, quantity, updated_at)
             SELECT ?, ?, 'DA_GIAO', ?, CURRENT_TIMESTAMP WHERE ${OK_SQL}
             ON CONFLICT(product_id, lot_number, stage_id)
             DO UPDATE SET quantity = quantity + excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
          ).bind(src.product_id, lot_num, qty, ...okBinds),
          env.DB.prepare(
            `INSERT INTO Shipments (lot_number, customer_id, qty, ship_date, note, user_id)
             SELECT ?, ?, ?, ?, ?, ? WHERE ${OK_SQL}`,
          ).bind(lot_num, cust.id, qty, shipDate || null, note || null, auth.uid, ...okBinds),
          env.DB.prepare(
            `INSERT INTO Transactions_Log (user_id, po_id, from_stage, to_stage, qty, type, note)
             SELECT ?, ?, ?, 'DA_GIAO', ?, 'SHIP', ? WHERE ${OK_SQL}`,
          ).bind(auth.uid, lot_num, src.stage_id, qty, `Giao khách: ${cust.customer_name}`, ...okBinds),
          env.DB.prepare(
            `UPDATE Inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
             WHERE lot_number = ? AND stage_id = ? AND quantity >= ?`,
          ).bind(qty, lot_num, src.stage_id, qty),
        ]);
        const last = batchRes[batchRes.length - 1];
        if (!last || !last.meta || Number(last.meta.changes) < 1) {
          return jsonResponse(
            { error: "Tồn kho OK vừa thay đổi (có người khác đang giao). Vui lòng tải lại!" },
            409,
          );
        }
        return jsonResponse({ success: true, customer: cust.customer_name });
      }

      // ====================================================
      // 9. API LỊCH SỬ GIAO DỊCH (/api/history)
      // ====================================================
      if (path === "/api/history" && method === "GET") {
        // Lọc ở server để tìm được cả giao dịch cũ; luôn có trần số dòng (mặc định 500, tối đa 1000).
        // from/to là ngày theo giờ VN (YYYY-MM-DD); D1 lưu timestamp giờ UTC.
        const sp = url.searchParams;
        const conds = [];
        const binds = [];

        // LEADER chỉ xem giao dịch phát sinh từ các công đoạn thuộc line của mình.
        // ADMIN xem màn hình một line (chỉ xem) thì gửi ?line=... để lọc giống leader line đó.
        const histLine =
          auth.role === "LEADER"
            ? auth.line
            : String(sp.get("line") || "").trim().toUpperCase();
        if (histLine) {
          const lineStages = (await getOrInitStages(env))
            .filter((s) => String(s.line_id).toUpperCase() === histLine)
            .map((s) => String(s.id).toUpperCase());
          if (lineStages.length === 0) lineStages.push(histLine);
          let lineCond = `REPLACE(REPLACE(UPPER(t.from_stage), '_NGK', ''), '_NG', '') IN (${lineStages.map(() => "?").join(",")})`;
          binds.push(...lineStages);
          if (histLine === SHIP_LINE) {
            lineCond += ` OR t.type = 'SHIP'`;
          }
          // Line Kensa giữ kho NG chung: thấy cả NG đổ về và các lần xử lý (trả về / hủy)
          if (histLine === (await getKensaLine(env))) {
            lineCond += ` OR t.type IN ('NG', 'NG_TRANSFER', 'REWORK', 'SCRAP')`;
          }
          conds.push(`(${lineCond})`);
        }

        const from = String(sp.get("from") || "").trim();
        const to = String(sp.get("to") || "").trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
          conds.push(`t.timestamp >= datetime(?, '-7 hours')`);
          binds.push(from);
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
          conds.push(`t.timestamp < datetime(?, '+1 day', '-7 hours')`);
          binds.push(to);
        }
        const stage = String(sp.get("stage") || "").trim().toUpperCase();
        if (stage) {
          conds.push(`(UPPER(t.from_stage) = ? OR UPPER(t.to_stage) = ?)`);
          binds.push(stage, stage);
        }
        const type = String(sp.get("type") || "").trim().toUpperCase();
        if (type === "PASS") conds.push(`t.type = 'PASS'`);
        else if (type === "NG") conds.push(`t.type IN ('NG', 'NG_TRANSFER', 'REWORK', 'SCRAP')`);
        const q = String(sp.get("q") || "").trim().toUpperCase();
        if (q) {
          conds.push(`(UPPER(COALESCE(t.po_id, '')) LIKE ? ESCAPE '\\'
            OR UPPER(COALESCE(p.product_code, '')) LIKE ? ESCAPE '\\'
            OR (t.type IN ('RENAME', 'RENAME_LOT', 'RENAME_STAGE') AND (UPPER(t.from_stage) LIKE ? ESCAPE '\\' OR UPPER(t.to_stage) LIKE ? ESCAPE '\\')))`);
          const lk = likeParam(q);
          binds.push(lk, lk, lk, lk);
        }
        // Con trỏ "Tải thêm": lấy các dòng cũ hơn dòng cuối đã có (timestamp|id)
        const before = String(sp.get("before") || "");
        const sepIdx = before.lastIndexOf("|");
        if (sepIdx > 0) {
          const bTs = before.slice(0, sepIdx);
          const bId = parseInt(before.slice(sepIdx + 1)) || 0;
          conds.push(`(t.timestamp < ? OR (t.timestamp = ? AND t.id < ?))`);
          binds.push(bTs, bTs, bId);
        }
        const limit = Math.min(1000, Math.max(1, parseInt(sp.get("limit")) || 500));

        const { results } = await env.DB.prepare(`
          SELECT
            t.id,
            t.timestamp,
            u.full_name,
            u.username,
            t.po_id,
            t.type,
            t.qty,
            t.from_stage,
            t.to_stage,
            t.note,
            COALESCE(
              p.product_code,
              CASE WHEN t.type = 'RENAME' THEN t.to_stage END,
              (SELECT p2.product_code
               FROM Inventory i
               JOIN Products p2
                 ON (CAST(p2.id AS TEXT) = CAST(i.product_id AS TEXT) OR UPPER(p2.product_code) = UPPER(i.product_id))
               WHERE i.lot_number = t.po_id
               LIMIT 1),
              'UNKNOWN'
            ) AS product_code
          FROM Transactions_Log t
          LEFT JOIN Users u ON t.user_id = u.id
          -- CAST: po_id khai báo INTEGER, không ép kiểu thì SQLite bỏ qua index của po_number (rất chậm)
          LEFT JOIN Production_Orders po ON po.po_number = CAST(t.po_id AS TEXT)
          LEFT JOIN Products p ON p.id = po.product_id
          ${conds.length ? "WHERE " + conds.join(" AND ") : ""}
          ORDER BY t.timestamp DESC, t.id DESC
          LIMIT ${limit + 1}
        `)
          .bind(...binds)
          .all();

        const rows = results || [];
        const hasMore = rows.length > limit;
        return jsonResponse({ data: hasMore ? rows.slice(0, limit) : rows, has_more: hasMore });
      }

      return jsonResponse({ error: "Endpoint not found" }, 404);
    } catch (error) {
      console.error("API error:", path, error && error.stack ? error.stack : error);
      return jsonResponse({ error: "Lỗi máy chủ nội bộ, vui lòng thử lại!" }, 500);
    }
  },
};
