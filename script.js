const API_BASE_URL = "https://api-ems-bic.quangtriet430.workers.dev";

let currentUser = null;
let globalStages = [];
let currentMatrixData = null;
let filteredMatrixRows = [];
let leaderPOsCache = [];
let productsCache = [];
let historyLogCache = [];
let adminPollingInterval = null;
let leaderPollingInterval = null;
let tempUserForPassChange = null;
let pendingOldPassword = "";

// Escape ký tự đặc biệt trước khi chèn dữ liệu động vào HTML (chống XSS).
// Dùng được cả trong nội dung thẻ lẫn trong giá trị thuộc tính "...".
function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Thông báo nổi (toast) thay cho alert(): không chặn thao tác, tự tắt sau vài giây, bấm để tắt ngay.
// Loại thông báo được đoán từ nội dung: thành công (xanh), lỗi (đỏ), còn lại là nhắc nhở (vàng).
function notify(message) {
  const text = String(message ?? "");
  let type = "warn";
  if (/thành công|^Đã |hoàn tất|hoàn thành/i.test(text)) type = "success";
  else if (
    /lỗi|thất bại|không thể|không được|không đủ|sai|vượt|hết hạn|từ chối|không có quyền/i.test(
      text,
    )
  )
    type = "error";

  let box = document.getElementById("toast-container");
  if (!box) {
    box = document.createElement("div");
    box.id = "toast-container";
    box.setAttribute("aria-live", "polite");
    document.body.appendChild(box);
  }
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  toast.textContent = text;
  const close = () => toast.remove();
  toast.addEventListener("click", close);
  box.appendChild(toast);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(close, type === "error" ? 7000 : 4000);
}

// Hộp xác nhận thay cho confirm(): trả về Promise<true|false>. Bấm Esc hoặc ra ngoài = Hủy.
// Dùng: if (!(await confirmDialog("Nội dung...", { okText: "Xóa", danger: true }))) return;
let confirmDialogOpen = false;
function confirmDialog(
  message,
  { okText = "Xác nhận", cancelText = "Hủy", danger = false } = {},
) {
  // Đang có hộp xác nhận mở (bấm nút 2 lần liền): lần bấm sau coi như Hủy,
  // tránh 2 hộp chồng nhau rồi bấm đồng ý cả 2 (chuyển LOT 2 lần)
  if (confirmDialogOpen) return Promise.resolve(false);
  confirmDialogOpen = true;
  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    const box = document.createElement("div");
    box.className = "confirm-box";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    const text = document.createElement("div");
    text.className = "confirm-text";
    text.id = "confirm-text-" + Date.now();
    text.textContent = String(message ?? "");
    box.setAttribute("aria-describedby", text.id);
    const actions = document.createElement("div");
    actions.className = "confirm-actions";
    const btnCancel = document.createElement("button");
    btnCancel.type = "button";
    btnCancel.className = "btn btn-secondary";
    btnCancel.textContent = cancelText;
    const btnOk = document.createElement("button");
    btnOk.type = "button";
    btnOk.className = "btn " + (danger ? "btn-danger-solid" : "btn-primary");
    btnOk.textContent = okText;
    actions.append(btnCancel, btnOk);
    box.append(text, actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const finish = (result) => {
      confirmDialogOpen = false;
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      if (previouslyFocused && previouslyFocused.focus)
        previouslyFocused.focus();
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      } else if (e.key === "Tab") {
        // giữ focus trong hộp thoại
        e.preventDefault();
        (document.activeElement === btnOk ? btnCancel : btnOk).focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    btnCancel.addEventListener("click", () => finish(false));
    btnOk.addEventListener("click", () => finish(true));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) finish(false);
    });
    (danger ? btnCancel : btnOk).focus();
  });
}

// Hộp nhập liệu nhỏ: trả về {name: value} hoặc null nếu Hủy.
// fields: [{ name, label, type, value, disabled, min }]
function formDialog(
  title,
  fields,
  { okText = "Lưu", cancelText = "Hủy" } = {},
) {
  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    const box = document.createElement("form");
    box.className = "confirm-box";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const h = document.createElement("div");
    h.className = "confirm-text";
    h.style.fontWeight = "700";
    h.textContent = title;
    box.appendChild(h);
    const inputs = {};
    fields.forEach((f) => {
      const g = document.createElement("div");
      g.className = "input-group";
      const lb = document.createElement("label");
      lb.textContent = f.label;
      const inp = document.createElement("input");
      inp.type = f.type || "text";
      inp.value = f.value ?? "";
      if (f.min != null) inp.min = f.min;
      if (f.disabled) inp.disabled = true;
      lb.htmlFor = inp.id = "fd-" + f.name;
      g.append(lb, inp);
      box.appendChild(g);
      inputs[f.name] = inp;
    });
    const actions = document.createElement("div");
    actions.className = "confirm-actions";
    const btnCancel = document.createElement("button");
    btnCancel.type = "button";
    btnCancel.className = "btn btn-secondary";
    btnCancel.textContent = cancelText;
    const btnOk = document.createElement("button");
    btnOk.type = "submit";
    btnOk.className = "btn btn-primary";
    btnOk.textContent = okText;
    actions.append(btnCancel, btnOk);
    box.appendChild(actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const finish = (result) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      if (previouslyFocused && previouslyFocused.focus)
        previouslyFocused.focus();
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    btnCancel.addEventListener("click", () => finish(null));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) finish(null);
    });
    box.addEventListener("submit", (e) => {
      e.preventDefault();
      const out = {};
      Object.entries(inputs).forEach(([k, el]) => (out[k] = el.value));
      finish(out);
    });
    const first = Object.values(inputs).find((el) => !el.disabled);
    (first || btnOk).focus();
  });
}

// Gọi API có kèm token đăng nhập. Hết hạn (401) thì tự đăng xuất.
async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (currentUser && currentUser.token) {
    headers.Authorization = `Bearer ${currentUser.token}`;
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && currentUser) {
    notify("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại!");
    window.logout();
  }
  return res;
}
let lastPendingDataString = "";
// Admin đang xem màn hình Leader của line nào (null = không xem). Chế độ chỉ xem.
let adminViewLine = null;
function effectiveLine() {
  return adminViewLine || (currentUser && currentUser.line_id) || "";
}

// Xóa toàn bộ bộ nhớ đệm tạm (localStorage cache cũ) để luôn lấy dữ liệu chuẩn 100% từ D1
[
  "ems_edited_products",
  "ems_deleted_products",
  "ems_custom_stages",
  "ems_deleted_stages",
].forEach((k) => localStorage.removeItem(k));

// Danh sách công đoạn mặc định chuẩn của xưởng (chỉ dùng làm fallback khi mất mạng)
const DEFAULT_FACTORY_STAGES = [
  { id: "CAT", stage_name: "Cắt", line_id: "CUTTING" },
  { id: "NHIET_LUYEN", stage_name: "Nhiệt luyện", line_id: "CUTTING" },
  { id: "DO_CUNG", stage_name: "Đo độ cứng", line_id: "CUTTING" },
  { id: "NC1", stage_name: "NC1", line_id: "NC" },
  { id: "NC2", stage_name: "NC2", line_id: "NC" },
  { id: "NC3", stage_name: "NC3", line_id: "NC" },
  { id: "MNC1", stage_name: "MNC1", line_id: "MNC" },
  { id: "MNC2", stage_name: "MNC2", line_id: "MNC" },
  { id: "MNC3", stage_name: "MNC3", line_id: "MNC" },
  { id: "GS", stage_name: "GS", line_id: "GS_GV" },
  { id: "GV", stage_name: "GV", line_id: "GS_GV" },
  { id: "GP", stage_name: "GP", line_id: "GP_GE_GI" },
  { id: "GE", stage_name: "GE", line_id: "GP_GE_GI" },
  { id: "GI", stage_name: "GI", line_id: "GP_GE_GI" },
  { id: "BARRY", stage_name: "Bavia (Bari)", line_id: "BARRY" },
  { id: "XUAT_GCN", stage_name: "Đi GCN", line_id: "ASSY" },
  { id: "NHAN_GCN", stage_name: "Nhận GCN", line_id: "ASSY" },
  { id: "LAP_RAP", stage_name: "Lắp ráp", line_id: "ASSY" },
  { id: "KIEM_TRA", stage_name: "Kiểm tra", line_id: "KENSA" },
  { id: "DONG_THUNG", stage_name: "Đóng thùng", line_id: "ASSY" },
];

const LINE_COLORS = {
  CUTTING: "#ffebee",
  NC: "#e3f2fd",
  MNC: "#e8f5e9",
  GS_GV: "#fff3e0",
  GP_GE_GI: "#f3e5f5",
  BARRY: "#e0f2f1",
  ASSY: "#fffde7",
  KENSA: "#eceff1",
};

// ==========================================
// 1. KHỞI TẠO, ĐĂNG NHẬP & ĐIỀU HƯỚNG
// ==========================================
// Ghi nhớ mã NV đăng nhập lần trước (không lưu mật khẩu)
const LAST_USERNAME_KEY = "ems_last_username";
function fillLastUsername() {
  try {
    const last = localStorage.getItem(LAST_USERNAME_KEY);
    const input = document.getElementById("username");
    if (last && input && !input.value) {
      input.value = last;
      document.getElementById("password")?.focus();
    }
  } catch (e) {}
}

window.addEventListener("DOMContentLoaded", () => {
  setDefaultDates();
  fillLastUsername();
  const savedUser = localStorage.getItem("ems_user");
  if (savedUser) {
    try {
      currentUser = JSON.parse(savedUser);
      if (!currentUser || !currentUser.token) {
        // Phiên cũ (trước khi có token) -> bắt đăng nhập lại
        currentUser = null;
        localStorage.removeItem("ems_user");
      } else {
        navigateToRoleScreen();
      }
    } catch (e) {
      localStorage.removeItem("ems_user");
    }
  }
});

