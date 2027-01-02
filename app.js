// ========================================================
// HỆ THỐNG BẢNG CHẤM CÔNG & TÍNH LƯƠNG TỰ ĐỘNG
// CÔNG THỨC CHUẨN: TIỀN OT = ĐƠN GIÁ 1 GIỜ x SỐ GIỜ OT x % OT
// ========================================================

const VIETNAMESE_WEEKDAYS = [
  "Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"
];

// Current State (Mặc định lấy đúng tháng và năm hiện tại của hệ thống)
const _initialNow = new Date();
let currentMonth = _initialNow.getMonth() + 1;
let currentYear = _initialNow.getFullYear();
let currentView = "unified"; // 'unified' or 'summary'
let filterOnlyWorkedMonths = true; // Mặc định: Chỉ hiện các tháng có dữ liệu chấm công
window.currentMonth = currentMonth;
window.currentYear = currentYear;
window.filterOnlyWorkedMonths = filterOnlyWorkedMonths;

// All 12 months data store
let monthlyStore = {};
window.monthlyStore = monthlyStore;

// All 12 months independent salary configuration store (Hồ sơ lương riêng biệt từng tháng)
let monthlyConfigStore = {};
window.monthlyConfigStore = monthlyConfigStore;

// Multi-year storage cache: allYearsStore[year] = { attendance, configs }
let allYearsStore = {};
window.allYearsStore = allYearsStore;

// ========================================================
// TỰ ĐỘNG DỌN DẸP CACHE TRÌNH DUYỆT CŨ VÀ ĐIỆN THOẠI (AUTO-PURGE)
// ========================================================
const APP_STORAGE_VERSION = "20261121_V5_PURGE_MOBILE";
try {
  if (localStorage.getItem("app_storage_version") !== APP_STORAGE_VERSION) {
    console.log("🧹 Dọn dẹp cache dữ liệu cũ trên thiết bị để đồng bộ mới...");
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (
        k.startsWith("att_") || 
        k.startsWith("cfg_") || 
        k.startsWith("emp_data_") || 
        k === "app_employees_list" || 
        k === "app_current_emp_id" ||
        k === "monthlyStore" ||
        k === "monthlyConfigStore" ||
        k === "allYearsStore" ||
        k === "app_data_version"
      )) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
    localStorage.setItem("app_storage_version", APP_STORAGE_VERSION);
  }
} catch (e) {
  console.warn("Storage auto-purge error:", e);
}

// ========================================================
// HỆ THỐNG ĐA NHÂN VIÊN (MULTI-EMPLOYEE PROFILES)
// Mỗi nhân viên có hồ sơ mức lương, phụ cấp và bảng chấm công riêng biệt
// ========================================================
let employeesList = [
  {
    id: "emp_default",
    name: "Nguyễn Công Thịnh",
    dept: "工程部 (Bộ phận Kỹ thuật)",
    cardId: "0838",
    startDate: "21/7/2025",
    probationEndDate: "20/9/2025",
    annualLeaveTotal: 10
  }
];
let currentEmpId = "emp_default";
let employeesDataStore = {};
let currentAuthRole = null; // 'admin' | 'employee' | null
let currentAuthEmpId = null; // empId if 'employee'
const ADMIN_PASS_SALT = "BangCong_Salt_2026:";
const DEFAULT_ADMIN_PASS_HASH = "69729b61f6f47e29c2a99fa003d960fdc843404b3578a9cb8a8d79d2a293d913";
// Mã thủ công cố định (chỉ lưu bản băm SHA-256 trong code, không lưu chữ thường, không bị thay đổi khi tạo mã tự động)
const FIXED_ADMIN_PASSKEY_HASH = "94bcc0cd36707a16c6f8a3e090ed4cfa75fe252daad7ee604f9e4912bee9703d";
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 giờ

function getStoredAdminPassHash() {
  return localStorage.getItem("app_admin_pass_hash") || DEFAULT_ADMIN_PASS_HASH;
}

function getStoredAdminRecoveryHash() {
  return localStorage.getItem("app_admin_recovery_hash") || "";
}

function sha256PureJS(ascii) {
  function rightRotate(value, amount) { return (value >>> amount) | (value << (32 - amount)); }
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = "";
  const words = [];
  const asciiBitLength = ascii.length * 8;
  let hash = sha256PureJS.h = sha256PureJS.h || [];
  const k = sha256PureJS.k = sha256PureJS.k || [];
  let primeCounter = k.length;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  ascii += "\x80";
  while (ascii.length % 64 - 56) ascii += "\x00";
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << ((3 - i) % 4) * 8;
  }
  words[words.length] = ((asciiBitLength / maxWord) | 0);
  words[words.length] = (asciiBitLength);
  let h = hash.slice(0, 8);
  for (let j = 0; j < words.length;) {
    const w = words.slice(j, j += 16);
    const oldHash = h.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = h[0], e = h[4];
      const temp1 = h[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ((e & h[5]) ^ ((~e) & h[6])) + k[i] + (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
      const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
      h = [(temp1 + temp2) | 0].concat(h);
      h[4] = (h[4] + temp1) | 0;
      h.pop();
    }
    for (let i = 0; i < 8; i++) h[i] = (h[i] + oldHash[i]) | 0;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (h[i] >> (j * 8)) & 255;
      result += ((b < 16) ? 0 : "") + b.toString(16);
    }
  }
  return result;
}

async function hashAdminPassword(plain) {
  const input = ADMIN_PASS_SALT + String(plain || "");
  if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  const utf8Bytes = unescape(encodeURIComponent(input));
  return sha256PureJS(utf8Bytes);
}

window.employeesList = employeesList;
window.currentEmpId = currentEmpId;
window.employeesDataStore = employeesDataStore;
window.currentAuthRole = currentAuthRole;

// ========================================================
// BỘ HỖ TRỢ LƯU TRỮ TÁCH BIỆT THEO TỪNG NHÂN VIÊN
// Đảm bảo dữ liệu bảng công & phiếu lương của nhân viên nào
// được cô lập hoàn toàn cho nhân viên đó (Khóa ngoại: empId)
// ========================================================
function getAttStorageKey(year, month, empId) {
  const eId = empId || currentEmpId || "emp_default";
  return `att_${eId}_${year}_${month}`;
}
function getCfgStorageKey(year, month, empId) {
  const eId = empId || currentEmpId || "emp_default";
  return `cfg_${eId}_${year}_${month}`;
}
function readAttStorage(year, month, empId) {
  const eId = empId || currentEmpId || "emp_default";
  let s = localStorage.getItem(`att_${eId}_${year}_${month}`);
  if (!s && eId === "emp_default") {
    s = localStorage.getItem(`att_${year}_${month}`);
  }
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return null; }
}
function readCfgStorage(year, month, empId) {
  const eId = empId || currentEmpId || "emp_default";
  let s = localStorage.getItem(`cfg_${eId}_${year}_${month}`);
  if (!s && eId === "emp_default") {
    s = localStorage.getItem(`cfg_${year}_${month}`);
  }
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return null; }
}
function writeAttStorage(year, month, data, empId) {
  const eId = empId || currentEmpId || "emp_default";
  localStorage.setItem(`att_${eId}_${year}_${month}`, JSON.stringify(data || {}));
}
function writeCfgStorage(year, month, data, empId) {
  const eId = empId || currentEmpId || "emp_default";
  localStorage.setItem(`cfg_${eId}_${year}_${month}`, JSON.stringify(data || {}));
}

function initEmployees() {
  try {
    const savedList = localStorage.getItem("app_employees_list");
    if (savedList) {
      const parsed = JSON.parse(savedList);
      if (Array.isArray(parsed) && parsed.length > 0) {
        employeesList = parsed;
        window.employeesList = employeesList;
      }
    }
  } catch (e) {}

  // Đảm bảo tất cả nhân viên đều có Ngày vào xưởng, Ngày hết thử việc và Tổng ngày phép năm hợp lệ
  employeesList.forEach(emp => {
    if (!emp.cardId) {
      if (emp.id === "emp_default") emp.cardId = "1028";
      else emp.cardId = "NV" + (emp.id.replace(/\D/g, "").slice(-4) || "0001");
    }
    if (emp.id === "emp_default") {
      if (!emp.startDate) emp.startDate = "21/7/2025";
      if (!emp.probationEndDate) emp.probationEndDate = "20/9/2025";
      if (emp.annualLeaveTotal === undefined || isNaN(emp.annualLeaveTotal) || emp.annualLeaveTotal >= 20) {
        emp.annualLeaveTotal = 10;
      }
    } else {
      if (!emp.startDate) emp.startDate = "";
      if (!emp.probationEndDate) emp.probationEndDate = "";
      if (emp.annualLeaveTotal === undefined || isNaN(emp.annualLeaveTotal) || emp.annualLeaveTotal >= 20) {
        emp.annualLeaveTotal = 12;
      }
    }
  });

  // Dọn dẹp cache allYearsStore nếu có số liệu cũ bị lỗi 30
  if (allYearsStore) {
    Object.keys(allYearsStore).forEach(y => {
      if (allYearsStore[y] && (allYearsStore[y].annualLeaveTotal >= 20 || allYearsStore[y].annualLeaveTotalManual >= 20)) {
        delete allYearsStore[y].annualLeaveTotal;
        delete allYearsStore[y].annualLeaveTotalManual;
      }
    });
  }

  try {
    const savedEmpId = localStorage.getItem("app_current_emp_id");
    if (savedEmpId && employeesList.some(e => e.id === savedEmpId)) {
      currentEmpId = savedEmpId;
    } else {
      currentEmpId = employeesList[0].id;
    }
    window.currentEmpId = currentEmpId;
  } catch (e) {}

  // Nạp dữ liệu của từng nhân viên từ localStorage
  employeesList.forEach(emp => {
    try {
      const raw = localStorage.getItem("emp_data_" + emp.id);
      if (raw) {
        employeesDataStore[emp.id] = JSON.parse(raw);
      }
    } catch (e) {}
    if (!employeesDataStore[emp.id]) {
      employeesDataStore[emp.id] = { years: {} };
    }
  });

  // Tương thích ngược: Nếu emp_default chưa có years trong store, nạp từ allYearsStore hoặc localStorage cũ
  if (employeesDataStore["emp_default"] && (!employeesDataStore["emp_default"].years || Object.keys(employeesDataStore["emp_default"].years).length === 0)) {
    if (allYearsStore && Object.keys(allYearsStore).length > 0) {
      employeesDataStore["emp_default"].years = JSON.parse(JSON.stringify(allYearsStore));
    } else {
      const legacyYears = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const m = k.match(/^(?:att|cfg)_(\d{4})_(\d+)$/);
        if (m) {
          const y = parseInt(m[1]);
          const month = parseInt(m[2]);
          if (!legacyYears[y]) legacyYears[y] = { attendance: {}, configs: {} };
          try {
            const val = JSON.parse(localStorage.getItem(k));
            if (k.startsWith("att_")) legacyYears[y].attendance[month] = val;
            else legacyYears[y].configs[month] = val;
          } catch (e) {}
        }
      }
      employeesDataStore["emp_default"].years = legacyYears;
    }
    try {
      localStorage.setItem("emp_data_emp_default", JSON.stringify(employeesDataStore["emp_default"]));
      localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
      localStorage.setItem("app_current_emp_id", currentEmpId);
    } catch (e) {}
  }

  loadEmployeeData(currentEmpId, true);
  renderEmployeeSelect();
}

function loadEmployeeData(empId, isInitial = false) {
  const emp = employeesList.find(e => e.id === empId) || employeesList[0];
  currentEmpId = emp.id;
  window.currentEmpId = currentEmpId;

  if (!employeesDataStore[currentEmpId]) {
    employeesDataStore[currentEmpId] = { years: {} };
  }
  if (!employeesDataStore[currentEmpId].years) {
    employeesDataStore[currentEmpId].years = {};
  }

  allYearsStore = employeesDataStore[currentEmpId].years;
  window.allYearsStore = allYearsStore;

  const empNameEl = document.getElementById("empName");
  if (empNameEl) empNameEl.value = emp.name;
  const empDeptEl = document.getElementById("empDept");
  if (empDeptEl) empDeptEl.value = emp.dept || "";
  const empCardIdEl = document.getElementById("empCardId");
  if (empCardIdEl) empCardIdEl.value = emp.cardId || "";
  const empStartEl = document.getElementById("empStartDate");
  if (empStartEl) empStartEl.value = emp.startDate || "21/7/2025";
  const empProbationEl = document.getElementById("empProbationEndDate");
  if (empProbationEl) empProbationEl.value = emp.probationEndDate || "20/9/2025";

  initializeDefaultData();
  loadConfigStoreToInputs(currentMonth);
  renderAnnualLeaveTable();
}

function saveCurrentEmployeeData() {
  if (!currentEmpId) return;

  const emp = employeesList.find(e => e.id === currentEmpId);
  if (emp) {
    const empNameEl = document.getElementById("empName");
    if (empNameEl && empNameEl.value.trim()) emp.name = empNameEl.value.trim();
    const empDeptEl = document.getElementById("empDept");
    if (empDeptEl && empDeptEl.value.trim()) emp.dept = empDeptEl.value.trim();
    const empCardIdEl = document.getElementById("empCardId");
    if (empCardIdEl && empCardIdEl.value.trim()) emp.cardId = empCardIdEl.value.trim();
    const empStartEl = document.getElementById("empStartDate");
    if (empStartEl && empStartEl.value.trim()) emp.startDate = empStartEl.value.trim();
    const empProbationEl = document.getElementById("empProbationEndDate");
    if (empProbationEl && empProbationEl.value.trim()) emp.probationEndDate = empProbationEl.value.trim();
    const elLeave = document.getElementById("annualLeaveTotal");
    if (elLeave && elLeave.value.trim() !== "" && !isNaN(parseFloat(elLeave.value))) {
      const val = parseFloat(elLeave.value);
      if (!allYearsStore[currentYear]) allYearsStore[currentYear] = {};
      allYearsStore[currentYear].annualLeaveTotalManual = val;
      allYearsStore[currentYear].annualLeaveTotal = val;
      emp.annualLeaveTotal = val;
    }
    const elLeaveUsed = document.getElementById("annualLeaveUsed");
    if (elLeaveUsed && elLeaveUsed.value.trim() !== "" && !isNaN(parseFloat(elLeaveUsed.value))) {
      const val = parseFloat(elLeaveUsed.value);
      const stats = getEmployeeAnnualLeaveStats(currentEmpId, currentYear);
      const tUsed = stats ? stats.timesheetUsed : 0;
      const priorVal = Math.max(0, Math.round((val - tUsed) * 10) / 10);
      if (!allYearsStore[currentYear]) allYearsStore[currentYear] = {};
      allYearsStore[currentYear].annualLeaveUsedManual = priorVal;
    }
  }

  saveCurrentMonthInputsToConfigStore();
  saveYearToMemoryAndStorage(currentYear);

  if (!employeesDataStore[currentEmpId]) {
    employeesDataStore[currentEmpId] = { years: {} };
  }
  employeesDataStore[currentEmpId].years = JSON.parse(JSON.stringify(allYearsStore));

  try {
    localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
    localStorage.setItem("app_current_emp_id", currentEmpId);
    localStorage.setItem("emp_data_" + currentEmpId, JSON.stringify(employeesDataStore[currentEmpId]));
  } catch (e) {}
}

async function switchEmployee(targetEmpId) {
  if (!targetEmpId || targetEmpId === currentEmpId) return;
  if (currentAuthRole === "employee" && targetEmpId !== currentAuthEmpId) {
    showToast("⚠️ Bạn chỉ có quyền xem bảng công của chính mình!");
    return;
  }
  // 1. Lưu toàn bộ dữ liệu của nhân viên vừa chuyển đi
  saveCurrentEmployeeData();
  saveYearToMemoryAndStorage(currentYear);
  if (typeof saveCurrentMonthToBackend === "function") {
    await saveCurrentMonthToBackend(true, currentEmpId);
  }

  // 2. Admin đổi nhân viên: lưu & đồng bộ xong rồi RELOAD trang để nạp dữ liệu sạch 100%
  if (currentAuthRole === "admin") {
    try {
      if (typeof firebaseSyncTimer !== "undefined" && firebaseSyncTimer) clearTimeout(firebaseSyncTimer);
      if (typeof pushToFirebase === "function") await pushToFirebase(true);
    } catch (e) {}
    localStorage.setItem("app_current_emp_id", targetEmpId);
    const targetEmp = employeesList.find(e => e.id === targetEmpId);
    try {
      sessionStorage.setItem("after_switch_state", JSON.stringify({
        month: currentMonth,
        year: currentYear,
        view: currentView,
        toast: targetEmp ? `👤 Đã chuyển sang: ${targetEmp.name} (MST: ${targetEmp.cardId || "---"})` : ""
      }));
    } catch (e) {}
    window.location.reload();
    return;
  }

  // Chuyển ID sang nhân viên mới (luồng không reload)
  currentEmpId = targetEmpId;
  window.currentEmpId = currentEmpId;
  localStorage.setItem("app_current_emp_id", currentEmpId);

  // 3. Xóa sạch RAM hiện tại để KHÔNG BAO GIỜ bị rò rỉ dữ liệu cũ sang nhân viên mới
  monthlyStore = {};
  monthlyConfigStore = {};
  window.monthlyStore = monthlyStore;
  window.monthlyConfigStore = monthlyConfigStore;

  // 4. Nạp hồ sơ của nhân viên mới
  loadEmployeeData(currentEmpId);
  if (typeof loadAllMonthsFromBackendOrStorage === "function") {
    await loadAllMonthsFromBackendOrStorage(currentYear, currentEmpId);
  }
  if (typeof loadFromBackendOrStorage === "function") {
    await loadFromBackendOrStorage(currentMonth, currentYear, currentEmpId);
  }

  renderEmployeeSelect();
  loadConfigStoreToInputs(currentMonth);
  renderUnifiedTable();
  recalculateMonth();
  renderYearSummary();
  renderMultiYearSummary();
  renderAnnualLeaveTable();
  if (typeof window.GoldApp !== "undefined" && currentView === "gold") {
    window.GoldApp.reloadForCurrentEmployee();
  }
  if (typeof window.FinanceApp !== "undefined" && currentView === "finance") {
    window.FinanceApp.reloadForCurrentEmployee();
  }
  triggerFirebaseAutoSync();

  const emp = employeesList.find(e => e.id === currentEmpId);
  if (emp) showToast(`👤 Đã chuyển sang: ${emp.name} (MST: ${emp.cardId || "---"})`);
}

function renderEmployeeSelect() {
  const selects = [
    document.getElementById("selectEmployee"),
    document.getElementById("selectEmployeeSummary")
  ];
  // Nếu đang là nhân viên đăng nhập: chỉ hiện hồ sơ của chính người đó
  const listToRender = (currentAuthRole === "employee" && currentAuthEmpId)
    ? employeesList.filter(e => e.id === currentAuthEmpId)
    : employeesList;

  selects.forEach(sel => {
    if (!sel) return;
    sel.innerHTML = "";
    listToRender.forEach(emp => {
      const opt = document.createElement("option");
      opt.value = emp.id;
      opt.textContent = `${emp.name}${emp.cardId ? ` [${emp.cardId}]` : ""}${emp.dept ? ` (${emp.dept})` : ""}`;
      if (emp.id === currentEmpId) opt.selected = true;
      sel.appendChild(opt);
    });
  });

  applyAuthUI();
}

function addNewEmployee(name, dept, cardId, annualLeaveTotal, baseSalary, posAllowance, senAllowance, bankAccount, bankName, startDate, probationEndDate, annualLeaveUsed, extraSalaryConfig) {
  if (currentAuthRole !== "admin") { showToast("⚠️ Chỉ Admin mới có quyền thêm nhân viên!", "error"); return; }
  saveCurrentEmployeeData();

  const newId = "emp_" + Date.now();
  const newEmp = {
    id: newId,
    name: name.trim() || "Nhân viên mới",
    dept: (dept || "").trim(),
    cardId: (cardId || "").trim() || ("NV" + Date.now().toString().slice(-4)),
    annualLeaveTotal: (annualLeaveTotal !== undefined && !isNaN(annualLeaveTotal)) ? parseFloat(annualLeaveTotal) : 10,
    startDate: (startDate !== undefined) ? startDate.trim() : "",
    probationEndDate: (probationEndDate !== undefined) ? probationEndDate.trim() : "",
    baseSalary: (baseSalary !== undefined && !isNaN(baseSalary) && baseSalary > 0) ? baseSalary : 6300000,
    posAllowance: (posAllowance !== undefined && !isNaN(posAllowance)) ? posAllowance : 0,
    senAllowance: (senAllowance !== undefined && !isNaN(senAllowance)) ? senAllowance : 0,
    bankAccount: bankAccount || "",
    bankName: bankName || ""
  };
  employeesList.push(newEmp);
  window.employeesList = employeesList;

  currentEmpId = newId;
  window.currentEmpId = currentEmpId;

  const customCfg = getDefaultSalaryConfig(currentMonth);
  if (extraSalaryConfig && typeof extraSalaryConfig === "object") {
    Object.assign(customCfg, extraSalaryConfig);
  } else {
    if (baseSalary !== undefined && !isNaN(baseSalary) && baseSalary > 0) {
      customCfg.baseSalary = baseSalary;
    }
    customCfg.positionAllowance = (posAllowance !== undefined && !isNaN(posAllowance)) ? posAllowance : 0;
    customCfg.seniorityAllowance = (senAllowance !== undefined && !isNaN(senAllowance)) ? senAllowance : 0;
    customCfg.bankAccount = (bankAccount !== undefined && bankAccount !== null) ? bankAccount.trim() : "";
    customCfg.bankName = (bankName !== undefined && bankName !== null) ? bankName.trim() : "";
  }

  const newCfgs = {};
  for (let m = 1; m <= 12; m++) {
    newCfgs[m] = Object.assign({}, customCfg);
    writeCfgStorage(currentYear, m, newCfgs[m], newId);
    writeAttStorage(currentYear, m, {}, newId);
  }

  const newYears = {};
  newYears[currentYear] = {
    attendance: {},
    configs: newCfgs,
    annualLeaveTotal: newEmp.annualLeaveTotal,
    annualLeaveTotalManual: newEmp.annualLeaveTotal
  };
  if (annualLeaveUsed !== undefined && !isNaN(annualLeaveUsed)) {
    newYears[currentYear].annualLeaveUsedManual = parseFloat(annualLeaveUsed);
  }

  employeesDataStore[newId] = { years: newYears };
  try {
    localStorage.setItem("emp_data_" + newId, JSON.stringify(employeesDataStore[newId]));
    localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
    localStorage.setItem("app_current_emp_id", currentEmpId);
  } catch (e) {}

  // Đồng bộ nhân viên mới sang CSDL Backend nếu có
  if (isBackendConnected) {
    try {
      fetch(`${API_BASE}/api/employees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: newEmp.id,
          name: newEmp.name,
          dept: newEmp.dept,
          card_id: newEmp.cardId,
          start_date: newEmp.startDate,
          probation_end_date: newEmp.probationEndDate,
          annual_leave_total: newEmp.annualLeaveTotal
        })
      });
      // Lưu luôn cấu hình lương tháng hiện tại cho nhân viên này lên SQLite
      const cfgPayload = Object.assign({ emp_id: newId, year: currentYear, month: currentMonth }, customCfg);
      fetch(`${API_BASE}/api/config/${currentYear}/${currentMonth}?emp_id=${encodeURIComponent(newId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfgPayload)
      });
    } catch (e) {}
  }

  loadEmployeeData(currentEmpId);
  renderEmployeeSelect();
  renderUnifiedTable();
  renderMultiYearSummary();
  triggerFirebaseAutoSync();

  showToast(`🎉 Đã thêm nhân viên: ${newEmp.name} (MST: ${newEmp.cardId})!`);
}

function updateCurrentEmployeeInfo(name, dept, cardId, annualLeaveTotal, baseSalary, posAllowance, senAllowance, bankAccount, bankName, startDate, probationEndDate, annualLeaveUsed, extraSalaryConfig) {
  if (currentAuthRole !== "admin") { showToast("⚠️ Chỉ Admin mới có quyền sửa hồ sơ nhân viên!", "error"); return; }
  const emp = employeesList.find(e => e.id === currentEmpId);
  if (!emp) return;
  if (name && name.trim()) emp.name = name.trim();
  if (dept !== undefined) emp.dept = dept.trim();
  if (cardId !== undefined && cardId.trim()) emp.cardId = cardId.trim();
  if (startDate !== undefined) emp.startDate = startDate.trim();
  if (probationEndDate !== undefined) emp.probationEndDate = probationEndDate.trim();
  if (annualLeaveTotal !== undefined && !isNaN(annualLeaveTotal)) {
    emp.annualLeaveTotal = parseFloat(annualLeaveTotal);
    if (!allYearsStore[currentYear]) allYearsStore[currentYear] = { attendance: {}, configs: {} };
    allYearsStore[currentYear].annualLeaveTotal = emp.annualLeaveTotal;
    allYearsStore[currentYear].annualLeaveTotalManual = emp.annualLeaveTotal;
    if (employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years) {
      if (!employeesDataStore[currentEmpId].years[currentYear]) employeesDataStore[currentEmpId].years[currentYear] = { attendance: {}, configs: {} };
      employeesDataStore[currentEmpId].years[currentYear].annualLeaveTotal = emp.annualLeaveTotal;
      employeesDataStore[currentEmpId].years[currentYear].annualLeaveTotalManual = emp.annualLeaveTotal;
    }
  }
  if (annualLeaveUsed !== undefined && !isNaN(annualLeaveUsed)) {
    if (!allYearsStore[currentYear]) allYearsStore[currentYear] = { attendance: {}, configs: {} };
    allYearsStore[currentYear].annualLeaveUsedManual = parseFloat(annualLeaveUsed);
    if (employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years) {
      if (!employeesDataStore[currentEmpId].years[currentYear]) employeesDataStore[currentEmpId].years[currentYear] = { attendance: {}, configs: {} };
      employeesDataStore[currentEmpId].years[currentYear].annualLeaveUsedManual = parseFloat(annualLeaveUsed);
    }
  }

  const empNameEl = document.getElementById("empName");
  if (empNameEl) empNameEl.value = emp.name;
  const empDeptEl = document.getElementById("empDept");
  if (empDeptEl) empDeptEl.value = emp.dept;
  const empCardIdEl = document.getElementById("empCardId");
  if (empCardIdEl) empCardIdEl.value = emp.cardId || "";
  const empStartEl = document.getElementById("empStartDate");
  if (empStartEl) empStartEl.value = emp.startDate || "21/7/2025";
  const empProbationEl = document.getElementById("empProbationEndDate");
  if (empProbationEl) empProbationEl.value = emp.probationEndDate || "20/9/2025";
  const leaveTotalEl = document.getElementById("annualLeaveTotal");
  if (leaveTotalEl) leaveTotalEl.value = emp.annualLeaveTotal || 10;

  if (!monthlyConfigStore[currentMonth]) {
    monthlyConfigStore[currentMonth] = getDefaultSalaryConfig(currentMonth);
  }
  const cfg = monthlyConfigStore[currentMonth];
  if (extraSalaryConfig && typeof extraSalaryConfig === "object") {
    Object.assign(cfg, extraSalaryConfig);
    if (extraSalaryConfig.baseSalary) emp.baseSalary = extraSalaryConfig.baseSalary;
    if (extraSalaryConfig.positionAllowance !== undefined) emp.posAllowance = extraSalaryConfig.positionAllowance;
    if (extraSalaryConfig.seniorityAllowance !== undefined) emp.senAllowance = extraSalaryConfig.seniorityAllowance;
    if (extraSalaryConfig.bankAccount) emp.bankAccount = extraSalaryConfig.bankAccount;
    if (extraSalaryConfig.bankName) emp.bankName = extraSalaryConfig.bankName;
    writeCfgStorage(currentYear, currentMonth, cfg, currentEmpId);
    loadConfigStoreToInputs(currentMonth);
  } else {
    if (baseSalary !== undefined && !isNaN(baseSalary) && baseSalary > 0) {
      cfg.baseSalary = baseSalary;
      emp.baseSalary = baseSalary;
      const el = document.getElementById("baseSalary");
      if (el) el.value = baseSalary;
    }
    if (posAllowance !== undefined && !isNaN(posAllowance)) {
      cfg.positionAllowance = posAllowance;
      emp.posAllowance = posAllowance;
      const el = document.getElementById("positionAllowance");
      if (el) el.value = posAllowance;
    }
    if (senAllowance !== undefined && !isNaN(senAllowance)) {
      cfg.seniorityAllowance = senAllowance;
      emp.senAllowance = senAllowance;
      const el = document.getElementById("seniorityAllowance");
      if (el) el.value = senAllowance;
    }
    if (bankAccount !== undefined) {
      cfg.bankAccount = bankAccount.trim();
      emp.bankAccount = cfg.bankAccount;
      const el = document.getElementById("bankAccount");
      if (el) el.value = cfg.bankAccount;
    }
    if (bankName !== undefined) {
      cfg.bankName = bankName.trim();
      emp.bankName = cfg.bankName;
      const el = document.getElementById("bankName");
      if (el) el.value = cfg.bankName;
    }
    writeCfgStorage(currentYear, currentMonth, cfg, currentEmpId);
  }

  saveCurrentEmployeeData();
  renderEmployeeSelect();
  recalculateMonth();
  renderYearSummary();
  renderMultiYearSummary();
  triggerFirebaseAutoSync();
  showToast(`✏️ Đã cập nhật thông tin: ${emp.name}`);
}
const renameCurrentEmployee = updateCurrentEmployeeInfo;

function deleteCurrentEmployee() {
  if (currentAuthRole !== "admin") { showToast("⚠️ Chỉ Admin mới có quyền xóa nhân viên!", "error"); return; }
  if (employeesList.length <= 1) {
    const currentName = employeesList[0]?.name || "này";
    const confirmed = confirm(
      `Đây là nhân viên duy nhất trong hệ thống ("${currentName}").\n\n` +
      `Bạn có muốn XÓA SẠCH toàn bộ ngày chấm công và đặt lại nhân viên này về trạng thái mới hoàn toàn không?`
    );
    if (!confirmed) return;

    const newName = prompt("Nhập tên cho nhân viên mới:", "Nhân viên mới");
    if (!newName) return;
    const newCard = prompt("Nhập mã số thẻ:", "NV0001") || "NV0001";

    const empId = employeesList[0].id;
    employeesList[0].name = newName.trim();
    employeesList[0].cardId = newCard.trim();
    employeesList[0].dept = "Bộ phận Kỹ thuật";

    // Xóa sạch toàn bộ chấm công trong RAM và Storage
    monthlyStore = {};
    window.monthlyStore = monthlyStore;
    allYearsStore = {};
    window.allYearsStore = allYearsStore;
    employeesDataStore[empId] = {
      profile: employeesList[0],
      years: {}
    };

    // Xóa tất cả các key attendance và config liên quan trong localStorage
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(`att_${empId}_`) || k.startsWith(`att_`) || k.startsWith(`cfg_${empId}_`))) {
        localStorage.removeItem(k);
      }
    }
    localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
    localStorage.setItem("emp_data_" + empId, JSON.stringify(employeesDataStore[empId]));

    // Gọi API xóa và đặt lại trên Backend
    if (isBackendConnected) {
      fetch(`${API_BASE}/api/employees/${encodeURIComponent(empId)}`, { method: "DELETE" }).then(() => {
        fetch(`${API_BASE}/api/employees`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(employeesList[0])
        });
      }).catch(e => console.warn(e));
    }

    // Xóa trên Firebase
    if (typeof FIREBASE_DB_URL !== "undefined") {
      fetch(FIREBASE_DB_URL, { method: "DELETE" }).catch(e => console.warn(e));
    }

    initializeDefaultData();
    loadConfigStoreToInputs(currentMonth);
    renderEmployeeSelect();
    renderUnifiedTable();
    recalculateMonth();
    renderYearSummary();
    renderMultiYearSummary();
    showToast(`✨ Đã làm mới nhân viên: ${newName.trim()}! Bắt đầu nhập dữ liệu mới.`);
    return;
  }
  const emp = employeesList.find(e => e.id === currentEmpId);
  const empName = emp ? emp.name : "này";
  if (!confirm(`Bạn có chắc chắn muốn xóa nhân viên "${empName}"?\nToàn bộ dữ liệu chấm công và bảng lương của nhân viên này sẽ bị xóa.`)) {
    return;
  }

  const toDelete = currentEmpId;
  employeesList = employeesList.filter(e => e.id !== toDelete);
  window.employeesList = employeesList;
  delete employeesDataStore[toDelete];
  try {
    localStorage.removeItem("emp_data_" + toDelete);
    localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
    // Dọn dẹp toàn bộ dữ liệu cache của nhân viên bị xóa
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(`att_${toDelete}_`) || k.startsWith(`cfg_${toDelete}_`))) {
        localStorage.removeItem(k);
      }
    }
  } catch (e) {}

  // Xóa khỏi SQLite backend nếu có
  if (isBackendConnected) {
    try {
      fetch(`${API_BASE}/api/employees/${encodeURIComponent(toDelete)}`, { method: "DELETE" });
    } catch (e) {}
  }

  currentEmpId = employeesList[0].id;
  localStorage.setItem("app_current_emp_id", currentEmpId);

  loadEmployeeData(currentEmpId);
  renderEmployeeSelect();
  renderUnifiedTable();
  renderMultiYearSummary();
  triggerFirebaseAutoSync();

  showToast(`🗑️ Đã xóa nhân viên và chuyển sang: ${employeesList[0].name}`);
}

// Xóa sạch toàn bộ hệ thống để làm lại từ đầu (Factory Reset)
async function resetAllDataFactory() {
  if (currentAuthRole !== "admin") { showToast("⚠️ Chỉ Admin mới có quyền Reset toàn bộ hệ thống!", "error"); return; }
  const confirmed = confirm(
    "⚠️ CẢNH BÁO NGUY HIỂM: BẠN CÓ CHẮC CHẮN MUỐN XÓA TOÀN BỘ DỮ LIỆU?\n\n" +
    "• Toàn bộ danh sách nhân viên sẽ bị xóa.\n" +
    "• Toàn bộ bảng chấm công và phiếu lương của tất cả các năm sẽ bị xóa sạch.\n" +
    "• Dữ liệu trên máy tính, Firebase Cloud và CSDL SQLite sẽ được đưa về trạng thái mới hoàn toàn.\n\n" +
    "Hành động này KHÔNG THỂ HOÀN TÁC! Bạn có chắc muốn tiếp tục?"
  );
  if (!confirmed) return;

  const doubleCheck = prompt("Để xác nhận xóa sạch, vui lòng gõ 'XOA' vào ô bên dưới:", "");
  if (doubleCheck !== "XOA" && doubleCheck !== "xoa") {
    alert("Đã hủy thao tác xóa.");
    return;
  }

  // 1. Xóa sạch trên Firebase
  try {
    await fetch("https://bangcong-463ae-default-rtdb.firebaseio.com/bangcong_data.json", { method: "DELETE" });
  } catch(e) {}

  // 2. Xóa sạch trên Backend SQLite
  try {
    await fetch(`${API_BASE}/api/reset-all`, { method: "POST" });
  } catch(e) {}

  // 3. Xóa sạch localStorage của trình duyệt
  localStorage.clear();

  // 4. Tải lại trang để mở ra giao diện mới tinh 100%
  alert("✅ Đã xóa toàn bộ dữ liệu thành công! Trang web sẽ tự động tải lại trạng thái ban đầu.");
  window.location.reload();
}
window.resetAllDataFactory = resetAllDataFactory;

function setupEmployeeEventListeners() {
  const selEmp = document.getElementById("selectEmployee");
  if (selEmp) {
    selEmp.addEventListener("change", (e) => {
      switchEmployee(e.target.value);
    });
  }
  const selEmpSum = document.getElementById("selectEmployeeSummary");
  if (selEmpSum) {
    selEmpSum.addEventListener("change", (e) => {
      switchEmployee(e.target.value);
    });
  }

  const modal = document.getElementById("modalEmployee");
  const modalTitle = document.getElementById("modalEmployeeTitle");
  const modalMode = document.getElementById("modalEmpMode");
  const modalName = document.getElementById("modalEmpName");
  const modalCardId = document.getElementById("modalEmpCardId");
  const modalDept = document.getElementById("modalEmpDept");
  const modalAnnualLeave = document.getElementById("modalEmpAnnualLeave");
  const modalAnnualLeaveUsed = document.getElementById("modalEmpAnnualLeaveUsed");
  const modalStartDate = document.getElementById("modalEmpStartDate");
  const modalProbationEndDate = document.getElementById("modalEmpProbationEndDate");
  const modalSalaryRow = document.getElementById("modalSalaryRow");
  const modalSalary = document.getElementById("modalEmpBaseSalary");
  const modalPosAllowance = document.getElementById("modalEmpPosAllowance");
  const modalSenAllowance = document.getElementById("modalEmpSenAllowance");
  const modalBankAccount = document.getElementById("modalEmpBankAccount");
  const modalBankName = document.getElementById("modalEmpBankName");

  // Các khoản phụ cấp trong modal
  const modalGas = document.getElementById("modalEmpGas");
  const modalHouse = document.getElementById("modalEmpHouse");
  const modalChild = document.getElementById("modalEmpChild");
  const modalSafety = document.getElementById("modalEmpSafety");
  const modalNight = document.getElementById("modalEmpNight");
  const modalMealNight = document.getElementById("modalEmpMealNight");
  const modalPeriod = document.getElementById("modalEmpPeriod");
  const modalOther = document.getElementById("modalEmpOther");

  // Các khoản thưởng trong modal
  const modalBonusAtt = document.getElementById("modalEmpBonusAtt");
  const modalBonusFullAtt = document.getElementById("modalEmpBonusFullAtt");
  const modalBonusEfficiency = document.getElementById("modalEmpBonusEfficiency");
  const modalBonusQualityStar = document.getElementById("modalEmpBonusQualityStar");
  const modalBonusPerformance = document.getElementById("modalEmpBonusPerformance");
  const modalBonusKPI = document.getElementById("modalEmpBonusKPI");
  const modalKpiCoeff = document.getElementById("modalEmpKpiCoeff");
  const modalBonusRecruitment = document.getElementById("modalEmpBonusRecruitment");

  const btnClose = document.getElementById("btnCloseEmpModal");
  const btnCancel = document.getElementById("btnCancelEmpModal");
  const form = document.getElementById("formEmployee");

  const openModal = (mode) => {
    if (!modal) return;
    modalMode.value = mode;
    if (mode === "add") {
      modalTitle.innerHTML = `<i class="fa-solid fa-user-plus"></i> Thêm Nhân Viên Mới`;
      modalName.value = "";
      if (modalCardId) modalCardId.value = "";
      modalDept.value = "";
      if (modalAnnualLeave) modalAnnualLeave.value = "10";
      if (modalAnnualLeaveUsed) modalAnnualLeaveUsed.value = "0";
      if (modalStartDate) modalStartDate.value = "";
      if (modalProbationEndDate) modalProbationEndDate.value = "";
      if (modalSalary) modalSalary.value = "6300000";
      if (modalPosAllowance) modalPosAllowance.value = "0";
      if (modalSenAllowance) modalSenAllowance.value = "0";
      if (modalBankAccount) modalBankAccount.value = "";
      if (modalBankName) modalBankName.value = "";

      // Phụ cấp mặc định
      if (modalGas) modalGas.value = "500000";
      if (modalHouse) modalHouse.value = "500000";
      if (modalChild) modalChild.value = "0";
      if (modalSafety) modalSafety.value = "0";
      if (modalNight) modalNight.value = "0";
      if (modalMealNight) modalMealNight.value = "0";
      if (modalPeriod) modalPeriod.value = "0";
      if (modalOther) modalOther.value = "0";

      // Thưởng mặc định
      if (modalBonusAtt) modalBonusAtt.value = "600000";
      if (modalBonusFullAtt) modalBonusFullAtt.value = "0";
      if (modalBonusEfficiency) modalBonusEfficiency.value = "0";
      if (modalBonusQualityStar) modalBonusQualityStar.value = "0";
      if (modalBonusPerformance) modalBonusPerformance.value = "0";
      if (modalBonusKPI) modalBonusKPI.value = "3050000";
      if (modalKpiCoeff) modalKpiCoeff.value = "1";
      if (modalBonusRecruitment) modalBonusRecruitment.value = "0";
    } else {
      modalTitle.innerHTML = `<i class="fa-solid fa-pen"></i> Chỉnh Sửa Hồ Sơ & Mức Lương Nhân Viên`;
      const emp = employeesList.find(e => e.id === currentEmpId);
      const curLeaveStats = getEmployeeAnnualLeaveStats(currentEmpId, currentYear);
      modalName.value = emp ? emp.name : "";
      if (modalCardId) modalCardId.value = emp ? (emp.cardId || "") : "";
      modalDept.value = emp ? (emp.dept || "") : "";
      if (modalAnnualLeave) modalAnnualLeave.value = emp ? (emp.annualLeaveTotal !== undefined ? emp.annualLeaveTotal : 10) : 10;
      if (modalAnnualLeaveUsed) modalAnnualLeaveUsed.value = curLeaveStats.usedInYear;
      if (modalStartDate) modalStartDate.value = emp ? (emp.startDate || "21/7/2025") : "21/7/2025";
      if (modalProbationEndDate) modalProbationEndDate.value = emp ? (emp.probationEndDate || "20/9/2025") : "20/9/2025";
      const cfg = monthlyConfigStore[currentMonth] || getDefaultSalaryConfig(currentMonth);
      if (modalSalary) modalSalary.value = cfg.baseSalary || 6300000;
      if (modalPosAllowance) modalPosAllowance.value = cfg.positionAllowance !== undefined ? cfg.positionAllowance : (currentEmpId === "emp_default" ? 2450000 : 0);
      if (modalSenAllowance) modalSenAllowance.value = cfg.seniorityAllowance !== undefined ? cfg.seniorityAllowance : (currentEmpId === "emp_default" ? 100000 : 0);
      if (modalBankAccount) modalBankAccount.value = cfg.bankAccount !== undefined ? cfg.bankAccount : (currentEmpId === "emp_default" ? "STK: 102884878810" : "");
      if (modalBankName) modalBankName.value = cfg.bankName !== undefined ? cfg.bankName : (currentEmpId === "emp_default" ? "VietinBank" : "");

      // Phụ cấp hiện tại
      if (modalGas) modalGas.value = (cfg.allowanceGas !== undefined) ? cfg.allowanceGas : 500000;
      if (modalHouse) modalHouse.value = (cfg.allowanceHouse !== undefined) ? cfg.allowanceHouse : 500000;
      if (modalChild) modalChild.value = (cfg.allowanceChild !== undefined) ? cfg.allowanceChild : 0;
      if (modalSafety) modalSafety.value = (cfg.allowanceSafety !== undefined) ? cfg.allowanceSafety : 0;
      if (modalNight) modalNight.value = (cfg.allowanceNight !== undefined) ? cfg.allowanceNight : 0;
      if (modalMealNight) modalMealNight.value = (cfg.allowanceMealNight !== undefined) ? cfg.allowanceMealNight : 0;
      if (modalPeriod) modalPeriod.value = (cfg.allowancePeriod !== undefined) ? cfg.allowancePeriod : 0;
      if (modalOther) modalOther.value = (cfg.allowanceOther !== undefined) ? cfg.allowanceOther : 0;

      // Thưởng hiện tại
      if (modalBonusAtt) modalBonusAtt.value = (cfg.bonusAttendance !== undefined) ? cfg.bonusAttendance : 600000;
      if (modalBonusFullAtt) modalBonusFullAtt.value = (cfg.bonusFullAttendance !== undefined) ? cfg.bonusFullAttendance : 0;
      if (modalBonusEfficiency) modalBonusEfficiency.value = (cfg.bonusEfficiency !== undefined) ? cfg.bonusEfficiency : 0;
      if (modalBonusQualityStar) modalBonusQualityStar.value = (cfg.bonusQualityStar !== undefined) ? cfg.bonusQualityStar : 0;
      if (modalBonusPerformance) modalBonusPerformance.value = (cfg.bonusPerformance !== undefined) ? cfg.bonusPerformance : 0;
      if (modalBonusKPI) modalBonusKPI.value = (cfg.bonusKPI !== undefined) ? cfg.bonusKPI : 3050000;
      if (modalKpiCoeff) modalKpiCoeff.value = (cfg.kpiCoeff !== undefined) ? cfg.kpiCoeff : 1;
      if (modalBonusRecruitment) modalBonusRecruitment.value = (cfg.bonusRecruitment !== undefined) ? cfg.bonusRecruitment : 0;
    }
    if (modalSalaryRow) modalSalaryRow.classList.remove("hidden");
    modal.classList.remove("hidden");
    modalName.focus();
  };

  const closeModal = () => {
    if (modal) modal.classList.add("hidden");
  };

  const btnAdd = document.getElementById("btnAddNewEmp");
  if (btnAdd) btnAdd.addEventListener("click", () => openModal("add"));
  const btnRename = document.getElementById("btnRenameEmp");
  if (btnRename) btnRename.addEventListener("click", () => openModal("rename"));
  const btnDel = document.getElementById("btnDeleteEmp");
  if (btnDel) btnDel.addEventListener("click", () => deleteCurrentEmployee());

  if (btnClose) btnClose.addEventListener("click", closeModal);
  if (btnCancel) btnCancel.addEventListener("click", closeModal);

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = modalName.value.trim();
      const cardId = modalCardId ? modalCardId.value.trim() : "";
      const dept = modalDept.value.trim();
      const annualLeave = modalAnnualLeave ? (parseFloat(modalAnnualLeave.value) || 10) : 10;
      const annualLeaveUsed = modalAnnualLeaveUsed && modalAnnualLeaveUsed.value !== "" ? (parseFloat(modalAnnualLeaveUsed.value) || 0) : undefined;
      const sDate = modalStartDate ? modalStartDate.value.trim() : "";
      const pDate = modalProbationEndDate ? modalProbationEndDate.value.trim() : "";
      if (!name) return;
      const baseSal = modalSalary ? (parseFloat(modalSalary.value) || 6300000) : 6300000;
      const posAll = modalPosAllowance ? (parseFloat(modalPosAllowance.value) || 0) : 0;
      const senAll = modalSenAllowance ? (parseFloat(modalSenAllowance.value) || 0) : 0;
      const bankAcc = modalBankAccount ? modalBankAccount.value.trim() : "";
      const bankNm = modalBankName ? modalBankName.value.trim() : "";

      const extraSalaryConfig = {
        baseSalary: baseSal,
        positionAllowance: posAll,
        seniorityAllowance: senAll,
        allowanceGas: modalGas && modalGas.value !== "" ? (parseFloat(modalGas.value) || 0) : 500000,
        allowanceHouse: modalHouse && modalHouse.value !== "" ? (parseFloat(modalHouse.value) || 0) : 500000,
        allowanceChild: modalChild && modalChild.value !== "" ? (parseFloat(modalChild.value) || 0) : 0,
        allowanceSafety: modalSafety && modalSafety.value !== "" ? (parseFloat(modalSafety.value) || 0) : 0,
        allowanceNight: modalNight && modalNight.value !== "" ? (parseFloat(modalNight.value) || 0) : 0,
        allowanceMealNight: modalMealNight && modalMealNight.value !== "" ? (parseFloat(modalMealNight.value) || 0) : 0,
        allowancePeriod: modalPeriod && modalPeriod.value !== "" ? (parseFloat(modalPeriod.value) || 0) : 0,
        allowanceOther: modalOther && modalOther.value !== "" ? (parseFloat(modalOther.value) || 0) : 0,
        bonusAttendance: modalBonusAtt && modalBonusAtt.value !== "" ? (parseFloat(modalBonusAtt.value) || 0) : 600000,
        bonusFullAttendance: modalBonusFullAtt && modalBonusFullAtt.value !== "" ? (parseFloat(modalBonusFullAtt.value) || 0) : 0,
        bonusEfficiency: modalBonusEfficiency && modalBonusEfficiency.value !== "" ? (parseFloat(modalBonusEfficiency.value) || 0) : 0,
        bonusQualityStar: modalBonusQualityStar && modalBonusQualityStar.value !== "" ? (parseFloat(modalBonusQualityStar.value) || 0) : 0,
        bonusPerformance: modalBonusPerformance && modalBonusPerformance.value !== "" ? (parseFloat(modalBonusPerformance.value) || 0) : 0,
        bonusKPI: modalBonusKPI && modalBonusKPI.value !== "" ? (parseFloat(modalBonusKPI.value) || 0) : 3050000,
        kpiCoeff: modalKpiCoeff && modalKpiCoeff.value !== "" ? (parseFloat(modalKpiCoeff.value) || 1) : 1,
        bonusRecruitment: modalBonusRecruitment && modalBonusRecruitment.value !== "" ? (parseFloat(modalBonusRecruitment.value) || 0) : 0,
        bankAccount: bankAcc,
        bankName: bankNm
      };

      if (modalMode.value === "add") {
        addNewEmployee(name, dept, cardId, annualLeave, baseSal, posAll, senAll, bankAcc, bankNm, sDate, pDate, annualLeaveUsed, extraSalaryConfig);
      } else {
        updateCurrentEmployeeInfo(name, dept, cardId, annualLeave, baseSal, posAll, senAll, bankAcc, bankNm, sDate, pDate, annualLeaveUsed, extraSalaryConfig);
      }
      renderAnnualLeaveTable();
      closeModal();
    });
  }

  // Tự động đồng bộ khi sửa trực tiếp họ tên / mã số thẻ / bộ phận / ngày phép trong bảng lương
  const elEmpName = document.getElementById("empName");
  if (elEmpName) {
    elEmpName.addEventListener("input", () => {
      const emp = employeesList.find(e => e.id === currentEmpId);
      if (emp) {
        emp.name = elEmpName.value.trim() || "Chưa đặt tên";
        renderEmployeeSelect();
        try {
          localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
        } catch (e) {}
        triggerFirebaseAutoSync();
      }
    });
  }
  const elEmpCardId = document.getElementById("empCardId");
  if (elEmpCardId) {
    elEmpCardId.addEventListener("input", () => {
      const emp = employeesList.find(e => e.id === currentEmpId);
      if (emp) {
        emp.cardId = elEmpCardId.value.trim();
        renderEmployeeSelect();
        try {
          localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
        } catch (e) {}
        triggerFirebaseAutoSync();
      }
    });
  }
  const elEmpDept = document.getElementById("empDept");
  if (elEmpDept) {
    elEmpDept.addEventListener("input", () => {
      const emp = employeesList.find(e => e.id === currentEmpId);
      if (emp) {
        emp.dept = elEmpDept.value.trim();
        renderEmployeeSelect();
        try {
          localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
        } catch (e) {}
        triggerFirebaseAutoSync();
      }
    });
  }

  // Sửa Ngày vào xưởng trực tiếp trên bảng
  const elEmpStartDate = document.getElementById("empStartDate");
  if (elEmpStartDate) {
    elEmpStartDate.addEventListener("input", () => {
      const emp = employeesList.find(e => e.id === currentEmpId);
      if (emp) {
        emp.startDate = elEmpStartDate.value.trim();
        try {
          localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
        } catch (e) {}
        saveCurrentEmployeeData();
        triggerFirebaseAutoSync();
      }
    });
  }

  // Sửa Ngày hết thử việc trực tiếp trên bảng
  const elEmpProbationEndDate = document.getElementById("empProbationEndDate");
  if (elEmpProbationEndDate) {
    elEmpProbationEndDate.addEventListener("input", () => {
      const emp = employeesList.find(e => e.id === currentEmpId);
      if (emp) {
        emp.probationEndDate = elEmpProbationEndDate.value.trim();
        try {
          localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
        } catch (e) {}
        saveCurrentEmployeeData();
        triggerFirebaseAutoSync();
      }
    });
  }

  // Sửa tổng ngày phép năm ngay trên bảng
  const elLeaveTotal = document.getElementById("annualLeaveTotal");
  if (elLeaveTotal) {
    elLeaveTotal.addEventListener("input", () => {
      const rawVal = elLeaveTotal.value.trim();
      if (rawVal === "") {
        if (!allYearsStore[currentYear]) allYearsStore[currentYear] = {};
        delete allYearsStore[currentYear].annualLeaveTotalManual;
        delete allYearsStore[currentYear].annualLeaveTotal;
        if (employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years && employeesDataStore[currentEmpId].years[currentYear]) {
          delete employeesDataStore[currentEmpId].years[currentYear].annualLeaveTotalManual;
          delete employeesDataStore[currentEmpId].years[currentYear].annualLeaveTotal;
        }
      } else {
        const val = parseFloat(rawVal);
        if (!isNaN(val) && val >= 0) {
          if (!allYearsStore[currentYear]) allYearsStore[currentYear] = { attendance: {}, configs: {} };
          allYearsStore[currentYear].annualLeaveTotalManual = val;
          allYearsStore[currentYear].annualLeaveTotal = val;
          const emp = employeesList.find(e => e.id === currentEmpId);
          if (emp) emp.annualLeaveTotal = val;

          if (!employeesDataStore[currentEmpId]) employeesDataStore[currentEmpId] = { years: {} };
          if (!employeesDataStore[currentEmpId].years) employeesDataStore[currentEmpId].years = {};
          if (!employeesDataStore[currentEmpId].years[currentYear]) {
            employeesDataStore[currentEmpId].years[currentYear] = {};
          }
          employeesDataStore[currentEmpId].years[currentYear].annualLeaveTotalManual = val;
          employeesDataStore[currentEmpId].years[currentYear].annualLeaveTotal = val;
        }
      }
      renderAnnualLeaveTable();
      saveCurrentEmployeeData();
      triggerFirebaseAutoSync();
    });
  }

  // Sửa số ngày phép đã nghỉ trực tiếp trên bảng (cho người cũ đã nghỉ từ các tháng trước)
  const elLeaveUsed = document.getElementById("annualLeaveUsed");
  if (elLeaveUsed) {
    elLeaveUsed.addEventListener("input", () => {
      const rawVal = elLeaveUsed.value.trim();
      if (rawVal === "") {
        if (!allYearsStore[currentYear]) allYearsStore[currentYear] = {};
        delete allYearsStore[currentYear].annualLeaveUsedManual;
        if (employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years && employeesDataStore[currentEmpId].years[currentYear]) {
          delete employeesDataStore[currentEmpId].years[currentYear].annualLeaveUsedManual;
        }
      } else {
        const val = parseFloat(rawVal);
        if (!isNaN(val) && val >= 0) {
          const stats = getEmployeeAnnualLeaveStats(currentEmpId, currentYear);
          const tUsed = stats ? stats.timesheetUsed : 0;
          const priorVal = Math.max(0, Math.round((val - tUsed) * 10) / 10);

          if (!allYearsStore[currentYear]) allYearsStore[currentYear] = { attendance: {}, configs: {} };
          allYearsStore[currentYear].annualLeaveUsedManual = priorVal;
          if (!employeesDataStore[currentEmpId]) employeesDataStore[currentEmpId] = { years: {} };
          if (!employeesDataStore[currentEmpId].years) employeesDataStore[currentEmpId].years = {};
          if (!employeesDataStore[currentEmpId].years[currentYear]) {
            employeesDataStore[currentEmpId].years[currentYear] = {};
          }
          employeesDataStore[currentEmpId].years[currentYear].annualLeaveUsedManual = priorVal;
        }
      }
      renderAnnualLeaveTable();
      saveCurrentEmployeeData();
      triggerFirebaseAutoSync();
    });
  }
}

// ========================================================
// HỆ THỐNG PHÂN QUYỀN & TRA CỨU BẢNG LƯƠNG NHÂN VIÊN
// (Nhân viên của ai xem của người đó theo Tên & Mã số thẻ)
// ========================================================

function normalizeSearchStr(s) {
  return (s || "")
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function renderLoginDatalist() {
  // Bảo mật: không hiển thị gợi ý tên hay mã số thẻ nhân viên ở màn hình đăng nhập
  const dl = document.getElementById("loginEmpDatalist");
  if (dl) dl.innerHTML = "";
}

function showAuthModal() {
  window.location.replace("login.html");
}

function hideAuthModal() {
  const modal = document.getElementById("authModal");
  if (modal) modal.classList.add("hidden");
}

function applyAuthUI() {
  const badge = document.getElementById("authBadge");
  const badgeText = document.getElementById("authBadgeText");
  const adminControls = document.getElementById("empAdminControls");
  const selEmp = document.getElementById("selectEmployee");
  const selEmpSummary = document.getElementById("selectEmployeeSummary");
  const empLockedLabel = document.getElementById("empLockedLabel");
  const empLockedSummaryLabel = document.getElementById("empLockedSummaryLabel");

  // Nhân viên và Admin ĐỀU ĐƯỢC PHÉP CHỈNH SỬA Bảng Chấm Công, Ngày Phép Tồn và Bảng Tính Tiền Lương của chính mình
  const inputsToEnable = [
    "empName", "empDept", "empCardId", "empStartDate", "empProbationEndDate",
    "annualLeaveTotal", "annualLeaveUsed",
    "baseSalary", "positionAllowance", "seniorityAllowance", "kpiCoeff", "kpiCoeffInline",
    "allowanceGas", "allowanceHouse", "allowanceChild", "allowanceSafety",
    "allowanceNight", "allowanceMealNight", "allowancePeriod", "allowanceOther",
    "bonusAttendance", "bonusFullAttendance", "bonusEfficiency", "bonusQualityStar", "bonusPerformance", "bonusKPI", "bonusRecruitment", "bankAccount", "bankName", "taxExemptToggle"
  ];

  inputsToEnable.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.readOnly = false;
      el.disabled = false;
      el.classList.remove("cursor-not-allowed", "bg-slate-100", "select-none", "opacity-80");
      el.removeAttribute("tabindex");
      el.title = "";
    }
  });

  // Mở khóa toàn bộ các ô trong Bảng Chấm Công
  document.querySelectorAll("#tbodyAttendanceUnified input").forEach(inp => {
    inp.readOnly = false;
    inp.disabled = false;
    inp.classList.remove("cursor-not-allowed", "bg-slate-50", "select-none");
    inp.removeAttribute("tabindex");
  });
  document.querySelectorAll("#tbodyAttendanceUnified select").forEach(sel => {
    sel.disabled = false;
    sel.classList.remove("cursor-not-allowed", "bg-slate-50", "pointer-events-none");
  });

  // Mở khóa các nút thao tác chấm công nhanh
  const quickButtons = [
    "btnQuickFillAllDay", "btnQuickFillAllNight", "btnQuickFillRotating", "btnQuickClearAll",
    "btnLoadSampleDec", "btnLoadSampleNov", "btnAddYearBtn", "btnAddYearQuick"
  ];
  quickButtons.forEach(btnId => {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("opacity-40", "cursor-not-allowed", "pointer-events-none");
    }
  });

  if (currentAuthRole === "admin") {
    if (badge) {
      badge.className = "inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] max-w-[165px] sm:max-w-[260px] truncate";
    }
    if (badgeText) badgeText.innerHTML = `<i class="fa-solid fa-shield-halved text-[#64748B] text-[11px] mr-1"></i>Quản trị viên`;
    if (adminControls) adminControls.style.display = "flex";
    if (selEmp) selEmp.style.display = "inline-block";
    if (selEmpSummary) selEmpSummary.style.display = "inline-block";
    if (empLockedLabel) empLockedLabel.classList.add("hidden");
    if (empLockedSummaryLabel) empLockedSummaryLabel.classList.add("hidden");
    const btnBackup = document.getElementById("btnOpenBackupRestore");
    const divBackup = document.getElementById("backupMenuDivider");
    if (btnBackup) btnBackup.classList.remove("hidden");
    if (divBackup) divBackup.classList.remove("hidden");
  } else if (currentAuthRole === "employee") {
    const emp = employeesList.find(e => e.id === currentAuthEmpId) || employeesList[0];
    if (badge) {
      badge.className = "inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0] max-w-[165px] sm:max-w-[260px] truncate";
    }
    if (badgeText) {
      badgeText.innerHTML = `<i class="fa-regular fa-id-badge text-[#64748B] text-[11px] mr-1"></i><b>${emp.name}</b> <span class="text-[#64748B] num-font">· ${emp.cardId || "---"}</span>`;
    }
    // Nhân viên không được thêm/xóa nhân viên khác, và chỉ xem hồ sơ của chính mình
    if (adminControls) adminControls.style.display = "none";
    if (selEmp) selEmp.style.display = "none";
    if (selEmpSummary) selEmpSummary.style.display = "none";
    if (empLockedLabel) {
      empLockedLabel.classList.remove("hidden");
      empLockedLabel.innerHTML = `${emp.name} <span class="ml-1 text-[11px] num-font font-semibold text-[#475569] bg-white px-1.5 py-0.5 rounded border border-[#E2E8F0]">${emp.cardId || "---"}</span>`;
    }
    if (empLockedSummaryLabel) {
      empLockedSummaryLabel.classList.remove("hidden");
      empLockedSummaryLabel.innerHTML = `${emp.name} <span class="ml-1 text-[11px] num-font font-semibold text-[#475569] bg-white px-1.5 py-0.5 rounded border border-[#E2E8F0]">${emp.cardId || "---"}</span>`;
    }
    // Nhân viên vẫn được mở Sao lưu & Khôi phục, nhưng chỉ tải/khôi phục dữ liệu của chính mình (không có nút Lưu Drive Admin)
    const btnBackup = document.getElementById("btnOpenBackupRestore");
    const divBackup = document.getElementById("backupMenuDivider");
    if (btnBackup) btnBackup.classList.remove("hidden");
    if (divBackup) divBackup.classList.remove("hidden");
  }

  // Phân quyền hiển thị tab "Quản Lý Mua Vàng" & "Quản Lý Thu Chi": chỉ hiện với nhân viên được Admin tích chọn
  const tabGold = document.getElementById("tabBtnGold");
  const tabFinance = document.getElementById("tabBtnFinance");
  const targetEmpIdForGold = (currentAuthRole === "employee" && currentAuthEmpId) ? currentAuthEmpId : currentEmpId;
  const activeEmpForGold = employeesList.find(e => e.id === targetEmpIdForGold);
  const canUseGold = Boolean(activeEmpForGold && activeEmpForGold.allowGold);
  const canUseFinance = Boolean(activeEmpForGold && activeEmpForGold.allowFinance);
  if (tabGold) {
    if (canUseGold) {
      tabGold.classList.remove("hidden");
    } else {
      tabGold.classList.add("hidden");
      if (currentView === "gold") {
        document.getElementById("tabBtnUnified")?.click();
      }
    }
  }
  if (tabFinance) {
    if (canUseFinance) {
      tabFinance.classList.remove("hidden");
    } else {
      tabFinance.classList.add("hidden");
      if (currentView === "finance") {
        document.getElementById("tabBtnUnified")?.click();
      }
    }
  }
}

function setAuthRole(role, empId = null) {
  currentAuthRole = role;
  currentAuthEmpId = empId;
  window.currentAuthRole = currentAuthRole;
  window.currentAuthEmpId = currentAuthEmpId;

  sessionStorage.setItem("app_auth_role", role);
  localStorage.setItem("app_auth_role", role);
  if (empId) {
    sessionStorage.setItem("app_auth_empid", empId);
    localStorage.setItem("app_auth_empid", empId);
  } else {
    sessionStorage.removeItem("app_auth_empid");
    localStorage.removeItem("app_auth_empid");
  }

  hideAuthModal();
  applyAuthUI();

  if (role === "employee" && empId) {
    if (currentEmpId !== empId) {
      switchEmployee(empId);
    } else {
      loadEmployeeData(empId);
      renderUnifiedTable();
      renderYearSummary();
    }
  } else if (role === "admin") {
    renderEmployeeSelect();
    renderUnifiedTable();
    renderYearSummary();
  }
}

function logoutAuth() {
  const myRole = sessionStorage.getItem("app_auth_role") || currentAuthRole;
  const myEmpId = sessionStorage.getItem("app_auth_empid") || currentAuthEmpId;
  sessionStorage.removeItem("app_auth_role");
  sessionStorage.removeItem("app_auth_empid");
  sessionStorage.removeItem("app_admin_login_at");
  sessionStorage.removeItem("app_tab_session_id");
  // Chỉ xóa localStorage nếu localStorage đang lưu cùng tài khoản với tab này (không ảnh hưởng tab tài khoản khác)
  if (localStorage.getItem("app_auth_role") === myRole && (!myEmpId || localStorage.getItem("app_auth_empid") === myEmpId)) {
    localStorage.removeItem("app_auth_role");
    localStorage.removeItem("app_auth_empid");
    localStorage.removeItem("app_admin_login_at");
  }
  currentAuthRole = null;
  currentAuthEmpId = null;
  window.currentAuthRole = null;
  window.currentAuthEmpId = null;
  window.location.replace("login.html");
}

function checkAuthentication() {
  // 1. Kiểm tra tham số nhân viên trên URL (đã vô hiệu hóa ?admin= để bảo mật tài khoản Admin)
  const urlParams = new URLSearchParams(window.location.search);
  const paramCard = urlParams.get("card");
  const paramName = urlParams.get("name");

  if (paramCard) {
    const matched = employeesList.find(e => {
      const cardMatch = (e.cardId || "").toString().trim().toLowerCase() === paramCard.trim().toLowerCase();
      if (!paramName) return cardMatch;
      return cardMatch && normalizeSearchStr(e.name).includes(normalizeSearchStr(paramName));
    });
    if (matched) {
      setAuthRole("employee", matched.id);
      return;
    }
  }

  // 2. Ưu tiên phiên riêng của CHÍNH TAB NÀY (sessionStorage) để chạy song song 2 tài khoản khác nhau ở 2 tab
  const savedRole = sessionStorage.getItem("app_auth_role") || localStorage.getItem("app_auth_role");
  const savedEmpId = sessionStorage.getItem("app_auth_role")
    ? sessionStorage.getItem("app_auth_empid")
    : localStorage.getItem("app_auth_empid");

  if (savedRole === "admin") {
    const loginAt = parseInt(sessionStorage.getItem("app_admin_login_at") || localStorage.getItem("app_admin_login_at") || "0", 10);
    if (loginAt > 0 && (Date.now() - loginAt) < ADMIN_SESSION_TTL_MS) {
      sessionStorage.setItem("app_auth_role", "admin");
      sessionStorage.setItem("app_admin_login_at", String(loginAt));
      setAuthRole("admin");
    } else {
      sessionStorage.removeItem("app_auth_role");
      sessionStorage.removeItem("app_admin_login_at");
      localStorage.removeItem("app_auth_role");
      localStorage.removeItem("app_admin_login_at");
      showAuthModal();
    }
  } else if (savedRole === "employee" && savedEmpId) {
    sessionStorage.setItem("app_auth_role", "employee");
    sessionStorage.setItem("app_auth_empid", savedEmpId);
    if (employeesList.some(e => e.id === savedEmpId)) {
      setAuthRole("employee", savedEmpId);
    } else {
      currentAuthRole = "employee";
      currentAuthEmpId = savedEmpId;
      window.currentAuthRole = currentAuthRole;
      window.currentAuthEmpId = currentAuthEmpId;
    }
  } else {
    showAuthModal();
  }
}

function setupAuthenticationControls() {
  // Tabs switcher
  const tabEmp = document.getElementById("tabLoginEmployee");
  const tabAdmin = document.getElementById("tabLoginAdmin");
  const formEmp = document.getElementById("formLoginEmployee");
  const formAdmin = document.getElementById("formLoginAdmin");

  if (tabEmp && tabAdmin && formEmp && formAdmin) {
    tabEmp.addEventListener("click", () => {
      tabEmp.className = "flex-1 py-3 font-bold border-b-2 border-blue-600 text-blue-700 bg-white flex items-center justify-center gap-1.5 transition";
      tabAdmin.className = "flex-1 py-3 font-bold border-b-2 border-transparent text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1.5 transition";
      formEmp.classList.remove("hidden");
      formAdmin.classList.add("hidden");
    });

    tabAdmin.addEventListener("click", () => {
      tabAdmin.className = "flex-1 py-3 font-bold border-b-2 border-amber-600 text-amber-700 bg-white flex items-center justify-center gap-1.5 transition";
      tabEmp.className = "flex-1 py-3 font-bold border-b-2 border-transparent text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1.5 transition";
      formAdmin.classList.remove("hidden");
      formEmp.classList.add("hidden");
    });
  }

  // Form đăng nhập Nhân viên chỉ cần Mã số thẻ
  if (formEmp) {
    formEmp.addEventListener("submit", (e) => {
      e.preventDefault();
      const inputCard = (document.getElementById("loginEmpCardId")?.value || "").trim();
      const errBox = document.getElementById("loginEmpError");
      const errText = document.getElementById("loginEmpErrorText");

      if (!inputCard) {
        if (errBox) {
          errBox.classList.remove("hidden");
          if (errText) errText.innerText = "Vui lòng nhập Mã số thẻ!";
        }
        return;
      }

      const normInputCard = inputCard.toLowerCase();

      // Kiểm tra trong danh sách nhân viên theo Mã số thẻ
      const matched = employeesList.find(emp => {
        const empNormCard = (emp.cardId || "").toString().trim().toLowerCase();
        return empNormCard === normInputCard;
      });

      if (matched) {
        if (errBox) errBox.classList.add("hidden");
        setAuthRole("employee", matched.id);
        showToast(`Xin chào ${matched.name}! Chúc bạn làm việc hiệu quả.`);
      } else {
        if (errBox) {
          errBox.classList.remove("hidden");
          if (errText) errText.innerText = "Mã số thẻ không đúng. Vui lòng kiểm tra lại!";
        }
      }
    });
  }

  // Form đăng nhập Quản lý (Admin) - Mã hóa SHA-256, khóa theo từng IP trên Server & hỗ trợ Mã Khôi Phục
  if (formAdmin) {
    formAdmin.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("loginAdminError");
      const inputPass = (document.getElementById("loginAdminPassword")?.value || "").trim();
      const inputHash = await hashAdminPassword(inputPass);

      // Nếu có Backend Server: kiểm tra & khóa theo từng IP trên Server
      if (isBackendConnected) {
        try {
          const resp = await fetch(`${API_BASE}/api/auth/admin-login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pass_hash: inputHash })
          });
          if (resp.ok) {
            localStorage.removeItem("app_admin_failed_attempts");
            localStorage.removeItem("app_admin_lock_until");
            localStorage.setItem("app_admin_login_at", String(Date.now()));
            if (errBox) errBox.classList.add("hidden");
            const pwdInput = document.getElementById("loginAdminPassword");
            if (pwdInput) pwdInput.value = "";
            setAuthRole("admin");
            showToast("👑 Đã đăng nhập Quản Trị Viên thành công!");
            return;
          } else {
            const errData = await resp.json().catch(() => ({}));
            if (errBox) {
              errBox.innerText = errData.detail || "Mật khẩu quản trị không chính xác!";
              errBox.classList.remove("hidden");
            }
            return;
          }
        } catch (err) {
          console.warn("Lỗi kiểm tra Admin qua server, chuyển sang kiểm tra cục bộ:", err);
        }
      }

      const lockUntil = parseInt(localStorage.getItem("app_admin_lock_until") || "0", 10);
      if (lockUntil > Date.now()) {
        const secs = Math.ceil((lockUntil - Date.now()) / 1000);
        if (errBox) {
          errBox.innerText = `Thiết bị này tạm khóa ${secs} giây! (Hoặc dùng Mã Khôi Phục bên dưới để mở ngay)`;
          errBox.classList.remove("hidden");
        }
        return;
      }

      const expectedHash = getStoredAdminPassHash();
      if (inputHash === expectedHash) {
        localStorage.removeItem("app_admin_failed_attempts");
        localStorage.removeItem("app_admin_lock_until");
        localStorage.setItem("app_admin_login_at", String(Date.now()));
        if (errBox) errBox.classList.add("hidden");
        const pwdInput = document.getElementById("loginAdminPassword");
        if (pwdInput) pwdInput.value = "";
        setAuthRole("admin");
        showToast("👑 Đã đăng nhập Quản Trị Viên thành công!");
      } else {
        const fails = parseInt(localStorage.getItem("app_admin_failed_attempts") || "0", 10) + 1;
        localStorage.setItem("app_admin_failed_attempts", String(fails));
        if (fails >= 5) {
          localStorage.setItem("app_admin_lock_until", String(Date.now() + 60000));
          localStorage.setItem("app_admin_failed_attempts", "0");
          if (errBox) errBox.innerText = "Nhập sai 5 lần liên tiếp! Tạm khóa thiết bị này 60 giây (Có thể dùng Mã Khôi Phục).";
        } else if (errBox) {
          errBox.innerText = `Mật khẩu không đúng! (Còn ${5 - fails} lần thử trước khi tạm khóa)`;
        }
        if (errBox) errBox.classList.remove("hidden");
      }
    });
  }

  // Mở khóa khẩn cấp bằng Mã Khôi Phục (Recovery Key)
  const btnToggleRec = document.getElementById("btnToggleRecoveryLogin");
  const recBox = document.getElementById("recoveryLoginBox");
  if (btnToggleRec && recBox) {
    btnToggleRec.addEventListener("click", () => recBox.classList.toggle("hidden"));
  }
  const btnSubmitRec = document.getElementById("btnSubmitRecoveryLogin");
  if (btnSubmitRec) {
    btnSubmitRec.addEventListener("click", async () => {
      const errBox = document.getElementById("loginAdminError");
      const rawKey = (document.getElementById("loginAdminRecoveryKey")?.value || "").trim();
      if (!rawKey) return;
      const exactHash = await hashAdminPassword(rawKey);
      const upperHash = await hashAdminPassword(rawKey.toUpperCase());
      const expectedRecHash = getStoredAdminRecoveryHash();

      let ok = false;
      let usedTempRecovery = false;
      if (exactHash === FIXED_ADMIN_PASSKEY_HASH) {
        ok = true;
      } else if (expectedRecHash && (exactHash === expectedRecHash || upperHash === expectedRecHash)) {
        ok = true;
        usedTempRecovery = true;
      }

      if (isBackendConnected) {
        try {
          const resp = await fetch(`${API_BASE}/api/auth/admin-login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pass_hash: "", recovery_hash: ok ? exactHash : upperHash })
          });
          if (resp.ok) {
            const d = await resp.json().catch(() => ({}));
            ok = true;
            if (d.consumed_temp_recovery) usedTempRecovery = true;
          }
        } catch (e) {}
      }

      if (ok) {
        localStorage.removeItem("app_admin_failed_attempts");
        localStorage.removeItem("app_admin_lock_until");
        localStorage.setItem("app_admin_login_at", String(Date.now()));
        if (usedTempRecovery) {
          localStorage.removeItem("app_admin_recovery_hash");
          pushToFirebase(true);
        }
        if (errBox) errBox.classList.add("hidden");
        setAuthRole("admin");
        showToast(usedTempRecovery
          ? "🔓 Đã mở khóa bằng Mã Tạm Thời (chỉ dùng 1 lần, mã này đã tự hủy)!"
          : "🔓 Đã mở khóa khẩn cấp bằng Mã Cố Định!");
      } else if (errBox) {
        errBox.innerText = "Mã Khôi Phục không đúng hoặc chưa được tạo trong mục Đổi MK!";
        errBox.classList.remove("hidden");
      }
    });
  }

  // Nút đăng xuất / Đổi tài khoản
  const btnLogout = document.getElementById("btnAuthLogout");
  if (btnLogout) {
    btnLogout.addEventListener("click", () => {
      logoutAuth();
    });
  }
}

window.initEmployees = initEmployees;
window.loadEmployeeData = loadEmployeeData;
window.saveCurrentEmployeeData = saveCurrentEmployeeData;
window.switchEmployee = switchEmployee;
window.renderEmployeeSelect = renderEmployeeSelect;
window.addNewEmployee = addNewEmployee;
window.renameCurrentEmployee = renameCurrentEmployee;
window.updateCurrentEmployeeInfo = updateCurrentEmployeeInfo;
window.deleteCurrentEmployee = deleteCurrentEmployee;
window.setupEmployeeEventListeners = setupEmployeeEventListeners;

function getAvailableYearsList() {
  const yearsSet = new Set([currentYear]);
  Object.keys(allYearsStore).forEach(y => {
    const n = parseInt(y);
    if (n && n >= 2000 && n <= 2100) yearsSet.add(n);
  });
  if (employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years) {
    Object.keys(employeesDataStore[currentEmpId].years).forEach(y => {
      const n = parseInt(y);
      if (n && n >= 2000 && n <= 2100) yearsSet.add(n);
    });
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const m = k.match(/^(?:att|cfg)_(\d{4})_\d+$/);
      if (m) {
        const yr = parseInt(m[1]);
        if (yr >= 2000 && yr <= 2100) yearsSet.add(yr);
      }
    }
  } catch(e) {}
  const sorted = Array.from(yearsSet).sort((a, b) => a - b);
  try {
    localStorage.setItem("app_available_years", JSON.stringify(sorted));
  } catch(e) {}
  return sorted;
}

function addAvailableYear(y) {
  const n = parseInt(y);
  if (!n || n < 2000 || n > 2100) return;
  const list = getAvailableYearsList();
  if (!list.includes(n)) {
    list.push(n);
    list.sort((a, b) => a - b);
    try {
      localStorage.setItem("app_available_years", JSON.stringify(list));
    } catch(e) {}
  }
}

window.deleteYear = async function(y) {
  y = parseInt(y);
  if (!y) return;
  if (y === currentYear) {
    showToast("⚠️ Không thể xóa năm đang mở. Vui lòng chuyển sang năm khác trước!", "info");
    return;
  }
  if (!confirm(`Bạn có chắc chắn muốn xóa toàn bộ dữ liệu của Năm ${y}? Thao tác này không thể hoàn tác.`)) {
    return;
  }
  delete allYearsStore[y];
  if (employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years) {
    delete employeesDataStore[currentEmpId].years[y];
  }
  for (let m = 1; m <= 12; m++) {
    localStorage.removeItem(getAttStorageKey(y, m, currentEmpId));
    localStorage.removeItem(getCfgStorageKey(y, m, currentEmpId));
    if (currentEmpId === "emp_default") {
      localStorage.removeItem(`att_${y}_${m}`);
      localStorage.removeItem(`cfg_${y}_${m}`);
    }
  }
  try {
    const saved = localStorage.getItem("app_available_years");
    if (saved) {
      const list = JSON.parse(saved).filter(item => parseInt(item) !== y);
      localStorage.setItem("app_available_years", JSON.stringify(list));
    }
  } catch(e) {}

  // Xóa trên Firebase đúng path của nhân viên hiện tại + ghi tombstone tránh máy cũ hồi sinh
  const deleteTs = Date.now();
  const deleteUpdates = {};
  for (let m = 1; m <= 12; m++) {
    deleteUpdates[`deletedYearMonths/${currentEmpId}__${y}__${m}`] = deleteTs;
  }
  try {
    await fetch(`${FIREBASE_DB_URL.replace('.json', '')}/employeesData/${encodeURIComponent(currentEmpId)}/years/${y}.json`, { method: "DELETE" });
    await fetch(FIREBASE_DB_URL, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(deleteUpdates)
    });
  } catch(e) {}

  renderEmployeeSelect();
  renderYearSummary();
  renderMultiYearSummary();
  await flushAutoSave();
  showToast(`🗑️ Đã xóa thành công Năm ${y}!`);
};

function persistYearConfigsOnly(year, empId = currentEmpId) {
  const targetYear = parseInt(year, 10);
  if (!targetYear || isNaN(targetYear)) return;
  const targetEmpId = empId || currentEmpId || "emp_default";
  const srcConfigs = (allYearsStore[targetYear] && allYearsStore[targetYear].configs)
    ? allYearsStore[targetYear].configs
    : null;
  if (!srcConfigs) return;

  if (targetEmpId && employeesDataStore[targetEmpId]) {
    if (!employeesDataStore[targetEmpId].years) employeesDataStore[targetEmpId].years = {};
    if (!employeesDataStore[targetEmpId].years[targetYear]) {
      employeesDataStore[targetEmpId].years[targetYear] = { attendance: {}, configs: {} };
    }
    employeesDataStore[targetEmpId].years[targetYear].configs = JSON.parse(JSON.stringify(srcConfigs));
    try {
      localStorage.setItem("emp_data_" + targetEmpId, JSON.stringify(employeesDataStore[targetEmpId]));
    } catch (e) {}
  }

  for (let m = 1; m <= 12; m++) {
    if (srcConfigs[m]) {
      writeCfgStorage(targetYear, m, srcConfigs[m], targetEmpId);
    }
  }
  addAvailableYear(targetYear);
}

function saveYearToMemoryAndStorage(year) {
  const targetYear = parseInt(year || currentYear, 10);
  if (!targetYear || isNaN(targetYear)) return;

  // KHÓA AN TOÀN: tuyệt đối không được lấy monthlyStore (dữ liệu của currentYear) ghi sang năm khác!
  if (targetYear !== currentYear) {
    console.warn(`[YearGuard] Chặn ghi nhầm monthlyStore của năm ${currentYear} sang năm ${targetYear}. Chỉ cập nhật cấu hình lương của năm ${targetYear}.`);
    persistYearConfigsOnly(targetYear, currentEmpId);
    return;
  }

  if (!allYearsStore[targetYear]) allYearsStore[targetYear] = {};
  allYearsStore[targetYear].attendance = JSON.parse(JSON.stringify(monthlyStore));
  allYearsStore[targetYear].configs = JSON.parse(JSON.stringify(monthlyConfigStore));

  // Sync vào kho của nhân viên hiện tại, bảo toàn dữ liệu phép năm đã sửa tay
  if (currentEmpId && employeesDataStore[currentEmpId]) {
    if (!employeesDataStore[currentEmpId].years) employeesDataStore[currentEmpId].years = {};
    if (!employeesDataStore[currentEmpId].years[targetYear]) employeesDataStore[currentEmpId].years[targetYear] = {};
    employeesDataStore[currentEmpId].years[targetYear].attendance = JSON.parse(JSON.stringify(monthlyStore));
    employeesDataStore[currentEmpId].years[targetYear].configs = JSON.parse(JSON.stringify(monthlyConfigStore));
    
    if (allYearsStore[targetYear].annualLeaveTotalManual !== undefined) {
      employeesDataStore[currentEmpId].years[targetYear].annualLeaveTotalManual = allYearsStore[targetYear].annualLeaveTotalManual;
    }
    if (allYearsStore[targetYear].annualLeaveUsedManual !== undefined) {
      employeesDataStore[currentEmpId].years[targetYear].annualLeaveUsedManual = allYearsStore[targetYear].annualLeaveUsedManual;
    }
    if (allYearsStore[targetYear].annualLeaveTotal !== undefined) {
      employeesDataStore[currentEmpId].years[targetYear].annualLeaveTotal = allYearsStore[targetYear].annualLeaveTotal;
    }
    try {
      localStorage.setItem("emp_data_" + currentEmpId, JSON.stringify(employeesDataStore[currentEmpId]));
    } catch (e) {}
  }

  for (let m = 1; m <= 12; m++) {
    if (monthlyStore[m]) {
      writeAttStorage(targetYear, m, monthlyStore[m], currentEmpId);
    }
    if (monthlyConfigStore[m]) {
      writeCfgStorage(targetYear, m, monthlyConfigStore[m], currentEmpId);
    }
  }
  addAvailableYear(targetYear);
}

function getMonthDataForYear(year, month) {
  if (year === currentYear && monthlyStore[month]) {
    return monthlyStore[month];
  }
  if (allYearsStore[year] && allYearsStore[year].attendance && allYearsStore[year].attendance[month]) {
    return allYearsStore[year].attendance[month];
  }
  const saved = readAttStorage(year, month, currentEmpId);
  if (saved) return saved;
  return null;
}

function normalizeAttendanceDayMap(raw) {
  if (!raw || typeof raw !== "object") return {};
  if (Array.isArray(raw)) {
    const out = {};
    for (let i = 1; i < raw.length; i++) {
      if (raw[i] && typeof raw[i] === "object") out[i] = JSON.parse(JSON.stringify(raw[i]));
    }
    return out;
  }
  return raw;
}

window.applyExternalAttendanceCell = function(year, month, day, field, value) {
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  const d = parseInt(day, 10);
  const allowedFields = ["actual", "ot130", "ot150", "ot200", "ot210", "ot270", "ot300", "ot390"];
  if (!y || y < 2000 || y > 2099 || !m || m < 1 || m > 12 || !d || d < 1 || d > 31) return false;
  if (!allowedFields.includes(field)) return false;

  const targetEmpId = currentEmpId || "emp_default";
  const isSun = new Date(y, m - 1, d).getDay() === 0;
  const makeDefaultRow = () => ({
    shift: isSun ? "off" : "",
    std: isSun ? "" : 8,
    actual: "",
    ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
  });

  if (y === currentYear) {
    if (!monthlyStore[m] || Array.isArray(monthlyStore[m])) {
      monthlyStore[m] = normalizeAttendanceDayMap(monthlyStore[m]);
    }
    if (!monthlyStore[m][d]) monthlyStore[m][d] = makeDefaultRow();
    monthlyStore[m][d][field] = value;
    writeAttStorage(y, m, monthlyStore[m], targetEmpId);
    saveYearToMemoryAndStorage(y);
    if (m === currentMonth) {
      if (typeof renderUnifiedTable === "function") renderUnifiedTable();
      if (typeof recalculateMonth === "function") recalculateMonth();
    }
    if (typeof triggerAutoSave === "function") triggerAutoSave();
    return true;
  }

  // Khác năm đang xem: tuyệt đối không chạm monthlyStore và không gọi saveYearToMemoryAndStorage(y)
  if (!allYearsStore[y] || typeof allYearsStore[y] !== "object") {
    allYearsStore[y] = { attendance: {}, configs: {} };
  }
  if (!allYearsStore[y].attendance || Array.isArray(allYearsStore[y].attendance)) {
    const rawAtt = allYearsStore[y].attendance;
    const normAtt = {};
    if (Array.isArray(rawAtt)) {
      for (let i = 1; i < rawAtt.length; i++) {
        if (rawAtt[i] && typeof rawAtt[i] === "object") normAtt[i] = normalizeAttendanceDayMap(rawAtt[i]);
      }
    }
    allYearsStore[y].attendance = normAtt;
  }
  let monthObj = allYearsStore[y].attendance[m];
  if (!monthObj) {
    const stored = readAttStorage(y, m, targetEmpId);
    monthObj = stored ? normalizeAttendanceDayMap(stored) : {};
  } else {
    monthObj = normalizeAttendanceDayMap(monthObj);
  }
  if (!monthObj[d]) monthObj[d] = makeDefaultRow();
  monthObj[d][field] = value;
  allYearsStore[y].attendance[m] = monthObj;

  if (employeesDataStore[targetEmpId]) {
    if (!employeesDataStore[targetEmpId].years) employeesDataStore[targetEmpId].years = {};
    if (!employeesDataStore[targetEmpId].years[y]) employeesDataStore[targetEmpId].years[y] = { attendance: {}, configs: {} };
    if (!employeesDataStore[targetEmpId].years[y].attendance || Array.isArray(employeesDataStore[targetEmpId].years[y].attendance)) {
      employeesDataStore[targetEmpId].years[y].attendance = JSON.parse(JSON.stringify(allYearsStore[y].attendance));
    } else {
      employeesDataStore[targetEmpId].years[y].attendance[m] = JSON.parse(JSON.stringify(monthObj));
    }
    try {
      localStorage.setItem("emp_data_" + targetEmpId, JSON.stringify(employeesDataStore[targetEmpId]));
    } catch (e) {}
  }

  writeAttStorage(y, m, monthObj, targetEmpId);
  addAvailableYear(y);

  if (isBackendConnected) {
    fetch(`${API_BASE}/api/attendance/${y}/${m}?emp_id=${encodeURIComponent(targetEmpId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emp_id: targetEmpId, year: y, month: m, days: monthObj })
    }).catch(e => console.error("Lỗi lưu năm khác vào backend:", e));
  }
  if (typeof triggerFirebaseAutoSync === "function") triggerFirebaseAutoSync();
  return true;
};

function getMonthConfigForYear(year, month) {
  if (year === currentYear && monthlyConfigStore[month]) {
    return monthlyConfigStore[month];
  }
  if (allYearsStore[year] && allYearsStore[year].configs && allYearsStore[year].configs[month]) {
    return allYearsStore[year].configs[month];
  }
  const saved = readCfgStorage(year, month, currentEmpId);
  if (saved) return normalizeConfig(saved);
  return getDefaultSalaryConfig(month);
}

function getLatestSalaryConfigForEmployee(empId = currentEmpId, preferYear = currentYear, preferMonth = currentMonth) {
  if (!empId) empId = currentEmpId;

  const store = (employeesDataStore[empId] && employeesDataStore[empId].years)
    ? employeesDataStore[empId].years
    : allYearsStore;

  const checkMonthWorked = (y, m) => {
    let att = null;
    if (store && store[y] && store[y].attendance && store[y].attendance[m]) att = store[y].attendance[m];
    else att = readAttStorage(y, m, empId);

    return att && Object.values(att).some(d => d && (
      (typeof d.actual === "number" && d.actual > 0) ||
      (typeof d.actual === "string" && d.actual.trim() !== "" && !isNaN(parseFloat(d.actual)) && parseFloat(d.actual) > 0) ||
      d.shift === "night" ||
      ["P", "L", "NB", "N", "KL", "TD", "0.5KL", "0.5TD", "4TD", "LDAY", "LNIGHT"].includes(d.shift) ||
      d.leave
    ));
  };

  const getCfgForMonth = (y, m) => {
    // Chỉ đọc cấu hình thuộc về đúng nhân viên empId
    if (store && store[y] && store[y].configs && store[y].configs[m]) {
      const c = normalizeConfig(store[y].configs[m]);
      if (c && c.baseSalary > 0) return c;
    }
    const s = readCfgStorage(y, m, empId);
    if (s) {
      const c = normalizeConfig(s);
      if (c && c.baseSalary > 0) return c;
    }
    return null;
  };

  // 1. ƯU TIÊN HÀNG ĐẦU: Tìm tháng CÓ CHẤM CÔNG THỰC TẾ (worked) gần nhất của ĐÚNG NHÂN VIÊN NÀY
  for (let y = preferYear; y >= preferYear - 5; y--) {
    const startM = (y === preferYear) ? preferMonth : 12;
    for (let m = startM; m >= 1; m--) {
      if (checkMonthWorked(y, m)) {
        const c = getCfgForMonth(y, m);
        if (c && c.baseSalary > 0) return JSON.parse(JSON.stringify(c));
      }
    }
  }

  // 2. Tìm tháng có đi làm ở bất kỳ năm nào của nhân viên này
  if (store) {
    const allYears = Object.keys(store).map(Number).filter(y => !isNaN(y)).sort((a, b) => b - a);
    for (const y of allYears) {
      for (let m = 12; m >= 1; m--) {
        if (checkMonthWorked(y, m)) {
          const c = getCfgForMonth(y, m);
          if (c && c.baseSalary > 0) return JSON.parse(JSON.stringify(c));
        }
      }
    }
  }

  // 3. Fallback mặc định biệt lập cho từng nhân viên
  const isDefaultEmp = (empId === "emp_default");
  const targetEmp = employeesList.find(e => e.id === empId);
  return {
    baseSalary: (targetEmp && targetEmp.baseSalary) ? targetEmp.baseSalary : 6300000,
    positionAllowance: (targetEmp && targetEmp.posAllowance !== undefined) ? targetEmp.posAllowance : (isDefaultEmp ? 2450000 : 0),
    seniorityAllowance: (targetEmp && targetEmp.senAllowance !== undefined) ? targetEmp.senAllowance : (isDefaultEmp ? 100000 : 0),
    kpiCoeff: 1.0,
    allowanceGas: 500000,
    allowanceHouse: 500000,
    allowanceChild: 0,
    allowanceSafety: 0,
    allowanceNight: 0,
    allowanceMealNight: 0,
    isManualNight: false,
    allowancePeriod: 0,
    allowanceOther: 0,
    bonusAttendance: 600000,
    bonusFullAttendance: 0,
    bonusEfficiency: 0,
    bonusQualityStar: 0,
    bonusPerformance: 0,
    bonusKPI: 3050000,
    bonusRecruitment: 0,
    isTaxExempt: 1,
    bankAccount: (targetEmp && targetEmp.bankAccount) ? targetEmp.bankAccount : (isDefaultEmp ? "STK: 102884878810" : ""),
    bankName: (targetEmp && targetEmp.bankName) ? targetEmp.bankName : (isDefaultEmp ? "VietinBank" : "")
  };
}

function getDefaultSalaryConfig(m) {
  const latest = getLatestSalaryConfigForEmployee(currentEmpId, currentYear, m);
  return JSON.parse(JSON.stringify(latest));
}

function saveCurrentMonthInputsToConfigStore() {
  const getNum = (id, fallback) => {
    const el = document.getElementById(id);
    if (!el) return fallback;
    const raw = (el.value !== undefined && el.value !== null) ? el.value.toString().trim() : "";
    if (raw === "") return fallback;
    const v = parseFloat(raw.replace(",", "."));
    return isNaN(v) ? fallback : v;
  };
  const getStr = (id, fallback) => {
    const el = document.getElementById(id);
    if (!el) return fallback;
    return (el.value !== undefined && el.value !== null) ? el.value.trim() : fallback;
  };

  const oldCfg = monthlyConfigStore[currentMonth] || {};
  const isManual = Boolean(oldCfg.isManualNight);

  const isDefaultEmp = (currentEmpId === "emp_default");
  const fallbackPos = isDefaultEmp ? 2450000 : 0;
  const fallbackSen = isDefaultEmp ? 100000 : 0;
  const fallbackBankAcc = isDefaultEmp ? "STK: 102884878810" : "";
  const fallbackBankName = isDefaultEmp ? "VietinBank" : "";

  monthlyConfigStore[currentMonth] = {
    baseSalary: getNum("baseSalary", oldCfg.baseSalary !== undefined ? oldCfg.baseSalary : 6300000),
    positionAllowance: getNum("positionAllowance", oldCfg.positionAllowance !== undefined ? oldCfg.positionAllowance : fallbackPos),
    seniorityAllowance: getNum("seniorityAllowance", oldCfg.seniorityAllowance !== undefined ? oldCfg.seniorityAllowance : fallbackSen),
    kpiCoeff: getNum("kpiCoeff", oldCfg.kpiCoeff !== undefined ? oldCfg.kpiCoeff : 1.0),
    allowanceGas: getNum("allowanceGas", oldCfg.allowanceGas !== undefined ? oldCfg.allowanceGas : 500000),
    allowanceHouse: getNum("allowanceHouse", oldCfg.allowanceHouse !== undefined ? oldCfg.allowanceHouse : 500000),
    allowanceChild: getNum("allowanceChild", oldCfg.allowanceChild !== undefined ? oldCfg.allowanceChild : 0),
    allowanceSafety: getNum("allowanceSafety", oldCfg.allowanceSafety !== undefined ? oldCfg.allowanceSafety : 0),
    allowanceNight: getNum("allowanceNight", oldCfg.allowanceNight !== undefined ? oldCfg.allowanceNight : 0),
    allowanceMealNight: getNum("allowanceMealNight", oldCfg.allowanceMealNight !== undefined ? oldCfg.allowanceMealNight : 0),
    isManualNight: isManual,
    lastNightShifts: oldCfg.lastNightShifts,
    allowancePeriod: getNum("allowancePeriod", oldCfg.allowancePeriod !== undefined ? oldCfg.allowancePeriod : 0),
    allowanceOther: getNum("allowanceOther", oldCfg.allowanceOther !== undefined ? oldCfg.allowanceOther : 0),
        bonusAttendance: getNum("bonusAttendance", oldCfg.bonusAttendance !== undefined ? oldCfg.bonusAttendance : 600000),
    bonusFullAttendance: getNum("bonusFullAttendance", oldCfg.bonusFullAttendance !== undefined ? oldCfg.bonusFullAttendance : 0),
    bonusEfficiency: getNum("bonusEfficiency", oldCfg.bonusEfficiency !== undefined ? oldCfg.bonusEfficiency : 0),
    bonusQualityStar: getNum("bonusQualityStar", oldCfg.bonusQualityStar !== undefined ? oldCfg.bonusQualityStar : 0),
    bonusPerformance: getNum("bonusPerformance", oldCfg.bonusPerformance !== undefined ? oldCfg.bonusPerformance : 0),
    bonusKPI: getNum("bonusKPI", oldCfg.bonusKPI !== undefined ? oldCfg.bonusKPI : 3050000),
    bonusRecruitment: getNum("bonusRecruitment", oldCfg.bonusRecruitment !== undefined ? oldCfg.bonusRecruitment : 0),
    isTaxExempt: (document.getElementById("taxExemptToggle") && document.getElementById("taxExemptToggle").checked !== undefined) 
      ? (document.getElementById("taxExemptToggle").checked ? 1 : 0) 
      : (oldCfg.isTaxExempt !== undefined ? oldCfg.isTaxExempt : 1),
    bankAccount: getStr("bankAccount", oldCfg.bankAccount !== undefined ? oldCfg.bankAccount : fallbackBankAcc),
    bankName: getStr("bankName", oldCfg.bankName !== undefined ? oldCfg.bankName : fallbackBankName)
  };
  // Đồng bộ ngay lập tức vào localStorage tách biệt theo từng nhân viên
  writeCfgStorage(currentYear, currentMonth, monthlyConfigStore[currentMonth], currentEmpId);

  // Đồng bộ vào kho nhân viên hiện tại
  if (!allYearsStore[currentYear]) allYearsStore[currentYear] = {};
  if (!allYearsStore[currentYear].configs) allYearsStore[currentYear].configs = {};
  allYearsStore[currentYear].configs[currentMonth] = JSON.parse(JSON.stringify(monthlyConfigStore[currentMonth]));

  if (currentEmpId && employeesDataStore[currentEmpId]) {
    if (!employeesDataStore[currentEmpId].years) employeesDataStore[currentEmpId].years = {};
    if (!employeesDataStore[currentEmpId].years[currentYear]) employeesDataStore[currentEmpId].years[currentYear] = {};
    if (!employeesDataStore[currentEmpId].years[currentYear].configs) employeesDataStore[currentEmpId].years[currentYear].configs = {};
    employeesDataStore[currentEmpId].years[currentYear].configs[currentMonth] = JSON.parse(JSON.stringify(monthlyConfigStore[currentMonth]));
    try {
      localStorage.setItem("emp_data_" + currentEmpId, JSON.stringify(employeesDataStore[currentEmpId]));
    } catch (e) {}
  }
}

function copySalaryProfile(from, to) {
  if (!from || !to) return;
  to.baseSalary = from.baseSalary;
  to.positionAllowance = from.positionAllowance;
  to.seniorityAllowance = from.seniorityAllowance;
  to.kpiCoeff = from.kpiCoeff;
  to.allowanceGas = from.allowanceGas;
  to.allowanceHouse = from.allowanceHouse;
  to.allowanceChild = from.allowanceChild;
  to.allowanceSafety = from.allowanceSafety;
  to.allowancePeriod = from.allowancePeriod;
  to.allowanceOther = from.allowanceOther;
  to.bonusAttendance = from.bonusAttendance;
  to.bonusFullAttendance = from.bonusFullAttendance;
  to.bonusEfficiency = from.bonusEfficiency;
  to.bonusQualityStar = from.bonusQualityStar;
  to.bonusPerformance = from.bonusPerformance;
  to.bonusKPI = from.bonusKPI;
  to.bonusRecruitment = from.bonusRecruitment;
  to.bankAccount = from.bankAccount;
  to.bankName = from.bankName;
  to.isTaxExempt = from.isTaxExempt;
}

function applyCurrentMonthSalaryToFutureMonths(silent = false) {
  saveCurrentMonthInputsToConfigStore();
  const curCfg = monthlyConfigStore[currentMonth];
  if (!curCfg) return;

  for (let m = currentMonth + 1; m <= 12; m++) {
    const nextAtt = monthlyStore[m];
    const nextWorked = nextAtt && Object.values(nextAtt).some(d => d && (d.actual > 0 || d.shift === "night" || d.leave));
    // Nếu chưa làm việc hoặc người dùng bấm nút áp dụng thủ công
    if (!nextWorked || !silent) {
      if (!monthlyConfigStore[m]) monthlyConfigStore[m] = {};
      copySalaryProfile(curCfg, monthlyConfigStore[m]);
      writeCfgStorage(currentYear, m, monthlyConfigStore[m], currentEmpId);
      if (allYearsStore[currentYear] && allYearsStore[currentYear].configs) {
        allYearsStore[currentYear].configs[m] = JSON.parse(JSON.stringify(monthlyConfigStore[m]));
      }
      if (currentEmpId && employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years && employeesDataStore[currentEmpId].years[currentYear]) {
        if (!employeesDataStore[currentEmpId].years[currentYear].configs) employeesDataStore[currentEmpId].years[currentYear].configs = {};
        employeesDataStore[currentEmpId].years[currentYear].configs[m] = JSON.parse(JSON.stringify(monthlyConfigStore[m]));
      }
    }
  }

  // Áp dụng tiếp cho các tháng chưa làm việc của Năm tiếp theo (CHỈ cập nhật configs, tuyệt đối KHÔNG chạm attendance)
  const nextYear = currentYear + 1;
  addAvailableYear(nextYear);
  if (!allYearsStore[nextYear]) allYearsStore[nextYear] = { attendance: {}, configs: {} };
  if (!allYearsStore[nextYear].configs) allYearsStore[nextYear].configs = {};
  if (currentEmpId && employeesDataStore[currentEmpId]) {
    if (!employeesDataStore[currentEmpId].years) employeesDataStore[currentEmpId].years = {};
    if (!employeesDataStore[currentEmpId].years[nextYear]) employeesDataStore[currentEmpId].years[nextYear] = { attendance: {}, configs: {} };
    if (!employeesDataStore[currentEmpId].years[nextYear].configs) employeesDataStore[currentEmpId].years[nextYear].configs = {};
  }
  for (let m = 1; m <= 12; m++) {
    const nextYAtt = allYearsStore[nextYear]?.attendance?.[m] || readAttStorage(nextYear, m, currentEmpId);
    const nextYWorked = nextYAtt && Object.values(nextYAtt).some(d => d && (
      d.actual > 0 ||
      d.shift === "night" ||
      d.leave ||
      ["ot130", "ot150", "ot200", "ot210", "ot270", "ot300", "ot390"].some(k => d[k] !== "" && d[k] !== null && d[k] !== undefined && Number(d[k]) > 0) ||
      (d.notes && typeof d.notes === "object" && Object.keys(d.notes).length > 0)
    ));
    if (!nextYWorked) {
      const targetCfg = {};
      copySalaryProfile(curCfg, targetCfg);
      allYearsStore[nextYear].configs[m] = targetCfg;
      writeCfgStorage(nextYear, m, targetCfg, currentEmpId);
      if (currentEmpId && employeesDataStore[currentEmpId]?.years?.[nextYear]?.configs) {
        employeesDataStore[currentEmpId].years[nextYear].configs[m] = JSON.parse(JSON.stringify(targetCfg));
      }
    }
  }

  saveYearToMemoryAndStorage(currentYear);
  persistYearConfigsOnly(nextYear, currentEmpId);
  renderYearSummary();
  if (!silent) {
    showToast(`⚡ Đã áp dụng mức lương Tháng ${currentMonth} cho toàn bộ các tháng tiếp theo (kể cả Năm ${nextYear})!`);
  }
}
window.applyCurrentMonthSalaryToFutureMonths = applyCurrentMonthSalaryToFutureMonths;

// Hàm Dọn Dẹp Dữ Liệu Cũ và Đồng Bộ Mức Lương Mới Nhất Cho Tất Cả Các Tháng
async function cleanupOldDataAndSyncLatest(silent = false) {
  // 1. Dọn dẹp sạch các key rác / định dạng cũ trong localStorage
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k) continue;
    // Xóa các key không có namespace emp_id (định dạng cũ từ bản cũ)
    if (/^(cfg|att)_\d{4}_\d+$/.test(k)) {
      keysToRemove.push(k);
    }
  }
  keysToRemove.forEach(k => {
    try { localStorage.removeItem(k); } catch(e) {}
  });

  // 2. Lấy cấu hình lương chuẩn mới nhất của nhân viên hiện tại
  const latestSalary = getLatestSalaryConfigForEmployee(currentEmpId);

  // 3. Quét tất cả các năm (2026, 2027 và các năm có trong danh sách)
  const years = getAvailableYearsList();
  if (!years.includes(2026)) years.push(2026);
  if (!years.includes(2027)) years.push(2027);

  years.forEach(yr => {
    addAvailableYear(yr);
    if (!allYearsStore[yr]) allYearsStore[yr] = { attendance: {}, configs: {} };
    if (!allYearsStore[yr].configs) allYearsStore[yr].configs = {};
    if (currentEmpId && employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years) {
      if (!employeesDataStore[currentEmpId].years[yr]) employeesDataStore[currentEmpId].years[yr] = { attendance: {}, configs: {} };
      if (!employeesDataStore[currentEmpId].years[yr].configs) employeesDataStore[currentEmpId].years[yr].configs = {};
    }

    for (let m = 1; m <= 12; m++) {
      let mAtt = null;
      if (yr === currentYear && monthlyStore && monthlyStore[m]) mAtt = monthlyStore[m];
      else if (allYearsStore[yr] && allYearsStore[yr].attendance) mAtt = allYearsStore[yr].attendance[m];
      else mAtt = readAttStorage(yr, m, currentEmpId);

      const hasWorked = mAtt && Object.values(mAtt).some(d => d && (
        (typeof d.actual === "number" && d.actual > 0) ||
        (typeof d.actual === "string" && d.actual.trim() !== "" && !isNaN(parseFloat(d.actual)) && parseFloat(d.actual) > 0) ||
        d.shift === "night" ||
        ["P", "L", "NB", "N", "KL", "TD", "0.5KL", "0.5TD", "4TD", "LDAY", "LNIGHT"].includes(d.shift) ||
        d.leave
      ));

      // Nếu tháng chưa có chấm công thực tế: Gán 100% theo mức lương mới nhất
      if (!hasWorked) {
        const targetCfg = JSON.parse(JSON.stringify(latestSalary));
        writeCfgStorage(yr, m, targetCfg, currentEmpId);
        allYearsStore[yr].configs[m] = targetCfg;
        if (currentEmpId && employeesDataStore[currentEmpId]?.years?.[yr]?.configs) {
          employeesDataStore[currentEmpId].years[yr].configs[m] = JSON.parse(JSON.stringify(targetCfg));
        }
        if (yr === currentYear) {
          monthlyConfigStore[m] = targetCfg;
        }
      }
    }
    if (yr === currentYear) {
      saveYearToMemoryAndStorage(yr);
    } else {
      persistYearConfigsOnly(yr, currentEmpId);
    }
  });

  // 4. Đồng bộ xuống server backend SQLite nếu có kết nối
  if (isBackendConnected) {
    try {
      await fetch(`${API_BASE}/api/cleanup-and-sync-latest?emp_id=${encodeURIComponent(currentEmpId)}`, {
        method: "POST"
      });
    } catch(e) {
      console.warn("Lỗi gọi cleanup backend:", e);
    }
  }

  // 5. Cập nhật giao diện tháng hiện tại
  loadConfigStoreToInputs(currentMonth);
  renderUnifiedTable();
  recalculateMonth();
  renderYearSummary();
  renderMultiYearSummary();

  if (!silent) {
    showToast(`🧹 Đã dọn dẹp sạch toàn bộ dữ liệu cũ và cập nhật mức lương mới nhất (${formatMoney(latestSalary.baseSalary || 6300000)}đ & Phụ cấp ${formatMoney(latestSalary.positionAllowance || 2450000)}đ) cho tất cả các tháng!`);
  }
}
window.cleanupOldDataAndSyncLatest = cleanupOldDataAndSyncLatest;

function loadConfigStoreToInputs(m) {
  const labelSalaryMonth = document.getElementById("labelCurrentMonthSalary");
  if (labelSalaryMonth) labelSalaryMonth.innerText = m;

  // 1. Kiểm tra xem tháng m đã có chấm công thực tế nào chưa
  const mData = monthlyStore[m];
  const hasWorked = mData && Object.values(mData).some(d => d && (
    (typeof d.actual === "number" && d.actual > 0) ||
    (typeof d.actual === "string" && d.actual.trim() !== "" && !isNaN(parseFloat(d.actual)) && parseFloat(d.actual) > 0) ||
    d.shift === "night" ||
    ["P", "L", "NB", "N", "KL", "TD", "0.5KL", "0.5TD", "4TD", "LDAY", "LNIGHT"].includes(d.shift) ||
    d.leave
  ));

  // 2. Chỉ kế thừa lương khi tháng m HOÀN TOÀN CHƯA CÓ cấu hình lương (hoặc baseSalary <= 0)
  if (!monthlyConfigStore[m] || !monthlyConfigStore[m].baseSalary || monthlyConfigStore[m].baseSalary <= 0) {
    let inherited = null;
    if (m > 1) {
      for (let prevM = m - 1; prevM >= 1; prevM--) {
        const prevCfg = monthlyConfigStore[prevM];
        if (prevCfg && prevCfg.baseSalary > 0) {
          inherited = prevCfg;
          break;
        }
      }
    }
    if (!inherited) {
      // Tháng 1 (m === 1) hoặc các tháng chưa có: Kế thừa từ Tháng 12 của năm trước (currentYear - 1)
      inherited = getLatestSalaryConfigForEmployee(currentEmpId, currentYear - 1, 12);
    }

    if (inherited && inherited.baseSalary > 0) {
      if (!monthlyConfigStore[m]) monthlyConfigStore[m] = {};
      copySalaryProfile(inherited, monthlyConfigStore[m]);
      writeCfgStorage(currentYear, m, monthlyConfigStore[m], currentEmpId);
      if (allYearsStore[currentYear] && allYearsStore[currentYear].configs) {
        allYearsStore[currentYear].configs[m] = JSON.parse(JSON.stringify(monthlyConfigStore[m]));
      }
    } else if (!monthlyConfigStore[m]) {
      monthlyConfigStore[m] = getDefaultSalaryConfig(m);
    }
  }
  const cfg = monthlyConfigStore[m];
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };

  setVal("baseSalary", cfg.baseSalary);
  setVal("positionAllowance", cfg.positionAllowance);
  setVal("seniorityAllowance", cfg.seniorityAllowance);
  setVal("kpiCoeff", cfg.kpiCoeff);
  setVal("allowanceGas", cfg.allowanceGas);
  setVal("allowanceHouse", cfg.allowanceHouse);
  setVal("allowanceChild", cfg.allowanceChild);
  setVal("allowanceSafety", cfg.allowanceSafety);

  // Tự tính theo số ca đêm thực tế của tháng
  let nShifts = 0;
  const currentMData = mData || {};
  const totalDays = getDaysInMonth(currentYear, m);
  for (let d = 1; d <= totalDays; d++) {
    const dayData = currentMData[d] || {};
    if (dayData.shift === "night" || dayData.shift === "LNIGHT" || parseVal(dayData.ot130) > 0) nShifts++;
  }
  const autoNight = nShifts * 30000;
  const autoMeal = nShifts * 25000;
  if (cfg.lastNightShifts !== undefined && cfg.lastNightShifts !== nShifts) {
    cfg.isManualNight = false;
  }
  if ((cfg.allowanceNight === 780000 && nShifts !== 26) || (cfg.allowanceMealNight === 650000 && nShifts !== 26)) {
    cfg.isManualNight = false;
  }
  cfg.lastNightShifts = nShifts;
  const nightVal = (cfg.isManualNight && cfg.allowanceNight !== undefined) ? cfg.allowanceNight : autoNight;
  const mealVal = (cfg.isManualNight && cfg.allowanceMealNight !== undefined) ? cfg.allowanceMealNight : autoMeal;

  setVal("allowanceNight", nightVal);
  setVal("allowanceMealNight", mealVal);
  setVal("allowancePeriod", cfg.allowancePeriod);
  setVal("allowanceOther", cfg.allowanceOther);
    setVal("bonusAttendance", cfg.bonusAttendance);
  setVal("bonusFullAttendance", cfg.bonusFullAttendance !== undefined ? cfg.bonusFullAttendance : 0);
  setVal("bonusEfficiency", cfg.bonusEfficiency !== undefined ? cfg.bonusEfficiency : 0);
  setVal("bonusQualityStar", cfg.bonusQualityStar !== undefined ? cfg.bonusQualityStar : 0);
  setVal("bonusPerformance", cfg.bonusPerformance !== undefined ? cfg.bonusPerformance : 0);
  setVal("bonusKPI", cfg.bonusKPI);
  setVal("bonusRecruitment", cfg.bonusRecruitment !== undefined ? cfg.bonusRecruitment : 0);
  setVal("kpiCoeff", cfg.kpiCoeff);
  setVal("kpiCoeffInline", cfg.kpiCoeff);
  setVal("bankAccount", cfg.bankAccount);
  setVal("bankName", cfg.bankName);
  if (document.getElementById("taxExemptToggle") && cfg.isTaxExempt !== undefined) {
    document.getElementById("taxExemptToggle").checked = (cfg.isTaxExempt == 1);
  }
}

// Helper: Format Money
function formatMoney(num) {
  if (isNaN(num) || num === null || num === undefined) return "0";
  return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

// Helper: Format Hours
function formatHours(num) {
  if (isNaN(num) || num === null || num === undefined || num === "") return "";
  const n = parseFloat(num);
  if (isNaN(n) || n === 0) return "0";
  return (Math.round(n * 100) / 100).toString().replace(".", ",");
}

function parseVal(v) {
  if (v === "" || v === null || v === undefined) return 0;
  if (typeof v === "number") return v;
  return parseFloat(v.toString().replace(",", ".")) || 0;
}

function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function getStandardWorkDays(year, month) {
  const totalDays = getDaysInMonth(year, month);
  let count = 0;
  for (let d = 1; d <= totalDays; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (dayOfWeek !== 0) count++;
  }
  return count;
}

// ========================================================
// KÝ HIỆU CHẤM CÔNG & NGHỈ PHÉP CHUẨN NHÀ MÁY:
// P: Nghỉ phép năm (年休假) - 8h hưởng 100% lương, tính đủ công chuyên cần
// L: Nghỉ lễ (法定假期) - 8h hưởng 100% lương, tính đủ công chuyên cần
// NB: Nghỉ bù (补休) - 8h hưởng 100% lương, tính đủ công chuyên cần
// N: Nhỡ việc / Chờ việc (待工) - 8h hưởng 100% lương
// KL: Nghỉ việc riêng không lương (事假) - 0h hưởng lương, trừ công
// TD: Nghỉ tự do / Vô phép (旷工) - 0h hưởng lương, MẤT 100% TIỀN CHUYÊN CẦN
// ========================================================
const LEAVE_CODES = ["P", "L", "NB", "N", "KL", "TD", "4P", "P4", "0.5P", "4KL", "KL4", "0.5KL", "4TD", "TD4", "0.5TD"];

function parseLeaveAndHours(val) {
  if (val === "" || val === null || val === undefined) return { code: null, hours: 0, workedHours: 0, leaveHours: 0, dayFraction: 0 };
  const str = val.toString().trim().toUpperCase();

  // 1. Cả ngày (Full day)
  if (["P", "L", "NB", "N"].includes(str)) {
    return { code: str, hours: 8, workedHours: 0, leaveHours: 8, dayFraction: 1 };
  }
  if (["KL", "TD"].includes(str)) {
    return { code: str, hours: 0, workedHours: 0, leaveHours: 0, dayFraction: 0 };
  }

  // 2. Nửa ngày độc lập: "0.5P", "0.5 P", "P 0.5", "P/2", "P0.5"
  const halfMatch = str.match(/^(0\.5|1\/2)\s*(P|L|NB|N|KL|TD)$/) || str.match(/^(P|L|NB|N|KL|TD)\s*(0\.5|1\/2|\/2)$/);
  if (halfMatch) {
    const code = (halfMatch[1].match(/[A-Z]/) ? halfMatch[1] : halfMatch[2]).toUpperCase();
    const isPaid = ["P", "L", "NB", "N"].includes(code);
    return {
      code: code,
      isHalf: true,
      hours: isPaid ? 4 : 0,
      workedHours: 0,
      leaveHours: isPaid ? 4 : 0,
      dayFraction: isPaid ? 0.5 : 0
    };
  }

  // 3. Làm nửa ngày (4h) + Nửa ngày nghỉ: "4P", "P4", "4 P", "4+P", "4/P", "4+4P"
  const comboMatch = str.match(/^4\s*[\+\/]?\s*(4)?\s*(P|L|NB|N|KL|TD)$/) || str.match(/^(P|L|NB|N|KL|TD)\s*[\+\/]?\s*4$/);
  if (comboMatch) {
    const code = (comboMatch[2] || comboMatch[1]).toUpperCase();
    const isPaidLeave = ["P", "L", "NB", "N"].includes(code);
    return {
      code: code,
      isCombo: true,
      hours: isPaidLeave ? 8 : 4,
      workedHours: 4,
      leaveHours: isPaidLeave ? 4 : 0,
      dayFraction: isPaidLeave ? 1 : 0.5
    };
  }

  // 4. Trường hợp tổng quát: "P 4", "KL 4", "TD 4"
  const genMatch = str.match(/^(P|L|NB|N|KL|TD)\s*(\d*\.?\d*)$/) || str.match(/^(\d*\.?\d*)\s*(P|L|NB|N|KL|TD)$/);
  if (genMatch) {
    const code = (genMatch[1] && isNaN(Number(genMatch[1])) ? genMatch[1] : genMatch[2]).toUpperCase();
    const num = parseFloat(genMatch[1] && !isNaN(Number(genMatch[1])) ? genMatch[1] : genMatch[2]);
    const isPaid = ["P", "L", "NB", "N"].includes(code);
    const h = !isNaN(num) && num > 0 ? num : (isPaid ? 8 : 0);
    return {
      code: code,
      hours: isPaid ? h : 0,
      workedHours: !isPaid ? (8 - h > 0 ? 8 - h : 0) : 0,
      leaveHours: isPaid ? h : 0,
      dayFraction: h / 8
    };
  }

  const num = parseVal(val);
  return { code: null, hours: num, workedHours: num, leaveHours: 0, dayFraction: num >= 8 ? 1 : (num > 0 ? num / 8 : 0) };
}

function getLeaveBadgeClass(code, rawVal) {
  const str = (rawVal || code || "").toString().trim().toUpperCase();
  if (str.includes("TD")) return "bg-red-50 text-[#DC2626] font-bold";
  if (str.includes("KL")) return "bg-slate-100 text-[#334155] font-semibold";
  if (str.includes("P")) return "bg-emerald-50 text-[#059669] font-semibold";
  if (str.includes("L")) return "bg-rose-50 text-[#DC2626] font-semibold";
  if (str.includes("NB")) return "bg-indigo-50 text-indigo-700 font-semibold";
  if (str.includes("N")) return "bg-amber-50 text-amber-800 font-semibold";
  return "";
}

function getLeaveTitle(code, rawVal) {
  const str = (rawVal || code || "").toString().trim().toUpperCase();
  if (str === "4P" || str === "P4") return "Làm 4h + Nghỉ 4h phép năm (8h hưởng 100% lương, tính đủ chuyên cần)";
  if (str === "0.5P" || str === "P/2") return "Nửa ngày phép năm (4h hưởng 100% lương)";
  if (str === "4KL" || str === "KL4") return "Làm 4h + Nghỉ 4h việc riêng không lương (4h có lương)";
  if (str === "0.5KL") return "Nửa ngày việc riêng không lương (0h lương)";
  if (str === "4TD" || str === "TD4") return "Làm 4h + 4h tự do/vô phép (4h lương, MẤT THƯỞNG CHUYÊN CẦN)";
  if (str === "0.5TD") return "Nửa ngày tự do/vô phép (0h lương, MẤT THƯỞNG CHUYÊN CẦN)";
  switch (code) {
    case "P": return "Nghỉ phép năm 年休假 (8h hưởng 100% lương, tính đủ chuyên cần)";
    case "L": return "Nghỉ lễ 法定假期 (8h hưởng 100% lương, tính đủ chuyên cần)";
    case "NB": return "Nghỉ bù 补休 (8h hưởng 100% lương, tính đủ chuyên cần)";
    case "N": return "Nhỡ việc 待工 (8h hưởng 100% lương)";
    case "KL": return "Nghỉ không lương việc riêng 事假 (0h lương)";
    case "TD": return "Nghỉ tự do / Vô phép 旷工 (0h lương, MẤT THƯỞNG CHUYÊN CẦN)";
    default: return "";
  }
}

// ========================================================
// SHIFT LOGIC: TỰ ĐỘNG ĐIỀN GIỜ THEO CA & CHẾ ĐỘ NGHỈ
// ========================================================
function applyShiftToDay(month, day, shiftType) {
  const isSunday = (new Date(currentYear, month - 1, day).getDay() === 0);
  if (!monthlyStore[month]) monthlyStore[month] = {};
  const existingNotes = (monthlyStore[month][day] && monthlyStore[month][day].notes && typeof monthlyStore[month][day].notes === "object")
    ? Object.assign({}, monthlyStore[month][day].notes)
    : null;

  if (shiftType === "day") {
    // CA NGÀY:
    // Ngày thường: 8h làm thực tế, 3h OT 150%
    // Chủ Nhật: Không có giờ thực tế, 4.5h OT 200% (CN)
    monthlyStore[month][day] = {
      shift: "day",
      std: isSunday ? "" : 8,
      actual: isSunday ? "" : 8,
      ot130: "",
      ot150: isSunday ? "" : 3,
      ot200: isSunday ? 4.5 : "",
      ot210: "",
      ot270: "",
      ot300: "",
      ot390: ""
    };
    if (existingNotes && Object.keys(existingNotes).length > 0) {
      monthlyStore[month][day].notes = existingNotes;
    }
  } else if (shiftType === "night") {
    // CA ĐÊM (Theo chuẩn nhà máy & Ảnh 1):
    // Ngày thường: 2h thực tế (trước 22h), 6h ca đêm 130% (22h - 6h), 2h OT 150%, 1.75h OT đêm 210%
    // Chủ Nhật: 4.5h OT 200%, 7.75h OT đêm CN 270%
    monthlyStore[month][day] = {
      shift: "night",
      std: isSunday ? "" : 8,
      actual: isSunday ? "" : 2,
      ot130: isSunday ? "" : 6,
      ot150: isSunday ? "" : 2,
      ot200: isSunday ? 4.5 : "",
      ot210: isSunday ? "" : 1.75,
      ot270: isSunday ? 7.75 : "",
      ot300: "",
      ot390: ""
    };
    if (existingNotes && Object.keys(existingNotes).length > 0) {
      monthlyStore[month][day].notes = existingNotes;
    }
  } else if (shiftType === "off") {
    // NGHỈ THƯỜNG
    monthlyStore[month][day] = {
      shift: "off",
      std: isSunday ? "" : 8,
      actual: "",
      ot130: "",
      ot150: "",
      ot200: "",
      ot210: "",
      ot270: "",
      ot300: "",
      ot390: ""
    };
  } else if (shiftType === "4P") {
    // Làm 4h + Nghỉ 4h phép năm (tổng 8h có lương)
    monthlyStore[month][day] = {
      shift: "4P", std: 8, actual: "4P",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "0.5P") {
    // Nửa ngày phép (4h có lương)
    monthlyStore[month][day] = {
      shift: "0.5P", std: 8, actual: "0.5P",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "4KL") {
    // Làm 4h + 4h việc riêng không lương (4h có lương)
    monthlyStore[month][day] = {
      shift: "4KL", std: 8, actual: "4KL",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "0.5KL") {
    // Nửa ngày việc riêng không lương (0h lương)
    monthlyStore[month][day] = {
      shift: "0.5KL", std: 8, actual: "0.5KL",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "4TD") {
    // Làm 4h + 4h nghỉ tự do (4h có lương, MẤT CHUYÊN CẦN)
    monthlyStore[month][day] = {
      shift: "4TD", std: 8, actual: "4TD",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "0.5TD") {
    // Nửa ngày nghỉ tự do (0h lương, MẤT CHUYÊN CẦN)
    monthlyStore[month][day] = {
      shift: "0.5TD", std: 8, actual: "0.5TD",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "4") {
    // Làm nửa ngày 4h
    monthlyStore[month][day] = {
      shift: "day", std: 8, actual: 4,
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  } else if (shiftType === "LDAY") {
    // ĐI LÀM NGÀY LỄ - CA NGÀY:
    // Nhận OT Lễ 300% (không cộng thêm 100% lương ngày Lễ), vẫn tính đủ 1 ngày công
    monthlyStore[month][day] = {
      shift: "LDAY",
      std: 8,
      actual: "",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "",
      ot300: 11,
      ot390: ""
    };
    if (existingNotes && Object.keys(existingNotes).length > 0) {
      monthlyStore[month][day].notes = existingNotes;
    }
  } else if (shiftType === "LNIGHT") {
    // ĐI LÀM NGÀY LỄ - CA ĐÊM:
    // Nhận OT Lễ 300% / OT Lễ đêm 390% (không cộng thêm 100% lương ngày Lễ), vẫn tính đủ 1 ngày công & 1 ca đêm
    monthlyStore[month][day] = {
      shift: "LNIGHT",
      std: 8,
      actual: "",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "",
      ot300: 4,
      ot390: 7.75
    };
    if (existingNotes && Object.keys(existingNotes).length > 0) {
      monthlyStore[month][day].notes = existingNotes;
    }
  } else if (["P", "L", "NB", "N"].includes(shiftType)) {
    // Nghỉ phép năm (P), Nghỉ lễ (L), Nghỉ bù (NB), Nhỡ việc (N): 8h hưởng 100% lương
    monthlyStore[month][day] = {
      shift: shiftType,
      std: 8,
      actual: shiftType,
      ot130: "",
      ot150: "",
      ot200: "",
      ot210: "",
      ot270: "",
      ot300: "",
      ot390: ""
    };
  } else if (["KL", "TD"].includes(shiftType)) {
    // Nghỉ không lương (KL), Nghỉ tự do (TD): 0h hưởng lương
    monthlyStore[month][day] = {
      shift: shiftType,
      std: 8,
      actual: shiftType,
      ot130: "",
      ot150: "",
      ot200: "",
      ot210: "",
      ot270: "",
      ot300: "",
      ot390: ""
    };
  }
}

// Initialize Default Sample Data
function initializeDefaultData(inheritedSalaryConfig) {
  addAvailableYear(currentYear);
  monthlyStore = {};
  monthlyConfigStore = {};
  window.monthlyStore = monthlyStore;
  window.monthlyConfigStore = monthlyConfigStore;

  const hasWorkedAttendance = (store) => {
    if (!store) return false;
    for (let m = 1; m <= 12; m++) {
      const mData = store[m];
      if (mData && Object.keys(mData).length > 0) {
        for (const day in mData) {
          if (mData[day] && (mData[day].actual > 0 || mData[day].shift === "night" || mData[day].leave)) return true;
        }
      }
    }
    return false;
  };

  // Nếu trong allYearsStore đã có dữ liệu năm này
  if (allYearsStore[currentYear] && allYearsStore[currentYear].attendance && allYearsStore[currentYear].configs) {
    monthlyStore = JSON.parse(JSON.stringify(allYearsStore[currentYear].attendance));
    monthlyConfigStore = JSON.parse(JSON.stringify(allYearsStore[currentYear].configs));

    // Nếu năm này hoàn toàn chưa có chấm công thực tế nào (chưa làm việc),
    // và có cấu hình mới nhất từ năm cũ mang sang (ví dụ lcb tháng 12 năm cũ là 5.7M):
    // Cập nhật lại cấu hình lương cho cả 12 tháng theo cấu hình mới nhất!
    if (inheritedSalaryConfig && !hasWorkedAttendance(monthlyStore)) {
      for (let m = 1; m <= 12; m++) {
        monthlyConfigStore[m] = JSON.parse(JSON.stringify(inheritedSalaryConfig));
      }
      allYearsStore[currentYear].configs = JSON.parse(JSON.stringify(monthlyConfigStore));
      if (currentEmpId && employeesDataStore[currentEmpId] && employeesDataStore[currentEmpId].years) {
        if (!employeesDataStore[currentEmpId].years[currentYear]) employeesDataStore[currentEmpId].years[currentYear] = {};
        employeesDataStore[currentEmpId].years[currentYear].configs = JSON.parse(JSON.stringify(monthlyConfigStore));
      }
    }

    window.monthlyStore = monthlyStore;
    window.monthlyConfigStore = monthlyConfigStore;
    return;
  }

  // Lấy cấu hình lương mới nhất để kế thừa cho toàn bộ 12 tháng của năm mới
  const baseCfg = inheritedSalaryConfig || getLatestSalaryConfigForEmployee(currentEmpId, currentYear - 1, 12);

  for (let m = 1; m <= 12; m++) {
    monthlyConfigStore[m] = JSON.parse(JSON.stringify(baseCfg));
    
    // Check if saved in localStorage tách biệt theo nhân viên
    const savedCfg = readCfgStorage(currentYear, m, currentEmpId);
    if (savedCfg) {
      try {
        monthlyConfigStore[m] = normalizeConfig(savedCfg);
      } catch(e) {}
    }

    const totalDays = getDaysInMonth(currentYear, m);
    monthlyStore[m] = {};

    // 1. ƯU TIÊN SỐ 1: Nạp từ localStorage nếu nhân viên này đã từng lưu/chấm công tháng này
    const savedAtt = readAttStorage(currentYear, m, currentEmpId);
    if (savedAtt && Object.keys(savedAtt).length > 0) {
      monthlyStore[m] = savedAtt;
      continue; // ĐÃ CÓ DỮ LIỆU ĐƯỢC LƯU, GIỮ NGUYÊN DỮ LIỆU CỦA NGƯỜI DÙNG!
    }

    // 2. CHỈ NẠP DỮ LIỆU THỰC TẾ CHO NĂM 2026 THÁNG 11 (Không nạp cho các năm mới hay tháng tương lai)
    if (currentYear === 2026 && currentEmpId === "emp_default" && m === 11) {
      // Month 11/2026: Night Shift thực tế (Khớp chính xác 100% Ảnh 1)
      for (let d = 1; d <= totalDays; d++) {
        const isSun = (new Date(currentYear, 10, d).getDay() === 0);
        if (isSun) {
          if (d === 1) {
            monthlyStore[m][d] = { shift: "off", std: "", actual: "", ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: "" };
          } else {
            monthlyStore[m][d] = { shift: "night", std: "", actual: "", ot130: "", ot150: "", ot200: (d === 22 ? 4 : 4.5), ot210: "", ot270: 7.75, ot300: "", ot390: "" };
          }
        } else if (d === 24) {
          monthlyStore[m][d] = { shift: "day", std: 8, actual: 8, ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: "" };
        } else if ([6, 9, 12, 21, 28].includes(d)) {
          monthlyStore[m][d] = { shift: "night", std: 8, actual: 2, ot130: 6, ot150: 2.5, ot200: "", ot210: 1.75, ot270: "", ot300: "", ot390: "" };
        } else if (d === 10) {
          monthlyStore[m][d] = { shift: "night", std: 8, actual: 2, ot130: 6, ot150: 3, ot200: "", ot210: 1.75, ot270: "", ot300: "", ot390: "" };
        } else if (d === 20) {
          monthlyStore[m][d] = { shift: "night", std: 8, actual: 2, ot130: 6, ot150: 2, ot200: "", ot210: 6.05, ot270: "", ot300: "", ot390: "" };
        } else if ([7, 14].includes(d)) {
          monthlyStore[m][d] = { shift: "night", std: 8, actual: 2, ot130: 6, ot150: 1.5, ot200: "", ot210: 1.75, ot270: "", ot300: "", ot390: "" };
        } else {
          monthlyStore[m][d] = { shift: "night", std: 8, actual: 2, ot130: 6, ot150: 2, ot200: "", ot210: 1.75, ot270: "", ot300: "", ot390: "" };
        }
      }
    } else {
      // Các tháng khác và các năm mới: Khởi tạo bảng công sạch sẽ, KHÔNG ĐƯỢC TỰ ĐIỀN GIỜ
      for (let d = 1; d <= totalDays; d++) {
        const isSun = (new Date(currentYear, m - 1, d).getDay() === 0);
        monthlyStore[m][d] = {
          shift: isSun ? "off" : "",
          std: isSun ? "" : 8,
          actual: "",
          ot130: "",
          ot150: "",
          ot200: "",
          ot210: "",
          ot270: "",
          ot300: "",
          ot390: ""
        };
      }
    }
  }

  if (!allYearsStore[currentYear]) allYearsStore[currentYear] = {};
  allYearsStore[currentYear].attendance = JSON.parse(JSON.stringify(monthlyStore));
  allYearsStore[currentYear].configs = JSON.parse(JSON.stringify(monthlyConfigStore));

  if (currentEmpId && employeesDataStore[currentEmpId]) {
    if (!employeesDataStore[currentEmpId].years) employeesDataStore[currentEmpId].years = {};
    employeesDataStore[currentEmpId].years[currentYear] = {
      attendance: JSON.parse(JSON.stringify(monthlyStore)),
      configs: JSON.parse(JSON.stringify(monthlyConfigStore))
    };
  }

  window.monthlyStore = monthlyStore;
  window.monthlyConfigStore = monthlyConfigStore;
}

// ========================================================
// QUẢN LÝ PHÉP TỒN NĂM (年假管理)
// Quy tắc chuẩn:
// 1. Chỉ được cộng 1 phép / 1 tháng (1 năm tối đa 12 ngày phép cơ bản)
// 2. Cứ đến ngày vào xưởng hàng tháng sẽ tích lũy 1 ngày phép
// 3. Phép tồn (Còn lại) = Tổng ngày phép - Số ngày nghỉ phép
// 4. Phép tồn còn dư của năm trước tự động cộng dồn sang năm sau
// ========================================================

function getBaseLeaveForYear(emp, targetYear) {
  if (!emp || !emp.startDate) return 12;
  const parts = emp.startDate.toString().split(/[\/\-\.]/);
  if (parts.length < 3) return 12;
  const startDay = parseInt(parts[0]) || 1;
  const startMonth = parseInt(parts[1]) || 1;
  const startYear = parseInt(parts[2]) || targetYear;

  // Chưa vào xưởng: 0 ngày phép
  if (targetYear < startYear) return 0;

  // Năm vào xưởng:
  if (targetYear === startYear) {
    if (emp.id === "emp_default" && startYear === 2025) {
      return 10; // Hồ sơ mẫu Nguyễn Công Thịnh năm 2025: 10 ngày
    }
    // 1 tháng làm việc = 1 phép từ tháng vào xưởng đến tháng 12
    return Math.max(1, 12 - startMonth + 1);
  }

  // Các năm sau: 1 năm 12 tháng = 12 ngày phép (chỉ được cộng 1 phép 1 tháng)
  // Thâm niên: Cứ 5 năm làm việc tính từ ngày vào xưởng được +1 ngày phép
  const seniorityBonus = Math.floor(Math.max(0, targetYear - startYear) / 5);
  return 12 + seniorityBonus;
}

function getEmployeeAnnualLeaveStats(empId = currentEmpId, targetYear = currentYear) {
  const emp = employeesList.find(e => e.id === empId) || {};
  const empYears = (employeesDataStore[empId] && employeesDataStore[empId].years) || (empId === currentEmpId ? allYearsStore : {}) || {};

  // Xác định năm vào xưởng
  let startY = targetYear;
  if (emp.startDate) {
    const parts = emp.startDate.toString().split(/[\/\-\.]/);
    if (parts.length >= 3) {
      const parsedY = parseInt(parts[2]);
      if (parsedY && parsedY >= 2000 && parsedY <= targetYear) {
        startY = parsedY;
      }
    }
  }

  function getStatsOfYear(y, carryIn) {
    // Luôn ưu tiên allYearsStore nếu đang xem nhân viên và năm hiện tại
    let yData = {};
    if (empId === currentEmpId && y === currentYear && allYearsStore[y]) {
      yData = allYearsStore[y];
    } else if (empYears[y]) {
      yData = empYears[y];
    } else if (empId === currentEmpId && allYearsStore[y]) {
      yData = allYearsStore[y];
    }

    // 1. Phép cơ bản năm nay (1 tháng = 1 phép, tối đa 12 ngày/năm + thâm niên)
    const baseTotal = getBaseLeaveForYear(emp, y);

    // 2. TỔNG NGÀY PHÉP:
    // NẾU ADMIN ĐÃ SỬA TAY TỔNG NGÀY PHÉP (VD: 10 NGÀY) HOẶC THIẾT LẬP annualLeaveTotal:
    // DÙNG CHÍNH XÁC SỐ ĐÓ, TUYỆT ĐỐI KHÔNG CỘNG THÊM PHÉP TỒN carryIn LÊN TRÊN SỐ ADMIN GÕ!
    let total = baseTotal + carryIn;
    let isManualTotal = false;

    if (yData && yData.annualLeaveTotalManual !== undefined && !isNaN(yData.annualLeaveTotalManual) && yData.annualLeaveTotalManual !== null) {
      total = parseFloat(yData.annualLeaveTotalManual);
      isManualTotal = true;
    } else if (yData && yData.annualLeaveTotal !== undefined && !isNaN(yData.annualLeaveTotal) && yData.annualLeaveTotal !== null) {
      total = parseFloat(yData.annualLeaveTotal);
      isManualTotal = true;
    } else if (emp.id === "emp_default" && (y === 2025 || (emp.annualLeaveTotal === 10 && y === targetYear))) {
      total = 10;
      isManualTotal = true;
    } else if (emp.annualLeaveTotal !== undefined && !isNaN(emp.annualLeaveTotal) && y === targetYear) {
      total = parseFloat(emp.annualLeaveTotal);
      isManualTotal = true;
    }

    // 3. SỐ NGÀY PHÉP ĐÃ NGHỈ TRONG NĂM:
    // a) Đếm từ bảng chấm công (các chữ 'P' và '0.5P')
    let timesheetUsed = 0;
    let usedInMonth = 0;
    const attendance = (empId === currentEmpId && y === currentYear) ? monthlyStore : ((yData && yData.attendance) || {});
    for (let m = 1; m <= 12; m++) {
      const mData = (empId === currentEmpId && y === currentYear && m === currentMonth)
        ? (monthlyStore[currentMonth] || {})
        : (attendance[m] || {});
      const daysInM = getDaysInMonth(y, m);
      let mCountP = 0;
      for (let d = 1; d <= daysInM; d++) {
        const dayObj = mData[d] || {};
        const parsedAct = parseLeaveAndHours(dayObj.actual);
        const parsedStd = parseLeaveAndHours(dayObj.std);
        const shiftUpper = (dayObj.shift || "").toString().trim().toUpperCase();
        const parsedShift = parseLeaveAndHours(shiftUpper);
        const leaveCode = parsedAct.code || parsedStd.code || parsedShift.code;
        if (leaveCode === "P") {
          const isHalf = parsedAct.isHalf || parsedAct.isCombo || parsedShift.isHalf || parsedShift.isCombo;
          mCountP += isHalf ? 0.5 : 1;
        }
      }
      timesheetUsed += mCountP;
      if (m === currentMonth && y === currentYear) usedInMonth = mCountP;
    }

    // b) Số ngày nghỉ trước đó do Admin sửa tay (cho các tháng trước hoặc hệ thống cũ)
    let priorUsed = 0;
    let isManualUsed = false;
    if (yData && yData.annualLeaveUsedManual !== undefined && !isNaN(yData.annualLeaveUsedManual) && yData.annualLeaveUsedManual !== null) {
      priorUsed = parseFloat(yData.annualLeaveUsedManual);
      isManualUsed = true;
    } else if (emp.id === "emp_default") {
      priorUsed = 6; // Khớp 100% hồ sơ mẫu Nguyễn Công Thịnh đã nghỉ 6 ngày trước đó
      isManualUsed = true;
    }

    // TỔNG SỐ NGÀY PHÉP ĐÃ NGHỈ = Số ngày phép đã nghỉ trước đó (sửa tay) + Số ngày chấm P trên bảng công
    timesheetUsed = Math.round(timesheetUsed * 10) / 10;
    priorUsed = Math.round(priorUsed * 10) / 10;
    let usedInYear = Math.round((priorUsed + timesheetUsed) * 10) / 10;

    // 4. SỐ NGÀY PHÉP CÒN LẠI = TỔNG NGÀY PHÉP - SỐ NGÀY NGHỈ PHÉP
    total = Math.round(total * 10) / 10;
    const remain = Math.round((total - usedInYear) * 10) / 10;

    return {
      baseTotal,
      carryForward: isManualTotal ? 0 : carryIn,
      total,
      priorUsed,
      usedInYear,
      usedInMonth: Math.round(usedInMonth * 10) / 10,
      timesheetUsed,
      isManualUsed,
      isManualTotal,
      remain
    };
  }

  // Chạy chuỗi cộng dồn từ startY đến targetYear
  let carry = 0;
  let result = null;
  for (let y = startY; y <= targetYear; y++) {
    result = getStatsOfYear(y, carry);
    // Nếu năm trước còn dư phép (> 0), cộng dồn sang năm sau (chỉ khi năm sau không có cấu hình cứng)
    carry = Math.max(0, result.remain);
  }

  return result || {
    baseTotal: 10,
    carryForward: 0,
    total: 10,
    usedInYear: 6,
    usedInMonth: 0,
    timesheetUsed: 0,
    isManualUsed: true,
    isManualTotal: true,
    remain: 4
  };
}

function renderAnnualLeaveTable() {
  const stats = getEmployeeAnnualLeaveStats(currentEmpId, currentYear);
  const emp = employeesList.find(e => e.id === currentEmpId) || {};

  // 1. Cập nhật bảng phép tồn ở View 1 (Ngay trên bảng tính lương)
  const elStartDate = document.getElementById("empStartDate");
  const elProbationEndDate = document.getElementById("empProbationEndDate");
  const elTotal = document.getElementById("annualLeaveTotal");
  const elUsed = document.getElementById("annualLeaveUsed");
  const elCarryNote = document.getElementById("annualLeaveCarryNote");
  const elMonthNote = document.getElementById("annualLeaveMonthNote");
  const elRemain = document.getElementById("annualLeaveRemain");
  const elBadge = document.getElementById("annualLeaveStatusBadge");

  if (elStartDate && document.activeElement !== elStartDate) {
    elStartDate.value = emp.startDate || "21/7/2025";
  }
  if (elProbationEndDate && document.activeElement !== elProbationEndDate) {
    elProbationEndDate.value = emp.probationEndDate || "20/9/2025";
  }
  if (elTotal && document.activeElement !== elTotal) {
    elTotal.value = stats.total;
  }
  if (elUsed && document.activeElement !== elUsed) {
    elUsed.value = stats.usedInYear;
  }
  if (elCarryNote) {
    if (stats.carryForward > 0 && !stats.isManualTotal) {
      elCarryNote.innerText = `(+${stats.carryForward} tồn từ ${currentYear - 1})`;
      elCarryNote.classList.remove("hidden");
    } else {
      elCarryNote.innerText = "";
      elCarryNote.classList.add("hidden");
    }
  }
  if (elMonthNote) {
    if (stats.priorUsed > 0 && stats.timesheetUsed > 0) {
      elMonthNote.innerText = `(Trước đó: ${stats.priorUsed} • Chấm P: ${stats.timesheetUsed})`;
    } else if (stats.priorUsed > 0) {
      elMonthNote.innerText = `(Sửa tay: ${stats.priorUsed} • Chấm P: 0)`;
    } else {
      elMonthNote.innerText = `(Tháng ${currentMonth}: ${stats.usedInMonth} • Chấm P cả năm: ${stats.timesheetUsed})`;
    }
  }
  if (elRemain) {
    elRemain.innerText = stats.remain;
    if (stats.remain < 0) {
      elRemain.className = "num-font font-bold text-[#DC2626] text-sm";
    } else {
      elRemain.className = "num-font font-bold text-[#059669] text-sm";
    }
  }
  if (elBadge) {
    if (stats.remain > 0) {
      elBadge.className = "block text-[10px] font-medium text-[#059669] mt-0.5";
      elBadge.innerText = `Còn ${stats.remain} ngày`;
    } else if (stats.remain === 0) {
      elBadge.className = "block text-[10px] font-medium text-[#B45309] mt-0.5";
      elBadge.innerText = `Đã hết phép`;
    } else {
      elBadge.className = "block text-[10px] font-semibold text-[#DC2626] mt-0.5";
      elBadge.innerText = `Vượt ${Math.abs(stats.remain)} ngày`;
    }
  }

  // 2. Cập nhật thẻ Phép Tồn Năm ở View 2 (Bảng thống kê 12 tháng)
  const kpiRemain = document.getElementById("kpiAnnualLeaveRemain");
  const kpiSub = document.getElementById("kpiAnnualLeaveSub");
  if (kpiRemain) {
    kpiRemain.innerText = `${stats.remain} ngày`;
    kpiRemain.className = `text-xl font-bold num-font mt-1.5 ${stats.remain < 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'}`;
  }
  if (kpiSub) {
    let subStr = `Đã nghỉ: ${stats.usedInYear} / ${stats.total} ngày`;
    if (stats.carryForward > 0 && !stats.isManualTotal) {
      subStr += ` (Gồm +${stats.carryForward} tồn từ ${currentYear - 1})`;
    }
    kpiSub.innerText = subStr;
  }
}

// ========================================================
// RENDER UNIFIED ATTENDANCE TABLE WITH SHIFT PILLS
// ========================================================
function renderUnifiedTable() {
  renderAnnualLeaveTable();
  const totalDays = getDaysInMonth(currentYear, currentMonth);
  document.getElementById("daysCountBadge").innerText = `${totalDays} ngày`;

  if (!monthlyStore[currentMonth]) {
    monthlyStore[currentMonth] = {};
  }
  const currentMonthData = monthlyStore[currentMonth];

  const tbody = document.getElementById("tbodyAttendanceUnified");
  tbody.innerHTML = "";
  let countSundays = 0;
  let countNightShifts = 0;
  const nowToday = new Date();
  const realTodayY = nowToday.getFullYear();
  const realTodayM = nowToday.getMonth() + 1;
  const realTodayD = nowToday.getDate();

  for (let day = 1; day <= totalDays; day++) {
    const d = new Date(currentYear, currentMonth - 1, day);
    const dayOfWeek = d.getDay();
    const isSunday = (dayOfWeek === 0);
    const isToday = (currentYear === realTodayY && currentMonth === realTodayM && day === realTodayD);
    if (isSunday) countSundays++;

    const dayName = `${day} - ${VIETNAMESE_WEEKDAYS[dayOfWeek]}`;

    if (!currentMonthData[day]) {
      currentMonthData[day] = {
        shift: isSunday ? "off" : "",
        std: isSunday ? "" : 8,
        actual: "",
        ot130: "",
        ot150: "",
        ot200: "",
        ot210: "",
        ot270: "",
        ot300: "",
        ot390: ""
      };
    }
    const rData = currentMonthData[day];
    const parsedAct = parseLeaveAndHours(rData.actual);
    const parsedStd = parseLeaveAndHours(rData.std);
    const shiftUpper = (rData.shift || "").toString().trim().toUpperCase();
    const leaveCode = parsedAct.code || parsedStd.code || (LEAVE_CODES.includes(shiftUpper) ? shiftUpper : null);

    const shift = rData.shift || (parseVal(rData.ot130) > 0 ? "night" : (leaveCode ? leaveCode : (parseVal(rData.actual) > 0 ? "day" : (isSunday ? "off" : ""))));
    if (shift === "night" || shift === "LNIGHT" || parseVal(rData.ot130) > 0) countNightShifts++;
    const hasHolidayOTRow = (parseVal(rData.ot300) > 0 || parseVal(rData.ot390) > 0);
    const isHolidayWork = (shiftUpper === "LDAY" || shiftUpper === "LNIGHT");
    const isHolidayReplaced = isHolidayWork || (hasHolidayOTRow && leaveCode === "L");

    const rawAct = (rData.actual !== undefined && rData.actual !== null) ? rData.actual.toString().trim().toUpperCase() : "";
    const displayActual = (isHolidayReplaced && rawAct === "L") ? "" : (rData.actual !== undefined ? rData.actual : "");
    const leaveBadgeClass = (leaveCode && !(isHolidayReplaced && rawAct === "L")) ? getLeaveBadgeClass(leaveCode, rawAct) : "";
    const leaveTitle = isHolidayReplaced
      ? "Đi làm ngày Lễ: chỉ tính OT Lễ 300% / Lễ đêm 390% (không cộng thêm 100% ngày Lễ), vẫn tính đủ ngày công"
      : (leaveCode ? getLeaveTitle(leaveCode, rawAct) : "Nhập số giờ hoặc mã nghỉ (P, L, NB, N, KL, TD, 4P, 0.5P, 4KL, 0.5KL, 4TD...)");
    const isSpecialLeave = LEAVE_CODES.includes(shiftUpper) || LEAVE_CODES.includes(rawAct) || rawAct === "4";

    const tr = document.createElement("tr");
    const rowHighlightClass = isToday
      ? "bg-today-highlight"
      : (isSunday ? "bg-green-highlight" : "bg-white hover:bg-[#F8FAFC]");
    tr.className = `border-b border-[#E2E8F0] text-center transition-colors ${rowHighlightClass}`;
    const holidayWorkBadgeHtml = isHolidayReplaced
      ? ` <span class="ml-1 inline-block px-1.5 py-0.5 bg-rose-50 text-[#DC2626] border border-rose-200 text-[10px] rounded-full font-semibold align-middle no-print" title="Đi làm ngày Lễ (300%, không cộng 100%)">Lễ</span>`
      : "";
    const todayBadgeHtml = (isToday
      ? ` <span class="ml-1 inline-block px-1.5 py-0.5 bg-amber-100 text-[#854D0E] border border-amber-300/80 text-[10px] rounded-full font-semibold align-middle no-print">Hôm nay</span>`
      : "") + holidayWorkBadgeHtml;

    tr.innerHTML = `
      <td class="border-r border-[#E2E8F0] py-1.5 px-2 font-medium whitespace-nowrap text-left sticky-col-left text-[#0F172A]">${dayName}${todayBadgeHtml}</td>
      <td class="border-r border-[#E2E8F0] py-1 px-1.5 no-print whitespace-nowrap">
        <div class="inline-flex items-center gap-1">
          <button type="button" onclick="setDayShift(${day}, 'day')" class="shift-btn ${shift === 'day' ? 'shift-day-active' : ''}" title="Ca Ngày (8h + 3h OT)"><i class="fa-regular fa-sun"></i></button>
          <button type="button" onclick="setDayShift(${day}, 'night')" class="shift-btn ${shift === 'night' ? 'shift-night-active' : ''}" title="Ca Đêm (2h + 6h đêm + OT)"><i class="fa-regular fa-moon"></i></button>
          <button type="button" onclick="setDayShift(${day}, 'off')" class="shift-btn ${shift === 'off' ? 'shift-off-active' : ''}" title="Nghỉ thường (Xóa giờ)"><i class="fa-solid fa-minus text-[9px]"></i></button>
          <select onchange="setDayShift(${day}, this.value)" class="compact-cell-select h-[26px] md:h-[26px] min-h-[26px] max-w-[116px] text-[11px] font-medium border border-[#E2E8F0] hover:border-[#CBD5E1] rounded-md px-1.5 bg-white text-[#475569] cursor-pointer outline-none focus:border-[#1D4ED8]" title="Chọn loại nghỉ / chế độ">
            <option value="" disabled ${!isSpecialLeave && !isHolidayWork ? 'selected' : ''}>${shift === 'day' ? 'Ca ngày' : (shift === 'night' ? 'Ca đêm' : 'Nghỉ/Phép')}</option>
            <optgroup label="Ngày Lễ">
              <option value="L" ${!isHolidayWork && !isHolidayReplaced && (shiftUpper === 'L' || rawAct === 'L') ? 'selected' : ''}>L - Nghỉ lễ (hưởng 100%)</option>
              <option value="LDAY" ${shiftUpper === 'LDAY' ? 'selected' : ''}>Lễ đi làm - Ca ngày (300%, ko 100%)</option>
              <option value="LNIGHT" ${shiftUpper === 'LNIGHT' ? 'selected' : ''}>Lễ đi làm - Ca đêm (300%+390%, ko 100%)</option>
            </optgroup>
            <optgroup label="Cả ngày (8h)">
              <option value="P" ${shiftUpper === 'P' || rawAct === 'P' ? 'selected' : ''}>P - Phép năm (8h)</option>
              <option value="NB" ${shiftUpper === 'NB' || rawAct === 'NB' ? 'selected' : ''}>NB - Nghỉ bù (8h)</option>
              <option value="N" ${shiftUpper === 'N' || rawAct === 'N' ? 'selected' : ''}>N - Nhỡ việc (8h)</option>
              <option value="KL" ${shiftUpper === 'KL' || rawAct === 'KL' ? 'selected' : ''}>KL - Không lương (0h)</option>
              <option value="TD" ${shiftUpper === 'TD' || rawAct === 'TD' ? 'selected' : ''}>TD - Tự do (Mất CC)</option>
            </optgroup>
            <optgroup label="Nửa ngày (4h)">
              <option value="4P" ${shiftUpper === '4P' || rawAct === '4P' || rawAct === 'P4' ? 'selected' : ''}>4P - 4h làm + 4h phép</option>
              <option value="0.5P" ${shiftUpper === '0.5P' || rawAct === '0.5P' || rawAct === 'P0.5' ? 'selected' : ''}>0.5P - Nửa ngày phép</option>
              <option value="4KL" ${shiftUpper === '4KL' || rawAct === '4KL' || rawAct === 'KL4' ? 'selected' : ''}>4KL - 4h làm + 4h KL</option>
              <option value="0.5KL" ${shiftUpper === '0.5KL' || rawAct === '0.5KL' || rawAct === 'KL0.5' ? 'selected' : ''}>0.5KL - Nửa ngày KL</option>
              <option value="4TD" ${shiftUpper === '4TD' || rawAct === '4TD' || rawAct === 'TD4' ? 'selected' : ''}>4TD - 4h làm + 4h TD</option>
              <option value="0.5TD" ${shiftUpper === '0.5TD' || rawAct === '0.5TD' || rawAct === 'TD0.5' ? 'selected' : ''}>0.5TD - Nửa ngày TD</option>
              <option value="4" ${rawAct === '4' ? 'selected' : ''}>4h - Nửa ngày thường</option>
            </optgroup>
            <option value="off">Xóa giờ (Nghỉ thường)</option>
          </select>
        </div>
      </td>
      <td class="border-r border-[#E2E8F0] p-0.5"><input type="text" class="table-input text-[#64748B]" data-day="${day}" data-field="std" value="${rData.std !== undefined ? rData.std : ""}" placeholder="—"></td>
      <td class="border-r border-[#E2E8F0] p-0.5"><input type="text" class="table-input font-semibold text-[#0F172A] ${leaveBadgeClass}" data-day="${day}" data-field="actual" value="${displayActual}" placeholder="—" title="${leaveTitle}"></td>
      ${OT_NOTE_FIELDS.map((field, idx) => {
        const val = rData[field] !== undefined ? rData[field] : "";
        const hasNote = Boolean(rData.notes && typeof rData.notes === "object" && String(rData.notes[field] || "").trim());
        const borderCls = idx < OT_NOTE_FIELDS.length - 1 ? "border-r border-[#E2E8F0] " : "";
        return `<td class="${borderCls}p-0.5 ot-note-cell${hasNote ? " has-cell-note" : ""}" data-ot-day="${day}" data-ot-field="${field}">
          <input type="text" class="table-input text-[#334155]" data-day="${day}" data-field="${field}" value="${val}" placeholder="—">
          <button type="button" class="ot-note-corner no-print" tabindex="-1" aria-label="Xem hoặc sửa ghi chú" data-ot-corner-day="${day}" data-ot-corner-field="${field}"></button>
        </td>`;
      }).join("")}
    `;
    tbody.appendChild(tr);
  }

  document.getElementById("nightShiftCountBadge").innerText = `${countNightShifts} ca đêm`;

  const stdWorkDays = totalDays - countSundays;
  document.getElementById("stdWorkDays").innerText = stdWorkDays;
  document.getElementById("stdWorkHours").innerText = stdWorkDays * 8;

  attachTableInputs();

  recalculateMonth(countNightShifts);
  renderYearSummary();
  applyAuthUI();
}

window.setDayShift = function(day, shiftType) {
  applyShiftToDay(currentMonth, day, shiftType);
  if (monthlyStore[currentMonth]) {
    writeAttStorage(currentYear, currentMonth, monthlyStore[currentMonth], currentEmpId);
  }
  if (!monthlyConfigStore[currentMonth]) {
    monthlyConfigStore[currentMonth] = getDefaultSalaryConfig(currentMonth);
  }
  monthlyConfigStore[currentMonth].isManualNight = false; // Khi đổi ca thì tự động tính lại tiền trợ cấp & ăn đêm
  renderUnifiedTable();
  triggerAutoSave();
};

// ========================================================
// GOOGLE SHEETS-STYLE HIDDEN NOTES FOR OVERTIME CELLS
// ========================================================
const OT_NOTE_FIELDS = ["ot130", "ot150", "ot200", "ot210", "ot270", "ot300", "ot390"];
const OT_NOTE_LABELS = {
  ot130: "Ca đêm (130%)",
  ot150: "OT thường (150%)",
  ot200: "OT CN (200%)",
  ot210: "OT đêm thường (210%)",
  ot270: "OT đêm CN (270%)",
  ot300: "OT Lễ (300%)",
  ot390: "OT Lễ đêm (390%)"
};

let activeOtNoteTarget = null; // { day, field, td }
let focusedOtInputTarget = null; // { day, field, td, input }
let otNoteHidePillTimer = null;

function getOtCellNote(day, field) {
  const mData = monthlyStore[currentMonth];
  const rData = mData && mData[day];
  if (!rData || !rData.notes || typeof rData.notes !== "object") return "";
  return String(rData.notes[field] || "").trim();
}

function setOtCellNote(day, field, rawText) {
  if (!monthlyStore[currentMonth]) monthlyStore[currentMonth] = {};
  if (!monthlyStore[currentMonth][day]) {
    const isSun = (new Date(currentYear, currentMonth - 1, day).getDay() === 0);
    monthlyStore[currentMonth][day] = {
      shift: isSun ? "off" : "", std: isSun ? "" : 8, actual: "",
      ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
    };
  }
  const rData = monthlyStore[currentMonth][day];
  const cleaned = String(rawText || "").trim();
  if (cleaned) {
    if (!rData.notes || typeof rData.notes !== "object") rData.notes = {};
    rData.notes[field] = cleaned;
  } else if (rData.notes && typeof rData.notes === "object") {
    delete rData.notes[field];
    if (Object.keys(rData.notes).length === 0) delete rData.notes;
  }

  // Cập nhật trực tiếp ô vừa sửa để không mất vị trí cuộn
  const td = document.querySelector(`#tbodyAttendanceUnified td[data-ot-day="${day}"][data-ot-field="${field}"]`);
  if (td) {
    td.classList.toggle("has-cell-note", Boolean(cleaned));
  }

  writeAttStorage(currentYear, currentMonth, monthlyStore[currentMonth], currentEmpId);
  saveYearToMemoryAndStorage(currentYear);
  updateOtNotesCountBadge();
  triggerAutoSave();
}

function getAllOtNotesForCurrentMonth() {
  const mData = monthlyStore[currentMonth] || {};
  const totalDays = getDaysInMonth(currentYear, currentMonth);
  const items = [];
  for (let d = 1; d <= totalDays; d++) {
    const rData = mData[d];
    if (!rData || !rData.notes || typeof rData.notes !== "object") continue;
    OT_NOTE_FIELDS.forEach(field => {
      const txt = String(rData.notes[field] || "").trim();
      if (txt) items.push({ day: d, field, text: txt, label: OT_NOTE_LABELS[field] || field });
    });
  }
  return items;
}

function updateOtNotesCountBadge() {
  const count = getAllOtNotesForCurrentMonth().length;
  const headerTxt = document.getElementById("otNotesHeaderBtnText");
  if (headerTxt) headerTxt.textContent = count > 0 ? `Ghi chú OT (${count})` : "Ghi chú OT";
  const badge = document.getElementById("otNotesListCountBadge");
  if (badge) badge.textContent = String(count);
}

function positionMobileOtNoteBar() {
  const bar = document.getElementById("otNoteMobileBar");
  if (!bar || bar.classList.contains("hidden")) return;
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const kbHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    if (kbHeight > 80) {
      // Khi bàn phím mở: neo ở ĐỈNH vùng nhìn thấy (tránh bị bàn phím & thanh ^ v ✓ trên iOS Safari che khuất!)
      bar.style.top = `${Math.max(8, Math.round(vv.offsetTop + 8))}px`;
      bar.style.bottom = "auto";
      bar.style.left = `${Math.max(8, Math.round(vv.offsetLeft + 10))}px`;
      bar.style.right = "auto";
      bar.style.width = `${Math.max(220, Math.round(vv.width - 20))}px`;
    } else {
      // Khi bàn phím đóng: neo gọn phía trên thanh Thực lĩnh mobile
      bar.style.top = "auto";
      bar.style.bottom = "74px";
      bar.style.left = "10px";
      bar.style.right = "10px";
      bar.style.width = "auto";
    }
  } else {
    bar.style.top = "auto";
    bar.style.bottom = "74px";
    bar.style.left = "10px";
    bar.style.right = "10px";
    bar.style.width = "auto";
  }
}

function renderOtNotesListModal(preferredDay = null) {
  const title = document.getElementById("modalOtNotesTitle");
  const listEl = document.getElementById("otNotesListContainer");
  const daySel = document.getElementById("otNoteQuickDay");
  const fieldSel = document.getElementById("otNoteQuickField");
  const quickTxt = document.getElementById("otNoteQuickText");
  const totalDays = getDaysInMonth(currentYear, currentMonth);

  if (title) title.textContent = `Ghi chú tăng ca — Tháng ${currentMonth}/${currentYear}`;
  if (daySel) {
    const prevVal = daySel.value;
    const todayNow = new Date();
    const defaultDay = (preferredDay && parseInt(preferredDay, 10) >= 1 && parseInt(preferredDay, 10) <= totalDays)
      ? String(parseInt(preferredDay, 10))
      : ((todayNow.getFullYear() === currentYear && (todayNow.getMonth() + 1) === currentMonth)
          ? String(todayNow.getDate())
          : (prevVal && parseInt(prevVal, 10) <= totalDays ? prevVal : "1"));
    daySel.innerHTML = Array.from({ length: totalDays }, (_, i) => {
      const d = i + 1;
      const isSun = new Date(currentYear, currentMonth - 1, d).getDay() === 0;
      return `<option value="${d}" ${String(d) === defaultDay ? "selected" : ""}>Ngày ${d}/${currentMonth}${isSun ? " (CN)" : ""}</option>`;
    }).join("");
  }
  if (fieldSel && quickTxt && daySel) {
    quickTxt.value = getOtCellNote(daySel.value, fieldSel.value);
  }

  const items = getAllOtNotesForCurrentMonth();
  updateOtNotesCountBadge();
  if (!listEl) return;

  if (items.length === 0) {
    listEl.innerHTML = `<div class="p-4 rounded-xl border border-dashed border-[#CBD5E1] text-center text-[#64748B]">Chưa có ghi chú nào trong tháng ${currentMonth}/${currentYear}.<br><span class="text-[11px]">Dùng form ở trên để thêm ghi chú nhanh.</span></div>`;
    return;
  }

  listEl.innerHTML = items.map(item => `
    <div class="p-3 rounded-xl border border-[#E2E8F0] bg-white space-y-2">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="font-semibold text-[#0F172A]">Ngày ${item.day}/${currentMonth} · <span class="text-[#1D4ED8]">${escapeBackupHtml(item.label)}</span></div>
          <div class="text-[#334155] whitespace-pre-wrap break-words leading-relaxed mt-1">${escapeBackupHtml(item.text)}</div>
        </div>
      </div>
      <div class="flex justify-end gap-2 pt-1.5 border-t border-[#F1F5F9]">
        <button type="button" data-otlist-edit="${item.day}|${item.field}"
          class="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#0F172A] hover:bg-[#F8FAFC] font-medium inline-flex items-center gap-1.5 transition">
          <i class="fa-regular fa-pen-to-square text-[11px]"></i> Sửa
        </button>
        <button type="button" data-otlist-del="${item.day}|${item.field}"
          class="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 font-medium inline-flex items-center gap-1.5 transition">
          <i class="fa-regular fa-trash-can text-[11px]"></i> Xóa
        </button>
      </div>
    </div>
  `).join("");
}

function openOtNotesListModal(preferredDay = null) {
  hideOtNoteTooltip();
  hideOtNoteFocusPill();
  const modal = document.getElementById("modalOtNotesList");
  if (!modal) return;
  renderOtNotesListModal(preferredDay);
  modal.classList.remove("hidden");
}

function closeOtNotesListModal() {
  document.getElementById("modalOtNotesList")?.classList.add("hidden");
}

function positionOtFloatingBox(el, anchorRect, preferAbove = false) {
  if (!el || !anchorRect) return;
  const pad = 10;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const elW = el.offsetWidth || 260;
  const elH = el.offsetHeight || 140;

  let left = anchorRect.right + 8;
  if (left + elW > vw - pad) {
    left = anchorRect.left - elW - 8;
  }
  if (left < pad) {
    left = Math.max(pad, Math.min(vw - elW - pad, anchorRect.left));
  }

  let top = preferAbove ? (anchorRect.top - elH - 6) : (anchorRect.top - 4);
  if (top + elH > vh - pad) {
    top = Math.max(pad, vh - elH - pad);
  }
  if (top < pad) {
    top = Math.min(vh - elH - pad, anchorRect.bottom + 6);
  }

  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function showOtNoteTooltip(td) {
  if (!td || activeOtNoteTarget) return;
  const day = td.getAttribute("data-ot-day");
  const field = td.getAttribute("data-ot-field");
  const note = getOtCellNote(day, field);
  const tip = document.getElementById("otNoteTooltip");
  const titleEl = document.getElementById("otNoteTooltipTitle");
  const bodyEl = document.getElementById("otNoteTooltipBody");
  if (!tip || !note) {
    hideOtNoteTooltip();
    return;
  }
  if (titleEl) titleEl.innerText = `Ngày ${day}/${currentMonth} · ${OT_NOTE_LABELS[field] || field}`;
  if (bodyEl) bodyEl.innerText = note;
  tip.classList.remove("hidden");
  positionOtFloatingBox(tip, td.getBoundingClientRect(), false);
}

function hideOtNoteTooltip() {
  document.getElementById("otNoteTooltip")?.classList.add("hidden");
}

function showCellNoteAnchorPill(inputEl, td, options = null) {
  if (!inputEl || !td || activeOtNoteTarget) return;
  clearTimeout(otNoteHidePillTimer);
  const pill = document.getElementById("otNoteFocusPill");
  const textEl = document.getElementById("otNoteFocusPillText");
  const wrap = document.getElementById("attendanceTableScrollWrap") || document.getElementById("tableAttendanceUnified")?.parentElement;
  if (!pill || !wrap) return;

  // Đảm bảo nút luôn nằm bên trong wrapper của bảng để cuộn & zoom cùng ô (KHÔNG dùng position: fixed trên iOS!)
  if (pill.parentElement !== wrap) {
    wrap.appendChild(pill);
  }
  document.getElementById("otNoteMobileBar")?.classList.add("hidden");

  const isDayListMode = Boolean(options && options.openDayList);
  const day = isDayListMode ? String(options.day || "") : td.getAttribute("data-ot-day");
  const field = isDayListMode ? null : td.getAttribute("data-ot-field");

  focusedOtInputTarget = { day, field, td, input: inputEl, openDayList: isDayListMode };

  if (textEl) {
    if (isDayListMode) {
      const dayCount = OT_NOTE_FIELDS.filter(f => Boolean(getOtCellNote(day, f))).length;
      textEl.textContent = dayCount > 0 ? `Ghi chú (${dayCount})` : "+ Ghi chú";
    } else {
      const existingNote = getOtCellNote(day, field);
      if (existingNote) {
        const shortNote = existingNote.length > 18 ? `${existingNote.slice(0, 18)}…` : existingNote;
        textEl.textContent = `${shortNote} · Sửa`;
      } else {
        textEl.textContent = "+ Ghi chú";
      }
    }
  }

  pill.classList.remove("hidden");

  const tdRect = td.getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  const pillW = pill.offsetWidth || 86;
  const pillH = pill.offsetHeight || 28;

  // Tọa độ tuyệt đối trong wrapper (bám dính đúng đầu ô kể cả khi bàn phím mở, cuộn hay phóng to)
  const relLeft = (tdRect.left - wrapRect.left) + wrap.scrollLeft;
  const relTop = (tdRect.top - wrapRect.top) + wrap.scrollTop;
  const relBottom = (tdRect.bottom - wrapRect.top) + wrap.scrollTop;

  const minLeft = Math.max(4, wrap.scrollLeft + 4);
  const visRight = wrap.scrollLeft + (wrap.clientWidth || wrap.scrollWidth) - pillW - 4;
  const absRight = Math.max(4, wrap.scrollWidth - pillW - 4);
  const maxLeft = Math.max(minLeft, Math.min(visRight, absRight));
  const left = Math.max(minLeft, Math.min(maxLeft, relLeft + (tdRect.width - pillW) / 2));
  // Nếu sát mép trên bảng (Row 1), tự lật xuống ngay dưới ô để không bị che
  const top = (relTop - pillH - 4 < 4) ? (relBottom + 4) : (relTop - pillH - 4);

  pill.style.left = `${Math.round(left)}px`;
  pill.style.top = `${Math.round(top)}px`;
}

function showOtNoteFocusPill(inputEl, td) {
  showCellNoteAnchorPill(inputEl, td, { openDayList: false });
}

function hideOtNoteFocusPill() {
  document.getElementById("otNoteFocusPill")?.classList.add("hidden");
  document.getElementById("otNoteMobileBar")?.classList.add("hidden");
  focusedOtInputTarget = null;
}

function openOtNoteEditor(day, field, anchorTd) {
  hideOtNoteTooltip();
  hideOtNoteFocusPill();
  const pop = document.getElementById("otNoteEditorPopover");
  const backdrop = document.getElementById("otNoteBackdrop");
  const titleEl = document.getElementById("otNoteEditorTitle");
  const subEl = document.getElementById("otNoteEditorSub");
  const ta = document.getElementById("otNoteTextarea");
  const delBtn = document.getElementById("btnDeleteOtNote");
  if (!pop || !ta) return;

  const existing = getOtCellNote(day, field);
  activeOtNoteTarget = { day, field, td: anchorTd };

  if (titleEl) titleEl.innerText = `Ghi chú · Ngày ${day}/${currentMonth}/${currentYear}`;
  if (subEl) subEl.innerText = OT_NOTE_LABELS[field] || field;
  ta.value = existing;
  if (delBtn) delBtn.classList.toggle("hidden", !existing);

  backdrop?.classList.remove("hidden");
  pop.classList.remove("hidden");

  if (window.innerWidth < 640 || !anchorTd) {
    // Neo theo vùng nhìn thấy (visualViewport) để khi iOS mở bàn phím hoặc đang zoom vẫn nhìn thấy trọn vẹn
    if (window.visualViewport) {
      const vv = window.visualViewport;
      pop.style.left = `${Math.round(vv.offsetLeft + vv.width / 2)}px`;
      pop.style.top = `${Math.max(10, Math.round(vv.offsetTop + 12))}px`;
      pop.style.width = `${Math.min(360, Math.max(260, Math.round(vv.width - 20)))}px`;
    } else {
      pop.style.left = "50%";
      pop.style.top = "14px";
      pop.style.width = "";
    }
    pop.style.transform = "translateX(-50%)";
  } else {
    pop.style.width = "";
    pop.style.transform = "";
    positionOtFloatingBox(pop, anchorTd.getBoundingClientRect(), false);
  }
  setTimeout(() => {
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }, window.innerWidth < 640 ? 90 : 15);
}

function closeOtNoteEditor() {
  document.getElementById("otNoteEditorPopover")?.classList.add("hidden");
  document.getElementById("otNoteBackdrop")?.classList.add("hidden");
  activeOtNoteTarget = null;
}

function setupOtNoteInteractions() {
  const tbody = document.getElementById("tbodyAttendanceUnified");
  const pill = document.getElementById("otNoteFocusPill");
  const backdrop = document.getElementById("otNoteBackdrop");
  const ta = document.getElementById("otNoteTextarea");
  const btnSave = document.getElementById("btnSaveOtNote");
  const btnDel = document.getElementById("btnDeleteOtNote");
  const btnCancel = document.getElementById("btnCancelOtNote");
  const btnClose = document.getElementById("btnCloseOtNote");

  if (!tbody) return;

  // Nhấp chuột phải vào bất kỳ ô OT nào -> mở hộp ghi chú như Google Sheets
  tbody.addEventListener("contextmenu", (e) => {
    const td = e.target.closest("td.ot-note-cell");
    if (!td) return;
    e.preventDefault();
    e.stopPropagation();
    openOtNoteEditor(td.getAttribute("data-ot-day"), td.getAttribute("data-ot-field"), td);
  });

  // Double-click vào ô OT -> mở hộp ghi chú
  tbody.addEventListener("dblclick", (e) => {
    const td = e.target.closest("td.ot-note-cell");
    if (!td) return;
    openOtNoteEditor(td.getAttribute("data-ot-day"), td.getAttribute("data-ot-field"), td);
  });

  // Nhấp vào tam giác góc phải ô OT -> mở xem/sửa ghi chú (rất tiện trên cả PC & Mobile)
  tbody.addEventListener("click", (e) => {
    const corner = e.target.closest(".ot-note-corner");
    if (!corner) return;
    e.preventDefault();
    e.stopPropagation();
    const td = corner.closest("td.ot-note-cell");
    openOtNoteEditor(corner.getAttribute("data-ot-corner-day"), corner.getAttribute("data-ot-corner-field"), td);
  });

  // Di chuột vào ô có ghi chú -> hiện tooltip ẩn kiểu Google Sheets
  tbody.addEventListener("mouseover", (e) => {
    const td = e.target.closest("td.ot-note-cell.has-cell-note");
    if (td) {
      showOtNoteTooltip(td);
    }
  });
  tbody.addEventListener("mouseout", (e) => {
    const td = e.target.closest("td.ot-note-cell");
    if (!td) return;
    const related = e.relatedTarget;
    if (related && td.contains(related)) return;
    hideOtNoteTooltip();
  });

  // Khi bấm vào BẤT KỲ ô giờ nào (OT hoặc Chuẩn / Thực tế 100%):
  // Luôn gắn nút ghi chú NGAY TRÊN ĐẦU Ô ĐÓ (position: absolute trong wrapper bảng) — không bị ẩn khi bàn phím mở, cuộn hay zoom!
  tbody.addEventListener("focusin", (e) => {
    const inp = e.target.closest("input[data-field]");
    if (!inp) return;
    const otTd = inp.closest("td.ot-note-cell");
    if (otTd) {
      showCellNoteAnchorPill(inp, otTd, { openDayList: false });
    } else {
      const td = inp.closest("td");
      const day = inp.getAttribute("data-day");
      if (td && day) showCellNoteAnchorPill(inp, td, { openDayList: true, day });
    }
  });
  // Hỗ trợ tap trực tiếp trên iOS Safari ngay cả khi ô đang được focus sẵn
  tbody.addEventListener("pointerdown", (e) => {
    const inp = e.target.closest("input[data-field]");
    if (!inp) return;
    setTimeout(() => {
      const otTd = inp.closest("td.ot-note-cell");
      if (otTd) showCellNoteAnchorPill(inp, otTd, { openDayList: false });
      else {
        const td = inp.closest("td");
        const day = inp.getAttribute("data-day");
        if (td && day) showCellNoteAnchorPill(inp, td, { openDayList: true, day });
      }
    }, 0);
  }, { passive: true });
  // Chỉ ẩn nút khi người dùng chạm hẳn RA NGOÀI bảng và RA NGOÀI nút ghi chú (KHÔNG ẩn trên focusout / scroll / resize!)
  document.addEventListener("pointerdown", (e) => {
    if (activeOtNoteTarget) return;
    const inTable = e.target.closest && e.target.closest("#tbodyAttendanceUnified input[data-field]");
    const inPill = e.target.closest && e.target.closest("#otNoteFocusPill");
    if (!inTable && !inPill) {
      hideOtNoteFocusPill();
    }
  }, { passive: true });

  if (pill) {
    const keepTarget = (e) => { e.preventDefault(); e.stopPropagation(); clearTimeout(otNoteHidePillTimer); };
    pill.addEventListener("mousedown", keepTarget);
    pill.addEventListener("touchstart", keepTarget, { passive: false });
    pill.addEventListener("pointerdown", keepTarget);
    const triggerFromPill = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!focusedOtInputTarget) return;
      const snap = focusedOtInputTarget;
      if (snap.openDayList || !snap.field) {
        openOtNotesListModal(snap.day);
      } else {
        openOtNoteEditor(snap.day, snap.field, snap.td);
      }
    };
    pill.addEventListener("click", triggerFromPill);
    pill.addEventListener("touchend", triggerFromPill, { passive: false });
  }

  // Nút & thanh ghi chú cố định cho điện thoại
  const mobileBar = document.getElementById("otNoteMobileBar");
  const btnMobileOpen = document.getElementById("btnOtNoteMobileOpen");
  const btnMobileDismiss = document.getElementById("btnOtNoteMobileDismiss");
  if (btnMobileOpen) {
    const openFromBar = (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(otNoteHidePillTimer);
      if (focusedOtInputTarget) {
        const snap = focusedOtInputTarget;
        if (snap.openDayList || !snap.field) {
          openOtNotesListModal(snap.day);
        } else {
          openOtNoteEditor(snap.day, snap.field, snap.td);
        }
      }
    };
    btnMobileOpen.addEventListener("pointerdown", (e) => { e.preventDefault(); clearTimeout(otNoteHidePillTimer); });
    btnMobileOpen.addEventListener("click", openFromBar);
  }
  if (btnMobileDismiss) {
    btnMobileDismiss.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideOtNoteFocusPill();
    });
  }
  if (mobileBar && window.visualViewport) {
    window.visualViewport.addEventListener("resize", positionMobileOtNoteBar);
    window.visualViewport.addEventListener("scroll", positionMobileOtNoteBar);
  }

  // Nút & modal xem danh sách toàn bộ ghi chú OT trong tháng
  const btnOpenList = document.getElementById("btnOpenOtNotesList");
  const modalList = document.getElementById("modalOtNotesList");
  const btnCloseList = document.getElementById("btnCloseOtNotesList");
  const btnCloseListFooter = document.getElementById("btnCloseOtNotesListFooter");
  const formQuick = document.getElementById("formQuickAddOtNote");
  const quickDay = document.getElementById("otNoteQuickDay");
  const quickField = document.getElementById("otNoteQuickField");
  const quickText = document.getElementById("otNoteQuickText");
  const listContainer = document.getElementById("otNotesListContainer");

  if (btnOpenList) btnOpenList.addEventListener("click", () => openOtNotesListModal());
  if (btnCloseList) btnCloseList.addEventListener("click", closeOtNotesListModal);
  if (btnCloseListFooter) btnCloseListFooter.addEventListener("click", closeOtNotesListModal);
  if (modalList) {
    modalList.addEventListener("click", (e) => {
      if (e.target === modalList) closeOtNotesListModal();
    });
  }
  const syncQuickPreview = () => {
    if (quickDay && quickField && quickText) {
      quickText.value = getOtCellNote(quickDay.value, quickField.value);
    }
  };
  if (quickDay) quickDay.addEventListener("change", syncQuickPreview);
  if (quickField) quickField.addEventListener("change", syncQuickPreview);
  if (formQuick) {
    formQuick.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!quickDay || !quickField || !quickText) return;
      const d = quickDay.value;
      const f = quickField.value;
      const txt = quickText.value.trim();
      setOtCellNote(d, f, txt);
      renderOtNotesListModal();
      showToast(txt ? `Đã lưu ghi chú ngày ${d}/${currentMonth} (${OT_NOTE_LABELS[f] || f}).` : "Đã xóa ghi chú ô tăng ca.");
    });
  }
  if (listContainer) {
    listContainer.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-otlist-edit]");
      if (editBtn) {
        const [d, f] = editBtn.getAttribute("data-otlist-edit").split("|");
        if (quickDay) quickDay.value = d;
        if (quickField) quickField.value = f;
        if (quickText) {
          quickText.value = getOtCellNote(d, f);
          quickText.focus();
          quickText.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }
      const delBtn = e.target.closest("[data-otlist-del]");
      if (delBtn) {
        const [d, f] = delBtn.getAttribute("data-otlist-del").split("|");
        setOtCellNote(d, f, "");
        renderOtNotesListModal();
        showToast(`Đã xóa ghi chú ngày ${d}/${currentMonth}.`);
      }
    });
  }

  const commitSaveNote = () => {
    if (!activeOtNoteTarget) return;
    const val = ta ? ta.value.trim() : "";
    const { day, field } = activeOtNoteTarget;
    setOtCellNote(day, field, val);
    closeOtNoteEditor();
    showToast(val ? `Đã lưu ghi chú ngày ${day}/${currentMonth} (${OT_NOTE_LABELS[field] || field}).` : "Đã xóa ghi chú ô tăng ca.");
  };

  if (btnSave) btnSave.addEventListener("click", commitSaveNote);
  if (btnDel) {
    btnDel.addEventListener("click", () => {
      if (!activeOtNoteTarget) return;
      const { day, field } = activeOtNoteTarget;
      setOtCellNote(day, field, "");
      closeOtNoteEditor();
      showToast("Đã xóa ghi chú ô tăng ca.");
    });
  }
  if (btnCancel) btnCancel.addEventListener("click", closeOtNoteEditor);
  if (btnClose) btnClose.addEventListener("click", closeOtNoteEditor);
  if (backdrop) backdrop.addEventListener("click", closeOtNoteEditor);

  if (ta) {
    ta.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        commitSaveNote();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeOtNoteEditor();
      }
    });
  }

  // Chỉ ẩn tooltip rê chuột khi cuộn; TUYỆT ĐỐI KHÔNG ẩn #otNoteFocusPill (vì nó bám dính ngay trên đầu ô trong wrapper bảng!)
  window.addEventListener("scroll", hideOtNoteTooltip, { passive: true });
  window.addEventListener("resize", hideOtNoteTooltip);
  const tableScrollWrap = document.getElementById("attendanceTableScrollWrap") || document.getElementById("tableAttendanceUnified")?.parentElement;
  if (tableScrollWrap) {
    tableScrollWrap.addEventListener("scroll", hideOtNoteTooltip, { passive: true });
  }
  updateOtNotesCountBadge();
}

function attachTableInputs() {
  document.querySelectorAll("#tbodyAttendanceUnified input").forEach(input => {
    input.addEventListener("input", (e) => {
      const day = e.target.getAttribute("data-day");
      const field = e.target.getAttribute("data-field");
      let val = e.target.value;

      // Tự động viết hoa nếu gõ các mã nghỉ: P, L, NB, N, KL, TD
      const upper = val.trim().toUpperCase();
      if (LEAVE_CODES.includes(upper)) {
        val = upper;
        e.target.value = upper;
      }

      if (monthlyStore[currentMonth] && monthlyStore[currentMonth][day]) {
        monthlyStore[currentMonth][day][field] = val;
        // Nếu gõ mã nghỉ vào actual hoặc std thì cập nhật shift tương ứng
        if ((field === "actual" || field === "std") && LEAVE_CODES.includes(upper)) {
          monthlyStore[currentMonth][day].shift = upper;
          const tr = e.target.closest("tr");
          if (tr) {
            const selectEl = tr.querySelector("select");
            if (selectEl) selectEl.value = upper;
          }
        }
      }

      if (field === "actual") {
        const parsed = parseLeaveAndHours(val);
        const leaveCode = parsed.code || (LEAVE_CODES.includes(upper) ? upper : null);
        e.target.className = `table-input font-bold ${leaveCode ? getLeaveBadgeClass(leaveCode, val) : ""}`;
      }

      if (!monthlyConfigStore[currentMonth]) {
        monthlyConfigStore[currentMonth] = getDefaultSalaryConfig(currentMonth);
      }
      monthlyConfigStore[currentMonth].isManualNight = false; // Khi sửa giờ thì tự động tính lại tiền trợ cấp & ăn đêm
      recalculateMonth();
      renderAnnualLeaveTable();
      renderYearSummary();
      triggerAutoSave();
    });
  });
}

// Kiểm tra tháng có dữ liệu chấm công thực tế hay không
function hasMonthAttendanceData(mData) {
  if (!mData || typeof mData !== "object") return false;
  for (const day in mData) {
    const d = mData[day];
    if (!d) continue;
    if (d.actual !== undefined && d.actual !== null && d.actual.toString().trim() !== "") {
      const parsed = parseLeaveAndHours(d.actual);
      if (parsed.hours > 0 || parsed.code) return true;
    }
    if (parseVal(d.ot130) > 0 || parseVal(d.ot150) > 0 || parseVal(d.ot200) > 0 ||
        parseVal(d.ot210) > 0 || parseVal(d.ot270) > 0 || parseVal(d.ot300) > 0 || parseVal(d.ot390) > 0) {
      return true;
    }
    if (d.shift && !["off", ""].includes(d.shift)) {
      if (d.shift === "day" || d.shift === "night") {
        if (d.actual !== "") return true;
      } else {
        return true;
      }
    }
  }
  return false;
}

// ========================================================
// TÍNH LƯƠNG TỰ ĐỘNG CHUẨN XÁC:
// LƯƠNG THỜI GIAN = ĐƠN GIÁ 1 GIỜ x SỐ GIỜ LÀM (100%)
// TIỀN OT = ĐƠN GIÁ 1 GIỜ x SỐ GIỜ OT x % OT
// ========================================================
function calculateSalaryForMonth(monthNum, targetYear = currentYear) {
  const totalDays = getDaysInMonth(targetYear, monthNum);
  let mData;
  let cfg;

  if (targetYear === currentYear) {
    mData = monthlyStore[monthNum] || {};
    if (monthNum === currentMonth) {
      saveCurrentMonthInputsToConfigStore();
      cfg = monthlyConfigStore[currentMonth] || getDefaultSalaryConfig(currentMonth);
    } else {
      cfg = monthlyConfigStore[monthNum] || getDefaultSalaryConfig(monthNum);
    }
  } else {
    mData = getMonthDataForYear(targetYear, monthNum) || {};
    cfg = getMonthConfigForYear(targetYear, monthNum);
  }


  // 1. Lương cơ bản & các phụ cấp lương của riêng tháng này
  const baseSalary = (cfg.baseSalary !== undefined && cfg.baseSalary !== null) ? cfg.baseSalary : 6300000;
  const posAllowance = (cfg.positionAllowance !== undefined && cfg.positionAllowance !== null) ? cfg.positionAllowance : 2450000;
  const senAllowance = (cfg.seniorityAllowance !== undefined && cfg.seniorityAllowance !== null) ? cfg.seniorityAllowance : 100000;
  const kpiCoeff = (cfg.kpiCoeff !== undefined && cfg.kpiCoeff !== null) ? cfg.kpiCoeff : 1.0;

  // 2. Công chuẩn, Giờ tiêu chuẩn và Đơn giá 1 giờ
  const stdDays = getStandardWorkDays(targetYear, monthNum);
  const stdHours = stdDays * 8;
  const insSalary = baseSalary + posAllowance + senAllowance;
  
  // ĐƠN GIÁ 1 GIỜ = Lương đóng BH / Số giờ tiêu chuẩn
  const exactHourlyRate = stdHours > 0 ? (insSalary / stdHours) : 0;
  const hourlyRate = Math.round(exactHourlyRate);

  // NẾU THÁNG NÀY HOÀN TOÀN CHƯA CÓ CHẤM CÔNG (Tháng tương lai hoặc năm mới chưa làm):
  // KHÔNG TỰ TÍNH TIỀN LƯƠNG, PHỤ CẤP VÀ THƯỞNG ẢO
  const hasData = hasMonthAttendanceData(mData);
  if (!hasData) {
    return {
      hasData: false,
      month: monthNum,
      year: targetYear,
      baseSalary,
      posAllowance,
      senAllowance,
      kpiCoeff,
      stdDays,
      stdHours,
      hourlyRate,
      insSalary,
      totStd: 0,
      totActual: 0,
      tot130: 0, tot150: 0, tot200: 0, tot210: 0, tot270: 0, tot300: 0, tot390: 0,
      totalOTHours: 0,
      amountDay: 0,
      totalOTAmount: 0,
      rate130: 0, amount130: 0,
      rate150: 0, amount150: 0,
      rate200: 0, amount200: 0,
      rate210: 0, amount210: 0,
      rate270: 0, amount270: 0,
      rate300: 0, amount300: 0,
      rate390: 0, amount390: 0,
      nightShifts: 0,
      nightSubsidy: 0,
      mealNight: 0,
      totalAllowance: 0,
      bonusAtt: 0,
      amountKPI: 0,
      stdTotalBonus: 0,
      totalBonus: 0,
      grossIncome: 0,
      deductBHXH: 0,
      deductBHYT: 0,
      deductBHTN: 0,
      deductKPCĐ: 0,
      deductTNCN: 0,
      taxableIncome: 0,
      isTaxExempt: true,
      totalDeductions: 0,
      netSalary: 0,
      workedDays: 0,
      countP: 0, countL: 0, countNB: 0, countN: 0, countKL: 0, countTD: 0, countLWork: 0,
      isFullAttendance: false
    };
  }

  let totStd = 0, totActual = 0, tot130 = 0, tot150 = 0, tot200 = 0, tot210 = 0, tot270 = 0, tot300 = 0, tot390 = 0;
  let nightShifts = 0;
  let workedDays = 0;
  let countP = 0, countL = 0, countNB = 0, countN = 0, countKL = 0, countTD = 0;
  let countLWork = 0;

  for (let day = 1; day <= totalDays; day++) {
    const d = mData[day] || {};
    const isSundayDay = (new Date(targetYear, monthNum - 1, day).getDay() === 0);
    const parsedAct = parseLeaveAndHours(d.actual);
    const parsedStd = parseLeaveAndHours(d.std);
    const shiftUpper = (d.shift || "").toString().trim().toUpperCase();
    const ot130 = parseVal(d.ot130);
    const ot300 = parseVal(d.ot300);
    const ot390 = parseVal(d.ot390);
    const hasHolidayOT = (ot300 > 0 || ot390 > 0);
    const isHolidayWorkShift = (shiftUpper === "LDAY" || shiftUpper === "LNIGHT");
    const parsedShift = isHolidayWorkShift
      ? { code: null, hours: 0, workedHours: 0, leaveHours: 0, dayFraction: 0 }
      : parseLeaveAndHours(shiftUpper);

    // Xác định mã nghỉ và số giờ tính
    let actHours = parsedAct.hours;
    let dayFraction = parsedAct.dayFraction;
    const leaveCode = parsedAct.code || parsedStd.code || parsedShift.code;

    if (!parsedAct.code && parsedShift.code) {
      actHours = parsedShift.hours;
      dayFraction = parsedShift.dayFraction;
    }

    // Quy tắc ngày Lễ:
    // - Nghỉ Lễ (L, không có OT 300%/390%): hưởng 100% (8h) + tính đủ ngày công
    // - Đi làm Lễ (LDAY/LNIGHT, hoặc ngày L có nhập OT 300%/390%): KHÔNG hưởng 100% nữa, chỉ tính 300%/390% + vẫn tính đủ 1 ngày công
    const isHolidayWorkDay = isHolidayWorkShift || (hasHolidayOT && leaveCode === "L");
    if (isHolidayWorkDay) {
      actHours = 0;
      dayFraction = 1;
    } else if (hasHolidayOT && dayFraction === 0 && !isSundayDay) {
      dayFraction = 1;
    }

    // Đếm số ngày nghỉ (cả ngày = 1, nửa ngày = 0.5)
    const isHalfDay = parsedAct.isHalf || parsedAct.isCombo || parsedShift.isHalf || parsedShift.isCombo;
    const leaveWeight = isHalfDay ? 0.5 : 1;

    if (isHolidayWorkDay) countLWork += 1;
    else if (leaveCode === "P") countP += leaveWeight;
    else if (leaveCode === "L") countL += leaveWeight;
    else if (leaveCode === "NB") countNB += leaveWeight;
    else if (leaveCode === "N") countN += leaveWeight;
    else if (leaveCode === "KL") countKL += leaveWeight;
    else if (leaveCode === "TD") countTD += leaveWeight;

    totStd += parseVal(d.std) || 8;
    totActual += actHours;
    tot130 += ot130;
    tot150 += parseVal(d.ot150);
    tot200 += parseVal(d.ot200);
    tot210 += parseVal(d.ot210);
    tot270 += parseVal(d.ot270);
    tot300 += ot300;
    tot390 += ot390;

    if (d.shift === "night" || d.shift === "LNIGHT" || ot130 > 0) nightShifts++;

    // TÍNH NGÀY CÔNG (workedDays):
    // - Đi làm Lễ (LDAY/LNIGHT, hoặc L có OT 300%/390%): luôn đủ 1 ngày công
    // - Nghỉ Lễ / Phép có lương (L, P, NB, N): đủ 1 ngày công (nửa ngày = 0.5)
    // - Ca đêm (actual 2h + ot130 6h = 8h): phải cộng đủ cả actual lẫn ot130 (trước đây chỉ tính 2/8 = 0.25!)
    if (isHolidayWorkDay) {
      workedDays += 1;
    } else if (ot130 > 0) {
      const baseHoursThisDay = actHours + ot130;
      workedDays += (dayFraction > 0)
        ? Math.max(dayFraction, Math.min(1, baseHoursThisDay / 8))
        : (baseHoursThisDay >= 8 ? 1 : Math.max(0, Math.min(1, baseHoursThisDay / 8)) || 1);
    } else if (dayFraction > 0) {
      workedDays += dayFraction;
    }
  }

  // Làm tròn workedDays đến 1 chữ số thập phân (VD: 25.5 ngày công)
  workedDays = Math.round(workedDays * 10) / 10;

  // Tổng giờ công chuẩn thực tế (bao gồm cả giờ làm thực tế, nghỉ có lương và giờ ca đêm 130%)
  const totalBaseWorkedHours = totActual + tot130;


  // 3. I. LƯƠNG LÀM VIỆC THỜI GIAN (100%)
  // Công thức: Đơn giá 1 giờ x Số giờ làm thực tế
  const amountDay = Math.round(exactHourlyRate * totActual);

  // 4. II. TIỀN LÀM THÊM GIỜ & CA ĐÊM (OT)
  // CÔNG THỨC: TIỀN OT = ĐƠN GIÁ 1 GIỜ x SỐ GIỜ OT x % OT
  // Đơn giá từng mức OT:
  const rate130 = Math.round(exactHourlyRate * 1.30); // 130%
  const rate150 = Math.round(exactHourlyRate * 1.50); // 150%
  const rate200 = Math.round(exactHourlyRate * 2.00); // 200%
  const rate210 = Math.round(exactHourlyRate * 2.10); // 210%
  const rate270 = Math.round(exactHourlyRate * 2.70); // 270%
  const rate300 = Math.round(exactHourlyRate * 3.00); // 300%
  const rate390 = Math.round(exactHourlyRate * 3.90); // 390%

  // Thành tiền từng mức OT (tính theo exactHourlyRate * % OT * số giờ để chuẩn xác từng đồng)
  const amount130 = Math.round(exactHourlyRate * 1.30 * tot130);
  const amount150 = Math.round(exactHourlyRate * 1.50 * tot150);
  const amount200 = Math.round(exactHourlyRate * 2.00 * tot200);
  const amount210 = Math.round(exactHourlyRate * 2.10 * tot210);
  const amount270 = Math.round(exactHourlyRate * 2.70 * tot270);
  const amount300 = Math.round(exactHourlyRate * 3.00 * tot300);
  const amount390 = Math.round(exactHourlyRate * 3.90 * tot390);

  const totalOTHours = tot130 + tot150 + tot200 + tot210 + tot270 + tot300 + tot390;
  const totalOTAmount = amount130 + amount150 + amount200 + amount210 + amount270 + amount300 + amount390;

  // 5. III. CÁC KHOẢN TRỢ CẤP (Theo hồ sơ lương của riêng tháng này)
  const gas = (cfg.allowanceGas !== undefined && cfg.allowanceGas !== null) ? cfg.allowanceGas : 500000;
  const house = (cfg.allowanceHouse !== undefined && cfg.allowanceHouse !== null) ? cfg.allowanceHouse : 500000;
  const child = cfg.allowanceChild || 0;
  const safety = cfg.allowanceSafety || 0;
  // Tự động tính trợ cấp ca đêm và ăn ca đêm theo số ca đêm thực tế trong bảng:
  // Công thức chuẩn: 30.000đ/đêm và 25.000đ/đêm
  const autoNightSubsidy = nightShifts * 30000;
  const autoMealNight = nightShifts * 25000;

  // Nếu số ca đêm thay đổi hoặc giá trị cũ bị kẹt, tự động mở khóa tính theo công thức chuẩn:
  if (cfg.lastNightShifts !== undefined && cfg.lastNightShifts !== nightShifts) {
    cfg.isManualNight = false;
  }
  if ((cfg.allowanceNight === 780000 && nightShifts !== 26) || (cfg.allowanceMealNight === 650000 && nightShifts !== 26)) {
    cfg.isManualNight = false;
  }
  cfg.lastNightShifts = nightShifts;

  const nightSubsidy = (cfg.isManualNight && cfg.allowanceNight !== undefined && cfg.allowanceNight !== null)
    ? cfg.allowanceNight
    : autoNightSubsidy;
  const mealNight = (cfg.isManualNight && cfg.allowanceMealNight !== undefined && cfg.allowanceMealNight !== null)
    ? cfg.allowanceMealNight
    : autoMealNight;
  const period = cfg.allowancePeriod || 0;
  const other = cfg.allowanceOther || 0;
  const totalAllowance = gas + house + child + safety + nightSubsidy + mealNight + period + other;

  // 6. IV. CÁC KHOẢN THƯỞNG
  // Đi làm đủ công, nghỉ có lương (P, L, NB, N), HOẶC đi làm Lễ (300%/390% dù không nhận 100%) đều tính đủ chuyên cần.
  // Riêng nghỉ tự do (TD - 旷工) mất 100% tiền thưởng chuyên cần.
  const attendanceHoursForBonus = totalBaseWorkedHours + (countLWork * 8);
  const isFullAttendance = (countTD === 0) && ((workedDays >= stdDays) || (attendanceHoursForBonus >= stdHours));
  const baseBonusAtt = (cfg.bonusAttendance !== undefined && cfg.bonusAttendance !== null) ? cfg.bonusAttendance : 600000;
  let bonusAtt = 0;
  if (countTD > 0) {
    bonusAtt = 0; // Nghỉ tự do (vô phép) -> MẤT CHUYÊN CẦN
  } else if (isFullAttendance) {
    bonusAtt = baseBonusAtt;
  } else if (workedDays > 0) {
    bonusAtt = (workedDays >= stdDays - 2) ? Math.round(baseBonusAtt * (workedDays / stdDays)) : 0;
  }

  const bonusFullAttendance = (cfg.bonusFullAttendance !== undefined && cfg.bonusFullAttendance !== null) ? Number(cfg.bonusFullAttendance) : 0;
  const bonusEfficiency = (cfg.bonusEfficiency !== undefined && cfg.bonusEfficiency !== null) ? Number(cfg.bonusEfficiency) : 0;
  const bonusQualityStar = (cfg.bonusQualityStar !== undefined && cfg.bonusQualityStar !== null) ? Number(cfg.bonusQualityStar) : 0;
  const bonusPerformance = (cfg.bonusPerformance !== undefined && cfg.bonusPerformance !== null) ? Number(cfg.bonusPerformance) : 0;
  const bonusRecruitment = (cfg.bonusRecruitment !== undefined && cfg.bonusRecruitment !== null) ? Number(cfg.bonusRecruitment) : 0;

  const baseKPI = (cfg.bonusKPI !== undefined && cfg.bonusKPI !== null) ? cfg.bonusKPI : 3050000;
  const amountKPI = Math.round(baseKPI * kpiCoeff);
  const stdTotalBonus = baseBonusAtt + bonusFullAttendance + bonusEfficiency + bonusQualityStar + bonusPerformance + baseKPI + bonusRecruitment;
  const totalBonus = bonusAtt + bonusFullAttendance + bonusEfficiency + bonusQualityStar + bonusPerformance + amountKPI + bonusRecruitment;

  // 7. V. TỔNG THU NHẬP (GROSS) = I + II + III + IV
  const grossIncome = amountDay + totalOTAmount + totalAllowance + totalBonus;

  // 8. VI. CÁC KHOẢN GIẢM TRỪ (Bảo hiểm & Thuế)
  const deductBHXH = Math.round(insSalary * 0.08);
  const deductBHYT = Math.round(insSalary * 0.015);
  const deductBHTN = Math.round(insSalary * 0.01);
  const deductKPCĐ = Math.round(insSalary * 0.005);

  // Thuế thu nhập cá nhân (TNCN)
  const isTaxExempt = (cfg.isTaxExempt == 1);
  let deductTNCN = 0;
  let taxableIncome = 0;

  if (!isTaxExempt) {
    // Phần tiền lương làm thêm giờ cao hơn mức bình thường được miễn thuế TNCN:
    // (0.3 ở OT 130%, 0.5 ở OT 150%, 1.0 ở OT 200%, 1.1 ở OT 210%, 1.7 ở OT 270%, 2.0 ở OT 300%, 2.9 ở OT 390%)
    const otTaxExempt = Math.round(
      (exactHourlyRate * 0.3 * tot130) +
      (exactHourlyRate * 0.5 * tot150) +
      (exactHourlyRate * 1.0 * tot200) +
      (exactHourlyRate * 1.1 * tot210) +
      (exactHourlyRate * 1.7 * tot270) +
      (exactHourlyRate * 2.0 * tot300) +
      (exactHourlyRate * 2.9 * tot390)
    );
    taxableIncome = Math.max(0, grossIncome - otTaxExempt - mealNight - 11000000 - (deductBHXH + deductBHYT + deductBHTN));
    if (taxableIncome > 0) {
      if (taxableIncome <= 5000000) deductTNCN = Math.round(taxableIncome * 0.05);
      else deductTNCN = Math.round(5000000 * 0.05 + (taxableIncome - 5000000) * 0.1);
    }
  }

  const totalDeductions = deductBHXH + deductBHYT + deductBHTN + deductKPCĐ + deductTNCN;
  
  // 9. VII. THỰC LĨNH / THỰC NHẬN = TỔNG THU NHẬP - TỔNG GIẢM TRỪ
  const netSalary = grossIncome - totalDeductions;

  return {
    hasData: true,
    month: monthNum,
    year: targetYear,
    baseSalary, posAllowance, senAllowance, kpiCoeff,
    stdDays, stdHours, exactHourlyRate, hourlyRate, insSalary, nightShifts,
    workedDays, totalBaseWorkedHours, isFullAttendance, bonusAtt,
    countP, countL, countNB, countN, countKL, countTD, countLWork,
    totStd, totActual, tot130, tot150, tot200, tot210, tot270, tot300, tot390,
    amountDay,
    rate130, rate150, rate200, rate210, rate270, rate300, rate390,
    amount130, amount150, amount200, amount210, amount270, amount300, amount390,
    totalOTHours, totalOTAmount,
    gas, house, child, safety, nightSubsidy, mealNight, period, other, totalAllowance,
    baseBonusAtt, bonusAtt, bonusFullAttendance, bonusEfficiency, bonusQualityStar, bonusPerformance, baseKPI, amountKPI, bonusRecruitment, stdTotalBonus, totalBonus,
    grossIncome,
    deductBHXH, deductBHYT, deductBHTN, deductKPCĐ, deductTNCN, taxableIncome, isTaxExempt, totalDeductions,
    netSalary
  };
}

// Tính tổng số giờ tăng ca (150%–390%) và ca đêm (130%) tính đến ngày hiện tại
function calculateOtToToday(mData, targetYear, targetMonth, refDate = new Date()) {
  const safeData = (mData && typeof mData === "object") ? mData : {};
  const totalDays = getDaysInMonth(targetYear, targetMonth);
  const todayY = refDate.getFullYear();
  const todayM = refDate.getMonth() + 1;
  const todayD = refDate.getDate();

  let status = "past"; // 'past' | 'current' | 'future'
  let cutoffDay = totalDays;
  if (targetYear > todayY || (targetYear === todayY && targetMonth > todayM)) {
    status = "future";
    cutoffDay = 0;
  } else if (targetYear === todayY && targetMonth === todayM) {
    status = "current";
    cutoffDay = Math.min(todayD, totalDays);
  }

  const buckets = { ot130: 0, ot150: 0, ot200: 0, ot210: 0, ot270: 0, ot300: 0, ot390: 0 };
  let otExtraToToday = 0;
  let ot130ToToday = 0;
  let otExtraFullMonth = 0;
  let ot130FullMonth = 0;

  for (let day = 1; day <= totalDays; day++) {
    const d = safeData[day] || {};
    const v130 = parseVal(d.ot130);
    const v150 = parseVal(d.ot150);
    const v200 = parseVal(d.ot200);
    const v210 = parseVal(d.ot210);
    const v270 = parseVal(d.ot270);
    const v300 = parseVal(d.ot300);
    const v390 = parseVal(d.ot390);
    const dayExtra = v150 + v200 + v210 + v270 + v300 + v390;

    otExtraFullMonth += dayExtra;
    ot130FullMonth += v130;

    if (day <= cutoffDay) {
      otExtraToToday += dayExtra;
      ot130ToToday += v130;
      buckets.ot130 += v130;
      buckets.ot150 += v150;
      buckets.ot200 += v200;
      buckets.ot210 += v210;
      buckets.ot270 += v270;
      buckets.ot300 += v300;
      buckets.ot390 += v390;
    }
  }

  const round2 = (n) => Math.round(n * 100) / 100;
  Object.keys(buckets).forEach(k => { buckets[k] = round2(buckets[k]); });

  return {
    status,
    cutoffDay,
    todayD,
    todayM,
    todayY,
    otExtraToToday: round2(otExtraToToday),
    ot130ToToday: round2(ot130ToToday),
    otExtraFullMonth: round2(otExtraFullMonth),
    ot130FullMonth: round2(ot130FullMonth),
    buckets
  };
}

function updateOtToTodayUI(targetYear = currentYear, targetMonth = currentMonth) {
  const box = document.getElementById("otToTodayBox");
  const labelEl = document.getElementById("otToTodayLabel");
  const valEl = document.getElementById("otToTodayValue");
  const subEl = document.getElementById("otToTodaySub");
  const fullItem = document.getElementById("otToTodayFullItem");
  const fullLabel = document.getElementById("otToTodayFullLabel");
  const fullVal = document.getElementById("otToTodayFullValue");
  const n130Item = document.getElementById("otToToday130Item");
  const n130Val = document.getElementById("otToToday130Value");
  const breakdownEl = document.getElementById("otToTodayBreakdown");
  if (!box || !labelEl || !valEl || !subEl) return;

  const mData = (targetYear === currentYear)
    ? (monthlyStore[targetMonth] || {})
    : (getMonthDataForYear(targetYear, targetMonth) || {});
  const info = calculateOtToToday(mData, targetYear, targetMonth, new Date());

  const setLabelText = (text) => {
    labelEl.innerHTML = `<i class="fa-regular fa-clock text-[#1D4ED8] text-[10px]"></i><span>${text}</span>`;
  };

  let showFull = false;
  let fullTitle = "Cả tháng";
  let night130Hours = 0;
  let subHint = "";

  if (info.status === "current") {
    setLabelText(`OT đến hôm nay (${info.todayD}/${info.todayM})`);
    valEl.textContent = `${formatHours(info.otExtraToToday)} h`;
    night130Hours = info.ot130ToToday;
    if (info.otExtraFullMonth > info.otExtraToToday) {
      showFull = true;
      fullTitle = `Cả tháng ${targetMonth}`;
    }
    subHint = `Tính ngày 1–${info.cutoffDay}/${targetMonth}`;
  } else if (info.status === "past") {
    setLabelText(`Tổng OT T${targetMonth}/${targetYear}`);
    valEl.textContent = `${formatHours(info.otExtraFullMonth)} h`;
    night130Hours = info.ot130FullMonth;
    subHint = `Trọn tháng (${info.cutoffDay} ngày)`;
  } else {
    setLabelText(`OT đến hôm nay`);
    valEl.textContent = `0 h`;
    if (info.otExtraFullMonth > 0) {
      showFull = true;
      fullTitle = `Dự kiến T${targetMonth}`;
      subHint = "Tháng chưa đến";
    } else {
      subHint = "Tháng chưa đến";
    }
  }

  if (fullItem && fullLabel && fullVal) {
    if (showFull) {
      fullLabel.textContent = fullTitle;
      fullVal.textContent = `${formatHours(info.otExtraFullMonth)} h`;
      fullItem.classList.remove("hidden");
    } else {
      fullItem.classList.add("hidden");
    }
  }

  if (n130Item && n130Val) {
    if (night130Hours > 0) {
      n130Val.textContent = `${formatHours(night130Hours)} h`;
      n130Item.classList.remove("hidden");
    } else {
      n130Item.classList.add("hidden");
    }
  }

  if (subHint) {
    subEl.textContent = subHint;
    subEl.classList.remove("hidden");
  } else {
    subEl.textContent = "";
    subEl.classList.add("hidden");
  }

  const b = info.buckets;
  const chipList = [
    ["150%", b.ot150],
    ["200%", b.ot200],
    ["210%", b.ot210],
    ["270%", b.ot270],
    ["300%", b.ot300],
    ["390%", b.ot390],
  ].filter(([, v]) => v > 0);

  if (breakdownEl) {
    if (chipList.length > 0) {
      breakdownEl.innerHTML = chipList
        .map(([lbl, v]) => `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#E2E8F0] text-[10px] sm:text-[11px] text-[#475569] num-font"><span class="font-medium text-[#64748B]">${lbl}</span><strong class="text-[#0F172A]">${formatHours(v)}h</strong></span>`)
        .join("");
      breakdownEl.classList.remove("hidden");
    } else {
      breakdownEl.innerHTML = "";
      breakdownEl.classList.add("hidden");
    }
  }

  const detailParts = chipList.map(([lbl, v]) => `${lbl}: ${formatHours(v)}h`);
  if (b.ot130 > 0) detailParts.push(`Ca đêm 130%: ${formatHours(b.ot130)}h`);
  box.title = detailParts.length > 0
    ? `Chi tiết đến ngày ${info.cutoffDay}/${targetMonth}: ${detailParts.join(" · ")}`
    : `Chưa có giờ tăng ca tính đến ngày ${info.cutoffDay}/${targetMonth}`;
}

// Recalculate Current Month UI
function recalculateMonth(nightShiftsCount) {
  const calc = calculateSalaryForMonth(currentMonth);
  updateOtToTodayUI(currentYear, currentMonth);
  if (typeof updateOtNotesCountBadge === "function") updateOtNotesCountBadge();

  // Update Attendance footer row
  document.getElementById("totStdUnified").innerText = calc.totStd;
  document.getElementById("totActualUnified").innerText = formatHours(calc.totActual);
  document.getElementById("tot130Unified").innerText = formatHours(calc.tot130);
  document.getElementById("tot150Unified").innerText = formatHours(calc.tot150);
  document.getElementById("tot200Unified").innerText = formatHours(calc.tot200);
  document.getElementById("tot210Unified").innerText = formatHours(calc.tot210);
  document.getElementById("tot270Unified").innerText = formatHours(calc.tot270);
  document.getElementById("tot300Unified").innerText = formatHours(calc.tot300);
  document.getElementById("tot390Unified").innerText = formatHours(calc.tot390);

  // Update Standard & Salary Headers
  document.getElementById("stdWorkDays").innerText = calc.stdDays;
  document.getElementById("stdWorkHours").innerText = calc.stdHours;
  document.getElementById("hourlyRate").innerText = formatMoney(calc.hourlyRate);
  document.getElementById("insuranceSalary").innerText = formatMoney(calc.insSalary);
  document.querySelectorAll(".baseInsLabel").forEach(el => el.innerText = formatMoney(calc.insSalary));

  // Part I: Day shift wages (100%)
  document.getElementById("unitRateDay").innerText = formatMoney(calc.hourlyRate);
  document.getElementById("hoursDay").innerText = formatHours(calc.totActual);
  document.getElementById("amountDay").innerText = formatMoney(calc.amountDay);

  // Part II: OT Calculations (Đơn giá 1 giờ x Số giờ x % OT)
  document.getElementById("totalOTHours").innerText = formatHours(calc.totalOTHours);
  document.getElementById("totalOTAmount").innerText = formatMoney(calc.totalOTAmount);

  // OT 130%
  document.getElementById("rateOT130").innerText = formatMoney(calc.rate130);
  document.getElementById("hoursOT130").innerText = formatHours(calc.tot130);
  document.getElementById("amountOT130").innerText = formatMoney(calc.amount130);

  // OT 150%
  document.getElementById("rateOT150").innerText = formatMoney(calc.rate150);
  document.getElementById("hoursOT150").innerText = formatHours(calc.tot150);
  document.getElementById("amountOT150").innerText = formatMoney(calc.amount150);

  // OT 200%
  document.getElementById("rateOT200").innerText = formatMoney(calc.rate200);
  document.getElementById("hoursOT200").innerText = formatHours(calc.tot200);
  document.getElementById("amountOT200").innerText = formatMoney(calc.amount200);

  // OT 210%
  document.getElementById("rateOT210").innerText = formatMoney(calc.rate210);
  document.getElementById("hoursOT210").innerText = formatHours(calc.tot210);
  document.getElementById("amountOT210").innerText = formatMoney(calc.amount210);

  // OT 270%
  document.getElementById("rateOT270").innerText = formatMoney(calc.rate270);
  document.getElementById("hoursOT270").innerText = formatHours(calc.tot270);
  document.getElementById("amountOT270").innerText = formatMoney(calc.amount270);

  // OT 300%
  document.getElementById("rateOT300").innerText = formatMoney(calc.rate300);
  document.getElementById("hoursOT300").innerText = formatHours(calc.tot300);
  document.getElementById("amountOT300").innerText = formatMoney(calc.amount300);

  // OT 390%
  document.getElementById("rateOT390").innerText = formatMoney(calc.rate390);
  document.getElementById("hoursOT390").innerText = formatHours(calc.tot390);
  document.getElementById("amountOT390").innerText = formatMoney(calc.amount390);

  // Update Night Shift Subsidy auto hints and inputs
  const nShifts = (nightShiftsCount !== undefined) ? nightShiftsCount : calc.nightShifts;
  document.getElementById("labelNightSubsidy").innerText = `30k x ${nShifts} đêm`;
  document.getElementById("labelMealSubsidy").innerText = `25k x ${nShifts} đêm`;

  const inputNight = document.getElementById("allowanceNight");
  if (inputNight && document.activeElement !== inputNight) {
    inputNight.value = calc.nightSubsidy;
  }
  const inputMeal = document.getElementById("allowanceMealNight");
  if (inputMeal && document.activeElement !== inputMeal) {
    inputMeal.value = calc.mealNight;
  }

  // Cập nhật lại configStore và localStorage để đồng bộ chuẩn xác
  if (monthlyConfigStore[currentMonth]) {
    monthlyConfigStore[currentMonth].allowanceNight = calc.nightSubsidy;
    monthlyConfigStore[currentMonth].allowanceMealNight = calc.mealNight;
    monthlyConfigStore[currentMonth].lastNightShifts = calc.nightShifts;
    writeCfgStorage(currentYear, currentMonth, monthlyConfigStore[currentMonth], currentEmpId);
  }

  // Part III & IV
  document.getElementById("totalAllowance").innerText = formatMoney(calc.totalAllowance);
  document.getElementById("totalBonus").innerText = formatMoney(calc.totalBonus);
  if (document.getElementById("stdTotalBonus")) {
    document.getElementById("stdTotalBonus").innerText = formatMoney(calc.stdTotalBonus);
  }
  if (document.getElementById("amountBonusAtt")) {
    document.getElementById("amountBonusAtt").innerText = formatMoney(calc.bonusAtt);
  }
  if (document.getElementById("amountBonusFullAtt")) {
    document.getElementById("amountBonusFullAtt").innerText = formatMoney(calc.bonusFullAttendance);
  }
  if (document.getElementById("amountBonusEfficiency")) {
    document.getElementById("amountBonusEfficiency").innerText = formatMoney(calc.bonusEfficiency);
  }
  if (document.getElementById("amountBonusQualityStar")) {
    document.getElementById("amountBonusQualityStar").innerText = formatMoney(calc.bonusQualityStar);
  }
  if (document.getElementById("amountBonusPerformance")) {
    document.getElementById("amountBonusPerformance").innerText = formatMoney(calc.bonusPerformance);
  }
  if (document.getElementById("amountBonusKPI")) {
    document.getElementById("amountBonusKPI").innerText = formatMoney(calc.amountKPI);
  }
  if (document.getElementById("amountBonusRecruitment")) {
    document.getElementById("amountBonusRecruitment").innerText = formatMoney(calc.bonusRecruitment);
  }
  const kpiInputEl = document.getElementById("kpiCoeff");
  const kpiVal = (kpiInputEl && kpiInputEl.value !== "") ? parseVal(kpiInputEl.value) : 1;
  const kpiInline = document.getElementById("kpiCoeffInline");
  if (kpiInline && document.activeElement !== kpiInline) {
    kpiInline.value = kpiVal;
  }
  const kpiTop = document.getElementById("kpiCoeff");
  if (kpiTop && document.activeElement !== kpiTop) {
    kpiTop.value = kpiVal;
  }

  const formatLeaveNum = (n) => (n % 1 === 0 ? n.toString() : (Math.round(n * 10) / 10).toString().replace(".", ","));

  if (calc.countTD > 0) {
    document.getElementById("attBonusStatus").innerText = `Tự do (${formatLeaveNum(calc.countTD)} ngày) - Mất CC`;
    document.getElementById("badgeAttendanceStatus").innerText = `Mất CC`;
    document.getElementById("badgeAttendanceStatus").className = "auto-badge bg-red-50 text-[#DC2626]";
  } else if (calc.isFullAttendance) {
    let note = "Đủ công";
    const leaveNotes = [];
    if (calc.countP > 0) leaveNotes.push(`${formatLeaveNum(calc.countP)}P`);
    if (calc.countL > 0) leaveNotes.push(`${formatLeaveNum(calc.countL)}L`);
    if (calc.countLWork > 0) leaveNotes.push(`${formatLeaveNum(calc.countLWork)} Lễ đi làm`);
    if (calc.countNB > 0) leaveNotes.push(`${formatLeaveNum(calc.countNB)}NB`);
    if (calc.countN > 0) leaveNotes.push(`${formatLeaveNum(calc.countN)}N`);
    if (leaveNotes.length > 0) note += ` (${leaveNotes.join(", ")})`;
    document.getElementById("attBonusStatus").innerText = note;
    document.getElementById("badgeAttendanceStatus").innerText = "Đủ công";
    document.getElementById("badgeAttendanceStatus").className = "auto-badge bg-emerald-50 text-[#059669]";
  } else {
    let note = `Thiếu (${formatLeaveNum(calc.workedDays)}/${calc.stdDays} ngày)`;
    if (calc.countKL > 0) note += ` [${formatLeaveNum(calc.countKL)}KL]`;
    document.getElementById("attBonusStatus").innerText = note;
    document.getElementById("badgeAttendanceStatus").innerText = `Thiếu (${formatLeaveNum(calc.workedDays)}/${calc.stdDays})`;
    document.getElementById("badgeAttendanceStatus").className = "auto-badge bg-amber-50 text-[#B45309]";
  }

  // Cập nhật nhãn tổng hợp ngày nghỉ phép / lễ (có hỗ trợ nửa ngày)
  const leaveStatsEl = document.getElementById("leaveStatsBadge");
  if (leaveStatsEl) {
    const parts = [];
    if (calc.countP > 0) parts.push(`${formatLeaveNum(calc.countP)} Phép (P)`);
    if (calc.countL > 0) parts.push(`${formatLeaveNum(calc.countL)} Nghỉ Lễ (L)`);
    if (calc.countLWork > 0) parts.push(`${formatLeaveNum(calc.countLWork)} Đi làm Lễ (300%)`);
    if (calc.countNB > 0) parts.push(`${formatLeaveNum(calc.countNB)} Nghỉ bù (NB)`);
    if (calc.countN > 0) parts.push(`${formatLeaveNum(calc.countN)} Nhỡ việc (N)`);
    if (calc.countKL > 0) parts.push(`${formatLeaveNum(calc.countKL)} Không lương (KL)`);
    if (calc.countTD > 0) parts.push(`${formatLeaveNum(calc.countTD)} Tự do (TD)`);
    if (parts.length > 0) {
      leaveStatsEl.classList.remove("hidden");
      leaveStatsEl.innerText = parts.join(" · ");
    } else {
      leaveStatsEl.classList.add("hidden");
    }
  }

  // Part V: Gross
  document.getElementById("totalGrossIncome").innerText = formatMoney(calc.grossIncome);

  // Part VI: Deductions
  document.getElementById("deductBHXH").innerText = formatMoney(calc.deductBHXH);
  document.getElementById("deductBHYT").innerText = formatMoney(calc.deductBHYT);
  document.getElementById("deductBHTN").innerText = formatMoney(calc.deductBHTN);
  document.getElementById("deductKPCĐ").innerText = formatMoney(calc.deductKPCĐ);
  document.getElementById("deductTNCN").innerText = formatMoney(calc.deductTNCN);

  if (document.getElementById("taxRateLabel")) {
    document.getElementById("taxRateLabel").innerText = calc.isTaxExempt ? "0% (Miễn thuế)" : "5% (>11tr)";
  }
  if (document.getElementById("taxableAmount")) {
    document.getElementById("taxableAmount").innerText = calc.isTaxExempt ? "-" : formatMoney(calc.taxableIncome);
  }

  document.getElementById("headerDeductions").innerText = formatMoney(calc.totalDeductions);
  document.getElementById("totalDeductions").innerText = formatMoney(calc.totalDeductions);

  // Part VII: Net Salary
  document.getElementById("netSalary").innerText = formatMoney(calc.netSalary);
  const mobileBottomNet = document.getElementById("mobileBottomNet");
  if (mobileBottomNet) {
    mobileBottomNet.innerText = `${formatMoney(calc.netSalary)} đ`;
  }

  // Update Formula breakdown card
  document.getElementById("fHourly").innerText = `${formatMoney(calc.hourlyRate)} đ`;
  document.getElementById("fIns").innerText = formatMoney(calc.insSalary);
  document.getElementById("fHours").innerText = calc.stdHours;

  document.getElementById("fWorkOT").innerText = `${formatMoney(calc.amountDay + calc.totalOTAmount)} đ`;
  document.getElementById("fDayAmt").innerText = formatMoney(calc.amountDay);
  document.getElementById("fOTAmt").innerText = formatMoney(calc.totalOTAmount);

  document.getElementById("fAllowBonus").innerText = `${formatMoney(calc.totalAllowance + calc.totalBonus)} đ`;
  document.getElementById("fAllowAmt").innerText = formatMoney(calc.totalAllowance);
  document.getElementById("fBonusAmt").innerText = formatMoney(calc.totalBonus);

  document.getElementById("fNet").innerText = `${formatMoney(calc.netSalary)} đ`;
  document.getElementById("fGross").innerText = formatMoney(calc.grossIncome);
  document.getElementById("fDeduct").innerText = formatMoney(calc.totalDeductions);

  renderAnnualLeaveTable();
}

// ========================================================
// BẢNG THỐNG KÊ TỔNG TIỀN 12 THÁNG TRONG NĂM
// ========================================================
function renderYearSummary() {
  saveCurrentMonthInputsToConfigStore();
  document.getElementById("summaryYearLabel").innerText = currentYear;

  const tbody = document.getElementById("tbodyYearSummary");
  tbody.innerHTML = "";

  let yearStdDays = 0, yearActualHours = 0, yearOTHours = 0;
  let yearDayWages = 0, yearOTWages = 0, yearBonusAllow = 0;
  let yearGross = 0, yearDeductions = 0, yearNet = 0;
  let workedMonthsCount = 0;
  let visibleRowsCount = 0;

  const monthlyNets = [];

  for (let m = 1; m <= 12; m++) {
    const calc = calculateSalaryForMonth(m);
    monthlyNets.push({ month: m, net: calc.netSalary, hasData: calc.hasData });

    if (calc.hasData) {
      workedMonthsCount++;
      yearStdDays += calc.stdDays;
      yearActualHours += calc.totActual;
      yearOTHours += calc.totalOTHours;
      yearDayWages += calc.amountDay;
      yearOTWages += calc.totalOTAmount;
      yearBonusAllow += (calc.totalAllowance + calc.totalBonus);
      yearGross += calc.grossIncome;
      yearDeductions += calc.totalDeductions;
      yearNet += calc.netSalary;
    }

    const isHidden = filterOnlyWorkedMonths && !calc.hasData;
    if (!isHidden) visibleRowsCount++;

    const tr = document.createElement("tr");
    const isCur = (m === currentMonth);
    tr.className = `border-b border-[#E2E8F0] text-center transition-colors ${isCur ? "bg-blue-50/50 font-semibold" : (calc.hasData ? "bg-white hover:bg-[#F8FAFC]" : "bg-[#F8FAFC]/50 text-[#94A3B8] hover:bg-[#F8FAFC]")} ${isHidden ? "hidden" : ""}`;

    tr.innerHTML = `
      <td class="border-r border-[#E2E8F0] py-2.5 px-3 text-left font-semibold ${calc.hasData ? 'text-[#0F172A]' : 'text-[#94A3B8]'} sticky-col-left bg-inherit whitespace-nowrap">
        Tháng ${m} ${isCur ? "<span class='text-[10px] bg-blue-100 text-[#1D4ED8] px-1.5 py-0.5 rounded-full font-semibold ml-1.5'>Đang xem</span>" : ""}
      </td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right font-medium ${calc.hasData ? 'text-[#334155]' : 'text-[#94A3B8]'}">${formatMoney(calc.baseSalary)}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font ${calc.hasData ? 'text-[#475569]' : 'text-[#94A3B8]'}">${calc.stdDays} ngày</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font ${calc.hasData ? 'text-[#0F172A] font-semibold' : 'text-[#94A3B8]'}">${calc.hasData ? formatHours(calc.totActual) + ' h' : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font ${calc.hasData ? 'text-[#1D4ED8] font-semibold' : 'text-[#94A3B8]'}">${calc.hasData ? formatHours(calc.totalOTHours) + ' h' : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${calc.hasData ? 'text-[#334155]' : 'text-[#94A3B8]'}">${calc.hasData ? formatMoney(calc.amountDay) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${calc.hasData ? 'text-[#334155]' : 'text-[#94A3B8]'}">${calc.hasData ? formatMoney(calc.totalOTAmount) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${calc.hasData ? 'text-[#059669]' : 'text-[#94A3B8]'}">${calc.hasData ? formatMoney(calc.totalAllowance + calc.totalBonus) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${calc.hasData ? 'font-semibold text-[#0F172A]' : 'text-[#94A3B8]'}">${calc.hasData ? formatMoney(calc.grossIncome) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${calc.hasData ? 'text-[#DC2626]' : 'text-[#94A3B8]'}">${calc.hasData ? formatMoney(calc.totalDeductions) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-3 num-font text-right font-bold ${calc.hasData ? 'text-[#059669] bg-emerald-50/30' : 'text-[#94A3B8] font-normal text-[11px]'}">
        ${calc.hasData ? formatMoney(calc.netSalary) : 'Chưa có dữ liệu'}
      </td>
      <td class="py-1.5 px-2 no-print">
        <button onclick="goToMonth(${m})" class="px-2.5 py-1 ${calc.hasData ? 'bg-white hover:bg-[#F8FAFC] text-[#1D4ED8] border border-blue-200' : 'bg-white hover:bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0]'} text-[11px] font-medium rounded-md transition">
          ${calc.hasData ? 'Xem / Sửa' : 'Nhập công'}
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  }

  // Nếu đang lọc chỉ hiện tháng có dữ liệu mà năm này chưa có tháng nào làm:
  if (visibleRowsCount === 0) {
    const trEmpty = document.createElement("tr");
    trEmpty.innerHTML = `
      <td colspan="12" class="py-8 text-center text-slate-500 font-medium bg-slate-50/50">
        <i class="fa-solid fa-calendar-xmark text-amber-500 text-lg mb-1 block"></i>
        <span>Năm <b>${currentYear}</b> chưa có tháng nào được chấm công.</span><br>
        <button onclick="goToMonth(1)" class="mt-2 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-semibold shadow-xs transition">
          <i class="fa-solid fa-pen"></i> Chấm công Tháng 1/${currentYear}
        </button>
      </td>
    `;
    tbody.appendChild(trEmpty);
  }

  document.getElementById("sumStdDays").innerText = `${yearStdDays} ngày`;
  document.getElementById("sumActualHours").innerText = `${formatHours(yearActualHours)} h`;
  document.getElementById("sumOTHours").innerText = `${formatHours(yearOTHours)} h`;
  document.getElementById("sumDayWages").innerText = formatMoney(yearDayWages);
  document.getElementById("sumOTWages").innerText = formatMoney(yearOTWages);
  document.getElementById("sumBonusAllow").innerText = formatMoney(yearBonusAllow);
  document.getElementById("sumGrossIncome").innerText = formatMoney(yearGross);
  document.getElementById("sumDeductions").innerText = formatMoney(yearDeductions);
  document.getElementById("sumNetSalary").innerText = formatMoney(yearNet);

  document.getElementById("kpiTotalHours").innerText = `${formatHours(yearActualHours)} h`;
  document.getElementById("kpiTotalOTHours").innerText = `${formatHours(yearOTHours)} h`;
  document.getElementById("kpiTotalGross").innerText = `${formatMoney(yearGross)} đ`;
  document.getElementById("kpiTotalNet").innerText = `${formatMoney(yearNet)} đ`;
  const avgNet = workedMonthsCount > 0 ? Math.round(yearNet / workedMonthsCount) : 0;
  document.getElementById("kpiAvgNet").innerText = `Bình quân: ~${formatMoney(avgNet)} đ/tháng (${workedMonthsCount} tháng đã làm)`;

  renderAnnualLeaveTable();
  renderVisualChart(monthlyNets);
  renderMultiYearSummary();
}

function calculateYearTotal(targetYear) {
  let yearStdDays = 0, yearActualHours = 0, yearOTHours = 0;
  let yearDayWages = 0, yearOTWages = 0, yearBonusAllow = 0;
  let yearGross = 0, yearDeductions = 0, yearNet = 0;
  let workedMonths = 0;

  for (let m = 1; m <= 12; m++) {
    const calc = calculateSalaryForMonth(m, targetYear);
    if (calc.hasData) {
      workedMonths++;
      yearStdDays += calc.stdDays;
      yearActualHours += calc.totActual;
      yearOTHours += calc.totalOTHours;
      yearDayWages += calc.amountDay;
      yearOTWages += calc.totalOTAmount;
      yearBonusAllow += (calc.totalAllowance + calc.totalBonus);
      yearGross += calc.grossIncome;
      yearDeductions += calc.totalDeductions;
      yearNet += calc.netSalary;
    }
  }

  return {
    year: targetYear,
    workedMonths,
    yearStdDays,
    yearActualHours,
    yearOTHours,
    yearDayWages,
    yearOTWages,
    yearBonusAllow,
    yearGross,
    yearDeductions,
    yearNet,
    avgNet: workedMonths > 0 ? Math.round(yearNet / workedMonths) : 0
  };
}

function renderMultiYearSummary() {
  const tbody = document.getElementById("tbodyMultiYearSummary");
  const tfoot = document.getElementById("tfootMultiYearSummary");
  if (!tbody) return;
  tbody.innerHTML = "";

  const years = getAvailableYearsList();

  // Populate #selectYearSummary options
  const selectYearSummary = document.getElementById("selectYearSummary");
  if (selectYearSummary) {
    selectYearSummary.innerHTML = "";
    years.forEach(y => {
      const opt = document.createElement("option");
      opt.value = y.toString();
      opt.innerText = `Năm ${y}`;
      if (y === currentYear) opt.selected = true;
      selectYearSummary.appendChild(opt);
    });
  }

  let grandStdDays = 0, grandActualHours = 0, grandOTHours = 0;
  let grandDayWages = 0, grandOTWages = 0, grandBonusAllow = 0;
  let grandGross = 0, grandDeductions = 0, grandNet = 0;
  let grandWorkedMonths = 0;

  years.forEach(y => {
    const total = calculateYearTotal(y);
    grandStdDays += total.yearStdDays;
    grandActualHours += total.yearActualHours;
    grandOTHours += total.yearOTHours;
    grandDayWages += total.yearDayWages;
    grandOTWages += total.yearOTWages;
    grandBonusAllow += total.yearBonusAllow;
    grandGross += total.yearGross;
    grandDeductions += total.yearDeductions;
    grandNet += total.yearNet;
    grandWorkedMonths += total.workedMonths;

    const isCurrent = (y === currentYear);
    const tr = document.createElement("tr");
    tr.className = `border-b border-[#E2E8F0] text-center transition-colors ${isCurrent ? "bg-blue-50/50 font-semibold" : "bg-white hover:bg-[#F8FAFC]"}`;

    tr.innerHTML = `
      <td class="border-r border-[#E2E8F0] py-2.5 px-3 text-left font-semibold text-[#0F172A] whitespace-nowrap sticky-col-left bg-inherit">
        Năm ${y} ${isCurrent ? "<span class='text-[10px] bg-blue-100 text-[#1D4ED8] px-1.5 py-0.5 rounded-full font-semibold ml-1.5'>Đang xem</span>" : ""}
      </td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font ${total.workedMonths > 0 ? 'text-[#475569]' : 'text-[#94A3B8]'}">${total.yearStdDays} ngày</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font ${total.workedMonths > 0 ? 'text-[#0F172A] font-semibold' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatHours(total.yearActualHours) + ' h' : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font ${total.workedMonths > 0 ? 'text-[#1D4ED8] font-semibold' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatHours(total.yearOTHours) + ' h' : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${total.workedMonths > 0 ? 'text-[#334155]' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatMoney(total.yearDayWages) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${total.workedMonths > 0 ? 'text-[#334155]' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatMoney(total.yearOTWages) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${total.workedMonths > 0 ? 'text-[#059669]' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatMoney(total.yearBonusAllow) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${total.workedMonths > 0 ? 'font-semibold text-[#0F172A]' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatMoney(total.yearGross) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${total.workedMonths > 0 ? 'text-[#DC2626]' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? formatMoney(total.yearDeductions) : '—'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-3 num-font text-right font-bold ${total.workedMonths > 0 ? 'text-[#059669] bg-emerald-50/30' : 'text-[#94A3B8] font-normal text-[11px]'}">${total.workedMonths > 0 ? formatMoney(total.yearNet) : 'Chưa có dữ liệu'}</td>
      <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right ${total.workedMonths > 0 ? 'font-medium text-[#475569]' : 'text-[#94A3B8]'}">${total.workedMonths > 0 ? '~' + formatMoney(total.avgNet) + ' đ' : '—'}</td>
      <td class="py-1.5 px-2 no-print whitespace-nowrap">
        ${isCurrent ? "<span class='text-[11px] text-[#94A3B8]'>Đang xem</span>" : `
          <button onclick="switchYear(${y})" class="px-2.5 py-1 bg-white hover:bg-[#F8FAFC] text-[#1D4ED8] border border-blue-200 text-[11px] rounded-md transition font-medium" title="Mở năm ${y}">
            Xem ${y}
          </button>
          <button onclick="deleteYear(${y})" class="px-2 py-1 bg-white hover:bg-red-50 text-[#DC2626] border border-red-200 text-[11px] rounded-md transition ml-1" title="Xóa năm ${y}">
            <i class="fa-regular fa-trash-can"></i>
          </button>
        `}
      </td>
    `;
    tbody.appendChild(tr);
  });

  if (tfoot) {
    const avgAllNet = grandWorkedMonths > 0 ? Math.round(grandNet / grandWorkedMonths) : 0;
    tfoot.innerHTML = `
      <tr class="bg-[#F1F5F9] text-[#0F172A] font-semibold text-center text-xs border-t-2 border-[#CBD5E1]">
        <td class="border-r border-[#CBD5E1] py-2.5 px-3 text-left sticky-col-left">Tổng (${years.length} năm)</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font">${grandStdDays} ngày</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font">${formatHours(grandActualHours)} h</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-[#1D4ED8]">${formatHours(grandOTHours)} h</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right">${formatMoney(grandDayWages)}</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right">${formatMoney(grandOTWages)}</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right text-[#059669]">${formatMoney(grandBonusAllow)}</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right font-bold">${formatMoney(grandGross)}</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right text-[#DC2626]">${formatMoney(grandDeductions)}</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-3 num-font text-right text-sm text-[#059669] font-bold">${formatMoney(grandNet)}</td>
        <td class="border-r border-[#E2E8F0] py-2.5 px-2 num-font text-right text-[#475569]">${grandWorkedMonths > 0 ? '~' + formatMoney(avgAllNet) + ' đ' : '—'}</td>
        <td class="py-2.5 px-2 no-print text-[#94A3B8]">—</td>
      </tr>
    `;
  }
}

let isSwitchingYear = false;
window.switchYear = async function(newYear, targetMonth = null, options = null) {
  if (!newYear || isNaN(newYear)) return;
  newYear = parseInt(newYear);
  if (newYear === currentYear) return;
  if (isSwitchingYear) return;
  isSwitchingYear = true;
  try {
    const skipFlush = Boolean(options && options.skipFlush);
    // 1. Lưu năm hiện tại trước khi chuyển (chờ lưu xong mới đổi currentYear để không ghi nhầm sang năm mới)
    if (!skipFlush) {
      saveCurrentMonthInputsToConfigStore();
      saveYearToMemoryAndStorage(currentYear);
      await flushAutoSave();
    }

    // 2. Lấy cấu hình lương mới nhất của năm cũ (ưu tiên tháng 12 của năm cũ)
    const latestSalaryCfg = getLatestSalaryConfigForEmployee(currentEmpId, currentYear, 12);

    // 3. Cập nhật năm mới: nếu đang ở Tháng 1 mà lùi năm -> tự chuyển về Tháng 12 năm trước
    const oldYear = currentYear;
    const oldMonth = currentMonth;
    const resolvedMonth = (targetMonth >= 1 && targetMonth <= 12)
      ? targetMonth
      : (newYear < oldYear && oldMonth === 1 ? 12 : 1);
    currentYear = newYear;
    window.currentYear = currentYear;
    currentMonth = resolvedMonth;
    window.currentMonth = currentMonth;
    addAvailableYear(newYear);

    const inputYear = document.getElementById("inputYear");
    if (inputYear) inputYear.value = currentYear;
    const selectMonthEl = document.getElementById("selectMonth");
    if (selectMonthEl) selectMonthEl.value = String(currentMonth);
    const summaryLabel = document.getElementById("summaryYearLabel");
    if (summaryLabel) summaryLabel.innerText = currentYear;
    const selectYearSummary = document.getElementById("selectYearSummary");
    if (selectYearSummary) selectYearSummary.value = currentYear.toString();

    // 4. Khởi tạo/nạp dữ liệu năm mới với cấu hình kế thừa từ tháng 12 năm cũ
    initializeDefaultData(latestSalaryCfg);
    await loadAllMonthsFromBackendOrStorage(currentYear, currentEmpId);

    // 4b. Nếu Tháng 1 của năm mới chưa có chấm công thực tế:
    // Đảm bảo nhận 100% cấu hình lương của Tháng 12 năm cũ (loại bỏ dữ liệu test cũ bị kẹt trong cache)
    const m1Data = monthlyStore[1];
    const m1Worked = m1Data && Object.values(m1Data).some(d => d && (
      (typeof d.actual === "number" && d.actual > 0) ||
      (typeof d.actual === "string" && d.actual.trim() !== "" && !isNaN(parseFloat(d.actual)) && parseFloat(d.actual) > 0) ||
      d.shift === "night" ||
      ["P", "L", "NB", "N", "KL", "TD", "0.5KL", "0.5TD", "4TD", "LDAY", "LNIGHT"].includes(d.shift) ||
      d.leave
    ));
    if (!m1Worked && latestSalaryCfg && latestSalaryCfg.baseSalary > 0) {
      if (!monthlyConfigStore[1]) monthlyConfigStore[1] = {};
      copySalaryProfile(latestSalaryCfg, monthlyConfigStore[1]);
      writeCfgStorage(currentYear, 1, monthlyConfigStore[1], currentEmpId);
      if (allYearsStore[currentYear] && allYearsStore[currentYear].configs) {
        allYearsStore[currentYear].configs[1] = JSON.parse(JSON.stringify(monthlyConfigStore[1]));
      }
    }

    loadConfigStoreToInputs(currentMonth);

    // 5. Render lại toàn bộ giao diện
    renderUnifiedTable();
    renderAnnualLeaveTable();
    recalculateMonth();
    renderYearSummary();
    renderMultiYearSummary();
    showToast(`📅 Đã chuyển sang làm việc với dữ liệu Năm ${currentYear}!`);
  } finally {
    isSwitchingYear = false;
  }
};

async function promptAddNewYear() {
  const currentList = getAvailableYearsList();
  const nextSuggestion = Math.max(...currentList, currentYear) + 1;
  const val = prompt("Nhập năm bạn muốn tạo bảng chấm công & tính lương (ví dụ: " + nextSuggestion + "):", nextSuggestion.toString());
  if (!val) return;
  const n = parseInt(val.trim());
  if (isNaN(n) || n < 2000 || n > 2100) {
    alert("Vui lòng nhập năm hợp lệ từ 2000 đến 2100.");
    return;
  }
  addAvailableYear(n);
  await switchYear(n);
}
window.promptAddNewYear = promptAddNewYear;

function renderVisualChart(data) {
  const container = document.getElementById("chartContainer");
  container.innerHTML = "";

  const validNets = data.filter(d => d.hasData && d.net > 0).map(d => d.net);
  const maxVal = validNets.length > 0 ? Math.max(...validNets, 25000000) : 25000000;

  data.forEach(item => {
    const isWorked = item.hasData && item.net > 0;
    const heightPercent = isWorked ? Math.max(12, Math.round((item.net / maxVal) * 100)) : 4;
    const isCurrent = (item.month === currentMonth);

    const col = document.createElement("div");
    col.className = "flex-1 flex flex-col items-center justify-end h-full group cursor-pointer";
    col.onclick = () => goToMonth(item.month);

    col.innerHTML = `
      <div class="text-[10px] num-font font-semibold text-[#334155] opacity-0 group-hover:opacity-100 transition mb-1 whitespace-nowrap">
        ${isWorked ? (item.net / 1000000).toFixed(1) + ' tr' : '—'}
      </div>
      <div class="w-full max-w-[34px] rounded-t-md transition-all duration-200 ${!isWorked ? 'bg-[#E2E8F0] hover:bg-[#CBD5E1]' : (isCurrent ? 'bg-[#1D4ED8]' : 'bg-[#94A3B8] hover:bg-[#475569]')}" style="height: ${heightPercent}%;"></div>
      <div class="text-[11px] mt-1.5 num-font ${isCurrent ? 'text-[#1D4ED8] font-bold' : (isWorked ? 'text-[#475569] font-medium' : 'text-[#94A3B8]')}">
        T${item.month}
      </div>
    `;
    container.appendChild(col);
  });
}

async function flushAutoSave() {
  clearTimeout(autoSaveTimer);
  if (typeof firebaseSyncTimer !== "undefined") clearTimeout(firebaseSyncTimer);
  await saveCurrentMonthToBackend(true);
  if (typeof pushToFirebase === "function") await pushToFirebase(true);
}

window.goToMonth = async function(m) {
  saveCurrentMonthInputsToConfigStore();
  await flushAutoSave();
  currentMonth = m;
  window.currentMonth = currentMonth;
  const selMonth = document.getElementById("selectMonth");
  if (selMonth) selMonth.value = m.toString();
  loadConfigStoreToInputs(m);
  const tabBtn = document.getElementById("tabBtnUnified");
  if (tabBtn && typeof tabBtn.click === "function") tabBtn.click();
  renderUnifiedTable();
};

// Hàm áp dụng Ca Ngày cho một tháng bất kỳ (mặc định là tháng hiện tại)
function applyDayShiftToMonth(m) {
  const totalDays = getDaysInMonth(currentYear, m);
  for (let d = 1; d <= totalDays; d++) {
    const isSun = (new Date(currentYear, m - 1, d).getDay() === 0);
    applyShiftToDay(m, d, isSun ? "off" : "day");
  }
  if (m === currentMonth) {
    const elN = document.getElementById("allowanceNight");
    if (elN) elN.value = 0;
    const elM = document.getElementById("allowanceMealNight");
    if (elM) elM.value = 0;
  }
  if (!monthlyConfigStore[m]) monthlyConfigStore[m] = getDefaultSalaryConfig(m);
  monthlyConfigStore[m].allowanceNight = 0;
  monthlyConfigStore[m].allowanceMealNight = 0;
  monthlyConfigStore[m].isManualNight = false;

  writeAttStorage(currentYear, m, monthlyStore[m], currentEmpId);
  writeCfgStorage(currentYear, m, monthlyConfigStore[m], currentEmpId);
  saveCurrentMonthInputsToConfigStore();
  flushAutoSave();
  renderUnifiedTable();
  showToast(`☀️ Đã áp dụng Ca Ngày cho Tháng ${m}/${currentYear}!`);
}

// Hàm áp dụng Ca Đêm cho một tháng bất kỳ (mặc định là tháng hiện tại)
function applyNightShiftToMonth(m) {
  const totalDays = getDaysInMonth(currentYear, m);
  let countNight = 0;
  for (let d = 1; d <= totalDays; d++) {
    const isSun = (new Date(currentYear, m - 1, d).getDay() === 0);
    applyShiftToDay(m, d, "night");
    if (isSun) {
      monthlyStore[m][d].ot200 = 4;
      monthlyStore[m][d].ot270 = 7.75;
    }
    countNight++;
  }
  const autoNight = countNight * 30000;
  const autoMeal = countNight * 25000;
  if (m === currentMonth) {
    const elN = document.getElementById("allowanceNight");
    if (elN) elN.value = autoNight;
    const elM = document.getElementById("allowanceMealNight");
    if (elM) elM.value = autoMeal;
  }
  if (!monthlyConfigStore[m]) monthlyConfigStore[m] = getDefaultSalaryConfig(m);
  monthlyConfigStore[m].allowanceNight = autoNight;
  monthlyConfigStore[m].allowanceMealNight = autoMeal;
  monthlyConfigStore[m].isManualNight = false;

  writeAttStorage(currentYear, m, monthlyStore[m], currentEmpId);
  writeCfgStorage(currentYear, m, monthlyConfigStore[m], currentEmpId);
  saveCurrentMonthInputsToConfigStore();
  flushAutoSave();
  renderUnifiedTable();
  showToast(`🌙 Đã áp dụng Ca Đêm (${countNight} ca) cho Tháng ${m}/${currentYear}!`);
}

// Quick Fill Tools
document.getElementById("btnQuickFillAllDay").addEventListener("click", () => {
  applyDayShiftToMonth(currentMonth);
});

document.getElementById("btnQuickFillAllNight").addEventListener("click", () => {
  applyNightShiftToMonth(currentMonth);
});

document.getElementById("btnQuickFillRotating").addEventListener("click", () => {
  const totalDays = getDaysInMonth(currentYear, currentMonth);
  let countNight = 0;
  for (let d = 1; d <= totalDays; d++) {
    const isSun = (new Date(currentYear, currentMonth - 1, d).getDay() === 0);
    if (d <= 15) {
      applyShiftToDay(currentMonth, d, isSun ? "off" : "day");
    } else {
      applyShiftToDay(currentMonth, d, "night");
      if (isSun) {
        monthlyStore[currentMonth][d].ot200 = 4;
        monthlyStore[currentMonth][d].ot270 = 7.75;
      }
      countNight++;
    }
  }
  const autoNight = countNight * 30000;
  const autoMeal = countNight * 25000;
  const elN = document.getElementById("allowanceNight");
  if (elN) elN.value = autoNight;
  const elM = document.getElementById("allowanceMealNight");
  if (elM) elM.value = autoMeal;

  if (!monthlyConfigStore[currentMonth]) monthlyConfigStore[currentMonth] = getDefaultSalaryConfig(currentMonth);
  monthlyConfigStore[currentMonth].allowanceNight = autoNight;
  monthlyConfigStore[currentMonth].allowanceMealNight = autoMeal;
  monthlyConfigStore[currentMonth].isManualNight = false;

  writeAttStorage(currentYear, currentMonth, monthlyStore[currentMonth], currentEmpId);
  writeCfgStorage(currentYear, currentMonth, monthlyConfigStore[currentMonth], currentEmpId);
  saveCurrentMonthInputsToConfigStore();
  flushAutoSave();
  renderUnifiedTable();
  showToast(`🔄 Đã áp dụng Lịch xoay ca cho Tháng ${currentMonth}/${currentYear}!`);
});

document.getElementById("btnQuickClearAll").addEventListener("click", () => {
  if (confirm(`Bạn có muốn xóa toàn bộ giờ làm của Tháng ${currentMonth}?`)) {
    const totalDays = getDaysInMonth(currentYear, currentMonth);
    for (let d = 1; d <= totalDays; d++) {
      applyShiftToDay(currentMonth, d, "off");
    }
    writeAttStorage(currentYear, currentMonth, monthlyStore[currentMonth], currentEmpId);
    saveCurrentMonthInputsToConfigStore();
    flushAutoSave();
    renderUnifiedTable();
  }
});

// Tab Switching
function setActiveTopTab(activeId) {
  const tabDefs = [
    { id: "tabBtnUnified", activeCls: "nav-tab-active-blue" },
    { id: "tabBtnYearSummary", activeCls: "nav-tab-active-blue" },
    { id: "tabBtnGold", activeCls: "nav-tab-active-gold" },
    { id: "tabBtnFinance", activeCls: "nav-tab-active-finance" }
  ];
  tabDefs.forEach(t => {
    const el = document.getElementById(t.id);
    if (!el) return;
    el.classList.remove("nav-tab-active-blue", "nav-tab-active-gold", "nav-tab-active-finance");
    if (t.id === activeId) {
      el.classList.add(t.activeCls);
    }
  });
  const mobBar = document.getElementById("mobileBottomBar");
  if (mobBar) mobBar.classList.toggle("hidden", activeId !== "tabBtnUnified");
}

document.getElementById("tabBtnUnified").addEventListener("click", () => {
  currentView = "unified";
  setActiveTopTab("tabBtnUnified");
  document.getElementById("viewUnified").classList.remove("hidden");
  document.getElementById("viewYearSummary").classList.add("hidden");
  document.getElementById("viewGold")?.classList.add("hidden");
  document.getElementById("viewFinance")?.classList.add("hidden");
});

document.getElementById("tabBtnYearSummary").addEventListener("click", () => {
  saveCurrentMonthInputsToConfigStore();
  flushAutoSave();
  currentView = "summary";
  setActiveTopTab("tabBtnYearSummary");
  document.getElementById("viewUnified").classList.add("hidden");
  document.getElementById("viewYearSummary").classList.remove("hidden");
  document.getElementById("viewGold")?.classList.add("hidden");
  document.getElementById("viewFinance")?.classList.add("hidden");
  renderYearSummary();
});

document.getElementById("tabBtnGold")?.addEventListener("click", () => {
  saveCurrentMonthInputsToConfigStore();
  flushAutoSave();
  currentView = "gold";
  setActiveTopTab("tabBtnGold");
  document.getElementById("viewUnified").classList.add("hidden");
  document.getElementById("viewYearSummary").classList.add("hidden");
  document.getElementById("viewGold")?.classList.remove("hidden");
  document.getElementById("viewFinance")?.classList.add("hidden");
  if (typeof window.GoldApp !== "undefined") {
    window.GoldApp.init();
  }
});

document.getElementById("tabBtnFinance")?.addEventListener("click", () => {
  saveCurrentMonthInputsToConfigStore();
  flushAutoSave();
  currentView = "finance";
  setActiveTopTab("tabBtnFinance");
  document.getElementById("viewUnified").classList.add("hidden");
  document.getElementById("viewYearSummary").classList.add("hidden");
  document.getElementById("viewGold")?.classList.add("hidden");
  document.getElementById("viewFinance")?.classList.remove("hidden");
  if (typeof window.FinanceApp !== "undefined") {
    window.FinanceApp.init();
  }
});

// Month & Year changes
document.getElementById("selectMonth").addEventListener("change", async (e) => {
  const nextMonth = parseInt(e.target.value);
  saveCurrentMonthInputsToConfigStore();
  await flushAutoSave();
  currentMonth = nextMonth;
  window.currentMonth = currentMonth;
  loadConfigStoreToInputs(currentMonth);
  renderUnifiedTable();
});

// Month Navigation (Nút next / prev tháng - Đến Tháng 12 chuyển sang Tháng 1 năm mới)
async function goToNextMonth() {
  saveCurrentMonthInputsToConfigStore();
  saveYearToMemoryAndStorage(currentYear);
  await flushAutoSave();

  if (currentMonth < 12) {
    currentMonth = currentMonth + 1;
    window.currentMonth = currentMonth;
    const selMonth = document.getElementById("selectMonth");
    if (selMonth) selMonth.value = String(currentMonth);
    loadConfigStoreToInputs(currentMonth);
    const tabBtn = document.getElementById("tabBtnUnified");
    if (tabBtn && typeof tabBtn.click === "function") tabBtn.click();
    renderUnifiedTable();
  } else {
    // Đang ở Tháng 12 -> Chuyển sang Tháng 1 của Năm mới (currentYear + 1)
    const nextYear = currentYear + 1;
    await switchYear(nextYear, 1, { skipFlush: true });
    const tabBtn = document.getElementById("tabBtnUnified");
    if (tabBtn && typeof tabBtn.click === "function") tabBtn.click();
    showToast(`🎆 Đã chuyển sang Tháng 1 Năm ${nextYear}!`);
  }
}
window.goToNextMonth = goToNextMonth;

async function goToPrevMonth() {
  saveCurrentMonthInputsToConfigStore();
  saveYearToMemoryAndStorage(currentYear);
  await flushAutoSave();

  if (currentMonth > 1) {
    currentMonth = currentMonth - 1;
    window.currentMonth = currentMonth;
    const selMonth = document.getElementById("selectMonth");
    if (selMonth) selMonth.value = String(currentMonth);
    loadConfigStoreToInputs(currentMonth);
    const tabBtn = document.getElementById("tabBtnUnified");
    if (tabBtn && typeof tabBtn.click === "function") tabBtn.click();
    renderUnifiedTable();
  } else {
    // Đang ở Tháng 1 -> Chuyển lùi về Tháng 12 của Năm trước (currentYear - 1)
    const prevYear = currentYear - 1;
    await switchYear(prevYear, 12, { skipFlush: true });
    const tabBtn = document.getElementById("tabBtnUnified");
    if (tabBtn && typeof tabBtn.click === "function") tabBtn.click();
    showToast(`📅 Đã chuyển lùi về Tháng 12 Năm ${prevYear}!`);
  }
}
window.goToPrevMonth = goToPrevMonth;

const btnPrevMonthMain = document.getElementById("btnPrevMonthMain");
if (btnPrevMonthMain) {
  btnPrevMonthMain.addEventListener("click", () => goToPrevMonth());
}
const btnNextMonthMain = document.getElementById("btnNextMonthMain");
if (btnNextMonthMain) {
  btnNextMonthMain.addEventListener("click", () => goToNextMonth());
}

// Year Navigation & Selection Listeners
const inputYearEl = document.getElementById("inputYear");
if (inputYearEl) {
  inputYearEl.addEventListener("change", async (e) => {
    await switchYear(parseInt(e.target.value));
  });
}
const btnPrevYearMain = document.getElementById("btnPrevYearMain");
if (btnPrevYearMain) {
  btnPrevYearMain.addEventListener("click", () => switchYear(currentYear - 1));
}
const btnNextYearMain = document.getElementById("btnNextYearMain");
if (btnNextYearMain) {
  btnNextYearMain.addEventListener("click", () => switchYear(currentYear + 1));
}

const selectYearSummary = document.getElementById("selectYearSummary");
if (selectYearSummary) {
  selectYearSummary.addEventListener("change", async (e) => {
    await switchYear(parseInt(e.target.value));
  });
}
const btnPrevYearSummary = document.getElementById("btnPrevYearSummary");
if (btnPrevYearSummary) {
  btnPrevYearSummary.addEventListener("click", () => switchYear(currentYear - 1));
}
const btnNextYearSummary = document.getElementById("btnNextYearSummary");
if (btnNextYearSummary) {
  btnNextYearSummary.addEventListener("click", () => switchYear(currentYear + 1));
}

const btnAddYearQuick = document.getElementById("btnAddYearQuick");
if (btnAddYearQuick) {
  btnAddYearQuick.addEventListener("click", promptAddNewYear);
}
const btnAddYearBtn = document.getElementById("btnAddYearBtn");
if (btnAddYearBtn) {
  btnAddYearBtn.addEventListener("click", promptAddNewYear);
}

// Bộ lọc hiển thị tháng trong Bảng Thống Kê 12 Tháng
const btnFilterAllMonths = document.getElementById("btnFilterAllMonths");
const btnFilterWorkedMonths = document.getElementById("btnFilterWorkedMonths");
if (btnFilterAllMonths && btnFilterWorkedMonths) {
  btnFilterAllMonths.addEventListener("click", () => {
    filterOnlyWorkedMonths = false;
    btnFilterAllMonths.className = "px-2.5 py-1 rounded-md font-semibold transition bg-white text-[#0F172A] shadow-2xs";
    btnFilterWorkedMonths.className = "px-2.5 py-1 rounded-md font-medium transition text-[#64748B] hover:text-[#0F172A] flex items-center gap-1";
    renderYearSummary();
  });
  btnFilterWorkedMonths.addEventListener("click", () => {
    filterOnlyWorkedMonths = true;
    btnFilterWorkedMonths.className = "px-2.5 py-1 rounded-md font-semibold transition bg-white text-[#0F172A] shadow-2xs flex items-center gap-1";
    btnFilterAllMonths.className = "px-2.5 py-1 rounded-md font-medium transition text-[#64748B] hover:text-[#0F172A]";
    renderYearSummary();
  });
}

// Salary parameter inputs
[
  "baseSalary", "positionAllowance", "seniorityAllowance", "kpiCoeff",
  "allowanceGas", "allowanceHouse", "allowanceChild", "allowanceSafety",
  "allowanceNight", "allowanceMealNight", "allowancePeriod", "allowanceOther",
  "bonusAttendance", "bonusFullAttendance", "bonusEfficiency", "bonusQualityStar", "bonusPerformance", "bonusKPI", "bonusRecruitment", "bankAccount", "bankName"
].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("input", () => {
      if (id === "allowanceNight" || id === "allowanceMealNight") {
        if (!monthlyConfigStore[currentMonth]) monthlyConfigStore[currentMonth] = getDefaultSalaryConfig(currentMonth);
        monthlyConfigStore[currentMonth].isManualNight = true; // Đánh dấu khi người dùng cố ý tự gõ số tiền
      }
      if (id === "kpiCoeff") {
        const inlineEl = document.getElementById("kpiCoeffInline");
        if (inlineEl) inlineEl.value = el.value;
      }
      saveCurrentMonthInputsToConfigStore();
      if (!["allowanceNight", "allowanceMealNight"].includes(id)) {
        applyCurrentMonthSalaryToFutureMonths(true);
      }
      recalculateMonth();
      renderYearSummary();
      triggerAutoSave();
    });
  }
});

// Listener riêng cho ô Hệ số KPI trực tiếp trong hàng KPI
const elKpiInline = document.getElementById("kpiCoeffInline");
if (elKpiInline) {
  elKpiInline.addEventListener("input", (e) => {
    const elKpiTop = document.getElementById("kpiCoeff");
    if (elKpiTop) elKpiTop.value = e.target.value;
    saveCurrentMonthInputsToConfigStore();
    recalculateMonth();
    renderYearSummary();
    triggerAutoSave();
  });
}

// Toggle Miễn Thuế TNCN
const taxExemptToggle = document.getElementById("taxExemptToggle");
if (taxExemptToggle) {
  taxExemptToggle.addEventListener("change", () => {
    saveCurrentMonthInputsToConfigStore();
    recalculateMonth();
    renderYearSummary();
    triggerAutoSave();
  });
}

// Top Bar Action Buttons: Áp dụng trực tiếp vào THÁNG ĐANG CHỌN (Không bị nhảy tháng)
const btnSampleDec = document.getElementById("btnLoadSampleDec");
if (btnSampleDec) {
  btnSampleDec.addEventListener("click", () => {
    applyDayShiftToMonth(currentMonth);
  });
}

const btnSampleNov = document.getElementById("btnLoadSampleNov");
if (btnSampleNov) {
  btnSampleNov.addEventListener("click", () => {
    applyNightShiftToMonth(currentMonth);
  });
}

// Nút xem mẫu gốc T11 / T12 (Nếu có trong DOM)
const btnNovOrigin = document.getElementById("btnLoadSampleNovOrigin");
if (btnNovOrigin) {
  btnNovOrigin.addEventListener("click", () => {
    goToMonth(11);
  });
}
const btnDecOrigin = document.getElementById("btnLoadSampleDecOrigin");
if (btnDecOrigin) {
  btnDecOrigin.addEventListener("click", () => {
    goToMonth(12);
  });
}

const btnResetEl = document.getElementById("btnResetData");
if (btnResetEl) {
  btnResetEl.addEventListener("click", () => {
    if (currentAuthRole !== "admin") {
      showToast("⚠️ Chỉ Quản trị viên (Admin) mới có quyền làm mới số liệu!");
      return;
    }
    if (confirm("Bạn có chắc chắn muốn làm mới toàn bộ số liệu cả 12 tháng về mặc định?")) {
      initializeDefaultData();
      renderUnifiedTable();
    }
  });
}

// Build Export Workbook with SheetJS
function buildExportWorkbook() {
  if (typeof XLSX === "undefined") return null;

  const wb = XLSX.utils.book_new();

  // --- SHEET 1: BẢNG CHẤM CÔNG THÁNG HIỆN TẠI (GỘP CA NGÀY & ĐÊM) ---
  const ws1Data = [];
  ws1Data.push(["Tháng", currentMonth, "Năm", currentYear]);
  ws1Data.push(["BẢNG CHẤM CÔNG GỘP CA NGÀY & CA ĐÊM", "", "", "", "", "", "", "", "", "", "", "BẢNG CHUẨN TIỀN & TÍNH LƯƠNG"]);
  ws1Data.push([
    "Ngày", "Công chuẩn", "Giờ thực tế (100%)", "Ca đêm (130%)", "OT thường (150%)", "OT CN (200%)",
    "OT đêm thường (210%)", "OT đêm CN (270%)", "OT Lễ (300%)", "OT Lễ đêm (390%)",
    "",
    "Thông tin", "Giá trị", "Thông số chuẩn", "Giá trị / Đơn vị"
  ]);

  const empName = document.getElementById("empName") ? document.getElementById("empName").value : "Nguyễn Công Thịnh";
  const empCardId = document.getElementById("empCardId") ? document.getElementById("empCardId").value : "";
  const empDept = document.getElementById("empDept") ? document.getElementById("empDept").value : "Bộ phận Kỹ thuật";
  const stdWorkDays = document.getElementById("stdWorkDays") ? document.getElementById("stdWorkDays").innerText : "26";
  const stdWorkHours = document.getElementById("stdWorkHours") ? document.getElementById("stdWorkHours").innerText : "208";
  const baseSal = parseVal(document.getElementById("baseSalary") ? document.getElementById("baseSalary").value : 6300000);
  const hourly = document.getElementById("hourlyRate") ? document.getElementById("hourlyRate").innerText : "42.548";
  const posAllowance = parseVal(document.getElementById("positionAllowance") ? document.getElementById("positionAllowance").value : 2450000);
  const kpi = parseVal(document.getElementById("kpiCoeff") ? document.getElementById("kpiCoeff").value : 1.0);
  const senAllowance = parseVal(document.getElementById("seniorityAllowance") ? document.getElementById("seniorityAllowance").value : 100000);
  const insSal = document.getElementById("insuranceSalary") ? document.getElementById("insuranceSalary").innerText : "8.850.000";

  const rightRows = [
    ["Họ và tên", empName, "Mã số thẻ", empCardId],
    ["Bộ phận", empDept, "Ngày công chuẩn", stdWorkDays],
    ["Lương cơ bản (LCB)", baseSal, "Số giờ tiêu chuẩn", stdWorkHours],
    ["Phụ cấp chức vụ", posAllowance, "Đơn giá giờ", hourly],
    ["Thâm niên", senAllowance, "Hệ số KPI", kpi],
    ["Lương đóng BH", insSal, "Bảo mật", "Theo MST"],
    ["MỤC TÍNH LƯƠNG", "CÔNG THỨC / ĐƠN GIÁ", "SỐ GIỜ", "THÀNH TIỀN (VNĐ)"],
    ["I. LƯƠNG LÀM THỰC TẾ (100%)", document.getElementById("unitRateDay") ? document.getElementById("unitRateDay").innerText : "", document.getElementById("hoursDay") ? document.getElementById("hoursDay").innerText : "", document.getElementById("amountDay") ? document.getElementById("amountDay").innerText : ""],
    ["II. LÀM THÊM GIỜ & CA ĐÊM", "", document.getElementById("totalOTHours") ? document.getElementById("totalOTHours").innerText : "", document.getElementById("totalOTAmount") ? document.getElementById("totalOTAmount").innerText : ""],
    ["1. Phụ cấp ca đêm (130%)", document.getElementById("rateOT130") ? document.getElementById("rateOT130").innerText : "", document.getElementById("hoursOT130") ? document.getElementById("hoursOT130").innerText : "", document.getElementById("amountOT130") ? document.getElementById("amountOT130").innerText : ""],
    ["2. Tăng ca ngày thường (150%)", document.getElementById("rateOT150") ? document.getElementById("rateOT150").innerText : "", document.getElementById("hoursOT150") ? document.getElementById("hoursOT150").innerText : "", document.getElementById("amountOT150") ? document.getElementById("amountOT150").innerText : ""],
    ["3. Tăng ca Chủ Nhật ngày (200%)", document.getElementById("rateOT200") ? document.getElementById("rateOT200").innerText : "", document.getElementById("hoursOT200") ? document.getElementById("hoursOT200").innerText : "", document.getElementById("amountOT200") ? document.getElementById("amountOT200").innerText : ""],
    ["4. Tăng ca đêm ngày thường (210%)", document.getElementById("rateOT210") ? document.getElementById("rateOT210").innerText : "", document.getElementById("hoursOT210") ? document.getElementById("hoursOT210").innerText : "", document.getElementById("amountOT210") ? document.getElementById("amountOT210").innerText : ""],
    ["5. Tăng ca đêm Chủ Nhật (270%)", document.getElementById("rateOT270") ? document.getElementById("rateOT270").innerText : "", document.getElementById("hoursOT270") ? document.getElementById("hoursOT270").innerText : "", document.getElementById("amountOT270") ? document.getElementById("amountOT270").innerText : ""],
    ["6. Tăng ca ngày Lễ (300%)", document.getElementById("rateOT300") ? document.getElementById("rateOT300").innerText : "", document.getElementById("hoursOT300") ? document.getElementById("hoursOT300").innerText : "", document.getElementById("amountOT300") ? document.getElementById("amountOT300").innerText : ""],
    ["7. Tăng ca đêm ngày Lễ (390%)", document.getElementById("rateOT390") ? document.getElementById("rateOT390").innerText : "", document.getElementById("hoursOT390") ? document.getElementById("hoursOT390").innerText : "", document.getElementById("amountOT390") ? document.getElementById("amountOT390").innerText : ""],
    ["III. CÁC KHOẢN TRỢ CẤP", "", "Tiêu chuẩn", document.getElementById("totalAllowance") ? document.getElementById("totalAllowance").innerText : ""],
    ["1. Trợ cấp xăng xe", "Cố định", "", parseVal(document.getElementById("allowanceGas") ? document.getElementById("allowanceGas").value : 500000)],
    ["2. Trợ cấp nhà ở", "Cố định", "", parseVal(document.getElementById("allowanceHouse") ? document.getElementById("allowanceHouse").value : 500000)],
    ["3. Trợ cấp con nhỏ", "", "", parseVal(document.getElementById("allowanceChild") ? document.getElementById("allowanceChild").value : 0)],
    ["4. Trợ cấp PCCC/ Trợ cấp an toàn", "/", "", parseVal(document.getElementById("allowanceSafety") ? document.getElementById("allowanceSafety").value : 0)],
    ["5. Trợ cấp ca đêm", "", "", parseVal(document.getElementById("allowanceNight") ? document.getElementById("allowanceNight").value : 0)],
    ["6. Tiền ăn ca đêm / Tiền 10K ca ngày", "", "", parseVal(document.getElementById("allowanceMealNight") ? document.getElementById("allowanceMealNight").value : 0)],
    ["7. Trợ cấp kinh nguyệt", "", "", parseVal(document.getElementById("allowancePeriod") ? document.getElementById("allowancePeriod").value : 0)],
    ["8. Trợ cấp khác", "", "", parseVal(document.getElementById("allowanceOther") ? document.getElementById("allowanceOther").value : 0)],
    ["IV. CÁC KHOẢN THƯỞNG", "", document.getElementById("stdTotalBonus") ? document.getElementById("stdTotalBonus").innerText : "3.650.000", document.getElementById("totalBonus") ? document.getElementById("totalBonus").innerText : ""],
    ["1. Tiền thưởng chuyên cần", document.getElementById("attBonusStatus") ? document.getElementById("attBonusStatus").innerText : "Đủ công", parseVal(document.getElementById("bonusAttendance") ? document.getElementById("bonusAttendance").value : 600000), document.getElementById("amountBonusAtt") ? document.getElementById("amountBonusAtt").innerText : ""],
    ["2. Thưởng khác/ Thưởng đi làm đầy đủ", "", parseVal(document.getElementById("bonusFullAttendance") ? document.getElementById("bonusFullAttendance").value : 0), document.getElementById("amountBonusFullAtt") ? document.getElementById("amountBonusFullAtt").innerText : ""],
    ["3. Tiền thưởng hiệu suất", "", parseVal(document.getElementById("bonusEfficiency") ? document.getElementById("bonusEfficiency").value : 0), document.getElementById("amountBonusEfficiency") ? document.getElementById("amountBonusEfficiency").innerText : ""],
    ["4. Khen thưởng sao sáng,ngôi sao chất lượng", "", parseVal(document.getElementById("bonusQualityStar") ? document.getElementById("bonusQualityStar").value : 0), document.getElementById("amountBonusQualityStar") ? document.getElementById("amountBonusQualityStar").innerText : ""],
    ["5. Thưởng biểu hiện công việc", "", parseVal(document.getElementById("bonusPerformance") ? document.getElementById("bonusPerformance").value : 0), document.getElementById("amountBonusPerformance") ? document.getElementById("amountBonusPerformance").innerText : ""],
    ["6. Tiền thưởng thành tích KPI", `Hệ số: ${kpi}`, parseVal(document.getElementById("bonusKPI") ? document.getElementById("bonusKPI").value : 3050000), document.getElementById("amountBonusKPI") ? document.getElementById("amountBonusKPI").innerText : ""],
    ["7. Thưởng tuyển dụng(giới thiệu&tự ứng tuyển)", "", parseVal(document.getElementById("bonusRecruitment") ? document.getElementById("bonusRecruitment").value : 0), document.getElementById("amountBonusRecruitment") ? document.getElementById("amountBonusRecruitment").innerText : ""],
    ["V. TỔNG THU NHẬP (I+II+III+IV)", "", "", document.getElementById("totalGrossIncome") ? document.getElementById("totalGrossIncome").innerText : ""],
    ["VI. CÁC KHOẢN GIẢM TRỪ", "Tỷ lệ", "Lương đóng BH", document.getElementById("headerDeductions") ? document.getElementById("headerDeductions").innerText : ""],
    ["1. Bảo hiểm xã hội (BHXH - 8%)", "8%", insSal, document.getElementById("deductBHXH") ? document.getElementById("deductBHXH").innerText : ""],
    ["2. Bảo hiểm y tế (BHYT - 1.5%)", "1.50%", insSal, document.getElementById("deductBHYT") ? document.getElementById("deductBHYT").innerText : ""],
    ["3. Bảo hiểm thất nghiệp (BHTN - 1%)", "1%", insSal, document.getElementById("deductBHTN") ? document.getElementById("deductBHTN").innerText : ""],
    ["4. Kinh phí công đoàn (0.5%)", "0.50%", insSal, document.getElementById("deductKPCĐ") ? document.getElementById("deductKPCĐ").innerText : ""],
    ["5. Thuế thu nhập cá nhân (TNCN)", document.getElementById("taxRateLabel") ? document.getElementById("taxRateLabel").innerText : "0% (Miễn thuế)", document.getElementById("taxableAmount") ? document.getElementById("taxableAmount").innerText : "0", document.getElementById("deductTNCN") ? document.getElementById("deductTNCN").innerText : "0"],
    ["TỔNG CÁC KHOẢN GIẢM TRỪ", "", "", document.getElementById("totalDeductions") ? document.getElementById("totalDeductions").innerText : ""],
    ["VII. THỰC LĨNH / THỰC NHẬN", "", "", document.getElementById("netSalary") ? document.getElementById("netSalary").innerText : ""],
    ["Thông tin thanh toán", document.getElementById("bankAccount") ? document.getElementById("bankAccount").value : "", "Ngân hàng:", document.getElementById("bankName") ? document.getElementById("bankName").value : ""]
  ];

  const totalDays = getDaysInMonth(currentYear, currentMonth);
  const mData = monthlyStore[currentMonth] || {};

  for (let day = 1; day <= totalDays; day++) {
    const d = new Date(currentYear, currentMonth - 1, day);
    const dayOfWeek = d.getDay();
    const dayName = `${day} - ${VIETNAMESE_WEEKDAYS[dayOfWeek]}`;
    const rData = mData[day] || {};

    const leftPart = [
      dayName,
      rData.std !== undefined ? rData.std : "",
      rData.actual !== undefined ? rData.actual : "",
      rData.ot130 !== undefined ? rData.ot130 : "",
      rData.ot150 !== undefined ? rData.ot150 : "",
      rData.ot200 !== undefined ? rData.ot200 : "",
      rData.ot210 !== undefined ? rData.ot210 : "",
      rData.ot270 !== undefined ? rData.ot270 : "",
      rData.ot300 !== undefined ? rData.ot300 : "",
      rData.ot390 !== undefined ? rData.ot390 : "",
      ""
    ];

    const rIdx = day - 1;
    const rightPart = rIdx < rightRows.length ? rightRows[rIdx] : ["", "", "", ""];
    ws1Data.push(leftPart.concat(rightPart));
  }

  // Row tổng cộng
  ws1Data.push([
    "TỔNG CỘNG",
    document.getElementById("totStdUnified") ? document.getElementById("totStdUnified").innerText : "",
    document.getElementById("totActualUnified") ? document.getElementById("totActualUnified").innerText : "",
    document.getElementById("tot130Unified") ? document.getElementById("tot130Unified").innerText : "",
    document.getElementById("tot150Unified") ? document.getElementById("tot150Unified").innerText : "",
    document.getElementById("tot200Unified") ? document.getElementById("tot200Unified").innerText : "",
    document.getElementById("tot210Unified") ? document.getElementById("tot210Unified").innerText : "",
    document.getElementById("tot270Unified") ? document.getElementById("tot270Unified").innerText : "",
    document.getElementById("tot300Unified") ? document.getElementById("tot300Unified").innerText : "",
    document.getElementById("tot390Unified") ? document.getElementById("tot390Unified").innerText : ""
  ]);

  const ws1 = XLSX.utils.aoa_to_sheet(ws1Data);
  // Gắn ghi chú ẩn vào đúng ô OT trong file Excel (tương thích Excel & Google Sheets)
  for (let day = 1; day <= totalDays; day++) {
    const rData = mData[day];
    if (!rData || !rData.notes || typeof rData.notes !== "object") continue;
    OT_NOTE_FIELDS.forEach((field, idx) => {
      const noteTxt = String(rData.notes[field] || "").trim();
      if (!noteTxt) return;
      const cellRef = XLSX.utils.encode_cell({ r: 2 + day, c: 3 + idx });
      if (!ws1[cellRef]) ws1[cellRef] = { t: "s", v: "" };
      ws1[cellRef].c = [{ a: "Ghi chú", t: noteTxt }];
      ws1[cellRef].c.hidden = true;
    });
  }
  XLSX.utils.book_append_sheet(wb, ws1, `Cham Cong T${currentMonth}_${currentYear}`);

  // --- SHEET 2: BẢNG THỐNG KÊ 12 THÁNG TRONG NĂM ---
  const ws2Data = [];
  ws2Data.push([`BẢNG THỐNG KÊ TỔNG TIỀN LƯƠNG 12 THÁNG NĂM ${currentYear}`]);
  ws2Data.push([
    "Tháng", "Lương cơ bản (LCB)", "Công chuẩn", "Giờ thực tế", "Tổng giờ OT", "Lương thời gian", "Tiền OT",
    "Trợ cấp & Thưởng", "Tổng thu nhập", "Giảm trừ bảo hiểm", "THỰC LĨNH (VNĐ)"
  ]);

  let yStd = 0, yActual = 0, yOT = 0, yDay = 0, yOTW = 0, yBon = 0, yGross = 0, yDed = 0, yNet = 0;

  for (let m = 1; m <= 12; m++) {
    const calc = calculateSalaryForMonth(m);
    yStd += calc.stdDays;
    yActual += calc.totActual;
    yOT += calc.totalOTHours;
    yDay += calc.amountDay;
    yOTW += calc.totalOTAmount;
    yBon += (calc.totalAllowance + calc.totalBonus);
    yGross += calc.grossIncome;
    yDed += calc.totalDeductions;
    yNet += calc.netSalary;

    ws2Data.push([
      `Tháng ${m}`,
      calc.baseSalary,
      calc.stdDays,
      calc.totActual,
      calc.totalOTHours,
      calc.amountDay,
      calc.totalOTAmount,
      (calc.totalAllowance + calc.totalBonus),
      calc.grossIncome,
      calc.totalDeductions,
      calc.netSalary
    ]);
  }

  ws2Data.push([
    "TỔNG CẢ NĂM",
    "-",
    yStd,
    yActual,
    yOT,
    yDay,
    yOTW,
    yBon,
    yGross,
    yDed,
    yNet
  ]);

  const ws2 = XLSX.utils.aoa_to_sheet(ws2Data);
  XLSX.utils.book_append_sheet(wb, ws2, `Thong Ke 12 Thang ${currentYear}`);

  // --- SHEET 3: BẢNG TỔNG HỢP SO SÁNH THU NHẬP QUA CÁC NĂM (ĐA NĂM) ---
  const ws3Data = [];
  ws3Data.push(["BẢNG TỔNG HỢP SO SÁNH THU NHẬP QUA CÁC NĂM (LƯU TRỮ ĐA NĂM)"]);
  ws3Data.push([
    "Năm", "Công chuẩn", "Giờ thực tế", "Tổng giờ OT", "Lương thời gian", "Tiền OT",
    "Trợ cấp & Thưởng", "Tổng thu nhập (Gross)", "Giảm trừ BH", "THỰC LĨNH (NET)", "Bình quân / tháng"
  ]);

  const yearsList = getAvailableYearsList();
  let gStd = 0, gActual = 0, gOT = 0, gDay = 0, gOTW = 0, gBon = 0, gGross = 0, gDed = 0, gNet = 0;

  yearsList.forEach(y => {
    const tot = calculateYearTotal(y);
    gStd += tot.yearStdDays;
    gActual += tot.yearActualHours;
    gOT += tot.yearOTHours;
    gDay += tot.yearDayWages;
    gOTW += tot.yearOTWages;
    gBon += tot.yearBonusAllow;
    gGross += tot.yearGross;
    gDed += tot.yearDeductions;
    gNet += tot.yearNet;

    ws3Data.push([
      `Năm ${y}`,
      tot.yearStdDays,
      tot.yearActualHours,
      tot.yearOTHours,
      tot.yearDayWages,
      tot.yearOTWages,
      tot.yearBonusAllow,
      tot.yearGross,
      tot.yearDeductions,
      tot.yearNet,
      tot.avgNet
    ]);
  });

  ws3Data.push([
    `TỔNG (${yearsList.length} NĂM)`,
    gStd,
    gActual,
    gOT,
    gDay,
    gOTW,
    gBon,
    gGross,
    gDed,
    gNet,
    yearsList.length > 0 ? Math.round(gNet / (yearsList.length * 12)) : 0
  ]);

  const ws3 = XLSX.utils.aoa_to_sheet(ws3Data);
  XLSX.utils.book_append_sheet(wb, ws3, "Tong Hop Cac Nam");

  return wb;
}

// Direct Export Excel with SheetJS
document.getElementById("btnExportExcel").addEventListener("click", () => {
  if (typeof XLSX === "undefined") {
    alert("Thư viện xuất Excel đang tải, vui lòng thử lại sau giây lát.");
    return;
  }

  const wb = buildExportWorkbook();
  if (wb) {
    const rawEmpName = (document.getElementById("empName") ? document.getElementById("empName").value.trim() : "").replace(/[\/\\?%*:|"<>]/g, "_") || "NhanVien";
    XLSX.writeFile(wb, `Bang_Cham_Cong_Va_Luong_${rawEmpName}_Nam_${currentYear}.xlsx`);
  }
});

// ========================================================
// BACKEND API & SQLITE STORAGE INTEGRATION
// ========================================================
const API_BASE = (window.location.protocol.startsWith("http")) 
  ? window.location.origin 
  : "http://localhost:8000";

let isBackendConnected = false;
let autoSaveTimer = null;

function updateBackendBadge(online, text) {
  const badge = document.getElementById("backendStatusBadge");
  if (!badge) return;
  if (online) {
    badge.className = "inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md text-[#059669] bg-emerald-50/70 border border-emerald-200/80";
    badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-[#059669]"></span><span class="hidden sm:inline">${text || "Đã kết nối"}</span>`;
  } else {
    badge.className = "inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md text-[#B45309] bg-amber-50/70 border border-amber-200/80";
    badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-[#D97706]"></span><span class="hidden sm:inline">${text || "Ngoại tuyến"}</span>`;
  }
}

function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  const iconCls = type === "error"
    ? "fa-circle-exclamation text-red-400"
    : (type === "success" ? "fa-circle-check text-emerald-400" : "fa-circle-info text-blue-400");
  toast.className = "bg-[#0F172A] text-white border border-slate-700 px-3.5 py-2.5 rounded-lg shadow-lg text-xs font-medium flex items-center gap-2 pointer-events-auto transition-all duration-200 transform translate-y-2 opacity-0";
  toast.innerHTML = `<i class="fa-solid ${iconCls}"></i> <span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => { toast.classList.remove("translate-y-2", "opacity-0"); }, 10);
  setTimeout(() => {
    toast.classList.add("opacity-0", "translate-y-2");
    setTimeout(() => toast.remove(), 250);
  }, 2500);
}

async function checkBackendStatus() {
  try {
    const resp = await fetch(`${API_BASE}/api/status`, { signal: AbortSignal.timeout(1500) });
    if (resp.ok) {
      isBackendConnected = true;
      updateBackendBadge(true, "Backend Online (SQLite)");
      return true;
    }
  } catch (e) {
    // Backend offline
  }
  isBackendConnected = false;
  updateBackendBadge(false, "Chế độ Offline (Trình duyệt)");
  return false;
}

function normalizeConfig(cfg) {
  if (!cfg) return null;
  return {
    baseSalary: cfg.base_salary !== undefined ? cfg.base_salary : (cfg.baseSalary !== undefined ? cfg.baseSalary : 6300000),
    positionAllowance: cfg.pos_allowance !== undefined ? cfg.pos_allowance : (cfg.positionAllowance !== undefined ? cfg.positionAllowance : 2450000),
    seniorityAllowance: cfg.sen_allowance !== undefined ? cfg.sen_allowance : (cfg.seniorityAllowance !== undefined ? cfg.seniorityAllowance : 100000),
    kpiCoeff: cfg.kpi_coeff !== undefined ? cfg.kpi_coeff : (cfg.kpiCoeff !== undefined ? cfg.kpiCoeff : 1.0),
    allowanceGas: cfg.allowance_gas !== undefined ? cfg.allowance_gas : (cfg.allowanceGas !== undefined ? cfg.allowanceGas : 500000),
    allowanceHouse: cfg.allowance_house !== undefined ? cfg.allowance_house : (cfg.allowanceHouse !== undefined ? cfg.allowanceHouse : 500000),
    allowanceChild: cfg.allowance_child !== undefined ? cfg.allowance_child : (cfg.allowanceChild !== undefined ? cfg.allowanceChild : 0),
    allowanceSafety: cfg.allowance_safety !== undefined ? cfg.allowance_safety : (cfg.allowanceSafety !== undefined ? cfg.allowanceSafety : 0),
    allowanceNight: cfg.allowance_night !== undefined ? cfg.allowance_night : (cfg.allowanceNight !== undefined ? cfg.allowanceNight : 0),
    allowanceMealNight: cfg.allowance_meal_night !== undefined ? cfg.allowance_meal_night : (cfg.allowanceMealNight !== undefined ? cfg.allowanceMealNight : 0),
    isManualNight: cfg.is_manual_night !== undefined ? Boolean(cfg.is_manual_night) : Boolean(cfg.isManualNight),
    allowancePeriod: cfg.allowance_period !== undefined ? cfg.allowance_period : (cfg.allowancePeriod !== undefined ? cfg.allowancePeriod : 0),
    allowanceOther: cfg.allowance_other !== undefined ? cfg.allowance_other : (cfg.allowanceOther !== undefined ? cfg.allowanceOther : 0),
        bonusAttendance: cfg.bonus_attendance !== undefined ? cfg.bonus_attendance : (cfg.bonusAttendance !== undefined ? cfg.bonusAttendance : 600000),
    bonusFullAttendance: cfg.bonus_full_attendance !== undefined ? cfg.bonus_full_attendance : (cfg.bonusFullAttendance !== undefined ? cfg.bonusFullAttendance : 0),
    bonusEfficiency: cfg.bonus_efficiency !== undefined ? cfg.bonus_efficiency : (cfg.bonusEfficiency !== undefined ? cfg.bonusEfficiency : 0),
    bonusQualityStar: cfg.bonus_quality_star !== undefined ? cfg.bonus_quality_star : (cfg.bonusQualityStar !== undefined ? cfg.bonusQualityStar : 0),
    bonusPerformance: cfg.bonus_performance !== undefined ? cfg.bonus_performance : (cfg.bonusPerformance !== undefined ? cfg.bonusPerformance : 0),
    bonusKPI: cfg.bonus_kpi !== undefined ? cfg.bonus_kpi : (cfg.bonusKPI !== undefined ? cfg.bonusKPI : 3050000),
    bonusRecruitment: cfg.bonus_recruitment !== undefined ? cfg.bonus_recruitment : (cfg.bonusRecruitment !== undefined ? cfg.bonusRecruitment : 0),
    isTaxExempt: cfg.is_tax_exempt !== undefined ? cfg.is_tax_exempt : (cfg.isTaxExempt !== undefined ? cfg.isTaxExempt : 1),
    bankAccount: cfg.bank_account || cfg.bankAccount || "STK: 102884878810",
    bankName: cfg.bank_name || cfg.bankName || "VietinBank"
  };
}

async function loadAllMonthsFromBackendOrStorage(year, empId) {
  const targetEmpId = empId || currentEmpId || "emp_default";
  if (isBackendConnected) {
    try {
      // 1. Tải toàn bộ chấm công 12 tháng từ CSDL cho nhân viên này
      const resp = await fetch(`${API_BASE}/api/attendance/${year}?emp_id=${encodeURIComponent(targetEmpId)}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.months) {
          for (let m = 1; m <= 12; m++) {
            if (data.months[m] && Object.keys(data.months[m]).length > 0) {
              if (targetEmpId === currentEmpId) {
                monthlyStore[m] = data.months[m];
              }
              writeAttStorage(year, m, data.months[m], targetEmpId);
            }
          }
        }
      }
      // 2. Tải toàn bộ cấu hình lương 12 tháng từ CSDL cho nhân viên này
      const cfgResp = await fetch(`${API_BASE}/api/config/${year}?emp_id=${encodeURIComponent(targetEmpId)}`);
      if (cfgResp.ok) {
        const data = await cfgResp.json();
        if (data.configs) {
          for (let m = 1; m <= 12; m++) {
            if (data.configs[m]) {
              const norm = normalizeConfig(data.configs[m]);
              if (targetEmpId === currentEmpId) {
                monthlyConfigStore[m] = norm;
              }
              writeCfgStorage(year, m, norm, targetEmpId);
            }
          }
        }
      }
    } catch (e) {
      console.warn("Lỗi tải toàn bộ năm từ backend, dùng localStorage:", e);
    }
  } else {
    // Chế độ Offline: Đồng bộ từ localStorage tách biệt của nhân viên này
    for (let m = 1; m <= 12; m++) {
      const sAtt = readAttStorage(year, m, targetEmpId);
      if (sAtt) {
        if (targetEmpId === currentEmpId) monthlyStore[m] = sAtt;
      }
      const sCfg = readCfgStorage(year, m, targetEmpId);
      if (sCfg) {
        const norm = normalizeConfig(sCfg);
        if (targetEmpId === currentEmpId) monthlyConfigStore[m] = norm;
      }
    }
  }
}

async function loadFromBackendOrStorage(month, year, empId) {
  const targetEmpId = empId || currentEmpId || "emp_default";
  if (isBackendConnected) {
    try {
      // 1. Load attendance cho nhân viên này
      const attResp = await fetch(`${API_BASE}/api/attendance/${year}/${month}?emp_id=${encodeURIComponent(targetEmpId)}`);
      if (attResp.ok) {
        const attData = await attResp.json();
        if (attData.days && Object.keys(attData.days).length > 0) {
          if (targetEmpId === currentEmpId) monthlyStore[month] = attData.days;
          writeAttStorage(year, month, attData.days, targetEmpId);
        }
      }

      // 2. Load salary config cho nhân viên này
      const cfgResp = await fetch(`${API_BASE}/api/config/${year}/${month}?emp_id=${encodeURIComponent(targetEmpId)}`);
      if (cfgResp.ok) {
        const cfg = await cfgResp.json();
        const norm = normalizeConfig(cfg);
        if (targetEmpId === currentEmpId) {
          applyConfigToInputs(norm);
          monthlyConfigStore[month] = norm;
        }
        writeCfgStorage(year, month, norm, targetEmpId);
      }
    } catch (e) {
      console.warn(`Lỗi tải từ backend cho ${targetEmpId}, dùng bộ nhớ cục bộ:`, e);
    }
  } else {
    // Load from localStorage if available
    const localAtt = readAttStorage(year, month, targetEmpId);
    if (localAtt) {
      if (targetEmpId === currentEmpId) monthlyStore[month] = localAtt;
    }
    const localCfg = readCfgStorage(year, month, targetEmpId);
    if (localCfg) {
      const norm = normalizeConfig(localCfg);
      if (targetEmpId === currentEmpId) {
        applyConfigToInputs(norm);
        monthlyConfigStore[month] = norm;
      }
    }
  }
}

function applyConfigToInputs(cfg) {
  if (!cfg) return;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };
  setVal("baseSalary", cfg.base_salary !== undefined ? cfg.base_salary : cfg.baseSalary);
  setVal("positionAllowance", cfg.pos_allowance !== undefined ? cfg.pos_allowance : cfg.positionAllowance);
  setVal("seniorityAllowance", cfg.sen_allowance !== undefined ? cfg.sen_allowance : cfg.seniorityAllowance);
  setVal("kpiCoeff", cfg.kpi_coeff !== undefined ? cfg.kpi_coeff : cfg.kpiCoeff);
  setVal("allowanceGas", cfg.allowance_gas !== undefined ? cfg.allowance_gas : cfg.allowanceGas);
  setVal("allowanceHouse", cfg.allowance_house !== undefined ? cfg.allowance_house : cfg.allowanceHouse);
  setVal("allowanceChild", cfg.allowance_child !== undefined ? cfg.allowance_child : cfg.allowanceChild);
  setVal("allowanceSafety", cfg.allowance_safety !== undefined ? cfg.allowance_safety : cfg.allowanceSafety);
  setVal("allowanceNight", cfg.allowance_night !== undefined ? cfg.allowance_night : cfg.allowanceNight);
  setVal("allowanceMealNight", cfg.allowance_meal_night !== undefined ? cfg.allowance_meal_night : cfg.allowanceMealNight);
  setVal("allowancePeriod", cfg.allowance_period !== undefined ? cfg.allowance_period : cfg.allowancePeriod);
  setVal("allowanceOther", cfg.allowance_other !== undefined ? cfg.allowance_other : cfg.allowanceOther);
    setVal("bonusAttendance", cfg.bonus_attendance !== undefined ? cfg.bonus_attendance : cfg.bonusAttendance);
  setVal("bonusFullAttendance", cfg.bonus_full_attendance !== undefined ? cfg.bonus_full_attendance : (cfg.bonusFullAttendance || 0));
  setVal("bonusEfficiency", cfg.bonus_efficiency !== undefined ? cfg.bonus_efficiency : (cfg.bonusEfficiency || 0));
  setVal("bonusQualityStar", cfg.bonus_quality_star !== undefined ? cfg.bonus_quality_star : (cfg.bonusQualityStar || 0));
  setVal("bonusPerformance", cfg.bonus_performance !== undefined ? cfg.bonus_performance : (cfg.bonusPerformance || 0));
  setVal("bonusKPI", cfg.bonus_kpi !== undefined ? cfg.bonus_kpi : cfg.bonusKPI);
  setVal("bonusRecruitment", cfg.bonus_recruitment !== undefined ? cfg.bonus_recruitment : (cfg.bonusRecruitment || 0));
  setVal("bankAccount", cfg.bank_account || cfg.bankAccount);
  setVal("bankName", cfg.bank_name || cfg.bankName);
  const taxEx = (cfg.is_tax_exempt !== undefined) ? cfg.is_tax_exempt : (cfg.isTaxExempt !== undefined ? cfg.isTaxExempt : 1);
  if (document.getElementById("taxExemptToggle")) {
    document.getElementById("taxExemptToggle").checked = (taxEx == 1);
  }

  // Cập nhật lại config store cho tháng này
  saveCurrentMonthInputsToConfigStore();
}

function collectConfigPayload() {
  return {
    emp_id: currentEmpId,
    year: currentYear,
    month: currentMonth,
    base_salary: parseVal(document.getElementById("baseSalary").value),
    pos_allowance: parseVal(document.getElementById("positionAllowance").value),
    sen_allowance: parseVal(document.getElementById("seniorityAllowance").value),
    kpi_coeff: parseVal(document.getElementById("kpiCoeff").value),
    allowance_gas: parseVal(document.getElementById("allowanceGas").value),
    allowance_house: parseVal(document.getElementById("allowanceHouse").value),
    allowance_child: parseVal(document.getElementById("allowanceChild").value),
    allowance_safety: parseVal(document.getElementById("allowanceSafety").value),
    allowance_night: parseVal(document.getElementById("allowanceNight").value),
    allowance_meal_night: parseVal(document.getElementById("allowanceMealNight").value),
    allowance_period: parseVal(document.getElementById("allowancePeriod").value),
    allowance_other: parseVal(document.getElementById("allowanceOther").value),
    bonus_attendance: parseVal(document.getElementById("bonusAttendance").value),
    bonus_full_attendance: parseVal(document.getElementById("bonusFullAttendance") ? document.getElementById("bonusFullAttendance").value : 0),
    bonus_efficiency: parseVal(document.getElementById("bonusEfficiency") ? document.getElementById("bonusEfficiency").value : 0),
    bonus_quality_star: parseVal(document.getElementById("bonusQualityStar") ? document.getElementById("bonusQualityStar").value : 0),
    bonus_performance: parseVal(document.getElementById("bonusPerformance") ? document.getElementById("bonusPerformance").value : 0),
    bonus_kpi: parseVal(document.getElementById("bonusKPI").value),
    bonus_recruitment: parseVal(document.getElementById("bonusRecruitment") ? document.getElementById("bonusRecruitment").value : 0),
    is_tax_exempt: (document.getElementById("taxExemptToggle") && document.getElementById("taxExemptToggle").checked) ? 1 : 0,
    bank_account: document.getElementById("bankAccount").value,
    bank_name: document.getElementById("bankName").value
  };
}

async function saveCurrentMonthToBackend(silent = false, empId) {
  const targetEmpId = empId || currentEmpId || "emp_default";
  const snapYear = currentYear;
  const snapMonth = currentMonth;
  const snapDays = JSON.parse(JSON.stringify(monthlyStore[snapMonth] || {}));

  // Lưu vào localStorage tách biệt theo nhân viên (dùng snapYear/snapMonth để không bị lệch khi đổi năm/tháng)
  writeAttStorage(snapYear, snapMonth, snapDays, targetEmpId);
  const cfgPayload = collectConfigPayload();
  cfgPayload.emp_id = targetEmpId;
  writeCfgStorage(snapYear, snapMonth, cfgPayload, targetEmpId);

  // Sync vào allYearsStore và employeesDataStore
  saveYearToMemoryAndStorage(snapYear);

  if (!isBackendConnected) {
    if (!silent) showToast("Đã lưu dữ liệu vào trình duyệt (Offline)", "info");
    return;
  }

  try {
    // 1. Save attendance to SQLite with emp_id
    const attResp = await fetch(`${API_BASE}/api/attendance/${snapYear}/${snapMonth}?emp_id=${encodeURIComponent(targetEmpId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        emp_id: targetEmpId,
        year: snapYear,
        month: snapMonth,
        days: snapDays
      })
    });

    // 2. Save salary config to SQLite with emp_id
    const cfgResp = await fetch(`${API_BASE}/api/config/${snapYear}/${snapMonth}?emp_id=${encodeURIComponent(targetEmpId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfgPayload)
    });

    if (attResp.ok && cfgResp.ok) {
      if (!silent) showToast(`✅ Đã lưu Tháng ${snapMonth}/${snapYear} vào CSDL SQLite!`);
    } else {
      if (!silent) showToast("Có lỗi khi lưu vào backend", "info");
    }
  } catch (e) {
    console.error("Lỗi lưu backend:", e);
    if (!silent) showToast("Không kết nối được backend, đã lưu vào trình duyệt", "info");
  }
}

function triggerAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    saveCurrentMonthToBackend(true);
    // Tự động đồng bộ ngay lập tức lên Firebase Realtime Cloud
    if (typeof triggerFirebaseAutoSync === "function") triggerFirebaseAutoSync();
  }, 1000);
}

// Button "Lưu CSDL"
document.getElementById("btnSaveToDB").addEventListener("click", () => {
  saveCurrentMonthToBackend(false);
});

// ========================================================
// FIREBASE REALTIME CLOUD SYNC (TỰ ĐỘNG ĐỒNG BỘ MÁY TÍNH & ĐIỆN THOẠI)
// ========================================================
const FIREBASE_DB_URL = "https://bangcong-463ae-default-rtdb.firebaseio.com/bangcong_data.json";

let firebaseSyncTimer = null;
let firebaseEventSource = null;
let empSessionEventSource = null;
let empSessionChannel = null;
let cloudGoldDataCache = {};
let cloudFinanceDataCache = {};
let cloudDeletedYearMonthsCache = {};

function applyDeletedYearMonthsFromCloud(deletedMap) {
  if (!deletedMap || typeof deletedMap !== "object") return;
  cloudDeletedYearMonthsCache = Object.assign({}, deletedMap);
  const appliedTs = parseInt(localStorage.getItem("app_last_cleanup_ts") || "0", 10) || 0;
  let maxTs = appliedTs;
  Object.keys(deletedMap).forEach(key => {
    const ts = parseInt(deletedMap[key], 10) || 0;
    if (ts <= appliedTs) return;
    if (ts > maxTs) maxTs = ts;
    const parts = key.split("__");
    if (parts.length !== 3) return;
    const empId = parts[0];
    const yNum = parseInt(parts[1], 10);
    const mNum = parseInt(parts[2], 10);
    if (!empId || isNaN(yNum) || isNaN(mNum)) return;
    try {
      localStorage.removeItem(getAttStorageKey(yNum, mNum, empId));
      if (empId === "emp_default") localStorage.removeItem(`att_${yNum}_${mNum}`);
    } catch (e) {}
    if (employeesDataStore[empId]?.years?.[yNum]?.attendance) {
      delete employeesDataStore[empId].years[yNum].attendance[mNum];
      try { localStorage.setItem("emp_data_" + empId, JSON.stringify(employeesDataStore[empId])); } catch (e) {}
    }
    if (empId === currentEmpId && allYearsStore[yNum]?.attendance) {
      delete allYearsStore[yNum].attendance[mNum];
    }
    if (empId === currentEmpId && yNum === currentYear && monthlyStore) {
      delete monthlyStore[mNum];
    }
  });
  if (maxTs > appliedTs) {
    try { localStorage.setItem("app_last_cleanup_ts", String(maxTs)); } catch (e) {}
  }
}

function updateCloudBadge(online, text) {
  const badge = document.getElementById("backendStatusBadge");
  if (!badge) return;
  const shortLabel = online ? "Đã đồng bộ" : "Ngoại tuyến";
  if (online) {
    badge.className = "inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md text-[#059669] bg-emerald-50/70 border border-emerald-200/80";
    badge.title = text || "Firebase Realtime (Đồng bộ tự động)";
    badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-[#059669]"></span><span class="hidden sm:inline">${shortLabel}</span>`;
  } else {
    badge.className = "inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md text-[#B45309] bg-amber-50/70 border border-amber-200/80";
    badge.title = text || "Chế độ Offline";
    badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-[#D97706]"></span><span class="hidden sm:inline">${shortLabel}</span>`;
  }
}

async function pushToFirebase(silent = false) {
  if (isSwitchingYear) return false;
  try {
    saveCurrentEmployeeData();
    saveYearToMemoryAndStorage(currentYear);
    const appliedCleanupTs = parseInt(localStorage.getItem("app_last_cleanup_ts") || "0", 10) || 0;

    // Đồng bộ đầy đủ dữ liệu của TẤT CẢ nhân viên trong employeesList vào employeesDataStore
    employeesList.forEach(emp => {
      const eId = emp.id;
      if (!employeesDataStore[eId]) {
        employeesDataStore[eId] = { profile: emp, years: {} };
      }
      employeesDataStore[eId].profile = emp;
      if (!employeesDataStore[eId].years) {
        employeesDataStore[eId].years = {};
      }
      // Helper kiểm tra tháng có dữ liệu chấm công thật (tránh tháng trống ghi đè tháng đã có công)
      const monthHasRealWork = (mObj) => {
        if (!mObj || typeof mObj !== "object") return false;
        const vals = Array.isArray(mObj) ? mObj : Object.values(mObj);
        return vals.some(d => d && typeof d === "object" && (
          (d.actual !== "" && d.actual !== null && d.actual !== undefined && d.actual !== 0) ||
          (d.ot130 !== "" && d.ot130 !== null && d.ot130 !== undefined && d.ot130 !== 0) ||
          (d.ot150 !== "" && d.ot150 !== null && d.ot150 !== undefined && d.ot150 !== 0) ||
          (d.ot200 !== "" && d.ot200 !== null && d.ot200 !== undefined && d.ot200 !== 0) ||
          (d.ot210 !== "" && d.ot210 !== null && d.ot210 !== undefined && d.ot210 !== 0) ||
          (d.ot270 !== "" && d.ot270 !== null && d.ot270 !== undefined && d.ot270 !== 0) ||
          (d.ot300 !== "" && d.ot300 !== null && d.ot300 !== undefined && d.ot300 !== 0) ||
          (d.ot390 !== "" && d.ot390 !== null && d.ot390 !== undefined && d.ot390 !== 0) ||
          (d.notes && typeof d.notes === "object" && Object.keys(d.notes).length > 0) ||
          d.leave
        ));
      };

      // Nạp các năm từ localStorage nếu trong memory chưa có (không dùng tháng trống ghi đè tháng có dữ liệu)
      const yearsList = getAvailableYearsList();
      yearsList.forEach(y => {
        if (!employeesDataStore[eId].years[y]) {
          employeesDataStore[eId].years[y] = { attendance: {}, configs: {} };
        }
        if (!employeesDataStore[eId].years[y].attendance) {
          employeesDataStore[eId].years[y].attendance = {};
        }
        if (!employeesDataStore[eId].years[y].configs) {
          employeesDataStore[eId].years[y].configs = {};
        }
        for (let m = 1; m <= 12; m++) {
          const delTs = parseInt(cloudDeletedYearMonthsCache[`${eId}__${y}__${m}`] || "0", 10) || 0;
          const isStaleDeleted = delTs > appliedCleanupTs;
          const sAtt = isStaleDeleted ? null : readAttStorage(y, m, eId);
          const existingAtt = employeesDataStore[eId].years[y].attendance[m];
          if (sAtt && Object.keys(sAtt).length > 0) {
            if (monthHasRealWork(sAtt) || !monthHasRealWork(existingAtt)) {
              employeesDataStore[eId].years[y].attendance[m] = sAtt;
            }
          }
          const sCfg = readCfgStorage(y, m, eId);
          if (sCfg) {
            employeesDataStore[eId].years[y].configs[m] = sCfg;
          }
        }
      });
    });

    // Gom dữ liệu Quản Lý Mua Vàng & Quản Lý Thu Chi: luôn bảo toàn bản từ Cloud nếu máy hiện tại chưa có
    const goldDataMap = Object.assign({}, cloudGoldDataCache);
    const financeDataMap = Object.assign({}, cloudFinanceDataCache);
    employeesList.forEach(emp => {
      try {
        const gRaw = localStorage.getItem("gold_data_" + emp.id);
        if (gRaw) {
          const gObj = JSON.parse(gRaw);
          if (gObj && typeof gObj === "object") goldDataMap[emp.id] = gObj;
        }
      } catch (e) {}
      try {
        const fRaw = localStorage.getItem("finance_data_" + emp.id);
        if (fRaw) {
          const fObj = JSON.parse(fRaw);
          if (fObj && typeof fObj === "object") {
            // Nếu bản local chưa có monthlyPlans nhưng bản Cloud đang có, giữ lại monthlyPlans của Cloud
            const prevCloudF = cloudFinanceDataCache[emp.id];
            if (prevCloudF && prevCloudF.monthlyPlans && Object.keys(prevCloudF.monthlyPlans).length > 0 &&
                (!fObj.monthlyPlans || Object.keys(fObj.monthlyPlans).length === 0)) {
              fObj.monthlyPlans = prevCloudF.monthlyPlans;
            }
            financeDataMap[emp.id] = fObj;
          }
        }
      } catch (e) {}
    });

    const payload = {
      updatedAt: Date.now(),
      version: "2.2_safe_patch_sync",
      currentYear: currentYear,
      currentEmpId: currentEmpId,
      employees: employeesList,
      employeesData: employeesDataStore,
      adminPassHash: getStoredAdminPassHash(),
      adminRecoveryHash: getStoredAdminRecoveryHash()
    };
    if (Object.keys(goldDataMap).length > 0) payload.goldData = goldDataMap;
    if (Object.keys(financeDataMap).length > 0) payload.financeData = financeDataMap;

    const resp = await fetch(FIREBASE_DB_URL, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (resp.ok) {
      localStorage.setItem("firebase_last_push_time", payload.updatedAt.toString());
      updateCloudBadge(true, "Firebase Realtime (Đồng bộ tức thì)");
      if (!silent) showToast("☁️ Đã đồng bộ toàn bộ dữ liệu nhân viên lên Cloud!");
      return true;
    }
  } catch (err) {
    console.warn("Lỗi push Firebase:", err);
    updateCloudBadge(false, "Chế độ Offline");
    if (!silent) showToast("Không thể kết nối Firebase Cloud, dữ liệu đã lưu trong máy", "info");
  }
  return false;
}

function normalizeFirebaseNumericMap(objOrArr) {
  if (!objOrArr) return {};
  if (Array.isArray(objOrArr)) {
    const out = {};
    for (let i = 0; i < objOrArr.length; i++) {
      if (objOrArr[i] !== null && objOrArr[i] !== undefined) out[i] = objOrArr[i];
    }
    return out;
  }
  return objOrArr;
}

function normalizeFirebaseEmployeeData(empData) {
  if (!empData || typeof empData !== "object") return { years: {} };
  const years = empData.years && typeof empData.years === "object" ? empData.years : {};
  Object.keys(years).forEach(yStr => {
    const yObj = years[yStr];
    if (!yObj || typeof yObj !== "object") return;
    if (yObj.attendance) {
      const attMap = normalizeFirebaseNumericMap(yObj.attendance);
      Object.keys(attMap).forEach(m => {
        attMap[m] = normalizeFirebaseNumericMap(attMap[m]);
      });
      yObj.attendance = attMap;
    }
    if (yObj.configs) {
      yObj.configs = normalizeFirebaseNumericMap(yObj.configs);
    }
  });
  empData.years = years;
  return empData;
}

async function pullFromFirebase(silent = false) {
  try {
    const resp = await fetch(`${FIREBASE_DB_URL}?nocache=${Date.now()}`);
    if (!resp.ok) return false;

    const data = await resp.json();
    if (!data) {
      await pushToFirebase(true);
      updateCloudBadge(true, "Firebase Realtime (Đồng bộ tức thì)");
      return true;
    }

    if (data.adminPassHash && typeof data.adminPassHash === "string") {
      try { localStorage.setItem("app_admin_pass_hash", data.adminPassHash); } catch (e) {}
    }
    if (typeof data.adminRecoveryHash === "string") {
      try {
        if (data.adminRecoveryHash) localStorage.setItem("app_admin_recovery_hash", data.adminRecoveryHash);
        else localStorage.removeItem("app_admin_recovery_hash");
      } catch (e) {}
    }

    // 1. Đồng bộ danh sách nhân viên
    if (data.employees && Array.isArray(data.employees) && data.employees.length > 0) {
      employeesList = data.employees;
      employeesList.forEach(emp => {
        if (!emp.cardId) {
          if (emp.id === "emp_default") emp.cardId = "1028";
          else emp.cardId = "NV" + (emp.id.replace(/\D/g, "").slice(-4) || "0001");
        }
      });
      window.employeesList = employeesList;
      try { localStorage.setItem("app_employees_list", JSON.stringify(employeesList)); } catch (e) {}
    }

    // 2. Đồng bộ dữ liệu đa nhân viên (BIỆT LẬP 100% THEO empId, chuẩn hóa Array -> Object từ Firebase)
    if (data.employeesData && typeof data.employeesData === "object") {
      Object.keys(data.employeesData).forEach(empId => {
        const cleanEmpData = normalizeFirebaseEmployeeData(data.employeesData[empId]);
        employeesDataStore[empId] = cleanEmpData;
        try {
          localStorage.setItem("emp_data_" + empId, JSON.stringify(cleanEmpData));
          // Lưu riêng biệt từng tháng của nhân viên này vào scoped localStorage
          const eYears = cleanEmpData.years;
          if (eYears && typeof eYears === "object") {
            Object.keys(eYears).forEach(yStr => {
              const yNum = parseInt(yStr);
              if (!isNaN(yNum)) {
                addAvailableYear(yNum);
                const yObj = eYears[yStr];
                if (yObj && yObj.attendance) {
                  for (let m = 1; m <= 12; m++) {
                    if (yObj.attendance[m]) writeAttStorage(yNum, m, yObj.attendance[m], empId);
                  }
                }
                if (yObj && yObj.configs) {
                  for (let m = 1; m <= 12; m++) {
                    if (yObj.configs[m]) writeCfgStorage(yNum, m, yObj.configs[m], empId);
                  }
                }
              }
            });
          }
        } catch (e) {}
      });
    }
    if (data.deletedYearMonths && typeof data.deletedYearMonths === "object") {
      applyDeletedYearMonthsFromCloud(data.deletedYearMonths);
    }

    // 2b. Đồng bộ dữ liệu Quản Lý Mua Vàng & Quản Lý Thu Chi theo từng nhân viên
    if (data.goldData && typeof data.goldData === "object") {
      cloudGoldDataCache = Object.assign({}, data.goldData);
      Object.keys(data.goldData).forEach(empId => {
        try { localStorage.setItem("gold_data_" + empId, JSON.stringify(data.goldData[empId])); } catch (e) {}
      });
    }
    if (data.financeData && typeof data.financeData === "object") {
      cloudFinanceDataCache = Object.assign({}, data.financeData);
      Object.keys(data.financeData).forEach(empId => {
        try { localStorage.setItem("finance_data_" + empId, JSON.stringify(data.financeData[empId])); } catch (e) {}
      });
    }

    // 3. Xác định nhân viên đang xem hiện tại
    if (currentAuthRole === "employee" && currentAuthEmpId) {
      currentEmpId = currentAuthEmpId;
    } else if (!employeesList.some(e => e.id === currentEmpId)) {
      currentEmpId = (data.currentEmpId && employeesList.some(e => e.id === data.currentEmpId))
        ? data.currentEmpId
        : employeesList[0].id;
      try { localStorage.setItem("app_current_emp_id", currentEmpId); } catch (e) {}
    }

    // 4. Chỉ nạp dữ liệu của đúng nhân viên đang mở (currentEmpId)
    loadEmployeeData(currentEmpId);
    renderEmployeeSelect();
    loadConfigStoreToInputs(currentMonth);
    renderUnifiedTable();
    recalculateMonth();
    renderYearSummary();
    renderMultiYearSummary();

    localStorage.setItem("firebase_last_push_time", (data.updatedAt || Date.now()).toString());
    updateCloudBadge(true, "Firebase Realtime (Đồng bộ tức thì)");
    if (!silent) showToast("✅ Đã đồng bộ dữ liệu đa nhân viên từ Firebase Cloud!");
    return true;

  } catch (err) {
    console.warn("Lỗi pull Firebase:", err);
    updateCloudBadge(false, "Chế độ Offline");
  }
  return false;
}

function triggerFirebaseAutoSync() {
  clearTimeout(firebaseSyncTimer);
  firebaseSyncTimer = setTimeout(() => {
    pushToFirebase(true);
  }, 1000); // 1 giây sau lần sửa cuối là tự đẩy lên Cloud
}

// Lắng nghe sự thay đổi theo thời gian thực (Realtime Server-Sent Events)
function listenFirebaseRealtime() {
  try {
    if (firebaseEventSource) firebaseEventSource.close();
    firebaseEventSource = new EventSource(FIREBASE_DB_URL);
    firebaseEventSource.addEventListener("put", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg && msg.path === "/" && msg.data) {
          const cloud = msg.data;
          const myLastPush = parseInt(localStorage.getItem("firebase_last_push_time") || "0");
          // Nếu thay đổi đến từ thiết bị khác (chênh lệch thời gian trên 1500ms)
          if (cloud.updatedAt && Math.abs(cloud.updatedAt - myLastPush) > 1500) {
            if (cloud.adminPassHash && typeof cloud.adminPassHash === "string") {
              try { localStorage.setItem("app_admin_pass_hash", cloud.adminPassHash); } catch (e) {}
            }
            if (typeof cloud.adminRecoveryHash === "string") {
              try {
                if (cloud.adminRecoveryHash) localStorage.setItem("app_admin_recovery_hash", cloud.adminRecoveryHash);
                else localStorage.removeItem("app_admin_recovery_hash");
              } catch (e) {}
            }
            if (cloud.employees && Array.isArray(cloud.employees) && cloud.employees.length > 0) {
              employeesList = cloud.employees;
              employeesList.forEach(emp => {
                if (!emp.cardId) {
                  if (emp.id === "emp_default") emp.cardId = "1028";
                  else emp.cardId = "NV" + (emp.id.replace(/\D/g, "").slice(-4) || "0001");
                }
              });
              window.employeesList = employeesList;
              try { localStorage.setItem("app_employees_list", JSON.stringify(employeesList)); } catch (e) {}
            }

            if (cloud.employeesData && typeof cloud.employeesData === "object") {
              Object.keys(cloud.employeesData).forEach(empId => {
                const cleanEmpData = normalizeFirebaseEmployeeData(cloud.employeesData[empId]);
                employeesDataStore[empId] = cleanEmpData;
                try {
                  localStorage.setItem("emp_data_" + empId, JSON.stringify(cleanEmpData));
                  const eYears = cleanEmpData.years;
                  if (eYears && typeof eYears === "object") {
                    Object.keys(eYears).forEach(yStr => {
                      const yNum = parseInt(yStr);
                      if (!isNaN(yNum)) {
                        addAvailableYear(yNum);
                        const yObj = eYears[yStr];
                        if (yObj && yObj.attendance) {
                          for (let m = 1; m <= 12; m++) {
                            if (yObj.attendance[m]) writeAttStorage(yNum, m, yObj.attendance[m], empId);
                          }
                        }
                        if (yObj && yObj.configs) {
                          for (let m = 1; m <= 12; m++) {
                            if (yObj.configs[m]) writeCfgStorage(yNum, m, yObj.configs[m], empId);
                          }
                        }
                      }
                    });
                  }
                } catch (e) {}
              });
            }
            if (cloud.deletedYearMonths && typeof cloud.deletedYearMonths === "object") {
              applyDeletedYearMonthsFromCloud(cloud.deletedYearMonths);
            }

            if (cloud.goldData && typeof cloud.goldData === "object") {
              cloudGoldDataCache = Object.assign({}, cloud.goldData);
              Object.keys(cloud.goldData).forEach(empId => {
                try { localStorage.setItem("gold_data_" + empId, JSON.stringify(cloud.goldData[empId])); } catch (e) {}
              });
              if (typeof window.GoldApp !== "undefined" && currentView === "gold") {
                window.GoldApp.reloadForCurrentEmployee();
              }
            }
            if (cloud.financeData && typeof cloud.financeData === "object") {
              cloudFinanceDataCache = Object.assign({}, cloud.financeData);
              Object.keys(cloud.financeData).forEach(empId => {
                try { localStorage.setItem("finance_data_" + empId, JSON.stringify(cloud.financeData[empId])); } catch (e) {}
              });
              if (typeof window.FinanceApp !== "undefined" && currentView === "finance") {
                window.FinanceApp.reloadForCurrentEmployee();
              }
            }

            // Nạp lại dữ liệu cho ĐÚNG nhân viên đang mở trên thiết bị này
            loadEmployeeData(currentEmpId);
            renderEmployeeSelect();
            loadConfigStoreToInputs(currentMonth);
            renderUnifiedTable();
            recalculateMonth();
            renderYearSummary();
            renderMultiYearSummary();
            showToast("⚡ Dữ liệu vừa được cập nhật từ thiết bị khác!");
          }
        }
      } catch (err) {
        console.warn("Lỗi xử lý Realtime Firebase:", err);
      }
    });
    firebaseEventSource.onopen = () => {
      updateCloudBadge(true, "Firebase Realtime (Đồng bộ tức thì)");
    };
    firebaseEventSource.onerror = () => {
      // Tự động kết nối lại ngầm
    };
  } catch (err) {
    console.warn("Lỗi kết nối EventSource:", err);
  }
}

// ========================================================
// ĐIỀU KHIỂN GIAO DIỆN RESPONSIVE MOBILE & DESKTOP
// ========================================================
let currentMobileViewMode = "attendance"; // 'attendance' | 'salary' | 'both'

function setMobileViewMode(mode) {
  currentMobileViewMode = mode;
  const colAtt = document.getElementById("colAttendance");
  const colSal = document.getElementById("colSalary");
  const btnAtt = document.getElementById("btnMobileShowAttendance");
  const btnSal = document.getElementById("btnMobileShowSalary");
  const btnBoth = document.getElementById("btnMobileShowBoth");
  const jumpText = document.getElementById("mobileJumpBtnText");
  const jumpIcon = document.getElementById("mobileJumpBtnIcon");

  if (!colAtt || !colSal) return;

  const activeClasses = ["bg-white", "text-[#0F172A]", "font-semibold", "shadow-2xs"];
  const inactiveClasses = ["text-[#64748B]", "font-medium", "hover:text-[#0F172A]"];

  function styleBtn(btn, isActive) {
    if (!btn) return;
    if (isActive) {
      btn.classList.add(...activeClasses);
      btn.classList.remove(...inactiveClasses);
    } else {
      btn.classList.remove(...activeClasses);
      btn.classList.add(...inactiveClasses);
    }
  }

  if (mode === "attendance") {
    colAtt.classList.remove("hidden");
    colSal.classList.add("hidden");
    styleBtn(btnAtt, true);
    styleBtn(btnSal, false);
    styleBtn(btnBoth, false);
    if (jumpText) jumpText.innerText = "Xem Lương";
    if (jumpIcon) jumpIcon.className = "fa-solid fa-arrow-right";
  } else if (mode === "salary") {
    colAtt.classList.add("hidden");
    colSal.classList.remove("hidden");
    styleBtn(btnAtt, false);
    styleBtn(btnSal, true);
    styleBtn(btnBoth, false);
    if (jumpText) jumpText.innerText = "Chấm Công";
    if (jumpIcon) jumpIcon.className = "fa-solid fa-arrow-left";
  } else { // both
    colAtt.classList.remove("hidden");
    colSal.classList.remove("hidden");
    styleBtn(btnAtt, false);
    styleBtn(btnSal, false);
    styleBtn(btnBoth, true);
    if (jumpText) jumpText.innerText = "Xem Lương";
    if (jumpIcon) jumpIcon.className = "fa-solid fa-arrow-down";
  }
}

function setupMobileResponsiveControls() {
  const btnAtt = document.getElementById("btnMobileShowAttendance");
  const btnSal = document.getElementById("btnMobileShowSalary");
  const btnBoth = document.getElementById("btnMobileShowBoth");
  const btnJump = document.getElementById("btnMobileJumpToSalary");

  if (btnAtt) btnAtt.addEventListener("click", () => setMobileViewMode("attendance"));
  if (btnSal) btnSal.addEventListener("click", () => setMobileViewMode("salary"));
  if (btnBoth) btnBoth.addEventListener("click", () => setMobileViewMode("both"));

  if (btnJump) {
    btnJump.addEventListener("click", () => {
      if (window.innerWidth < 1280) {
        if (currentMobileViewMode === "attendance") {
          setMobileViewMode("salary");
          window.scrollTo({ top: 120, behavior: "smooth" });
        } else {
          setMobileViewMode("attendance");
          window.scrollTo({ top: 120, behavior: "smooth" });
        }
      } else {
        const colSal = document.getElementById("colSalary");
        if (colSal) colSal.scrollIntoView({ behavior: "smooth" });
      }
    });
  }

  // Handle screen resize across the 1280px (xl) breakpoint
  window.addEventListener("resize", () => {
    if (window.innerWidth >= 1280) {
      const colAtt = document.getElementById("colAttendance");
      const colSal = document.getElementById("colSalary");
      if (colAtt) colAtt.classList.remove("hidden");
      if (colSal) colSal.classList.remove("hidden");
    } else {
      setMobileViewMode(currentMobileViewMode);
    }
  });

  // Default mode on init for small screens: show Attendance
  if (window.innerWidth < 1280) {
    setMobileViewMode("attendance");
  }
}

function syncMonthYearUI() {
  const selMonth = document.getElementById("selectMonth");
  if (selMonth) selMonth.value = String(currentMonth);
  const inputYear = document.getElementById("inputYear");
  if (inputYear) inputYear.value = String(currentYear);
  const selectYearSummary = document.getElementById("selectYearSummary");
  if (selectYearSummary) selectYearSummary.value = String(currentYear);
  const summaryLabel = document.getElementById("summaryYearLabel");
  if (summaryLabel) summaryLabel.innerText = String(currentYear);
}

let _lastRealtimeDay = _initialNow.getDate();
let _lastRealtimeMonth = _initialNow.getMonth() + 1;
let _lastRealtimeYear = _initialNow.getFullYear();

function startRealtimeMonthSync() {
  const checkRollover = async () => {
    const now = new Date();
    const realD = now.getDate();
    const realM = now.getMonth() + 1;
    const realY = now.getFullYear();

    if (realM !== _lastRealtimeMonth || realY !== _lastRealtimeYear) {
      const wasViewingRealtime = (currentMonth === _lastRealtimeMonth && currentYear === _lastRealtimeYear);
      _lastRealtimeDay = realD;
      _lastRealtimeMonth = realM;
      _lastRealtimeYear = realY;

      if (wasViewingRealtime) {
        if (realY !== currentYear && typeof window.switchYear === "function") {
          await window.switchYear(realY);
        }
        if (realM !== currentMonth && typeof window.goToMonth === "function") {
          window.goToMonth(realM);
        }
        syncMonthYearUI();
        showToast(`📅 Đã tự động chuyển sang Tháng ${realM}/${realY} theo thời gian thực!`);
      } else {
        renderUnifiedTable();
      }
      return;
    }

    if (realD !== _lastRealtimeDay) {
      _lastRealtimeDay = realD;
      if (currentMonth === realM && currentYear === realY) {
        renderUnifiedTable();
      }
    }
  };

  setInterval(checkRollover, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkRollover();
  });
  window.addEventListener("focus", checkRollover);
}

function setupGoldPermissionControls() {
  const modal = document.getElementById("modalGoldPerm");
  const listEl = document.getElementById("goldPermList");
  const btnOpen = document.getElementById("btnGoldPermModal");
  const btnClose = document.getElementById("btnCloseGoldPerm");
  const btnCancel = document.getElementById("btnCancelGoldPerm");
  const btnSave = document.getElementById("btnSaveGoldPerm");
  if (!modal || !listEl || !btnOpen) return;

  const closeModal = () => modal.classList.add("hidden");

  btnOpen.addEventListener("click", () => {
    if (currentAuthRole !== "admin") return;
    listEl.innerHTML = employeesList.map(emp => `
      <div class="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white border border-[#E2E8F0]">
        <div class="min-w-0">
          <div class="font-semibold text-[#0F172A] truncate">${emp.name}</div>
          <div class="text-[11px] text-[#64748B] num-font">MST: ${emp.cardId || "---"}</div>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <label class="flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-[#B45309]">
            <input type="checkbox" class="gold-perm-chk w-4 h-4 accent-[#B45309]" data-emp-id="${emp.id}" ${emp.allowGold ? "checked" : ""}> Vàng
          </label>
          <label class="flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-[#0F766E]">
            <input type="checkbox" class="finance-perm-chk w-4 h-4 accent-[#0F766E]" data-emp-id="${emp.id}" ${emp.allowFinance ? "checked" : ""}> Thu Chi
          </label>
        </div>
      </div>
    `).join("");
    modal.classList.remove("hidden");
  });

  if (btnClose) btnClose.addEventListener("click", closeModal);
  if (btnCancel) btnCancel.addEventListener("click", closeModal);
  if (btnSave) {
    btnSave.addEventListener("click", () => {
      listEl.querySelectorAll(".gold-perm-chk").forEach(chk => {
        const id = chk.getAttribute("data-emp-id");
        const emp = employeesList.find(e => e.id === id);
        if (emp) emp.allowGold = chk.checked;
      });
      listEl.querySelectorAll(".finance-perm-chk").forEach(chk => {
        const id = chk.getAttribute("data-emp-id");
        const emp = employeesList.find(e => e.id === id);
        if (emp) emp.allowFinance = chk.checked;
      });
      try {
        localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
      } catch (e) {}
      applyAuthUI();
      triggerFirebaseAutoSync();
      closeModal();
      showToast("✅ Đã cập nhật phân quyền Mua Vàng & Thu Chi!");
    });
  }
}

function setupAdminSecurityControls() {
  const modal = document.getElementById("modalAdminSecurity");
  const btnOpen = document.getElementById("btnAdminSecurityModal");
  const btnClose = document.getElementById("btnCloseAdminSec");
  const btnCancel = document.getElementById("btnCancelAdminSec");
  const form = document.getElementById("formAdminSecurity");
  const errEl = document.getElementById("secPassError");
  if (!modal || !btnOpen || !form) return;

  const closeModal = () => {
    modal.classList.add("hidden");
    form.reset();
    if (errEl) errEl.classList.add("hidden");
  };

  btnOpen.addEventListener("click", () => {
    if (currentAuthRole !== "admin") return;
    if (errEl) errEl.classList.add("hidden");
    modal.classList.remove("hidden");
  });
  if (btnClose) btnClose.addEventListener("click", closeModal);
  if (btnCancel) btnCancel.addEventListener("click", closeModal);

  const btnGenRec = document.getElementById("btnGenRecoveryKey");
  const recDisplayBox = document.getElementById("secRecoveryBox");
  if (btnGenRec && recDisplayBox) {
    btnGenRec.addEventListener("click", async () => {
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const seg = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
      const code = `BC-${seg()}-${seg()}`;
      const recHash = await hashAdminPassword(code);
      localStorage.setItem("app_admin_recovery_hash", recHash);
      if (isBackendConnected) {
        try {
          await fetch(`${API_BASE}/api/auth/admin-change-pass`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ current_hash: getStoredAdminPassHash(), new_hash: getStoredAdminPassHash(), recovery_hash: recHash })
          });
        } catch (e) {}
      }
      await pushToFirebase(true);
      recDisplayBox.innerText = `Hãy lưu lại mã này (chỉ hiện 1 lần): ${code}`;
      recDisplayBox.classList.remove("hidden");
      showToast("🔑 Đã tạo Mã Khôi Phục Khẩn Cấp mới!");
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cur = document.getElementById("secCurrentPass")?.value.trim() || "";
    const nw = document.getElementById("secNewPass")?.value.trim() || "";
    const cf = document.getElementById("secConfirmPass")?.value.trim() || "";

    const showErr = (msg) => {
      if (errEl) {
        errEl.innerText = msg;
        errEl.classList.remove("hidden");
      }
    };

    const curHash = await hashAdminPassword(cur);
    const curUpperHash = await hashAdminPassword(cur.toUpperCase());
    const storedPassHash = getStoredAdminPassHash();
    const storedRecHash = getStoredAdminRecoveryHash();
    const isFixedKey = (curHash === FIXED_ADMIN_PASSKEY_HASH);
    const isTempRec = Boolean(storedRecHash && (curHash === storedRecHash || curUpperHash === storedRecHash));
    const isAuthorized = (curHash === storedPassHash) || isFixedKey || isTempRec;

    if (!isAuthorized) {
      showErr("Mật khẩu hiện tại hoặc Mã Khôi Phục không chính xác!");
      return;
    }
    if (nw.length < 6) {
      showErr("Mật khẩu mới phải có ít nhất 6 ký tự!");
      return;
    }
    if (nw !== cf) {
      showErr("Mật khẩu xác nhận không khớp!");
      return;
    }

    const newHash = await hashAdminPassword(nw);
    localStorage.setItem("app_admin_pass_hash", newHash);
    localStorage.setItem("app_admin_login_at", String(Date.now()));
    if (isTempRec) {
      localStorage.removeItem("app_admin_recovery_hash");
    }
    if (isBackendConnected) {
      try {
        await fetch(`${API_BASE}/api/auth/admin-change-pass`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ current_hash: isTempRec ? storedRecHash : curHash, new_hash: newHash, recovery_hash: isTempRec ? "" : (getStoredAdminRecoveryHash() || null) })
        });
      } catch (e) {}
    }
    await pushToFirebase(true);
    closeModal();
    showToast("🔐 Đã cập nhật mật khẩu Admin bảo mật (SHA-256) và đồng bộ Cloud!");
  });
}

// Khôi phục tháng / năm / tab đang xem sau khi Admin đổi nhân viên (trang đã reload)
async function restoreStateAfterEmployeeSwitch() {
  let st = null;
  try {
    const raw = sessionStorage.getItem("after_switch_state");
    if (!raw) return;
    sessionStorage.removeItem("after_switch_state");
    st = JSON.parse(raw);
  } catch (e) { return; }
  if (!st) return;

  const y = parseInt(st.year, 10);
  const m = parseInt(st.month, 10);
  if (y && y !== currentYear && typeof window.switchYear === "function") {
    await window.switchYear(y);
  }
  if (m >= 1 && m <= 12 && m !== currentMonth && typeof window.goToMonth === "function") {
    window.goToMonth(m);
  }
  syncMonthYearUI();

  if (st.view === "summary") {
    document.getElementById("tabBtnYearSummary")?.click();
  } else if (st.view === "gold") {
    const tabGold = document.getElementById("tabBtnGold");
    if (tabGold && !tabGold.classList.contains("hidden")) tabGold.click();
  } else if (st.view === "finance") {
    const tabFin = document.getElementById("tabBtnFinance");
    if (tabFin && !tabFin.classList.contains("hidden")) tabFin.click();
  }
  if (st.toast) showToast(st.toast);
}

function setupAntiInspectProtection() {
  document.addEventListener("contextmenu", (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
  });

  document.addEventListener("keydown", (e) => {
    const key = (e.key || "").toUpperCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    const isF12 = (e.key === "F12" || e.keyCode === 123);
    const isDevToolsShortcut = ctrlOrMeta && e.shiftKey && ["I", "J", "C", "K"].includes(key);
    const isMacDevTools = e.metaKey && e.altKey && ["I", "J", "C"].includes(key);
    const isViewSource = ctrlOrMeta && key === "U";

    if (isF12 || isDevToolsShortcut || isMacDevTools || isViewSource) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof showToast === "function") {
        showToast("🔒 Chức năng kiểm tra mã nguồn (F12) đã bị vô hiệu hóa để bảo mật!", "error");
      }
      return false;
    }
  }, true);
}

function kickDuplicateEmployeeSession(clearGlobalAuth = false) {
  if (empSessionEventSource) { try { empSessionEventSource.close(); } catch (e) {} empSessionEventSource = null; }
  if (empSessionChannel) { try { empSessionChannel.close(); } catch (e) {} empSessionChannel = null; }
  sessionStorage.removeItem("app_auth_role");
  sessionStorage.removeItem("app_auth_empid");
  sessionStorage.removeItem("app_admin_login_at");
  sessionStorage.removeItem("app_tab_session_id");
  if (clearGlobalAuth) {
    localStorage.removeItem("app_auth_role");
    localStorage.removeItem("app_auth_empid");
    localStorage.removeItem("app_admin_login_at");
  }
  currentAuthRole = null;
  currentAuthEmpId = null;
  window.currentAuthRole = null;
  window.currentAuthEmpId = null;
  window.location.replace("login.html?reason=kicked");
}

function setupSingleSessionGuard() {
  if (!currentAuthRole) return;
  const isEmp = (currentAuthRole === "employee" && currentAuthEmpId);
  const scopeKey = isEmp ? ("emp_" + currentAuthEmpId) : "admin";

  // Mã duy nhất trong RAM cho MỖI lần mở tab (kể cả khi nhân đôi tab / Duplicate Tab cũng khác nhau)
  const tabInstanceId = "tab_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);

  // 1. Chống mở 2 tab cùng lúc trên cùng 1 trình duyệt (BroadcastChannel + storage event)
  try { localStorage.setItem("app_active_tab_" + scopeKey, tabInstanceId); } catch (e) {}

  if (typeof BroadcastChannel !== "undefined") {
    try {
      if (empSessionChannel) empSessionChannel.close();
      empSessionChannel = new BroadcastChannel("bangcong_single_tab_" + scopeKey);
      empSessionChannel.onmessage = (ev) => {
        if (ev.data && ev.data.type === "TAKEOVER" && ev.data.tabInstanceId !== tabInstanceId) {
          kickDuplicateEmployeeSession(false);
        }
      };
      empSessionChannel.postMessage({ type: "TAKEOVER", tabInstanceId });
    } catch (e) {}
  }

  window.addEventListener("storage", (e) => {
    if (e.key === "app_active_tab_" + scopeKey && e.newValue && e.newValue !== tabInstanceId) {
      kickDuplicateEmployeeSession(false);
    }
    if (isEmp && e.key === "app_active_session_" + currentAuthEmpId && e.newValue) {
      const mySess = sessionStorage.getItem("app_tab_session_id");
      if (mySess && e.newValue !== mySess) {
        kickDuplicateEmployeeSession(false);
      }
    }
  });

  // 2. Chống đăng nhập cùng Mã số thẻ trên 2 thiết bị khác nhau (Firebase Realtime)
  if (!isEmp) return;
  const empId = currentAuthEmpId;
  let mySessionId = sessionStorage.getItem("app_tab_session_id");
  if (!mySessionId) {
    mySessionId = "sess_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
    sessionStorage.setItem("app_tab_session_id", mySessionId);
    try { localStorage.setItem("app_active_session_" + empId, mySessionId); } catch (e) {}
    try {
      fetch("https://bangcong-463ae-default-rtdb.firebaseio.com/bangcong_data/activeEmpSessions.json", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [empId]: mySessionId })
      }).catch(() => {});
    } catch (e) {}
  }

  try {
    if (empSessionEventSource) empSessionEventSource.close();
    const sessStreamUrl = `https://bangcong-463ae-default-rtdb.firebaseio.com/bangcong_data/activeEmpSessions/${encodeURIComponent(empId)}.json`;
    empSessionEventSource = new EventSource(sessStreamUrl);
    empSessionEventSource.addEventListener("put", (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg && msg.path === "/" && typeof msg.data === "string" && msg.data && msg.data !== mySessionId) {
          kickDuplicateEmployeeSession(true);
        }
      } catch (err) {}
    });
  } catch (e) {}
}

// ========================================================
// SAO LƯU & KHÔI PHỤC DỮ LIỆU (JSON / GOOGLE DRIVE)
// ========================================================
let pendingRestoreBackup = null;

function escapeBackupHtml(val) {
  return String(val === undefined || val === null ? "" : val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function backupMonthHasData(mObj) {
  if (!mObj || typeof mObj !== "object") return false;
  const vals = Array.isArray(mObj) ? mObj : Object.values(mObj);
  return vals.some(d => d && typeof d === "object" && (
    (d.actual !== "" && d.actual !== null && d.actual !== undefined && d.actual !== 0) ||
    (d.ot130 !== "" && d.ot130 !== null && d.ot130 !== undefined && d.ot130 !== 0) ||
    (d.ot150 !== "" && d.ot150 !== null && d.ot150 !== undefined && d.ot150 !== 0) ||
    (d.ot200 !== "" && d.ot200 !== null && d.ot200 !== undefined && d.ot200 !== 0) ||
    (d.ot210 !== "" && d.ot210 !== null && d.ot210 !== undefined && d.ot210 !== 0) ||
    (d.ot270 !== "" && d.ot270 !== null && d.ot270 !== undefined && d.ot270 !== 0) ||
    (d.ot300 !== "" && d.ot300 !== null && d.ot300 !== undefined && d.ot300 !== 0) ||
    (d.ot390 !== "" && d.ot390 !== null && d.ot390 !== undefined && d.ot390 !== 0) ||
    (d.notes && typeof d.notes === "object" && Object.keys(d.notes).length > 0) ||
    Boolean(d.leave)
  ));
}

function summarizeBackupDataset(dataset) {
  const empMap = (dataset && dataset.employeesData && typeof dataset.employeesData === "object")
    ? dataset.employeesData
    : {};
  const empList = Array.isArray(dataset && dataset.employees) ? dataset.employees : [];
  const goldMap = (dataset && dataset.goldData && typeof dataset.goldData === "object") ? dataset.goldData : {};
  const finMap = (dataset && dataset.financeData && typeof dataset.financeData === "object") ? dataset.financeData : {};

  const empIds = Array.from(new Set([
    ...empList.map(e => e && e.id).filter(Boolean),
    ...Object.keys(empMap)
  ]));

  const lines = [];
  let totalWorkedMonths = 0;

  empIds.forEach(empId => {
    const ed = empMap[empId] ? normalizeFirebaseEmployeeData(JSON.parse(JSON.stringify(empMap[empId]))) : { years: {} };
    const prof = (ed && ed.profile) || empList.find(e => e && e.id === empId) || { id: empId, name: empId };
    const label = `${escapeBackupHtml(prof.name || empId)}${prof.cardId ? ` (MST: ${escapeBackupHtml(prof.cardId)})` : ""}`;
    const years = ed.years && typeof ed.years === "object" ? ed.years : {};
    const yearParts = [];
    Object.keys(years).sort().forEach(yStr => {
      const att = years[yStr] && years[yStr].attendance ? years[yStr].attendance : {};
      const mList = [];
      Object.keys(att).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).forEach(mStr => {
        if (backupMonthHasData(att[mStr])) {
          mList.push(`T${mStr}`);
          totalWorkedMonths++;
        }
      });
      if (mList.length > 0) yearParts.push(`${yStr}: ${mList.join(", ")}`);
    });
    const extras = [];
    if (goldMap[empId] && typeof goldMap[empId] === "object") extras.push("Vàng");
    if (finMap[empId] && typeof finMap[empId] === "object") extras.push("Thu chi");
    lines.push({
      empId,
      label,
      yearsText: yearParts.length > 0 ? yearParts.join(" · ") : "Chưa có tháng chấm công",
      extrasText: extras.length > 0 ? extras.join(", ") : ""
    });
  });

  return { empCount: empIds.length, totalWorkedMonths, lines };
}

function buildBackupPayloadObject() {
  saveCurrentEmployeeData();
  saveYearToMemoryAndStorage(currentYear);

  const isAdmin = currentAuthRole === "admin";
  const targetEmpIds = isAdmin
    ? employeesList.map(e => e.id)
    : [currentAuthEmpId || currentEmpId].filter(Boolean);

  const exportedEmployees = employeesList
    .filter(e => targetEmpIds.includes(e.id))
    .map(e => JSON.parse(JSON.stringify(e)));

  const exportedEmployeesData = {};
  const exportedGoldData = {};
  const exportedFinanceData = {};

  targetEmpIds.forEach(empId => {
    const ed = employeesDataStore[empId]
      ? normalizeFirebaseEmployeeData(JSON.parse(JSON.stringify(employeesDataStore[empId])))
      : { profile: exportedEmployees.find(e => e.id === empId) || { id: empId }, years: {} };
    if (ed.profile && !ed.profile.cardId) {
      const refEmp = exportedEmployees.find(e => e.id === empId);
      if (refEmp && refEmp.cardId) ed.profile.cardId = refEmp.cardId;
    }
    exportedEmployeesData[empId] = ed;

    try {
      const gRaw = localStorage.getItem("gold_data_" + empId);
      if (gRaw) {
        const gObj = JSON.parse(gRaw);
        if (gObj && typeof gObj === "object") exportedGoldData[empId] = gObj;
      } else if (cloudGoldDataCache[empId]) {
        exportedGoldData[empId] = JSON.parse(JSON.stringify(cloudGoldDataCache[empId]));
      }
    } catch (e) {}

    try {
      const fRaw = localStorage.getItem("finance_data_" + empId);
      if (fRaw) {
        const fObj = JSON.parse(fRaw);
        if (fObj && typeof fObj === "object") exportedFinanceData[empId] = fObj;
      } else if (cloudFinanceDataCache[empId]) {
        exportedFinanceData[empId] = JSON.parse(JSON.stringify(cloudFinanceDataCache[empId]));
      }
    } catch (e) {}
  });

  const nowIso = new Date().toISOString();
  const scope = isAdmin ? "full" : "employee";
  const empTag = isAdmin
    ? "Full"
    : ((exportedEmployees[0] && (exportedEmployees[0].cardId || exportedEmployees[0].id)) || "NV").replace(/[^a-zA-Z0-9_-]/g, "");

  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  const fileName = `BangCong_Backup_${empTag}_${stamp}.json`;

  // KHÔNG đưa mật khẩu / hash bảo mật vào file backup để an toàn khi lưu trên Google Drive
  const payload = {
    backupFormat: "bangcong_backup_v1",
    backupScope: scope,
    exportedAt: nowIso,
    exportedByRole: currentAuthRole || "unknown",
    currentYear: currentYear,
    currentEmpId: isAdmin ? currentEmpId : (targetEmpIds[0] || currentEmpId),
    employees: exportedEmployees,
    employeesData: exportedEmployeesData,
    goldData: exportedGoldData,
    financeData: exportedFinanceData,
    deletedYearMonths: isAdmin ? JSON.parse(JSON.stringify(cloudDeletedYearMonthsCache || {})) : {}
  };

  return { fileName, payload };
}

function parseUploadedBackupJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    return { error: "File không phải JSON hợp lệ." };
  }
  if (!parsed || typeof parsed !== "object") {
    return { error: "Nội dung file backup không hợp lệ." };
  }

  // Hỗ trợ cả gói backup mới (bangcong_backup_v1) lẫn file export trực tiếp từ Firebase (bangcong_data.json)
  let sourceKind = "firebase_raw";
  let sourceObj = parsed;
  if (parsed.backupFormat === "bangcong_backup_v1") {
    sourceKind = parsed.backupScope === "employee" ? "bangcong_employee" : "bangcong_full";
    sourceObj = parsed;
  } else if (parsed.data && typeof parsed.data === "object" && parsed.data.employeesData) {
    sourceKind = "wrapped_legacy";
    sourceObj = parsed.data;
  }

  if (!sourceObj.employeesData || typeof sourceObj.employeesData !== "object" || Object.keys(sourceObj.employeesData).length === 0) {
    return { error: "File không chứa dữ liệu bảng công (employeesData)." };
  }

  const normalizedEmployeesData = {};
  Object.keys(sourceObj.employeesData).forEach(empId => {
    normalizedEmployeesData[empId] = normalizeFirebaseEmployeeData(JSON.parse(JSON.stringify(sourceObj.employeesData[empId])));
  });

  return {
    sourceKind,
    exportedAt: sourceObj.exportedAt || null,
    updatedAt: sourceObj.updatedAt || null,
    employees: Array.isArray(sourceObj.employees) ? JSON.parse(JSON.stringify(sourceObj.employees)) : [],
    employeesData: normalizedEmployeesData,
    goldData: (sourceObj.goldData && typeof sourceObj.goldData === "object") ? JSON.parse(JSON.stringify(sourceObj.goldData)) : {},
    financeData: (sourceObj.financeData && typeof sourceObj.financeData === "object") ? JSON.parse(JSON.stringify(sourceObj.financeData)) : {},
    deletedYearMonths: (sourceObj.deletedYearMonths && typeof sourceObj.deletedYearMonths === "object") ? JSON.parse(JSON.stringify(sourceObj.deletedYearMonths)) : {}
  };
}

function clearLocalEmployeeAttendanceCache(empId) {
  const keysToDelete = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k) continue;
    if (k.startsWith(`att_${empId}_`) || k.startsWith(`cfg_${empId}_`)) {
      keysToDelete.push(k);
    }
    if (empId === "emp_default" && (/^att_\d{4}_\d+$/.test(k) || /^cfg_\d{4}_\d+$/.test(k))) {
      keysToDelete.push(k);
    }
  }
  keysToDelete.forEach(k => {
    try { localStorage.removeItem(k); } catch (e) {}
  });
}

function writeNormalizedEmpToLocalStorage(empId, empData) {
  try { localStorage.setItem("emp_data_" + empId, JSON.stringify(empData)); } catch (e) {}
  const eYears = empData && empData.years ? empData.years : {};
  Object.keys(eYears).forEach(yStr => {
    const yNum = parseInt(yStr, 10);
    if (isNaN(yNum)) return;
    addAvailableYear(yNum);
    const yObj = eYears[yStr];
    if (yObj && yObj.attendance) {
      for (let m = 1; m <= 12; m++) {
        if (yObj.attendance[m]) {
          try { writeAttStorage(yNum, m, yObj.attendance[m], empId); } catch (e) {}
        }
      }
    }
    if (yObj && yObj.configs) {
      for (let m = 1; m <= 12; m++) {
        if (yObj.configs[m]) {
          try { writeCfgStorage(yNum, m, yObj.configs[m], empId); } catch (e) {}
        }
      }
    }
  });
}

function applyRestoredBackupData(parsedBackup, mode = "merge", userRole = currentAuthRole, userEmpId = currentAuthEmpId) {
  const isAdmin = userRole === "admin";
  if (!isAdmin && mode === "replace") {
    mode = "merge";
  }

  // Tạo bản chụp an toàn tạm thời trên máy trước khi ghi (nếu còn quota)
  try {
    const preSnap = {
      at: Date.now(),
      employees: employeesList,
      employeesData: employeesDataStore,
      goldData: cloudGoldDataCache,
      financeData: cloudFinanceDataCache
    };
    localStorage.setItem("app_pre_restore_snapshot", JSON.stringify(preSnap));
  } catch (e) {}

  const allowedEmpIds = isAdmin
    ? Array.from(new Set([
        ...parsedBackup.employees.map(e => e && e.id).filter(Boolean),
        ...Object.keys(parsedBackup.employeesData)
      ]))
    : [userEmpId].filter(id => id && (parsedBackup.employeesData[id] || parsedBackup.goldData[id] || parsedBackup.financeData[id]));

  if (allowedEmpIds.length === 0) {
    return { ok: false, error: "File backup không chứa dữ liệu của tài khoản đang đăng nhập." };
  }

  const restoredTombstonesToClear = {};
  let restoredMonthsCount = 0;

  if (isAdmin && mode === "replace") {
    // Xóa cache chấm công/cấu hình cũ của các nhân viên trước khi nạp mới
    const oldIds = new Set([...employeesList.map(e => e.id), ...Object.keys(employeesDataStore)]);
    oldIds.forEach(oldId => {
      clearLocalEmployeeAttendanceCache(oldId);
      try {
        localStorage.removeItem("emp_data_" + oldId);
        localStorage.removeItem("gold_data_" + oldId);
        localStorage.removeItem("finance_data_" + oldId);
      } catch (e) {}
    });

    employeesList = allowedEmpIds.map(empId => {
      const fromList = parsedBackup.employees.find(e => e && e.id === empId);
      const fromData = parsedBackup.employeesData[empId] && parsedBackup.employeesData[empId].profile;
      const emp = JSON.parse(JSON.stringify(fromList || fromData || { id: empId, name: empId }));
      if (!emp.cardId) emp.cardId = empId === "emp_default" ? "1028" : ("NV" + (empId.replace(/\D/g, "").slice(-4) || "0001"));
      return emp;
    });
    window.employeesList = employeesList;

    employeesDataStore = {};
    cloudGoldDataCache = {};
    cloudFinanceDataCache = {};
    cloudDeletedYearMonthsCache = {};

    allowedEmpIds.forEach(empId => {
      const ed = parsedBackup.employeesData[empId]
        ? normalizeFirebaseEmployeeData(JSON.parse(JSON.stringify(parsedBackup.employeesData[empId])))
        : { profile: employeesList.find(e => e.id === empId), years: {} };
      employeesDataStore[empId] = ed;
      writeNormalizedEmpToLocalStorage(empId, ed);
      Object.keys(ed.years || {}).forEach(yStr => {
        const att = (ed.years[yStr] && ed.years[yStr].attendance) || {};
        Object.keys(att).forEach(mStr => {
          if (backupMonthHasData(att[mStr])) restoredMonthsCount++;
        });
      });

      if (parsedBackup.goldData[empId] && typeof parsedBackup.goldData[empId] === "object") {
        cloudGoldDataCache[empId] = JSON.parse(JSON.stringify(parsedBackup.goldData[empId]));
        try { localStorage.setItem("gold_data_" + empId, JSON.stringify(cloudGoldDataCache[empId])); } catch (e) {}
      }
      if (parsedBackup.financeData[empId] && typeof parsedBackup.financeData[empId] === "object") {
        cloudFinanceDataCache[empId] = JSON.parse(JSON.stringify(parsedBackup.financeData[empId]));
        try { localStorage.setItem("finance_data_" + empId, JSON.stringify(cloudFinanceDataCache[empId])); } catch (e) {}
      }
    });
  } else {
    // Chế độ GỘP THÔNG MINH (merge)
    allowedEmpIds.forEach(empId => {
      const backupEmp = parsedBackup.employees.find(e => e && e.id === empId) ||
        (parsedBackup.employeesData[empId] && parsedBackup.employeesData[empId].profile);
      if (isAdmin && backupEmp) {
        const idx = employeesList.findIndex(e => e.id === empId);
        if (idx === -1) employeesList.push(JSON.parse(JSON.stringify(backupEmp)));
        else employeesList[idx] = Object.assign({}, employeesList[idx], JSON.parse(JSON.stringify(backupEmp)));
      }

      if (parsedBackup.employeesData[empId]) {
        const incoming = normalizeFirebaseEmployeeData(JSON.parse(JSON.stringify(parsedBackup.employeesData[empId])));
        if (!employeesDataStore[empId]) {
          employeesDataStore[empId] = { profile: incoming.profile || (backupEmp ? JSON.parse(JSON.stringify(backupEmp)) : { id: empId }), years: {} };
        }
        if (incoming.profile) employeesDataStore[empId].profile = JSON.parse(JSON.stringify(incoming.profile));
        if (!employeesDataStore[empId].years) employeesDataStore[empId].years = {};

        Object.keys(incoming.years || {}).forEach(yStr => {
          const yObj = incoming.years[yStr];
          if (!employeesDataStore[empId].years[yStr]) {
            employeesDataStore[empId].years[yStr] = { attendance: {}, configs: {} };
          }
          const targetYearObj = employeesDataStore[empId].years[yStr];
          if (!targetYearObj.attendance) targetYearObj.attendance = {};
          if (!targetYearObj.configs) targetYearObj.configs = {};

          if (yObj.annualLeaveTotalManual !== undefined) targetYearObj.annualLeaveTotalManual = yObj.annualLeaveTotalManual;
          if (yObj.annualLeaveUsedManual !== undefined) targetYearObj.annualLeaveUsedManual = yObj.annualLeaveUsedManual;
          if (yObj.annualLeaveTotal !== undefined) targetYearObj.annualLeaveTotal = yObj.annualLeaveTotal;

          if (yObj.attendance && typeof yObj.attendance === "object") {
            Object.keys(yObj.attendance).forEach(mStr => {
              if (backupMonthHasData(yObj.attendance[mStr]) || !backupMonthHasData(targetYearObj.attendance[mStr])) {
                targetYearObj.attendance[mStr] = JSON.parse(JSON.stringify(yObj.attendance[mStr]));
                const tKey = `${empId}__${yStr}__${mStr}`;
                if (cloudDeletedYearMonthsCache[tKey]) {
                  delete cloudDeletedYearMonthsCache[tKey];
                  restoredTombstonesToClear[tKey] = null;
                }
                if (backupMonthHasData(yObj.attendance[mStr])) restoredMonthsCount++;
              }
            });
          }
          if (yObj.configs && typeof yObj.configs === "object") {
            Object.keys(yObj.configs).forEach(mStr => {
              if (yObj.configs[mStr]) {
                targetYearObj.configs[mStr] = JSON.parse(JSON.stringify(yObj.configs[mStr]));
              }
            });
          }
        });
        writeNormalizedEmpToLocalStorage(empId, employeesDataStore[empId]);
      }

      if (parsedBackup.goldData[empId] && typeof parsedBackup.goldData[empId] === "object") {
        cloudGoldDataCache[empId] = JSON.parse(JSON.stringify(parsedBackup.goldData[empId]));
        try { localStorage.setItem("gold_data_" + empId, JSON.stringify(cloudGoldDataCache[empId])); } catch (e) {}
      }
      if (parsedBackup.financeData[empId] && typeof parsedBackup.financeData[empId] === "object") {
        cloudFinanceDataCache[empId] = JSON.parse(JSON.stringify(parsedBackup.financeData[empId]));
        try { localStorage.setItem("finance_data_" + empId, JSON.stringify(cloudFinanceDataCache[empId])); } catch (e) {}
      }
    });
    window.employeesList = employeesList;
  }

  try {
    localStorage.setItem("app_employees_list", JSON.stringify(employeesList));
    localStorage.setItem("app_last_cleanup_ts", String(Date.now()));
  } catch (e) {}

  if (!employeesList.some(e => e.id === currentEmpId) && employeesList.length > 0) {
    currentEmpId = employeesList[0].id;
    window.currentEmpId = currentEmpId;
    try { localStorage.setItem("app_current_emp_id", currentEmpId); } catch (e) {}
  }

  return {
    ok: true,
    empCount: allowedEmpIds.length,
    restoredMonthsCount,
    mode,
    restoredTombstonesToClear
  };
}

function formatBackupTime(val) {
  if (!val) return "Không rõ";
  const d = new Date(val);
  if (isNaN(d.getTime())) return "Không rõ";
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderBackupSummaryUI() {
  const scopeBadge = document.getElementById("backupScopeBadge");
  const curSummaryEl = document.getElementById("backupCurrentSummary");
  const lastSavedEl = document.getElementById("backupLastSavedText");
  const shareBtn = document.getElementById("btnShareBackupJson");
  const autoBanner = document.getElementById("backupAutoInfoBanner");

  const isAdmin = currentAuthRole === "admin";
  if (scopeBadge) {
    const me = employeesList.find(e => e.id === (currentAuthEmpId || currentEmpId));
    scopeBadge.textContent = isAdmin
      ? "Toàn hệ thống (Tất cả NV)"
      : `Cá nhân: ${me ? (me.cardId || me.name) : "Tài khoản"}`;
  }
  if (autoBanner) {
    if (isAdmin) {
      autoBanner.classList.remove("hidden");
      autoBanner.innerHTML = `<i class="fa-solid fa-clock-rotate-left mr-1"></i><strong>Sao lưu tự động (Admin):</strong> 08:00 sáng hàng ngày về Google Drive Admin → thư mục <strong>BangCong Backups</strong> (chỉ giữ 2 bản mới nhất khi có dữ liệu mới).`;
    } else {
      autoBanner.classList.add("hidden");
      autoBanner.innerHTML = "";
    }
  }

  if (curSummaryEl) {
    const targetIds = isAdmin ? employeesList.map(e => e.id) : [currentAuthEmpId || currentEmpId].filter(Boolean);
    const snapEmpData = {};
    const snapGold = {};
    const snapFin = {};
    targetIds.forEach(id => {
      if (employeesDataStore[id]) snapEmpData[id] = employeesDataStore[id];
      if (localStorage.getItem("gold_data_" + id) || cloudGoldDataCache[id]) snapGold[id] = true;
      if (localStorage.getItem("finance_data_" + id) || cloudFinanceDataCache[id]) snapFin[id] = true;
    });
    const info = summarizeBackupDataset({
      employees: employeesList.filter(e => targetIds.includes(e.id)),
      employeesData: snapEmpData,
      goldData: snapGold,
      financeData: snapFin
    });
    curSummaryEl.innerHTML = info.lines.length > 0
      ? `<div class="font-semibold text-[#0F172A] mb-1">Dữ liệu hiện có: ${info.empCount} nhân sự · ${info.totalWorkedMonths} tháng có công</div>` +
        info.lines.map(l => `<div class="text-[#475569]">• <strong class="text-[#0F172A]">${l.label}</strong>: ${escapeBackupHtml(l.yearsText)}${l.extrasText ? ` · ${escapeBackupHtml(l.extrasText)}` : ""}</div>`).join("")
      : `<div class="text-[#64748B]">Chưa có dữ liệu chấm công.</div>`;
  }

  if (lastSavedEl) {
    const lastAt = parseInt(localStorage.getItem("app_last_backup_at") || "0", 10);
    lastSavedEl.textContent = lastAt > 0
      ? `Lần sao lưu gần nhất trên thiết bị này: ${formatBackupTime(lastAt)}`
      : "Chưa từng sao lưu trên thiết bị này.";
  }

  if (shareBtn) {
    let canShareFiles = false;
    try {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
      if (currentAuthRole === "admin" && isMobile && typeof navigator !== "undefined" && typeof navigator.canShare === "function" && typeof File === "function") {
        const testFile = new File(["{}"], "test.json", { type: "application/json" });
        canShareFiles = navigator.canShare({ files: [testFile] });
      }
    } catch (e) {}
    shareBtn.classList.toggle("hidden", !canShareFiles);
  }
}

function resetRestoreFileUI() {
  pendingRestoreBackup = null;
  const input = document.getElementById("inputRestoreBackupFile");
  const label = document.getElementById("restoreFileLabel");
  const errBox = document.getElementById("restoreErrorBox");
  const prevBox = document.getElementById("restorePreviewBox");
  if (input) input.value = "";
  if (label) label.textContent = "Chọn file backup (.json) từ máy hoặc Google Drive";
  if (errBox) { errBox.textContent = ""; errBox.classList.add("hidden"); }
  if (prevBox) prevBox.classList.add("hidden");
}

function setupBackupRestoreControls() {
  const modal = document.getElementById("modalBackupRestore");
  const btnOpen = document.getElementById("btnOpenBackupRestore");
  const btnClose = document.getElementById("btnCloseBackupModal");
  const btnCloseFooter = document.getElementById("btnCloseBackupFooter");
  const btnDownload = document.getElementById("btnDownloadBackupJson");
  const btnShare = document.getElementById("btnShareBackupJson");
  const inputFile = document.getElementById("inputRestoreBackupFile");
  const btnCancelFile = document.getElementById("btnCancelRestoreFile");
  const btnConfirm = document.getElementById("btnConfirmRestoreBackup");
  if (!modal || !btnOpen) return;

  const openModal = () => {
    resetRestoreFileUI();
    renderBackupSummaryUI();
    modal.classList.remove("hidden");
  };
  const closeModal = () => {
    modal.classList.add("hidden");
    resetRestoreFileUI();
  };

  btnOpen.addEventListener("click", openModal);
  if (btnClose) btnClose.addEventListener("click", closeModal);
  if (btnCloseFooter) btnCloseFooter.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  if (btnDownload) {
    btnDownload.addEventListener("click", () => {
      try {
        const { fileName, payload } = buildBackupPayloadObject();
        const jsonStr = JSON.stringify(payload, null, 2);
        const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        try { localStorage.setItem("app_last_backup_at", String(Date.now())); } catch (e) {}
        renderBackupSummaryUI();
        showToast(`✅ Đã tải file sao lưu: ${fileName}`);
      } catch (err) {
        showToast("❌ Không tạo được file sao lưu: " + (err && err.message ? err.message : err), "error");
      }
    });
  }

  if (btnShare) {
    btnShare.addEventListener("click", async () => {
      if (currentAuthRole !== "admin") {
        showToast("⛔ Chỉ Quản trị viên (Admin) mới được lưu/chia sẻ backup lên Google Drive.", "error");
        return;
      }
      try {
        const { fileName, payload } = buildBackupPayloadObject();
        const jsonStr = JSON.stringify(payload, null, 2);
        const file = new File([jsonStr], fileName, { type: "application/json" });
        await navigator.share({
          files: [file],
          title: "Sao lưu Bảng Công",
          text: `File sao lưu dữ liệu Bảng Công (${fileName})`
        });
        try { localStorage.setItem("app_last_backup_at", String(Date.now())); } catch (e) {}
        renderBackupSummaryUI();
        showToast("✅ Đã chia sẻ file sao lưu!");
      } catch (err) {
        if (err && err.name === "AbortError") return;
        showToast("Thiết bị không hỗ trợ chia sẻ trực tiếp — hãy bấm Tải file backup (.json).", "info");
      }
    });
  }

  if (btnCancelFile) {
    btnCancelFile.addEventListener("click", resetRestoreFileUI);
  }

  if (inputFile) {
    inputFile.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const label = document.getElementById("restoreFileLabel");
      const errBox = document.getElementById("restoreErrorBox");
      const prevBox = document.getElementById("restorePreviewBox");
      const srcBadge = document.getElementById("restoreSourceBadge");
      const metaEl = document.getElementById("restorePreviewMeta");
      const detailsEl = document.getElementById("restorePreviewDetails");
      const replaceWrap = document.getElementById("restoreModeReplaceWrap");

      if (label) label.textContent = file.name;
      if (errBox) { errBox.textContent = ""; errBox.classList.add("hidden"); }
      if (prevBox) prevBox.classList.add("hidden");
      pendingRestoreBackup = null;

      const reader = new FileReader();
      reader.onload = () => {
        const res = parseUploadedBackupJson(String(reader.result || ""));
        if (res.error) {
          if (errBox) { errBox.textContent = res.error; errBox.classList.remove("hidden"); }
          return;
        }
        const isAdmin = currentAuthRole === "admin";
        if (!isAdmin && currentAuthEmpId && !res.employeesData[currentAuthEmpId] && !res.goldData[currentAuthEmpId] && !res.financeData[currentAuthEmpId]) {
          if (errBox) {
            errBox.textContent = "File backup này không chứa dữ liệu của tài khoản đang đăng nhập.";
            errBox.classList.remove("hidden");
          }
          return;
        }

        // Giới hạn bản xem trước cho nhân viên chỉ thấy đúng dữ liệu của mình
        const viewDataset = isAdmin
          ? res
          : {
              employees: res.employees.filter(emp => emp && emp.id === currentAuthEmpId),
              employeesData: res.employeesData[currentAuthEmpId] ? { [currentAuthEmpId]: res.employeesData[currentAuthEmpId] } : {},
              goldData: res.goldData[currentAuthEmpId] ? { [currentAuthEmpId]: res.goldData[currentAuthEmpId] } : {},
              financeData: res.financeData[currentAuthEmpId] ? { [currentAuthEmpId]: res.financeData[currentAuthEmpId] } : {}
            };

        const info = summarizeBackupDataset(viewDataset);
        const kindMap = {
          bangcong_full: "Backup toàn hệ thống",
          bangcong_employee: "Backup cá nhân",
          firebase_raw: "File JSON Firebase",
          wrapped_legacy: "Backup JSON cũ"
        };
        if (srcBadge) srcBadge.textContent = kindMap[res.sourceKind] || "JSON";
        if (metaEl) {
          const tsLabel = formatBackupTime(res.exportedAt || res.updatedAt);
          metaEl.innerHTML =
            `<div>• Thời điểm tạo file: <strong class="text-[#0F172A]">${escapeBackupHtml(tsLabel)}</strong></div>` +
            `<div>• Phạm vi sẽ khôi phục: <strong class="text-[#0F172A]">${info.empCount} nhân sự · ${info.totalWorkedMonths} tháng có công</strong></div>`;
        }
        if (detailsEl) {
          detailsEl.innerHTML = info.lines
            .map(l => `<div><strong class="text-[#0F172A]">${l.label}</strong>: ${escapeBackupHtml(l.yearsText)}${l.extrasText ? ` <span class="text-[#0F766E]">(${escapeBackupHtml(l.extrasText)})</span>` : ""}</div>`)
            .join("");
        }

        const mergeRadio = modal.querySelector('input[name="restoreMode"][value="merge"]');
        if (mergeRadio) mergeRadio.checked = true;
        if (replaceWrap) {
          const allowReplace = isAdmin && res.sourceKind !== "bangcong_employee";
          replaceWrap.classList.toggle("hidden", !allowReplace);
        }

        pendingRestoreBackup = res;
        if (prevBox) prevBox.classList.remove("hidden");
      };
      reader.onerror = () => {
        if (errBox) { errBox.textContent = "Không đọc được file đã chọn."; errBox.classList.remove("hidden"); }
      };
      reader.readAsText(file, "utf-8");
    });
  }

  if (btnConfirm) {
    btnConfirm.addEventListener("click", async () => {
      if (!pendingRestoreBackup) return;
      const checkedMode = modal.querySelector('input[name="restoreMode"]:checked');
      const mode = checkedMode ? checkedMode.value : "merge";
      const syncCloud = Boolean(document.getElementById("chkRestoreSyncCloud")?.checked);

      const warnText = mode === "replace"
        ? "Khôi phục chế độ GHI ĐÈ TOÀN BỘ sẽ thay thế toàn bộ dữ liệu nhân sự, chấm công, Vàng & Thu chi hiện tại bằng file backup (mật khẩu Admin hiện tại vẫn được giữ nguyên). Bạn chắc chắn muốn tiếp tục?"
        : "Bạn có chắc chắn muốn GỘP và khôi phục dữ liệu từ file backup này vào hệ thống?";
      if (!confirm(warnText)) return;

      btnConfirm.disabled = true;
      try {
        const result = applyRestoredBackupData(pendingRestoreBackup, mode, currentAuthRole, currentAuthEmpId);
        if (!result.ok) {
          const errBox = document.getElementById("restoreErrorBox");
          if (errBox) { errBox.textContent = result.error || "Khôi phục thất bại."; errBox.classList.remove("hidden"); }
          return;
        }

        // Nạp lại giao diện cho nhân viên đang mở
        loadEmployeeData(currentEmpId);
        renderEmployeeSelect();
        loadConfigStoreToInputs(currentMonth);
        renderUnifiedTable();
        recalculateMonth();
        renderYearSummary();
        renderMultiYearSummary();
        renderAnnualLeaveTable();
        if (typeof window.GoldApp !== "undefined" && typeof window.GoldApp.reloadForCurrentEmployee === "function") {
          window.GoldApp.reloadForCurrentEmployee();
        }
        if (typeof window.FinanceApp !== "undefined" && typeof window.FinanceApp.reloadForCurrentEmployee === "function") {
          window.FinanceApp.reloadForCurrentEmployee();
        }

        if (syncCloud) {
          // Xóa các tombstone của tháng vừa khôi phục (nếu có) trước khi push lên Cloud
          if (mode === "replace" && currentAuthRole === "admin") {
            try {
              await fetch(`${FIREBASE_DB_URL.replace(".json", "")}/deletedYearMonths.json`, { method: "DELETE" });
            } catch (e) {}
          } else if (result.restoredTombstonesToClear && Object.keys(result.restoredTombstonesToClear).length > 0) {
            const clearPatch = {};
            Object.keys(result.restoredTombstonesToClear).forEach(k => {
              clearPatch[`deletedYearMonths/${k}`] = null;
            });
            try {
              await fetch(FIREBASE_DB_URL, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(clearPatch)
              });
            } catch (e) {}
          }
          await pushToFirebase(true);
        }

        showToast(`✅ Khôi phục thành công (${result.empCount} nhân sự, ${result.restoredMonthsCount} tháng có công)${syncCloud ? " & đã đồng bộ Cloud" : ""}!`);
        closeModal();
      } catch (err) {
        showToast("❌ Lỗi khi khôi phục: " + (err && err.message ? err.message : err), "error");
      } finally {
        btnConfirm.disabled = false;
      }
    });
  }
}

// Khởi chạy khi tải trang
window.addEventListener("DOMContentLoaded", async () => {
  setupAntiInspectProtection();
  syncMonthYearUI();
  initEmployees();
  setupEmployeeEventListeners();
  setupGoldPermissionControls();
  setupAdminSecurityControls();
  setupBackupRestoreControls();
  setupMobileResponsiveControls();
  setupOtNoteInteractions();
  setupAuthenticationControls();
  checkAuthentication();
  setupSingleSessionGuard();
  await checkBackendStatus();
  // 1. Nạp từ CSDL / localStorage tách biệt theo nhân viên hiện tại (currentEmpId)
  await loadAllMonthsFromBackendOrStorage(currentYear, currentEmpId);
  await loadFromBackendOrStorage(currentMonth, currentYear, currentEmpId);
  syncMonthYearUI();
  loadConfigStoreToInputs(currentMonth);
  renderUnifiedTable();

  // 2. Tự động đồng bộ 2 chiều với Firebase Realtime Cloud (Máy tính ↔ Điện thoại)
  await pullFromFirebase(true);
  if (currentAuthRole === "employee" && currentAuthEmpId && !employeesList.some(e => e.id === currentAuthEmpId)) {
    logoutAuth();
    return;
  }
  syncMonthYearUI();
  listenFirebaseRealtime();
  startRealtimeMonthSync();
  await restoreStateAfterEmployeeSwitch();

  // 3. Nút bấm "Đồng bộ Cloud" thủ công
  const btnManual = document.getElementById("btnManualSyncCloud");
  if (btnManual) {
    btnManual.addEventListener("click", async () => {
      showToast("⏳ Đang đồng bộ với Firebase Cloud...", "info");
      await pushToFirebase(false);
    });
  }
});
