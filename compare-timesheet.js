// ========================================================
// COMPANY TIMESHEET IMPORTER & COMPARATOR (Excel / PDF)
// Đối chiếu giờ công của bạn với file chấm công công ty
// Hỗ trợ: .xlsx, .xls, .csv (SheetJS) & .pdf text (PDF.js lazy-load)
// ========================================================
(function (global) {
  "use strict";

  const PDFJS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
  const PDFJS_WORKER_CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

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
    if (/^(SMT|FCT|QA|QC|HR|IT|RD|PE|ME|TE|IE|OP|N\/A|NA|ENG|PRO|ASSY|KPI|OT|CN|STT|SIGN)$/i.test(s)) return true;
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

  // Parse PDF pages (already extracted via PDF.js getTextContent().items)
  function parsePdfItemsByPage(pagesItems, fileName) {
    const empMap = {};
    const daysSeen = new Set();
    let totalItems = 0;

    let lastColMap = null;
    let lastRateColX = null;
    let lastMaxDayX = null;
    let lastMinDayX = null;
    let lastCodeColX = null;
    let lastNameColX = null;
    let lastSpacing = 22;

    for (const pageItems of pagesItems) {
      totalItems += (pageItems || []).length;
      const lines = groupPdfItemsIntoLines(pageItems || []);
      let colMap = lastColMap;
      let rateColX = lastRateColX;
      let maxDayX = lastMaxDayX;
      let minDayX = lastMinDayX;
      let codeColX = lastCodeColX;
      let nameColX = lastNameColX;
      let spacing = lastSpacing;
      let currentEmp = null;

      // Remember recent employee header tokens because merged vertical cells sometimes center code/name on row 4 of 8!
      let blockRows = [];
      const flushBlock = () => {
        if (!blockRows.length || !colMap) return;
        let codeCandidates = [];
        let foundNameParts = [];

        // Gather tokens to the left of day column 01 across the block
        for (const br of blockRows) {
          for (const it of br.items) {
            if (minDayX !== null && it.cx >= minDayX - spacing * 0.55) continue;
            if (parseRateToken(it.str, false) !== null) continue;
            if (/^\d{4,12}$/.test(it.str)) {
              codeCandidates.push(it);
            } else if (/[a-zA-ZÀ-ỹ]{2,}/.test(it.str) && !isLikelyNoiseNameToken(it.str)) {
              foundNameParts.push(it);
            }
          }
        }
        // Pick code closest to codeColX (or longest code / fallback)
        let foundCode = "";
        if (codeCandidates.length > 0) {
          if (codeColX !== null) {
            codeCandidates.sort((a, b) => Math.abs(a.cx - codeColX) - Math.abs(b.cx - codeColX));
          } else {
            codeCandidates.sort((a, b) => b.str.length - a.str.length);
          }
          foundCode = codeCandidates[0].str;
        }
        // Reconstruct Vietnamese name cleanly (prioritize nameColX when detected)
        let foundName = "";
        if (foundNameParts.length > 0) {
          let filtered = foundNameParts;
          if (nameColX !== null) {
            const near = foundNameParts.filter(it => Math.abs(it.cx - nameColX) <= Math.max(48, spacing * 2.6));
            if (near.length > 0) filtered = near;
          }
          const nameLineY = filtered[0].y;
          foundName = filtered
            .filter(it => Math.abs(it.y - nameLineY) <= 5)
            .sort((a, b) => a.x - b.x)
            .map(it => it.str)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
        }

        if (foundCode || foundName) {
          currentEmp = mergeEmployeeRecord(empMap, foundCode, foundName, "");
          for (const br of blockRows) {
            const field = RATE_TO_FIELD[br.rate];
            if (!field) continue;
            for (const it of br.items) {
              if (minDayX !== null && it.cx < minDayX - spacing * 0.55) continue;
              if (maxDayX !== null && it.cx > maxDayX + spacing * 0.55) continue;
              if (rateColX !== null && Math.abs(it.cx - rateColX) < spacing * 0.45 && parseRateToken(it.str, true) !== null) continue;
              // Match nearest day column
              let best = null;
              let bestDist = Infinity;
              for (const dc of colMap) {
                const dist = Math.abs(it.cx - dc.cx);
                if (dist < bestDist) {
                  bestDist = dist;
                  best = dc;
                }
              }
              if (best && bestDist <= spacing * 0.65) {
                daysSeen.add(best.day);
                if (!currentEmp.days[best.day]) currentEmp.days[best.day] = {};
                const prev = currentEmp.days[best.day][field];
                currentEmp.days[best.day][field] = prev ? joinPdfCellTokens(prev, it.str) : it.str;
              }
            }
          }
        }
        blockRows = [];
      };

      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        // 1. Detect day header line (>= 5 ascending days 01..31)
        const dayCandidates = line.items
          .map(it => ({ day: parseDayHeaderToken(it.str), cx: it.cx, x: it.x }))
          .filter(x => x.day !== null);
        if (dayCandidates.length >= 5) {
          let bestRun = [];
          let curRun = [];
          for (const dc of dayCandidates) {
            if (!curRun.length) curRun.push(dc);
            else {
              const prev = curRun[curRun.length - 1];
              if (dc.day > prev.day && dc.day - prev.day <= 3 && dc.cx > prev.cx) curRun.push(dc);
              else if (dc.day === 1) {
                if (curRun.length > bestRun.length) bestRun = curRun;
                curRun = [dc];
              }
            }
          }
          if (curRun.length > bestRun.length) bestRun = curRun;
          if (bestRun.length >= 5) {
            flushBlock();
            colMap = bestRun;
            minDayX = bestRun[0].cx;
            maxDayX = bestRun[bestRun.length - 1].cx;
            const diffs = [];
            for (let i = 1; i < bestRun.length; i++) {
              const step = bestRun[i].day - bestRun[i - 1].day;
              if (step > 0) diffs.push((bestRun[i].cx - bestRun[i - 1].cx) / step);
            }
            if (diffs.length) {
              diffs.sort((a, b) => a - b);
              spacing = diffs[Math.floor(diffs.length / 2)] || 22;
            }
            // Detect codeColX & nameColX from surrounding header lines (current & nearby lines)
            codeColX = null;
            nameColX = null;
            for (let hi = Math.max(0, li - 2); hi <= Math.min(lines.length - 1, li + 2); hi++) {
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
            continue;
          }
        }

        if (!colMap) continue;

        // 2. Detect rate token ("100%", "130%", ..., "390%") on this line
        let rateItem = null;
        let rateVal = null;
        for (const it of line.items) {
          const allowDec = (rateColX !== null && Math.abs(it.cx - rateColX) <= spacing * 0.45);
          const rv = parseRateToken(it.str, allowDec);
          if (rv !== null && it.cx > maxDayX - spacing * 0.2) {
            rateVal = rv;
            rateItem = it;
            break;
          }
        }
        if (rateVal === null) {
          // If this line has an employee code/name sitting between rate rows (vertically merged cell in PDF), attach it!
          if (blockRows.length > 0 && line.items.some(it => it.cx < minDayX - spacing * 0.55 && (/^\d{4,12}$/.test(it.str) || (/[a-zA-ZÀ-ỹ]{2,}/.test(it.str) && !isLikelyNoiseNameToken(it.str))))) {
            blockRows.push({ rate: null, items: line.items });
          }
          continue;
        }
        if (rateItem) {
          rateColX = rateItem.cx;
          lastRateColX = rateColX;
        }

        // Start a fresh employee block when hitting 100% after already having rows
        if (rateVal === 100 && blockRows.some(b => b.rate !== null)) {
          flushBlock();
        }
        blockRows.push({ rate: rateVal, items: line.items });
      }
      flushBlock();
    }

    const employees = Object.values(empMap).filter(e => e.code || Object.keys(e.days).length > 0);
    const daysList = Array.from(daysSeen).sort((a, b) => a - b);
    return {
      sourceType: "pdf",
      fileName,
      totalItems,
      isScanned: totalItems < 20,
      daysList,
      minDay: daysList.length ? daysList[0] : 0,
      maxDay: daysList.length ? daysList[daysList.length - 1] : 0,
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

  async function parsePdfBuffer(arrayBuffer, fileName) {
    const pdfjs = await ensurePdfJs();
    const doc = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const pagesItems = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      pagesItems.push(tc.items || []);
    }
    return parsePdfItemsByPage(pagesItems, fileName);
  }

  function matchEmployee(companyEmployees, targetCardId, targetName) {
    if (!Array.isArray(companyEmployees) || !companyEmployees.length) return null;
    const qRaw = rawDigits(targetCardId);
    const qNorm = normCode(targetCardId);
    const qName = stripVN(targetName);

    // 1. Exact code match
    if (qRaw) {
      const exact = companyEmployees.find(e => e.code && (rawDigits(e.code) === qRaw || normCode(e.code) === qNorm));
      if (exact) return { emp: exact, matchType: "exact_code" };
    }
    // 2. Suffix match (e.g. "0838" matches "16010838")
    if (qRaw && qRaw.length >= 3) {
      const suffixes = companyEmployees.filter(e => e.code && rawDigits(e.code).endsWith(qRaw));
      if (suffixes.length === 1) return { emp: suffixes[0], matchType: "suffix_code" };
      if (suffixes.length > 1 && qName) {
        const byName = suffixes.find(e => stripVN(e.name) === qName);
        if (byName) return { emp: byName, matchType: "suffix_code_and_name" };
        return { emp: suffixes[0], matchType: "suffix_code_multi" };
      }
    }
    // 3. Exact Vietnamese name match (accent-insensitive)
    if (qName) {
      const byName = companyEmployees.find(e => e.name && stripVN(e.name) === qName);
      if (byName) return { emp: byName, matchType: "exact_name" };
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

  function applyCompanyValueToMine(day, field, compRaw) {
    if (!global.monthlyStore) return false;
    const m = global.currentMonth;
    const y = global.currentYear;
    if (!global.monthlyStore[m]) global.monthlyStore[m] = {};
    if (!global.monthlyStore[m][day]) {
      const isSun = (new Date(y, m - 1, day).getDay() === 0);
      global.monthlyStore[m][day] = {
        shift: isSun ? "off" : "", std: isSun ? "" : 8, actual: "",
        ot130: "", ot150: "", ot200: "", ot210: "", ot270: "", ot300: "", ot390: ""
      };
    }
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
    global.monthlyStore[m][day][field] = valueToSet;
    if (typeof global.writeAttStorage === "function") {
      global.writeAttStorage(y, m, global.monthlyStore[m], global.currentEmpId);
    }
    if (typeof global.saveYearToMemoryAndStorage === "function") {
      global.saveYearToMemoryAndStorage(y);
    }
    if (typeof global.renderUnifiedTable === "function") global.renderUnifiedTable();
    if (typeof global.recalculateMonth === "function") global.recalculateMonth();
    if (typeof global.triggerAutoSave === "function") global.triggerAutoSave();
    return true;
  }

  function exportComparisonExcel() {
    if (!lastComparison || !lastMatchedEmp || !global.XLSX) return;
    const y = global.currentYear;
    const m = global.currentMonth;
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
      empSelect.innerHTML = lastParsedEmployees.map(e =>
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

    const y = global.currentYear;
    const m = global.currentMonth;
    const mineData = (global.monthlyStore && global.monthlyStore[m]) ? global.monthlyStore[m] : {};
    const daysToCheck = lastParsedMeta.daysList.length ? lastParsedMeta.daysList : [];
    lastComparison = compareEmployeeData(lastMatchedEmp, mineData, daysToCheck, y, m);

    if (matchInfoEl) {
      const matchHint = lastMatchedType && lastMatchedType.startsWith("suffix_")
        ? `<span class="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-50 text-[#B45309] border border-amber-200 text-[10px] font-medium">Khớp theo đuôi mã</span>`
        : (lastMatchedType === "exact_name"
          ? `<span class="ml-1.5 px-1.5 py-0.5 rounded-full bg-blue-50 text-[#1D4ED8] border border-blue-200 text-[10px] font-medium">Khớp theo họ tên</span>`
          : "");
      matchInfoEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="font-semibold text-[#0F172A]">${esc(lastMatchedEmp.name || "---")}</span>
            <span class="ml-1.5 px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] text-[#1D4ED8] font-semibold num-font">${esc(lastMatchedEmp.code || "---")}</span>
            ${matchHint}
          </div>
          <span class="text-[11px] text-[#64748B]">Đối chiếu Tháng ${m}/${y} · File có ngày <b>${lastParsedMeta.minDay}–${lastParsedMeta.maxDay}</b> (${lastParsedMeta.sourceType.toUpperCase()})</span>
        </div>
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

  async function handleFileSelected(file) {
    if (!file) return;
    const label = document.getElementById("compareFileLabel");
    if (label) label.textContent = file.name;
    setStatus("Đang đọc và phân tích file chấm công công ty...", "info");

    try {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const buf = await file.arrayBuffer();
      let parsed;
      if (ext === "pdf") {
        parsed = await parsePdfBuffer(buf, file.name);
        if (parsed.isScanned) {
          document.getElementById("compareResultSection")?.classList.add("hidden");
          setStatus("PDF này là ảnh scan không có lớp chữ. Vui lòng xuất file Excel (.xlsx) hoặc PDF dạng text từ hệ thống chấm công công ty.", "error");
          return;
        }
      } else if (["xlsx", "xls", "csv"].includes(ext)) {
        parsed = parseExcelBuffer(buf, file.name);
      } else {
        setStatus("Định dạng chưa hỗ trợ. Vui lòng chọn file .xlsx, .xls, .csv hoặc .pdf.", "error");
        return;
      }

      if (!parsed.employees || !parsed.employees.length) {
        document.getElementById("compareResultSection")?.classList.add("hidden");
        setStatus("Không nhận diện được bảng chấm công trong file. Hãy kiểm tra file có các cột ngày (01..31) và các dòng tỷ lệ 100%–390%.", "error");
        return;
      }

      lastParsedMeta = parsed;
      lastParsedEmployees = parsed.employees;

      const empInfo = getActiveEmployeeInfo();
      const overrideCodeEl = document.getElementById("compareCodeOverride");
      const queryCode = (overrideCodeEl && overrideCodeEl.value.trim()) ? overrideCodeEl.value.trim() : empInfo.cardId;
      const mRes = matchEmployee(parsed.employees, queryCode, empInfo.name);
      lastMatchedEmp = mRes ? mRes.emp : null;
      lastMatchedType = mRes ? mRes.matchType : "";

      currentFilter = "diff";
      renderResultsUI();

      if (lastMatchedEmp) {
        const diffCount = lastComparison ? lastComparison.diffDays : 0;
        setStatus(
          diffCount === 0
            ? `Đã đối chiếu xong (${parsed.employees.length} NV trong file). Toàn bộ ${lastComparison.totalDaysChecked} ngày đều khớp!`
            : `Tìm thấy ${lastMatchedEmp.name || lastMatchedEmp.code} — phát hiện ${diffCount} ngày có sai lệch.`,
          diffCount === 0 ? "ok" : "info"
        );
      } else {
        setStatus(`Đã đọc ${parsed.employees.length} nhân viên từ file nhưng chưa khớp tự động mã "${queryCode}". Hãy chọn đúng tên của bạn trong danh sách.`, "error");
      }
    } catch (err) {
      setStatus("Lỗi đọc file: " + (err && err.message ? err.message : err), "error");
    }
  }

  function openModal() {
    document.getElementById("headerActionsDropdown")?.classList.add("hidden");
    const modal = document.getElementById("modalCompareTimesheet");
    if (!modal) return;
    const empInfo = getActiveEmployeeInfo();
    const curLabel = document.getElementById("compareActiveEmpLabel");
    const overrideEl = document.getElementById("compareCodeOverride");
    const monthLabel = document.getElementById("compareTargetMonthLabel");
    const empChanged = lastActiveEmpId !== empInfo.id;
    lastActiveEmpId = empInfo.id;
    if (curLabel) curLabel.textContent = `${empInfo.name || "---"}${empInfo.cardId ? ` (MST: ${empInfo.cardId})` : ""}`;
    if (overrideEl && (empChanged || !overrideEl.value)) overrideEl.value = empInfo.cardId || "";
    if (monthLabel) monthLabel.textContent = `Tháng ${global.currentMonth}/${global.currentYear}`;
    if (lastParsedMeta && lastParsedEmployees.length) {
      if (empChanged) {
        const mRes = matchEmployee(lastParsedEmployees, empInfo.cardId, empInfo.name);
        lastMatchedEmp = mRes ? mRes.emp : null;
        lastMatchedType = mRes ? mRes.matchType : "";
      }
      renderResultsUI();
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
          renderResultsUI();
        }
      });
    }

    if (btnRematch) {
      btnRematch.addEventListener("click", () => {
        if (!lastParsedEmployees.length) return;
        const empInfo = getActiveEmployeeInfo();
        const code = document.getElementById("compareCodeOverride")?.value?.trim() || empInfo.cardId;
        const res = matchEmployee(lastParsedEmployees, code, empInfo.name);
        lastMatchedEmp = res ? res.emp : null;
        lastMatchedType = res ? res.matchType : "";
        renderResultsUI();
      });
    }

    if (btnExport) btnExport.addEventListener("click", exportComparisonExcel);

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
        if (!confirm(`Cập nhật Ngày ${day}/${global.currentMonth} · ${FIELD_LABELS[field] || field} theo số công ty (${raw || "trống"})?`)) return;
        if (applyCompanyValueToMine(day, field, raw)) {
          renderResultsUI();
          if (typeof global.showToast === "function") {
            global.showToast(`Đã cập nhật Ngày ${day}/${global.currentMonth} (${FIELD_LABELS[field]}) theo số công ty!`);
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
    openModal
  };
})(typeof window !== "undefined" ? window : globalThis);