document
  .getElementById("login-form")
  .addEventListener("submit", async function (e) {
    e.preventDefault();
    const usernameInput = document
      .getElementById("username")
      .value.toUpperCase()
      .trim();
    const passwordInput = document.getElementById("password").value;
    const errorMsg = document.getElementById("login-error");

    try {
      errorMsg.classList.add("hidden");
      const response = await fetch(`${API_BASE_URL}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: usernameInput,
          password: passwordInput,
          remember: !!document.getElementById("remember-login")?.checked,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        errorMsg.textContent = data.error || "Sai tài khoản hoặc mật khẩu!";
        errorMsg.classList.remove("hidden");
        return;
      }

      try {
        localStorage.setItem(LAST_USERNAME_KEY, usernameInput);
      } catch (e) {}

      if (data.user.must_change_password) {
        tempUserForPassChange = data.user;
        pendingOldPassword = passwordInput; // chỉ giữ trong bộ nhớ, dùng để xác nhận khi đổi mật khẩu
        document.getElementById("change-pass-modal").classList.remove("hidden");
        return;
      }

      currentUser = data.user;
      localStorage.setItem("ems_user", JSON.stringify(currentUser));
      navigateToRoleScreen();
    } catch (error) {
      errorMsg.textContent = "Không thể kết nối đến máy chủ API.";
      errorMsg.classList.remove("hidden");
    }
  });

window.submitNewPassword = async function () {
  const newPass = document.getElementById("new-password").value;
  const confirmPass = document.getElementById("new-password-confirm").value;
  if (newPass.length < 4) return notify("Mật khẩu phải từ 4 ký tự trở lên!");
  if (newPass !== confirmPass)
    return notify("Hai mật khẩu nhập vào không khớp!");
  try {
    const res = await fetch(`${API_BASE_URL}/api/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tempUserForPassChange.token}`,
      },
      body: JSON.stringify({
        old_password: pendingOldPassword,
        new_password: newPass,
        remember: !!document.getElementById("remember-login")?.checked,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      notify("Đổi mật khẩu thành công! Chào mừng bạn.");
      document.getElementById("change-pass-modal").classList.add("hidden");
      document.getElementById("new-password").value = "";
      document.getElementById("new-password-confirm").value = "";
      tempUserForPassChange.token = data.token; // token mới, đã được phép dùng API
      tempUserForPassChange.must_change_password = false;
      pendingOldPassword = "";
      currentUser = tempUserForPassChange;
      tempUserForPassChange = null;
      localStorage.setItem("ems_user", JSON.stringify(currentUser));
      navigateToRoleScreen();
    } else {
      notify(data.error || "Đã xảy ra lỗi khi lưu mật khẩu.");
    }
  } catch (e) {
    notify("Lỗi máy chủ khi đổi mật khẩu.");
  }
};

window.logout = function () {
  currentUser = null;
  // Người sau đăng nhập trên cùng máy: lần đầu luôn tải đầy đủ
  Object.keys(dataVersions).forEach((k) => delete dataVersions[k]);
  adminViewLine = null;
  closeAdminMenu();
  document.getElementById("leader-screen")?.classList.remove("admin-view");
  localStorage.removeItem("ems_user");
  if (adminPollingInterval) clearInterval(adminPollingInterval);
  if (leaderPollingInterval) clearInterval(leaderPollingInterval);
  document.getElementById("login-form").reset();
  document.querySelectorAll(".screen").forEach((s) => {
    s.classList.remove("active");
    s.classList.add("hidden");
  });
  document.getElementById("login-screen").classList.remove("hidden");
  document.getElementById("login-screen").classList.add("active");
  fillLastUsername();
};

// ===== Tự làm mới tiết kiệm (D1 gói miễn phí giới hạn 5 triệu dòng đọc/ngày) =====
// - Nhịp: admin 15 giây, leader 10 giây; màn hình ẩn (khóa máy, chuyển tab) thì không gọi API.
// - Mỗi lần gửi kèm ?v=<phiên bản dữ liệu đã có>; server thấy chưa đổi thì trả {unchanged:true} (rất rẻ).
// - Cứ 5 phút tải đầy đủ 1 lần (LOT "vừa xong 3 ngày" tự rơi ra, mã hàng/lộ trình sửa xong cũng cập nhật).
const ADMIN_POLL_MS = 15000;
const LEADER_POLL_MS = 10000;
const FULL_REFRESH_MS = 5 * 60 * 1000;
const dataVersions = {}; // khóa (loại + bộ lọc) -> { v, at: lúc tải đầy đủ gần nhất }
function versionParam(key) {
  const e = dataVersions[key];
  return e && Date.now() - e.at < FULL_REFRESH_MS
    ? `&v=${encodeURIComponent(e.v)}`
    : "";
}
function rememberVersion(key, data) {
  if (data && data.v && !data.unchanged) {
    dataVersions[key] = { v: data.v, at: Date.now() };
  }
}

function adminTick() {
  if (document.hidden) return;
  const activeTab = document.querySelector("#admin-screen .tab-content.active");
  if (activeTab && activeTab.id === "tab-matrix") fetchMatrixReport();
}

// Mở lại màn hình (mở khóa điện thoại, quay lại tab) thì cập nhật ngay
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !currentUser) return;
  const leaderOn = document
    .getElementById("leader-screen")
    ?.classList.contains("active");
  if (leaderOn) leaderTick();
  else if (currentUser.role === "ADMIN") adminTick();
});

function navigateToRoleScreen() {
  document.querySelectorAll(".screen").forEach((s) => {
    s.classList.remove("active");
    s.classList.add("hidden");
  });
  if (adminPollingInterval) clearInterval(adminPollingInterval);
  if (leaderPollingInterval) clearInterval(leaderPollingInterval);

  const displayName = currentUser.full_name || currentUser.username;

  if (currentUser.role === "ADMIN") {
    document.getElementById("admin-screen").classList.remove("hidden");
    document.getElementById("admin-screen").classList.add("active");
    document.getElementById("admin-name").textContent = displayName;

    loadNGDropdownsThorough().then(() => {
      fetchProductsList();
      fetchMatrixReport();
    });

    switchTab("admin", "tab-matrix");
    adminPollingInterval = setInterval(adminTick, ADMIN_POLL_MS);
  } else if (currentUser.role === "LEADER") {
    document.getElementById("leader-screen").classList.remove("hidden");
    document.getElementById("leader-screen").classList.add("active");
    document.getElementById("leader-name").textContent = displayName;

    loadNGDropdownsThorough().then(() => {
      fillLeaderLineLabel(currentUser.line_id);
      updateLeaderExtraTabs();
      switchTab("leader", "tab-wip");
      fetchPendingPOs();
      fetchProductsList(); // cần cho Tổng giờ ở tab Báo cáo
    });

    leaderPollingInterval = setInterval(leaderTick, LEADER_POLL_MS);
  }
}

// Tên hiển thị của mã Line (mã nội bộ giữ nguyên trong D1)
const LINE_LABELS = { BARRY: "BARI" };
function lineLabel(lineId) {
  const id = String(lineId || "");
  return LINE_LABELS[id.toUpperCase()] || id;
}
// Sửa chính tả khi hiển thị, không đổi dữ liệu trên D1 (VD "Bavia (Barry)" -> "Bavia (Bari)")
function fixDisplayName(name) {
  return String(name ?? "")
    .replace(/Barry/g, "Bari")
    .replace(/BARRY/g, "BARI");
}

function fillLeaderLineLabel(lineId) {
  const myStages = globalStages.filter((s) => s.line_id === lineId);
  document.getElementById("leader-line").textContent =
    myStages.length > 0
      ? myStages.map((s) => s.stage_name).join(", ")
      : lineLabel(lineId);
}

// Danh sách line cho ô "Xem màn hình Line" ở dashboard Admin (theo thứ tự công đoạn)
function fillLineViewSelect() {
  const sel = document.getElementById("line-view-select");
  if (!sel) return;
  const lines = [
    ...new Set(
      globalStages.map((s) => String(s.line_id || "")).filter(Boolean),
    ),
  ];
  sel.innerHTML =
    '<option value="">👁 Xem màn hình Line…</option>' +
    lines
      .map(
        (l) => `<option value="${esc(l)}">Line ${esc(lineLabel(l))}</option>`,
      )
      .join("");
}

// Admin mở màn hình Leader của một line (chỉ xem)
window.openLineView = function (lineId) {
  if (!lineId || !currentUser || currentUser.role !== "ADMIN") return;
  adminViewLine = lineId;
  if (adminPollingInterval) clearInterval(adminPollingInterval);
  if (leaderPollingInterval) clearInterval(leaderPollingInterval);

  document.getElementById("admin-screen").classList.remove("active");
  document.getElementById("admin-screen").classList.add("hidden");
  const ls = document.getElementById("leader-screen");
  ls.classList.remove("hidden");
  ls.classList.add("active", "admin-view");

  document.getElementById("leader-name").textContent =
    currentUser.full_name || currentUser.username || "Admin";
  const bannerLine = document.getElementById("admin-view-line");
  if (bannerLine) bannerLine.textContent = lineLabel(lineId);
  fillLeaderLineLabel(lineId);
  updateLeaderExtraTabs();
  setMoveMode("PASS");

  leaderPOsCache = [];
  lastPendingDataString = "";
  const poSelect = document.getElementById("po-select");
  if (poSelect)
    poSelect.innerHTML = '<option value="">-- Đang tải dữ liệu --</option>';
  switchTab("leader", "tab-wip");
  fetchPendingPOs();
  leaderPollingInterval = setInterval(leaderTick, LEADER_POLL_MS);
};

window.closeLineView = function () {
  adminViewLine = null;
  if (leaderPollingInterval) clearInterval(leaderPollingInterval);
  document.getElementById("leader-screen").classList.remove("admin-view");
  leaderPOsCache = [];
  lastPendingDataString = "";
  navigateToRoleScreen();
};

// ===== Menu Admin dạng ngăn kéo trên điện thoại =====
const PHONE_MQ =
  "(max-width: 768px), (max-height: 500px) and (pointer: coarse)";
function isPhoneLayout() {
  return window.matchMedia && window.matchMedia(PHONE_MQ).matches;
}
window.openAdminMenu = function () {
  document.querySelector("#admin-screen .sidebar")?.classList.add("open");
  document.getElementById("admin-screen")?.classList.add("menu-open");
};
window.closeAdminMenu = function () {
  document.querySelector("#admin-screen .sidebar")?.classList.remove("open");
  document.getElementById("admin-screen")?.classList.remove("menu-open");
};
(function setupAdminMenuSwipe() {
  const screen = document.getElementById("admin-screen");
  if (!screen) return;
  let startX = 0;
  let startY = 0;
  let tracking = false;
  screen.addEventListener(
    "touchstart",
    (e) => {
      if (!isPhoneLayout() || e.touches.length !== 1) return;
      const t = e.touches[0];
      const isOpen = screen.classList.contains("menu-open");
      // Mở: chỉ bắt đầu từ sát mép trái. Đóng: vuốt ở đâu cũng được khi menu đang mở.
      tracking = isOpen || t.clientX <= 24;
      startX = t.clientX;
      startY = t.clientY;
    },
    { passive: true },
  );
  screen.addEventListener(
    "touchend",
    (e) => {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return;
      if (dx > 0) openAdminMenu();
      else closeAdminMenu();
    },
    { passive: true },
  );
})();

window.switchTab = function (role, tabId, btnElement) {
  if (role === "admin") closeAdminMenu();
  const container =
    role === "admin"
      ? document.getElementById("admin-screen")
      : document.getElementById("leader-screen");
  const btnClass =
    role === "admin" ? ".sidebar .tab-btn" : ".tabs-mobile .tab-btn-mobile";
  const tabClass =
    role === "admin"
      ? ".app-body .tab-content"
      : ".content-mobile .tab-content";

  container.querySelectorAll(tabClass).forEach((tab) => {
    tab.classList.remove("active");
    tab.classList.add("hidden");
  });
  container.querySelectorAll(btnClass).forEach((btn) => {
    btn.classList.remove("active");
    if (btn.getAttribute("data-tab") === tabId) {
      btn.classList.add("active");
    }
  });

  if (btnElement) {
    btnElement.classList.add("active");
  }

  const targetTab = document.getElementById(tabId);
  if (targetTab) {
    targetTab.classList.remove("hidden");
    targetTab.classList.add("active");
  }

  if (role === "admin" && tabId === "tab-master") fetchProductsList();
  if (role === "admin" && tabId === "tab-stages") loadNGDropdownsThorough();
  if (role === "admin" && tabId === "tab-matrix") fetchMatrixReport();
  if (role === "admin" && tabId === "tab-po") {
    fetchMatrixReport();
    renderPOManageTable();
  }
  if (role === "admin" && tabId === "tab-ng") {
    loadNGDropdownsThorough();
    renderNGSummaryFromMatrix();
  }
  if (role === "admin" && tabId === "tab-history") fetchHistoryLog();
  if (role === "leader" && tabId === "tab-history-leader") fetchHistoryLog();
  if (role === "leader" && tabId === "tab-report-leader") fetchLeaderReport();
  if (role === "leader" && tabId === "tab-kho-ng") fetchKhoNg();
  if (role === "leader" && tabId === "tab-ship") fetchShipData();
  if (role === "leader" && tabId === "tab-action") fetchLeaderNgList();
};

// ==========================================
// 2. QUẢN LÝ CÔNG ĐOẠN SẢN XUẤT (TRỰC TIẾP D1)
// ==========================================
function getStageNameById(stageId) {
  if (!stageId) return "-";
  const found = globalStages.find(
    (s) => s.id.toUpperCase() === String(stageId).toUpperCase(),
  );
  if (found) return found.stage_name;
  const fallback = DEFAULT_FACTORY_STAGES.find(
    (s) => s.id.toUpperCase() === String(stageId).toUpperCase(),
  );
  return fallback ? fallback.stage_name : stageId;
}

async function loadNGDropdownsThorough() {
  try {
    const stageRes = await apiFetch(
      `${API_BASE_URL}/api/stages?t=${Date.now()}`,
      { cache: "no-store" },
    );
    const stageData = await stageRes.json();
    globalStages =
      Array.isArray(stageData.data) && stageData.data.length > 0
        ? stageData.data.map((s) => ({
            ...s,
            stage_name: fixDisplayName(s.stage_name),
          }))
        : [...DEFAULT_FACTORY_STAGES];
  } catch (e) {
    if (globalStages.length === 0) {
      globalStages = [...DEFAULT_FACTORY_STAGES];
    }
  }

  refreshAllStageSelects();
  renderStagesTable();
  fillLineViewSelect();

  try {
    const ngRes = await apiFetch(
      `${API_BASE_URL}/api/ng/list?t=${Date.now()}`,
      {
        cache: "no-store",
      },
    );
    const ngData = await ngRes.json();
    const poSelect = document.getElementById("ng-po-select");
    if (poSelect) {
      let poOpts = '<option value="">-- Chọn Lô / PO có NG --</option>';
      if (ngData.data && ngData.data.length > 0) {
        ngData.data.forEach((po) => {
          const stName = po.stage_id
            ? ` tại ${getStageNameById(po.stage_id)}`
            : "";
          poOpts += `<option value="${esc(po.lot_number)}" data-stage="${esc(po.stage_id || "")}" data-qty="${esc(po.ng_qty || "")}">${esc(po.lot_number)} [${esc(po.product_code)}] - Lỗi: ${esc(po.ng_qty)}${esc(stName)}</option>`;
        });
      } else if (currentMatrixData && currentMatrixData.rows) {
        const ngRows = currentMatrixData.rows.filter((r) => r.total_ng > 0);
        if (ngRows.length > 0) {
          ngRows.forEach((r) => {
            poOpts += `<option value="${esc(r.po_number)}">${esc(r.po_number)} [${esc(r.product_code)}] - Tổng NG: ${esc(r.total_ng)}</option>`;
          });
        } else {
          poOpts = '<option value="">-- Hiện không có hàng NG nào --</option>';
        }
      } else {
        poOpts = '<option value="">-- Hiện không có hàng NG nào --</option>';
      }
      poSelect.innerHTML = poOpts;
    }
  } catch (e) {
    console.error("Lỗi nạp danh sách NG:", e);
  }
}

function refreshAllStageSelects() {
  let stageOpts = '<option value="">-- Chọn công đoạn --</option>';
  globalStages.forEach((col) => {
    stageOpts += `<option value="${esc(col.id)}">${esc(col.stage_name)} (${esc(col.id)})</option>`;
  });

  if (document.getElementById("ng-current-stage"))
    document.getElementById("ng-current-stage").innerHTML = stageOpts;
  if (document.getElementById("ng-return-stage"))
    document.getElementById("ng-return-stage").innerHTML = stageOpts;

  document.querySelectorAll(".routing-stage-select").forEach((sel) => {
    const currentVal = sel.value;
    sel.innerHTML = stageOpts;
    sel.value = currentVal;
  });

  if (document.getElementById("stage-count")) {
    document.getElementById("stage-count").textContent = globalStages.length;
  }
}

function renderStagesTable() {
  const container = document.getElementById("stage-list-container");
  if (!container) return;

  if (document.getElementById("stage-count")) {
    document.getElementById("stage-count").textContent = globalStages.length;
  }

  if (globalStages.length === 0) {
    container.innerHTML = `<p style="padding:14px; text-align:center;">Chưa có công đoạn nào.</p>`;
    return;
  }

  let html = `<table class="matrix-table">
    <thead>
      <tr>
        <th style="width:50px;">STT</th>
        <th>Mã Công Đoạn</th>
        <th>Tên Hiển Thị</th>
        <th>Line Quản Lý (Leader Điều Phối)</th>
        <th style="width:175px;">Thao Tác</th>
      </tr>
    </thead>
    <tbody>`;

  globalStages.forEach((stg, idx) => {
    const bg = LINE_COLORS[stg.line_id] || "#f8fafc";
    html += `<tr>
      <td>${idx + 1}</td>
      <td style="font-weight:bold; color:var(--navy);">${esc(lineLabel(stg.id))}</td>
      <td style="text-align:left; font-weight:600;">${esc(stg.stage_name)}</td>
      <td><span style="background:${bg}; padding:3px 10px; border-radius:4px; border:1px solid #cbd5e0; font-weight:600;">Line: ${esc(lineLabel(stg.line_id) || "-")}</span></td>
      <td>
        <div class="action-btn-group">
          <button type="button" class="btn-icon" title="Lên" onclick="moveStageOrder(${idx}, -1)" ${idx === 0 ? "disabled" : ""}>▲</button>
          <button type="button" class="btn-icon" title="Xuống" onclick="moveStageOrder(${idx}, 1)" ${idx === globalStages.length - 1 ? "disabled" : ""}>▼</button>
          <button type="button" class="btn-icon btn-icon-edit" data-stage-id="${esc(stg.id)}" onclick="startEditStage(this.dataset.stageId)">Sửa</button>
          <button type="button" class="btn-icon btn-icon-del" data-stage-id="${esc(stg.id)}" onclick="deleteStage(this.dataset.stageId)">Xóa</button>
        </div>
      </td>
    </tr>`;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
}

window.moveStageOrder = async function (index, direction) {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= globalStages.length) return;
  const temp = globalStages[index];
  globalStages[index] = globalStages[targetIndex];
  globalStages[targetIndex] = temp;
  refreshAllStageSelects();
  renderStagesTable();
  renderMasterTable(productsCache);
  if (currentMatrixData) {
    currentMatrixData.columns = [...globalStages];
    filterMatrix();
  }

  await saveStageOrder();
};

// Lưu thứ tự hiện tại của globalStages lên D1.
async function saveStageOrder() {
  try {
    await apiFetch(`${API_BASE_URL}/api/stages/reorder`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ordered_ids: globalStages.map((s) => s.id),
      }),
    });
  } catch (e) {
    console.error("Lỗi lưu thứ tự công đoạn:", e);
  }
}

// Đưa công đoạn về ngay sau công đoạn cuối cùng cùng Line (để chung khối màu ở bảng theo dõi).
async function placeStageInLineGroup(stageId) {
  const idx = globalStages.findIndex(
    (s) => s.id.toUpperCase() === String(stageId).toUpperCase(),
  );
  if (idx === -1) return;
  const stg = globalStages[idx];
  const rest = globalStages.filter((_, i) => i !== idx);
  let lastSameLine = -1;
  rest.forEach((s, i) => {
    if (String(s.line_id).toUpperCase() === String(stg.line_id).toUpperCase()) {
      lastSameLine = i;
    }
  });
  if (lastSameLine === -1) return; // line mới, giữ nguyên vị trí
  const newIdx = lastSameLine + 1;
  // Đã nằm trong khối line rồi thì không đổi
  const prev = globalStages[idx - 1];
  const next = globalStages[idx + 1];
  const sameLine = (s) =>
    s && String(s.line_id).toUpperCase() === String(stg.line_id).toUpperCase();
  if (sameLine(prev) || sameLine(next)) return;
  rest.splice(newIdx, 0, stg);
  globalStages.length = 0;
  globalStages.push(...rest);
  refreshAllStageSelects();
  renderStagesTable();
  await saveStageOrder();
}

// Mã công đoạn hệ thống (code dựa vào): không cho đổi mã, giống worker
const SYSTEM_STAGE_IDS = [
  "KHO", "XUAT_GCN", "NHAN_GCN", "KIEM_TRA", "THANH_PHAM", "DA_GIAO", "SCRAP_NG", "NG", "DELETED",
];

window.startEditStage = function (stageId) {
  const stg = globalStages.find((s) => s.id === stageId);
  if (!stg) return;
  document.getElementById("stg-edit-mode").value = "edit";
  document.getElementById("stg-original-id").value = stg.id;
  const idInput = document.getElementById("stg-id");
  idInput.value = stg.id;
  // Mã thường: cho sửa (đổi luôn tồn, lịch sử, lộ trình). Mã hệ thống: khóa.
  const isSystem = SYSTEM_STAGE_IDS.includes(String(stg.id).toUpperCase());
  idInput.readOnly = isSystem;
  idInput.style.backgroundColor = isSystem ? "#edf2f7" : "#fff";
  idInput.title = isSystem
    ? "Mã hệ thống, không đổi được (chỉ đổi Tên / Line)"
    : "Có thể đổi mã: tồn kho, lịch sử và lộ trình mã hàng sẽ đổi theo";
  document.getElementById("stg-name").value = stg.stage_name;
  document.getElementById("stg-line").value = stg.line_id || "";
  document.getElementById("stage-form-title").textContent =
    `Sửa Công Đoạn: ${stg.id}`;
  document.getElementById("btn-save-stage").textContent = "Cập Nhật Công Đoạn";
  document.getElementById("btn-cancel-stage-edit").classList.remove("hidden");
  document.getElementById("stage-edit-badge").classList.remove("hidden");
};

window.resetStageForm = function () {
  const form = document.getElementById("form-stage-manager");
  if (form) form.reset();
  document.getElementById("stg-edit-mode").value = "create";
  document.getElementById("stg-original-id").value = "";
  const idInput = document.getElementById("stg-id");
  if (idInput) {
    idInput.readOnly = false;
    idInput.style.backgroundColor = "#fff";
  }
  document.getElementById("stage-form-title").textContent =
    "Thêm / Sửa Công Đoạn";
  document.getElementById("btn-save-stage").textContent = "+ Lưu Công Đoạn";
  document.getElementById("btn-cancel-stage-edit").classList.add("hidden");
  document.getElementById("stage-edit-badge").classList.add("hidden");
};

window.deleteStage = async function (stageId) {
  const stg = globalStages.find((s) => s.id === stageId);
  if (!stg) return;

  const usedInProducts = productsCache.filter((p) => {
    try {
      const map = JSON.parse(p.routing_map || "[]");
      return map.some((step) => step.stage_id === stageId);
    } catch (e) {
      return false;
    }
  });

  let warnMsg = `Bạn có chắc chắn muốn XÓA công đoạn "${stg.stage_name} (${stg.id})" không?`;
  if (usedInProducts.length > 0) {
    warnMsg =
      `CẢNH BÁO: Công đoạn "${stg.stage_name} (${stg.id})" đang có trong lộ trình của ${usedInProducts.length} mã hàng (${usedInProducts.map((p) => p.product_code).join(", ")}).\n\n` +
      `Bạn vẫn muốn xóa công đoạn này khỏi danh mục?`;
  }
  if (!(await confirmDialog(warnMsg, { okText: "Xóa", danger: true }))) return;

  try {
    const res = await apiFetch(
      `${API_BASE_URL}/api/stages/${encodeURIComponent(stageId)}`,
      {
        method: "DELETE",
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return notify("Không thể xóa: " + (data.error || "Lỗi từ máy chủ D1"));
    }
    await loadNGDropdownsThorough();
    if (currentMatrixData) {
      currentMatrixData.columns = [...globalStages];
      filterMatrix();
    }
    notify(`Đã xóa công đoạn ${stg.stage_name} (${stg.id}) trên D1.`);
  } catch (e) {
    notify("Lỗi kết nối API khi xóa công đoạn!");
  }
};

const formStageManager = document.getElementById("form-stage-manager");
if (formStageManager) {
  formStageManager.addEventListener("submit", async function (e) {
    e.preventDefault();
    const mode = document.getElementById("stg-edit-mode").value;
    const stgId = document
      .getElementById("stg-id")
      .value.trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    const stgName = document.getElementById("stg-name").value.trim();
    const stgLine = document
      .getElementById("stg-line")
      .value.trim()
      .toUpperCase();

    if (!stgId || !stgName || !stgLine) {
      return notify("Vui lòng nhập đầy đủ Mã, Tên công đoạn và Line quản lý!");
    }
    // Sửa mà mã khác mã gốc = đổi mã công đoạn
    const originalId = String(
      document.getElementById("stg-original-id").value || "",
    ).toUpperCase();
    const renaming = mode !== "create" && originalId && stgId !== originalId;
    const oldStage = globalStages.find(
      (s) => s.id.toUpperCase() === (renaming ? originalId : stgId),
    );
    const oldLine = oldStage
      ? String(oldStage.line_id || "").toUpperCase()
      : "";
    if (renaming) {
      if (!/^[A-Z0-9_]+$/.test(stgId) || /_NGK?$/.test(stgId)) {
        return notify(
          "Mã công đoạn chỉ gồm chữ A-Z, số và dấu _ (không kết thúc bằng _NG / _NGK).",
        );
      }
      if (globalStages.some((s) => s.id.toUpperCase() === stgId)) {
        return notify(`Mã công đoạn "${stgId}" đã tồn tại, hãy chọn mã khác.`);
      }
      const used = productsCache.filter((p) => {
        try {
          return JSON.parse(p.routing_map || "[]").some(
            (s) => String(s.stage_id).toUpperCase() === originalId,
          );
        } catch (e) {
          return false;
        }
      }).length;
      const ok = await confirmDialog(
        `Đổi mã công đoạn ${originalId} → ${stgId}?\n\n` +
          `Sẽ cập nhật lộ trình ${used} mã hàng, tồn kho (cả NG) và lịch sử chuyển của công đoạn này. ` +
          `Số lượng không đổi.`,
        { okText: "Đổi mã" },
      );
      if (!ok) return;
    }

    try {
      let res;
      if (mode === "create") {
        if (globalStages.some((s) => s.id.toUpperCase() === stgId)) {
          return notify(
            `Mã công đoạn "${stgId}" đã tồn tại! Hãy bấm nút Sửa ở bảng bên phải nếu muốn đổi tên hoặc đổi Line.`,
          );
        }
        res = await apiFetch(`${API_BASE_URL}/api/stages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: stgId,
            stage_name: stgName,
            line_id: stgLine,
          }),
        });
      } else {
        res = await apiFetch(
          `${API_BASE_URL}/api/stages/${encodeURIComponent(renaming ? originalId : stgId)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: stgId,
              stage_name: stgName,
              line_id: stgLine,
              ...(renaming ? { new_id: stgId } : {}),
            }),
          },
        );
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return notify("Lỗi lưu công đoạn: " + (data.error || "API từ chối"));
      }

      notify(
        mode === "create"
          ? `Đã thêm công đoạn mới: ${stgName} (${stgId}) - Line: ${stgLine}`
          : renaming
            ? `Đã đổi mã công đoạn ${originalId} → ${stgId} (${data.products || 0} mã hàng cập nhật lộ trình).`
            : `Đã cập nhật công đoạn: ${stgName} (${stgId}) ➔ Line: ${stgLine}`,
      );
      resetStageForm();
      await loadNGDropdownsThorough();
      if (renaming) {
        // Lộ trình và số liệu bảng tiến độ đổi theo mã mới: tải lại từ server
        await fetchProductsList();
        if (currentMatrixData) {
          fetchMatrixReport();
        }
      }
      // Chỉ dời vị trí khi thêm mới hoặc đổi Line (không đụng thứ tự cũ khi chỉ đổi tên)
      if (mode === "create" || oldLine !== stgLine) {
        await placeStageInLineGroup(stgId);
      }
      filterMasterData();
      if (currentMatrixData) {
        currentMatrixData.columns = [...globalStages];
        filterMatrix();
      }
    } catch (err) {
      notify("Lỗi kết nối API khi lưu công đoạn!");
    }
  });
}

// ==========================================
// 3. QUẢN LÝ MÃ HÀNG & LỘ TRÌNH (ĐỒNG BỘ TRỰC TIẾP D1)
// ==========================================
// ===== Thời gian chuẩn công đoạn (giờ/pcs), lưu trong routing_map =====
const TIME_UNIT_FACTORS = { h: 1, min: 1 / 60, s: 1 / 3600 };

function toHours(value, unit) {
  const v = Number(value);
  if (!isFinite(v) || v <= 0) return 0;
  return v * (TIME_UNIT_FACTORS[unit] || 1);
}

// 0.0125 h, 0.6 h, 1.25 h, 95.5 h (dấu chấm thập phân, bỏ số 0 thừa)
function formatHours(h) {
  const n = Number(h) || 0;
  const rounded = n < 1 ? n.toFixed(4) : n < 10 ? n.toFixed(2) : n.toFixed(1);
  return `${parseFloat(rounded)} h`;
}

let routingTimesCache = {};
// Trả về { perStage: {STAGE_ID: giờ/pcs}, totalPerPcs, missing: [tên công đoạn thiếu], hasAny }
function getRoutingTimes(productCode) {
  const key = String(productCode || "").toUpperCase();
  if (routingTimesCache[key]) return routingTimesCache[key];
  const result = { perStage: {}, totalPerPcs: 0, missing: [], hasAny: false };
  const p = productsCache.find(
    (item) => String(item.product_code || "").toUpperCase() === key,
  );
  if (p) {
    try {
      const steps =
        typeof p.routing_map === "string"
          ? JSON.parse(p.routing_map)
          : p.routing_map || [];
      steps.forEach((st) => {
        const id = String(st.stage_id || "").toUpperCase();
        const hrs = Number(st.hours_per_pcs) || 0;
        if (hrs > 0) {
          result.perStage[id] = (result.perStage[id] || 0) + hrs;
          result.totalPerPcs += hrs;
          result.hasAny = true;
        } else {
          result.missing.push(getStageNameById(id));
        }
      });
    } catch (e) {
      console.error("Lỗi đọc thời gian công đoạn:", e);
    }
  }
  routingTimesCache[key] = result;
  return result;
}

// Thời gian công đoạn nhập theo PHÚT/pcs (đơn vị duy nhất), lưu kèm hours_per_pcs để tính giờ
window.addRoutingStep = function (selectedStageId = "", timeMinutes = "") {
  const container = document.getElementById("routing-builder");
  if (!container) return;
  const stepDiv = document.createElement("div");
  stepDiv.className = "routing-step-row";
  stepDiv.innerHTML = `
    <span class="step-label">Bước:</span>
    <select class="routing-stage-select" required style="padding: 7px 10px; flex: 1;">
      <option value="">-- Chọn công đoạn --</option>
      ${globalStages.map((s) => `<option value="${esc(s.id)}" ${s.id === selectedStageId ? "selected" : ""}>${esc(s.stage_name)} (${esc(s.id)})</option>`).join("")}
    </select>
    <input type="number" class="routing-time-input" min="0" step="any" inputmode="decimal"
      placeholder="VD 36" title="Thời gian gia công cho 1 pcs (phút)" value="${esc(timeMinutes)}" />
    <span class="routing-time-unit">phút/pcs</span>
    <button type="button" class="btn-icon" title="Chuyển lên" onclick="moveRoutingStep(this, -1)">▲</button>
    <button type="button" class="btn-icon" title="Chuyển xuống" onclick="moveRoutingStep(this, 1)">▼</button>
    <button type="button" class="btn-icon btn-icon-del" title="Xóa bước này" onclick="removeRoutingStep(this)">✕</button>
  `;
  container.appendChild(stepDiv);
  reindexRoutingSteps();
};

window.removeRoutingStep = function (btn) {
  btn.parentElement.remove();
  reindexRoutingSteps();
};

window.moveRoutingStep = function (btn, direction) {
  const row = btn.parentElement;
  const container = document.getElementById("routing-builder");
  if (direction === -1 && row.previousElementSibling) {
    container.insertBefore(row, row.previousElementSibling);
  } else if (direction === 1 && row.nextElementSibling) {
    container.insertBefore(row.nextElementSibling, row);
  }
  reindexRoutingSteps();
};

function reindexRoutingSteps() {
  const rows = document.querySelectorAll("#routing-builder .routing-step-row");
  rows.forEach((row, index) => {
    const label = row.querySelector(".step-label");
    if (label) label.textContent = `Bước ${index + 1}:`;
  });
}

const formCreateProduct = document.getElementById("form-create-product");
if (formCreateProduct) {
  formCreateProduct.addEventListener("submit", async function (e) {
    e.preventDefault();
    const editMode = document.getElementById("md-edit-mode").value;
    const productCode = document
      .getElementById("md-product-code")
      .value.trim()
      .toUpperCase();
    const productName = document.getElementById("md-product-name").value.trim();

    const routingMap = [];
    let badTime = false;
    document
      .querySelectorAll("#routing-builder .routing-step-row")
      .forEach((row) => {
        const sel = row.querySelector(".routing-stage-select");
        if (!sel || !sel.value) return;
        const step = { order: routingMap.length + 1, stage_id: sel.value };
        const rawTime = row.querySelector(".routing-time-input")?.value.trim();
        const unit = "min";
        if (rawTime) {
          const v = Number(rawTime);
          if (!isFinite(v) || v < 0) {
            badTime = true;
          } else if (v > 0) {
            step.time_value = v;
            step.time_unit = unit;
            step.hours_per_pcs = Number(toHours(v, unit).toFixed(6));
          }
        }
        routingMap.push(step);
      });

    if (badTime) {
      return notify(
        "Thời gian công đoạn phải là số không âm (VD: 0.6 giờ, 45 giây)!",
      );
    }
    // Gia công ngoài: "Đi GCN" đứng một mình được (= đang gia công ngoài).
    // "Nhận GCN" là tùy chọn, nếu có thì phải đi liền ngay sau "Đi GCN".
    const routeIds = routingMap.map((st) => String(st.stage_id).toUpperCase());
    const gcnBad = routeIds.some(
      (id, i) => id === "NHAN_GCN" && routeIds[i - 1] !== "XUAT_GCN",
    );
    if (gcnBad) {
      return notify('Lộ trình sai: "Nhận GCN" phải đi liền ngay sau "Đi GCN"!');
    }

    if (routingMap.length === 0) {
      return notify("Vui lòng thêm ít nhất 1 công đoạn vào lộ trình sản xuất!");
    }

    const payload = {
      product_code: productCode,
      product_name: productName,
      routing_map: routingMap,
    };

    // Sửa: gọi theo mã CŨ, mã mới (nếu đổi) nằm trong payload.product_code
    const originalCode = String(
      document.getElementById("md-original-code").value || productCode,
    ).toUpperCase();
    const renaming = editMode === "edit" && originalCode !== productCode;
    if (!productCode) return notify("Vui lòng nhập Mã sản phẩm!");
    if (renaming) {
      if (
        productsCache.some(
          (p) => String(p.product_code).toUpperCase() === productCode,
        )
      ) {
        return notify(
          `Mã hàng "${productCode}" đã tồn tại, vui lòng chọn mã khác!`,
        );
      }
      const ok = await confirmDialog(
        `Đổi mã hàng "${originalCode}" thành "${productCode}"?\n\nMọi LOT, bảng tồn, báo cáo và lịch sử của mã này sẽ hiện mã mới.`,
        { okText: "Đổi mã" },
      );
      if (!ok) return;
    }

    try {
      let response;
      if (editMode === "edit") {
        response = await apiFetch(
          `${API_BASE_URL}/api/products/${encodeURIComponent(originalCode)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        // Chỉ tạo mới khi mã hàng không còn trên D1 (404) và không phải đang đổi mã
        if (response.status === 404 && !renaming) {
          response = await apiFetch(`${API_BASE_URL}/api/products`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
        }
      } else {
        response = await apiFetch(`${API_BASE_URL}/api/products`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }

      const resData = await response.json().catch(() => ({}));
      if (!response.ok) {
        return notify(
          "Lỗi khi lưu mã hàng vào D1: " + (resData.error || "Không xác định"),
        );
      }

      notify(
        renaming
          ? `Đã đổi mã hàng "${originalCode}" thành "${productCode}" thành công!`
          : editMode === "edit"
          ? `Đã cập nhật Mã hàng "${productCode}" trên D1 thành công!`
          : `Khởi tạo Mã hàng "${productCode}" trên D1 thành công!`,
      );

      resetProductForm();
      await fetchProductsList();
    } catch (error) {
      notify("Lỗi kết nối API khi lưu mã hàng!");
    }
  });
}

