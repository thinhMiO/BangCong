// ========================================================
// PERSONAL FINANCE UTILITIES (finance-utils.js)
// Định dạng VNĐ, ngày/tháng/năm, bảo vệ XSS & kiểm tra số liệu
// ========================================================

(function (global) {
  "use strict";

  const INCOME_SOURCES = [
    "Lương chính",
    "Tiền tăng ca (OT)",
    "Thưởng",
    "Phụ cấp",
    "Thu nhập làm thêm",
    "Thu nhập khác"
  ];

  const EXPENSE_GROUPS = {
    "Chi phí gia đình": [
      "Tiền gửi bố mẹ",
      "Tiền hỗ trợ gia đình",
      "Tiền điện, nước (Gia đình)",
      "Chi phí sinh hoạt chung",
      "Chi phí phát sinh gia đình"
    ],
    "Chi phí cá nhân": [
      "Ăn uống",
      "Cà phê, giải trí",
      "Điện thoại, Internet",
      "Đi lại, xăng xe",
      "Quần áo",
      "Mua sắm",
      "Chi phí cá nhân khác"
    ],
    "Chi phí cố định": [
      "Tiền thuê nhà",
      "Tiền điện nước",
      "Tiền Internet",
      "Tiền bảo hiểm",
      "Các khoản thanh toán định kỳ"
    ],
    "Chi phí phát sinh": [
      "Sửa chữa",
      "Y tế",
      "Hiếu hỉ",
      "Du lịch",
      "Mua sắm đột xuất",
      "Các khoản không dự kiến"
    ]
  };

  const PAYMENT_METHODS = ["Chuyển khoản", "Tiền mặt", "Thẻ", "Ví điện tử"];

  function getGroupForCategory(cat) {
    for (const [grp, items] of Object.entries(EXPENSE_GROUPS)) {
      if (items.includes(cat)) return grp;
    }
    return "Chi phí cá nhân";
  }

  function safeNum(val, fallback = 0) {
    if (val === null || val === undefined || val === "") return fallback;
    const n = parseFloat(String(val).replace(/,/g, ""));
    return Number.isFinite(n) ? n : fallback;
  }

  function formatVND(amount, withSymbol = true) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return withSymbol ? "0 ₫" : "0";
    const rounded = Math.round(n);
    const formatted = rounded.toLocaleString("vi-VN");
    return withSymbol ? `${formatted} ₫` : formatted;
  }

  function formatSignedVND(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return "0 ₫";
    const rounded = Math.round(n);
    const prefix = rounded > 0 ? "+" : "";
    return `${prefix}${rounded.toLocaleString("vi-VN")} ₫`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function genId(prefix = "fin") {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function currentYM() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function prevYM(ym) {
    const [y, m] = String(ym || currentYM()).split("-").map(Number);
    const d = new Date(y, (m || 1) - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function formatDateVN(isoDate) {
    if (!isoDate) return "---";
    const p = String(isoDate).split("-");
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : isoDate;
  }

  function nowDisplayDateTime() {
    return new Date().toLocaleString("vi-VN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function showFinanceToast(msg, type = "success") {
    if (typeof global.showToast === "function") {
      global.showToast(msg, type);
      return;
    }
    alert(msg);
  }

  global.FinanceUtils = {
    INCOME_SOURCES,
    EXPENSE_GROUPS,
    PAYMENT_METHODS,
    getGroupForCategory,
    safeNum,
    formatVND,
    formatSignedVND,
    escapeHtml,
    genId,
    todayISO,
    currentYM,
    prevYM,
    formatDateVN,
    nowDisplayDateTime,
    showFinanceToast
  };
})(window);
