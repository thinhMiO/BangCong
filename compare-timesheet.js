// ========================================================
// COMPANY TIMESHEET IMPORTER & COMPARATOR (Excel / PDF)
// Đối chiếu giờ công của bạn với file chấm công công ty
// Hỗ trợ: .xlsx, .xls, .csv (SheetJS) & .pdf text (PDF.js lazy-load)
// ========================================================
(function (global) {
  "use strict";

  const PDFJS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
  const PDFJS_WORKER_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const TESSERACT_CDN = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

  const RATE_TO_FIELD = {
    100: "actual",
    130: "ot130",
    150: "ot150",
    200: "ot200",
    210: "ot210",
    270: "ot270",
    300: "ot300",
    390: "ot390"
  };

  const FIELD_ORDER = ["actual", "ot130", "ot150", "ot200", "ot210", "ot270", "ot300", "ot390"];
  const FIELD_LABELS = {
    actual: "Thực tế (100%)",
    ot130: "Ca đêm (130%)",
    ot150: "OT thường (150%)",
    ot200: "OT CN (200%)",
    ot210: "OT đêm (210%)",
    ot270: "OT đêm CN (270%)",
    ot300: "OT Lễ (300%)",
    ot390: "OT Lễ đêm (390%)"
  };
  const FIELD_SHORT_RATE = {
    actual: "100%",
    ot130: "130%",
    ot150: "150%",
    ot200: "200%",
    ot210: "210%",
    ot270: "270%",
    ot300: "300%",
    ot390: "390%"
  };

  let lastParsedEmployees = [];
  let lastParsedMeta = null;
  let lastMatchedEmp = null;
  let lastMatchedType = "";
  let lastActiveEmpId = null;
  let compareTargetMonth = null;
  let compareTargetYear = null;
  let lastAppMonth = null;
  let lastAppYear = null;

  function joinPdfCellTokens(prev, next) {
    const a = String(prev || "").trim();
    const b = String(next || "").trim();
    if (!a) return b;
    if (!b) return a;
    if (/^\d+(?:[.,]\d+)?$/.test(a) && /^(P|L|NB|N|KL|TD)$/i.test(b)) {
      return `${a}${b}`;
    }
    if (/[,;]$/.test(a)) return `${a} ${b}`;
    if (/^[,;]/.test(b)) return `${a}${b}`;
    return `${a},${b}`;
  }
  let lastComparison = null;
  let currentFilter = "diff"; // "diff" | "all" | "match"
  let pdfJsPromise = null;
  let tesseractPromise = null;
  let ocrCancelRequested = false;
  let activeOcrWorker = null;
  let currentSourceImage = null; // HTMLImageElement for preview / drag-crop re-OCR
  let currentSourceImageName = "";
  let currentSourceImageUrl = "";
  let currentCropRect = null; // normalized { x, y, w, h } in [0..1]
  let isDraggingCrop = false;
  let dragStartPt = null;
  let previewZoom = 1; // 1 = fit width, 1.5, 2.5
  let previewMode = "crop"; // "crop" | "pan"

  function esc(val) {
    return String(val === undefined || val === null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function stripVN(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function normCode(val) {
    return String(val === undefined || val === null ? "" : val)
      .trim()
      .replace(/\s+/g, "")
      .replace(/^0+(?=\d{3,})/, ""); // keep leading zero matching separately
  }

  function rawDigits(val) {
    return String(val === undefined || val === null ? "" : val).trim().replace(/\s+/g, "");
  }

  function fmtH(n) {
    const num = Math.round((Number(n) || 0) * 100) / 100;
    if (Math.abs(num) < 0.001) return "0";
    return num.toString().replace(".", ",");
  }

  function parseRateToken(raw, allowDecimal = false) {
    const s = String(raw === undefined || raw === null ? "" : raw).trim().replace(",", ".");
    if (!s) return null;
    const mPct = s.match(/^(\d{3})\s*%$/);
    if (mPct) {
      const r = parseInt(mPct[1], 10);
      return RATE_TO_FIELD[r] ? r : null;
    }
    if (allowDecimal && /^\d(\.\d{1,2})?$/.test(s)) {
      const r = Math.round(parseFloat(s) * 100);
      return RATE_TO_FIELD[r] ? r : null;
    }
    return null;
  }

  function isLikelyNoiseNameToken(str) {
    const s = String(str || "").trim();
    if (!s) return true;
    if (s.includes("#") || /[\u4e00-\u9fff]/.test(s)) return true;
    if (/^\d{4}\//.test(s) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s)) return true;
    if (/^(SMT|FCT|AOI|PIE|MES|AI|QA|QC|HR|IT|RD|PE|ME|TE|IE|OP|N\/A|NA|ENG|PRO|ASSY|KPI|OT|CN|STT|SIGN|TUE|WED|THU|FRI|SAT|SUN|MON)$/i.test(s)) return true;
    if (/^[\d\s.,+\-\/Ee:%]+$/.test(s)) return true;
    return false;
  }

  function parseDayHeaderToken(raw) {
    const s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (!s) return null;
    // Accept "01", "1", "01\nTue", "01 Tue"
    const m = s.match(/^0?([1-9]|[12]\d|3[01])(?:\s|$)/);
    if (!m) return null;
    const d = parseInt(m[1], 10);
    return (d >= 1 && d <= 31) ? d : null;
  }

  // Parse a single cell value (handles "8P", "P", "4P", "2.5KL, 5.5", "1,75", blank)
  function parseCellValue(raw) {
    if (raw === undefined || raw === null) {
      return { raw: "", paidHours: 0, unpaidHours: 0, code: null, display: "—", isEmpty: true };
    }
    const orig = String(raw).trim();
    if (!orig || orig === "-" || orig === "—" || orig === "–") {
      return { raw: "", paidHours: 0, unpaidHours: 0, code: null, display: "—", isEmpty: true };
    }

    // Split compound comma/semicolon tokens (e.g. "2.5KL, 5.5" or "4P, 4")
    const cleaned = orig.replace(/(\d),(\d{1,2})(?=\D|$)/g, "$1.$2");
    const parts = cleaned.split(/[;,]+/).map(p => p.trim()).filter(Boolean);

    let paidHours = 0;
    let unpaidHours = 0;
    let mainCode = null;
    let validToken = false;

    for (const part of parts) {
      const up = part.toUpperCase().replace(/\s+/g, "");

      // Pure paid leave code: P, L, NB, N
      if (["P", "L", "NB", "N"].includes(up)) {
        paidHours += 8;
        mainCode = mainCode || up;
        validToken = true;
        continue;
      }
      // Pure unpaid code: KL, TD
      if (["KL", "TD"].includes(up)) {
        unpaidHours += 8;
        mainCode = mainCode || up;
        validToken = true;
        continue;
      }
      // Half leave "0.5P", "P0.5", "0.5KL"
      const mHalf = up.match(/^(0\.5|1\/2)(P|L|NB|N|KL|TD)$/) || up.match(/^(P|L|NB|N|KL|TD)(0\.5|1\/2)$/);
      if (mHalf) {
        const c = /[A-Z]/.test(mHalf[1]) ? mHalf[1] : mHalf[2];
        if (["KL", "TD"].includes(c)) unpaidHours += 4;
        else paidHours += 4;
        mainCode = mainCode || c;
        validToken = true;
        continue;
      }
      // Combo "4P" / "4+4P" / "4/P" (in our app, "4P" means 4h worked + 4h paid leave = 8h;
      // on company sheets like "8P" = 8h paid leave; "2.5KL" = 2.5h unpaid)
      const mCombo4 = up.match(/^4[\+\/]?4?(P|L|NB|N|KL|TD)$/);
      if (mCombo4 && parts.length === 1) {
        const c = mCombo4[1];
        if (["KL", "TD"].includes(c)) {
          paidHours += 4;
          unpaidHours += 4;
        } else {
          paidHours += 8;
        }
        mainCode = mainCode || c;
        validToken = true;
        continue;
      }
      // General "<num><CODE>" or "<CODE><num>" e.g. "8P", "2.5KL", "6L", "P8"
      const mGen = up.match(/^(\d+(?:\.\d+)?)(P|L|NB|N|KL|TD)$/) || up.match(/^(P|L|NB|N|KL|TD)(\d+(?:\.\d+)?)$/);
      if (mGen) {
        const num = parseFloat(/^\d/.test(mGen[1]) ? mGen[1] : mGen[2]);
        const c = /[A-Z]/.test(mGen[1]) ? mGen[1] : mGen[2];
        if (!isNaN(num)) {
          if (["KL", "TD"].includes(c)) unpaidHours += num;
          else paidHours += num;
          mainCode = mainCode || c;
          validToken = true;
          continue;
        }
      }
      // Plain number
      if (/^-?\d+(?:\.\d+)?$/.test(up)) {
        const n = parseFloat(up);
        if (!isNaN(n)) {
          paidHours += n;
          validToken = true;
        }
      }
    }

    if (!validToken) {
      return { raw: orig, paidHours: 0, unpaidHours: 0, code: null, display: orig, isEmpty: false };
    }

    return {
      raw: orig,
      paidHours: Math.round(paidHours * 100) / 100,
      unpaidHours: Math.round(unpaidHours * 100) / 100,
      code: mainCode,
      display: orig,
      isEmpty: false
    };
  }

  function detectDayHeaderInArrayRow(row) {
    // Reject rows containing explicit rate labels (100%..390%) or decimal hours
    if (row.some(cell => parseRateToken(cell, false) !== null || /^\d+[.,]\d+$/.test(String(cell || "").trim()))) {
      return null;
    }
    // Returns { dayCols: [{ day, col }], rateColHint }
    const candidates = [];
    for (let c = 0; c < row.length; c++) {
      const d = parseDayHeaderToken(row[c]);
      if (d !== null) candidates.push({ day: d, col: c });
    }
    if (candidates.length < 5) return null;

    // Find longest mostly-ascending run (step 1..2)
    let bestRun = [];
    let curRun = [];
    for (const item of candidates) {
      if (curRun.length === 0) {
        curRun.push(item);
      } else {
        const prev = curRun[curRun.length - 1];
        if (item.day > prev.day && item.day - prev.day <= 3 && item.col > prev.col) {
          curRun.push(item);
        } else if (item.day === 1) {
          if (curRun.length > bestRun.length) bestRun = curRun;
          curRun = [item];
        }
      }
    }
    if (curRun.length > bestRun.length) bestRun = curRun;
    if (bestRun.length < 5) return null;

    return { dayCols: bestRun };
  }

  function mergeEmployeeRecord(map, code, name, dept) {
    const key = rawDigits(code) || stripVN(name) || `anon_${Object.keys(map).length}`;
    if (!map[key]) {
      map[key] = {
        key,
        code: rawDigits(code),
        name: String(name || "").trim(),
        dept: String(dept || "").trim(),
        days: {}
      };
    } else {
      if (!map[key].name && name) map[key].name = String(name).trim();
      if (!map[key].code && code) map[key].code = rawDigits(code);
    }
    return map[key];
  }

  // Parse 2D array rows (from SheetJS) into normalized employee records
  function parseRowsMatrix(rows, metaOut) {
    const empMap = {};
    let dayCols = null;
    let rateCol = -1;
    let codeCol = -1;
    let nameCol = -1;
    let currentEmp = null;
    const daysSeen = new Set();

    const findMetaCols = (headerRows, firstDayCol) => {
      let cCol = -1, nCol = -1, rCol = -1;
      for (const hr of headerRows) {
        if (!hr) continue;
        for (let c = 0; c < hr.length; c++) {
          const t = stripVN(hr[c]);
          const orig = String(hr[c] || "");
          if (cCol === -1 && c < firstDayCol && (t.includes("ma nhan vien") || t.includes("ma nv") || t.includes("msnv") || t.includes("ma so the") || orig.includes("工号"))) {
            cCol = c;
          }
          if (nCol === -1 && c < firstDayCol && (t.includes("ho ten") || t.includes("ho va ten") || orig.includes("姓名"))) {
            nCol = c;
          }
          if (rCol === -1 && (t.includes("ti le luong") || t.includes("ty le luong") || orig.includes("比率") || orig.includes("时间工资"))) {
            rCol = c;
          }
        }
      }
      return { cCol, nCol, rCol };
    };

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.length) continue;

      // 1. Check if this row is a day header row (supports multi-section sheets like 1..20 then 21..31)
      const hdr = detectDayHeaderInArrayRow(row);
      if (hdr) {
        dayCols = hdr.dayCols;
        const firstDayCol = dayCols[0].col;
        const lookback = [rows[r - 1], row, rows[r + 1]].filter(Boolean);
        const found = findMetaCols(lookback, firstDayCol);
        codeCol = found.cCol;
        nameCol = found.nCol;
        rateCol = found.rCol;
        currentEmp = null;
        continue;
      }

      if (!dayCols) continue;

      // 2. Detect rate token in this row (allow decimal 1/1.3/1.5 ONLY in the detected rateCol)
      let rate = null;
      let detectedRateCol = rateCol;
      if (rateCol >= 0 && row[rateCol] !== undefined) {
        rate = parseRateToken(row[rateCol], true);
      }
      if (rate === null) {
        const lastDayCol = dayCols[dayCols.length - 1].col;
        for (let c = Math.max(0, lastDayCol + 1); c < Math.min(row.length, lastDayCol + 5); c++) {
          const rt = parseRateToken(row[c], false);
          if (rt !== null) {
            rate = rt;
            detectedRateCol = c;
            break;
          }
        }
      }
      if (rate === null) {
        for (let c = 0; c < Math.min(row.length, dayCols[0].col); c++) {
          const rt = parseRateToken(row[c], false);
          if (rt !== null) {
            rate = rt;
            detectedRateCol = c;
            break;
          }
        }
      }
      if (rate === null) continue;
      if (rateCol === -1 && detectedRateCol >= 0) rateCol = detectedRateCol;

      // 3. Detect employee code / name on this row (usually present on 100% row or merged across 8 rows)
      let foundCode = "";
      let foundName = "";
      const firstDayCol = dayCols[0].col;

      if (codeCol >= 0 && row[codeCol] !== undefined && String(row[codeCol]).trim() !== "") {
        foundCode = String(row[codeCol]).trim();
      }
      if (nameCol >= 0 && row[nameCol] !== undefined && String(row[nameCol]).trim() !== "") {
        foundName = String(row[nameCol]).trim();
      }

      // Fallback heuristic if header labels didn't match
      if (!foundCode) {
        for (let c = 0; c < firstDayCol; c++) {
          const v = String(row[c] || "").trim();
          if (/^\d{4,12}$/.test(v) && !parseRateToken(v)) {
            foundCode = v;
            break;
          }
        }
      }
      if (!foundName && foundCode) {
        for (let c = 0; c < firstDayCol; c++) {
          const v = String(row[c] || "").trim();
          if (v && v !== foundCode && /[a-zA-ZÀ-ỹ]{2,}/.test(v) && !/^\d/.test(v) && !isLikelyNoiseNameToken(v)) {
            foundName = v;
            break;
          }
        }
      }

      // Start new employee record on 100% row OR whenever a new employee code appears
      if (foundCode || (rate === 100 && foundName)) {
        currentEmp = mergeEmployeeRecord(empMap, foundCode, foundName, "");
      } else if (!currentEmp && rate === 100) {
        currentEmp = mergeEmployeeRecord(empMap, "", `NV_row_${r + 1}`, "");
      }
      if (!currentEmp) continue;

      // 4. Read day values for this rate row
      const field = RATE_TO_FIELD[rate];
      for (const dc of dayCols) {
        const cellRaw = row[dc.col];
        daysSeen.add(dc.day);
        if (cellRaw !== undefined && cellRaw !== null && String(cellRaw).trim() !== "") {
          if (!currentEmp.days[dc.day]) currentEmp.days[dc.day] = {};
          currentEmp.days[dc.day][field] = String(cellRaw).trim();
        }
      }
    }

    if (metaOut) {
      Array.from(daysSeen).forEach(d => metaOut.daysSeen.add(d));
    }
    return Object.values(empMap).filter(e => e.code || Object.keys(e.days).length > 0);
  }

  function parseExcelBuffer(arrayBuffer, fileName) {
    if (!global.XLSX) throw new Error("Thiếu thư viện đọc Excel (SheetJS).");
    const isCsv = String(fileName || "").toLowerCase().endsWith(".csv");
    const wb = isCsv
      ? global.XLSX.read(new TextDecoder("utf-8").decode(arrayBuffer), { type: "string", raw: false })
      : global.XLSX.read(arrayBuffer, { type: "array" });
    const allEmpMap = {};
    const daysSeen = new Set();
    let sheetsUsed = 0;

    for (const sName of wb.SheetNames) {
      const ws = wb.Sheets[sName];
      if (!ws) continue;
      // Use formatted strings so "100%" stays "100%" instead of 1
      const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
      const meta = { daysSeen: new Set() };
      const emps = parseRowsMatrix(rows, meta);
      if (emps.length > 0) {
        sheetsUsed++;
        meta.daysSeen.forEach(d => daysSeen.add(d));
        emps.forEach(e => {
          const target = mergeEmployeeRecord(allEmpMap, e.code, e.name, e.dept);
          Object.keys(e.days).forEach(day => {
            if (!target.days[day]) target.days[day] = {};
            Object.assign(target.days[day], e.days[day]);
          });
        });
      }
    }

    const employees = Object.values(allEmpMap);
    const daysList = Array.from(daysSeen).sort((a, b) => a - b);
    return {
      sourceType: "excel",
      fileName,
      sheetsUsed,
      daysList,
      minDay: daysList.length ? daysList[0] : 0,
      maxDay: daysList.length ? daysList[daysList.length - 1] : 0,
      employees
    };
  }

  // Group PDF text items into horizontal lines sorted top -> bottom, left -> right
  function groupPdfItemsIntoLines(items, yTol = 3.2) {
    const valid = items
      .filter(it => it && typeof it.str === "string" && it.str.trim() !== "")
      .map(it => {
        const tx = it.transform || [1, 0, 0, 1, 0, 0];
        const x = tx[4];
        const y = tx[5];
        const w = it.width || (it.str.length * 4);
        return { str: it.str.trim(), x, y, w, cx: x + w / 2 };
      })
      .sort((a, b) => (b.y - a.y) || (a.x - b.x));

    const lines = [];
    for (const item of valid) {
      let line = null;
      for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
        if (Math.abs(lines[i].y - item.y) <= yTol) {
          line = lines[i];
          break;
        }
      }
      if (!line) {
        line = { y: item.y, items: [item] };
        lines.push(line);
      } else {
        line.items.push(item);
      }
    }
    lines.forEach(l => l.items.sort((a, b) => a.x - b.x));
    lines.sort((a, b) => b.y - a.y);
    return lines;
  }

  // Detect vertical row pitch from rate labels (100%..390%) so dense 13-employee PDFs never merge adjacent rows!
  function detectPdfRowPitch(items) {
    const buckets = {};
    for (const it of items || []) {
      if (!it || typeof it.str !== "string") continue;
      const s = it.str.trim();
      if (!/^(100|130|150|200|210|270|300|390)\s*%$/.test(s)) continue;
      const tx = it.transform || [1, 0, 0, 1, 0, 0];
      const bKey = Math.round(tx[4] / 12);
      if (!buckets[bKey]) buckets[bKey] = [];
      buckets[bKey].push(tx[5]);
    }
    let best = [];
    Object.values(buckets).forEach(arr => { if (arr.length > best.length) best = arr; });
    if (best.length < 4) return null;
    best.sort((a, b) => b - a);
    const deltas = [];
    for (let i = 1; i < best.length; i++) {
      const dy = best[i - 1] - best[i];
      if (dy > 1.2 && dy < 40) deltas.push(dy);
    }
    if (!deltas.length) return null;
    deltas.sort((a, b) => a - b);
    return deltas[Math.floor(deltas.length / 2)];
  }

  function splitCodeAndNameFromToken(str) {
    const sClean = String(str || "").replace(/\u00A0/g, " ").trim();
    if (!sClean) return { codes: [], names: [] };
    if (/^\d{4,12}$/.test(sClean)) return { codes: [sClean], names: [] };
    // Handle glued code+name from Excel/PDF e.g. "16006505Nguyễn Đình Quang Thái" or "16010838 Nguyễn"
    const mGlued = sClean.match(/^(\d{6,12})\s*([^\d\s].*)$/);
    if (mGlued) {
      const rest = mGlued[2].trim();
      return {
        codes: [mGlued[1]],
        names: (rest && !isLikelyNoiseNameToken(rest) && /[a-zA-ZÀ-ỹ]{2,}/.test(rest)) ? [rest] : []
      };
    }
    // Handle STT + code in one token e.g. "432 16010838" or "## 16010838 Nguyễn Công Thịnh"
    const mEmb = sClean.match(/\b(\d{6,12})\b/);
    if (mEmb) {
      const rest = sClean.replace(mEmb[1], " ").replace(/^\s*(?:##|\d{1,4})\s+/, "").replace(/\s+/g, " ").trim();
      return {
        codes: [mEmb[1]],
        names: (rest && !isLikelyNoiseNameToken(rest) && /[a-zA-ZÀ-ỹ]{2,}/.test(rest)) ? [rest] : []
      };
    }
    if (/[a-zA-ZÀ-ỹ]{2,}/.test(sClean) && !isLikelyNoiseNameToken(sClean)) {
      return { codes: [], names: [sClean] };
    }
    return { codes: [], names: [] };
  }

  // Parse PDF pages (already extracted via PDF.js getTextContent().items)
  function parsePdfItemsByPage(pagesItems, fileName, opts) {
    const options = opts || {};
    const isOcrMode = Boolean(options.ocrMode);
    const empMap = {};
    const daysSeen = new Set();
    let totalItems = 0;

    let lastColMap = null;
    let lastRateColX = null;
    let lastMaxDayX = null;
    let lastMinDayX = null;
    let lastCodeColX = null;
    let lastNameColX = null;
    let lastSpacing = isOcrMode ? 48 : 22;
    let diagBestRun = 0;
    let diagRateLines = 0;

    for (const pageItems of pagesItems) {
      const rawArr = pageItems || [];
      totalItems += rawArr.length;
      const detectedPitch = (!isOcrMode && options.yTol === undefined) ? detectPdfRowPitch(rawArr) : null;
      const pageYTol = (typeof options.yTol === "number" && options.yTol > 0)
        ? options.yTol
        : (detectedPitch ? Math.max(0.8, Math.min(3.2, detectedPitch * 0.35)) : 3.2);
      const effectiveRowPitch = detectedPitch || (isOcrMode ? Math.max(18, pageYTol * 2.8) : 10);

      const lines = groupPdfItemsIntoLines(rawArr, pageYTol);
      let colMap = lastColMap;
      let rateColX = lastRateColX;
      let maxDayX = lastMaxDayX;
      let minDayX = lastMinDayX;
      let codeColX = lastCodeColX;
      let nameColX = lastNameColX;
      let spacing = lastSpacing;

      // Helper to extract longest strictly increasing day header run (rejects data/OT rows like "2,3,4,5,6"!)
      const extractDayRun = (lineObj) => {
        // Guard 1: A real day header line NEVER contains a rate token (100%..390%)
        if (lineObj.items.some(it => parseRateToken(isOcrMode ? normalizeOcrRateToken(it.str) : it.str, false) !== null)) {
          return null;
        }
        // Guard 2: In text PDFs, a day header line NEVER contains decimal hours (e.g. "3.5", "4.5", "1.75")
        if (!isOcrMode && lineObj.items.some(it => /^\d+[.,]\d+$/.test(it.str.trim()))) {
          return null;
        }

        const dayCandidates = lineObj.items
          .map(it => {
            const rawStr = isOcrMode ? normalizeOcrDayHeader(it.str) : it.str.trim();
            return { day: parseDayHeaderToken(rawStr), padded: /^0\d$/.test(rawStr), cx: it.cx, x: it.x };
          })
          .filter(x => x.day !== null)
          .sort((a, b) => a.cx - b.cx);
        if (dayCandidates.length < 5) return null;

        const maxGap = isOcrMode ? 4 : 1; // Text PDFs have consecutive day headers (01, 02, 03...)
        const n = dayCandidates.length;
        const dp = new Array(n).fill(1);
        const prevIdx = new Array(n).fill(-1);
        let bestEnd = 0;

        for (let i = 0; i < n; i++) {
          for (let j = 0; j < i; j++) {
            const dStep = dayCandidates[i].day - dayCandidates[j].day;
            const xDiff = dayCandidates[i].cx - dayCandidates[j].cx;
            if (dStep >= 1 && dStep <= maxGap && xDiff > 4 && dp[j] + 1 > dp[i]) {
              dp[i] = dp[j] + 1;
              prevIdx[i] = j;
            }
          }
          if (dp[i] > dp[bestEnd]) bestEnd = i;
        }
        if (dp[bestEnd] < 5) return null;

        const run = [];
        for (let k = bestEnd; k !== -1; k = prevIdx[k]) run.push(dayCandidates[k]);
        run.reverse();

        // Guard 3: Require uniform horizontal column spacing (rejects random ascending OT cells across far-apart columns!)
        const stepXs = [];
        for (let i = 1; i < run.length; i++) {
          const ds = run[i].day - run[i - 1].day;
          if (ds > 0) stepXs.push((run[i].cx - run[i - 1].cx) / ds);
        }
        if (!stepXs.length) return null;
        const sortedSteps = [...stepXs].sort((a, b) => a - b);
        const medStep = sortedSteps[Math.floor(sortedSteps.length / 2)];
        const minOk = medStep * (isOcrMode ? 0.55 : 0.72);
        const maxOk = medStep * (isOcrMode ? 1.50 : 1.32);
        const uniformCount = stepXs.filter(sx => sx >= minOk && sx <= maxOk).length;
        if (uniformCount < Math.ceil(stepXs.length * 0.75)) return null;

        // Guard 4: Short all-single-digit unpadded runs (like "2,3,4,5,6") must be >= 6 consecutive or zero-padded ("01..05")
        const hasPaddedOrTwoDigit = run.some(r => r.padded || r.day >= 10);
        if (!isOcrMode && run.length < 6 && !hasPaddedOrTwoDigit) return null;

        return run;
      };

      const applyHeaderRun = (bestRun, liIdx) => {
        const diffs = [];
        for (let i = 1; i < bestRun.length; i++) {
          const step = bestRun[i].day - bestRun[i - 1].day;
          if (step > 0) diffs.push((bestRun[i].cx - bestRun[i - 1].cx) / step);
        }
        if (diffs.length) {
          diffs.sort((a, b) => a - b);
          spacing = diffs[Math.floor(diffs.length / 2)] || (isOcrMode ? 48 : 22);
        }

        // Fill missing intermediate day columns if OCR skipped a column number (e.g. 05, 07 -> interpolate 06)
        const expanded = [];
        for (let i = 0; i < bestRun.length; i++) {
          expanded.push(bestRun[i]);
          if (i + 1 < bestRun.length) {
            const gap = bestRun[i + 1].day - bestRun[i].day;
            if (gap > 1 && gap <= 6) {
              for (let d = bestRun[i].day + 1; d < bestRun[i + 1].day; d++) {
                const ratio = (d - bestRun[i].day) / gap;
                const cx = bestRun[i].cx + (bestRun[i + 1].cx - bestRun[i].cx) * ratio;
                expanded.push({ day: d, cx, x: cx - spacing * 0.25 });
              }
            }
          }
        }
        // Back-fill leading days (e.g. if OCR missed "01", estimate its X position!)
        if (expanded[0].day > 1 && expanded[0].day <= 6) {
          const first = expanded[0];
          for (let d = first.day - 1; d >= 1; d--) {
            const cx = first.cx - (first.day - d) * spacing;
            expanded.unshift({ day: d, cx, x: cx - spacing * 0.25 });
          }
        }

        colMap = expanded;
        minDayX = expanded[0].cx;
        maxDayX = expanded[expanded.length - 1].cx;
        codeColX = null;
        nameColX = null;
        // Look wider around day header line because vertically-merged header labels sit several rows above/below
        for (let hi = Math.max(0, liIdx - 5); hi <= Math.min(lines.length - 1, liIdx + 5); hi++) {
          for (const it of lines[hi].items) {
            if (it.cx >= minDayX - spacing * 0.4) continue;
            const tn = stripVN(it.str);
            if (codeColX === null && (tn.includes("ma nhan vien") || tn.includes("ma nv") || tn.includes("msnv") || it.str.includes("工号"))) {
              codeColX = it.cx;
            }
            if (nameColX === null && (tn.includes("ho ten") || tn.includes("ho va ten") || it.str.includes("姓名"))) {
              nameColX = it.cx;
            }
          }
        }
        rateColX = null;
        lastColMap = colMap;
        lastMinDayX = minDayX;
        lastMaxDayX = maxDayX;
        lastCodeColX = codeColX;
        lastNameColX = nameColX;
        lastSpacing = spacing;
      };

      // Pre-seed colMap if the first employee rows appear ABOVE the first day header on the same image/page
      if (!colMap) {
        for (let pi = 0; pi < lines.length; pi++) {
          const preRun = extractDayRun(lines[pi]);
          if (preRun) {
            applyHeaderRun(preRun, pi);
            break;
          }
        }
      }

      // Build ordered rate blocks on this page (decoupled from left-column line baselines!)
      const pageBlocks = [];
      let blockRows = [];
      const pushCurrentBlock = () => {
        if (!blockRows.length || !colMap) { blockRows = []; return; }
        const ys = blockRows.map(b => b.y);
        const yTop = Math.max.apply(null, ys);
        const yBottom = Math.min.apply(null, ys);
        pageBlocks.push({
          rows: blockRows,
          yTop,
          yBottom,
          yMid: (yTop + yBottom) / 2,
          colMap,
          minDayX,
          maxDayX,
          spacing,
          rateColX,
          codeColX,
          nameColX,
          leftItems: []
        });
        blockRows = [];
      };

      const diagRunLen = colMap ? colMap.length : 0;
      if (diagRunLen > diagBestRun) diagBestRun = diagRunLen;

      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        const bestRun = extractDayRun(line);
        if (bestRun) {
          pushCurrentBlock();
          applyHeaderRun(bestRun, li);
          if (colMap.length > diagBestRun) diagBestRun = colMap.length;
          continue;
        }
        if (!colMap) continue;

        let rateItem = null;
        let rateVal = null;
        for (const it of line.items) {
          const allowDec = (rateColX !== null && Math.abs(it.cx - rateColX) <= spacing * 0.45);
          const tokStr = isOcrMode ? normalizeOcrRateToken(it.str) : it.str;
          const rv = parseRateToken(tokStr, allowDec);
          if (rv !== null && it.cx > maxDayX - spacing * 0.2) {
            rateVal = rv;
            rateItem = it;
            break;
          }
        }
        if (rateVal === null) continue;

        diagRateLines++;
        if (rateItem) {
          rateColX = rateItem.cx;
          lastRateColX = rateColX;
        }
        const lastRate = blockRows.length ? blockRows[blockRows.length - 1].rate : null;
        if (lastRate !== null && (rateVal === 100 || rateVal <= lastRate)) {
          pushCurrentBlock();
        }
        blockRows.push({ rate: rateVal, y: line.y, items: line.items });
      }
      pushCurrentBlock();

      // Assign EVERY raw left-side token (code/name) to its enclosing/nearest Y-band block!
      // Works even when Excel/PDF prints all employee codes AFTER the grid or centers them between row 200% & 210%!
      if (pageBlocks.length > 0) {
        const validLeftRaw = rawArr
          .filter(it => it && typeof it.str === "string" && it.str.trim() !== "")
          .map(it => {
            const tx = it.transform || [1, 0, 0, 1, 0, 0];
            const x = tx[4];
            const y = tx[5];
            const w = it.width || (it.str.length * 4);
            return { str: it.str.trim(), x, y, w, cx: x + w / 2 };
          });

        const yBandPad = Math.max(2.5, effectiveRowPitch * 0.75);
        for (const it of validLeftRaw) {
          if (parseRateToken(it.str, false) !== null) continue;
          let bestBlk = null;
          let bestDist = Infinity;
          let bestMidDist = Infinity;
          for (const blk of pageBlocks) {
            if (blk.minDayX !== null && it.cx >= blk.minDayX - blk.spacing * 0.45) continue;
            const dInterval = (it.y >= blk.yBottom && it.y <= blk.yTop)
              ? 0
              : Math.min(Math.abs(it.y - blk.yTop), Math.abs(it.y - blk.yBottom));
            if (dInterval > yBandPad) continue;
            const dMid = Math.abs(it.y - blk.yMid);
            if (dInterval < bestDist || (dInterval === bestDist && dMid < bestMidDist)) {
              bestDist = dInterval;
              bestMidDist = dMid;
              bestBlk = blk;
            }
          }
          if (bestBlk) bestBlk.leftItems.push(it);
        }

        // Convert each populated block into an employee record
        for (const blk of pageBlocks) {
          const codeCandidates = [];
          const foundNameParts = [];
          for (const it of blk.leftItems) {
            const parts = splitCodeAndNameFromToken(it.str);
            parts.codes.forEach(c => codeCandidates.push({ str: c, x: it.x, y: it.y, cx: it.cx }));
            parts.names.forEach(n => foundNameParts.push({ str: n, x: it.x, y: it.y, cx: it.cx }));
          }
          let foundCode = "";
          if (codeCandidates.length > 0) {
            if (blk.codeColX !== null) {
              codeCandidates.sort((a, b) => Math.abs(a.cx - blk.codeColX) - Math.abs(b.cx - blk.codeColX));
            } else {
              codeCandidates.sort((a, b) => (b.str.length - a.str.length) || (a.cx - b.cx));
            }
            foundCode = codeCandidates[0].str;
          }
          let foundName = "";
          if (foundNameParts.length > 0) {
            let filtered = foundNameParts;
            if (blk.nameColX !== null) {
              const near = foundNameParts.filter(it => Math.abs(it.cx - blk.nameColX) <= Math.max(48, blk.spacing * 2.8));
              if (near.length > 0) filtered = near;
            }
            // Prefer the line closest to the block's vertical midpoint
            filtered.sort((a, b) => Math.abs(a.y - blk.yMid) - Math.abs(b.y - blk.yMid));
            const nameLineY = filtered[0].y;
            const nameYTol = Math.max(3, Math.min(20, effectiveRowPitch * 0.65));
            foundName = filtered
              .filter(it => Math.abs(it.y - nameLineY) <= nameYTol)
              .sort((a, b) => a.x - b.x)
              .map(it => it.str)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim();
          }

          if (!foundCode && !foundName) continue;
          const empRec = mergeEmployeeRecord(empMap, foundCode, foundName, "");
          for (const br of blk.rows) {
            const field = RATE_TO_FIELD[br.rate];
            if (!field) continue;
            for (const it of br.items) {
              if (blk.minDayX !== null && it.cx < blk.minDayX - blk.spacing * 0.55) continue;
              if (blk.maxDayX !== null && it.cx > blk.maxDayX + blk.spacing * 0.55) continue;
              if (blk.rateColX !== null && Math.abs(it.cx - blk.rateColX) < blk.spacing * 0.45 && parseRateToken(it.str, true) !== null) continue;
              let best = null;
              let bestDist = Infinity;
              for (const dc of blk.colMap) {
                const dist = Math.abs(it.cx - dc.cx);
                if (dist < bestDist) {
                  bestDist = dist;
                  best = dc;
                }
              }
              if (best && bestDist <= blk.spacing * 0.65) {
                const tok = isOcrMode ? normalizeOcrCellToken(it.str) : it.str;
                if (!tok) continue;
                daysSeen.add(best.day);
                if (!empRec.days[best.day]) empRec.days[best.day] = {};
                const prev = empRec.days[best.day][field];
                empRec.days[best.day][field] = prev ? joinPdfCellTokens(prev, tok) : tok;
              }
            }
          }
        }
      }
    }

    const employees = Object.values(empMap).filter(e => e.code || Object.keys(e.days).length > 0);
    const daysList = Array.from(daysSeen).sort((a, b) => a - b);
    // Count diagnostic signals to give actionable feedback if 0 employees matched
    let diagDayHeaderCount = 0;
    let diagRateCount = 0;
    let diagCodeCount = 0;
    if (!employees.length) {
      for (const pageItems of pagesItems) {
        for (const it of (pageItems || [])) {
          const s = String(it && it.str || "").trim();
          if (parseRateToken(isOcrMode ? normalizeOcrRateToken(s) : s, false) !== null) diagRateCount++;
          if (/\d{6,12}/.test(s)) diagCodeCount++;
        }
        const dbgLines = groupPdfItemsIntoLines(pageItems || [], options.yTol || 3.2);
        for (const dl of dbgLines) {
          const cands = dl.items.map(it => parseDayHeaderToken(isOcrMode ? normalizeOcrDayHeader(it.str) : it.str)).filter(d => d !== null);
          if (cands.length >= 5) diagDayHeaderCount = Math.max(diagDayHeaderCount, cands.length);
        }
      }
    }
    return {
      sourceType: "pdf",
      fileName,
      totalItems,
      isScanned: totalItems < 20,
      daysList,
      minDay: daysList.length ? daysList[0] : 0,
      maxDay: daysList.length ? daysList[daysList.length - 1] : 0,
      diag: { dayHeaders: diagDayHeaderCount, bestRun: diagBestRun, rateLines: diagRateLines, rates: diagRateCount, codes: diagCodeCount },
      employees
    };
  }

  function ensurePdfJs() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PDFJS_CDN;
      s.async = true;
      s.onload = () => {
        if (global.pdfjsLib) {
          global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
          resolve(global.pdfjsLib);
        } else {
          reject(new Error("Không khởi tạo được PDF.js."));
        }
      };
      s.onerror = () => {
        pdfJsPromise = null;
        reject(new Error("Không tải được thư viện đọc PDF. Hãy kiểm tra mạng hoặc xuất file Excel (.xlsx)."));
      };
      document.head.appendChild(s);
    });
    return pdfJsPromise;
  }

  // ========================================================
  // CLIENT-SIDE OCR FOR IMAGES & SCANNED PDFs (Tesseract.js)
  // ========================================================
  function cleanOcrBorderChars(str) {
    return String(str || "")
      .replace(/^[\|\¦\[\]\{\}~_«»`'"“”‘’]+|[\|\¦\[\]\{\}~_«»`'"“”‘’]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeOcrRateToken(raw) {
    let s = cleanOcrBorderChars(raw).replace(/[°º]/g, "").replace(/\s+/g, "");
    if (!s) return "";
    // Fix O/o -> 0 and I/l -> 1 when followed by "%" (or OCR "%" misread like "100%" -> "100%", "10096" -> "100%")
    if (s.includes("%")) {
      s = s.replace(/[Oo]/g, "0").replace(/[Il\|]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
    } else {
      const mBadPct = s.match(/^([123][013579]0)(?:96|9|8|\/|o|O|\*)$/);
      if (mBadPct && RATE_TO_FIELD[parseInt(mBadPct[1], 10)]) {
        return `${mBadPct[1]}%`;
      }
    }
    return s;
  }

  function normalizeOcrDayHeader(raw) {
    let s = cleanOcrBorderChars(raw).replace(/[.,:;]+$/g, "").replace(/\s+/g, "");
    if (!s || s.length > 4) return "";
    if (/^[0-9OoIl]{1,2}$/.test(s)) {
      return s.replace(/[Oo]/g, "0").replace(/[Il]/g, "1");
    }
    return s;
  }

  function normalizeOcrCellToken(raw) {
    let s = cleanOcrBorderChars(raw);
    if (!s) return "";
    // Keep pure single leave codes intact (especially uppercase L!)
    const upNoSpace = s.toUpperCase().replace(/\s+/g, "");
    if (["P", "L", "NB", "N", "KL", "TD"].includes(upNoSpace)) return upNoSpace;
    // Lowercase "p" attached to number -> "8P"
    s = s.replace(/(\d)([pklnbtd]{1,2})(?=[,;\s]|$)/gi, (_, d, c) => `${d}${c.toUpperCase()}`);
    // Fix O->0, l->1, S->5, B->8 only inside numeric/decimal contexts
    if (/^[\dOoIlSB.,;:\-\s]+$/.test(s)) {
      s = s.replace(/[Oo]/g, "0").replace(/[lI]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
    } else if (/^[\dOoIlSB.,]+(?:KL|TD|NB|P|L|N)/i.test(s)) {
      s = s.replace(/^([\dOoIlSB.,]+)/, m => m.replace(/[Oo]/g, "0").replace(/[lI]/g, "1").replace(/S/g, "5").replace(/B/g, "8"));
    }
    // Strip stray dots/dashes left alone
    if (/^[.\-:;|]+$/.test(s)) return "";
    return s.trim();
  }

  // Erase long thin table grid lines on a grayscale Uint8Array so borders aren't read as "|" or "1"
  function eraseGridLinesFromGray(gray, width, height) {
    const darkThr = 165;
    const minHRun = Math.max(60, Math.round(width * 0.22));
    const minVRun = Math.max(50, Math.round(height * 0.18));
    const hMask = new Uint8Array(gray.length);
    const vMask = new Uint8Array(gray.length);

    // 1. Horizontal long dark runs (max vertical thickness <= 9px)
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      let runStart = -1;
      for (let x = 0; x <= width; x++) {
        const isDark = x < width && gray[rowOff + x] < darkThr;
        if (isDark && runStart === -1) {
          runStart = x;
        } else if (!isDark && runStart !== -1) {
          if (x - runStart >= minHRun) {
            for (let rx = runStart; rx < x; rx++) hMask[rowOff + rx] = 1;
          }
          runStart = -1;
        }
      }
    }
    // Filter out thick horizontal dark bands (> 9px tall)
    for (let x = 0; x < width; x++) {
      let y = 0;
      while (y < height) {
        if (!hMask[y * width + x]) { y++; continue; }
        let y2 = y;
        while (y2 < height && hMask[y2 * width + x]) y2++;
        if (y2 - y > 9) {
          for (let ky = y; ky < y2; ky++) hMask[ky * width + x] = 0;
        }
        y = y2;
      }
    }

    // 2. Vertical long dark runs (max horizontal thickness <= 9px)
    for (let x = 0; x < width; x++) {
      let runStart = -1;
      for (let y = 0; y <= height; y++) {
        const isDark = y < height && gray[y * width + x] < darkThr;
        if (isDark && runStart === -1) {
          runStart = y;
        } else if (!isDark && runStart !== -1) {
          if (y - runStart >= minVRun) {
            for (let ry = runStart; ry < y; ry++) vMask[ry * width + x] = 1;
          }
          runStart = -1;
        }
      }
    }
    // Filter out thick vertical dark bands (> 9px wide)
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      let x = 0;
      while (x < width) {
        if (!vMask[rowOff + x]) { x++; continue; }
        let x2 = x;
        while (x2 < width && vMask[rowOff + x2]) x2++;
        if (x2 - x > 9) {
          for (let kx = x; kx < x2; kx++) vMask[rowOff + kx] = 0;
        }
        x = x2;
      }
    }

    let erased = 0;
    for (let i = 0; i < gray.length; i++) {
      if (hMask[i] || vMask[i]) {
        gray[i] = 255;
        erased++;
      }
    }
    return erased;
  }

  // Split very wide horizontal timesheet images into overlapping strips so each strip can upscale 2.5-3.2x!
  function computeWideImageTiles(width, height) {
    if (!width || !height) return [];
    const aspect = width / height;
    if (aspect < 1.9 || width < 1100) {
      return [{ sx: 0, sy: 0, sw: width, sh: height }];
    }
    const numCols = Math.min(4, Math.max(2, Math.ceil(aspect / 1.45)));
    const baseW = width / numCols;
    const overlap = Math.round(baseW * 0.14);
    const tiles = [];
    for (let i = 0; i < numCols; i++) {
      const sx = Math.max(0, Math.floor(i * baseW - (i === 0 ? 0 : overlap)));
      const ex = Math.min(width, Math.ceil((i + 1) * baseW + (i === numCols - 1 ? 0 : overlap)));
      tiles.push({ sx, sy: 0, sw: Math.max(1, ex - sx), sh: height });
    }
    return tiles;
  }

  // Merge words from overlapping tiles back into unified virtual coordinates & deduplicate overlaps
  function mergeTileOcrWords(tileResults, virtualScale = 2.0) {
    const all = [];
    for (const tr of tileResults || []) {
      const s = tr.scale || 1;
      const ox = tr.sx || 0;
      const oy = tr.sy || 0;
      for (const w of tr.words || []) {
        if (!w || !w.bbox) continue;
        const txt = cleanOcrBorderChars(w.text);
        if (!txt) continue;
        const x0 = (ox + w.bbox.x0 / s) * virtualScale;
        const y0 = (oy + w.bbox.y0 / s) * virtualScale;
        const x1 = (ox + w.bbox.x1 / s) * virtualScale;
        const y1 = (oy + w.bbox.y1 / s) * virtualScale;
        all.push({
          text: txt,
          confidence: typeof w.confidence === "number" ? w.confidence : 50,
          bbox: { x0, y0, x1, y1 },
          cx: (x0 + x1) / 2,
          cy: (y0 + y1) / 2,
          w: Math.max(1, x1 - x0),
          h: Math.max(1, y1 - y0)
        });
      }
    }
    // Sort higher confidence first so deduplication keeps the cleaner read in overlap zones
    all.sort((a, b) => b.confidence - a.confidence);
    const kept = [];
    for (const cur of all) {
      const curNorm = cur.text.toUpperCase();
      let isDup = false;
      for (const k of kept) {
        if (k.text.toUpperCase() !== curNorm) continue;
        const tolX = Math.max(10, Math.min(k.w, cur.w) * 0.7);
        const tolY = Math.max(6, Math.min(k.h, cur.h) * 0.65);
        if (Math.abs(k.cx - cur.cx) <= tolX && Math.abs(k.cy - cur.cy) <= tolY) {
          isDup = true;
          break;
        }
      }
      if (!isDup) kept.push(cur);
    }
    return kept;
  }

  function preprocessCanvasForOcr(srcCanvas) {
    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    if (!srcW || !srcH) return { canvas: srcCanvas, scale: 1 };

    // Upscale small screenshots / strips cleanly while staying safe for mobile RAM
    const maxSide = 3600;
    const maxPixels = 11000000;
    const longSide = Math.max(srcW, srcH);
    const shortSide = Math.min(srcW, srcH);
    const targetLong = shortSide < 350 ? 3200 : 2800;
    const maxScale = shortSide < 350 ? 3.5 : 3.2;
    let scale = longSide < targetLong ? Math.min(maxScale, targetLong / longSide) : 1;
    if (longSide * scale > maxSide) scale = maxSide / longSide;
    if (srcW * srcH * scale * scale > maxPixels) {
      scale = Math.sqrt(maxPixels / (srcW * srcH));
    }
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(srcCanvas, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const gray = new Uint8Array(w * h);

    // Grayscale (luminance turns yellow Sunday columns #FFFF00 -> bright ~226!)
    const hist = new Uint32Array(256);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = Math.min(255, Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]));
      gray[p] = lum;
      hist[lum]++;
    }

    // Percentile contrast stretch so gray scans become crisp black-on-white
    const totalPx = w * h;
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= totalPx * 0.01) { lo = v; break; }
    }
    acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += hist[v];
      if (acc >= totalPx * 0.12) { hi = v; break; }
    }
    const span = Math.max(40, hi - lo);
    for (let p = 0; p < gray.length; p++) {
      let g = Math.round(((gray[p] - lo) * 255) / span);
      if (g < 0) g = 0;
      else if (g > 255) g = 255;
      // Gently brighten near-white paper (including yellow Sunday background)
      if (g > 210) g = 255;
      gray[p] = g;
    }

    eraseGridLinesFromGray(gray, w, h);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const g = gray[p];
      data[i] = g;
      data[i + 1] = g;
      data[i + 2] = g;
      data[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return { canvas: out, scale };
  }

  function extractWordsFromTesseractResult(res) {
    const data = res && res.data ? res.data : {};
    if (Array.isArray(data.words) && data.words.length > 0) return data.words;
    const out = [];
    if (Array.isArray(data.blocks)) {
      data.blocks.forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => (l.words || []).forEach(w => out.push(w)))));
    }
    return out;
  }

  // Convert Tesseract word bounding boxes into PDF-style coordinate items + adaptive yTol
  function buildItemsFromOcrWords(words, imgHeight) {
    const cleaned = [];
    const heights = [];
    for (const w of words || []) {
      if (!w || !w.bbox) continue;
      const rawText = cleanOcrBorderChars(w.text);
      if (!rawText) continue;
      const { x0, y0, x1, y1 } = w.bbox;
      const bw = Math.max(1, x1 - x0);
      const bh = Math.max(1, y1 - y0);
      heights.push(bh);
      cleaned.push({
        str: rawText,
        x: x0,
        y: imgHeight - (y0 + y1) / 2,
        w: bw,
        h: bh
      });
    }
    heights.sort((a, b) => a - b);
    const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 16;
    const yTol = Math.max(4, Math.min(28, medianH * 0.65));

    // Merge split adjacent tokens like "100" + "%" -> "100%", "8" + "P" -> "8P"
    cleaned.sort((a, b) => (Math.abs(a.y - b.y) <= yTol ? a.x - b.x : b.y - a.y));
    const merged = [];
    for (const cur of cleaned) {
      const prev = merged[merged.length - 1];
      if (prev && Math.abs(prev.y - cur.y) <= yTol) {
        const gap = cur.x - (prev.x + prev.w);
        if (gap >= -4 && gap <= Math.max(12, medianH * 0.9)) {
          if (/^\d{3}$/.test(prev.str) && cur.str === "%") {
            prev.str = `${prev.str}%`;
            prev.w = (cur.x + cur.w) - prev.x;
            continue;
          }
          if (/^\d+(?:[.,]\d+)?$/.test(prev.str) && /^(P|p|L|NB|N|KL|TD)$/i.test(cur.str) && gap <= Math.max(8, medianH * 0.55)) {
            prev.str = `${prev.str}${cur.str.toUpperCase()}`;
            prev.w = (cur.x + cur.w) - prev.x;
            continue;
          }
        }
      }
      merged.push(Object.assign({}, cur));
    }

    const items = merged.map(it => ({
      str: it.str,
      width: it.w,
      transform: [1, 0, 0, 1, it.x, it.y]
    }));
    return { items, yTol };
  }

  function ensureTesseract() {
    if (global.Tesseract) return Promise.resolve(global.Tesseract);
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = TESSERACT_CDN;
      s.async = true;
      s.onload = () => {
        if (global.Tesseract) resolve(global.Tesseract);
        else reject(new Error("Không khởi tạo được thư viện OCR Tesseract.js."));
      };
      s.onerror = () => {
        tesseractPromise = null;
        reject(new Error("Không tải được bộ đọc ảnh OCR (Tesseract.js). Hãy kiểm tra kết nối mạng."));
      };
      document.head.appendChild(s);
    });
    return tesseractPromise;
  }

  function setOcrProgress(visible, pct = 0, label = "") {
    const wrap = document.getElementById("compareOcrProgressWrap");
    const bar = document.getElementById("compareOcrProgressBar");
    const text = document.getElementById("compareOcrProgressText");
    if (!wrap) return;
    wrap.classList.toggle("hidden", !visible);
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
    if (text) text.textContent = label;
  }

  async function runOcrOnCanvases(canvases, onProgress) {
    ocrCancelRequested = false;
    const Tesseract = await ensureTesseract();
    const pagesItems = [];
    let maxYTol = 4;

    if (onProgress) onProgress(5, "Đang khởi tạo bộ đọc ảnh OCR...");
    const worker = await Tesseract.createWorker("eng", 1, {
      logger: (m) => {
        if (!m || ocrCancelRequested) return;
        if (m.status === "recognizing text" && onProgress) {
          onProgress(15 + Math.round((m.progress || 0) * 75), `Đang nhận diện chữ & số (${Math.round((m.progress || 0) * 100)}%)...`);
        } else if (m.status === "loading language traineddata" && onProgress) {
          onProgress(8 + Math.round((m.progress || 0) * 7), "Đang tải dữ liệu nhận diện lần đầu...");
        }
      }
    });
    activeOcrWorker = worker;

    try {
      // PSM 6 on upscaled horizontal tiles captures far more table cells/digits than PSM 11
      await worker.setParameters({
        tessedit_pageseg_mode: "6",
        preserve_interword_spaces: "1"
      });
      const virtualScale = 2.0;
      let totalTasks = 0;
      const canvasTiles = canvases.map(c => {
        const ts = computeWideImageTiles(c.width, c.height);
        totalTasks += ts.length;
        return { canvas: c, tiles: ts };
      });
      let doneTasks = 0;

      for (let i = 0; i < canvasTiles.length; i++) {
        const { canvas: srcC, tiles } = canvasTiles[i];
        const tileResults = [];
        for (let t = 0; t < tiles.length; t++) {
          if (ocrCancelRequested) throw new Error("Đã hủy đọc ảnh OCR.");
          const tile = tiles[t];
          if (onProgress) {
            const pctBase = 15 + Math.round((doneTasks / Math.max(1, totalTasks)) * 75);
            const tileNote = tiles.length > 1 ? ` (dải ${t + 1}/${tiles.length} cho ảnh ngang lớn)` : "";
            onProgress(pctBase, `Đang đọc trang ${i + 1}/${canvasTiles.length}${tileNote}...`);
          }
          const sub = document.createElement("canvas");
          sub.width = tile.sw;
          sub.height = tile.sh;
          sub.getContext("2d").drawImage(srcC, tile.sx, tile.sy, tile.sw, tile.sh, 0, 0, tile.sw, tile.sh);
          const { canvas: prepped, scale } = preprocessCanvasForOcr(sub);
          // Tesseract.js v5+ disables blocks/words output unless explicitly requested via 3rd arg
          const res = await worker.recognize(prepped, {}, { blocks: true, text: true });
          if (ocrCancelRequested) throw new Error("Đã hủy đọc ảnh OCR.");
          const words = extractWordsFromTesseractResult(res);
          tileResults.push({ words, sx: tile.sx, sy: tile.sy, scale });
          doneTasks++;
        }
        const mergedWords = tiles.length > 1
          ? mergeTileOcrWords(tileResults, virtualScale)
          : mergeTileOcrWords(tileResults, virtualScale);
        const { items, yTol } = buildItemsFromOcrWords(mergedWords, srcC.height * virtualScale);
        pagesItems.push(items);
        if (yTol > maxYTol) maxYTol = yTol;
      }
      return { pagesItems, yTol: maxYTol };
    } finally {
      activeOcrWorker = null;
      try { await worker.terminate(); } catch (_) {}
    }
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Không đọc được file ảnh này."));
      };
      img.src = url;
    });
  }

  function canvasFromImage(img, cropNorm) {
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const r = cropNorm || { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.max(0, Math.round(r.x * natW));
    const sy = Math.max(0, Math.round(r.y * natH));
    const sw = Math.max(1, Math.min(natW - sx, Math.round(r.w * natW)));
    const sh = Math.max(1, Math.min(natH - sy, Math.round(r.h * natH)));
    const c = document.createElement("canvas");
    c.width = sw;
    c.height = sh;
    c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return c;
  }

  function updatePreviewToolbarUI() {
    document.querySelectorAll("[data-preview-zoom]").forEach(btn => {
      const z = parseFloat(btn.getAttribute("data-preview-zoom"));
      const active = Math.abs(z - previewZoom) < 0.05;
      btn.className = `min-h-[30px] px-2 py-1 rounded text-[11px] font-semibold transition ${active ? "bg-[#0F172A] text-white" : "bg-white text-[#475569] hover:bg-[#F1F5F9] border border-[#CBD5E1]"}`;
    });
    document.querySelectorAll("[data-preview-mode]").forEach(btn => {
      const m = btn.getAttribute("data-preview-mode");
      const active = m === previewMode;
      btn.className = `min-h-[30px] px-2.5 py-1 rounded text-[11px] font-semibold transition inline-flex items-center gap-1 ${active ? "bg-[#1D4ED8] text-white" : "bg-white text-[#475569] hover:bg-[#F1F5F9] border border-[#CBD5E1]"}`;
    });
    const canvas = document.getElementById("comparePreviewCanvas");
    if (canvas) {
      if (previewMode === "pan") {
        canvas.classList.remove("touch-none", "cursor-crosshair");
        canvas.classList.add("cursor-grab");
      } else {
        canvas.classList.add("touch-none", "cursor-crosshair");
        canvas.classList.remove("cursor-grab");
      }
    }
  }

  function drawPreviewCanvas() {
    const canvas = document.getElementById("comparePreviewCanvas");
    const btnRecrop = document.getElementById("btnOcrRecrop");
    if (!canvas || !currentSourceImage) return;
    const natW = currentSourceImage.naturalWidth || currentSourceImage.width;
    const natH = currentSourceImage.naturalHeight || currentSourceImage.height;
    const maxInternalW = previewZoom > 1 ? Math.min(2400, natW) : Math.min(1200, natW);
    const scale = natW > maxInternalW ? maxInternalW / natW : 1;
    canvas.width = Math.max(1, Math.round(natW * scale));
    canvas.height = Math.max(1, Math.round(natH * scale));
    canvas.style.width = previewZoom > 1 ? `${Math.round(previewZoom * 100)}%` : "100%";
    canvas.style.maxWidth = previewZoom > 1 ? "none" : "100%";
    const ctx = canvas.getContext("2d");
    ctx.drawImage(currentSourceImage, 0, 0, canvas.width, canvas.height);

    if (currentCropRect && currentCropRect.w > 0.02 && currentCropRect.h > 0.02) {
      const rx = currentCropRect.x * canvas.width;
      const ry = currentCropRect.y * canvas.height;
      const rw = currentCropRect.w * canvas.width;
      const rh = currentCropRect.h * canvas.height;
      ctx.fillStyle = "rgba(15, 23, 42, 0.42)";
      ctx.fillRect(0, 0, canvas.width, ry);
      ctx.fillRect(0, ry + rh, canvas.width, canvas.height - (ry + rh));
      ctx.fillRect(0, ry, rx, rh);
      ctx.fillRect(rx + rw, ry, canvas.width - (rx + rw), rh);
      ctx.strokeStyle = "#1D4ED8";
      ctx.lineWidth = Math.max(2.5, canvas.width / 450);
      ctx.strokeRect(rx, ry, rw, rh);
      btnRecrop?.removeAttribute("disabled");
    } else {
      btnRecrop?.setAttribute("disabled", "disabled");
    }
    updatePreviewToolbarUI();
  }

  function showImagePreview(img, url, fileName) {
    if (currentSourceImageUrl && currentSourceImageUrl !== url) {
      try { URL.revokeObjectURL(currentSourceImageUrl); } catch (_) {}
    }
    currentSourceImage = img;
    currentSourceImageUrl = url;
    currentSourceImageName = fileName || "anh-bang-cong.png";
    currentCropRect = null;
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const isWide = natH > 0 && (natW / natH) >= 2.0;
    previewZoom = isWide ? 1.5 : 1;
    previewMode = isWide ? "pan" : "crop";
    document.getElementById("compareImagePreviewWrap")?.classList.remove("hidden");
    const zoomImg = document.getElementById("compareLightboxImg");
    if (zoomImg) zoomImg.src = url;
    drawPreviewCanvas();
  }

  function hideImagePreview() {
    if (currentSourceImageUrl) {
      try { URL.revokeObjectURL(currentSourceImageUrl); } catch (_) {}
    }
    currentSourceImage = null;
    currentSourceImageUrl = "";
    currentSourceImageName = "";
    currentCropRect = null;
    document.getElementById("compareImagePreviewWrap")?.classList.add("hidden");
  }

  async function parsePdfBuffer(arrayBuffer, fileName) {
    const pdfjs = await ensurePdfJs();
    const doc = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const pagesItems = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      pagesItems.push(tc.items || []);
    }
    const parsed = parsePdfItemsByPage(pagesItems, fileName);
    if (parsed.isScanned && doc.numPages > 0) {
      parsed._pdfDoc = doc;
    }
    return parsed;
  }

  async function ocrScannedPdfDoc(doc, fileName) {
    const maxPages = Math.min(doc.numPages, 6);
    const canvases = [];
    for (let p = 1; p <= maxPages; p++) {
      setOcrProgress(true, 3, `Đang chuyển trang PDF ${p}/${maxPages} sang ảnh để đọc chữ...`);
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 2.5 });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      canvases.push(c);
    }
    const { pagesItems, yTol } = await runOcrOnCanvases(canvases, (pct, lbl) => setOcrProgress(true, pct, lbl));
    const parsed = parsePdfItemsByPage(pagesItems, fileName, { yTol, ocrMode: true });
    parsed.sourceType = "pdf_ocr";
    parsed.ocrPages = maxPages;
    parsed.totalPdfPages = doc.numPages;
    return parsed;
  }

  function matchEmployee(companyEmployees, targetCardId, targetName, opts) {
    if (!Array.isArray(companyEmployees) || !companyEmployees.length) return null;
    const allowPartial = Boolean(opts && opts.allowPartial);
    const qRaw = rawDigits(targetCardId);
    const qDigits = String(targetCardId || "").replace(/\D+/g, "");
    const qNorm = normCode(targetCardId);
    const qText = stripVN(targetCardId);
    const qName = stripVN(targetName);

    const empDigits = (e) => String(e && e.code || "").replace(/\D+/g, "");

    if (qRaw) {
      const exact = companyEmployees.find(e => e.code && (
        rawDigits(e.code) === qRaw ||
        normCode(e.code) === qNorm ||
        (qDigits.length >= 4 && empDigits(e) === qDigits)
      ));
      if (exact) return { emp: exact, matchType: "exact_code", matchCount: 1 };
    }
    if (qDigits && qDigits.length >= 3) {
      const suffixes = companyEmployees.filter(e => e.code && empDigits(e).endsWith(qDigits));
      if (suffixes.length === 1) return { emp: suffixes[0], matchType: "suffix_code", matchCount: 1 };
      if (suffixes.length > 1) {
        if (qName) {
          const byName = suffixes.find(e => stripVN(e.name) === qName);
          if (byName) return { emp: byName, matchType: "suffix_code_and_name", matchCount: suffixes.length };
        }
        return { emp: suffixes[0], matchType: "suffix_code_multi", matchCount: suffixes.length };
      }
    }
    if (allowPartial && qDigits && qDigits.length >= 3) {
      const partials = companyEmployees.filter(e => e.code && empDigits(e).includes(qDigits));
      if (partials.length >= 1) {
        return { emp: partials[0], matchType: partials.length === 1 ? "partial_code" : "partial_code_multi", matchCount: partials.length };
      }
    }
    if (qName) {
      const byName = companyEmployees.find(e => e.name && stripVN(e.name) === qName);
      if (byName) return { emp: byName, matchType: "exact_name", matchCount: 1 };
    }
    if (allowPartial && qText && qText.length >= 2 && /[a-z]/.test(qText)) {
      const exactByQuery = companyEmployees.find(e => e.name && stripVN(e.name) === qText);
      if (exactByQuery) return { emp: exactByQuery, matchType: "exact_name", matchCount: 1 };
      const byPartialName = companyEmployees.filter(e => e.name && stripVN(e.name).includes(qText));
      if (byPartialName.length >= 1) {
        return { emp: byPartialName[0], matchType: byPartialName.length === 1 ? "partial_name" : "partial_name_multi", matchCount: byPartialName.length };
      }
    }
    return null;
  }

  // Compare company employee days vs user's monthlyStore[month]
  function compareEmployeeData(compEmp, mineMonthData, daysToCompare, year, month) {
    const safeMine = (mineMonthData && typeof mineMonthData === "object") ? mineMonthData : {};
    const safeCompDays = (compEmp && compEmp.days) ? compEmp.days : {};
    const days = (Array.isArray(daysToCompare) && daysToCompare.length)
      ? daysToCompare
      : Array.from({ length: 31 }, (_, i) => i + 1);

    const rows = [];
    const totals = {};
    FIELD_ORDER.forEach(f => { totals[f] = { mine: 0, comp: 0, diff: 0 }; });

    let matchedDays = 0;
    let diffDays = 0;

    for (const day of days) {
      const mRow = safeMine[day] || {};
      const cRow = safeCompDays[day] || {};
      const shiftUpper = String(mRow.shift || "").toUpperCase();
      const isHolidayWork = (shiftUpper === "LDAY" || shiftUpper === "LNIGHT");
      let dayHasDiff = false;
      const dayItems = [];

      for (const field of FIELD_ORDER) {
        let myRaw = mRow[field];
        // Quy tắc ngày Lễ đi làm của app: không nhận 100% dù dữ liệu cũ có chữ 'L'
        if (field === "actual" && isHolidayWork && String(myRaw || "").toUpperCase() === "L") {
          myRaw = "";
        }
        const myParsed = parseCellValue(myRaw);
        const coParsed = parseCellValue(cRow[field]);

        const diff = Math.round((myParsed.paidHours - coParsed.paidHours) * 100) / 100;
        const isMatch = Math.abs(diff) <= 0.01 && Math.abs(myParsed.unpaidHours - coParsed.unpaidHours) <= 0.01;

        totals[field].mine = Math.round((totals[field].mine + myParsed.paidHours) * 100) / 100;
        totals[field].comp = Math.round((totals[field].comp + coParsed.paidHours) * 100) / 100;
        totals[field].diff = Math.round((totals[field].mine - totals[field].comp) * 100) / 100;

        let status = "match";
        let note = "";
        if (!isMatch) {
          dayHasDiff = true;
          if (diff > 0.01) status = "mine_higher";
          else if (diff < -0.01) status = "mine_lower";
          else status = "code_diff";
        } else if (myParsed.code && coParsed.code && myParsed.code === coParsed.code && myParsed.display !== coParsed.display) {
          note = `${myParsed.display} ↔ ${coParsed.display}`;
        }

        // Only keep rows where either side has data OR mismatch
        if (!myParsed.isEmpty || !coParsed.isEmpty || !isMatch) {
          dayItems.push({
            day,
            field,
            label: FIELD_LABELS[field],
            rateShort: FIELD_SHORT_RATE[field],
            mineDisplay: myParsed.display,
            compDisplay: coParsed.display,
            mineRaw: myParsed.raw,
            compRaw: coParsed.raw,
            mineHours: myParsed.paidHours,
            compHours: coParsed.paidHours,
            diff,
            status,
            note,
            compParsed: coParsed
          });
        }
      }

      if (dayHasDiff) diffDays++;
      else matchedDays++;

      rows.push({
        day,
        isSun: (year && month) ? (new Date(year, month - 1, day).getDay() === 0) : false,
        hasDiff: dayHasDiff,
        items: dayItems
      });
    }

    return {
      matchedDays,
      diffDays,
      totalDaysChecked: days.length,
      days,
      totals,
      rows
    };
  }

  function normalizeDayMap(raw) {
    if (!raw || typeof raw !== "object") return {};
    if (Array.isArray(raw)) {
      const out = {};
      for (let i = 1; i < raw.length; i++) {
        if (raw[i] && typeof raw[i] === "object") out[i] = raw[i];
      }
      return out;
    }
    return raw;
  }

  function getAppPeriod() {
    const now = new Date();
    const y = parseInt(global.currentYear, 10);
    const m = parseInt(global.currentMonth, 10);
    return {
      year: (y >= 2000 && y <= 2099) ? y : now.getFullYear(),
      month: (m >= 1 && m <= 12) ? m : (now.getMonth() + 1)
    };
  }

  function getTargetPeriod() {
    const app = getAppPeriod();
    const y = (compareTargetYear >= 2000 && compareTargetYear <= 2099) ? compareTargetYear : app.year;
    const m = (compareTargetMonth >= 1 && compareTargetMonth <= 12) ? compareTargetMonth : app.month;
    return { year: y, month: m };
  }

  function getMineMonthData(year, month) {
    const y = parseInt(year, 10);
    const m = parseInt(month, 10);
    const app = getAppPeriod();
    if (y === app.year && global.monthlyStore && global.monthlyStore[m]) {
      return normalizeDayMap(global.monthlyStore[m]);
    }
    const ys = global.allYearsStore && global.allYearsStore[y];
    if (ys && ys.attendance && ys.attendance[m] && typeof ys.attendance[m] === "object") {
      return normalizeDayMap(ys.attendance[m]);
    }
    const empData = global.employeesDataStore && global.employeesDataStore[global.currentEmpId];
    if (empData && empData.years && empData.years[y] && empData.years[y].attendance) {
      const mData = empData.years[y].attendance[m];
      if (mData && typeof mData === "object") return normalizeDayMap(mData);
    }
    if (typeof global.readAttStorage === "function") {
      const stored = global.readAttStorage(y, m, global.currentEmpId);
      if (stored && typeof stored === "object") return normalizeDayMap(stored);
    }
    return {};
  }

  function countRecordedDays(mineData) {
    if (!mineData || typeof mineData !== "object") return 0;
    let count = 0;
    for (const k of Object.keys(mineData)) {
      const row = mineData[k];
      if (!row || typeof row !== "object") continue;
      if (FIELD_ORDER.some(f => !parseCellValue(row[f]).isEmpty)) count++;
    }
    return count;
  }

  function syncTargetPeriodUI() {
    const { year, month } = getTargetPeriod();
    const app = getAppPeriod();
    const isDiff = (year !== app.year || month !== app.month);

    const monthLabel = document.getElementById("compareTargetMonthLabel");
    if (monthLabel) monthLabel.textContent = `Tháng ${month}/${year}`;

    const selM = document.getElementById("compareTargetMonth");
    if (selM) selM.value = String(month);

    const inpY = document.getElementById("compareTargetYear");
    if (inpY) inpY.value = String(year);

    const bar = document.getElementById("comparePeriodBar");
    if (bar) {
      bar.classList.toggle("border-amber-300", isDiff);
      bar.classList.toggle("bg-amber-50/50", isDiff);
      bar.classList.toggle("border-[#E2E8F0]", !isDiff);
      bar.classList.toggle("bg-[#F8FAFC]", !isDiff);
    }

    const diffWrap = document.getElementById("compareDifferentPeriodWrap");
    if (diffWrap) diffWrap.classList.toggle("hidden", !isDiff);

    const btnUseCur = document.getElementById("btnCompareUseCurrentMonth");
    if (btnUseCur) btnUseCur.textContent = `Về T${app.month}/${app.year}`;
  }

  function setTargetPeriod(newYear, newMonth, opts = {}) {
    const app = getAppPeriod();
    let y = parseInt(newYear, 10);
    let m = parseInt(newMonth, 10);
    if (!y || isNaN(y)) y = getTargetPeriod().year || app.year;
    if (!m || isNaN(m)) m = getTargetPeriod().month || app.month;
    y = Math.max(2000, Math.min(2099, y));
    m = Math.max(1, Math.min(12, m));

    compareTargetYear = y;
    compareTargetMonth = m;
    syncTargetPeriodUI();

    if (opts.triggerRender !== false && lastParsedMeta && lastParsedEmployees.length) {
      renderResultsUI();
      if (lastMatchedEmp) {
        updateStatusAfterMatch(
          lastMatchedEmp.code || lastMatchedEmp.name,
          { emp: lastMatchedEmp, matchType: lastMatchedType, matchCount: 1 },
          lastParsedEmployees.length
        );
      }
    }
    return { year: y, month: m };
  }

  function stepTargetMonth(delta) {
    const cur = getTargetPeriod();
    let m = cur.month + delta;
    let y = cur.year;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    return setTargetPeriod(y, m);
  }

  function stepTargetYear(delta) {
    const cur = getTargetPeriod();
    const targetY = Math.max(2000, Math.min(2099, cur.year + delta));
    const targetM = (delta < 0 && cur.month === 1) ? 12 : cur.month;
    return setTargetPeriod(targetY, targetM);
  }

  function applyCompanyValueToMine(day, field, compRaw, targetYear, targetMonth) {
    const fallbackPeriod = getTargetPeriod();
    const y = parseInt(targetYear, 10) || fallbackPeriod.year;
    const m = parseInt(targetMonth, 10) || fallbackPeriod.month;
    const parsed = parseCellValue(compRaw);
    let valueToSet = "";
    if (!parsed.isEmpty) {
      if (field === "actual" && parsed.code && ["P", "L", "NB", "N"].includes(parsed.code) && Math.abs(parsed.paidHours - 8) <= 0.01 && parsed.unpaidHours === 0) {
        valueToSet = parsed.code; // Keep clean "P" / "L" / "NB" / "N"
      } else if (parsed.unpaidHours > 0) {
        valueToSet = parsed.raw;
      } else {
        valueToSet = parsed.paidHours === 0 ? "" : parsed.paidHours;
      }
    }

    if (typeof global.applyExternalAttendanceCell === "function") {
      return Boolean(global.applyExternalAttendanceCell(y, m, day, field, valueToSet));
    }

    const app = getAppPeriod();
    const makeDefaultRow = () => {
      const isSun = (new Date(y, m - 1, day).getDay() === 0);
      return {
        shift: isSun ? "off" : "", std: isSun ? "" : 8, actual: "",
        ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
      };
    };

    if (y === app.year) {
      if (!global.monthlyStore) return false;
      global.monthlyStore[m] = normalizeDayMap(global.monthlyStore[m]);
      if (!global.monthlyStore[m][day]) global.monthlyStore[m][day] = makeDefaultRow();
      global.monthlyStore[m][day][field] = valueToSet;
      if (typeof global.writeAttStorage === "function") {
        global.writeAttStorage(y, m, global.monthlyStore[m], global.currentEmpId);
      }
      if (typeof global.saveYearToMemoryAndStorage === "function") {
        global.saveYearToMemoryAndStorage(y);
      }
      if (m === app.month) {
        if (typeof global.renderUnifiedTable === "function") global.renderUnifiedTable();
        if (typeof global.recalculateMonth === "function") global.recalculateMonth();
      }
      if (typeof global.triggerAutoSave === "function") global.triggerAutoSave();
      return true;
    }

    if (!global.allYearsStore) global.allYearsStore = {};
    if (!global.allYearsStore[y]) global.allYearsStore[y] = { attendance: {}, configs: {} };
    if (!global.allYearsStore[y].attendance || Array.isArray(global.allYearsStore[y].attendance)) {
      global.allYearsStore[y].attendance = {};
    }
    const mObj = normalizeDayMap(global.allYearsStore[y].attendance[m] || (typeof global.readAttStorage === "function" ? global.readAttStorage(y, m, global.currentEmpId) : null));
    if (!mObj[day]) mObj[day] = makeDefaultRow();
    mObj[day][field] = valueToSet;
    global.allYearsStore[y].attendance[m] = mObj;
    if (typeof global.writeAttStorage === "function") {
      global.writeAttStorage(y, m, mObj, global.currentEmpId);
    }
    if (typeof global.triggerAutoSave === "function") global.triggerAutoSave();
    return true;
  }

  function exportComparisonExcel() {
    if (!lastComparison || !lastMatchedEmp || !global.XLSX) return;
    const { year: y, month: m } = getTargetPeriod();
    const sheetRows = [
      [`ĐỐI CHIẾU CHẤM CÔNG THÁNG ${m}/${y}`],
      [`Mã NV công ty: ${lastMatchedEmp.code || "---"}`, `Họ tên: ${lastMatchedEmp.name || "---"}`, `File: ${lastParsedMeta?.fileName || ""}`],
      [],
      ["Ngày", "Loại giờ", "Bạn chấm", "Công ty chấm", "Giờ bạn", "Giờ công ty", "Chênh lệch (Bạn - CT)", "Kết quả"]
    ];
    lastComparison.rows.forEach(r => {
      r.items.forEach(it => {
        const resTxt = it.status === "match" ? "Khớp" : (it.diff > 0 ? "Bạn cao hơn" : (it.diff < 0 ? "Công ty cao hơn" : "Khác ký hiệu"));
        sheetRows.push([it.day, it.label, it.mineDisplay, it.compDisplay, it.mineHours, it.compHours, it.diff, resTxt]);
      });
    });
    sheetRows.push([]);
    sheetRows.push(["TỔNG HỢP THEO HỆ SỐ"]);
    sheetRows.push(["Loại giờ", "Tổng bạn", "Tổng công ty", "Chênh lệch (Bạn - CT)"]);
    FIELD_ORDER.forEach(f => {
      const t = lastComparison.totals[f];
      sheetRows.push([FIELD_LABELS[f], t.mine, t.comp, t.diff]);
    });

    const wb = global.XLSX.utils.book_new();
    const ws = global.XLSX.utils.aoa_to_sheet(sheetRows);
    global.XLSX.utils.book_append_sheet(wb, ws, "DoiChieu");
    const tag = (lastMatchedEmp.code || "NV").replace(/[^a-zA-Z0-9_-]/g, "");
    global.XLSX.writeFile(wb, `DoiChieu_ChamCong_${tag}_T${m}_${y}.xlsx`);
  }

  function getActiveEmployeeInfo() {
    const empId = global.currentEmpId;
    const list = Array.isArray(global.employeesList) ? global.employeesList : [];
    const emp = list.find(e => e.id === empId) || list[0] || { name: "", cardId: "" };
    return { id: emp.id || empId, name: emp.name || "", cardId: emp.cardId || "" };
  }

  function setStatus(msg, type = "info") {
    const el = document.getElementById("compareStatusBox");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.classList.remove("hidden", "bg-red-50", "border-red-200", "text-[#DC2626]", "bg-blue-50", "border-blue-200", "text-[#1D4ED8]", "bg-emerald-50", "border-emerald-200", "text-[#059669]");
    if (type === "error") el.classList.add("bg-red-50", "border-red-200", "text-[#DC2626]");
    else if (type === "ok") el.classList.add("bg-emerald-50", "border-emerald-200", "text-[#059669]");
    else el.classList.add("bg-blue-50", "border-blue-200", "text-[#1D4ED8]");
    el.textContent = msg;
  }

  function renderResultsUI() {
    const resultWrap = document.getElementById("compareResultSection");
    const empSelectWrap = document.getElementById("compareEmpPickerWrap");
    const empSelect = document.getElementById("compareEmpSelect");
    const matchInfoEl = document.getElementById("compareMatchInfo");
    const kpiEl = document.getElementById("compareKpiGrid");
    const totalsEl = document.getElementById("compareTotalsStrip");
    const desktopBody = document.getElementById("compareTableBody");
    const mobileList = document.getElementById("compareMobileCards");
    const btnExport = document.getElementById("btnExportCompareExcel");

    if (!resultWrap || !lastParsedMeta) return;
    resultWrap.classList.remove("hidden");

    if (empSelect && lastParsedEmployees.length) {
      const placeholderOpt = !lastMatchedEmp
        ? `<option value="" selected>-- Chọn nhân viên (${lastParsedEmployees.length} NV) --</option>`
        : "";
      empSelect.innerHTML = placeholderOpt + lastParsedEmployees.map(e =>
        `<option value="${esc(e.key)}" ${lastMatchedEmp && lastMatchedEmp.key === e.key ? "selected" : ""}>${esc(e.code || "---")} — ${esc(e.name || "(Không rõ tên)")}</option>`
      ).join("");
      empSelectWrap?.classList.remove("hidden");
    }

    if (!lastMatchedEmp) {
      if (matchInfoEl) matchInfoEl.innerHTML = `<span class="text-[#DC2626] font-semibold">Không tự động tìm thấy mã nhân viên của bạn trong file — hãy chọn thủ công trong danh sách bên trên.</span>`;
      if (kpiEl) kpiEl.innerHTML = "";
      if (totalsEl) totalsEl.innerHTML = "";
      if (desktopBody) desktopBody.innerHTML = "";
      if (mobileList) mobileList.innerHTML = "";
      btnExport?.classList.add("hidden");
      return;
    }

    const { year: y, month: m } = getTargetPeriod();
    const mineData = getMineMonthData(y, m);
    const recordedDaysCount = countRecordedDays(mineData);
    const daysToCheck = lastParsedMeta.daysList.length ? lastParsedMeta.daysList : [];
    lastComparison = compareEmployeeData(lastMatchedEmp, mineData, daysToCheck, y, m);

    if (matchInfoEl) {
      const matchHint = lastMatchedType && lastMatchedType.startsWith("suffix_")
        ? `<span class="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-50 text-[#B45309] border border-amber-200 text-[10px] font-medium">Khớp theo đuôi mã</span>`
        : (lastMatchedType === "exact_name"
          ? `<span class="ml-1.5 px-1.5 py-0.5 rounded-full bg-blue-50 text-[#1D4ED8] border border-blue-200 text-[10px] font-medium">Khớp theo họ tên</span>`
          : "");
      const emptyMineHint = recordedDaysCount === 0
        ? `<div class="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[#92400E] text-[10.5px] leading-snug">
            <i class="fa-regular fa-calendar-xmark mr-1"></i>
            Tháng <b>${m}/${y}</b> trên app hiện chưa có dữ liệu chấm công. Hãy chọn đúng tháng ở thanh <b>So sánh với</b> phía trên.
           </div>`
        : "";
      const isOcrSource = lastParsedMeta.sourceType === "image" || lastParsedMeta.sourceType === "pdf_ocr";
      const srcLabel = lastParsedMeta.sourceType === "image"
        ? "ẢNH OCR"
        : (lastParsedMeta.sourceType === "pdf_ocr" ? "PDF SCAN OCR" : lastParsedMeta.sourceType.toUpperCase());
      const ocrBanner = isOcrSource
        ? `<div class="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[#92400E] text-[10.5px] leading-snug">
            <i class="fa-solid fa-triangle-exclamation mr-1"></i>
            Kết quả đọc từ ảnh (OCR) có thể nhận nhầm số mờ/nhỏ — hãy đối chiếu lại với ảnh gốc ở khung xem trước trước khi bấm <b>Lấy số CT</b>.
           </div>`
        : "";
      matchInfoEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="font-semibold text-[#0F172A]">${esc(lastMatchedEmp.name || "---")}</span>
            <span class="ml-1.5 px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] text-[#1D4ED8] font-semibold num-font">${esc(lastMatchedEmp.code || "---")}</span>
            ${matchHint}
          </div>
          <span class="text-[11px] text-[#64748B]">Đối chiếu Tháng ${m}/${y} · File có ngày <b>${lastParsedMeta.minDay}–${lastParsedMeta.maxDay}</b> (${srcLabel})</span>
        </div>
        ${emptyMineHint}
        ${ocrBanner}
      `;
    }

    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="p-3 rounded-lg bg-[#F0FDF4] border border-emerald-200">
          <div class="text-[11px] text-[#166534] font-medium">Ngày khớp</div>
          <div class="text-lg font-bold text-[#059669] num-font">${lastComparison.matchedDays}</div>
        </div>
        <div class="p-3 rounded-lg ${lastComparison.diffDays > 0 ? "bg-red-50 border-red-200" : "bg-[#F8FAFC] border-[#E2E8F0]"} border">
          <div class="text-[11px] ${lastComparison.diffDays > 0 ? "text-[#991B1B]" : "text-[#64748B]"} font-medium">Ngày sai lệch</div>
          <div class="text-lg font-bold ${lastComparison.diffDays > 0 ? "text-[#DC2626]" : "text-[#0F172A]"} num-font">${lastComparison.diffDays}</div>
        </div>
        <div class="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
          <div class="text-[11px] text-[#64748B] font-medium">Đã đối chiếu</div>
          <div class="text-lg font-bold text-[#0F172A] num-font">${lastComparison.totalDaysChecked} ngày</div>
        </div>
      `;
    }

    if (totalsEl) {
      const chips = FIELD_ORDER.filter(f => lastComparison.totals[f].mine > 0 || lastComparison.totals[f].comp > 0 || Math.abs(lastComparison.totals[f].diff) > 0.01);
      totalsEl.innerHTML = chips.map(f => {
        const t = lastComparison.totals[f];
        const ok = Math.abs(t.diff) <= 0.01;
        const sign = t.diff > 0 ? "+" : "";
        return `<span class="inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] num-font ${ok ? "bg-white border-[#E2E8F0] text-[#475569]" : "bg-red-50 border-red-200 text-[#991B1B] font-semibold"}">
          <span>${FIELD_SHORT_RATE[f]}</span>: <b>${fmtH(t.mine)}</b>/<span>${fmtH(t.comp)}</span>
          ${ok ? '<i class="fa-solid fa-check text-[#059669] text-[9px]"></i>' : `<span>(${sign}${fmtH(t.diff)}h)</span>`}
        </span>`;
      }).join("");
    }

    // Update filter buttons
    document.querySelectorAll("[data-compare-filter]").forEach(btn => {
      const f = btn.getAttribute("data-compare-filter");
      const active = f === currentFilter;
      btn.className = `px-3 py-1.5 rounded-md text-xs font-semibold transition ${active ? "bg-white text-[#0F172A] shadow-2xs" : "text-[#64748B] hover:text-[#0F172A]"}`;
    });

    const flatItems = [];
    lastComparison.rows.forEach(r => {
      if (currentFilter === "diff" && !r.hasDiff) return;
      if (currentFilter === "match" && r.hasDiff) return;
      r.items.forEach(it => {
        if (currentFilter === "diff" && it.status === "match") return;
        flatItems.push(Object.assign({}, it, { isSun: r.isSun }));
      });
    });

    btnExport?.classList.toggle("hidden", false);

    if (!flatItems.length) {
      const emptyMsg = currentFilter === "diff"
        ? "Không có sai lệch nào giữa bảng của bạn và file công ty!"
        : "Không có dữ liệu phù hợp bộ lọc.";
      if (desktopBody) desktopBody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-[#059669] font-medium">${esc(emptyMsg)}</td></tr>`;
      if (mobileList) mobileList.innerHTML = `<div class="p-5 text-center rounded-xl bg-[#F0FDF4] border border-emerald-200 text-[#059669] font-medium">${esc(emptyMsg)}</div>`;
      return;
    }

    if (desktopBody) {
      desktopBody.innerHTML = flatItems.map(it => {
        const ok = it.status === "match";
        const sign = it.diff > 0 ? "+" : "";
        const diffCls = ok ? "text-[#059669]" : "text-[#DC2626] font-bold";
        const badge = ok
          ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-[#059669] border border-emerald-200 text-[10px] font-semibold">Khớp</span>`
          : `<span class="px-2 py-0.5 rounded-full bg-red-50 text-[#DC2626] border border-red-200 text-[10px] font-semibold">${it.diff > 0 ? "Bạn cao hơn" : (it.diff < 0 ? "Thiếu giờ" : "Khác ký hiệu")}</span>`;
        return `
          <tr class="${ok ? "bg-white" : "bg-red-50/35"} hover:bg-[#F8FAFC] border-b border-[#E2E8F0] num-font">
            <td class="px-3 py-2 font-semibold ${it.isSun ? "text-[#166534]" : "text-[#0F172A]"} whitespace-nowrap">Ngày ${it.day}/${m}${it.isSun ? " (CN)" : ""}</td>
            <td class="px-3 py-2 text-[#334155]">${esc(it.label)}</td>
            <td class="px-3 py-2 text-center font-semibold text-[#0F172A]">${esc(it.mineDisplay)}</td>
            <td class="px-3 py-2 text-center font-semibold text-[#1D4ED8]">${esc(it.compDisplay)}</td>
            <td class="px-3 py-2 text-center ${diffCls}">${ok ? (it.note ? esc(it.note) : "0") : `${sign}${fmtH(it.diff)} h`}</td>
            <td class="px-3 py-2 text-right whitespace-nowrap">
              ${badge}
              ${!ok ? `<button type="button" data-compare-apply="${it.day}|${it.field}" data-compare-raw="${esc(it.compRaw)}" class="ml-1.5 px-2 py-1 rounded border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[10px] font-semibold text-[#0F172A]">Lấy số CT</button>` : ""}
            </td>
          </tr>
        `;
      }).join("");
    }

    if (mobileList) {
      mobileList.innerHTML = flatItems.map(it => {
        const ok = it.status === "match";
        const sign = it.diff > 0 ? "+" : "";
        return `
          <div class="p-3 rounded-xl border ${ok ? "border-[#E2E8F0] bg-white" : "border-red-200 bg-red-50/40"} space-y-2 num-font">
            <div class="flex items-center justify-between gap-2">
              <div class="font-semibold text-[#0F172A]">Ngày ${it.day}/${m}${it.isSun ? " (CN)" : ""} · <span class="text-[#1D4ED8]">${esc(it.rateShort)}</span></div>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${ok ? "bg-emerald-50 text-[#059669] border border-emerald-200" : "bg-red-50 text-[#DC2626] border border-red-200"}">
                ${ok ? "Khớp" : `${sign}${fmtH(it.diff)} h`}
              </span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-[11px]">
              <div class="p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">Bạn chấm: <b class="text-[#0F172A]">${esc(it.mineDisplay)}</b></div>
              <div class="p-2 rounded-lg bg-[#EFF6FF] border border-blue-200">Công ty: <b class="text-[#1D4ED8]">${esc(it.compDisplay)}</b></div>
            </div>
            ${!ok ? `
              <button type="button" data-compare-apply="${it.day}|${it.field}" data-compare-raw="${esc(it.compRaw)}"
                class="w-full min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white active:bg-[#F1F5F9] text-xs font-semibold text-[#0F172A]">
                Lấy số công ty (${esc(it.compDisplay)}) cho ô này
              </button>
            ` : (it.note ? `<div class="text-[11px] text-[#64748B]">Ghi chú quy đổi: ${esc(it.note)}</div>` : "")}
          </div>
        `;
      }).join("");
    }
  }

  function isQueryMatchingActiveEmp(query, empInfo) {
    if (!query) return true;
    const q = String(query).replace(/\D+/g, "");
    const e = String(empInfo && empInfo.cardId || "").replace(/\D+/g, "");
    if (!q || !e) return false;
    return q === e || e.endsWith(q) || q.endsWith(e);
  }

  function updateStatusAfterMatch(queryText, mRes, totalEmpCount) {
    const { year: y, month: m } = getTargetPeriod();
    if (lastMatchedEmp) {
      const diffCount = lastComparison ? lastComparison.diffDays : 0;
      const empLabel = lastMatchedEmp.name
        ? `${lastMatchedEmp.name}${lastMatchedEmp.code ? ` (${lastMatchedEmp.code})` : ""}`
        : (lastMatchedEmp.code || "---");
      const multiNote = (mRes && mRes.matchCount > 1)
        ? ` (có ${mRes.matchCount} NV khớp "${queryText}" — có thể đổi trong danh sách)`
        : "";
      setStatus(
        diffCount === 0
          ? `Đã đối chiếu ${empLabel}${multiNote} với Tháng ${m}/${y}. Toàn bộ ${lastComparison.totalDaysChecked} ngày đều khớp!`
          : `Tìm thấy ${empLabel}${multiNote} — so với Tháng ${m}/${y} phát hiện ${diffCount} ngày có sai lệch.`,
        diffCount === 0 ? "ok" : "info"
      );
    } else {
      setStatus(`Không tìm thấy mã/tên "${queryText}" trong ${totalEmpCount} nhân viên đã đọc từ file. Hãy kiểm tra lại hoặc chọn đúng tên trong danh sách bên dưới.`, "error");
    }
  }

  function runManualRematch() {
    if (!lastParsedEmployees.length) {
      setStatus("Hãy tải file bảng công (Ảnh/PDF/Excel) trước khi tìm mã nhân viên.", "info");
      return;
    }
    const empInfo = getActiveEmployeeInfo();
    const overrideEl = document.getElementById("compareCodeOverride");
    const typed = overrideEl ? overrideEl.value.trim() : "";
    const queryCode = typed || empInfo.cardId;
    const fallbackName = isQueryMatchingActiveEmp(typed, empInfo) ? empInfo.name : "";
    const mRes = matchEmployee(lastParsedEmployees, queryCode, fallbackName, { allowPartial: true });
    lastMatchedEmp = mRes ? mRes.emp : null;
    lastMatchedType = mRes ? mRes.matchType : "";
    renderResultsUI();
    updateStatusAfterMatch(queryCode, mRes, lastParsedEmployees.length);
  }

  function applyParsedResult(parsed) {
    if (!parsed.employees || !parsed.employees.length) {
      document.getElementById("compareResultSection")?.classList.add("hidden");
      const diag = parsed.diag || {};
      const tokenInfo = (parsed.totalItems !== undefined && (parsed.sourceType === "image" || parsed.sourceType === "pdf_ocr"))
        ? ` (Mục: ${parsed.totalItems} · chuỗi ngày: ${diag.bestRun || 0}/${diag.dayHeaders || 0} · dòng % khớp: ${diag.rateLines || 0}/${diag.rates || 0} · mã NV 6+ số: ${diag.codes || 0}.)`
        : "";
      const extraHint = (parsed.sourceType === "image" || parsed.sourceType === "pdf_ocr")
        ? " Mẹo: bấm “Cắt vùng”, kéo khoanh đúng phần bên trái + cột ngày (bỏ bớt cột #N/A thừa bên phải), rồi bấm “Đọc lại vùng đã chọn”."
        : "";
      setStatus("Không nhận diện được bảng chấm công trong file. Hãy kiểm tra file có các cột ngày (01..31) và các dòng tỷ lệ 100%–390%." + tokenInfo + extraHint, "error");
      return;
    }

    lastParsedMeta = parsed;
    lastParsedEmployees = parsed.employees;

    const empInfo = getActiveEmployeeInfo();
    const overrideCodeEl = document.getElementById("compareCodeOverride");
    const typed = overrideCodeEl ? overrideCodeEl.value.trim() : "";
    const queryCode = typed || empInfo.cardId;
    const fallbackName = isQueryMatchingActiveEmp(typed, empInfo) ? empInfo.name : "";
    const mRes = matchEmployee(parsed.employees, queryCode, fallbackName, { allowPartial: Boolean(typed) });
    lastMatchedEmp = mRes ? mRes.emp : null;
    lastMatchedType = mRes ? mRes.matchType : "";

    currentFilter = "diff";
    renderResultsUI();
    updateStatusAfterMatch(queryCode, mRes, parsed.employees.length);
  }

  async function runOcrOnCurrentImage(cropNorm) {
    if (!currentSourceImage) return;
    setStatus("Đang đọc chữ và số từ ảnh bằng OCR...", "info");
    setOcrProgress(true, 5, "Đang xử lý ảnh (tăng nét & xóa đường kẻ bảng)...");
    try {
      const c = canvasFromImage(currentSourceImage, cropNorm);
      const { pagesItems, yTol } = await runOcrOnCanvases([c], (pct, lbl) => setOcrProgress(true, pct, lbl));
      const parsed = parsePdfItemsByPage(pagesItems, currentSourceImageName, { yTol, ocrMode: true });
      parsed.sourceType = "image";
      setOcrProgress(false);
      applyParsedResult(parsed);
    } catch (err) {
      setOcrProgress(false);
      setStatus("Lỗi đọc ảnh OCR: " + (err && err.message ? err.message : err), "error");
    }
  }

  async function handleFileSelected(file) {
    if (!file) return;
    const label = document.getElementById("compareFileLabel");
    const displayName = file.name || "anh-dan-tu-clipboard.png";
    if (label) label.textContent = displayName;
    setStatus("Đang đọc và phân tích file chấm công công ty...", "info");
    setOcrProgress(false);

    try {
      const ext = (displayName.split(".").pop() || "").toLowerCase();
      const isImage = (file.type && file.type.startsWith("image/")) || ["png", "jpg", "jpeg", "webp", "bmp"].includes(ext);

      if (isImage) {
        const { img, url } = await loadImageFromFile(file);
        showImagePreview(img, url, displayName);
        await runOcrOnCurrentImage(null);
        return;
      }

      hideImagePreview();
      const buf = await file.arrayBuffer();
      let parsed;
      if (ext === "pdf") {
        parsed = await parsePdfBuffer(buf, displayName);
        if (parsed.isScanned) {
          if (parsed._pdfDoc) {
            setStatus("PDF là bản scan ảnh — đang chuyển sang chế độ đọc ảnh OCR trực tiếp trên máy...", "info");
            parsed = await ocrScannedPdfDoc(parsed._pdfDoc, displayName);
            setOcrProgress(false);
          } else {
            document.getElementById("compareResultSection")?.classList.add("hidden");
            setStatus("PDF này là ảnh scan không đọc được. Vui lòng chụp ảnh rõ nét hoặc xuất file Excel (.xlsx).", "error");
            return;
          }
        }
      } else if (["xlsx", "xls", "csv"].includes(ext)) {
        parsed = parseExcelBuffer(buf, displayName);
      } else {
        setStatus("Định dạng chưa hỗ trợ. Vui lòng chọn ảnh (.png, .jpg, .webp), .xlsx, .xls, .csv hoặc .pdf.", "error");
        return;
      }

      applyParsedResult(parsed);
    } catch (err) {
      setOcrProgress(false);
      setStatus("Lỗi đọc file: " + (err && err.message ? err.message : err), "error");
    }
  }

  function openModal() {
    document.getElementById("headerActionsDropdown")?.classList.add("hidden");
    const modal = document.getElementById("modalCompareTimesheet");
    if (!modal) return;
    const empInfo = getActiveEmployeeInfo();
    const app = getAppPeriod();
    const curLabel = document.getElementById("compareActiveEmpLabel");
    const overrideEl = document.getElementById("compareCodeOverride");
    const empChanged = lastActiveEmpId !== empInfo.id;
    const appPeriodChanged = lastAppYear !== app.year || lastAppMonth !== app.month;
    lastActiveEmpId = empInfo.id;
    lastAppYear = app.year;
    lastAppMonth = app.month;
    if (compareTargetYear === null || compareTargetMonth === null || empChanged || appPeriodChanged) {
      compareTargetYear = app.year;
      compareTargetMonth = app.month;
    }
    if (curLabel) curLabel.textContent = `${empInfo.name || "---"}${empInfo.cardId ? ` (MST: ${empInfo.cardId})` : ""}`;
    if (overrideEl && (empChanged || !overrideEl.value)) overrideEl.value = empInfo.cardId || "";
    syncTargetPeriodUI();
    if (lastParsedMeta && lastParsedEmployees.length) {
      if (empChanged) {
        const mRes = matchEmployee(lastParsedEmployees, empInfo.cardId, empInfo.name);
        lastMatchedEmp = mRes ? mRes.emp : null;
        lastMatchedType = mRes ? mRes.matchType : "";
      }
      renderResultsUI();
      if (lastMatchedEmp) {
        updateStatusAfterMatch(
          lastMatchedEmp.code || lastMatchedEmp.name,
          { emp: lastMatchedEmp, matchType: lastMatchedType, matchCount: 1 },
          lastParsedEmployees.length
        );
      }
    }
    modal.classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modalCompareTimesheet")?.classList.add("hidden");
  }

  function setupCompareControls() {
    const modal = document.getElementById("modalCompareTimesheet");
    const btnOpen = document.getElementById("btnOpenCompareModal");
    const btnOpenMenu = document.getElementById("btnOpenCompareMenu");
    const btnClose = document.getElementById("btnCloseCompareModal");
    const btnCloseFooter = document.getElementById("btnCloseCompareFooter");
    const inputFile = document.getElementById("inputCompareFile");
    const empSelect = document.getElementById("compareEmpSelect");
    const btnRematch = document.getElementById("btnCompareRematch");
    const btnExport = document.getElementById("btnExportCompareExcel");

    if (!modal) return;
    if (btnOpen) btnOpen.addEventListener("click", openModal);
    if (btnOpenMenu) btnOpenMenu.addEventListener("click", openModal);
    if (btnClose) btnClose.addEventListener("click", closeModal);
    if (btnCloseFooter) btnCloseFooter.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });

    // Target Month / Year Selector controls
    document.getElementById("btnComparePrevMonth")?.addEventListener("click", () => stepTargetMonth(-1));
    document.getElementById("btnCompareNextMonth")?.addEventListener("click", () => stepTargetMonth(1));
    document.getElementById("btnComparePrevYear")?.addEventListener("click", () => stepTargetYear(-1));
    document.getElementById("btnCompareNextYear")?.addEventListener("click", () => stepTargetYear(1));
    document.getElementById("compareTargetMonth")?.addEventListener("change", (e) => {
      setTargetPeriod(getTargetPeriod().year, parseInt(e.target.value, 10));
    });
    const targetYearInp = document.getElementById("compareTargetYear");
    if (targetYearInp) {
      targetYearInp.addEventListener("change", (e) => {
        setTargetPeriod(parseInt(e.target.value, 10), getTargetPeriod().month);
      });
      targetYearInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          targetYearInp.blur();
          setTargetPeriod(parseInt(targetYearInp.value, 10), getTargetPeriod().month);
        }
      });
    }
    document.getElementById("btnCompareUseCurrentMonth")?.addEventListener("click", () => {
      const app = getAppPeriod();
      setTargetPeriod(app.year, app.month);
    });

    if (inputFile) {
      inputFile.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) handleFileSelected(file);
        inputFile.value = "";
      });
    }

    const dropZone = document.getElementById("compareDropZone");
    if (dropZone) {
      ["dragenter", "dragover"].forEach(ev => {
        dropZone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropZone.classList.add("border-[#1D4ED8]", "bg-blue-50/50");
        });
      });
      ["dragleave", "drop"].forEach(ev => {
        dropZone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropZone.classList.remove("border-[#1D4ED8]", "bg-blue-50/50");
        });
      });
      dropZone.addEventListener("drop", (e) => {
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handleFileSelected(file);
      });
    }

    if (empSelect) {
      empSelect.addEventListener("change", () => {
        const chosen = lastParsedEmployees.find(x => x.key === empSelect.value);
        if (chosen) {
          lastMatchedEmp = chosen;
          lastMatchedType = "manual";
          const overrideEl = document.getElementById("compareCodeOverride");
          if (overrideEl && chosen.code) overrideEl.value = chosen.code;
          renderResultsUI();
          updateStatusAfterMatch(chosen.code || chosen.name, { emp: chosen, matchType: "manual", matchCount: 1 }, lastParsedEmployees.length);
        }
      });
    }

    if (btnRematch) {
      btnRematch.addEventListener("click", () => {
        document.getElementById("compareCodeOverride")?.blur();
        runManualRematch();
      });
    }

    const overrideInput = document.getElementById("compareCodeOverride");
    if (overrideInput) {
      overrideInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          overrideInput.blur();
          runManualRematch();
        }
      });
    }

    if (btnExport) btnExport.addEventListener("click", exportComparisonExcel);

    // Cancel OCR button
    document.getElementById("btnCancelOcr")?.addEventListener("click", async () => {
      ocrCancelRequested = true;
      if (activeOcrWorker) {
        try { await activeOcrWorker.terminate(); } catch (_) {}
      }
      setOcrProgress(false);
    });

    // Image drag-to-crop controls
    const previewCanvas = document.getElementById("comparePreviewCanvas");
    const getCanvasNormPt = (e) => {
      const rect = previewCanvas.getBoundingClientRect();
      const clientX = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
      const clientY = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
      return {
        x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
      };
    };
    if (previewCanvas) {
      const startDrag = (e) => {
        if (!currentSourceImage || previewMode !== "crop") return;
        e.preventDefault();
        isDraggingCrop = true;
        dragStartPt = getCanvasNormPt(e);
        currentCropRect = { x: dragStartPt.x, y: dragStartPt.y, w: 0, h: 0 };
      };
      const moveDrag = (e) => {
        if (!isDraggingCrop || !dragStartPt) return;
        e.preventDefault();
        const pt = getCanvasNormPt(e);
        currentCropRect = {
          x: Math.min(dragStartPt.x, pt.x),
          y: Math.min(dragStartPt.y, pt.y),
          w: Math.abs(pt.x - dragStartPt.x),
          h: Math.abs(pt.y - dragStartPt.y)
        };
        drawPreviewCanvas();
      };
      const endDrag = () => {
        if (!isDraggingCrop) return;
        isDraggingCrop = false;
        dragStartPt = null;
        if (currentCropRect && (currentCropRect.w < 0.03 || currentCropRect.h < 0.03)) {
          currentCropRect = null;
        }
        drawPreviewCanvas();
      };
      previewCanvas.addEventListener("mousedown", startDrag);
      window.addEventListener("mousemove", moveDrag);
      window.addEventListener("mouseup", endDrag);
      previewCanvas.addEventListener("touchstart", startDrag, { passive: false });
      previewCanvas.addEventListener("touchmove", moveDrag, { passive: false });
      previewCanvas.addEventListener("touchend", endDrag);
    }

    document.querySelectorAll("[data-preview-zoom]").forEach(btn => {
      btn.addEventListener("click", () => {
        previewZoom = parseFloat(btn.getAttribute("data-preview-zoom")) || 1;
        drawPreviewCanvas();
      });
    });
    document.querySelectorAll("[data-preview-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        previewMode = btn.getAttribute("data-preview-mode") || "crop";
        updatePreviewToolbarUI();
      });
    });

    document.getElementById("btnOcrRecrop")?.addEventListener("click", () => {
      if (currentCropRect) runOcrOnCurrentImage(currentCropRect);
    });
    document.getElementById("btnOcrResetCrop")?.addEventListener("click", () => {
      currentCropRect = null;
      drawPreviewCanvas();
      runOcrOnCurrentImage(null);
    });
    document.getElementById("btnOpenImageZoom")?.addEventListener("click", () => {
      document.getElementById("compareImageLightbox")?.classList.remove("hidden");
    });
    document.getElementById("btnCloseImageLightbox")?.addEventListener("click", () => {
      document.getElementById("compareImageLightbox")?.classList.add("hidden");
    });
    document.getElementById("compareImageLightbox")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) e.currentTarget.classList.add("hidden");
    });

    // Paste screenshot (Ctrl+V / Cmd+V) directly while modal is open
    document.addEventListener("paste", (e) => {
      if (modal.classList.contains("hidden")) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const it of items) {
        if (it.type && it.type.startsWith("image/")) {
          const imgFile = it.getAsFile();
          if (imgFile) {
            e.preventDefault();
            handleFileSelected(imgFile);
            break;
          }
        }
      }
    });

    modal.addEventListener("click", (e) => {
      const fBtn = e.target.closest("[data-compare-filter]");
      if (fBtn) {
        currentFilter = fBtn.getAttribute("data-compare-filter");
        renderResultsUI();
        return;
      }
      const applyBtn = e.target.closest("[data-compare-apply]");
      if (applyBtn) {
        const [dStr, field] = applyBtn.getAttribute("data-compare-apply").split("|");
        const day = parseInt(dStr, 10);
        const raw = applyBtn.getAttribute("data-compare-raw") || "";
        const { year: y, month: m } = getTargetPeriod();
        if (!confirm(`Cập nhật Ngày ${day}/${m}/${y} · ${FIELD_LABELS[field] || field} theo số công ty (${raw || "trống"})?`)) return;
        if (applyCompanyValueToMine(day, field, raw, y, m)) {
          renderResultsUI();
          if (lastMatchedEmp) {
            updateStatusAfterMatch(
              lastMatchedEmp.code || lastMatchedEmp.name,
              { emp: lastMatchedEmp, matchType: lastMatchedType, matchCount: 1 },
              lastParsedEmployees.length
            );
          }
          if (typeof global.showToast === "function") {
            global.showToast(`Đã cập nhật Ngày ${day}/${m}/${y} (${FIELD_LABELS[field]}) theo số công ty!`);
          }
        }
      }
    });
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", setupCompareControls);
  }

  global.TimesheetCompare = {
    parseCellValue,
    parseRowsMatrix,
    parseExcelBuffer,
    parsePdfItemsByPage,
    matchEmployee,
    compareEmployeeData,
    eraseGridLinesFromGray,
    computeWideImageTiles,
    mergeTileOcrWords,
    normalizeOcrCellToken,
    normalizeOcrRateToken,
    normalizeOcrDayHeader,
    buildItemsFromOcrWords,
    getTargetPeriod,
    setTargetPeriod,
    stepTargetMonth,
    stepTargetYear,
    getMineMonthData,
    applyCompanyValueToMine,
    openModal
  };
})(typeof window !== "undefined" ? window : globalThis);