window.startEditProduct = function (productCode) {
  const p = productsCache.find(
    (item) =>
      String(item.product_code).toUpperCase() ===
      String(productCode).toUpperCase(),
  );
  if (!p) return;

  document.getElementById("md-edit-mode").value = "edit";
  document.getElementById("md-original-code").value = p.product_code;

  const codeInput = document.getElementById("md-product-code");
  codeInput.value = p.product_code;
  // Cho đổi mã hàng khi Sửa (server kiểm trùng, LOT/lịch sử tự hiện mã mới)
  codeInput.readOnly = false;
  codeInput.style.backgroundColor = "#fff";

  document.getElementById("md-product-name").value = p.product_name || "";
  document.getElementById("product-form-title").textContent =
    `Sửa Mã Hàng: ${p.product_code}`;
  document.getElementById("product-edit-badge").classList.remove("hidden");
  document.getElementById("btn-save-product").textContent = "Cập Nhật Mã Hàng";
  document.getElementById("btn-cancel-product-edit").classList.remove("hidden");

  const builder = document.getElementById("routing-builder");
  builder.innerHTML = "";

  try {
    const steps =
      typeof p.routing_map === "string"
        ? JSON.parse(p.routing_map)
        : p.routing_map || [];
    steps
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .forEach((step) => {
        // Mọi bản ghi (kể cả bản cũ lưu theo giờ/giây) hiện lại theo phút
        const hrs = Number(step.hours_per_pcs) || 0;
        const minutes = hrs > 0 ? Number((hrs * 60).toFixed(4)) : "";
        addRoutingStep(step.stage_id, minutes);
      });
  } catch (e) {
    addRoutingStep();
  }

  document
    .getElementById("form-create-product")
    ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
};

window.resetProductForm = function () {
  if (formCreateProduct) formCreateProduct.reset();
  document.getElementById("md-edit-mode").value = "create";
  document.getElementById("md-original-code").value = "";
  const codeInput = document.getElementById("md-product-code");
  if (codeInput) {
    codeInput.readOnly = false;
    codeInput.style.backgroundColor = "#fff";
  }
  document.getElementById("product-form-title").textContent =
    "Tạo Mã Hàng & Lộ Trình";
  document.getElementById("product-edit-badge").classList.add("hidden");
  document.getElementById("btn-save-product").textContent = "Lưu Mã Hàng";
  document.getElementById("btn-cancel-product-edit").classList.add("hidden");
  document.getElementById("routing-builder").innerHTML = "";
};

window.deleteProduct = async function (productCode) {
  const codeUpper = String(productCode).toUpperCase();
  if (
    !(await confirmDialog(
      `Bạn có chắc chắn muốn XÓA mã hàng "${codeUpper}" khỏi cơ sở dữ liệu D1 không?`,
      { okText: "Xóa", danger: true },
    ))
  ) {
    return;
  }

  try {
    const res = await apiFetch(
      `${API_BASE_URL}/api/products/${encodeURIComponent(codeUpper)}`,
      {
        method: "DELETE",
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return notify(
        "Không thể xóa mã hàng: " +
          (data.error ||
            "Vui lòng kiểm tra xem bạn đã Deploy bản worker/worker.js mới nhất lên Cloudflare chưa."),
      );
    }

    if (document.getElementById("md-original-code").value === codeUpper) {
      resetProductForm();
    }

    await fetchProductsList();
    notify(`Đã xóa mã hàng "${codeUpper}" khỏi D1 thành công!`);
  } catch (e) {
    notify("Lỗi kết nối API khi xóa mã hàng!");
  }
};

// Ô gợi ý tự làm (thay <datalist> vì datalist không bật ổn định trên điện thoại
// và bị đóng khi bảng tự làm mới). getItems() trả về [{ value, label }].
// opts (tùy chọn): match(item, q) so khớp riêng, emptyText chữ khi không có gì.
function setupCombo(inputId, btnId, listId, getItems, onPick, opts = {}) {
  const input = document.getElementById(inputId);
  const btn = document.getElementById(btnId);
  const list = document.getElementById(listId);
  if (!input || !list) return;
  let activeIdx = -1;

  const close = () => {
    list.classList.add("hidden");
    input.setAttribute("aria-expanded", "false");
    activeIdx = -1;
  };
  const render = (showAll) => {
    const q = showAll ? "" : input.value.trim().toUpperCase();
    // Mặc định: mã bỏ gạch/chấm (8210 ra 82-10), tên bỏ dấu (nhiet ra Nhiệt)
    const match =
      opts.match ||
      ((it, q) =>
        normKey(it.value).includes(normKey(q)) ||
        foldText(it.value).includes(foldText(q)) ||
        foldText(it.label).includes(foldText(q)));
    const items = getItems()
      .filter((it) => !q || match(it, q))
      .slice(0, 80);
    activeIdx = -1;
    list.innerHTML = items.length
      ? items
          .map(
            (it) =>
              `<li role="option" data-value="${esc(it.value)}"><strong>${esc(it.value)}</strong>${it.label ? ` <small>${esc(it.label)}</small>` : ""}</li>`,
          )
          .join("")
      : `<li class="combo-empty">${esc(opts.emptyText || "Không có mã hàng phù hợp")}</li>`;
    list.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
  };
  const pick = (value) => {
    input.value = value;
    close();
    if (onPick) onPick(value);
  };
  const setActive = (idx) => {
    const opts = list.querySelectorAll("li[data-value]");
    if (!opts.length) return;
    activeIdx = (idx + opts.length) % opts.length;
    opts.forEach((o, i) => o.classList.toggle("active", i === activeIdx));
    opts[activeIdx].scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("focus", () => render(false));
  input.addEventListener("input", () => render(false));
  input.addEventListener("blur", () => setTimeout(close, 150));
  input.addEventListener("keydown", (e) => {
    const isOpen = !list.classList.contains("hidden");
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) render(false);
      setActive(activeIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(activeIdx - 1);
    } else if (e.key === "Enter" && isOpen && activeIdx >= 0) {
      e.preventDefault();
      const opt = list.querySelectorAll("li[data-value]")[activeIdx];
      if (opt) pick(opt.dataset.value);
    } else if (e.key === "Escape") {
      close();
    }
  });
  // mousedown + preventDefault để ô nhập không bị mất focus trước khi chọn
  list.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const li = e.target.closest("li[data-value]");
    if (li) pick(li.dataset.value);
  });
  if (btn) {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      if (list.classList.contains("hidden")) {
        input.focus();
        render(true); // bấm mũi tên: hiện tất cả
      } else {
        close();
      }
    });
  }
}

// Danh sách mã hàng cho ô tìm ở Báo cáo: mã đang có trong bảng + mã trong danh mục
function getMatrixProductItems() {
  const names = {};
  productsCache.forEach((p) => {
    if (p.product_code)
      names[String(p.product_code).toUpperCase()] = p.product_name || "";
  });
  const codes = new Set(Object.keys(names));
  (currentMatrixData?.rows || []).forEach((r) => {
    if (r.product_code) codes.add(String(r.product_code).toUpperCase());
  });
  return [...codes]
    .sort((a, b) => a.localeCompare(b, "vi", { numeric: true }))
    .map((c) => ({ value: c, label: names[c] || "" }));
}

setupCombo(
  "search-code",
  "search-code-btn",
  "search-code-list",
  getMatrixProductItems,
  () => filterMatrix(),
);

async function fetchProductsList() {
  try {
    const response = await apiFetch(
      `${API_BASE_URL}/api/products?t=${Date.now()}`,
      { cache: "no-store" },
    );
    const data = await response.json();
    productsCache = Array.isArray(data.products) ? data.products : [];
    routingTimesCache = {};
  } catch (e) {
    console.error("Lỗi tải danh sách mã hàng:", e);
  }
  updateProductAutocompleteLists();
  filterMasterData();
}

function updateProductAutocompleteLists() {
  const optionsHTML = productsCache
    .map(
      (p) =>
        `<option value="${esc(p.product_code)}">${esc(p.product_name)}</option>`,
    )
    .join("");
  if (document.getElementById("product-suggestions")) {
    document.getElementById("product-suggestions").innerHTML = optionsHTML;
  }
  if (document.getElementById("master-count")) {
    document.getElementById("master-count").textContent = productsCache.length;
  }
}

function renderMasterTable(data, query = "") {
  const container = document.getElementById("master-list-container");
  if (!container) return;

  if (!data || data.length === 0) {
    container.innerHTML = query
      ? `<p style="padding: 16px; text-align:center; color:var(--muted);">Không có mã hàng khớp «${esc(query)}». Xóa ô tìm để xem tất cả.</p>`
      : `<p style="padding: 16px; text-align:center; color:var(--muted);">Không tìm thấy mã hàng nào trên D1.</p>`;
    return;
  }

  let html = `<table class="matrix-table" style="font-size: 13px;">
    <thead>
      <tr>
        <th>Mã Hàng</th>
        <th>Tên Sản Phẩm</th>
        <th>Lộ Trình Sản Xuất (Các Công Đoạn)</th>
        <th style="width: 115px;">Thao Tác</th>
      </tr>
    </thead>
    <tbody>`;

  data.forEach((p) => {
    let routingText = "";
    try {
      const steps =
        typeof p.routing_map === "string"
          ? JSON.parse(p.routing_map)
          : p.routing_map || [];
      routingText = steps
        .map((step, idx) => {
          const stName = getStageNameById(step.stage_id);
          const hrs = Number(step.hours_per_pcs) || 0;
          const timeTag = hrs > 0 ? ` · ${esc(formatHours(hrs))}` : "";
          return `<span class="route-pill">${idx + 1}. ${esc(stName)}${timeTag}</span>`;
        })
        .join(` <span style="color:#94a3b8;">➔</span> `);
      const times = getRoutingTimes(p.product_code);
      if (times.hasAny) {
        const miss = times.missing.length
          ? ` <span class="text-error">(thiếu ${times.missing.length} công đoạn)</span>`
          : "";
        routingText += `<div class="route-time-total">⏱ Tổng: ${esc(formatHours(times.totalPerPcs))}/pcs${miss}</div>`;
      }
    } catch (e) {
      routingText = `<span class="text-error">Lỗi lộ trình</span>`;
    }

    html += `<tr>
      <td style="font-weight:bold; color:var(--navy);">${query ? highlightMatch(p.product_code, query) : esc(p.product_code)}</td>
      <td>${esc(p.product_name || "-")}</td>
      <td>${routingText}</td>
      <td style="text-align:center;">
        <div class="action-btn-group">
          <button type="button" class="btn-icon btn-icon-edit" data-code="${esc(p.product_code)}" onclick="startEditProduct(this.dataset.code)">Sửa</button>
          <button type="button" class="btn-icon btn-icon-del" data-code="${esc(p.product_code)}" onclick="deleteProduct(this.dataset.code)">Xóa</button>
        </div>
      </td>
    </tr>`;
  });

  container.innerHTML = html + `</tbody></table>`;
}

// Tên công đoạn hiển thị trong lộ trình (không dò chuỗi JSON thô)
function routingStageNames(p) {
  try {
    const steps =
      typeof p.routing_map === "string"
        ? JSON.parse(p.routing_map)
        : p.routing_map || [];
    return steps.map((s) => getStageNameById(s.stage_id)).join(" ");
  } catch (e) {
    return "";
  }
}

// Lọc mã hàng: trùng hẳn mã -> chỉ mã đó; còn lại mọi từ phải khớp mã (bỏ gạch),
// tên hàng hoặc tên công đoạn (bỏ dấu). Mã khớp đứng trước tên/công đoạn.
function matchMasterProducts(list, query) {
  const q = String(query || "").trim();
  if (!q) return list.slice();
  const exact = list.filter((p) => normKey(p.product_code) === normKey(q));
  if (exact.length) return exact;
  const words = q.split(/\s+/).filter(Boolean);
  const out = [];
  list.forEach((p, i) => {
    const code = normKey(p.product_code);
    const text = foldText(`${p.product_name || ""} ${routingStageNames(p)}`);
    let rank = 2;
    const ok = words.every((w) => {
      const k = normKey(w);
      if (k && code.includes(k)) {
        if (code.startsWith(k)) rank = Math.min(rank, 0);
        else rank = Math.min(rank, 1);
        return true;
      }
      return text.includes(foldText(w));
    });
    if (ok) out.push({ p, rank, i });
  });
  out.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return out.map((x) => x.p);
}

let masterFilterTimer = null;
window.scheduleMasterFilter = function () {
  clearTimeout(masterFilterTimer);
  masterFilterTimer = setTimeout(filterMasterData, 120);
};

window.filterMasterData = function () {
  clearTimeout(masterFilterTimer);
  const val = (document.getElementById("search-master")?.value || "").trim();
  const rows = matchMasterProducts(productsCache, val);
  const countEl = document.getElementById("master-search-count");
  if (countEl) {
    countEl.textContent = val
      ? `Hiện ${rows.length} / ${productsCache.length} mã hàng`
      : "";
  }
  renderMasterTable(rows, val);
};

setupCombo(
  "search-master",
  "search-master-btn",
  "search-master-list",
  () =>
    productsCache
      .map((p) => ({
        value: String(p.product_code || ""),
        label: p.product_name || "",
      }))
      .sort((a, b) => a.value.localeCompare(b.value, "vi", { numeric: true })),
  () => filterMasterData(),
);

// ==========================================
// 4. QUẢN LÝ LOT / PO & XỬ LÝ HÀNG LỖI (NG)
// ==========================================
window.previewLotSplit = function () {
  const prefix = (document.getElementById("po-prefix")?.value || "")
    .trim()
    .toUpperCase();
  const totalQty = parseInt(document.getElementById("po-total")?.value) || 0;
  const splitQty = parseInt(document.getElementById("po-split")?.value) || 0;
  const previewBox = document.getElementById("po-split-preview");
  if (!previewBox) return;

  if (!prefix || totalQty <= 0 || splitQty <= 0 || splitQty > totalQty) {
    previewBox.classList.add("hidden");
    return;
  }

  const lots = [];
  let remaining = totalQty;
  let counter = 1;
  while (remaining > 0 && counter <= 200) {
    const q = remaining > splitQty ? splitQty : remaining;
    lots.push(`${prefix}-${String(counter).padStart(2, "0")} (${q} cái)`);
    remaining -= q;
    counter++;
  }

  previewBox.classList.remove("hidden");
  previewBox.innerHTML = `<strong>Dự kiến chẻ thành ${lots.length} LOT:</strong> ${esc(lots.slice(0, 8).join(", "))}${lots.length > 8 ? ` ... (+${lots.length - 8} LOT)` : ""}`;

  // Ước tính tổng giờ chuẩn theo thời gian công đoạn của mã hàng
  const productCode = document.getElementById("product-code")?.value || "";
  const times = getRoutingTimes(productCode);
  if (times.hasAny) {
    const miss = times.missing.length
      ? ` (chưa có thời gian: ${times.missing.join(", ")})`
      : "";
    previewBox.innerHTML += `<div style="margin-top:4px;">⏱ Tổng giờ chuẩn ≈ <strong>${esc(formatHours(times.totalPerPcs * totalQty))}</strong> (${esc(formatHours(times.totalPerPcs))}/pcs × ${totalQty} pcs)${esc(miss)}</div>`;
  }
};

const formCreatePO = document.getElementById("form-create-po");
if (formCreatePO) {
  formCreatePO.addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!currentUser) return;

    const prefix = document
      .getElementById("po-prefix")
      .value.trim()
      .toUpperCase();
    const productCode = document
      .getElementById("product-code")
      .value.trim()
      .toUpperCase();
    const poDate = document.getElementById("po-date").value;
    const totalQty = parseInt(document.getElementById("po-total").value);
    const splitQty = parseInt(document.getElementById("po-split").value);

    if (splitQty > totalQty) {
      notify("Kích thước 1 LOT không được lớn hơn Tổng sản lượng!");
      return;
    }

    const lots = [];
    let remaining = totalQty;
    let counter = 1;

    while (remaining > 0) {
      const qtyForThisLot = remaining > splitQty ? splitQty : remaining;
      const lotNumber = `${prefix}-${String(counter).padStart(2, "0")}`;
      lots.push({ po_number: lotNumber, qty: qtyForThisLot });
      remaining -= qtyForThisLot;
      counter++;
    }

    // Chống trùng: mã PO chỉ được cấp phát 1 lần
    try {
      const chk = await apiFetch(
        `${API_BASE_URL}/api/po/check?prefix=${encodeURIComponent(prefix)}`,
        { cache: "no-store" },
      );
      const chkData = await chk.json().catch(() => ({}));
      const used = Array.isArray(chkData.lots) ? chkData.lots : [];
      if (chk.ok && used.length > 0) {
        const codes = [
          ...new Set(used.map((u) => u.product_code).filter(Boolean)),
        ];
        return notify(
          `Mã PO "${prefix}" đã được cấp phát trước đó (${used.length} LOT${codes.length ? `, mã hàng ${codes.join(", ")}` : ""}). Mỗi mã PO chỉ dùng 1 lần, vui lòng nhập mã PO khác!`,
        );
      }
    } catch (err) {
      console.error("Lỗi kiểm tra trùng mã PO:", err);
    }

    const confirmMsg = `Hệ thống sẽ chẻ thành ${lots.length} LOT (${lots.map((l) => l.qty).join(", ")}).\nBạn có chắc chắn muốn cấp phát sản xuất?`;
    if (!(await confirmDialog(confirmMsg, { okText: "Cấp phát" }))) return;

    let successCount = 0;
    let errorMessages = [];

    for (const [lotIdx, lot] of lots.entries()) {
      try {
        const response = await apiFetch(`${API_BASE_URL}/api/po/create`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prefix,
            batch_first: lotIdx === 0,
            po_number: lot.po_number,
            product_code: productCode,
            production_date: poDate,
            total_qty: lot.qty,
            user_id: currentUser.id,
          }),
        });
        const data = await response.json();

        if (response.ok) {
          successCount++;
        } else {
          errorMessages.push(`Lỗi LOT ${lot.po_number}: ${data.error}`);
          if (lotIdx === 0) break; // LOT đầu lỗi (VD trùng mã PO) thì dừng, không tạo tiếp
        }
      } catch (err) {
        errorMessages.push(`Lỗi kết nối khi tạo LOT ${lot.po_number}`);
      }
    }

    if (errorMessages.length > 0) {
      notify(
        `Đã tạo được ${successCount}/${lots.length} LOT.\nDanh sách lỗi:\n` +
          errorMessages.join("\n"),
      );
    } else {
      notify(
        `Đã cấp phát THÀNH CÔNG ${successCount}/${lots.length} LOT vào dây chuyền!`,
      );
      formCreatePO.reset();
      document.getElementById("po-split-preview")?.classList.add("hidden");
      setDefaultDates();
    }

    await fetchMatrixReport();
    renderPOManageTable();
  });
}

