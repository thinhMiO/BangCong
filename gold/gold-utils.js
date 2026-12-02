// ========================================================
// GOLD MANAGEMENT UTILITIES (gold-utils.js)
// Quy đổi đơn vị chuẩn, định dạng tiền tệ VNĐ, ngày giờ & bảo vệ số liệu
// ========================================================

(function (global) {
  "use strict";

  const UNIT_LABELS = {
    luong: "Lượng",
    cay: "Cây",
    chi: "Chỉ",
    phan: "Phân",
    gram: "Gram"
  };

  // Quy đổi chính xác sang Chỉ (1 lượng = 1 cây = 10 chỉ; 1 chỉ = 10 phân; 1 lượng = 37.5 gram => 1 chỉ = 3.75 gram)
  // Không làm tròn sớm trong quá trình tính toán
  function toChi(weight, unit) {
    const w = parseFloat(weight);
    if (!Number.isFinite(w) || w < 0) return 0;
    switch (unit) {
      case "luong":
      case "cay":
        return w * 10;
      case "chi":
        return w;
      case "phan":
        return w / 10;
      case "gram":
        return w / 3.75;
      default:
        return w;
    }
  }

  function fromChi(chiValue, targetUnit) {
    const c = parseFloat(chiValue);
    if (!Number.isFinite(c)) return 0;
    switch (targetUnit) {
      case "luong":
      case "cay":
        return c / 10;
      case "chi":
        return c;
      case "phan":
        return c * 10;
      case "gram":
        return c * 3.75;
      default:
        return c;
    }
  }

  function formatChi(chiValue, maxDecimals = 4) {
    const v = Number(chiValue);
    if (!Number.isFinite(v)) return "0";
    // Tránh lỗi dấu phẩy động kiểu 0.30000000000000004
    const rounded = Math.round(v * Math.pow(10, maxDecimals)) / Math.pow(10, maxDecimals);
    return rounded.toLocaleString("vi-VN", {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDecimals
    });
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

  function formatPercent(pct) {
    const n = Number(pct);
    if (!Number.isFinite(n)) return "0.00%";
    const prefix = n > 0 ? "+" : "";
    return `${prefix}${n.toFixed(2)}%`;
  }

  function safeNum(val, fallback = 0) {
    if (val === null || val === undefined || val === "") return fallback;
    const n = parseFloat(String(val).replace(/,/g, ""));
    return Number.isFinite(n) ? n : fallback;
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

  function genId(prefix = "id") {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function nowTimeHM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function nowDisplayDateTime() {
    const d = new Date();
    return d.toLocaleString("vi-VN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatDateVN(isoDate) {
    if (!isoDate) return "---";
    const parts = String(isoDate).split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return isoDate;
  }

  function daysBetween(dateIsoA, dateIsoB) {
    if (!dateIsoA || !dateIsoB) return null;
    const a = new Date(dateIsoA + "T00:00:00");
    const b = new Date(dateIsoB + "T00:00:00");
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return null;
    return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
  }

  function showGoldToast(message, type = "success") {
    if (typeof global.showToast === "function") {
      global.showToast(message, type);
      return;
    }
    alert(message);
  }

  global.GoldUtils = {
    UNIT_LABELS,
    toChi,
    fromChi,
    formatChi,
    formatVND,
    formatSignedVND,
    formatPercent,
    safeNum,
    escapeHtml,
    genId,
    todayISO,
    nowTimeHM,
    nowDisplayDateTime,
    formatDateVN,
    daysBetween,
    showGoldToast
  };
})(window);
