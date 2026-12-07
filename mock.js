/**
 * BỘ GIẢ LẬP DỮ LIỆU TEST (MOCK SERVER TRÊN TRÌNH DUYỆT)
 * Cách bật: Thêm ?mock hoặc ?=mock vào cuối địa chỉ trang web (VD: index.html?=mock)
 * Mọi thao tác Tạo LOT, Chuyển công đoạn, Xử lý NG, Sửa/Xóa Mã hàng đều chạy như thật
 * nhưng lưu độc lập trong bộ nhớ Mock, KHÔNG đụng chạm tới cơ sở dữ liệu D1 thật.
 */
(function () {
  const searchStr = window.location.search.toLowerCase();
  const isMockUrl =
    searchStr.includes("mock") ||
    sessionStorage.getItem("ems_mock_mode") === "1";

  if (!isMockUrl) return;
  sessionStorage.setItem("ems_mock_mode", "1");

  const MOCK_STORAGE_KEY = "ems_mock_database_v1";

  const INITIAL_MOCK_DB = {
    users: [
      {
        id: 1,
        username: "NPC",
        full_name: "Quản Lý Sản Xuất (Admin)",
        role: "ADMIN",
        line_id: "ALL",
        password_hash: "1234",
      },
      {
        id: 2,
        username: "LD_CUT",
        full_name: "Tổ Trưởng Cắt",
        role: "LEADER",
        line_id: "CUTTING",
        password_hash: "1234",
      },
      {
        id: 3,
        username: "LD_NC",
        full_name: "Tổ Trưởng Tiện NC",
        role: "LEADER",
        line_id: "NC",
        password_hash: "1234",
      },
      {
        id: 4,
        username: "LD_GS",
        full_name: "Tổ Trưởng GS-GV",
        role: "LEADER",
        line_id: "GS_GV",
        password_hash: "1234",
      },
      {
        id: 5,
        username: "LD_BARRY",
        full_name: "Tổ Trưởng Bavia (Bari)",
        role: "LEADER",
        line_id: "BARRY",
        password_hash: "1234",
      },
      {
        id: 6,
        username: "LD_ASSY",
        full_name: "Tổ Trưởng Lắp Ráp",
        role: "LEADER",
        line_id: "ASSY",
        password_hash: "1234",
      },
      {
        id: 7,
        username: "LD_KENSA",
        full_name: "Tổ Trưởng Kiểm Tra",
        role: "LEADER",
        line_id: "KENSA",
        password_hash: "1234",
      },
      {
        id: 8,
        username: "LD_MNC",
        full_name: "Tổ Trưởng MNC",
        role: "LEADER",
        line_id: "MNC",
        password_hash: "1234",
      },
      {
        id: 9,
        username: "LD_GP",
        full_name: "Tổ Trưởng GP-GE-GI",
        role: "LEADER",
        line_id: "GP_GE_GI",
        password_hash: "1234",
      },
    ],
    stages: [
      { id: "CAT", line_id: "CUTTING", stage_name: "Cắt", sort_order: 1 },
      {
        id: "NHIET_LUYEN",
        line_id: "CUTTING",
        stage_name: "Nhiệt luyện",
        sort_order: 2,
      },
      {
        id: "DO_CUNG",
        line_id: "CUTTING",
        stage_name: "Độ cứng",
        sort_order: 3,
      },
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
      {
        id: "BARRY",
        line_id: "BARRY",
        stage_name: "Bavia (Bari)",
        sort_order: 15,
      },
      { id: "XUAT_GCN", line_id: "ASSY", stage_name: "Đi GCN", sort_order: 16 },
      {
        id: "NHAN_GCN",
        line_id: "ASSY",
        stage_name: "Nhận GCN",
        sort_order: 17,
      },
      { id: "LAP_RAP", line_id: "ASSY", stage_name: "Lắp ráp", sort_order: 18 },
      {
        id: "KIEM_TRA",
        line_id: "KENSA",
        stage_name: "Kiểm tra",
        sort_order: 19,
      },
      {
        id: "DONG_THUNG",
        line_id: "ASSY",
        stage_name: "Đóng thùng",
        sort_order: 20,
      },
    ],
    products: [
      {
        id: 1,
        product_code: "ASW-40",
        product_name: "Thanh trục phi 40",
        routing_map: JSON.stringify([
          { order: 1, stage_id: "CAT", time_value: 45, time_unit: "s", hours_per_pcs: 0.0125 },
          { order: 2, stage_id: "DO_CUNG", time_value: 30, time_unit: "s", hours_per_pcs: 0.008333 },
          { order: 3, stage_id: "NC2", time_value: 0.6, time_unit: "h", hours_per_pcs: 0.6 },
          { order: 4, stage_id: "BARRY", time_value: 2, time_unit: "min", hours_per_pcs: 0.033333 },
          { order: 5, stage_id: "DONG_THUNG" },
        ]),
      },
      {
        id: 2,
        product_code: "TB-30",
        product_name: "Liner motion bearing",
        routing_map: JSON.stringify([
          { order: 1, stage_id: "CAT", time_value: 40, time_unit: "s", hours_per_pcs: 0.011111 },
          { order: 2, stage_id: "NC1", time_value: 6, time_unit: "min", hours_per_pcs: 0.1 },
          { order: 3, stage_id: "NHIET_LUYEN", time_value: 0.05, time_unit: "h", hours_per_pcs: 0.05 },
          { order: 4, stage_id: "DO_CUNG", time_value: 30, time_unit: "s", hours_per_pcs: 0.008333 },
          { order: 5, stage_id: "GP", time_value: 4, time_unit: "min", hours_per_pcs: 0.066667 },
          { order: 6, stage_id: "GI", time_value: 5, time_unit: "min", hours_per_pcs: 0.083333 },
          { order: 7, stage_id: "LAP_RAP", time_value: 3, time_unit: "min", hours_per_pcs: 0.05 },
          { order: 8, stage_id: "KIEM_TRA", time_value: 1, time_unit: "min", hours_per_pcs: 0.016667 },
          { order: 9, stage_id: "DONG_THUNG", time_value: 20, time_unit: "s", hours_per_pcs: 0.005556 },
        ]),
      },
      {
        // Gia công ngoài kiểu 1 bước: Bari → Đi GCN (đang ở nhà gia công) → Kiểm tra
        id: 3,
        product_code: "202-020",
        product_name: "SMC Table",
        routing_map: JSON.stringify([
          { order: 1, stage_id: "CAT", time_value: 24, time_unit: "s", hours_per_pcs: 0.0067 },
          { order: 2, stage_id: "BARRY", time_value: 1.5, time_unit: "min", hours_per_pcs: 0.025 },
          { order: 3, stage_id: "XUAT_GCN", time_value: 30, time_unit: "s", hours_per_pcs: 0.0083 },
          { order: 4, stage_id: "KIEM_TRA", time_value: 1, time_unit: "min", hours_per_pcs: 0.0167 },
          { order: 5, stage_id: "DONG_THUNG", time_value: 18, time_unit: "s", hours_per_pcs: 0.005 },
        ]),
      },
    ],
    orders: [
      {
        po_number: "PO1611-01",
        product_id: "ASW-40",
        month: "2026-11-15",
        total_qty: 100,
        status: "OPEN",
      },
      {
        po_number: "PO1611-02",
        product_id: "ASW-40",
        month: "2026-11-15",
        total_qty: 100,
        status: "OPEN",
      },
      {
        po_number: "PO1611-03",
        product_id: "TB-30",
        month: "2026-11-16",
        total_qty: 150,
        status: "OPEN",
      },
      {
        po_number: "PO1611-04",
        product_id: "TB-30",
        month: "2026-11-16",
        total_qty: 150,
        status: "OPEN",
      },
      {
        po_number: "PO1611-05",
        product_id: "202-020",
        month: "2026-11-17",
        total_qty: 60,
        status: "OPEN",
      },
    ],
    inventory: [
      {
        product_id: "ASW-40",
        lot_number: "PO1611-01",
        stage_id: "BARRY",
        quantity: 40,
        updated_at: "2026-11-16 01:30:00",
      },
      {
        product_id: "ASW-40",
        lot_number: "PO1611-01",
        stage_id: "NC2_NG",
        quantity: 5,
        updated_at: "2026-11-16 01:15:00",
      },
      {
        product_id: "ASW-40",
        lot_number: "PO1611-01",
        stage_id: "THANH_PHAM",
        quantity: 55,
        updated_at: "2026-11-16 02:00:00",
      },
      {
        product_id: "ASW-40",
        lot_number: "PO1611-02",
        stage_id: "DO_CUNG",
        quantity: 30,
        updated_at: "2026-11-16 01:10:00",
      },
      {
        product_id: "ASW-40",
        lot_number: "PO1611-02",
        stage_id: "NC2",
        quantity: 70,
        updated_at: "2026-11-16 02:10:00",
      },
      {
        product_id: "TB-30",
        lot_number: "PO1611-03",
        stage_id: "GP",
        quantity: 120,
        updated_at: "2026-11-16 02:20:00",
      },
      {
        product_id: "TB-30",
        lot_number: "PO1611-03",
        stage_id: "NC1_NG",
        quantity: 8,
        updated_at: "2026-11-16 01:40:00",
      },
      {
        product_id: "TB-30",
        lot_number: "PO1611-03",
        stage_id: "KIEM_TRA",
        quantity: 22,
        updated_at: "2026-11-16 02:35:00",
      },
      {
        product_id: "TB-30",
        lot_number: "PO1611-04",
        stage_id: "CAT",
        quantity: 150,
        updated_at: "2026-11-16 02:45:00",
      },
      {
        product_id: "202-020",
        lot_number: "PO1611-05",
        stage_id: "BARRY",
        quantity: 60,
        updated_at: "2026-11-17 01:00:00",
      },
    ],
    history: [
      {
        timestamp: "2026-11-16 02:35:00",
        user_id: 6,
        po_id: "PO1611-03",
        from_stage: "LAP_RAP",
        to_stage: "KIEM_TRA",
        qty: 22,
        type: "PASS",
      },
      {
        timestamp: "2026-11-16 02:00:00",
        user_id: 6,
        po_id: "PO1611-01",
        from_stage: "DONG_THUNG",
        to_stage: "THANH_PHAM",
        qty: 55,
        type: "PASS",
      },
      {
        timestamp: "2026-11-16 01:40:00",
        user_id: 3,
        po_id: "PO1611-03",
        from_stage: "NC1",
        to_stage: "KHO_NG",
        qty: 8,
        type: "NG",
      },
      {
        timestamp: "2026-11-16 01:30:00",
        user_id: 3,
        po_id: "PO1611-01",
        from_stage: "NC2",
        to_stage: "BARRY",
        qty: 40,
        type: "PASS",
      },
      {
        timestamp: "2026-11-16 01:15:00",
        user_id: 3,
        po_id: "PO1611-01",
        from_stage: "NC2",
        to_stage: "KHO_NG",
        qty: 5,
        type: "NG",
      },
    ],
  };

  function loadDB() {
    const raw = localStorage.getItem(MOCK_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(INITIAL_MOCK_DB));
      return JSON.parse(JSON.stringify(INITIAL_MOCK_DB));
    }
    try {
      return migrateMockDB(JSON.parse(raw));
    } catch (e) {
      return JSON.parse(JSON.stringify(INITIAL_MOCK_DB));
    }
  }

  // Dữ liệu mock đã lưu từ bản cũ chưa có thời gian công đoạn: chép thời gian mẫu sang
  // (chỉ cho mã hàng mẫu, ghép theo stage_id; không đụng LOT hay mã hàng tự tạo).
  function migrateMockDB(db) {
    let changed = false;
    (INITIAL_MOCK_DB.products || []).forEach((seed) => {
      const saved = (db.products || []).find(
        (p) => p.product_code === seed.product_code,
      );
      if (!saved) return;
      let steps;
      try {
        steps = JSON.parse(saved.routing_map || "[]");
      } catch (e) {
        return;
      }
      if (steps.some((st) => st.hours_per_pcs)) return;
      const seedTimes = {};
      JSON.parse(seed.routing_map).forEach((st) => {
        if (st.hours_per_pcs) seedTimes[st.stage_id] = st;
      });
      steps = steps.map((st) => {
        const t = seedTimes[st.stage_id];
        return t
          ? { ...st, time_value: t.time_value, time_unit: t.time_unit, hours_per_pcs: t.hours_per_pcs }
          : st;
      });
      saved.routing_map = JSON.stringify(steps);
      changed = true;
    });
    if (changed) localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(db));
    return db;
  }

  function mockLotsByPrefix(db, prefixUp) {
    const hit = (n) => {
      const up = String(n || "").toUpperCase();
      return up === prefixUp || up.startsWith(prefixUp + "-");
    };
    const seen = new Set();
    const out = [];
    db.orders.forEach((o) => {
      if (hit(o.po_number) && !seen.has(o.po_number)) {
        seen.add(o.po_number);
        out.push({ po_number: o.po_number, product_code: o.product_id });
      }
    });
    db.inventory.forEach((i) => {
      if (hit(i.lot_number) && !seen.has(i.lot_number)) {
        seen.add(i.lot_number);
        out.push({ po_number: i.lot_number, product_code: i.product_id });
      }
    });
    return out;
  }

  // Đổi Số LOT giống worker: kiểm tra rồi đổi orders, inventory, history, shipments. Trả lỗi hoặc null.
  function mockRenameLots(db, pairs, uid) {
    if (pairs.length === 0) return "Không có LOT nào để đổi!";
    const seen = new Set();
    for (const p of pairs) {
      if (!p.new || p.new.length > 60 || !/^[A-Z0-9][A-Z0-9._-]*$/.test(p.new))
        return `Số LOT mới "${p.new}" không hợp lệ (chỉ dùng chữ, số, dấu - _ .)`;
      if (seen.has(p.new)) return `Số LOT mới bị trùng nhau: ${p.new}`;
      seen.add(p.new);
    }
    const dup = [...seen].filter(
      (n) =>
        db.orders.some((o) => String(o.po_number).toUpperCase() === n) ||
        db.inventory.some((i) => i.lot_number === n),
    );
    if (dup.length) return `Số LOT mới đã tồn tại: ${dup.slice(0, 3).join(", ")}`;
    if (!db.shipments) db.shipments = [];
    pairs.forEach((p) => {
      db.orders.forEach((o) => { if (o.po_number === p.old) o.po_number = p.new; });
      db.inventory.forEach((i) => { if (i.lot_number === p.old) i.lot_number = p.new; });
      db.history.forEach((h) => { if (h.po_id === p.old) h.po_id = p.new; });
      db.shipments.forEach((s) => { if (s.lot_number === p.old) s.lot_number = p.new; });
      db.history.unshift({
        id: Date.now() + Math.random(),
        timestamp: nowUTCString(),
        user_id: uid,
        po_id: p.new,
        from_stage: p.old,
        to_stage: p.new,
        qty: 0,
        type: "RENAME_LOT",
        note: `Đổi Số LOT ${p.old} -> ${p.new}`,
      });
    });
    return null;
  }

  // Phiên bản dữ liệu giống worker: đổi khi có giao dịch / tồn / LOT mới (mọi thao tác đều ghi lịch sử)
  function mockDataVersion(db) {
    return `${db.history.length}.${db.inventory.length}.${db.orders.length}`;
  }

  function saveDB(db) {
    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(db));
  }

  function nowUTCString() {
    return new Date().toISOString().replace("T", " ").slice(0, 19);
  }

  function makeJsonRes(obj, status = 200) {
    return Promise.resolve(
      new Response(JSON.stringify(obj), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    );
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (input, init = {}) {
    const urlStr = typeof input === "string" ? input : input.url;
    if (!urlStr.includes("/api/")) {
      return originalFetch(input, init);
    }

    const u = new URL(urlStr, window.location.origin);
    const path = u.pathname;
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : {};
    const db = loadDB();

    if (path === "/api/login" && method === "POST") {
      const uname = String(body.username || "")
        .trim()
        .toUpperCase();
      const pass = String(body.password || "");
      const user = db.users.find(
        (x) => x.username.toUpperCase() === uname && x.password_hash === pass,
      );
      if (!user)
        return makeJsonRes(
          { error: "Sai tài khoản hoặc mật khẩu! (Mock)" },
          401,
        );
      // Giống server thật: không trả mật khẩu, có cờ đổi mật khẩu + token giả
      const { password_hash, ...safeUser } = user;
      return makeJsonRes({
        success: true,
        user: {
          ...safeUser,
          must_change_password: ["000", "0000"].includes(pass),
          token: "mock-token-" + user.id,
        },
      });
    }

    // Giống server thật: mọi API còn lại cần token
    const authHeader =
      (init.headers &&
        (init.headers.Authorization || init.headers.authorization)) ||
      "";
    if (!authHeader.startsWith("Bearer ")) {
      return makeJsonRes(
        { error: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại! (Mock)" },
        401,
      );
    }

    if (path === "/api/change-password" && method === "POST") {
      const uid = Number(authHeader.replace("Bearer mock-token-", ""));
      const me = db.users.find((x) => x.id === uid);
      if (!me || me.password_hash !== String(body.old_password || "")) {
        return makeJsonRes(
          { error: "Mật khẩu hiện tại không đúng! (Mock)" },
          400,
        );
      }
      me.password_hash = String(body.new_password || "");
      saveDB(db);
      return makeJsonRes({ success: true, token: "mock-token-" + me.id });
    }

    if (path === "/api/stages" && method === "GET") {
      return makeJsonRes({ data: db.stages });
    }
    if (path === "/api/stages" && method === "POST") {
      const id = String(body.id || "")
        .trim()
        .toUpperCase();
      const existIdx = db.stages.findIndex((s) => s.id === id);
      if (existIdx >= 0) {
        db.stages[existIdx].stage_name = body.stage_name;
        db.stages[existIdx].line_id = body.line_id;
      } else {
        db.stages.push({
          id,
          stage_name: body.stage_name,
          line_id: body.line_id,
          sort_order: db.stages.length + 1,
        });
      }
      saveDB(db);
      return makeJsonRes({ success: true });
    }
    if (path === "/api/stages/reorder" && method === "PUT") {
      const ids = body.ordered_ids || [];
      db.stages.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      saveDB(db);
      return makeJsonRes({ success: true });
    }
    if (path.startsWith("/api/stages/") && method === "PUT") {
      const stgId = decodeURIComponent(
        path.replace("/api/stages/", ""),
      ).toUpperCase();
      const stg = db.stages.find((s) => s.id === stgId);
      const newId = String(body.new_id || "").trim().toUpperCase();
      if (newId && newId !== stgId) {
        // Đổi mã công đoạn giống worker: stages, inventory, history, routing_map
        const SYS = ["KHO", "XUAT_GCN", "NHAN_GCN", "KIEM_TRA", "THANH_PHAM", "DA_GIAO", "SCRAP_NG", "NG", "DELETED"];
        if (!/^[A-Z0-9_]+$/.test(newId) || /_NGK?$/.test(newId))
          return makeJsonRes({ error: "Mã công đoạn mới không hợp lệ (chỉ A-Z, số, _; không kết thúc _NG/_NGK). (Mock)" }, 400);
        if (SYS.includes(stgId) || SYS.includes(newId))
          return makeJsonRes({ error: "Mã hệ thống không đổi được. Chỉ đổi tên hoặc Line. (Mock)" }, 400);
        const upNew = [newId, `${newId}_NG`, `${newId}_NGK`];
        if (db.stages.some((s) => s.id === newId) || db.inventory.some((i) => upNew.includes(String(i.stage_id).toUpperCase())))
          return makeJsonRes({ error: `Mã công đoạn "${newId}" đã tồn tại hoặc còn dữ liệu cũ. (Mock)` }, 400);
        if (!stg) return makeJsonRes({ error: `Không tìm thấy công đoạn ${stgId}. (Mock)` }, 404);
        const mapId = (v) => {
          const u = String(v || "").toUpperCase();
          if (u === stgId) return newId;
          if (u === `${stgId}_NG`) return `${newId}_NG`;
          if (u === `${stgId}_NGK`) return `${newId}_NGK`;
          return v;
        };
        let products = 0;
        (db.products || []).forEach((p) => {
          let steps;
          try {
            steps = JSON.parse(p.routing_map || "[]");
          } catch (e) {
            return;
          }
          if (!steps.some((s) => String(s.stage_id).toUpperCase() === stgId)) return;
          products++;
          p.routing_map = JSON.stringify(
            steps.map((s) => (String(s.stage_id).toUpperCase() === stgId ? { ...s, stage_id: newId } : s)),
          );
        });
        db.inventory.forEach((i) => (i.stage_id = mapId(i.stage_id)));
        db.history.forEach((h) => {
          if (["RENAME", "RENAME_LOT", "RENAME_STAGE"].includes(h.type)) return;
          h.from_stage = mapId(h.from_stage);
          h.to_stage = mapId(h.to_stage);
        });
        stg.id = newId;
        stg.stage_name = body.stage_name;
        stg.line_id = body.line_id;
        db.history.unshift({
          id: Date.now() + Math.random(),
          timestamp: nowUTCString(),
          user_id: Number(authHeader.replace("Bearer mock-token-", "")),
          po_id: null,
          from_stage: stgId,
          to_stage: newId,
          qty: 0,
          type: "RENAME_STAGE",
          note: `Đổi mã công đoạn ${stgId} -> ${newId} (${body.stage_name})`,
        });
        saveDB(db);
        return makeJsonRes({ success: true, renamed: true, id: newId, products });
      }
      if (stg) {
        stg.stage_name = body.stage_name;
        stg.line_id = body.line_id;
        saveDB(db);
      }
      return makeJsonRes({ success: true });
    }
    if (path.startsWith("/api/stages/") && method === "DELETE") {
      const stgId = decodeURIComponent(
        path.replace("/api/stages/", ""),
      ).toUpperCase();
      db.stages = db.stages.filter((s) => s.id !== stgId);
      saveDB(db);
      return makeJsonRes({ success: true });
    }

    if (path === "/api/products" && method === "GET") {
      return makeJsonRes({ products: db.products });
    }
    if (path === "/api/products" && method === "POST") {
      const code = String(body.product_code || "")
        .trim()
        .toUpperCase();
      const routingStr =
        typeof body.routing_map === "string"
          ? body.routing_map
          : JSON.stringify(body.routing_map || []);
      const existing = db.products.find(
        (p) => p.product_code.toUpperCase() === code,
      );
      if (existing) {
        existing.product_name = body.product_name;
        existing.routing_map = routingStr;
      } else {
        db.products.unshift({
          id: Date.now(),
          product_code: code,
          product_name: body.product_name,
          routing_map: routingStr,
        });
      }
      saveDB(db);
      return makeJsonRes({ success: true });
    }
    if (path.startsWith("/api/products/") && method === "PUT") {
      const code = decodeURIComponent(
        path.replace("/api/products/", ""),
      ).toUpperCase();
      const existing = db.products.find(
        (p) => p.product_code.toUpperCase() === code,
      );
      if (!existing) {
        return makeJsonRes({ error: `Không tìm thấy mã hàng ${code} để sửa!` }, 404);
      }
      // Đổi mã hàng: mock lưu mã dạng chữ trong tồn/LOT nên đổi theo luôn
      const newCode = String(body.product_code || code).trim().toUpperCase();
      if (newCode !== code) {
        if (db.products.some((p) => p !== existing && p.product_code.toUpperCase() === newCode)) {
          return makeJsonRes({ error: `Mã hàng "${newCode}" đã tồn tại, vui lòng chọn mã khác!` }, 400);
        }
        existing.product_code = newCode;
        db.inventory.forEach((i) => {
          if (String(i.product_id).toUpperCase() === code) i.product_id = newCode;
        });
        db.orders.forEach((o) => {
          if (String(o.product_id).toUpperCase() === code) o.product_id = newCode;
        });
        db.history.unshift({
          id: Date.now(),
          timestamp: nowUTCString(),
          user_id: Number(String(authHeader).replace("Bearer mock-token-", "")) || 1,
          po_id: null,
          from_stage: code,
          to_stage: newCode,
          qty: 0,
          type: "RENAME",
          note: `Đổi mã hàng ${code} -> ${newCode}`,
        });
      }
      existing.product_name = body.product_name;
      existing.routing_map =
        typeof body.routing_map === "string"
          ? body.routing_map
          : JSON.stringify(body.routing_map || []);
      saveDB(db);
      return makeJsonRes({ success: true });
    }
    if (path.startsWith("/api/products/") && method === "DELETE") {
      const code = decodeURIComponent(
        path.replace("/api/products/", ""),
      ).toUpperCase();
      db.products = db.products.filter(
        (p) => p.product_code.toUpperCase() !== code,
      );
      saveDB(db);
      return makeJsonRes({ success: true });
    }

    if (path === "/api/po/create" && method === "POST") {
      const prod = db.products.find(
        (p) =>
          p.product_code.toUpperCase() ===
          String(body.product_code || "").toUpperCase(),
      );
      if (!prod) return makeJsonRes({ error: "Mã hàng chưa khai báo!" }, 400);
      const prefixUp = String(body.prefix || "").toUpperCase();
      if (prefixUp && body.batch_first && mockLotsByPrefix(db, prefixUp).length > 0) {
        return makeJsonRes({ error: `Mã PO "${prefixUp}" đã được cấp phát. Mỗi mã PO chỉ dùng 1 lần!` }, 400);
      }
      if (
        db.orders.some(
          (o) =>
            o.po_number.toUpperCase() === String(body.po_number).toUpperCase(),
        )
      ) {
        return makeJsonRes({ error: `LOT ${body.po_number} đã tồn tại!` }, 400);
      }
      const rMap = JSON.parse(prod.routing_map || "[]");
      const firstStage = rMap.length > 0 ? rMap[0].stage_id : "CAT";
      db.orders.unshift({
        po_number: body.po_number,
        product_id: prod.product_code,
        month: body.production_date,
        total_qty: Number(body.total_qty),
        status: "OPEN",
      });
      db.inventory.push({
        product_id: prod.product_code,
        lot_number: body.po_number,
        stage_id: firstStage,
        quantity: Number(body.total_qty),
        updated_at: nowUTCString(),
      });
      saveDB(db);
      return makeJsonRes({ success: true });
    }

    if (path === "/api/po/check" && method === "GET") {
      const prefixUp = (u.searchParams.get("prefix") || "").trim().toUpperCase();
      return makeJsonRes({ lots: prefixUp ? mockLotsByPrefix(db, prefixUp) : [] });
    }

    const mockUid = () => Number(String(authHeader).replace("Bearer mock-token-", "")) || 1;

    if (path === "/api/po/rename-prefix" && method === "POST") {
      const oldP = String(body.old_prefix || "").trim().toUpperCase();
      const newP = String(body.new_prefix || "").trim().toUpperCase();
      if (!oldP || !newP) return makeJsonRes({ error: "Thiếu đầu số cũ hoặc đầu số mới!" }, 400);
      if (oldP === newP) return makeJsonRes({ error: "Đầu số mới giống đầu số cũ!" }, 400);
      const olds = mockLotsByPrefix(db, oldP).map((x) => x.po_number);
      if (!olds.length) return makeJsonRes({ error: `Không có LOT nào bắt đầu bằng ${oldP}!` }, 404);
      const pairs = olds.map((o) => ({ old: o, new: newP + o.slice(oldP.length).toUpperCase() }));
      const err = mockRenameLots(db, pairs, mockUid());
      if (err) return makeJsonRes({ error: err }, 400);
      saveDB(db);
      return makeJsonRes({ success: true, count: pairs.length, lots: pairs });
    }

    if (path.startsWith("/api/po/") && (method === "PUT" || method === "DELETE")) {
      const lot = decodeURIComponent(path.replace("/api/po/", "")).toUpperCase();
      const ord = db.orders.find((o) => o.po_number.toUpperCase() === lot);
      if (!ord) return makeJsonRes({ error: `Không tìm thấy LOT ${lot}!` }, 404);
      const newLot = method === "PUT" ? String(body.new_po_number || "").trim().toUpperCase() : "";
      const renamePairs =
        newLot && newLot !== ord.po_number.toUpperCase() ? [{ old: ord.po_number, new: newLot }] : [];
      const invRows = db.inventory.filter(
        (i) => i.lot_number.toUpperCase() === lot && i.quantity > 0,
      );
      const moved = db.history.some(
        (h) =>
          String(h.po_id || "").toUpperCase() === lot &&
          h.type !== "ADJUST" &&
          h.type !== "RENAME_LOT",
      );
      const untouched =
        invRows.length === 1 &&
        invRows[0].quantity === Number(ord.total_qty) &&
        !invRows[0].stage_id.toUpperCase().endsWith("_NG") &&
        !moved;
      if (method === "DELETE") {
        if (!untouched) return makeJsonRes({ error: `LOT ${lot} đã chuyển công đoạn, không thể xóa!` }, 400);
        db.inventory = db.inventory.filter((i) => i.lot_number.toUpperCase() !== lot);
        db.orders = db.orders.filter((o) => o !== ord);
        saveDB(db);
        return makeJsonRes({ success: true });
      }
      const newQty = parseInt(body.total_qty);
      const qtyChange = Number.isInteger(newQty) && newQty !== Number(ord.total_qty);
      if (qtyChange && !untouched)
        return makeJsonRes({ error: `LOT ${lot} đã chuyển công đoạn, không thể đổi Tổng SL!` }, 400);
      if (renamePairs.length) {
        const err = mockRenameLots(db, renamePairs, mockUid());
        if (err) return makeJsonRes({ error: err }, 400);
      }
      if (body.production_date) ord.month = body.production_date;
      if (qtyChange) {
        invRows[0].quantity = newQty;
        ord.total_qty = newQty;
      }
      saveDB(db);
      return makeJsonRes({ success: true, po_number: ord.po_number });
    }

    if (path === "/api/dashboard/matrix" && method === "GET") {
      const mockV = mockDataVersion(db);
      if (u.searchParams.get("v") === mockV) return makeJsonRes({ unchanged: true, v: mockV });
      const lotMap = {};
      db.inventory.forEach((inv) => {
        if (inv.quantity <= 0) return;
        if (!lotMap[inv.lot_number]) {
          const ord = db.orders.find((o) => o.po_number === inv.lot_number);
          lotMap[inv.lot_number] = {
            lot_number: inv.lot_number,
            product_code: inv.product_id,
            production_date: ord ? ord.month : "2026-11-16",
            total_qty: ord ? ord.total_qty : 0,
            total_ng: 0,
            qty_scrap: 0,
            qty_done: 0,
            qty_shipped: 0,
          };
        }
        const row = lotMap[inv.lot_number];
        const stgUpper = inv.stage_id.toUpperCase();
        if (stgUpper === "THANH_PHAM" || stgUpper === "THÀNH_PHẨM") {
          row.qty_done += inv.quantity;
        } else if (stgUpper === "DA_GIAO") {
          row.qty_shipped += inv.quantity;
        } else if (stgUpper === "SCRAP_NG") {
          row.qty_scrap += inv.quantity;
          row.total_ng += inv.quantity;
        } else if (stgUpper.endsWith("_NGK")) {
          const baseStg = stgUpper.replace(/_NGK$/, "").toLowerCase();
          row[`ngk_${baseStg}`] = (row[`ngk_${baseStg}`] || 0) + inv.quantity;
          row.total_ng += inv.quantity;
        } else if (stgUpper.endsWith("_NG")) {
          const baseStg = stgUpper.replace(/_NG$/, "").toLowerCase();
          row[`ng_${baseStg}`] = (row[`ng_${baseStg}`] || 0) + inv.quantity;
          row.total_ng += inv.quantity;
        } else {
          const baseStg = stgUpper.toLowerCase();
          row[`qty_${baseStg}`] = (row[`qty_${baseStg}`] || 0) + inv.quantity;
          row[`date_${baseStg}`] = inv.updated_at;
        }
      });
      // Chọn LOT giống worker (buildLotSelection): mặc định LOT đang SX / còn NG / đổi trong 3 ngày, có trần limit
      {
        const sp = u.searchParams;
        const scope = sp.get("scope") === "all" ? "all" : "active";
        const status = String(sp.get("status") || "").toUpperCase();
        const from = sp.get("from") || "";
        const to = sp.get("to") || "";
        const nk = (v) => String(v || "").toUpperCase().replace(/[\s._\-\/]/g, "");
        const lotQ = nk(sp.get("lot"));
        const codeQ = nk(sp.get("code"));
        const q = nk(sp.get("q"));
        const limit = Math.min(1000, Math.max(1, parseInt(sp.get("limit")) || 500));
        const meId = Number(String(authHeader).replace("Bearer mock-token-", "")) || 0;
        const me = db.users.find((x) => x.id === meId);
        const lineId = me && me.role === "LEADER"
          ? String(me.line_id).toUpperCase()
          : String(sp.get("line") || "").toUpperCase();
        const lineStages = lineId
          ? db.stages.filter((s) => String(s.line_id).toUpperCase() === lineId).map((s) => s.id.toUpperCase())
          : [];
        const baseStg = (s) => String(s || "").toUpperCase().replace(/_NGK?$/, "");
        const recent = new Date(Date.now() - 3 * 86400000).toISOString().replace("T", " ").slice(0, 19);
        const sum = (row, prefix) =>
          Object.keys(row).filter((k) => k.startsWith(prefix)).reduce((a, k) => a + (Number(row[k]) || 0), 0);
        let picked = Object.values(lotMap).filter((row) => {
          const wip = sum(row, "qty_") - row.qty_done - row.qty_shipped - row.qty_scrap;
          const ngOpen = sum(row, "ng_") + sum(row, "ngk_");
          const upd = db.inventory
            .filter((i) => i.lot_number === row.lot_number)
            .reduce((m, i) => (String(i.updated_at) > m ? String(i.updated_at) : m), "");
          if (scope === "active" && !(wip > 0 || ngOpen > 0 || upd >= recent)) return false;
          if (status === "WIP" && !(wip > 0)) return false;
          if (status === "HAS_NG" && !(row.total_ng > 0)) return false;
          if (status === "DONE" && !(row.qty_done > 0 && wip === 0)) return false;
          if (status === "SHIPPED" && !(row.qty_shipped > 0)) return false;
          if (from && !(row.production_date >= from)) return false;
          if (to && !(row.production_date <= to)) return false;
          const lotUp = nk(row.lot_number);
          const codeUp = nk(row.product_code);
          if (lotQ && !lotUp.includes(lotQ)) return false;
          if (codeQ && !codeUp.includes(codeQ)) return false;
          if (q && !lotUp.includes(q) && !codeUp.includes(q)) return false;
          if (lineStages.length) {
            const inLine =
              db.inventory.some((i) => i.lot_number === row.lot_number && i.quantity > 0 && lineStages.includes(baseStg(i.stage_id))) ||
              db.history.some((h) => h.po_id === row.lot_number &&
                (lineStages.includes(baseStg(h.from_stage)) || lineStages.includes(String(h.to_stage || "").toUpperCase())));
            if (!inLine) return false;
          }
          return true;
        });
        picked.sort((a, b) =>
          String(b.production_date || "").localeCompare(String(a.production_date || "")) ||
          String(b.lot_number).localeCompare(String(a.lot_number)));
        var mockTotal = picked.length;
        const keep = new Set(picked.slice(0, limit).map((r) => r.lot_number));
        Object.keys(lotMap).forEach((k) => {
          if (!keep.has(k)) delete lotMap[k];
        });
      }
      // Lịch sử chuyển của các LOT đang hiện (giống worker), để tooltip từng ô hiện các lần nhận / chuyển đi
      const moves = db.history
        .filter((h) => lotMap[h.po_id])
        .map((h) => {
          const uObj = db.users.find((x) => x.id === h.user_id);
          return {
            po_id: h.po_id,
            from_stage: String(h.from_stage || "").toUpperCase(),
            to_stage: String(h.to_stage || "").toUpperCase(),
            qty: h.qty,
            type: h.type,
            timestamp: h.timestamp,
            by_name: uObj ? uObj.full_name : "",
          };
        })
        .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
      return makeJsonRes({ matrix: Object.values(lotMap), moves, total: mockTotal, truncated: mockTotal > Object.keys(lotMap).length, v: mockV });
    }

    if (path === "/api/leader/pending" && method === "GET") {
      const mockV = mockDataVersion(db);
      if (u.searchParams.get("v") === mockV) return makeJsonRes({ unchanged: true, v: mockV });
      const lineId = (u.searchParams.get("line_id") || "").toUpperCase();
      const myStageIds = db.stages
        .filter((s) => s.line_id.toUpperCase() === lineId)
        .map((s) => s.id.toUpperCase());

      const pending = [];
      db.inventory.forEach((inv) => {
        if (
          inv.quantity > 0 &&
          myStageIds.includes(inv.stage_id.toUpperCase())
        ) {
          const prod = db.products.find(
            (p) =>
              p.product_code.toUpperCase() ===
              String(inv.product_id).toUpperCase(),
          );
          let nextStage = "Hoàn thành (Nhập kho)";
          if (prod && prod.routing_map) {
            const rMap = JSON.parse(prod.routing_map);
            const idx = rMap.findIndex(
              (s) => s.stage_id.toUpperCase() === inv.stage_id.toUpperCase(),
            );
            if (idx !== -1 && idx < rMap.length - 1) {
              nextStage = rMap[idx + 1].stage_id;
            } else if (
              idx === -1 &&
              ["XUAT_GCN", "NHAN_GCN"].includes(inv.stage_id.toUpperCase())
            ) {
              nextStage = "Trả về đúng lộ trình";
            }
          }
          pending.push({
            po_id: inv.lot_number,
            po_number: inv.lot_number,
            product_id: inv.product_id,
            product_code: inv.product_id,
            from_stage: inv.stage_id,
            qty_available: inv.quantity,
            to_stage_name: nextStage,
          });
        }
      });
      return makeJsonRes({ data: pending, v: mockV });
    }

    // Hoàn tác 1 lần chuyển PASS (Admin). id lịch sử mock = h.id hoặc số thứ tự tính từ dòng cũ nhất.
    if (path === "/api/move/undo" && method === "POST") {
      const meU = db.users.find((u) => u.id === (Number(String(authHeader).replace("Bearer mock-token-", "")) || 0));
      if (meU && meU.role !== "ADMIN") return makeJsonRes({ error: "Bạn không có quyền thực hiện thao tác này!" }, 403);
      const logId = Number(body.log_id) || 0;
      const n = db.history.length;
      const log = db.history.find((h, idx) => Number(h.id || n - idx) === logId);
      if (!log) return makeJsonRes({ error: "Không tìm thấy giao dịch!" }, 404);
      if (log.type !== "PASS" && log.type !== "NG") return makeJsonRes({ error: "Chỉ hoàn tác được lần chuyển Đạt (PASS) hoặc ghi NG!" }, 400);
      const isNG = log.type === "NG";
      const tag = `Hoàn tác #${logId}:`;
      const moved = Number(log.qty) || 0;
      const undone = db.history
        .filter((h) => h.type === "UNDO" && String(h.note || "").startsWith(tag))
        .reduce((s, h) => s + (Number(h.qty) || 0), 0);
      const remain = moved - undone;
      if (remain <= 0) return makeJsonRes({ error: "Lần chuyển này đã được hoàn tác hết!" }, 400);
      const q = body.qty === undefined || body.qty === null || body.qty === "" ? remain : Number(body.qty);
      if (!Number.isInteger(q) || q < 1 || q > remain)
        return makeJsonRes({ error: `Số lượng trả về phải từ 1 đến ${remain}!` }, 400);
      const backTo = String(log.from_stage).toUpperCase();
      const takeFrom = isNG ? backTo + "_NG" : String(log.to_stage).toUpperCase();
      const src = db.inventory.find((i) => i.lot_number === log.po_id && i.stage_id.toUpperCase() === takeFrom);
      const have = src ? src.quantity : 0;
      if (have < q && isNG)
        return makeJsonRes({ error: `NG tại line ${backTo} chỉ còn ${have}/${q} của LOT ${log.po_id}: phần còn lại đã chuyển Kho NG Kensa hoặc đã xử lý, không hoàn tác được. (Mock)` }, 400);
      if (have < q)
        return makeJsonRes({ error: `${takeFrom} chỉ còn ${have}/${q} của LOT ${log.po_id}: hàng đã chuyển tiếp. Hãy hoàn tác lần chuyển sau trước.` }, 400);
      src.quantity -= q;
      src.updated_at = nowUTCString();
      const dst = db.inventory.find((i) => i.lot_number === log.po_id && i.stage_id.toUpperCase() === backTo);
      if (dst) {
        dst.quantity += q;
        dst.updated_at = nowUTCString();
      } else {
        db.inventory.push({ product_id: src.product_id, lot_number: log.po_id, stage_id: backTo, quantity: q, updated_at: nowUTCString() });
      }
      db.history.unshift({
        timestamp: nowUTCString(),
        user_id: meU ? meU.id : 1,
        po_id: log.po_id,
        from_stage: takeFrom,
        to_stage: backTo,
        qty: q,
        type: "UNDO",
        note: isNG ? `${tag} trả ${q}/${moved} NG về tồn ${backTo}` : `${tag} trả ${q}/${moved} từ ${takeFrom} về ${backTo}`,
      });
      saveDB(db);
      return makeJsonRes({ success: true, lot_number: log.po_id, back_to: backTo, qty: q, remain: remain - q });
    }

    if (path === "/api/move" && method === "POST") {
      const lotNo = body.lot_number;
      const fromStg = String(body.from_stage || "").toUpperCase();
      const qPass = Number(body.qty_pass) || 0;
      const qNg = Number(body.qty_ng) || 0;
      // Chặn bấm 2 lần: cùng LOT, cùng công đoạn, cùng số lượng trong 15 giây (giống worker)
      const nowMs = Date.now();
      const dupMove = db.history.find(
        (h) =>
          h.po_id === lotNo &&
          String(h.from_stage).toUpperCase() === fromStg &&
          h.type === (qPass > 0 ? "PASS" : "NG") &&
          Number(h.qty) === (qPass > 0 ? qPass : qNg) &&
          nowMs - new Date(String(h.timestamp).replace(" ", "T") + "Z").getTime() < 15000,
      );
      if (dupMove)
        return makeJsonRes({ error: "LOT này vừa được chuyển với cùng số lượng. Kiểm tra lại bảng, nếu đúng là chuyển thêm thì đợi vài giây rồi bấm lại." }, 409);
      const invItem = db.inventory.find(
        (i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === fromStg,
      );
      if (!invItem || invItem.quantity < qPass + qNg) {
        return makeJsonRes({ error: "Số lượng vượt quá tồn tại trạm!" }, 400);
      }

      // Leader chỉ được chuyển công đoạn thuộc line của mình (giống worker)
      const meId = Number(String(authHeader).replace("Bearer mock-token-", "")) || 0;
      const me = db.users.find((u) => u.id === meId);
      if (me && me.role === "LEADER") {
        const st = db.stages.find((x) => x.id.toUpperCase() === fromStg);
        const stLine = st ? String(st.line_id).toUpperCase() : fromStg;
        if (stLine !== String(me.line_id).toUpperCase()) {
          return makeJsonRes({ error: "Công đoạn này không thuộc line của bạn! (Mock)" }, 403);
        }
      }

      const prod = db.products.find(
        (p) =>
          p.product_code.toUpperCase() ===
          String(invItem.product_id).toUpperCase(),
      );
      // Gia công ngoài đi theo lộ trình: ... → XUAT_GCN → NHAN_GCN → ... (không nhảy cóc)
      let nextStg = "THANH_PHAM";
      const rIds = (() => {
        try {
          return JSON.parse(prod?.routing_map || "[]").map((x) => String(x.stage_id).toUpperCase());
        } catch (e) {
          return [];
        }
      })();
      const idx = rIds.indexOf(fromStg);
      if (idx !== -1) {
        if (idx < rIds.length - 1) nextStg = rIds[idx + 1];
      } else if (["XUAT_GCN", "NHAN_GCN"].includes(fromStg)) {
        // LOT cũ kẹt ở GCN: trả về công đoạn kế sau công đoạn gốc đã gửi đi
        const origin = db.history.find(
          (h) => h.po_id === lotNo && h.type === "PASS" && String(h.to_stage).toUpperCase() === "XUAT_GCN",
        );
        const oIdx = origin ? rIds.indexOf(String(origin.from_stage).toUpperCase()) : -1;
        if (oIdx === -1) {
          return makeJsonRes(
            { error: `LOT ${lotNo} đang ở ${fromStg} nhưng không xác định được công đoạn gốc. (Mock)` },
            400,
          );
        }
        nextStg = oIdx < rIds.length - 1 ? rIds[oIdx + 1] : "THANH_PHAM";
      } else {
        return makeJsonRes({ error: `Công đoạn ${fromStg} không nằm trong lộ trình của mã hàng này! (Mock)` }, 400);
      }
      if (body.is_outsource && nextStg !== "XUAT_GCN") {
        return makeJsonRes({ error: "Mã hàng này không có công đoạn Đi GCN trong lộ trình! (Mock)" }, 400);
      }

      invItem.quantity -= qPass + qNg;
      invItem.updated_at = nowUTCString();

      if (qPass > 0) {
        let dest = db.inventory.find(
          (i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === nextStg,
        );
        if (dest) {
          dest.quantity += qPass;
          dest.updated_at = nowUTCString();
        } else {
          db.inventory.push({
            product_id: invItem.product_id,
            lot_number: lotNo,
            stage_id: nextStg,
            quantity: qPass,
            updated_at: nowUTCString(),
          });
        }
        db.history.unshift({
          timestamp: nowUTCString(),
          user_id: body.user_id || 1,
          po_id: lotNo,
          from_stage: fromStg,
          to_stage: nextStg,
          qty: qPass,
          type: "PASS",
        });
      }

      if (qNg > 0) {
        const ngStg = `${fromStg}_NG`;
        let destNg = db.inventory.find(
          (i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === ngStg,
        );
        if (destNg) {
          destNg.quantity += qNg;
          destNg.updated_at = nowUTCString();
        } else {
          db.inventory.push({
            product_id: invItem.product_id,
            lot_number: lotNo,
            stage_id: ngStg,
            quantity: qNg,
            updated_at: nowUTCString(),
          });
        }
        db.history.unshift({
          timestamp: nowUTCString(),
          user_id: body.user_id || 1,
          po_id: lotNo,
          from_stage: fromStg,
          to_stage: "KHO_NG",
          qty: qNg,
          type: "NG",
        });
      }

      saveDB(db);
      return makeJsonRes({ success: true, routed_to: nextStg });
    }

    // Line Kiểm tra (line của công đoạn KIEM_TRA) giữ kho NG chung
    const kensaLine = () => {
      const hub = db.stages.find((x) => x.id.toUpperCase() === "KIEM_TRA");
      return hub ? String(hub.line_id).toUpperCase() : "KENSA";
    };
    const meNow = () =>
      db.users.find(
        (x) => x.id === (Number(String(authHeader).replace("Bearer mock-token-", "")) || 0),
      );

    if (path === "/api/ng/list" && method === "GET") {
      const mockV = mockDataVersion(db);
      if (u.searchParams.get("v") === mockV) return makeJsonRes({ unchanged: true, v: mockV });
      let list = db.inventory
        .filter((i) => {
          const st = i.stage_id.toUpperCase();
          return (st.endsWith("_NG") || st.endsWith("_NGK")) && st !== "SCRAP_NG" && i.quantity > 0;
        })
        .map((i) => {
          const st = i.stage_id.toUpperCase();
          const base = st.replace(/_NGK?$/, "");
          const stg = db.stages.find((x) => x.id.toUpperCase() === base);
          return {
            lot_number: i.lot_number,
            product_code: i.product_id,
            stage_id: base,
            line_id: stg ? String(stg.line_id).toUpperCase() : "",
            location: st.endsWith("_NGK") ? "KHO" : "LINE",
            ng_qty: i.quantity,
          };
        });
      const me = meNow();
      if (me && me.role === "LEADER" && String(me.line_id).toUpperCase() !== kensaLine()) {
        list = list.filter((x) => x.location === "LINE" && x.line_id === String(me.line_id).toUpperCase());
      }
      return makeJsonRes({ data: list, kensa_line: kensaLine(), v: mockV });
    }

    if (path === "/api/ng/transfer" && method === "POST") {
      const lotNo = body.lot_number;
      const base = String(body.stage || "").toUpperCase().replace(/_NGK?$/, "");
      const q = Number(body.qty) || 0;
      const me = meNow();
      if (me && me.role === "LEADER") {
        const stg = db.stages.find((x) => x.id.toUpperCase() === base);
        if (!stg || String(stg.line_id).toUpperCase() !== String(me.line_id).toUpperCase()) {
          return makeJsonRes({ error: "Công đoạn này không thuộc line của bạn! (Mock)" }, 403);
        }
      }
      const src = db.inventory.find((i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === `${base}_NG`);
      if (!src || q <= 0 || src.quantity < q) {
        return makeJsonRes({ error: "Số NG chuyển vượt quá NG đang giữ tại line! (Mock)" }, 400);
      }
      src.quantity -= q;
      let dst = db.inventory.find((i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === `${base}_NGK`);
      if (dst) dst.quantity += q;
      else db.inventory.push({ product_id: src.product_id, lot_number: lotNo, stage_id: `${base}_NGK`, quantity: q, updated_at: nowUTCString() });
      db.history.unshift({
        timestamp: nowUTCString(),
        user_id: me ? me.id : 1,
        po_id: lotNo,
        from_stage: `${base}_NG`,
        to_stage: `${base}_NGK`,
        qty: q,
        type: "NG_TRANSFER",
      });
      saveDB(db);
      return makeJsonRes({ success: true });
    }

    if (path === "/api/ng/resolve" && method === "POST") {
      const lotNo = body.lot_number;
      const me = meNow();
      if (!me || me.role !== "LEADER" || String(me.line_id).toUpperCase() !== kensaLine()) {
        return makeJsonRes({ error: "Chỉ Leader line Kiểm tra được xử lý hàng NG! (Mock)" }, 403);
      }
      const rawStg = String(body.current_stage || "")
        .toUpperCase()
        .replace(/_NGK?$/, "");
      const q = Number(body.qty) || 0;
      const ngItem =
        db.inventory.find(
          (i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === `${rawStg}_NGK` && i.quantity > 0,
        ) ||
        db.inventory.find(
          (i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === `${rawStg}_NG` && i.quantity > 0,
        );
      const ngStg = ngItem ? ngItem.stage_id.toUpperCase() : `${rawStg}_NG`;
      if (!ngItem || ngItem.quantity < q) {
        return makeJsonRes(
          { error: "Số lượng xử lý vượt quá số NG tại trạm!" },
          400,
        );
      }
      ngItem.quantity -= q;

      if (body.action === "REWORK") {
        const retStg = String(body.return_stage).toUpperCase();
        let target = db.inventory.find(
          (i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === retStg,
        );
        if (target) {
          target.quantity += q;
          target.updated_at = nowUTCString();
        } else {
          db.inventory.push({
            product_id: ngItem.product_id,
            lot_number: lotNo,
            stage_id: retStg,
            quantity: q,
            updated_at: nowUTCString(),
          });
        }
        db.history.unshift({
          timestamp: nowUTCString(),
          user_id: body.user_id || 1,
          po_id: lotNo,
          from_stage: ngStg,
          to_stage: retStg,
          qty: q,
          type: "REWORK",
        });
      } else {
        let scrap = db.inventory.find(
          (i) =>
            i.lot_number === lotNo && i.stage_id.toUpperCase() === "SCRAP_NG",
        );
        if (scrap) {
          scrap.quantity += q;
        } else {
          db.inventory.push({
            product_id: ngItem.product_id,
            lot_number: lotNo,
            stage_id: "SCRAP_NG",
            quantity: q,
            updated_at: nowUTCString(),
          });
        }
        db.history.unshift({
          timestamp: nowUTCString(),
          user_id: body.user_id || 1,
          po_id: lotNo,
          from_stage: ngStg,
          to_stage: "SCRAP_NG",
          qty: q,
          type: "SCRAP",
        });
      }
      saveDB(db);
      return makeJsonRes({ success: true });
    }

    // ===== Giao hàng cho khách (Leader ASSY) =====
    if (!db.customers) db.customers = [];
    if (!db.shipments) db.shipments = [];
    const shipAllowed = () => {
      const me = meNow();
      return !me || me.role === "ADMIN" || String(me.line_id).toUpperCase() === "ASSY";
    };
    if (["/api/customers", "/api/finished", "/api/shipments", "/api/ship"].includes(path) && !shipAllowed()) {
      return makeJsonRes({ error: "Bạn không có quyền thực hiện thao tác này! (Mock)" }, 403);
    }
    if (path === "/api/customers" && method === "GET") {
      const list = [...db.customers].sort((a, b) => a.customer_name.localeCompare(b.customer_name, "vi"));
      return makeJsonRes({ data: list });
    }
    if (path === "/api/finished" && method === "GET") {
      const byLot = {};
      db.inventory
        .filter((i) => i.stage_id.toUpperCase() === "THANH_PHAM" && i.quantity > 0)
        .forEach((i) => {
          const ord = db.orders.find((o) => o.po_number === i.lot_number);
          byLot[i.lot_number] = byLot[i.lot_number] || { lot_number: i.lot_number, product_code: i.product_id, qty: 0, production_date: ord ? ord.month : "" };
          byLot[i.lot_number].qty += i.quantity;
        });
      const list = Object.values(byLot)
        .sort((a, b) => a.lot_number.localeCompare(b.lot_number, "vi", { numeric: true }));
      return makeJsonRes({ data: list });
    }
    if (path === "/api/shipments" && method === "GET") {
      const list = db.shipments.slice(0, 100).map((x) => {
        const c = db.customers.find((cc) => cc.id === x.customer_id);
        const inv0 = db.inventory.find((i) => i.lot_number === x.lot_number);
        return { ...x, customer_name: c ? c.customer_name : "", product_code: inv0 ? inv0.product_id : "" };
      });
      return makeJsonRes({ data: list });
    }
    if (path === "/api/ship" && method === "POST") {
      const lotNo = String(body.lot_number || "");
      const name = String(body.customer_name || "").trim().replace(/\s+/g, " ");
      const q = Number(body.qty) || 0;
      const src = db.inventory.find((i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === "THANH_PHAM");
      if (!lotNo || !name || q <= 0) return makeJsonRes({ error: "Thiếu LOT, khách hàng hoặc số lượng! (Mock)" }, 400);
      if (!src || src.quantity < q) {
        return makeJsonRes({ error: `Số lượng giao vượt quá hàng OK trong kho (${src ? src.quantity : 0})! (Mock)` }, 400);
      }
      let cust = db.customers.find((c) => c.customer_name.toUpperCase() === name.toUpperCase());
      if (!cust) {
        cust = { id: db.customers.length + 1, customer_name: name };
        db.customers.push(cust);
      }
      src.quantity -= q;
      let dst = db.inventory.find((i) => i.lot_number === lotNo && i.stage_id.toUpperCase() === "DA_GIAO");
      if (dst) dst.quantity += q;
      else db.inventory.push({ product_id: src.product_id, lot_number: lotNo, stage_id: "DA_GIAO", quantity: q, updated_at: nowUTCString() });
      const me = meNow();
      db.shipments.unshift({
        id: db.shipments.length + 1,
        lot_number: lotNo,
        customer_id: cust.id,
        qty: q,
        ship_date: body.ship_date || "",
        note: body.note || "",
        created_at: nowUTCString(),
      });
      db.history.unshift({
        timestamp: nowUTCString(),
        user_id: me ? me.id : 1,
        po_id: lotNo,
        from_stage: "THANH_PHAM",
        to_stage: "DA_GIAO",
        qty: q,
        type: "SHIP",
        note: `Giao khách: ${cust.customer_name}`,
      });
      saveDB(db);
      return makeJsonRes({ success: true, customer: cust.customer_name });
    }

    if (path === "/api/history" && method === "GET") {
      // Lọc giống worker: ngày theo giờ VN, công đoạn, loại, từ khóa, line, con trỏ "Tải thêm", trần limit
      const sp = u.searchParams;
      const meId = Number(String(authHeader).replace("Bearer mock-token-", "")) || 0;
      const me = db.users.find((x) => x.id === meId);
      const histLine = me && me.role === "LEADER"
        ? String(me.line_id).toUpperCase()
        : String(sp.get("line") || "").toUpperCase();
      const lineStages = histLine
        ? db.stages.filter((s) => String(s.line_id).toUpperCase() === histLine).map((s) => s.id.toUpperCase())
        : [];
      const hubLine = (db.stages.find((x) => x.id.toUpperCase() === "KIEM_TRA") || {}).line_id || "KENSA";
      const vnDate = (ts) =>
        new Date(new Date(String(ts).replace(" ", "T") + "Z").getTime() + 7 * 3600000).toISOString().slice(0, 10);
      const from = sp.get("from") || "";
      const to = sp.get("to") || "";
      const stage = String(sp.get("stage") || "").toUpperCase();
      const type = String(sp.get("type") || "").toUpperCase();
      const q = String(sp.get("q") || "").toUpperCase();
      const limit = Math.min(1000, Math.max(1, parseInt(sp.get("limit")) || 500));
      const before = sp.get("before") || "";
      const cut = before.lastIndexOf("|");
      const bTs = cut > 0 ? before.slice(0, cut) : "";
      const bId = cut > 0 ? Number(before.slice(cut + 1)) || 0 : 0;

      const enriched = db.history
        .map((h, idx) => {
          const uObj = db.users.find((x) => x.id === h.user_id);
          const ord = db.orders.find((o) => o.po_number === h.po_id);
          return {
            ...h,
            id: h.id || db.history.length - idx,
            username: uObj ? uObj.username : "ADMIN",
            full_name: uObj ? uObj.full_name : "Quản trị viên",
            product_code: h.type === "RENAME" ? h.to_stage : ord ? ord.product_id : "ASW-40",
          };
        })
        .filter((h) => {
          if (lineStages.length) {
            const base = String(h.from_stage || "").toUpperCase().replace(/_NGK?$/, "");
            const ok =
              lineStages.includes(base) ||
              (histLine === "ASSY" && h.type === "SHIP") ||
              (histLine === String(hubLine).toUpperCase() && ["NG", "NG_TRANSFER", "REWORK", "SCRAP"].includes(h.type));
            if (!ok) return false;
          }
          if (from && vnDate(h.timestamp) < from) return false;
          if (to && vnDate(h.timestamp) > to) return false;
          if (stage && String(h.from_stage).toUpperCase() !== stage && String(h.to_stage).toUpperCase() !== stage) return false;
          if (type === "PASS" && h.type !== "PASS") return false;
          if (type === "NG" && !["NG", "NG_TRANSFER", "REWORK", "SCRAP"].includes(h.type)) return false;
          if (q) {
            const hay = [h.po_id, h.product_code, ["RENAME", "RENAME_LOT", "RENAME_STAGE"].includes(h.type) ? h.from_stage : "", h.type === "RENAME_STAGE" ? h.to_stage : ""].map((x) => String(x || "").toUpperCase());
            if (!hay.some((x) => x.includes(q))) return false;
          }
          if (bTs && !(h.timestamp < bTs || (h.timestamp === bTs && h.id < bId))) return false;
          return true;
        })
        .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)) || b.id - a.id);
      return makeJsonRes({ data: enriched.slice(0, limit), has_more: enriched.length > limit });
    }

    return originalFetch(input, init);
  };

  window.addEventListener("DOMContentLoaded", () => {
    const banner = document.createElement("div");
    banner.style.cssText =
      "background:#fef08a; color:#713f12; border-bottom:2px solid #eab308; padding:6px 14px; font-size:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; z-index:9999; position:relative;";
    banner.innerHTML = `
      <div>
        <strong>🧪 CHẾ ĐỘ TEST (MOCK DATA):</strong> Không ảnh hưởng dữ liệu D1 thật.
        <span style="margin-left:6px;">Chuyển nhanh tài khoản:</span>
        <span id="mock-quick-login"></span>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" onclick="mockResetData()" style="padding:3px 8px; border-radius:4px; border:1px solid #b45309; background:#fef3c7; color:#92400e; cursor:pointer; font-weight:600;">🔄 Khôi phục dữ liệu mẫu</button>
        <button type="button" onclick="mockExit()" style="padding:3px 8px; border-radius:4px; border:1px solid #991b1b; background:#fee2e2; color:#991b1b; cursor:pointer; font-weight:600;">✖ Thoát Mock (Về D1 thật)</button>
      </div>
    `;
    document.body.insertBefore(banner, document.body.firstChild);

    // Nút đăng nhập nhanh: tạo từ danh sách user (Admin + mọi Leader)
    const box = banner.querySelector("#mock-quick-login");
    let current = null;
    try { current = JSON.parse(localStorage.getItem("ems_user") || "null"); } catch (e) {}
    loadDB().users.forEach((u) => {
      const b = document.createElement("button");
      b.type = "button";
      const isMe = current && current.username === u.username;
      b.textContent = u.role === "ADMIN" ? `Admin (${u.username})` : `Leader ${u.line_id === "BARRY" ? "BARI" : u.line_id}`;
      b.title = `${u.full_name} - ${u.username} / ${u.password_hash}`;
      b.style.cssText =
        "padding:2px 7px; margin:1px 2px; border-radius:4px; border:1px solid #ca8a04; cursor:pointer;" +
        (isMe ? "background:#ca8a04; color:#fff; font-weight:bold;" : "background:#fff;") +
        (u.role === "ADMIN" ? "font-weight:bold;" : "");
      b.addEventListener("click", () => window.mockQuickLogin(u.username));
      box.appendChild(b);
    });
  });

  window.mockQuickLogin = function (username) {
    const db = loadDB();
    const u = db.users.find((x) => x.username === username);
    if (!u) return;
    const { password_hash, ...safeUser } = u;
    localStorage.setItem(
      "ems_user",
      JSON.stringify({ ...safeUser, token: "mock-token-" + u.id, must_change_password: false }),
    );
    window.location.reload();
  };

  window.mockResetData = function () {
    if (!confirm("Khôi phục lại toàn bộ dữ liệu mẫu ban đầu của chế độ Mock?"))
      return;
    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(INITIAL_MOCK_DB));
    window.location.reload();
  };

  window.mockExit = function () {
    sessionStorage.removeItem("ems_mock_mode");
    localStorage.removeItem("ems_user");
    window.location.href = window.location.pathname;
  };
})();