window.renderPOManageTable = function () {
  const container = document.getElementById("po-manage-container");
  if (!container) return;
  if (!currentMatrixData || !currentMatrixData.rows) {
    container.innerHTML = `<p style="padding:12px;">Đang tải danh sách LOT...</p>`;
    return;
  }

  const kw = (document.getElementById("search-po-manage")?.value || "")
    .trim()
    .toUpperCase();
  const rows = currentMatrixData.rows.filter(
    (r) =>
      !kw ||
      (r.po_number || "").toUpperCase().includes(kw) ||
      (r.product_code || "").toUpperCase().includes(kw),
  );

  const visibleRows = kw ? rows : rows.slice(0, MATRIX_DEFAULT_LIMIT);
  setLimitNote(
    container,
    "po-manage-limit-note",
    visibleRows.length,
    rows.length,
  );

  if (rows.length === 0) {
    container.innerHTML = `<p style="padding:14px; text-align:center;">Không có LOT nào khớp tìm kiếm.</p>`;
    return;
  }

  let html = `<table class="matrix-table">
    <thead>
      <tr>
        <th>Ngày</th>
        <th>Số LOT</th>
        <th>Mã Hàng</th>
        <th>Tổng SL</th>
        <th>Đang Chạy (WIP)</th>
        <th>Tổng NG</th>
        <th>Vào KHO</th>
        <th style="width: 115px;">Thao Tác</th>
      </tr>
    </thead>
    <tbody>`;

  visibleRows.forEach((r) => {
    const fresh = isLotUntouched(r);
    const delAttr = fresh
      ? `title="Xóa LOT chưa sản xuất"`
      : `disabled title="LOT đã chuyển công đoạn, không thể xóa"`;
    html += `<tr>
      <td>${formatDateVN(r.production_date)}</td>
      <td style="font-weight:bold; color:var(--navy);">${esc(r.po_number)}</td>
      <td>${esc(r.product_code)}</td>
      <td style="font-weight:bold;">${r.total_qty}</td>
      <td style="color:#0284c7; font-weight:600;">${r.wip_qty}</td>
      <td style="color:var(--maroon); font-weight:bold;">${r.total_ng > 0 ? r.total_ng : "-"}</td>
      <td style="color:var(--green); font-weight:bold;">${r.finished_qty > 0 ? r.finished_qty : "-"}</td>
      <td style="text-align:center;">
        <div class="action-btn-group">
          <button type="button" class="btn-icon btn-icon-edit" data-lot="${esc(r.po_number)}" onclick="startEditLot(this.dataset.lot)">Sửa</button>
          <button type="button" class="btn-icon btn-icon-del" data-lot="${esc(r.po_number)}" onclick="deleteLot(this.dataset.lot)" ${delAttr}>Xóa</button>
        </div>
      </td>
    </tr>`;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
};

// LOT chưa sản xuất: toàn bộ hàng còn nguyên ở 1 công đoạn, chưa NG, chưa vào kho
function isLotUntouched(r) {
  if (!r || r.total_ng > 0 || r.finished_qty > 0 || r.shipped_qty > 0)
    return false;
  const active = Object.values(r.stages || {}).filter(
    (st) => st.good > 0 || st.ng > 0,
  );
  return (
    active.length === 1 && active[0].ng === 0 && active[0].good === r.total_qty
  );
}

window.startEditLot = async function (lotNo) {
  const r = currentMatrixData?.rows?.find((x) => x.po_number === lotNo);
  if (!r) return;
  const fresh = isLotUntouched(r);
  // LOT dạng <đầu số PO>-NN: cho đổi đầu số cho cả nhóm LOT cùng PO
  const groupMatch = /^(.+)-\d+$/.exec(lotNo);
  const oldPrefix = groupMatch ? groupMatch[1] : "";
  const fields = [
    {
      name: "new_po_number",
      label: "Số LOT (đổi tên 1 LOT này)",
      value: lotNo,
    },
  ];
  if (oldPrefix) {
    fields.push({
      name: "new_prefix",
      label: `Đầu số PO (đổi cho tất cả ${oldPrefix}-xx)`,
      value: oldPrefix,
    });
  }
  fields.push(
    {
      name: "production_date",
      label: "Ngày cấp",
      type: "date",
      value: r.production_date || "",
    },
    {
      name: "total_qty",
      label: fresh
        ? "Tổng SL"
        : "Tổng SL (LOT đã chuyển công đoạn, không đổi được)",
      type: "number",
      value: r.total_qty,
      disabled: !fresh,
      min: 1,
    },
  );
  const values = await formDialog(`Sửa LOT ${lotNo} [${r.product_code}]`, fields);
  if (!values) return;
  const qty = parseInt(values.total_qty);
  if (fresh && (!Number.isInteger(qty) || qty <= 0)) {
    return notify("Tổng SL phải là số nguyên lớn hơn 0!");
  }
  const newLot = String(values.new_po_number || "").trim().toUpperCase();
  const newPrefix = String(values.new_prefix || "").trim().toUpperCase();
  const renameOne = newLot !== "" && newLot !== lotNo.toUpperCase();
  const renameGroup =
    oldPrefix !== "" && newPrefix !== "" && newPrefix !== oldPrefix.toUpperCase();
  if (!newLot) return notify("Số LOT không được để trống!");
  if (oldPrefix && !newPrefix) return notify("Đầu số PO không được để trống!");
  if (renameOne && renameGroup) {
    return notify(
      "Chỉ đổi Số LOT của 1 LOT hoặc đầu số cả nhóm, không đổi cả hai cùng lúc!",
    );
  }
  let editLot = lotNo; // tên LOT dùng cho lệnh sửa ngày / Tổng SL

  try {
    if (renameGroup) {
      const chk = await apiFetch(
        `${API_BASE_URL}/api/po/check?prefix=${encodeURIComponent(oldPrefix)}`,
        { cache: "no-store" },
      );
      const chkData = await chk.json().catch(() => ({}));
      const lots = [
        ...new Set((chkData.lots || []).map((x) => x.po_number)),
      ];
      if (
        !(await confirmDialog(
          `Đổi ${lots.length || "các"} LOT ${oldPrefix}-xx thành ${newPrefix}-xx?\nTồn, lịch sử và phiếu giao của các LOT này đổi theo tên mới.`,
          { okText: "Đổi tên" },
        ))
      )
        return;
      const rg = await apiFetch(`${API_BASE_URL}/api/po/rename-prefix`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ old_prefix: oldPrefix, new_prefix: newPrefix }),
      });
      const rgData = await rg.json().catch(() => ({}));
      if (!rg.ok)
        return notify("Không thể đổi đầu số: " + (rgData.error || "Lỗi máy chủ"));
      editLot = newPrefix + lotNo.slice(oldPrefix.length).toUpperCase();
      notify(`Đã đổi ${rgData.count} LOT ${oldPrefix}-xx thành ${newPrefix}-xx.`);
    } else if (renameOne) {
      if (
        !(await confirmDialog(
          `Đổi Số LOT ${lotNo} thành ${newLot}?\nTồn, lịch sử và phiếu giao của LOT đổi theo tên mới.`,
          { okText: "Đổi tên" },
        ))
      )
        return;
    }

    const dateChanged =
      String(values.production_date || "") !== String(r.production_date || "");
    const qtyChanged = fresh && qty !== Number(r.total_qty);
    if (renameOne || dateChanged || qtyChanged || !renameGroup) {
      const res = await apiFetch(
        `${API_BASE_URL}/api/po/${encodeURIComponent(editLot)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            production_date: values.production_date,
            total_qty: fresh ? qty : r.total_qty,
            new_po_number: renameOne ? newLot : undefined,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify("Không thể sửa LOT: " + (data.error || "Lỗi máy chủ"));
        if (renameGroup) await fetchMatrixReport();
        return;
      }
      if (!renameGroup)
        notify(
          renameOne
            ? `Đã đổi Số LOT ${lotNo} thành ${newLot}.`
            : `Đã cập nhật LOT ${lotNo}.`,
        );
    }
    await fetchMatrixReport();
  } catch (e) {
    notify("Lỗi kết nối API khi sửa LOT!");
  }
};

window.deleteLot = async function (lotNo) {
  const r = currentMatrixData?.rows?.find((x) => x.po_number === lotNo);
  if (!r) return;
  if (!isLotUntouched(r)) {
    return notify(
      `LOT ${lotNo} đã chuyển công đoạn hoặc có NG, không thể xóa!`,
    );
  }
  if (
    !(await confirmDialog(
      `Xóa LOT ${lotNo} [${r.product_code}] - ${r.total_qty} pcs?\nLOT và tồn tại công đoạn đầu sẽ bị xóa khỏi D1.`,
      { okText: "Xóa", danger: true },
    ))
  )
    return;
  try {
    const res = await apiFetch(
      `${API_BASE_URL}/api/po/${encodeURIComponent(lotNo)}`,
      {
        method: "DELETE",
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      return notify("Không thể xóa LOT: " + (data.error || "Lỗi máy chủ"));
    notify(`Đã xóa LOT ${lotNo}.`);
    await fetchMatrixReport();
  } catch (e) {
    notify("Lỗi kết nối API khi xóa LOT!");
  }
};

// Gợi ý công đoạn trả về = công đoạn đứng ngay trước công đoạn lỗi trong routing của mã hàng
function suggestReworkStage() {
  const returnSelect = document.getElementById("ng-return-stage");
  const lotNo = document.getElementById("ng-po-select")?.value;
  const curStage = String(
    document.getElementById("ng-current-stage")?.value || "",
  ).toUpperCase();
  if (!returnSelect || !lotNo || !curStage || returnSelect.value) return;
  const row = currentMatrixData?.rows?.find((r) => r.po_number === lotNo);
  const product = row
    ? productsCache.find(
        (p) =>
          String(p.product_code || "").toUpperCase() ===
          String(row.product_code || "").toUpperCase(),
      )
    : null;
  if (!product) return;
  try {
    const steps = JSON.parse(product.routing_map || "[]");
    const idx = steps.findIndex(
      (st) => String(st.stage_id || "").toUpperCase() === curStage,
    );
    if (idx > 0) {
      const prevId = String(steps[idx - 1].stage_id || "");
      const opt = Array.from(returnSelect.options).find(
        (o) => o.value.toUpperCase() === prevId.toUpperCase(),
      );
      if (opt) returnSelect.value = opt.value;
    }
  } catch (e) {
    console.error("Lỗi đọc routing khi gợi ý REWORK:", e);
  }
}

window.onChangeNGStage = function () {
  const returnSelect = document.getElementById("ng-return-stage");
  if (returnSelect) returnSelect.value = "";
  if (document.getElementById("ng-action")?.value === "REWORK")
    suggestReworkStage();
};

window.toggleReworkStage = function () {
  const action = document.getElementById("ng-action")?.value;
  const groupReturn = document.getElementById("group-return-stage");
  const returnSelect = document.getElementById("ng-return-stage");
  if (!groupReturn || !returnSelect) return;

  if (action === "REWORK") {
    groupReturn.classList.remove("hidden");
    returnSelect.setAttribute("required", "required");
    suggestReworkStage();
  } else {
    groupReturn.classList.add("hidden");
    returnSelect.removeAttribute("required");
    returnSelect.value = "";
  }
};

window.onSelectNGLot = function () {
  const select = document.getElementById("ng-po-select");
  if (!select || !select.value) return;
  const lotNo = select.value;

  if (currentMatrixData && currentMatrixData.rows) {
    const row = currentMatrixData.rows.find((r) => r.po_number === lotNo);
    if (row) {
      for (const col of currentMatrixData.columns) {
        const stg = row.stages[col.id];
        if (stg && stg.ng > 0) {
          document.getElementById("ng-current-stage").value = col.id;
          document.getElementById("ng-qty").value = stg.ng;
          document.getElementById("ng-qty").max = stg.ng;
          break;
        }
      }
    }
  }
  // Đổi LOT thì gợi ý lại công đoạn trả về
  const returnSelect = document.getElementById("ng-return-stage");
  if (returnSelect) returnSelect.value = "";
  if (document.getElementById("ng-action")?.value === "REWORK") {
    suggestReworkStage();
  }
};

window.prefillNGForm = function (lotNo, stageId, ngQty) {
  const poSelect = document.getElementById("ng-po-select");
  if (poSelect) {
    if (!Array.from(poSelect.options).some((opt) => opt.value === lotNo)) {
      const opt = document.createElement("option");
      opt.value = lotNo;
      opt.textContent = `${lotNo} - Lỗi: ${ngQty}`;
      poSelect.appendChild(opt);
    }
    poSelect.value = lotNo;
  }
  if (document.getElementById("ng-current-stage")) {
    document.getElementById("ng-current-stage").value = stageId;
  }
  if (document.getElementById("ng-qty")) {
    document.getElementById("ng-qty").value = ngQty;
  }
};

function renderNGSummaryFromMatrix() {
  const container = document.getElementById("ng-summary-list-container");
  if (!container) return;
  if (!currentMatrixData || !currentMatrixData.rows) {
    container.innerHTML = `<p style="padding:12px;">Đang tải dữ liệu...</p>`;
    return;
  }

  const ngItems = [];
  currentMatrixData.rows.forEach((r) => {
    currentMatrixData.columns.forEach((col) => {
      const stg = r.stages[col.id];
      if (stg && stg.ng > 0) {
        ngItems.push({
          production_date: r.production_date,
          po_number: r.po_number,
          product_code: r.product_code,
          stage_id: col.id,
          stage_name: col.stage_name,
          ng_qty: stg.ng,
          ng_line: stg.ngLine || 0,
          ng_kho: stg.ngKho || 0,
        });
      }
    });
  });

  if (ngItems.length === 0) {
    container.innerHTML = `<p style="padding:20px; text-align:center; color:var(--green); font-weight:600;">Hiện tại không có LOT nào tồn đọng hàng NG chưa xử lý.</p>`;
    return;
  }

  let html = `<table class="matrix-table">
    <thead>
      <tr>
        <th>Ngày</th>
        <th>Số LOT</th>
        <th>Mã Hàng</th>
        <th>Công Đoạn Phát Sinh</th>
        <th>Giữ Tại Line</th>
        <th>Kho NG Kensa</th>
      </tr>
    </thead>
    <tbody>`;

  ngItems.forEach((item) => {
    html += `<tr>
      <td>${formatDateVN(item.production_date)}</td>
      <td style="font-weight:bold; color:var(--navy);">${esc(item.po_number)}</td>
      <td>${esc(item.product_code)}</td>
      <td style="font-weight:600;">${esc(item.stage_name)}</td>
      <td>${item.ng_line > 0 ? `<span class="badge-ng">${item.ng_line}</span>` : `<span class="cell-empty">-</span>`}</td>
      <td>${item.ng_kho > 0 ? `<span class="badge-ngk">${item.ng_kho}</span>` : `<span class="cell-empty">-</span>`}</td>
    </tr>`;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
}

const formResolveNG = document.getElementById("form-resolve-ng");
if (formResolveNG) {
  formResolveNG.addEventListener("submit", async function (e) {
    e.preventDefault();
    const lotNumber = document.getElementById("ng-po-select").value;
    const currentStage = document.getElementById("ng-current-stage").value;
    const ngQty = parseInt(document.getElementById("ng-qty").value) || 0;
    const action = document.getElementById("ng-action").value;
    const returnStage = document.getElementById("ng-return-stage").value;

    if (!lotNumber || !currentStage || ngQty <= 0) {
      return notify("Vui lòng chọn đầy đủ LOT, Công đoạn có NG và Số lượng!");
    }
    if (action === "REWORK" && !returnStage) {
      return notify("Vui lòng chọn công đoạn trả về để làm lại (REWORK)!");
    }

    const actionText =
      action === "SCRAP"
        ? `BÁO HỦY (SCRAP) ${ngQty} sản phẩm`
        : `CHUYỂN LÀM LẠI (REWORK) ${ngQty} sản phẩm về công đoạn ${getStageNameById(returnStage)}`;

    if (
      !(await confirmDialog(
        `Xác nhận xử lý NG cho LOT ${lotNumber} tại ${getStageNameById(currentStage)}:\n➔ ${actionText}?`,
        { okText: "Xử lý" },
      ))
    ) {
      return;
    }

    try {
      const res = await apiFetch(`${API_BASE_URL}/api/ng/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lot_number: lotNumber,
          po_id: lotNumber,
          from_stage: currentStage,
          current_stage: currentStage,
          qty: ngQty,
          ng_qty: ngQty,
          action: action,
          return_stage: action === "REWORK" ? returnStage : null,
          user_id: currentUser?.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        notify("Đã cập nhật xử lý hàng NG thành công!");
        formResolveNG.reset();
        toggleReworkStage();
        await fetchMatrixReport();
        await loadNGDropdownsThorough();
        renderNGSummaryFromMatrix();
      } else {
        notify("Lỗi khi xử lý NG: " + (data.error || "API chưa phản hồi"));
      }
    } catch (err) {
      notify("Lỗi kết nối máy chủ API khi xử lý hàng NG!");
    }
  });
}

// ==========================================
// 5. BÁO CÁO MATRIX, TỔNG NG & XUẤT EXCEL CHUẨN
// ==========================================
function formatDateVN(dateStr) {
  if (!dateStr) return "-";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split("-");
    return `${d}/${m}/${y}`;
  }
  return dateStr;
}

// Ngày cấp mới lên đầu; cùng ngày thì Số LOT tăng dần (PO261119-01, -02, ...)
function compareLotRows(a, b) {
  const da = String(a.production_date || "");
  const db = String(b.production_date || "");
  if (da !== db) return da < db ? 1 : -1;
  return String(a.po_number || "").localeCompare(
    String(b.po_number || ""),
    "vi",
    {
      numeric: true,
    },
  );
}

// Danh sách Quản lý LOT: khi chưa tìm, chỉ hiện bấy nhiêu LOT mới nhất
const MATRIX_DEFAULT_LIMIT = 100;

function setLimitNote(container, noteId, shown, total) {
  let note = document.getElementById(noteId);
  if (!note) {
    note = document.createElement("div");
    note.id = noteId;
    note.className = "limit-note";
    container.parentNode.insertBefore(note, container);
  }
  if (shown < total) {
    note.textContent = `Đang hiện ${shown.toLocaleString("vi-VN")}/${total.toLocaleString("vi-VN")} LOT mới nhất. Nhập Số LOT, Mã hàng hoặc chọn ngày để xem LOT cũ hơn.`;
    note.classList.remove("hidden");
  } else {
    note.textContent = "";
    note.classList.add("hidden");
  }
}

// Bộ lọc bảng tiến độ gửi lên server (server chọn LOT, tối đa 1000).
// Mặc định (chưa lọc gì): LOT đang sản xuất + LOT vừa thay đổi trong 3 ngày, tối đa 500.
function getMatrixFilterParams() {
  const v = (id) => (document.getElementById(id)?.value || "").trim();
  const f = {
    from: v("search-date-from"),
    to: v("search-date-to"),
    lot: v("search-lot").toUpperCase(),
    code: v("search-code").toUpperCase(),
    status: v("search-status") || "ACTIVE",
  };
  const isDefault =
    f.status === "ACTIVE" && !f.from && !f.to && !f.lot && !f.code;
  const p = new URLSearchParams();
  p.set("scope", isDefault ? "active" : "all");
  p.set("limit", isDefault ? "500" : "1000");
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.lot) p.set("lot", f.lot);
  if (f.code) p.set("code", f.code);
  if (["WIP", "HAS_NG", "DONE", "SHIPPED"].includes(f.status))
    p.set("status", f.status);
  return p.toString();
}
let matrixServerKey = null; // bộ lọc của lần tải gần nhất
let matrixServerTotal = 0; // tổng số LOT khớp bộ lọc trên server
let matrixRefetchTimer = null;

async function fetchMatrixReport() {
  if (!currentUser || currentUser.role !== "ADMIN") return;
  // Cần lộ trình mã hàng để xếp cột theo luồng công việc
  if (productsCache.length === 0) await fetchProductsList();
  const key = getMatrixFilterParams();
  // Đang xem đúng bộ lọc này rồi: chỉ hỏi server "có gì mới không"
  const vq =
    currentMatrixData && matrixServerKey === key
      ? versionParam("matrix|" + key)
      : "";
  try {
    const response = await apiFetch(
      `${API_BASE_URL}/api/dashboard/matrix?${key}${vq}&t=${Date.now()}`,
      { cache: "no-store" },
    );
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.unchanged) return; // chưa có gì mới, giữ nguyên bảng
    if (!response.ok || !data.matrix) {
      showMatrixLoadError(data.error || `Máy chủ trả lỗi ${response.status}`);
      return;
    }
    // Người dùng đã đổi bộ lọc trong lúc chờ: bỏ kết quả cũ, lần tải mới sẽ vẽ
    if (key !== getMatrixFilterParams()) return;
    matrixServerKey = key;
    rememberVersion("matrix|" + key, data);

    buildMovesIndex(data.moves);
    const columns = globalStages;
    const rows = buildMatrixRows(data, columns);
    rows.sort(compareLotRows);
    matrixServerTotal = Math.max(Number(data.total) || 0, rows.length);
    currentMatrixData = { columns, rows };
    filterMatrix();
    renderPOManageTable();
    renderNGSummaryFromMatrix();
  } catch (error) {
    console.error("Lỗi tải bảng Matrix:", error);
    showMatrixLoadError("Không kết nối được máy chủ API");
  }
}

// Báo lỗi ngay trên bảng thay vì để "Đang tải..." mãi
function showMatrixLoadError(msg) {
  const html = `<p class="load-error">⚠ Không tải được dữ liệu bảng tiến độ: ${esc(msg)}. Bấm "Làm mới" để thử lại.</p>`;
  [
    "matrix-table-container",
    "ng-summary-list-container",
    "po-manage-container",
    "leader-report-container",
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.querySelector("table")) el.innerHTML = html;
  });
}

// Dựng dữ liệu từng LOT từ kết quả /api/dashboard/matrix (dùng chung cho Admin và Leader)
// NG theo vị trí: đỏ = đang giữ tại line, tím = đã chuyển về Kho NG Kensa
function ngBadges(st) {
  const line = Number(st?.ngLine) || 0;
  const kho = Number(st?.ngKho) || 0;
  if (!line && !kho) {
    const n = Number(st?.ng) || 0;
    return n > 0 ? `<span class="badge-ng">${n}</span>` : "";
  }
  return (
    (line > 0
      ? `<span class="badge-ng" title="Đang giữ tại line">${line}</span>`
      : "") +
    (line > 0 && kho > 0 ? " " : "") +
    (kho > 0
      ? `<span class="badge-ngk" title="Đã chuyển Kho NG Kensa">${kho}</span>`
      : "")
  );
}
function ngTooltip(st, stageName) {
  const line = Number(st?.ngLine) || 0;
  const kho = Number(st?.ngKho) || 0;
  const parts = [];
  if (line > 0) parts.push(`${line} đang giữ tại line`);
  if (kho > 0) parts.push(`${kho} đã về Kho NG Kensa`);
  return `NG tại ${stageName}: ${parts.join(", ") || Number(st?.ng) || 0}`;
}

function buildMatrixRows(data, columns) {
  return (data.matrix || []).map((row) => {
    const stages = {};
    let totalNgAcrossStages = 0;
    let totalWipAcrossStages = 0;
    const ngBreakdownList = [];

    columns.forEach((c) => {
      const colLower = c.id.toLowerCase();
      const goodQty = Number(row[`qty_${colLower}`]) || 0;
      const ngLine = Number(row[`ng_${colLower}`]) || 0; // NG đang giữ tại line
      const ngKho = Number(row[`ngk_${colLower}`]) || 0; // NG đã chuyển về Kho NG Kensa
      const ngQty = ngLine + ngKho;
      stages[c.id] = {
        good: goodQty,
        ng: ngQty,
        ngLine,
        ngKho,
        date: row[`date_${colLower}`],
      };
      totalWipAcrossStages += goodQty;
      totalNgAcrossStages += ngQty;
      if (ngQty > 0) {
        ngBreakdownList.push(`${c.stage_name}: ${ngQty}`);
      }
    });

    const scrapQty = Number(row.qty_scrap || 0);
    if (scrapQty > 0) {
      ngBreakdownList.push(`Đã hủy (SCRAP): ${scrapQty}`);
    }
    const apiTotalNg = Number(row.total_ng || row.qty_ng_total || 0);
    const finalTotalNg = Math.max(totalNgAcrossStages + scrapQty, apiTotalNg);

    return {
      production_date: row.production_date || "",
      po_number: row.lot_number || "",
      product_code: row.product_code || "",
      total_qty: Number(row.total_qty) || 0,
      finished_qty: Number(row.qty_done) || 0,
      shipped_qty: Number(row.qty_shipped) || 0,
      wip_qty: totalWipAcrossStages,
      total_ng: finalTotalNg,
      ng_breakdown: ngBreakdownList.join(", "),
      stages,
    };
  });
}

window.setQuickDateFilter = function (mode) {
  const fromEl = document.getElementById("search-date-from");
  const toEl = document.getElementById("search-date-to");
  if (!fromEl || !toEl) return;

  const now = new Date();
  const todayStr = now.toISOString().split("T")[0];

  if (mode === "TODAY") {
    fromEl.value = todayStr;
    toEl.value = todayStr;
  } else if (mode === "7DAYS") {
    const past = new Date(now);
    past.setDate(now.getDate() - 6);
    fromEl.value = past.toISOString().split("T")[0];
    toEl.value = todayStr;
  } else if (mode === "MONTH") {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const tzOffset = firstDay.getTimezoneOffset() * 60000;
    fromEl.value = new Date(firstDay - tzOffset).toISOString().split("T")[0];
    toEl.value = todayStr;
  } else {
    fromEl.value = "";
    toEl.value = "";
  }
  filterMatrix();
};

window.clearMatrixFilters = function () {
  if (document.getElementById("search-date-from"))
    document.getElementById("search-date-from").value = "";
  if (document.getElementById("search-date-to"))
    document.getElementById("search-date-to").value = "";
  if (document.getElementById("search-code"))
    document.getElementById("search-code").value = "";
  if (document.getElementById("search-lot"))
    document.getElementById("search-lot").value = "";
  if (document.getElementById("search-status"))
    document.getElementById("search-status").value = "ACTIVE";
  filterMatrix();
};

window.toggleMatrixFilters = function () {
  const panel = document.querySelector("#tab-matrix .filter-panel");
  if (!panel) return;
  const on = panel.classList.toggle("show-extra");
  document
    .getElementById("btn-toggle-filter")
    ?.setAttribute("aria-pressed", on);
};

// Điện thoại: ô KPI ẩn mặc định, bấm "Số tổng" mới hiện
window.toggleMatrixKPI = function () {
  const tab = document.getElementById("tab-matrix");
  if (!tab) return;
  const on = tab.classList.toggle("show-kpi");
  document.getElementById("btn-toggle-kpi")?.setAttribute("aria-pressed", on);
};

// Gõ ô Mã/LOT: chờ 150ms mới dựng lại bảng cho đỡ khựng
let matrixTypeTimer = null;
window.scheduleMatrixFilter = function () {
  clearTimeout(matrixTypeTimer);
  matrixTypeTimer = setTimeout(filterMatrix, 150);
};

window.filterMatrix = function () {
  clearTimeout(matrixTypeTimer);
  // Bộ lọc khác lần tải trước: hẹn tải lại từ server (gõ liên tục chỉ gọi 1 lần)
  if (
    currentUser?.role === "ADMIN" &&
    matrixServerKey !== null &&
    getMatrixFilterParams() !== matrixServerKey
  ) {
    clearTimeout(matrixRefetchTimer);
    matrixRefetchTimer = setTimeout(fetchMatrixReport, 400);
  }
  if (!currentMatrixData) return;
  const dateFrom = document.getElementById("search-date-from")?.value || "";
  const dateTo = document.getElementById("search-date-to")?.value || "";
  const lotVal = (document.getElementById("search-lot")?.value || "")
    .trim()
    .toUpperCase();
  const codeVal = (document.getElementById("search-code")?.value || "")
    .trim()
    .toUpperCase();
  const statusVal = document.getElementById("search-status")?.value || "ALL";
  // So khớp bỏ gạch/chấm; mã trùng hẳn (chọn từ ▾) thì chỉ lấy đúng mã đó
  const lotKey = normKey(lotVal);
  const codeKey = normKey(codeVal);
  const codeExact =
    !!codeKey &&
    currentMatrixData.rows.some((r) => normKey(r.product_code) === codeKey);

  filteredMatrixRows = currentMatrixData.rows.filter((r) => {
    let matchDate = true;
    if (dateFrom && r.production_date && r.production_date < dateFrom) {
      matchDate = false;
    }
    if (dateTo && r.production_date && r.production_date > dateTo) {
      matchDate = false;
    }
    if ((dateFrom || dateTo) && !r.production_date) {
      matchDate = false;
    }

    const matchLot = !lotKey || normKey(r.po_number).includes(lotKey);
    const matchCode =
      !codeKey ||
      (codeExact
        ? normKey(r.product_code) === codeKey
        : normKey(r.product_code).includes(codeKey));

    let matchStatus = true;
    if (statusVal === "WIP") {
      matchStatus = r.wip_qty > 0;
    } else if (statusVal === "HAS_NG") {
      matchStatus = r.total_ng > 0;
    } else if (statusVal === "DONE") {
      matchStatus = r.finished_qty > 0 && r.wip_qty === 0;
    } else if (statusVal === "SHIPPED") {
      matchStatus = r.shipped_qty > 0;
    }

    return matchDate && matchLot && matchCode && matchStatus;
  });

  renderMatrixKPIs(filteredMatrixRows);
  // Server đã giới hạn số LOT; báo khi còn LOT khớp bộ lọc mà chưa tải
  const container = document.getElementById("matrix-table-container");
  if (container) {
    const loaded = currentMatrixData.rows.length;
    setLimitNote(
      container,
      "matrix-limit-note",
      filteredMatrixRows.length,
      filteredMatrixRows.length +
        (matrixServerTotal > loaded ? matrixServerTotal - loaded : 0),
    );
  }
  renderMatrixTable(filteredMatrixRows);
};

function renderMatrixKPIs(rows) {
  const kpiBar = document.getElementById("matrix-kpi-bar");
  const breakdownBar = document.getElementById("stage-ng-breakdown");
  if (!kpiBar || !currentMatrixData) return;

  const totalLots = rows.length;
  let sumTotalQty = 0;
  let sumWipQty = 0;
  let sumDoneQty = 0;
  let sumTotalNG = 0;
  const stageNgTotals = {};

  currentMatrixData.columns.forEach((c) => {
    stageNgTotals[c.id] = { name: c.stage_name, ng: 0 };
  });

  rows.forEach((r) => {
    sumTotalQty += r.total_qty;
    sumWipQty += r.wip_qty;
    sumDoneQty += r.finished_qty;
    sumTotalNG += r.total_ng;
    currentMatrixData.columns.forEach((c) => {
      const ngVal = r.stages[c.id]?.ng || 0;
      stageNgTotals[c.id].ng += ngVal;
    });
  });

  const ngRate =
    sumTotalQty > 0 ? ((sumTotalNG / sumTotalQty) * 100).toFixed(2) : "0.00";

  kpiBar.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Số LOT hiển thị</div>
      <div class="kpi-value">${totalLots.toLocaleString("vi-VN")} <small>LOT</small></div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Tổng SL Cấp Phát</div>
      <div class="kpi-value">${sumTotalQty.toLocaleString("vi-VN")}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Đang Chạy (Tồn WIP)</div>
      <div class="kpi-value" style="color:#0284c7;">${sumWipQty.toLocaleString("vi-VN")}</div>
    </div>
    <div class="kpi-card kpi-card-ng">
      <div class="kpi-label">Tổng Hàng NG (Toàn Công Đoạn)</div>
      <div class="kpi-value" style="color:var(--maroon);">
        ${sumTotalNG.toLocaleString("vi-VN")}
        <span class="kpi-sub-badge">${ngRate}%</span>
      </div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Đã Nhập KHO (Hoàn Thành)</div>
      <div class="kpi-value" style="color:var(--green);">${sumDoneQty.toLocaleString("vi-VN")}</div>
    </div>
  `;

  if (breakdownBar) {
    const activeNgStages = Object.values(stageNgTotals).filter(
      (item) => item.ng > 0,
    );
    if (activeNgStages.length > 0) {
      breakdownBar.classList.remove("hidden");
      breakdownBar.innerHTML =
        `<strong>Chi tiết Hàng NG theo công đoạn:</strong> ` +
        activeNgStages
          .map(
            (st) =>
              `<span class="ng-stage-chip">${esc(st.name)}: <strong>${st.ng}</strong></span>`,
          )
          .join(" ");
    } else {
      breakdownBar.classList.add("hidden");
      breakdownBar.innerHTML = "";
    }
  }
}

// Chỉ giữ công đoạn có số liệu (OK hoặc NG) trong các dòng đang hiển thị.
// ==========================================
// LỊCH SỬ NHẬN / CHUYỂN ĐI THEO TỪNG Ô (LOT × công đoạn) — dữ liệu `moves` của /api/dashboard/matrix
// ==========================================
let movesFrom = {}; // "LOT|STAGE" -> các giao dịch đi ra từ STAGE (kể cả STAGE_NG, STAGE_NGK)
let movesTo = {}; // "LOT|STAGE" -> các giao dịch đi vào STAGE

function buildMovesIndex(moves) {
  movesFrom = {};
  movesTo = {};
  (moves || []).forEach((m) => {
    const from = String(m.from_stage || "").toUpperCase();
    const to = String(m.to_stage || "").toUpperCase();
    (movesFrom[`${m.po_id}|${from}`] =
      movesFrom[`${m.po_id}|${from}`] || []).push(m);
    (movesTo[`${m.po_id}|${to}`] = movesTo[`${m.po_id}|${to}`] || []).push(m);
  });
}
function lotMovesFrom(lot, stage, types) {
  const list = movesFrom[`${lot}|${String(stage).toUpperCase()}`] || [];
  return types ? list.filter((m) => types.includes(m.type)) : list;
}
function lotMovesTo(lot, stage, types) {
  const list = movesTo[`${lot}|${String(stage).toUpperCase()}`] || [];
  return types ? list.filter((m) => types.includes(m.type)) : list;
}
// LOT từng có giao dịch ở công đoạn này (đã nhận / đã chuyển / có NG)
function lotHasStageHistory(lot, stage) {
  const id = String(stage).toUpperCase();
  return (
    lotMovesFrom(lot, id).length > 0 ||
    lotMovesTo(lot, id).length > 0 ||
    lotMovesFrom(lot, `${id}_NG`).length > 0 ||
    lotMovesFrom(lot, `${id}_NGK`).length > 0
  );
}

// "2026-11-24 03:05:00" (giờ UTC trong D1) -> "24/11/2026 10:05" giờ VN
function formatDateTimeVN(dbTime, short = false) {
  if (!dbTime) return "";
  try {
    const parts = {};
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour12: false,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(String(dbTime).replace(" ", "T") + "Z"))
      .forEach((p) => (parts[p.type] = p.value));
    const date = short
      ? `${parts.day}/${parts.month}`
      : `${parts.day}/${parts.month}/${parts.year}`;
    return `${date} ${parts.hour}:${parts.minute}`;
  } catch (e) {
    return String(dbTime);
  }
}

// Tên dễ đọc cho mọi loại "công đoạn" trong sổ cái
function stageDisplayName(stageId) {
  const id = String(stageId || "").toUpperCase();
  if (!id) return "-";
  if (id === "THANH_PHAM" || id === "THÀNH_PHẨM") return "Kho thành phẩm";
  if (id === "DA_GIAO") return "Đã giao khách";
  if (id === "SCRAP_NG") return "Tiêu hủy";
  if (id === "KHO_NG") return "NG (giữ tại line)";
  if (id === "DELETED") return "Đã xóa";
  if (id.endsWith("_NGK"))
    return `Kho NG Kensa (NG ${getStageNameById(id.slice(0, -4))})`;
  if (id.endsWith("_NG")) return `NG ${getStageNameById(id.slice(0, -3))}`;
  return getStageNameById(id);
}

function moveLine(m, text) {
  const who = m.by_name ? ` (${m.by_name})` : "";
  return `• ${formatDateTimeVN(m.timestamp, true)} · ${text}${who}`;
}

// Tooltip ô OK: đang tồn + từng lần nhận vào + từng lần chuyển đi (mỗi lần 1 dòng)
function okCellTooltip(row, col, goodVal, stg, stageHrs) {
  const lines = [];
  if (goodVal > 0) {
    let now =
      `Đang tồn ${goodVal}` +
      (stg && stg.date ? ` · cập nhật ${formatDateTimeVN(stg.date)}` : "");
    if (stageHrs > 0)
      now += ` · ${goodVal} pcs × ${formatHours(stageHrs)} = ${formatHours(goodVal * stageHrs)}`;
    lines.push(now);
  }
  const received = lotMovesTo(row.po_number, col.id, ["PASS", "REWORK"]);
  if (received.length) {
    lines.push("Đã nhận:");
    received.forEach((m) =>
      lines.push(
        moveLine(
          m,
          m.type === "REWORK"
            ? `Nhận ${m.qty} làm lại từ ${stageDisplayName(m.from_stage)}`
            : `Nhận ${m.qty} từ ${stageDisplayName(m.from_stage)}`,
        ),
      ),
    );
  }
  const sent = lotMovesFrom(row.po_number, col.id, ["PASS"]);
  if (sent.length) {
    lines.push("Đã chuyển đi:");
    sent.forEach((m) =>
      lines.push(
        moveLine(m, `Chuyển ${m.qty} → ${stageDisplayName(m.to_stage)}`),
      ),
    );
  }
  return lines.length ? lines.join("\n") : "Chưa thao tác";
}

// Tooltip ô NG: tình trạng hiện tại + từng lần ghi nhận NG / chuyển kho / Kensa xử lý
function ngCellTooltip(row, col, stg) {
  const lines = [];
  const ngNow = Number(stg?.ng) || 0;
  if (ngNow > 0) lines.push(ngTooltip(stg, col.stage_name));
  const id = String(col.id).toUpperCase();
  const recorded = lotMovesFrom(row.po_number, id, ["NG"]);
  if (recorded.length) {
    lines.push("Đã ghi nhận NG:");
    recorded.forEach((m) => lines.push(moveLine(m, `Ghi nhận ${m.qty} NG`)));
  }
  const transferred = lotMovesFrom(row.po_number, `${id}_NG`, ["NG_TRANSFER"]);
  if (transferred.length) {
    lines.push("Đã chuyển Kho NG Kensa:");
    transferred.forEach((m) => lines.push(moveLine(m, `Chuyển ${m.qty} NG`)));
  }
  const resolved = [
    ...lotMovesFrom(row.po_number, `${id}_NG`, ["REWORK", "SCRAP"]),
    ...lotMovesFrom(row.po_number, `${id}_NGK`, ["REWORK", "SCRAP"]),
  ].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  if (resolved.length) {
    lines.push("Kensa xử lý:");
    resolved.forEach((m) =>
      lines.push(
        moveLine(
          m,
          m.type === "SCRAP"
            ? `Hủy ${m.qty}`
            : `Trả ${m.qty} về ${stageDisplayName(m.to_stage)} làm lại`,
        ),
      ),
    );
  }
  return lines.join("\n");
}

// Ô "-" nhưng có lịch sử: vẫn rê chuột xem được
function emptyCellHtml(tip) {
  return tip && tip !== "Chưa thao tác"
    ? `<span class="cell-history">-</span>`
    : `<span class="cell-empty">-</span>`;
}

function getActiveColumns(rows) {
  if (!currentMatrixData) return [];
  const active = currentMatrixData.columns.filter((c) =>
    rows.some((r) => {
      const st = r.stages[c.id];
      if (st && (st.good > 0 || st.ng > 0)) return true;
      // Đã có hàng đi qua (đã chuyển hết) thì vẫn hiện cột để rà lịch sử
      return lotHasStageHistory(r.po_number, c.id);
    }),
  );
  return orderColumnsByRouting(active, rows);
}

// Xếp cột công đoạn theo LUỒNG CÔNG VIỆC (lộ trình) của các mã hàng đang hiện,
// không theo thứ tự chung của tab Quản Lý Công Đoạn. VD lộ trình KHO → Nhiệt luyện → MNC.
// Nhiều mã hàng: gộp các lộ trình, giữ quan hệ trước/sau. Công đoạn ngoài lộ trình xếp cuối.
function orderColumnsByRouting(cols, rows) {
  const routes = [];
  const seenCodes = new Set();
  (rows || []).forEach((r) => {
    const code = String(r.product_code || "").toUpperCase();
    if (!code || seenCodes.has(code)) return;
    seenCodes.add(code);
    const p = productsCache.find(
      (x) => String(x.product_code || "").toUpperCase() === code,
    );
    if (!p) return;
    try {
      const steps =
        typeof p.routing_map === "string"
          ? JSON.parse(p.routing_map)
          : p.routing_map || [];
      const ids = steps
        .slice()
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((s) => String(s.stage_id || "").toUpperCase())
        .filter(Boolean);
      if (ids.length) routes.push(ids);
    } catch (e) {}
  });
  if (routes.length === 0) return cols;

  // Gộp các lộ trình thành 1 thứ tự chung
  const merged = [];
  routes.forEach((ids) => {
    ids.forEach((id, i) => {
      if (merged.includes(id)) return;
      // công đoạn đứng trước / đứng sau gần nhất đã có trong danh sách
      let prevIdx = -1;
      for (let k = i - 1; k >= 0; k--) {
        prevIdx = merged.indexOf(ids[k]);
        if (prevIdx !== -1) break;
      }
      let nextIdx = -1;
      for (let k = i + 1; k < ids.length; k++) {
        nextIdx = merged.indexOf(ids[k]);
        if (nextIdx !== -1) break;
      }
      // Ưu tiên chèn sát trước công đoạn đứng sau (giữ nguyên thứ tự các lộ trình đã gộp),
      // nếu không được thì chèn ngay sau công đoạn đứng trước, cuối cùng là cuối danh sách.
      if (nextIdx !== -1 && nextIdx > prevIdx) merged.splice(nextIdx, 0, id);
      else if (prevIdx !== -1) merged.splice(prevIdx + 1, 0, id);
      else merged.push(id);
    });
  });

  const rank = (c) => {
    const i = merged.indexOf(String(c.id).toUpperCase());
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const globalIdx = new Map(cols.map((c, i) => [c.id, i]));
  return cols
    .slice()
    .sort(
      (a, b) => rank(a) - rank(b) || globalIdx.get(a.id) - globalIdx.get(b.id),
    );
}

// Tổng giờ chuẩn của LOT = Tổng SL x tổng giờ/pcs của lộ trình
function lotHoursInfo(row) {
  const t = getRoutingTimes(row.product_code);
  return {
    hasAny: t.hasAny,
    hours: t.hasAny ? row.total_qty * t.totalPerPcs : 0,
    missing: t.missing,
    perStage: t.perStage,
  };
}

// Bảng có 2 hàng tiêu đề (tên công đoạn / OK-NG): hàng 2 phải dính ngay dưới hàng 1
function stickySecondHeaderRow(table) {
  if (!table) return;
  const rows = table.querySelectorAll("thead tr");
  if (rows.length < 2) return;
  const h =
    rows[0].querySelector("th:not([rowspan])")?.getBoundingClientRect()
      .height || rows[0].getBoundingClientRect().height / 2;
  if (!h) return; // bảng đang ẩn (vẽ ngầm): lần vẽ sau khi tab hiện sẽ đo lại
  rows[1]
    .querySelectorAll("th")
    .forEach((th) => (th.style.top = `${Math.round(h)}px`));
}

function renderMatrixTable(rows) {
  const container = document.getElementById("matrix-table-container");
  if (!currentMatrixData || !container) return;
  const activeCols = getActiveColumns(rows);

  let tableHTML = `<table class="matrix-table" id="export-table"><thead><tr>`;
  tableHTML += `<th rowspan="2" class="col-hide-phone" style="vertical-align: middle;">Ngày Cấp</th>`;
  tableHTML += `<th rowspan="2" class="col-lot" style="vertical-align: middle;">Số LOT</th>`;
  tableHTML += `<th rowspan="2" class="col-code" style="vertical-align: middle;">Mã Hàng</th>`;
  tableHTML += `<th rowspan="2" class="col-hide-phone" style="vertical-align: middle;">Tổng SL</th>`;
  tableHTML += `<th rowspan="2" class="col-hours" style="vertical-align: middle;" title="Tổng SL × tổng thời gian công đoạn/pcs">Tổng giờ</th>`;

  activeCols.forEach((col) => {
    const bg = LINE_COLORS[col.line_id] || "#edf2f7";
    tableHTML += `<th colspan="2" style="background-color: ${bg}; border-bottom:1px solid #ccc; text-align:center;">${esc(col.stage_name)}</th>`;
  });

  tableHTML += `<th rowspan="2" style="vertical-align: middle; background:#fff1f2; color:var(--maroon);">TỔNG NG</th>`;
  tableHTML += `<th rowspan="2" style="vertical-align: middle; background:#ecfdf5; color:var(--green);">KHO (OK)</th>`;
  tableHTML += `<th rowspan="2" style="vertical-align: middle; background:#eff6ff; color:#1d4ed8;">ĐÃ XUẤT</th>`;
  tableHTML += `</tr><tr>`;

  activeCols.forEach((col) => {
    const bg = LINE_COLORS[col.line_id] || "#edf2f7";
    tableHTML += `<th style="background-color: ${bg}; color: #22835a; font-size:11px;">OK</th>`;
    tableHTML += `<th style="background-color: ${bg}; color: #a52e3b; font-size:11px; border-right: 2px solid rgba(0,0,0,0.08);">NG</th>`;
  });
  tableHTML += `</tr></thead><tbody>`;

  if (rows.length === 0) {
    tableHTML += `<tr><td colspan="${activeCols.length * 2 + 8}" style="text-align: center; padding: 24px;">Không tìm thấy dữ liệu phù hợp với bộ lọc.</td></tr>`;
  }

  let sumTotal = 0;
  let sumAllNG = 0;
  let sumKho = 0;
  let sumShipped = 0;
  const colSums = {};
  activeCols.forEach((c) => {
    colSums[c.id] = { good: 0, ng: 0 };
  });

  let sumHours = 0;
  rows.forEach((row) => {
    sumTotal += row.total_qty;
    sumAllNG += row.total_ng;
    sumKho += row.finished_qty;
    sumShipped += row.shipped_qty || 0;
    const hi = lotHoursInfo(row);
    sumHours += hi.hours;
    let hoursCell = `<td class="col-hours"><span class="cell-empty">-</span></td>`;
    if (hi.hasAny) {
      const star = hi.missing.length ? "*" : "";
      const tip = hi.missing.length
        ? `Chưa có thời gian: ${hi.missing.join(", ")}`
        : `${row.total_qty} pcs × ${formatHours(hi.hours / (row.total_qty || 1))}/pcs`;
      hoursCell = `<td class="col-hours has-tooltip" data-time="${esc(tip)}">${esc(formatHours(hi.hours))}${star}</td>`;
    }

    tableHTML += `<tr>
      <td class="col-hide-phone">${formatDateVN(row.production_date)}</td>
      <td class="col-lot" style="font-weight:bold; color:var(--navy);">${esc(row.po_number)}</td>
      <td class="col-code" style="font-weight:600;">${esc(row.product_code)}</td>
      <td class="col-hide-phone" style="font-weight:bold;">${row.total_qty}</td>
      ${hoursCell}`;

    activeCols.forEach((col) => {
      const stg = row.stages[col.id];
      const bg = LINE_COLORS[col.line_id] || "transparent";
      const goodVal = stg ? stg.good : 0;
      const ngVal = stg ? stg.ng : 0;
      colSums[col.id].good += goodVal;
      colSums[col.id].ng += ngVal;

      // Ô OK: đang tồn + từng lần nhận vào + từng lần chuyển đi
      const stageHrs = hi.perStage[String(col.id).toUpperCase()] || 0;
      const okTip = okCellTooltip(row, col, goodVal, stg, stageHrs);
      tableHTML += `<td class="has-tooltip tip-multi" data-time="${esc(okTip)}" style="background-color: ${bg}; text-align:center;">${goodVal > 0 ? `<span class="badge-good">${goodVal}</span>` : emptyCellHtml(okTip)}</td>`;

      // Ô NG: đỏ = tại line, tím = Kho NG Kensa, kèm từng lần ghi nhận / chuyển kho / xử lý
      const ngTip = ngCellTooltip(row, col, stg);
      const ngAttrs = ngTip
        ? ` class="has-tooltip tip-multi" data-time="${esc(ngTip)}"`
        : "";
      tableHTML += `<td${ngAttrs} style="background-color: ${bg}; text-align:center; border-right: 2px solid rgba(0,0,0,0.08);">${ngVal > 0 ? ngBadges(stg) : emptyCellHtml(ngTip)}</td>`;
    });

    if (row.total_ng > 0) {
      const ngRateLot =
        row.total_qty > 0
          ? ((row.total_ng / row.total_qty) * 100).toFixed(1)
          : 0;
      tableHTML += `<td class="has-tooltip" data-time="${esc(row.ng_breakdown || "Tổng NG")} (${ngRateLot}%)" style="background:#fff1f2; font-weight:bold; color:var(--maroon);">
        <span class="badge-ng" style="font-size:12px;">${row.total_ng}</span>
      </td>`;
    } else {
      tableHTML += `<td style="background:#fff1f2; color:#94a3b8;">0</td>`;
    }

    tableHTML += `<td style="background:#ecfdf5; font-weight:bold; color:var(--green);">${row.finished_qty > 0 ? row.finished_qty : "-"}</td>`;
    tableHTML += `<td style="background:#eff6ff; font-weight:bold; color:#1d4ed8;">${row.shipped_qty > 0 ? row.shipped_qty : "-"}</td></tr>`;
  });

  tableHTML += `</tbody>`;

  if (rows.length > 0) {
    tableHTML += `<tfoot><tr class="matrix-tfoot-row">
      <td colspan="3" style="text-align:right; font-weight:bold;">TỔNG CỘNG (${rows.length} LOT):</td>
      <td style="font-weight:bold;">${sumTotal}</td>
      <td class="col-hours" style="font-weight:bold;">${sumHours > 0 ? esc(formatHours(sumHours)) : "-"}</td>`;

    activeCols.forEach((col) => {
      const s = colSums[col.id];
      tableHTML += `<td style="font-weight:bold; color:#22835a;">${s.good > 0 ? s.good : 0}</td>`;
      tableHTML += `<td style="font-weight:bold; color:#a52e3b; border-right: 2px solid rgba(0,0,0,0.08);">${s.ng > 0 ? s.ng : 0}</td>`;
    });

    tableHTML += `<td style="font-weight:bold; color:var(--maroon); background:#ffe4e6;">${sumAllNG}</td>`;
    tableHTML += `<td style="font-weight:bold; color:var(--green); background:#d1fae5;">${sumKho}</td>`;
    tableHTML += `<td style="font-weight:bold; color:#1d4ed8; background:#dbeafe;">${sumShipped}</td>`;
    tableHTML += `</tr></tfoot>`;
  }

  tableHTML += `</table>`;
  container.innerHTML = tableHTML;
  stickySecondHeaderRow(container.querySelector("table"));
}

window.exportMatrixExcel = function () {
  if (!currentMatrixData || !filteredMatrixRows) {
    return notify("Chưa có dữ liệu báo cáo để xuất!");
  }

  const dateFrom =
    document.getElementById("search-date-from")?.value || "Tất cả";
  const dateTo = document.getElementById("search-date-to")?.value || "Tất cả";
  const codeFilter = document.getElementById("search-code")?.value || "Tất cả";
  const lotFilter = document.getElementById("search-lot")?.value || "Tất cả";
  const cols = getActiveColumns(filteredMatrixRows);
  const totalTableCols = cols.length * 2 + 8;

  let sumTotal = 0;
  let sumAllNG = 0;
  let sumKho = 0;
  let sumShipped = 0;
  const colSums = {};
  cols.forEach((c) => {
    colSums[c.id] = { good: 0, ng: 0 };
  });

  let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
  <head>
    <meta charset="UTF-8">
    <style>
      table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; }
      th, td { border: 1px solid #333333; padding: 6px 8px; text-align: center; vertical-align: middle; }
      .title { font-size: 14pt; font-weight: bold; color: #193958; border: none; text-align: left; }
      .subtitle { font-size: 10pt; color: #333333; border: none; text-align: left; }
      .th-main { background-color: #193958; color: #ffffff; font-weight: bold; }
      .th-ok { background-color: #e8f5e9; color: #1b5e20; font-weight: bold; }
      .th-ng { background-color: #ffebee; color: #b71c1c; font-weight: bold; }
      .td-ng-active { background-color: #ffebee; color: #b71c1c; font-weight: bold; }
      .td-total-ng { background-color: #fff1f2; color: #a52e3b; font-weight: bold; }
      .td-kho { background-color: #ecfdf5; color: #22835a; font-weight: bold; }
      .tfoot-row td { background-color: #edf2f7; font-weight: bold; }
    </style>
  </head>
  <body>
    <table>
      <tr><td colspan="${totalTableCols}" class="title">BÁO CÁO TIẾN ĐỘ SẢN XUẤT (WIP) &amp; TỔNG HỢP HÀNG LỖI (NG)</td></tr>
      <tr><td colspan="${totalTableCols}" class="subtitle">Thời gian lọc: Từ ${formatDateVN(dateFrom)} đến ${formatDateVN(dateTo)} | Mã hàng: ${codeFilter} | Số LOT: ${lotFilter} | Ngày xuất: ${new Date().toLocaleString("vi-VN")}</td></tr>
      <tr><td colspan="${totalTableCols}" style="border:none;"></td></tr>
      <thead>
        <tr>
          <th rowspan="2" class="th-main">Ngày Cấp</th>
          <th rowspan="2" class="th-main">Số LOT</th>
          <th rowspan="2" class="th-main">Mã Hàng</th>
          <th rowspan="2" class="th-main">Tổng SL</th>
          <th rowspan="2" class="th-main">Tổng giờ (h)</th>`;

  cols.forEach((col) => {
    html += `<th colspan="2" class="th-main">${esc(col.stage_name)}</th>`;
  });

  html += `<th rowspan="2" class="th-ng">TỔNG NG</th>
          <th rowspan="2" class="th-ok">KHO (OK)</th>
          <th rowspan="2" class="th-ok">ĐÃ GIAO</th>
        </tr>
        <tr>`;

  cols.forEach(() => {
    html += `<th class="th-ok">OK</th><th class="th-ng">NG</th>`;
  });

  html += `</tr></thead><tbody>`;

  let sumHours = 0;
  filteredMatrixRows.forEach((row) => {
    sumTotal += row.total_qty;
    sumAllNG += row.total_ng;
    sumKho += row.finished_qty;
    sumShipped += row.shipped_qty || 0;
    const hi = lotHoursInfo(row);
    sumHours += hi.hours;

    html += `<tr>
      <td>${formatDateVN(row.production_date)}</td>
      <td style="font-weight:bold;">${esc(row.po_number)}</td>
      <td>${esc(row.product_code)}</td>
      <td style="font-weight:bold;">${row.total_qty}</td>
      <td>${hi.hasAny ? Number(hi.hours.toFixed(2)) : ""}</td>`;

    cols.forEach((col) => {
      const stg = row.stages[col.id];
      const goodVal = stg ? stg.good : 0;
      const ngVal = stg ? stg.ng : 0;
      colSums[col.id].good += goodVal;
      colSums[col.id].ng += ngVal;

      html += `<td>${goodVal}</td>`;
      html += `<td class="${ngVal > 0 ? "td-ng-active" : ""}">${ngVal}</td>`;
    });

    html += `<td class="td-total-ng">${row.total_ng}</td>`;
    html += `<td class="td-kho">${row.finished_qty}</td>`;
    html += `<td class="td-kho">${row.shipped_qty || 0}</td></tr>`;
  });

  html += `</tbody><tfoot>
    <tr class="tfoot-row">
      <td colspan="3" style="text-align:right;">TỔNG CỘNG (${filteredMatrixRows.length} LOT):</td>
      <td>${sumTotal}</td>
      <td>${Number(sumHours.toFixed(2))}</td>`;

  cols.forEach((col) => {
    html += `<td>${colSums[col.id].good}</td>`;
    html += `<td class="td-ng-active">${colSums[col.id].ng}</td>`;
  });

  html += `<td class="td-total-ng">${sumAllNG}</td>
      <td class="td-kho">${sumKho}</td>
      <td class="td-kho">${sumShipped}</td>
    </tr>
  </tfoot></table></body></html>`;

  const blob = new Blob(["\uFEFF" + html], {
    type: "application/vnd.ms-excel;charset=utf-8;",
  });
  const link = document.createElement("a");
  const fileSuffix = codeFilter !== "Tất cả" ? `_${codeFilter}` : "";
  link.href = URL.createObjectURL(blob);
  link.download = `Bao_Cao_San_Xuat_WIP${fileSuffix}_${new Date().toISOString().split("T")[0]}.xls`;
  link.click();
};

window.exportMatrixCSV = function () {
  if (!currentMatrixData || !filteredMatrixRows) {
    return notify("Chưa có dữ liệu để xuất CSV!");
  }
  const cols = getActiveColumns(filteredMatrixRows);
  const headers = ["Ngày Cấp", "Số LOT", "Mã Hàng", "Tổng SL", "Tổng giờ (h)"];
  cols.forEach((c) => {
    headers.push(`${c.stage_name} (OK)`);
    headers.push(`${c.stage_name} (NG)`);
  });
  headers.push("TỔNG NG", "KHO (OK)", "ĐÃ GIAO");

  let csv = "\uFEFF" + headers.map((h) => `"${h}"`).join(",") + "\n";

  filteredMatrixRows.forEach((row) => {
    const line = [
      formatDateVN(row.production_date),
      row.po_number,
      row.product_code,
      row.total_qty,
      (() => {
        const hi = lotHoursInfo(row);
        return hi.hasAny ? Number(hi.hours.toFixed(2)) : "";
      })(),
    ];
    cols.forEach((c) => {
      const stg = row.stages[c.id];
      line.push(stg ? stg.good : 0);
      line.push(stg ? stg.ng : 0);
    });
    line.push(row.total_ng, row.finished_qty, row.shipped_qty || 0);
    csv +=
      line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",") + "\n";
  });

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `Bao_Cao_WIP_${new Date().toISOString().split("T")[0]}.csv`;
  link.click();
};

window.exportExcel = window.exportMatrixExcel;

// ==========================================
// 6. LỊCH SỬ GIAO DỊCH & XUẤT EXCEL LỊCH SỬ
// ==========================================
let filteredAdminHistory = [];
let historyHasMore = false; // server còn giao dịch cũ hơn chưa tải
let historyServerKey = null;
let historyRefetchTimer = null;

// Màn đang xem lịch sử: admin (tab Lịch sử) hoặc leader (kể cả admin xem màn line)
function historyRole() {
  return currentUser?.role === "ADMIN" && !adminViewLine ? "admin" : "leader";
}

// Ngày theo giờ VN dạng YYYY-MM-DD, lùi `back` ngày
function vnDateStr(back = 0) {
  const d = new Date(Date.now() + 7 * 3600 * 1000 - back * 86400000);
  return d.toISOString().slice(0, 10);
}

// Lần đầu mở: mặc định 7 ngày gần nhất (xem cũ hơn thì chọn ngày hoặc gõ Số LOT / mã hàng)
function ensureHistoryDefaultDates(role) {
  const isLd = role === "leader";
  const fromEl = document.getElementById(isLd ? "hist-date-from-ld" : "hist-date-from");
  const toEl = document.getElementById(isLd ? "hist-date-to-ld" : "hist-date-to");
  if (!fromEl || !toEl || fromEl.dataset.init) return;
  fromEl.dataset.init = "1";
  if (!fromEl.value && !toEl.value) {
    fromEl.value = vnDateStr(6);
    toEl.value = vnDateStr(0);
  }
}

// Bộ lọc gửi lên server (lọc ở server nên tìm được cả giao dịch cũ)
function getHistoryParams(role) {
  const isLd = role === "leader";
  const v = (id) => (document.getElementById(id)?.value || "").trim();
  const p = new URLSearchParams();
  const from = v(isLd ? "hist-date-from-ld" : "hist-date-from");
  const to = v(isLd ? "hist-date-to-ld" : "hist-date-to");
  const stage = v(isLd ? "hist-stage-ld" : "hist-stage");
  const type = isLd ? "" : v("hist-type");
  const q = v(isLd ? "hist-keyword-ld" : "hist-keyword").toUpperCase();
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (stage) p.set("stage", stage);
  if (type) p.set("type", type);
  if (q) p.set("q", q);
  if (isLd && adminViewLine) p.set("line", adminViewLine);
  p.set("limit", "500");
  return `${role}|${p.toString()}`;
}

async function fetchHistoryLog(append = false) {
  const role = historyRole();
  ensureHistoryDefaultDates(role);
  const key = getHistoryParams(role);
  let qs = key.slice(key.indexOf("|") + 1);
  if (append && historyLogCache.length > 0) {
    const last = historyLogCache[historyLogCache.length - 1];
    qs += `&before=${encodeURIComponent(`${last.timestamp}|${last.id}`)}`;
  }
  try {
    const res = await apiFetch(`${API_BASE_URL}/api/history?${qs}&t=${Date.now()}`, {
      cache: "no-store",
    });
    const result = await res.json();
    if (key !== getHistoryParams(role)) return; // bộ lọc đã đổi trong lúc chờ

    if (result.data) {
      historyServerKey = key;
      historyLogCache = append ? historyLogCache.concat(result.data) : result.data;
      historyHasMore = Boolean(result.has_more);
      populateHistoryFilters();
      filterHistoryLog(role);
    }
  } catch (e) {
    console.error("Lỗi tải lịch sử:", e);
  }
}

window.loadMoreHistory = function (btn) {
  if (btn) btn.disabled = true;
  fetchHistoryLog(true);
};

function populateHistoryFilters() {
  let stageOpts = '<option value="">-- Mọi công đoạn --</option>';
  globalStages.forEach((st) => {
    stageOpts += `<option value="${esc(st.id)}">${esc(st.stage_name)}</option>`;
  });
  // Giữ lựa chọn đang có (danh sách được vẽ lại mỗi lần tải)
  ["hist-stage", "hist-stage-ld"].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const keep = sel.value;
    sel.innerHTML = stageOpts;
    sel.value = keep;
  });

  const uniqueKeywords = [
    ...new Set([
      ...historyLogCache.map((h) => h.po_id),
      ...historyLogCache.map((h) => h.product_code),
    ]),
  ].filter(Boolean);

  const suggestHTML = uniqueKeywords
    .map((k) => `<option value="${esc(k)}">`)
    .join("");
  if (document.getElementById("hist-suggest"))
    document.getElementById("hist-suggest").innerHTML = suggestHTML;
  if (document.getElementById("hist-suggest-ld"))
    document.getElementById("hist-suggest-ld").innerHTML = suggestHTML;
}

const NG_LOG_TYPES = ["NG", "NG_TRANSFER", "REWORK", "SCRAP"];
const LOG_TYPE_LABELS = {
  NG_TRANSFER: "Chuyển Kho NG",
  ADJUST: "Sửa LOT",
  SHIP: "Giao khách",
  RENAME: "Đổi mã hàng",
  RENAME_LOT: "Đổi Số LOT",
  RENAME_STAGE: "Đổi mã công đoạn",
  UNDO: "Hoàn tác",
};

// Admin hoàn tác 1 lần chuyển Đạt bị nhầm (ví dụ leader bấm chuyển 2 lần)
window.undoMove = async function (id) {
  const log = historyLogCache.find((l) => String(l.id) === String(id));
  if (!log) return;
  const isNG = log.type === "NG";
  const fromName = stageDisplayName(log.from_stage);
  const toName = stageDisplayName(log.to_stage);
  const moved = Number(log.qty) || 0;
  // Cho trả một phần (ví dụ chỉ 89 trong 192 bị chuyển nhầm)
  const values = await formDialog(
    isNG
      ? `Hoàn tác NG LOT ${log.po_id} tại ${fromName} (đã ghi ${moved} NG). Trả bao nhiêu pcs từ NG về tồn OK của ${fromName}?`
      : `Hoàn tác LOT ${log.po_id}: ${fromName} → ${toName} (đã chuyển ${moved}). Trả bao nhiêu pcs từ ${toName} về ${fromName}?`,
    [
      {
        name: "qty",
        label: "Số lượng trả về",
        type: "number",
        value: moved,
        min: 1,
      },
    ],
    { okText: "Hoàn tác" },
  );
  if (!values) return;
  const qty = parseInt(values.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > moved) {
    return notify(`Số lượng trả về phải từ 1 đến ${moved}!`);
  }
  try {
    const res = await apiFetch(`${API_BASE_URL}/api/move/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ log_id: Number(id), qty }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      return notify("Không thể hoàn tác: " + (data.error || "Lỗi máy chủ"));
    notify(
      isNG
        ? `Đã trả ${qty} pcs NG LOT ${log.po_id} về tồn ${fromName}. Leader ${fromName} chuyển lại là Đạt.`
        : `Đã trả ${qty} pcs LOT ${log.po_id} về ${fromName}.`,
    );
    await fetchHistoryLog(false);
  } catch (e) {
    notify("Lỗi kết nối API khi hoàn tác!");
  }
};

window.filterHistoryLog = function (role) {
  const isLd = role === "leader";
  // Bộ lọc khác lần tải trước: hẹn tải lại từ server (gõ liên tục chỉ gọi 1 lần).
  // Ngày được lọc ở server theo giờ VN, ở đây chỉ lọc nhanh phần còn lại cho mượt.
  if (historyServerKey !== null && getHistoryParams(role) !== historyServerKey) {
    clearTimeout(historyRefetchTimer);
    historyRefetchTimer = setTimeout(() => fetchHistoryLog(false), 400);
  }
  const stageVal =
    document.getElementById(isLd ? "hist-stage-ld" : "hist-stage")?.value || "";
  const typeVal = !isLd
    ? document.getElementById("hist-type")?.value || ""
    : "";
  const keyword = (
    document.getElementById(isLd ? "hist-keyword-ld" : "hist-keyword")?.value ||
    ""
  )
    .toUpperCase()
    .trim();

  const filtered = historyLogCache.filter((log) => {
    const matchDate = true; // đã lọc ở server

    let matchStage = true;
    if (stageVal) {
      matchStage = log.from_stage === stageVal || log.to_stage === stageVal;
    }

    let matchType = true;
    if (typeVal === "PASS") {
      matchType = log.type === "PASS";
    } else if (typeVal === "NG") {
      matchType = NG_LOG_TYPES.includes(log.type);
    }

    let matchKw = true;
    if (keyword) {
      const po = (log.po_id || "").toUpperCase();
      const prd = (log.product_code || "").toUpperCase();
      // Đổi mã hàng / đổi Số LOT: tìm được cả theo tên cũ
      const oldName =
        ["RENAME", "RENAME_LOT", "RENAME_STAGE"].includes(log.type)
          ? String(log.from_stage || "").toUpperCase()
          : "";
      matchKw =
        po.includes(keyword) ||
        prd.includes(keyword) ||
        (oldName !== "" && oldName.includes(keyword));
    }

    // Admin xem màn hình Leader: chỉ giữ giao dịch thuộc công đoạn của line đang xem
    let matchLine = true;
    if (isLd && adminViewLine) {
      const lineStages = globalStages
        .filter((s) => s.line_id === adminViewLine)
        .map((s) => String(s.id).toUpperCase());
      const base = (st) =>
        String(st || "")
          .toUpperCase()
          .replace(/_NG$/, "");
      matchLine =
        lineStages.includes(base(log.from_stage)) ||
        lineStages.includes(base(log.to_stage));
    }

    return matchDate && matchStage && matchType && matchKw && matchLine;
  });

  if (!isLd) {
    filteredAdminHistory = filtered;
    const sumPass = filtered
      .filter((l) => l.type === "PASS")
      .reduce((acc, l) => acc + (Number(l.qty) || 0), 0);
    // Chỉ cộng loại NG (lúc phát sinh), không cộng trùng các bước chuyển kho / rework / scrap sau đó
    const sumNg = filtered
      .filter((l) => l.type === "NG")
      .reduce((acc, l) => acc + (Number(l.qty) || 0), 0);
    const sumEl = document.getElementById("history-summary-admin");
    if (sumEl) {
      sumEl.innerHTML = `Kết quả lọc: <strong>${filtered.length}</strong> giao dịch${historyHasMore ? " (còn giao dịch cũ hơn, bấm Tải thêm)" : ""} | Tổng SL Đạt (PASS): <span style="color:var(--green);">${sumPass}</span> | Tổng SL Lỗi (NG): <span style="color:var(--maroon);">${sumNg}</span>`;
    }
  }

  const tbodyId = isLd ? "history-tbody-leader" : "history-tbody";
  renderHistoryTable(filtered, tbodyId);
  if (historyHasMore) {
    document
      .getElementById(tbodyId)
      ?.insertAdjacentHTML(
        "beforeend",
        `<tr><td colspan="8" style="text-align:center; padding:10px;"><button type="button" class="btn btn-secondary" onclick="loadMoreHistory(this)">⬇ Tải thêm 500 giao dịch cũ hơn</button></td></tr>`,
      );
  }
};

function renderHistoryTable(data, tbodyId) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  // Hoàn tác lần chuyển nhầm: chỉ Admin, trong bảng lịch sử của Admin
  const canUndo =
    tbodyId === "history-tbody" && currentUser && currentUser.role === "ADMIN";

  if (data.length > 0) {
    tbody.innerHTML = data
      .map((log) => {
        let timeStr = "Chưa rõ";
        if (log.timestamp) {
          try {
            const utcDate = new Date(log.timestamp.replace(" ", "T") + "Z");
            timeStr = utcDate.toLocaleString("vi-VN", {
              timeZone: "Asia/Ho_Chi_Minh",
              hour12: false,
            });
          } catch (e) {}
        }
        const typeStyle =
          log.type === "PASS"
            ? "color:#22835a; font-weight:bold;"
            : log.type === "SHIP"
              ? "color:#1d4ed8; font-weight:bold;"
              : log.type === "NG_TRANSFER"
                ? "color:#6d28d9; font-weight:bold;"
                : NG_LOG_TYPES.includes(log.type)
                  ? "color:#a52e3b; font-weight:bold;"
                  : "color:#64748b; font-weight:600;";
        const typeLabel = LOG_TYPE_LABELS[log.type] || log.type || "-";
        const nameStr = log.full_name
          ? `${log.full_name} (${log.username})`
          : log.username || "Hệ thống";

        return `<tr>
          <td>${esc(timeStr)}</td>
          <td>${esc(nameStr)}</td>
          <td style="color:var(--navy); font-weight:bold;">${esc(log.product_code || "-")}</td>
          <td style="font-weight:bold;">${esc(log.po_id || "-")}</td>
          <td style="${typeStyle}"${log.note ? ` class="has-tooltip" data-time="${esc(log.note)}"` : ""}>${esc(typeLabel)}${log.note ? " ⓘ" : ""}</td>
          <td style="font-weight:bold;">${esc(log.qty || 0)}</td>
          <td>${esc(stageDisplayName(log.from_stage))}</td>
          <td>${esc(stageDisplayName(log.to_stage))}${
            canUndo && (log.type === "PASS" || log.type === "NG") && log.id
              ? ` <button type="button" class="btn-icon btn-icon-edit" style="margin-left:6px;" data-id="${esc(log.id)}" onclick="undoMove(this.dataset.id)" title="Trả số lượng về công đoạn cũ">↶ Hoàn tác</button>`
              : ""
          }</td>
        </tr>`;
      })
      .join("");
  } else {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 20px;">Không tìm thấy giao dịch nào!</td></tr>`;
  }
}

window.exportHistoryExcel = function () {
  if (!filteredAdminHistory || filteredAdminHistory.length === 0) {
    return notify("Không có dữ liệu lịch sử để xuất!");
  }
  if (historyHasMore) {
    notify(
      `Chỉ xuất ${filteredAdminHistory.length} giao dịch đã tải. Muốn xuất đủ: bấm "Tải thêm" hoặc thu hẹp khoảng ngày.`,
    );
  }
  let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
  <head><meta charset="UTF-8"><style>
    table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; }
    th, td { border: 1px solid #333; padding: 6px 8px; text-align: center; }
    th { background: #193958; color: #fff; font-weight: bold; }
  </style></head><body>
  <h3>LỊCH SỬ GIAO DỊCH SẢN XUẤT (Xuất ngày: ${new Date().toLocaleString("vi-VN")})</h3>
  <table>
    <thead>
      <tr>
        <th>Thời Gian</th>
        <th>Người Thao Tác</th>
        <th>Mã Hàng</th>
        <th>Số LOT</th>
        <th>Loại</th>
        <th>Số Lượng</th>
        <th>Từ Công Đoạn</th>
        <th>Đến Công Đoạn</th>
      </tr>
    </thead>
    <tbody>`;

  filteredAdminHistory.forEach((log) => {
    let timeStr = log.timestamp || "-";
    try {
      timeStr = new Date(log.timestamp.replace(" ", "T") + "Z").toLocaleString(
        "vi-VN",
        {
          timeZone: "Asia/Ho_Chi_Minh",
          hour12: false,
        },
      );
    } catch (e) {}
    const nameStr = log.full_name
      ? `${log.full_name} (${log.username})`
      : log.username || "Hệ thống";
    html += `<tr>
      <td>${esc(timeStr)}</td>
      <td>${esc(nameStr)}</td>
      <td>${esc(log.product_code || "-")}</td>
      <td>${esc(log.po_id || "-")}</td>
      <td>${esc(log.type || "-")}</td>
      <td>${esc(log.qty || 0)}</td>
      <td>${esc(stageDisplayName(log.from_stage))}</td>
      <td>${esc(stageDisplayName(log.to_stage))}</td>
    </tr>`;
  });

  html += `</tbody></table></body></html>`;
  const blob = new Blob(["\uFEFF" + html], {
    type: "application/vnd.ms-excel;charset=utf-8;",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `Lich_Su_San_Xuat_${new Date().toISOString().split("T")[0]}.xls`;
  link.click();
};

// ==========================================
// 7. LEADER: TẢI HÀNG CHỜ & KÉO ĐẨY NHANH
// ==========================================
// Vòng làm mới 5 giây của màn Leader
function leaderTick() {
  if (document.hidden) return; // khóa máy / chuyển tab: không gọi API
  fetchPendingPOs();
  fetchLeaderReport();
  fetchLeaderNgList();
  fetchKhoNg();
}

async function fetchPendingPOs() {
  if (!currentUser || (currentUser.role !== "LEADER" && !adminViewLine)) return;
  const vKey = "pending|" + effectiveLine();
  // lastPendingDataString rỗng = cần vẽ lại (vừa thao tác / đổi line): tải đầy đủ, không gửi v
  const vq = lastPendingDataString ? versionParam(vKey) : "";
  try {
    const response = await apiFetch(
      `${API_BASE_URL}/api/leader/pending?line_id=${encodeURIComponent(effectiveLine())}${vq}&t=${Date.now()}`,
      { cache: "no-store" },
    );
    const result = await response.json();
    if (result.unchanged) return; // chưa có gì mới
    rememberVersion(vKey, result);

    const newDataString = JSON.stringify(result.data || []);
    if (newDataString === lastPendingDataString) return;

    lastPendingDataString = newDataString;
    // Sắp LOT từ nhỏ tới lớn (PO261118-01, -02, ... -10), cùng LOT thì theo thứ tự công đoạn
    const stageOrder = (id) => {
      const i = globalStages.findIndex(
        (s) => s.id.toUpperCase() === String(id || "").toUpperCase(),
      );
      return i === -1 ? 9999 : i;
    };
    leaderPOsCache = (result.data || []).slice().sort(
      (a, b) =>
        String(a.po_number || "").localeCompare(
          String(b.po_number || ""),
          "vi",
          {
            numeric: true,
          },
        ) || stageOrder(a.from_stage) - stageOrder(b.from_stage),
    );
    populateLeaderSearchDropdowns();
  } catch (error) {}
}

// ==========================================
// LEADER: TAB BÁO CÁO (chỉ xem, các công đoạn thuộc line của mình)
// ==========================================
let leaderReportRows = [];
let leaderReportCols = [];
let leaderReportKey = null; // bộ lọc của lần tải gần nhất
let leaderReportTimer = null;

// Báo cáo leader: server chỉ trả LOT của line. Chưa tìm gì = LOT đang SX + vừa xong 3 ngày;
// gõ Số LOT / mã hàng = tìm trong mọi LOT của line (tối đa 1000).
function getLeaderReportParams() {
  const kw = (document.getElementById("leader-report-search")?.value || "")
    .trim()
    .toUpperCase();
  const p = new URLSearchParams();
  p.set("line", effectiveLine());
  p.set("scope", kw ? "all" : "active");
  p.set("limit", kw ? "1000" : "500");
  if (kw) p.set("q", kw);
  return p.toString();
}

async function fetchLeaderReport() {
  const tab = document.getElementById("tab-report-leader");
  if (!tab || tab.classList.contains("hidden")) return; // chỉ tải khi tab đang mở
  const line = effectiveLine();
  if (!line) return;
  if (productsCache.length === 0) await fetchProductsList();
  const key = getLeaderReportParams();
  const vq = leaderReportKey === key ? versionParam("report|" + key) : "";
  try {
    const res = await apiFetch(
      `${API_BASE_URL}/api/dashboard/matrix?${key}${vq}&t=${Date.now()}`,
      {
        cache: "no-store",
      },
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.unchanged) return; // chưa có gì mới
    if (!res.ok || !data.matrix) {
      showMatrixLoadError(data.error || `Máy chủ trả lỗi ${res.status}`);
      return;
    }
    if (key !== getLeaderReportParams()) return; // đã đổi ô tìm trong lúc chờ
    leaderReportKey = key;
    rememberVersion("report|" + key, data);
    leaderReportCols = globalStages.filter(
      (s) => String(s.line_id).toUpperCase() === String(line).toUpperCase(),
    );
    buildMovesIndex(data.moves);
    leaderReportRows = buildMatrixRows(data, leaderReportCols)
      .filter((r) =>
        leaderReportCols.some(
          (c) =>
            (r.stages[c.id]?.good || 0) > 0 ||
            (r.stages[c.id]?.ng || 0) > 0 ||
            lotHasStageHistory(r.po_number, c.id),
        ),
      )
      .sort(compareLotRows);
    // Cột theo luồng công việc (lộ trình) của các LOT đang có ở line
    leaderReportCols = orderColumnsByRouting(
      leaderReportCols,
      leaderReportRows,
    );
    renderLeaderReport();
    const upd = document.getElementById("leader-report-updated");
    if (upd) {
      upd.textContent = `Cập nhật lúc ${new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;
    }
  } catch (e) {
    console.error("Lỗi tải báo cáo leader:", e);
  }
}

window.renderLeaderReport = function () {
  const box = document.getElementById("leader-report-container");
  if (!box) return;
  // Ô tìm đổi: hẹn tải lại từ server (tìm được cả LOT cũ của line)
  if (leaderReportKey !== null && getLeaderReportParams() !== leaderReportKey) {
    clearTimeout(leaderReportTimer);
    leaderReportTimer = setTimeout(fetchLeaderReport, 400);
  }
  const kw = (document.getElementById("leader-report-search")?.value || "")
    .trim()
    .toUpperCase();
  const rows = leaderReportRows.filter(
    (r) =>
      !kw ||
      String(r.po_number).toUpperCase().includes(kw) ||
      String(r.product_code).toUpperCase().includes(kw),
  );
  const cols = leaderReportCols;
  if (cols.length === 0) {
    box.innerHTML = `<p style="padding:14px; text-align:center;">Line chưa có công đoạn nào.</p>`;
    return;
  }
  let html = `<table class="matrix-table"><thead><tr>
    <th rowspan="2" class="col-lot">Số LOT</th>
    <th rowspan="2" class="col-code">Mã Hàng</th>
    <th rowspan="2">Tổng SL</th>
    <th rowspan="2">Tổng giờ</th>`;
  cols.forEach((c) => {
    const bg = LINE_COLORS[c.line_id] || "#edf2f7";
    html += `<th colspan="2" style="background:${bg};">${esc(c.stage_name)}</th>`;
  });
  html += `</tr><tr>`;
  cols.forEach((c) => {
    const bg = LINE_COLORS[c.line_id] || "#edf2f7";
    html += `<th style="background:${bg}; color:#22835a;">OK</th><th style="background:${bg}; color:#a52e3b;">NG</th>`;
  });
  html += `</tr></thead><tbody>`;
  if (rows.length === 0) {
    html += `<tr><td colspan="${cols.length * 2 + 4}" style="text-align:center; padding:18px;">Không có LOT nào tại line.</td></tr>`;
  }
  const sum = {};
  cols.forEach((c) => (sum[c.id] = { good: 0, ng: 0 }));
  rows.forEach((r) => {
    const hi = lotHoursInfo(r);
    html += `<tr>
      <td class="col-lot" style="font-weight:bold; color:var(--navy);">${esc(r.po_number)}</td>
      <td class="col-code"><span class="wip-product-code wip-product-code-sm">${esc(r.product_code)}</span></td>
      <td style="font-weight:bold;">${r.total_qty}</td>
      <td class="col-hours">${hi.hasAny ? esc(formatHours(hi.hours)) : "-"}</td>`;
    cols.forEach((c) => {
      const st = r.stages[c.id] || {};
      const g = Number(st.good) || 0;
      const n = Number(st.ng) || 0;
      sum[c.id].good += g;
      sum[c.id].ng += n;
      const okTip = okCellTooltip(r, c, g, st, 0);
      html += `<td class="has-tooltip tip-multi" data-time="${esc(okTip)}">${g > 0 ? `<span class="badge-good">${g}</span>` : emptyCellHtml(okTip)}</td>`;
      const ngTip = ngCellTooltip(r, c, st);
      html += `<td${ngTip ? ` class="has-tooltip tip-multi" data-time="${esc(ngTip)}"` : ""}>${n > 0 ? ngBadges(st) : emptyCellHtml(ngTip)}</td>`;
    });
    html += `</tr>`;
  });
  html += `</tbody>`;
  if (rows.length > 0) {
    html += `<tfoot><tr class="matrix-tfoot-row"><td colspan="4" style="text-align:right; font-weight:bold;">TỔNG (${rows.length} LOT):</td>`;
    cols.forEach((c) => {
      html += `<td style="font-weight:bold; color:#22835a;">${sum[c.id].good}</td><td style="font-weight:bold; color:#a52e3b;">${sum[c.id].ng}</td>`;
    });
    html += `</tr></tfoot>`;
  }
  html += `</table>`;
  box.innerHTML = html;
  stickySecondHeaderRow(box.querySelector("table"));
};

// ===== Tìm LOT nhanh (Leader) =====
// So khớp bỏ dấu gạch/chấm/khoảng trắng: "8210", "82-10", "82 10" đều ra HGC-26050082-10
function normKey(s) {
  return String(s || "").toUpperCase().replace(/[\s._\-\/]/g, "");
}
// Chữ thường, bỏ dấu tiếng Việt: "Nhiệt luyện" -> "nhiet luyen"
function foldText(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
// Lọc + xếp hạng: trùng hẳn LOT > đuôi LOT trùng (-10) > LOT kết thúc bằng > chỉ chứa;
// mã hàng bắt đầu bằng chuỗi gõ đứng trước mã chỉ chứa chuỗi đó
function matchLeaderLots(list, productQuery, lotQuery) {
  const pq = normKey(productQuery);
  const lq = normKey(lotQuery);
  if (!pq && !lq) return list.slice();
  const out = [];
  list.forEach((po, i) => {
    let pr = 0;
    if (pq) {
      const pc = normKey(po.product_code);
      if (pc === pq) pr = 0;
      else if (pc.startsWith(pq)) pr = 1;
      else if (pc.includes(pq)) pr = 2;
      else return;
    }
    let lr = 0;
    if (lq) {
      const raw = String(po.po_number || "").toUpperCase();
      const ln = normKey(raw);
      const tail = normKey(raw.split("-").pop());
      if (ln === lq) lr = 0;
      else if (tail === lq) lr = 1;
      else if (ln.endsWith(lq)) lr = 2;
      else if (ln.includes(lq)) lr = 3;
      else return;
    }
    out.push({ po, lr, pr, i });
  });
  // Đã chọn/gõ đúng hẳn 1 số LOT: chỉ giữ LOT đó (không lẫn …-110 khi chọn …-10)
  if (lq && out.some((x) => x.lr === 0)) {
    return out
      .filter((x) => x.lr === 0)
      .sort((a, b) => a.pr - b.pr || a.i - b.i)
      .map((x) => x.po);
  }
  out.sort((a, b) => a.lr - b.lr || a.pr - b.pr || a.i - b.i);
  return out.map((x) => x.po);
}
// Tô đậm phần khớp (so khớp đã bỏ gạch), mọi đoạn chữ đều qua esc()
function highlightMatch(text, query) {
  const src = String(text || "");
  const q = normKey(query);
  if (!q) return esc(src);
  const map = [];
  let norm = "";
  for (let k = 0; k < src.length; k++) {
    const c = normKey(src[k]);
    if (c) {
      norm += c;
      map.push(k);
    }
  }
  const at = norm.lastIndexOf(q);
  if (at === -1) return esc(src);
  const s = map[at];
  const e = map[at + q.length - 1] + 1;
  return `${esc(src.slice(0, s))}<mark class="lot-hit">${esc(src.slice(s, e))}</mark>${esc(src.slice(e))}`;
}

const LEADER_PAGE = 30;
let leaderShowLimit = LEADER_PAGE;
let leaderFiltered = [];
let leaderFilterTimer = null;

function leaderSearchValues() {
  return {
    prod: document.getElementById("search-leader-product")?.value || "",
    lot: document.getElementById("search-leader-lot")?.value || "",
  };
}

// Chip mã hàng: chỉ các mã đang có LOT tồn tại line, kèm số LOT, nhiều LOT đứng trước
function renderLeaderProductChips() {
  const box = document.getElementById("leader-product-chips");
  if (!box) return;
  const { prod } = leaderSearchValues();
  const pq = normKey(prod);
  const counts = new Map();
  leaderPOsCache.forEach((po) => {
    const code = po.product_code;
    if (!code) return;
    counts.set(code, (counts.get(code) || 0) + 1);
  });
  let codes = [...counts.entries()];
  if (pq) codes = codes.filter(([c]) => normKey(c).includes(pq));
  codes.sort(
    (a, b) =>
      b[1] - a[1] ||
      String(a[0]).localeCompare(String(b[0]), "vi", { numeric: true }),
  );
  box.innerHTML = codes
    .map(([c, n]) => {
      const on = pq && normKey(c) === pq;
      return `<button type="button" class="btn-chip" aria-pressed="${on ? "true" : "false"}" data-code="${esc(c)}" onclick="pickLeaderProduct(this.dataset.code)">${esc(c)} <small>(${n})</small></button>`;
    })
    .join("");
}

window.pickLeaderProduct = function (code) {
  const input = document.getElementById("search-leader-product");
  if (!input) return;
  input.value = normKey(input.value) === normKey(code) ? "" : code;
  updateLeaderLotOptions();
};

window.clearLeaderSearch = function (id) {
  const input = document.getElementById(id);
  if (!input) return;
  input.value = "";
  if (id === "search-leader-product") updateLeaderLotOptions();
  else {
    leaderShowLimit = LEADER_PAGE;
    filterLeaderPOs();
  }
  input.focus();
};

// Gõ phím: chờ 120ms rồi mới lọc cho đỡ giật
window.scheduleLeaderFilter = function () {
  leaderShowLimit = LEADER_PAGE;
  clearTimeout(leaderFilterTimer);
  leaderFilterTimer = setTimeout(filterLeaderPOs, 120);
};

// Enter khi chỉ còn 1 LOT: mở luôn LOT đó
window.leaderSearchEnter = function (e) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  if (leaderFiltered.length === 1) {
    e.target.blur();
    const card = document.querySelector("#tab-wip .leader-wip-card");
    if (card) card.click();
  }
};

window.showMoreLeaderLots = function () {
  leaderShowLimit += LEADER_PAGE;
  renderLeaderPOs(leaderFiltered);
};

window.populateLeaderSearchDropdowns = function () {
  renderLeaderProductChips();
  filterLeaderPOs();
};

window.updateLeaderLotOptions = function () {
  renderLeaderProductChips();
  scheduleLeaderFilter();
};

window.filterLeaderPOs = function () {
  clearTimeout(leaderFilterTimer);
  const { prod, lot } = leaderSearchValues();
  leaderFiltered = matchLeaderLots(leaderPOsCache, prod, lot);
  const countEl = document.getElementById("leader-search-count");
  if (countEl) {
    countEl.textContent =
      normKey(prod) || normKey(lot)
        ? `Tìm thấy ${leaderFiltered.length} / ${leaderPOsCache.length} LOT`
        : "";
  }
  renderLeaderPOs(leaderFiltered);
};

// Ô SỐ LOT có ▾: xổ các LOT tồn (theo mã hàng đang lọc) để chạm chọn nhanh
function getLeaderLotItems() {
  const { prod } = leaderSearchValues();
  const seen = new Map();
  matchLeaderLots(leaderPOsCache, prod, "").forEach((po) => {
    const key = po.po_number;
    if (!key) return;
    const part = `${getStageNameById(po.from_stage)} · ${po.qty_available}`;
    if (seen.has(key)) seen.get(key).label += `, ${part}`;
    else
      seen.set(key, { value: key, label: `${po.product_code || ""} · ${part}` });
  });
  return [...seen.values()];
}
setupCombo(
  "search-leader-lot",
  "search-leader-lot-btn",
  "search-leader-lot-list",
  getLeaderLotItems,
  () => {
    leaderShowLimit = LEADER_PAGE;
    filterLeaderPOs();
  },
  {
    match: (it, q) => normKey(it.value).includes(normKey(q)),
    emptyText: "Không có LOT phù hợp",
  },
);

function renderLeaderPOs(data) {
  const selectEl = document.getElementById("po-select");
  const wipContainer = document.getElementById("tab-wip");
  const wipCountEl = document.getElementById("leader-wip-count");
  if (wipCountEl) wipCountEl.textContent = data.length;
  if (!selectEl || !wipContainer) return;

  let currentSelectedPoKey = null;
  if (selectEl.value) {
    try {
      const parsed = JSON.parse(selectEl.value);
      currentSelectedPoKey = `${parsed.po_id}_${parsed.from_stage}`;
    } catch (e) {}
  }

  selectEl.innerHTML = '<option value="">-- Chọn LOT để xử lý --</option>';
  wipContainer.innerHTML = "";

  if (data.length > 0) {
    const sv = leaderSearchValues();
    const lotQuery = sv.lot;
    // Tìm còn đúng 1 LOT: viền nổi để chạm luôn
    const onlyOne = data.length === 1 && normKey(sv.prod + sv.lot) !== "";
    const frag = document.createDocumentFragment();
    data.forEach((po, idx) => {
      const currentStageName = getStageNameById(po.from_stage);
      const toStageName = getStageNameById(po.to_stage_name);

      const optionValue = JSON.stringify({
        po_id: po.po_id,
        po_number: po.po_number,
        product_id: po.product_id,
        product_code: po.product_code,
        from_stage: po.from_stage,
        to_stage_name: po.to_stage_name,
        max_qty: po.qty_available,
      });

      const optionText = `${po.po_number} [${po.product_code}] - Tồn: ${po.qty_available} (${currentStageName} ➔ ${toStageName})`;
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = optionText;
      selectEl.appendChild(option);

      // Chỉ dựng tối đa leaderShowLimit thẻ, còn lại bấm "Xem thêm"
      if (idx >= leaderShowLimit) return;
      const card = document.createElement("div");
      card.className = "card leader-wip-card" + (onlyOne ? " leader-only-match" : "");
      card.style.borderLeft = "4px solid var(--green)";
      card.style.cursor = "pointer";
      card.onclick = () => quickSelectLeaderPO(optionValue);
      const gcnTag = gcnBadge(po.from_stage, po.to_stage_name);
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:8px; flex-wrap:wrap;">
          <h3 style="color: var(--navy); margin:0;">${highlightMatch(po.po_number, lotQuery)} <span class="wip-product-code">${esc(po.product_code)}</span> ${gcnTag}</h3>
          <span class="btn-chip" style="background:#eaf1f8; color:var(--navy);">Chạm để giao ➔</span>
        </div>
        <p style="margin-bottom: 4px;">📦 Tồn tại trạm: <strong class="text-primary" style="font-size: 17px;">${esc(po.qty_available)}</strong></p>
        <p style="font-size: 13px;">📍 Hiện tại: <strong style="color: var(--maroon);">${esc(currentStageName)}</strong> ➔ Tiếp theo: <strong>${esc(toStageName)}</strong></p>
      `;
      frag.appendChild(card);
    });
    if (data.length > leaderShowLimit) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "btn btn-secondary leader-more-btn";
      more.textContent = `Xem thêm ${data.length - leaderShowLimit} LOT`;
      more.onclick = showMoreLeaderLots;
      frag.appendChild(more);
    }
    wipContainer.appendChild(frag);

    if (currentSelectedPoKey) {
      const options = Array.from(selectEl.options);
      const targetOpt = options.find((opt) => {
        if (!opt.value) return false;
        try {
          const p = JSON.parse(opt.value);
          return `${p.po_id}_${p.from_stage}` === currentSelectedPoKey;
        } catch (e) {
          return false;
        }
      });
      if (targetOpt) selectEl.value = targetOpt.value;
    }
  } else {
    selectEl.innerHTML = '<option value="">Chưa có dữ liệu</option>';
    const sv = leaderSearchValues();
    const msg =
      leaderPOsCache.length > 0 && normKey(sv.prod + sv.lot)
        ? "Không tìm thấy LOT khớp. Bấm ✕ để xóa ô tìm."
        : "Không có lô hàng nào đang chờ tại công đoạn bạn quản lý.";
    wipContainer.innerHTML = `<div class="card" style="text-align: center; color: var(--gray-dark); padding: 30px;">${msg}</div>`;
  }
}

window.quickSelectLeaderPO = function (optionValue) {
  switchTab("leader", "tab-action");
  const selectEl = document.getElementById("po-select");
  if (selectEl) {
    selectEl.value = optionValue;
    onLeaderSelectPO();
  }
};

// Gia công ngoài: trạng thái GCN của LOT theo công đoạn hiện tại và công đoạn kế
//  - Kiểu 1 bước: Đi GCN → công đoạn kế      => ở Đi GCN là "đang gia công ngoài"
//  - Kiểu 2 bước: Đi GCN → Nhận GCN → ...    => ở Đi GCN là "chờ đi", ở Nhận GCN là "đang gia công"
// Trả về "OUT" (chờ đi), "AT" (đang ở nhà gia công) hoặc "" (không phải GCN)
function gcnState(fromStage, toStage) {
  const st = String(fromStage || "").toUpperCase();
  if (st === "XUAT_GCN")
    return String(toStage || "").toUpperCase() === "NHAN_GCN" ? "OUT" : "AT";
  if (st === "NHAN_GCN") return "AT";
  return "";
}
function gcnBadge(fromStage, toStage) {
  const s = gcnState(fromStage, toStage);
  if (s === "OUT")
    return `<span class="gcn-badge gcn-out">🚚 Chờ đi GCN</span>`;
  if (s === "AT")
    return `<span class="gcn-badge gcn-in">🏭 Đang gia công ngoài</span>`;
  return "";
}
function updateMoveButtonForStage(stageId, toStage) {
  const btn = document.getElementById("btn-submit-move");
  const s = gcnState(stageId, toStage);
  if (btn) {
    btn.textContent =
      moveMode === "NG"
        ? "⚠ Ghi nhận NG tại line"
        : s === "OUT"
          ? "🚚 Xác nhận ĐI gia công ngoài"
          : s === "AT"
            ? "📥 Xác nhận NHẬN hàng gia công về"
            : "Xác Nhận Chuyển Công Đoạn";
  }
}

// ===== Bảng Giao: 2 chế độ "Giao PASS" và "Ghi nhận NG" =====
let moveMode = "PASS";
window.setMoveMode = function (mode) {
  moveMode = mode === "NG" ? "NG" : "PASS";
  document
    .getElementById("mode-pass")
    ?.classList.toggle("active", moveMode === "PASS");
  document
    .getElementById("mode-ng")
    ?.classList.toggle("active", moveMode === "NG");
  document
    .getElementById("group-qty-pass")
    ?.classList.toggle("hidden", moveMode === "NG");
  document
    .getElementById("group-qty-ng")
    ?.classList.toggle("hidden", moveMode === "PASS");
  document
    .getElementById("leader-ng-line-box")
    ?.classList.toggle("hidden", moveMode === "PASS");
  const passEl = document.getElementById("qty-pass");
  const ngEl = document.getElementById("qty-ng");
  if (moveMode === "NG") {
    if (passEl) passEl.value = 0;
    if (ngEl) ngEl.value = "";
    fetchLeaderNgList();
  } else {
    if (ngEl) ngEl.value = 0;
    onLeaderSelectPO();
  }
  let sel = {};
  try {
    sel = JSON.parse(document.getElementById("po-select")?.value || "{}") || {};
  } catch (e) {}
  updateMoveButtonForStage(sel.from_stage, sel.to_stage_name);
};

// NG đang giữ tại line của mình, có nút chuyển sang Kho NG Kensa
async function fetchLeaderNgList() {
  const box = document.getElementById("leader-ng-line-list");
  if (
    !box ||
    document.getElementById("leader-ng-line-box")?.classList.contains("hidden")
  )
    return;
  try {
    const vKey = "ngline|" + effectiveLine();
    // Hộp đang trống (chưa vẽ lần nào) thì tải đầy đủ
    const vq = box.childElementCount ? versionParam(vKey) : "";
    const res = await apiFetch(`${API_BASE_URL}/api/ng/list?t=${Date.now()}${vq}`, {
      cache: "no-store",
    });
    const data = await res.json();
    if (data.unchanged) return;
    rememberVersion(vKey, data);
    const line = String(effectiveLine()).toUpperCase();
    const items = (data.data || []).filter(
      (x) => x.location === "LINE" && String(x.line_id).toUpperCase() === line,
    );
    if (items.length === 0) {
      box.innerHTML = `<p class="muted-small" style="padding:10px; text-align:center;">Line không giữ NG nào.</p>`;
      return;
    }
    box.innerHTML = items
      .map(
        (x) => `<div class="ng-line-row">
          <div class="ng-line-info">
            <strong>${esc(x.lot_number)}</strong> <span class="wip-product-code wip-product-code-sm">${esc(x.product_code)}</span>
            <div class="muted-small">${esc(getStageNameById(x.stage_id))} · NG <span class="badge-ng">${x.ng_qty}</span></div>
          </div>
          <input type="number" class="ng-transfer-qty" min="1" max="${x.ng_qty}" value="${x.ng_qty}" inputmode="numeric" aria-label="Số NG chuyển" />
          <button type="button" class="btn btn-ngk" data-lot="${esc(x.lot_number)}" data-stage="${esc(x.stage_id)}" data-max="${x.ng_qty}" onclick="transferNgToKensa(this)">➔ Kho NG Kensa</button>
        </div>`,
      )
      .join("");
  } catch (e) {
    console.error("Lỗi tải NG tại line:", e);
  }
}

window.transferNgToKensa = async function (btn) {
  if (adminViewLine)
    return notify("Admin đang ở chế độ chỉ xem, không thao tác được.");
  const qty =
    parseInt(btn.parentElement.querySelector(".ng-transfer-qty")?.value) || 0;
  const max = Number(btn.dataset.max) || 0;
  if (qty <= 0 || qty > max)
    return notify(`Số NG chuyển phải từ 1 đến ${max}!`);
  const ok = await confirmDialog(
    `Chuyển ${qty} NG của LOT ${btn.dataset.lot} (${getStageNameById(btn.dataset.stage)}) sang Kho NG Kensa?`,
    { okText: "Chuyển kho" },
  );
  if (!ok) return;
  btn.disabled = true;
  try {
    const res = await apiFetch(`${API_BASE_URL}/api/ng/transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lot_number: btn.dataset.lot,
        stage: btn.dataset.stage,
        qty,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
      return notify("Không chuyển được: " + (out.error || "API từ chối"));
    notify(`Đã chuyển ${qty} NG sang Kho NG Kensa.`);
    fetchLeaderNgList();
  } catch (e) {
    notify("Lỗi kết nối API khi chuyển NG!");
  } finally {
    btn.disabled = false;
  }
};

// ===== Leader line Kiểm tra: tab Kho NG (xử lý SCRAP / REWORK) =====
function getKensaLineClient() {
  const norm = (v) =>
    String(v || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .toLowerCase()
      .trim();
  const hub =
    globalStages.find((s) => String(s.id).toUpperCase() === "KIEM_TRA") ||
    globalStages.find((s) => norm(s.stage_name) === "kiem tra");
  return hub ? String(hub.line_id || "").toUpperCase() : "KENSA";
}
function updateLeaderExtraTabs() {
  const line = String(effectiveLine()).toUpperCase();
  const isKensa = line === getKensaLineClient();
  document
    .getElementById("tab-btn-kho-ng")
    ?.classList.toggle("hidden", !isKensa);
  document
    .getElementById("tab-btn-ship")
    ?.classList.toggle("hidden", line !== SHIP_LINE_CLIENT);
}

// ===== Leader ASSY: tab Giao khách (hàng OK trong kho -> khách hàng, vẫn theo LOT) =====
const SHIP_LINE_CLIENT = "ASSY";
let finishedLots = [];
let customerList = [];
let shipComboReady = false;

async function fetchShipData() {
  const tab = document.getElementById("tab-ship");
  if (!tab || tab.classList.contains("hidden")) return;
  try {
    const [fRes, cRes, sRes] = await Promise.all([
      apiFetch(`${API_BASE_URL}/api/finished?t=${Date.now()}`, {
        cache: "no-store",
      }),
      apiFetch(`${API_BASE_URL}/api/customers?t=${Date.now()}`, {
        cache: "no-store",
      }),
      apiFetch(`${API_BASE_URL}/api/shipments?limit=50&t=${Date.now()}`, {
        cache: "no-store",
      }),
    ]);
    finishedLots = (await fRes.json()).data || [];
    customerList = (await cRes.json()).data || [];
    const shipments = (await sRes.json()).data || [];
    renderShipForm();
    renderShipHistory(shipments);
  } catch (e) {
    console.error("Lỗi tải dữ liệu giao hàng:", e);
  }
}

function renderShipForm() {
  const sel = document.getElementById("ship-lot");
  const countEl = document.getElementById("ship-count");
  if (countEl) countEl.textContent = finishedLots.length;
  if (!sel) return;
  const keep = sel.value;
  sel.innerHTML =
    `<option value="">-- Chọn LOT trong Kho OK (${finishedLots.length}) --</option>` +
    finishedLots
      .map(
        (f) =>
          `<option value="${esc(f.lot_number)}" data-qty="${esc(f.qty)}">${esc(f.lot_number)} [${esc(f.product_code)}] - Tồn kho: ${esc(f.qty)}</option>`,
      )
      .join("");
  if (keep && finishedLots.some((f) => f.lot_number === keep)) sel.value = keep;
  if (!shipComboReady) {
    setupCombo(
      "ship-customer",
      "ship-customer-btn",
      "ship-customer-list",
      () => customerList.map((c) => ({ value: c.customer_name, label: "" })),
      null,
    );
    shipComboReady = true;
  }
}

window.onSelectShipLot = function () {
  const sel = document.getElementById("ship-lot");
  const opt = sel?.selectedOptions?.[0];
  const qtyEl = document.getElementById("ship-qty");
  if (qtyEl) qtyEl.value = opt && opt.dataset.qty ? opt.dataset.qty : "";
};

function renderShipHistory(list) {
  const box = document.getElementById("ship-history");
  if (!box) return;
  if (!list.length) {
    box.innerHTML = `<p class="muted-small" style="padding:10px; text-align:center;">Chưa có lần giao hàng nào.</p>`;
    return;
  }
  box.innerHTML = `<table class="matrix-table"><thead><tr>
      <th>Ngày giao</th><th class="col-lot">Số LOT</th><th>Mã hàng</th><th>Khách hàng</th><th>SL</th><th>Ghi chú</th>
    </tr></thead><tbody>${list
      .map(
        (x) => `<tr>
        <td>${esc(formatDateVN(x.ship_date || String(x.created_at || "").slice(0, 10)))}</td>
        <td class="col-lot" style="font-weight:bold; color:var(--navy);">${esc(x.lot_number)}</td>
        <td>${esc(x.product_code || "-")}</td>
        <td style="font-weight:600;">${esc(x.customer_name || "-")}</td>
        <td style="font-weight:bold; color:#1d4ed8;">${esc(x.qty)}</td>
        <td style="white-space:normal;">${esc(x.note || "")}</td>
      </tr>`,
      )
      .join("")}</tbody></table>`;
}

window.submitShipment = async function () {
  if (adminViewLine)
    return notify("Admin đang ở chế độ chỉ xem, không thao tác được.");
  const sel = document.getElementById("ship-lot");
  const lot = sel?.value || "";
  const max = Number(sel?.selectedOptions?.[0]?.dataset.qty) || 0;
  const customer = (
    document.getElementById("ship-customer")?.value || ""
  ).trim();
  const qty = parseInt(document.getElementById("ship-qty")?.value) || 0;
  const shipDate = document.getElementById("ship-date")?.value || "";
  const note = (document.getElementById("ship-note")?.value || "").trim();
  if (!lot) return notify("Vui lòng chọn LOT trong Kho OK!");
  if (!customer) return notify("Vui lòng nhập hoặc chọn khách hàng!");
  if (qty <= 0 || qty > max)
    return notify(`Số lượng giao phải từ 1 đến ${max}!`);
  const isNew = !customerList.some(
    (c) => c.customer_name.toUpperCase() === customer.toUpperCase(),
  );
  const ok = await confirmDialog(
    `Giao ${qty} pcs của LOT ${lot}\nKhách hàng: ${customer}${isNew ? " (khách mới, sẽ được lưu)" : ""}\nNgày giao: ${formatDateVN(shipDate) || "-"}\n\nXác nhận giao hàng?`,
    { okText: "Xác nhận giao" },
  );
  if (!ok) return;
  const btn = document.getElementById("btn-ship");
  if (btn) btn.disabled = true;
  try {
    const res = await apiFetch(`${API_BASE_URL}/api/ship`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lot_number: lot,
        customer_name: customer,
        qty,
        ship_date: shipDate,
        note,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
      return notify("Không giao được: " + (out.error || "API từ chối"));
    notify(`Đã giao ${qty} pcs LOT ${lot} cho ${out.customer || customer}.`);
    document.getElementById("ship-qty").value = "";
    document.getElementById("ship-note").value = "";
    fetchShipData();
  } catch (e) {
    notify("Lỗi kết nối API khi giao hàng!");
  } finally {
    if (btn) btn.disabled = false;
  }
};

let khoNgItems = [];
async function fetchKhoNg() {
  const tab = document.getElementById("tab-kho-ng");
  if (!tab || tab.classList.contains("hidden")) return;
  try {
    const vKey = "khong|" + effectiveLine();
    const vq = versionParam(vKey); // khóa chỉ có sau khi đã vẽ kho NG ít nhất 1 lần
    const res = await apiFetch(`${API_BASE_URL}/api/ng/list?t=${Date.now()}${vq}`, {
      cache: "no-store",
    });
    const data = await res.json();
    if (data.unchanged) return;
    rememberVersion(vKey, data);
    khoNgItems = data.data || [];
    renderKhoNg();
  } catch (e) {
    console.error("Lỗi tải Kho NG:", e);
  }
}

function renderKhoNg() {
  const box = document.getElementById("kho-ng-list");
  if (!box) return;
  const kho = khoNgItems.filter((x) => x.location === "KHO");
  const line = khoNgItems.filter((x) => x.location === "LINE");
  const countEl = document.getElementById("kho-ng-count");
  if (countEl) countEl.textContent = kho.length;
  const rowHtml = (x) => `<div class="ng-line-row">
      <div class="ng-line-info">
        <strong>${esc(x.lot_number)}</strong> <span class="wip-product-code wip-product-code-sm">${esc(x.product_code)}</span>
        <div class="muted-small">Phát sinh: ${esc(getStageNameById(x.stage_id))} (Line ${esc(lineLabel(x.line_id))}) · ${x.location === "KHO" ? `<span class="badge-ngk">${x.ng_qty}</span>` : `<span class="badge-ng">${x.ng_qty}</span>`}</div>
      </div>
      <button type="button" class="btn btn-danger-solid btn-sm-touch" data-lot="${esc(x.lot_number)}" data-stage="${esc(x.stage_id)}" data-qty="${x.ng_qty}" data-code="${esc(x.product_code)}" onclick="resolveKhoNg(this, 'SCRAP')">Hủy</button>
      <button type="button" class="btn btn-primary btn-sm-touch" data-lot="${esc(x.lot_number)}" data-stage="${esc(x.stage_id)}" data-qty="${x.ng_qty}" data-code="${esc(x.product_code)}" onclick="resolveKhoNg(this, 'REWORK')">Làm lại</button>
    </div>`;
  box.innerHTML =
    `<h4 class="ng-section-title">📦 Trong Kho NG Kensa (${kho.length})</h4>` +
    (kho.length
      ? kho.map(rowHtml).join("")
      : `<p class="muted-small" style="padding:8px;">Kho NG trống.</p>`) +
    (line.length
      ? `<h4 class="ng-section-title">⏳ NG còn giữ tại các line (${line.length})</h4>
         <p class="muted-small" style="margin:0 0 6px;">Các line chưa chuyển về kho. Vẫn xử lý được nếu cần.</p>` +
        line.map(rowHtml).join("")
      : "");
}

// Công đoạn đứng ngay trước công đoạn lỗi trong lộ trình mã hàng (gợi ý trả về làm lại)
function prevStageInRouting(productCode, stageId) {
  const p = productsCache.find(
    (x) =>
      String(x.product_code || "").toUpperCase() ===
      String(productCode || "").toUpperCase(),
  );
  try {
    const ids = JSON.parse(p?.routing_map || "[]").map((st) =>
      String(st.stage_id).toUpperCase(),
    );
    const i = ids.indexOf(String(stageId).toUpperCase());
    return i > 0 ? ids[i - 1] : ids[0] || "";
  } catch (e) {
    return "";
  }
}

// Hộp thoại xử lý NG: số lượng + (REWORK) công đoạn trả về. Trả về { qty, return_stage } hoặc null
function resolveNgDialog({ lot, stage, max, action, suggest }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    const stageOpts = globalStages
      .map(
        (s) =>
          `<option value="${esc(s.id)}" ${s.id === suggest ? "selected" : ""}>${esc(s.stage_name)} (${esc(s.id)})</option>`,
      )
      .join("");
    overlay.innerHTML = `<div class="confirm-box" role="dialog" aria-modal="true">
        <h3 style="margin:0 0 10px; color:${action === "SCRAP" ? "var(--maroon)" : "var(--navy)"};">${action === "SCRAP" ? "Hủy hàng NG (SCRAP)" : "Trả về làm lại (REWORK)"}</h3>
        <p class="muted-small" style="margin:0 0 10px;">LOT ${esc(lot)} · NG phát sinh tại ${esc(getStageNameById(stage))}</p>
        <div class="input-group">
          <label for="rng-qty">Số lượng (tối đa ${max})</label>
          <input type="number" id="rng-qty" min="1" max="${max}" value="${max}" inputmode="numeric" />
        </div>
        ${action === "REWORK" ? `<div class="input-group"><label for="rng-stage">Trả về công đoạn</label><select id="rng-stage">${stageOpts}</select><small class="field-hint">Đã gợi ý công đoạn đứng trước theo lộ trình.</small></div>` : ""}
        <div class="confirm-actions">
          <button type="button" class="btn btn-secondary" data-act="cancel">Hủy bỏ</button>
          <button type="button" class="btn ${action === "SCRAP" ? "btn-danger-solid" : "btn-primary"}" data-act="ok">Xác nhận</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const finish = (v) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) return finish(null);
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "cancel") finish(null);
      if (act === "ok") {
        finish({
          qty: parseInt(document.getElementById("rng-qty").value) || 0,
          return_stage: document.getElementById("rng-stage")?.value || "",
        });
      }
    });
    document.getElementById("rng-qty").focus();
  });
}

window.resolveKhoNg = async function (btn, action) {
  if (adminViewLine)
    return notify("Admin đang ở chế độ chỉ xem, không thao tác được.");
  const lot = btn.dataset.lot;
  const stage = btn.dataset.stage;
  const max = Number(btn.dataset.qty) || 0;
  const r = await resolveNgDialog({
    lot,
    stage,
    max,
    action,
    suggest: prevStageInRouting(btn.dataset.code, stage),
  });
  if (!r) return;
  if (r.qty <= 0 || r.qty > max)
    return notify(`Số lượng phải từ 1 đến ${max}!`);
  if (action === "REWORK" && !r.return_stage)
    return notify("Vui lòng chọn công đoạn trả về!");
  try {
    const res = await apiFetch(`${API_BASE_URL}/api/ng/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lot_number: lot,
        current_stage: stage,
        qty: r.qty,
        action,
        return_stage: action === "REWORK" ? r.return_stage : null,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
      return notify("Không xử lý được: " + (out.error || "API từ chối"));
    notify(
      action === "SCRAP"
        ? `Đã hủy ${r.qty} NG của LOT ${lot}.`
        : `Đã trả ${r.qty} NG của LOT ${lot} về ${getStageNameById(r.return_stage)} để làm lại.`,
    );
    fetchKhoNg();
  } catch (e) {
    notify("Lỗi kết nối API khi xử lý NG!");
  }
};

window.onLeaderSelectPO = function () {
  const selectEl = document.getElementById("po-select");
  const infoBox = document.getElementById("leader-selected-info");
  if (!selectEl || !infoBox) return;
  if (!selectEl.value) {
    infoBox.classList.add("hidden");
    return;
  }
  try {
    const data = JSON.parse(selectEl.value);
    infoBox.classList.remove("hidden");
    infoBox.innerHTML = `Lô <strong>${esc(data.po_number || data.po_id)}</strong> <span class="wip-product-code">${esc(data.product_code || "")}</span> | Tồn tối đa có thể giao: <strong style="color:var(--maroon); font-size:15px;">${esc(data.max_qty)}</strong>`;
    updateMoveButtonForStage(data.from_stage, data.to_stage_name);
    document.getElementById("qty-pass").value =
      moveMode === "NG" ? 0 : data.max_qty;
    document.getElementById("qty-ng").value = moveMode === "NG" ? "" : 0;
  } catch (e) {
    infoBox.classList.add("hidden");
  }
};

// Khi nhập số NG, tự giảm số PASS còn lại (PASS = tồn tối đa - NG). Có thể sửa tay sau đó.
window.syncPassWithNg = function () {
  const selectEl = document.getElementById("po-select");
  if (!selectEl || !selectEl.value) return;
  try {
    const data = JSON.parse(selectEl.value);
    const ngVal = parseInt(document.getElementById("qty-ng").value) || 0;
    document.getElementById("qty-pass").value = Math.max(
      0,
      data.max_qty - ngVal,
    );
  } catch (e) {}
};

window.fillMaxPassQty = function () {
  const selectEl = document.getElementById("po-select");
  if (!selectEl || !selectEl.value) return notify("Vui lòng chọn LOT trước!");
  try {
    const data = JSON.parse(selectEl.value);
    const ngVal = parseInt(document.getElementById("qty-ng").value) || 0;
    document.getElementById("qty-pass").value = Math.max(
      0,
      data.max_qty - ngVal,
    );
  } catch (e) {}
};

// Chặn bấm 2 lần: khóa nút ngay từ lần bấm đầu (trước cả hộp xác nhận), mở lại khi xong hoặc bấm Hủy
let moveBusy = false;
window.submitMove = async function () {
  if (moveBusy) return;
  moveBusy = true;
  const btns = document.querySelectorAll(
    "#tab-action button[onclick^='submitMove']",
  );
  btns.forEach((b) => (b.disabled = true));
  try {
    await submitMoveInner();
  } finally {
    moveBusy = false;
    btns.forEach((b) => (b.disabled = false));
  }
};

async function submitMoveInner() {
  if (adminViewLine) {
    return notify("Admin đang ở chế độ chỉ xem, không thể chuyển công đoạn.");
  }
  const selectEl = document.getElementById("po-select");
  if (!selectEl) return;
  const selectedValue = selectEl.value;
  if (!selectedValue) return notify("Vui lòng chọn 1 LOT để thao tác!");

  const routeData = JSON.parse(selectedValue);
  // Chế độ Giao PASS chỉ gửi PASS, chế độ Ghi nhận NG chỉ gửi NG
  const qtyPass =
    moveMode === "NG"
      ? 0
      : parseInt(document.getElementById("qty-pass").value) || 0;
  const qtyNg =
    moveMode === "NG"
      ? parseInt(document.getElementById("qty-ng").value) || 0
      : 0;
  const actionDate = document.getElementById("action-date")?.value || "";

  if (qtyPass + qtyNg <= 0) {
    return notify("Vui lòng nhập số lượng PASS hoặc NG lớn hơn 0!");
  }
  if (qtyPass + qtyNg > routeData.max_qty) {
    return notify(
      `Tổng số lượng thao tác (${qtyPass + qtyNg}) vượt quá số lượng tồn hiện tại (${routeData.max_qty})!`,
    );
  }

  const gcn = gcnState(routeData.from_stage, routeData.to_stage_name);
  const nextName =
    gcn === "OUT"
      ? "Gia công ngoài (đang GCN)"
      : getStageNameById(routeData.to_stage_name) || routeData.to_stage_name;
  const actionTitle =
    moveMode === "NG"
      ? "⚠ GHI NHẬN NG TẠI LINE (chưa chuyển Kho NG)\n"
      : gcn === "OUT"
        ? "🚚 ĐI GIA CÔNG NGOÀI\n"
        : gcn === "AT"
          ? "📥 NHẬN HÀNG GIA CÔNG VỀ\n"
          : "";
  const summary =
    actionTitle +
    `LOT ${routeData.po_number || routeData.po_id} [${routeData.product_code || ""}]\n` +
    `Từ: ${getStageNameById(routeData.from_stage)}\n` +
    (qtyPass > 0 ? `Đạt (PASS): ${qtyPass} ➔ ${nextName}\n` : "") +
    (qtyNg > 0 ? `Lỗi (NG): ${qtyNg}\n` : "") +
    `\nXác nhận chuyển?`;
  if (
    !(await confirmDialog(summary, {
      okText: moveMode === "NG" ? "Ghi nhận NG" : "Chuyển",
    }))
  )
    return;

  try {
    const response = await apiFetch(`${API_BASE_URL}/api/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lot_number: routeData.po_id,
        product_id: routeData.product_id,
        from_stage: routeData.from_stage,
        qty_pass: qtyPass,
        qty_ng: qtyNg,
        action_date: actionDate,
        user_id: currentUser.id,
      }),
    });
    const data = await response.json();
    if (response.ok) {
      notify(
        moveMode === "NG"
          ? `Đã ghi nhận ${qtyNg} NG tại line. Bấm "➔ Kho NG Kensa" khi chuyển hàng đi.`
          : "Đã cập nhật luân chuyển công đoạn thành công!",
      );
      document.getElementById("qty-pass").value = 0;
      document.getElementById("qty-ng").value = moveMode === "NG" ? "" : 0;
      document.getElementById("leader-selected-info")?.classList.add("hidden");
      lastPendingDataString = "";
      await fetchPendingPOs();
      if (moveMode === "NG") {
        fetchLeaderNgList(); // ở lại tab để thấy NG vừa ghi nhận
      } else {
        switchTab("leader", "tab-wip");
      }
    } else {
      notify(data.error || "Có lỗi xảy ra khi chuyển công đoạn.");
    }
  } catch (error) {
    notify("Lỗi kết nối máy chủ API!");
  }
}

function setDefaultDates() {
  const d = new Date().toISOString().split("T")[0];
  if (document.getElementById("po-date"))
    document.getElementById("po-date").value = d;
  if (document.getElementById("ship-date"))
    document.getElementById("ship-date").value = d;
  if (document.getElementById("action-date"))
    document.getElementById("action-date").value = d;
}
