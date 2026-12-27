var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => VtPlugin,
  resolveEffectiveToolbarMode: () => resolveEffectiveToolbarMode
});
module.exports = __toCommonJS(main_exports);
var import_obsidian7 = require("obsidian");

// src/builder.ts
var RC_HANDLE_RE = /<div\s+class="vt-rc-handle[^"]*"[^>]*>\s*<\/div>/gi;
function stripRcHandles(html) {
  return RC_HANDLE_RE.test(html) ? html.replace(RC_HANDLE_RE, "") : html;
}
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function tagColor(content) {
  let h = 2166136261;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const palettes = [
    { bg: "#ffd6d6", fg: "#7a2e2e" },
    { bg: "#d6e8ff", fg: "#22456e" },
    { bg: "#d6f5dd", fg: "#256037" },
    { bg: "#fff0c7", fg: "#6b5318" },
    { bg: "#ead9ff", fg: "#523273" },
    { bg: "#d9f2f5", fg: "#20545e" },
    { bg: "#ffe0d0", fg: "#704020" },
    { bg: "#e6e6fa", fg: "#42427a" }
  ];
  return palettes[Math.abs(h) % palettes.length];
}
var TAG_PILL_RE = /(^|[\s(])#([^\s<#][^\s<]*)/g;
function tagPillReplace(text, pill) {
  return text.replace(TAG_PILL_RE, (_m, lead, content) => `${lead}${pill(content)}`);
}
function exportTagPill(content) {
  const c = tagColor(content);
  return `<span style="display:inline-block;padding:1px 10px;border-radius:999px;line-height:1.35;font-weight:500;white-space:nowrap;background-color:${c.bg};color:${c.fg}">${content}</span>`;
}
function renderTagSpans(s) {
  return tagPillReplace(s, (content) => {
    const c = tagColor(content);
    return `<span class="vt-tag-pill" style="background-color:${c.bg};color:${c.fg}">${content}</span>`;
  });
}
function renderExportTagSpans(s) {
  return tagPillReplace(s, exportTagPill);
}
function cellHtmlForExport(src) {
  return src.split(/(<[^>]*>)/).map((part) => {
    if (part.startsWith("<"))
      return part;
    const ents = [];
    const text = part.replace(/&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/g, (m) => {
      const idx = ents.length;
      ents.push(m);
      return `${idx}`;
    });
    return mdInlineToHtml(text, renderExportTagSpans).replace(/\x02(\d+)\x03/g, (_m, idx) => ents[parseInt(idx, 10)]);
  }).join("");
}
function mdInlineToHtml(s, pill = renderTagSpans) {
  const protectedSpans = [];
  const protect = (html) => {
    const idx = protectedSpans.length;
    protectedSpans.push(html);
    return `\0${idx}`;
  };
  const escapeAttr = (v) => escapeHtml(v).replace(/"/g, "&quot;");
  s = s.replace(/`([^`]+)`/g, (_m, content) => protect("<code>" + escapeHtml(content) + "</code>"));
  s = s.replace(/<br\s*\/?>/gi, (m) => protect(m));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text, url) => {
    const href = /^javascript:/i.test(url) ? "#" : escapeAttr(url);
    return protect(`<a href="${href}">${escapeHtml(text)}</a>`);
  });
  s = s.replace(/\*\*\*([\s\S]+?)\*\*\*/g, (_m, content) => protect(`<b><i>${escapeHtml(content)}</i></b>`));
  s = s.replace(/(?<!\w)___(?!_)([\s\S]+?)(?<!_)___(?!\w)/g, (_m, content) => protect(`<b><i>${escapeHtml(content)}</i></b>`));
  s = s.replace(/\*\*([\s\S]+?)\*\*/g, (_m, content) => protect(`<b>${escapeHtml(content)}</b>`));
  s = s.replace(/(?<!\w)__(?!_)([\s\S]+?)(?<!_)__(?!\w)/g, (_m, content) => protect(`<b>${escapeHtml(content)}</b>`));
  s = s.replace(/\*([\s\S]+?)\*/g, (_m, content) => protect(`<i>${escapeHtml(content)}</i>`));
  s = s.replace(/(?<!\w)_([\s\S]+?)(?<!_)_(?!\w)/g, (_m, content) => protect(`<i>${escapeHtml(content)}</i>`));
  s = s.replace(/==([\s\S]+?)==/g, (_m, content) => protect(`<mark>${escapeHtml(content)}</mark>`));
  s = s.replace(/~~([\s\S]+?)~~/g, (_m, content) => protect(`<s>${escapeHtml(content)}</s>`));
  s = escapeHtml(s);
  s = pill(s);
  return s.replace(/\x00(\d+)\x01/g, (_m, idx) => protectedSpans[parseInt(idx)]);
}
function visible(cell2) {
  return cell2.rs > 0 && cell2.cs > 0;
}
function cell(t2 = "") {
  return { t: t2, rs: 1, cs: 1 };
}
function hidden() {
  return { t: "", rs: 0, cs: 0 };
}
function joinText(a, b, sep) {
  if (a === "")
    return b;
  if (b === "")
    return a;
  return a + sep + b;
}
function blankGrid(cols, rows) {
  const g = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++)
      row.push(cell());
    g.push(row);
  }
  return g;
}
function normalizeCellNewlines(t2) {
  if (!t2.includes("\n"))
    return t2;
  const m = /\n+$/.exec(t2);
  const tail = m ? m[0] : "";
  const body = t2.slice(0, t2.length - tail.length);
  const afterBr = body.endsWith("<br>");
  const tailBr = afterBr ? tail.length : Math.max(0, tail.length - 1);
  return body.replace(/\n/g, "<br>") + (tailBr ? "<br>".repeat(tailBr) : "");
}
function healOrphanHidden(rows) {
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < (rows[r]?.length ?? 0); c++) {
      const cd = rows[r][c];
      if (!cd || visible(cd))
        continue;
      let covered = false;
      for (let rr = 0; rr < rows.length && !covered; rr++) {
        for (let cc = 0; cc < (rows[rr]?.length ?? 0) && !covered; cc++) {
          if (rr === r && cc === c)
            continue;
          const up = rows[rr][cc];
          if (!up || !visible(up))
            continue;
          if (rr <= r && r < rr + up.rs && cc <= c && c < cc + up.cs)
            covered = true;
        }
      }
      if (!covered) {
        cd.rs = 1;
        cd.cs = 1;
      }
    }
  }
}
function healCoveredVisible(rows) {
  let hasSpan = false;
  for (const row of rows)
    for (const cd of row) {
      if (visible(cd) && (cd.rs > 1 || cd.cs > 1)) {
        hasSpan = true;
        break;
      }
    }
  if (!hasSpan) {
    for (const row of rows)
      for (const cd of row) {
        if (cd && !visible(cd)) {
          cd.rs = 1;
          cd.cs = 1;
        }
      }
    return;
  }
  healCoveredVisibleSlow(rows);
  healOrphanHidden(rows);
}
function healCoveredVisibleSlow(rows) {
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < (rows[r]?.length ?? 0); c++) {
      const cd = rows[r][c];
      if (!cd || !visible(cd))
        continue;
      for (let rr = 0; rr < rows.length; rr++) {
        let hit = false;
        for (let cc = 0; cc < (rows[rr]?.length ?? 0); cc++) {
          if (rr === r && cc === c)
            continue;
          const up = rows[rr][cc];
          if (!up || !visible(up) || up.rs === 1 && up.cs === 1)
            continue;
          if (rr <= r && r < rr + up.rs && cc <= c && c < cc + up.cs) {
            if (cd.t)
              up.t = joinText(up.t, cd.t, "<br>");
            cd.t = "";
            cd.rs = 0;
            cd.cs = 0;
            hit = true;
            break;
          }
        }
        if (hit)
          break;
      }
    }
  }
}
function serialize(data) {
  healCoveredVisible(data.rows);
  for (const row of data.rows)
    for (const cd of row) {
      if (cd.t)
        cd.t = normalizeCellNewlines(cd.t);
    }
  const obj = { rows: data.rows };
  if (data.mode !== "OL")
    obj.mode = data.mode;
  if (data.colWidths?.length)
    obj.colWidths = data.colWidths;
  if (data.rowHeights?.length)
    obj.rowHeights = data.rowHeights;
  if (data.noHeaderBg)
    obj.noHeaderBg = true;
  if (data.style)
    obj.style = data.style;
  if (data.zebra !== void 0)
    obj.zebra = data.zebra;
  return JSON.stringify(obj);
}
function blankSource(cols, rows) {
  return serialize({ mode: "OL", rows: blankGrid(cols, rows) });
}
function parseSource(src) {
  const trimmed = src.trim();
  if (trimmed === "")
    return { mode: "OL", rows: blankGrid(1, 1) };
  try {
    const obj = JSON.parse(trimmed);
    if (obj && Array.isArray(obj.rows)) {
      const mode = parseMode(obj.mode);
      const rows = normalize(obj.rows);
      const data = { mode, rows };
      if (Array.isArray(obj.colWidths)) {
        data.colWidths = obj.colWidths.filter((n) => typeof n === "number");
      }
      if (Array.isArray(obj.rowHeights)) {
        data.rowHeights = obj.rowHeights.filter((n) => typeof n === "number");
      }
      if (obj.noHeaderBg === true)
        data.noHeaderBg = true;
      if (obj.style === "three" || obj.style === "noline" || obj.style === "hline" || obj.style === "off") {
        data.style = obj.style;
      }
      if (obj.zebra === true || obj.zebra === false)
        data.zebra = obj.zebra;
      return data;
    }
  } catch {
  }
  return { mode: "OL", rows: pipeToGrid(trimmed) };
}
function parseMode(v) {
  if (v === "HS" || v === "RC")
    return v;
  return "OL";
}
function normalize(rows) {
  const g = [];
  for (const rawRow of rows) {
    if (!Array.isArray(rawRow))
      continue;
    const row = rawRow.map((x) => {
      const o = x;
      const cd = {
        t: typeof o.t === "string" ? stripRcHandles(o.t) : "",
        rs: typeof o.rs === "number" ? o.rs : 1,
        cs: typeof o.cs === "number" ? o.cs : 1
      };
      if (o.a === "l" || o.a === "c" || o.a === "r")
        cd.a = o.a;
      if (typeof o.bg === "string" && o.bg)
        cd.bg = o.bg;
      if (o.va === "t" || o.va === "m" || o.va === "b")
        cd.va = o.va;
      if (typeof o.dg === "string")
        cd.dg = o.dg;
      return cd;
    });
    g.push(row);
  }
  return g.length ? g : blankGrid(1, 1);
}
function pipeToGrid(src) {
  const lines = src.split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0)
    return blankGrid(1, 1);
  return lines.map((line) => line.split("|").map((s) => cell(escapeHtml(s.trim()))));
}
function isSeparator(line) {
  return /^\s*\|?[\s\-:|]+\|?\s*$/.test(line) && line.includes("-");
}
function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|"))
    s = s.slice(1);
  if (s.endsWith("|"))
    s = s.slice(0, -1);
  return s.replace(/\\\|/g, "\0VTESC\0").split("|").map((c) => c.trim().replace(/\x00VTESC\x00/g, "|"));
}
function mdTableToSource(md, defaultColWidth, defaultRowHeight) {
  const lines = md.split("\n").filter((l) => l.trim() !== "");
  const rows = lines.filter((l) => !isSeparator(l)).map(splitRow);
  const grid = rows.map((r) => r.map((t2) => cell(mdInlineToHtml(t2))));
  const safeGrid = grid.length ? grid : blankGrid(1, 1);
  const data = { mode: "OL", rows: safeGrid };
  if (defaultColWidth && defaultColWidth > 0)
    data.colWidths = Array.from({ length: colCount(safeGrid) }, () => defaultColWidth);
  if (defaultRowHeight && defaultRowHeight > 0)
    data.rowHeights = safeGrid.map(() => defaultRowHeight);
  return serialize(data);
}
function restoreTagPills(html) {
  return html.replace(/<span\b([^>]*)>([^<]*)<\/span>/gi, (m, attrs, inner) => {
    const style = /style\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? "";
    const pillClass = /class\s*=\s*"[^"]*\bvt-tag-pill\b/i.test(attrs);
    if (!(pillClass || /border-radius\s*:\s*999px/i.test(style)) || !/background-color\s*:/i.test(style))
      return m;
    return `#${inner}`;
  });
}
function htmlTableToSource(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table)
    return blankSource(1, 1);
  const tableStyle = table.getAttribute("style") ?? "";
  const radiusM = /\bborder-radius\s*:\s*([\d.]+)px/i.exec(tableStyle);
  const fixed = /\btable-layout\s*:\s*fixed/i.test(tableStyle);
  const colWidths = fixed ? Array.from(table.querySelectorAll("colgroup col")).map((col) => parseInt(col.getAttribute("style") ?? "", 10) || 0) : [];
  const style = { mode: fixed && colWidths.length ? "RC" : "OL", rows: [] };
  const rowEls = Array.from(table.querySelectorAll("tr"));
  if (rowEls.length === 0)
    return blankSource(1, 1);
  const rows = rowEls.length;
  const grid = Array.from({ length: rows }, () => []);
  const rowHeights = [];
  rowEls.forEach((rowEl, r) => {
    const rhM = /\bheight\s*:\s*([\d.]+)px/i.exec(rowEl.getAttribute("style") ?? "");
    rowHeights[r] = rhM ? Math.round(parseFloat(rhM[1])) : 0;
    const cellEls = Array.from(rowEl.querySelectorAll("td, th"));
    let c = 0;
    for (const cellEl of cellEls) {
      while (grid[r][c] !== void 0)
        c++;
      const rs = parseInt(cellEl.getAttribute("rowspan") ?? "1", 10) || 1;
      const cs = parseInt(cellEl.getAttribute("colspan") ?? "1", 10) || 1;
      const cellStyle = cellEl.getAttribute("style") ?? "";
      const cd = { t: restoreTagPills(cellEl.innerHTML), rs, cs };
      const bgM = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(cellStyle);
      if (bgM && !/var\(--vt-export-border/i.test(bgM[1]))
        cd.bg = bgM[1].trim();
      const alignM = /(?:^|;)\s*text-align\s*:\s*(left|center|right)/i.exec(cellStyle);
      if (alignM)
        cd.a = alignM[1] === "center" ? "c" : alignM[1] === "right" ? "r" : "l";
      const valignM = /(?:^|;)\s*vertical-align\s*:\s*(top|middle|bottom)/i.exec(cellStyle);
      if (valignM)
        cd.va = valignM[1] === "middle" ? "m" : valignM[1] === "bottom" ? "b" : "t";
      const diagDivs = Array.from(cellEl.querySelectorAll(":scope > div")).filter((d) => /\bposition\s*:\s*absolute/.test(d.getAttribute("style") ?? ""));
      if (diagDivs.length >= 2 && cellEl.querySelector("svg")) {
        const topRight = diagDivs.find((d) => /\btop\s*:\s*0/.test(d.getAttribute("style") ?? ""));
        const bottomLeft = diagDivs.find((d) => /\bbottom\s*:\s*0/.test(d.getAttribute("style") ?? ""));
        if (topRight && bottomLeft) {
          cd.dg = restoreTagPills(topRight.innerHTML);
          cd.t = restoreTagPills(bottomLeft.innerHTML);
        }
      }
      grid[r][c] = cd;
      for (let dr = 0; dr < rs; dr++) {
        for (let dc = 0; dc < cs; dc++) {
          if (dr === 0 && dc === 0)
            continue;
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= rows)
            continue;
          grid[rr][cc] = hidden();
        }
      }
      c += cs;
    }
  });
  let cols = 0;
  for (const row of grid)
    cols = Math.max(cols, row.length);
  if (cols === 0)
    return blankSource(1, 1);
  const full = grid.map((row) => {
    const out = [];
    for (let c = 0; c < cols; c++)
      out.push(row[c] ?? cell());
    return out;
  });
  style.rows = full;
  if (style.mode === "RC") {
    style.colWidths = Array.from({ length: cols }, (_, c) => colWidths[c] || 120);
    style.rowHeights = rowHeights.map((h) => h || 28);
  }
  return serialize(style);
}
function gridToHtmlTable(grid, style = {}) {
  const cols = colCount(grid);
  if (grid.length === 0 || cols === 0)
    return "<table>\n</table>";
  const border = "1px solid #bbb";
  const rowsTotal = grid.length;
  const radius = style.radius && style.radius > 0 ? Math.round(style.radius) : 0;
  const tableStyles = ["border-collapse:collapse"];
  if (radius <= 0)
    tableStyles.push(`border:${border}`);
  if (style.mode === "RC" && style.colWidths?.length)
    tableStyles.push("table-layout:fixed");
  const tableAttr = ` style="${escapeHtml(tableStyles.join("; "))}"`;
  const lines = [];
  if (radius > 0) {
    lines.push(`<div data-vt-export="1" style="${escapeHtml(`width:fit-content;max-width:100%;border:${border};border-radius:${radius}px;overflow:auto`)}">`);
  }
  lines.push(`<table${tableAttr}>`);
  if (style.mode === "RC" && style.colWidths?.length) {
    lines.push("<colgroup>" + Array.from({ length: cols }, (_, c) => {
      const w = style.colWidths?.[c];
      return `<col style="width:${w && w > 0 ? w : 120}px">`;
    }).join("") + "</colgroup>");
  }
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    const rowH = style.mode === "RC" ? style.rowHeights?.[r] : void 0;
    const rowAttr = rowH && rowH > 0 ? ` style="height:${rowH}px"` : "";
    const tds = [];
    let c0 = 0;
    for (const c of row) {
      const colStart = c0;
      c0 += 1;
      if (!visible(c))
        continue;
      const colEnd = colStart + Math.max(1, c.cs);
      let attrs = (c.rs > 1 ? ` rowspan="${c.rs}"` : "") + (c.cs > 1 ? ` colspan="${c.cs}"` : "");
      const styles = [];
      if (c.a)
        styles.push(`text-align: ${c.a === "c" ? "center" : c.a === "r" ? "right" : "left"}`);
      if (c.va)
        styles.push(`vertical-align: ${c.va === "m" ? "middle" : c.va === "b" ? "bottom" : "top"}`);
      if (c.bg)
        styles.push(`background: ${c.bg}`);
      if (r === 0 && style.headerBg && !(grid[0] ?? []).some((x) => visible(x) && x.rs > 1)) {
        styles.push(`background: ${style.headerBg}`);
        if (style.headerFg)
          styles.push(`color: ${style.headerFg}`);
      }
      if (r > 0 && r % 2 === 0 && style.zebraBg && !c.bg)
        styles.push(`background: ${style.zebraBg}`);
      const ls = style.lineStyle;
      if (ls !== "noline" && ls !== "three" && ls !== "hline") {
        if (radius > 0) {
          const top = r === 0;
          const bottom = r + Math.max(1, c.rs) >= rowsTotal;
          const left = colStart === 0;
          const right = colEnd >= cols;
          styles.push(
            `border-top:${top ? "0" : border}`,
            `border-right:${right ? "0" : border}`,
            `border-bottom:${bottom ? "0" : border}`,
            `border-left:${left ? "0" : border}`
          );
        } else {
          styles.push(`border:${border}`);
        }
      } else if (ls === "hline") {
        styles.push("border-left:0;border-right:0");
        if (!(radius > 0 && r === 0))
          styles.push(`border-top:${border}`);
      } else if (ls === "three")
        styles.push("border:0");
      const isDiag2 = c.dg !== void 0;
      if (isDiag2)
        styles.push("position:relative", "vertical-align:top");
      if (styles.length)
        attrs += ` style="${escapeHtml(styles.join("; "))}"`;
      if (isDiag2) {
        const a = cellHtmlForExport(c.dg ?? "");
        const b = cellHtmlForExport(c.t);
        const svg = `<svg aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"><line x1="0" y1="0" x2="100%" y2="100%" style="stroke:#bbb;stroke-width:1"/></svg>`;
        const za = `<div style="position:absolute;top:0;right:0;padding:0.1em 1em 0 0;text-align:right;white-space:nowrap">${a}</div>`;
        const zb = `<div style="position:absolute;bottom:0;left:0;padding:0 0 0.1em 0.4em;text-align:left;white-space:nowrap">${b}</div>`;
        const probe = `<div style="visibility:hidden;white-space:nowrap"><span style="display:block">${a}</span><span style="display:block">${b}</span></div>`;
        tds.push(`<td${attrs}>${svg}${za}${zb}${probe}</td>`);
        continue;
      }
      tds.push(`<td${attrs}>${cellHtmlForExport(c.t)}</td>`);
    }
    lines.push(`<tr${rowAttr}>${tds.join("")}</tr>`);
  }
  lines.push("</table>");
  if (radius > 0)
    lines.push("</div>");
  return lines.join("\n");
}
function escapeMdCell(t2) {
  return t2.replace(/\r?\n/g, "<br>").replace(/\|/g, "\\|");
}
function gridToMdTable(grid, opts) {
  const cols = colCount(grid);
  if (grid.length === 0 || cols === 0)
    return "";
  const useTags = opts?.htmlTags !== false;
  const decorate = (t2, c) => {
    let inner = escapeMdCell(t2);
    if (!useTags)
      return inner;
    if (c.bg)
      inner = `<span style="background-color:${c.bg}">${inner}</span>`;
    if (c.a === "c")
      inner = `<center>${inner}</center>`;
    else if (c.a === "r")
      inner = `<span style="display:block;text-align:right">${inner}</span>`;
    return inner;
  };
  const lineOf = (row) => "| " + row.map((c) => decorate(visible(c) ? c.t : "", c)).join(" | ") + " |";
  const lines = [lineOf(grid[0])];
  lines.push("| " + new Array(cols).fill("---").join(" | ") + " |");
  for (let r = 1; r < grid.length; r++)
    lines.push(lineOf(grid[r]));
  return lines.join("\n");
}
function colCount(grid) {
  return grid[0]?.length ?? 0;
}
function insertRow(grid, r) {
  const cols = colCount(grid);
  const row = [];
  for (let i = 0; i < cols; i++)
    row.push(cell());
  grid.splice(r + 1, 0, row);
}
function deleteRow(grid, r) {
  if (grid.length <= 1)
    return;
  grid.splice(r, 1);
}
function insertCol(grid, c) {
  for (const row of grid)
    row.splice(c + 1, 0, cell());
}
function deleteCol(grid, c) {
  if (colCount(grid) <= 1)
    return;
  for (const row of grid)
    row.splice(c, 1);
}
function mergeRight(grid, r, c) {
  const anchor = grid[r]?.[c];
  if (!anchor || !visible(anchor))
    return;
  const nc = c + anchor.cs;
  const target = grid[r]?.[nc];
  if (!target || !visible(target))
    return;
  if (target.rs !== anchor.rs)
    return;
  anchor.t = joinText(anchor.t, target.t, " ");
  anchor.cs += target.cs;
  for (let j = 0; j < anchor.rs; j++) {
    for (let i = 0; i < target.cs; i++) {
      const rr = r + j;
      const cc = nc + i;
      if (grid[rr]?.[cc])
        grid[rr][cc] = hidden();
    }
  }
}
function mergeDown(grid, r, c) {
  const anchor = grid[r]?.[c];
  if (!anchor || !visible(anchor))
    return;
  const nr = r + anchor.rs;
  const target = grid[nr]?.[c];
  if (!target || !visible(target))
    return;
  if (target.cs !== anchor.cs)
    return;
  anchor.t = joinText(anchor.t, target.t, "<br>");
  anchor.rs += target.rs;
  for (let i = 0; i < target.rs; i++) {
    for (let j = 0; j < anchor.cs; j++) {
      const rr = nr + i;
      const cc = c + j;
      if (grid[rr]?.[cc])
        grid[rr][cc] = hidden();
    }
  }
}
function splitCell(grid, r, c) {
  const anchor = grid[r]?.[c];
  if (!anchor || !visible(anchor))
    return;
  if (anchor.rs === 1 && anchor.cs === 1)
    return;
  const rs = anchor.rs;
  const cs = anchor.cs;
  const text = anchor.t;
  for (let rr = r; rr < r + rs; rr++) {
    for (let cc = c; cc < c + cs; cc++) {
      if (!grid[rr]?.[cc])
        continue;
      grid[rr][cc] = rr === r && cc === c ? cell(text) : cell();
    }
  }
}
function mergeRange(grid, r1, c1, r2, c2) {
  r1 = Math.max(0, r1);
  c1 = Math.max(0, c1);
  r2 = Math.min(grid.length - 1, r2);
  c2 = Math.min(colCount(grid) - 1, c2);
  if (r2 < r1 || c2 < c1)
    return;
  if (r2 === r1 && c2 === c1)
    return;
  const rowTexts = [];
  for (let r = r1; r <= r2; r++) {
    let line = "";
    for (let c = c1; c <= c2; c++) {
      const cd = grid[r]?.[c];
      if (!cd || !visible(cd))
        continue;
      line = joinText(line, cd.t, " ");
    }
    rowTexts.push(line);
  }
  let text = "";
  for (const t2 of rowTexts)
    text = joinText(text, t2, "<br>");
  const anchor = grid[r1][c1];
  anchor.t = text;
  anchor.rs = r2 - r1 + 1;
  anchor.cs = c2 - c1 + 1;
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      if (r === r1 && c === c1)
        continue;
      if (grid[r]?.[c])
        grid[r][c] = hidden();
    }
  }
}
function deleteRows(grid, rows) {
  const desc = Array.from(new Set(rows)).sort((a, b) => b - a);
  for (const r of desc) {
    if (r >= 0 && r < grid.length)
      deleteRow(grid, r);
  }
}
function deleteCols(grid, cols) {
  const desc = Array.from(new Set(cols)).sort((a, b) => b - a);
  for (const c of desc) {
    if (c >= 0 && c < colCount(grid))
      deleteCol(grid, c);
  }
}
function noteInsertedRows(data, at, count, defaultHeight) {
  if (!data.rowHeights?.length)
    return;
  for (let i = 0; i < count; i++)
    data.rowHeights.splice(at, 0, defaultHeight);
}
function noteInsertedCols(data, at, count, defaultWidth) {
  if (!data.colWidths?.length)
    return;
  for (let i = 0; i < count; i++)
    data.colWidths.splice(at, 0, defaultWidth);
}
function insertRowsAbove(grid, r, count) {
  for (let i = 0; i < count; i++)
    insertRow(grid, r - 1);
}
function insertRowsBelow(grid, r, count) {
  for (let i = 0; i < count; i++)
    insertRow(grid, r);
}
function insertColsLeft(grid, c, count) {
  for (let i = 0; i < count; i++)
    insertCol(grid, c - 1);
}
function insertColsRight(grid, c, count) {
  for (let i = 0; i < count; i++)
    insertCol(grid, c);
}
function rowDraggable(grid, r) {
  for (let rr = 0; rr < grid.length; rr++) {
    for (const cd of grid[rr] ?? []) {
      if (!cd || !visible(cd) || cd.rs <= 1)
        continue;
      if (rr <= r && r < rr + cd.rs)
        return false;
    }
  }
  return true;
}
function colDraggable(grid, c) {
  for (const row of grid) {
    for (let i = 0; i < row.length; i++) {
      const cd = row[i];
      if (!cd || !visible(cd) || cd.cs <= 1)
        continue;
      if (i <= c && c < i + cd.cs)
        return false;
    }
  }
  return true;
}
function colMoveBlocked(grid, from, b) {
  for (const row of grid) {
    for (let i = 0; i < row.length; i++) {
      const cd = row[i];
      if (!cd || !visible(cd) || cd.cs <= 1 || i === from)
        continue;
      const c0 = i < from ? i : i - 1;
      if (c0 < b && b < c0 + cd.cs)
        return true;
    }
  }
  return false;
}
function rowMoveBlocked(grid, from, b) {
  for (let rr = 0; rr < grid.length; rr++) {
    for (const cd of grid[rr] ?? []) {
      if (!cd || !visible(cd) || cd.rs <= 1 || rr === from)
        continue;
      const r0 = rr < from ? rr : rr - 1;
      if (r0 < b && b < r0 + cd.rs)
        return true;
    }
  }
  return false;
}
function moveCol(grid, from, b) {
  for (const row of grid) {
    const slots = row.splice(from, 1);
    const slot = slots[0];
    if (slot)
      row.splice(b, 0, slot);
  }
}
function moveRow(grid, from, b) {
  const rows = grid.splice(from, 1);
  const row = rows[0];
  if (row)
    grid.splice(b, 0, row);
}
function toggleWrapTag(html, tag) {
  const re = new RegExp(`^<${tag}>([\\s\\S]*)</${tag}>$`, "i");
  const m = html.match(re);
  if (m)
    return m[1];
  if (!html.trim())
    return html;
  return `<${tag}>${html}</${tag}>`;
}
function toggleTodoMark(html, idx, checked) {
  let seen = -1;
  let hit = false;
  let inCode = false;
  const out = html.replace(/`|-\s*\[([ xX])\]/g, (m, mark) => {
    if (m === "`") {
      inCode = !inCode;
      return m;
    }
    if (inCode)
      return m;
    seen++;
    if (seen !== idx || hit)
      return m;
    hit = true;
    const next = checked ? "x" : " ";
    return m.replace(/\[[ xX]\]/, `[${next}]`);
  });
  return out;
}

// src/render.ts
var import_obsidian5 = require("obsidian");

// src/compat.ts
function compatExecCommand(doc, cmd, value) {
  return doc.execCommand(cmd, false, value);
}
function compatCaretRangeFromPoint(doc, x, y) {
  return doc.caretRangeFromPoint?.(x, y) ?? null;
}
function compatKeyCode(e) {
  return e.keyCode;
}
function compatRequire(id) {
  const req = require;
  return req(id);
}

// src/i18n.ts
var lang = "zh";
function setUiLang(l) {
  lang = l;
}
function t(zh, en) {
  return lang === "zh" ? zh : en;
}
var REPO_URL = "https://github.com/Ming145/Vtable";
function barLegend() {
  if (lang === "zh") {
    return [
      "B = \u52A0\u7C97\uFF0CI = \u659C\u4F53\uFF0CA- / A+ = \u7F29\u5C0F / \u653E\u5927\u5B57\u53F7\uFF0CSP = \u62C6\u5206\u5355\u5143\u683C",
      "M\u2193 = \u5411\u4E0B\u5408\u5E76\uFF0CM\u2192 = \u5411\u53F3\u5408\u5E76\uFF0C+R / +C = \u52A0\u884C / \u52A0\u5217\uFF0C-R / -C = \u5220\u884C / \u5220\u5217",
      "MD = \u8F6C Markdown \u8868\u683C\uFF0CH5 = \u8F6C HTML \u8868\u683C"
    ].join("\n");
  }
  return [
    "B = Bold, I = Italic, A- / A+ = Smaller / Larger font, SP = Split cell",
    "M\u2193 = Merge down, M\u2192 = Merge right, +R / +C = Add row / column, -R / -C = Delete row / column",
    "MD = Convert to Markdown table, H5 = Convert to HTML table"
  ].join("\n");
}

// src/paste-grid.ts
var CELL_NUL = "\0";
var CELL_BS = "";
function splitRow2(line) {
  const safe = line.replace(/\\\\/g, CELL_BS).replace(/\\\|/g, CELL_NUL);
  let parts = safe.split("|");
  if (parts.length > 1 && parts[0].trim() === "")
    parts = parts.slice(1);
  if (parts.length > 1 && parts[parts.length - 1].trim() === "")
    parts = parts.slice(0, -1);
  return parts.map((p) => p.replace(new RegExp(CELL_BS, "g"), "\\").replace(new RegExp(CELL_NUL, "g"), "|").trim());
}
function isSepRow(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}
function parseMarkdownTable(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length < 2)
    return null;
  const head = splitRow2(lines[0]);
  const sep = splitRow2(lines[1]);
  if (head.length < 1 || !isSepRow(sep))
    return null;
  const nCols = sep.length;
  if (nCols < 1)
    return null;
  const pad = (cells) => {
    const out = cells.slice(0, nCols);
    while (out.length < nCols)
      out.push("");
    return out;
  };
  const rows = [pad(head)];
  for (let i = 2; i < lines.length; i++) {
    const cells = splitRow2(lines[i]);
    if (!cells.length)
      continue;
    rows.push(pad(cells));
  }
  return rows;
}

// src/sel.ts
function buildAnchorIndex(grid) {
  const idx = /* @__PURE__ */ new Map();
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const cd = grid[r][c];
      if (!visible(cd))
        continue;
      for (let dr = 0; dr < cd.rs; dr++) {
        for (let dc = 0; dc < cd.cs; dc++) {
          idx.set(`${r + dr},${c + dc}`, { r, c });
        }
      }
    }
  }
  return idx;
}
function normalizeSelRect(rect, grid, idx) {
  const out = { r1: rect.r1, c1: rect.c1, r2: rect.r2, c2: rect.c2 };
  out.rawR1 = rect.r1;
  out.rawC1 = rect.c1;
  out.rawR2 = rect.r2;
  out.rawC2 = rect.c2;
  const maxIter = grid.length + (grid[0]?.length ?? 0) + 4;
  for (let iter = 0; iter < maxIter; iter++) {
    let grew = false;
    for (let r = out.r1; r <= out.r2; r++) {
      for (let c = out.c1; c <= out.c2; c++) {
        const a = idx.get(`${r},${c}`);
        if (!a)
          continue;
        const cd = grid[a.r]?.[a.c];
        if (!cd)
          continue;
        const ar2 = a.r + cd.rs - 1;
        const ac2 = a.c + cd.cs - 1;
        if (a.r < out.r1) {
          out.r1 = a.r;
          grew = true;
        }
        if (a.c < out.c1) {
          out.c1 = a.c;
          grew = true;
        }
        if (ar2 > out.r2) {
          out.r2 = ar2;
          grew = true;
        }
        if (ac2 > out.c2) {
          out.c2 = ac2;
          grew = true;
        }
      }
    }
    if (!grew)
      break;
  }
  return out;
}
function rectContains(rc, r, c) {
  return r >= rc.r1 && r <= rc.r2 && c >= rc.c1 && c <= rc.c2;
}
function runsFromRects(rects, axis) {
  const set = /* @__PURE__ */ new Set();
  for (const rc of rects) {
    const from = axis === "rows" ? rc.r1 : rc.c1;
    const to = axis === "rows" ? rc.r2 : rc.c2;
    for (let v = from; v <= to; v++)
      set.add(v);
  }
  const sorted = Array.from(set).sort((a, b) => a - b);
  const runs = [];
  for (const v of sorted) {
    const last = runs[runs.length - 1];
    if (last && v === last.end + 1)
      last.end = v;
    else
      runs.push({ start: v, end: v });
  }
  return runs;
}
function unionSelBounds(rects) {
  let r1 = Infinity, c1 = Infinity, r2 = -Infinity, c2 = -Infinity;
  for (const rc of rects) {
    if (rc.r1 < r1)
      r1 = rc.r1;
    if (rc.c1 < c1)
      c1 = rc.c1;
    if (rc.r2 > r2)
      r2 = rc.r2;
    if (rc.c2 > c2)
      c2 = rc.c2;
  }
  return { r1, c1, r2, c2 };
}
function isSolidUnion(rects) {
  if (!rects.length)
    return false;
  const b = unionSelBounds(rects);
  for (let r = b.r1; r <= b.r2; r++) {
    for (let c = b.c1; c <= b.c2; c++) {
      if (!rects.some((rc) => rectContains(rc, r, c)))
        return false;
    }
  }
  return true;
}
var n1 = (n) => Math.round(n * 10) / 10;
var dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function buildSnap(values) {
  const uniq = Array.from(new Set(values)).sort((a, b) => a - b);
  const map = /* @__PURE__ */ new Map();
  let i = 0;
  while (i < uniq.length) {
    let j = i;
    while (j + 1 < uniq.length && uniq[j + 1] - uniq[j] <= 1)
      j++;
    const rep = Math.round(uniq.slice(i, j + 1).reduce((s, v) => s + v, 0) / (j - i + 1));
    for (let k = i; k <= j; k++)
      map.set(uniq[k], rep);
    i = j + 1;
  }
  return map;
}
function compressCollinear(pts) {
  const n = pts.length;
  if (n < 3)
    return pts;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross === 0)
      continue;
    out.push(b);
  }
  return out;
}
function roundedLoopPath(pts, radius) {
  const cp = compressCollinear(pts);
  const n = cp.length;
  if (n < 3)
    return "";
  let d = "";
  for (let i = 0; i < n; i++) {
    const prev = cp[(i - 1 + n) % n];
    const cur = cp[i];
    const next = cp[(i + 1) % n];
    const d1 = dist(prev, cur);
    const d2 = dist(cur, next);
    if (d1 === 0 || d2 === 0)
      return "";
    const r = Math.min(radius, d1 / 2, d2 / 2);
    const a = { x: cur.x + (prev.x - cur.x) * (r / d1), y: cur.y + (prev.y - cur.y) * (r / d1) };
    const b = { x: cur.x + (next.x - cur.x) * (r / d2), y: cur.y + (next.y - cur.y) * (r / d2) };
    d += i === 0 ? `M ${n1(a.x)} ${n1(a.y)} ` : `L ${n1(a.x)} ${n1(a.y)} `;
    d += `Q ${n1(cur.x)} ${n1(cur.y)} ${n1(b.x)} ${n1(b.y)} `;
  }
  return d + "Z";
}
function unionOutlinePath(pxRects, radius = 5) {
  const snapped = pxRects.filter((r) => r.w > 0.5 && r.h > 0.5).map((r) => ({ x: r.x, y: r.y, x2: r.x + r.w, y2: r.y + r.h }));
  if (!snapped.length)
    return "";
  const snapX = buildSnap(snapped.flatMap((r) => [r.x, r.x2]));
  const snapY = buildSnap(snapped.flatMap((r) => [r.y, r.y2]));
  const rects = [];
  for (const r of snapped) {
    const x = snapX.get(r.x), x2 = snapX.get(r.x2), y = snapY.get(r.y), y2 = snapY.get(r.y2);
    if (x2 > x && y2 > y)
      rects.push({ x, x2, y, y2 });
  }
  if (!rects.length)
    return "";
  const xsAll = /* @__PURE__ */ new Set();
  const ysAll = /* @__PURE__ */ new Set();
  for (const r of rects) {
    xsAll.add(r.x);
    xsAll.add(r.x2);
    ysAll.add(r.y);
    ysAll.add(r.y2);
  }
  const xs = Array.from(xsAll).sort((a, b) => a - b);
  const ys = Array.from(ysAll).sort((a, b) => a - b);
  const counts = /* @__PURE__ */ new Map();
  const addSeg = (x1, y1, x2, y2) => {
    const forward = x1 < x2 || x1 === x2 && y1 < y2;
    const k = forward ? `${x1},${y1},${x2},${y2}` : `${x2},${y2},${x1},${y1}`;
    counts.set(k, (counts.get(k) ?? 0) + (forward ? 1 : -1));
  };
  const addH = (xa, xb, y, dir) => {
    const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
    const pts = [lo];
    for (const v of xs)
      if (v > lo && v < hi)
        pts.push(v);
    pts.push(hi);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      if (dir > 0)
        addSeg(a, y, b, y);
      else
        addSeg(b, y, a, y);
    }
  };
  const addV = (ya, yb, x, dir) => {
    const lo = Math.min(ya, yb), hi = Math.max(ya, yb);
    const pts = [lo];
    for (const v of ys)
      if (v > lo && v < hi)
        pts.push(v);
    pts.push(hi);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      if (dir > 0)
        addSeg(x, a, x, b);
      else
        addSeg(x, b, x, a);
    }
  };
  for (const r of rects) {
    addH(r.x, r.x2, r.y, 1);
    addV(r.y, r.y2, r.x2, 1);
    addH(r.x2, r.x, r.y2, -1);
    addV(r.y2, r.y, r.x, -1);
  }
  const segs = [];
  for (const [k, n] of counts) {
    if (n === 0)
      continue;
    const parts = k.split(",");
    const p1 = { x: Number(parts[0]), y: Number(parts[1]) };
    const p2 = { x: Number(parts[2]), y: Number(parts[3]) };
    segs.push(n > 0 ? { from: p1, to: p2 } : { from: p2, to: p1 });
  }
  if (!segs.length)
    return "";
  const byStart = /* @__PURE__ */ new Map();
  const pkey = (p) => `${p.x},${p.y}`;
  for (const s of segs) {
    const arr = byStart.get(pkey(s.from));
    if (arr)
      arr.push(s);
    else
      byStart.set(pkey(s.from), [s]);
  }
  const used = /* @__PURE__ */ new Set();
  const loops = [];
  for (const s0 of segs) {
    if (used.has(s0))
      continue;
    const loop = [];
    let seg = s0;
    let guard = 0;
    let open = false;
    while (guard++ < 1e5) {
      used.add(seg);
      loop.push(seg.from);
      if (seg.to.x === s0.from.x && seg.to.y === s0.from.y)
        break;
      const cands = (byStart.get(pkey(seg.to)) ?? []).filter((s) => !used.has(s));
      if (!cands.length) {
        open = true;
        break;
      }
      const inDx = seg.to.x - seg.from.x;
      const inDy = seg.to.y - seg.from.y;
      let best = cands[0];
      let bestScore = -Infinity;
      for (const cand of cands) {
        const dx = cand.to.x - cand.from.x;
        const dy = cand.to.y - cand.from.y;
        const cross = inDx * dy - inDy * dx;
        const score = cross > 0 ? 2 : cross < 0 ? 1 : 0;
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      seg = best;
    }
    if (!open && loop.length >= 4)
      loops.push(loop);
  }
  return loops.map((l) => roundedLoopPath(l, radius)).filter(Boolean).join(" ");
}
var SVG_NS = "http://www.w3.org/2000/svg";
var _SelOverlay = class {
  constructor(wrap, table) {
    this.wrap = wrap;
    this.table = table;
    this.layer = null;
    this.svg = null;
    this.path = null;
    this.rects = [];
    this.cellMap = [];
    this.ro = null;
    /** 巡检定时器（选区可见期间运行） */
    this.rafId = 0;
    /** 最近一次定位时的几何快照（表格相对 wrap，视口坐标） */
    this.geo = null;
    /** 首个选中格相对表格的锚点（巡检漂移检测用） */
    this.cellAnchor = { x: -1, y: -1 };
    this.ro = new ResizeObserver(() => {
      if (!this.table.isConnected) {
        this.ro?.disconnect();
        if (this.layer)
          this.layer.style.display = `none`;
        return;
      }
      if (this.rects.length)
        this.redraw();
    });
    this.ro.observe(table);
    this.ro.observe(wrap);
  }
  update(rects, cellMap) {
    this.rects = rects;
    this.cellMap = cellMap;
    this.redraw();
    this.scheduleLiveSync();
  }
  destroy() {
    this.stopLiveSync();
    this.ro?.disconnect();
    this.ro = null;
    this.layer?.remove();
    this.layer = null;
  }
  stopLiveSync() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
  /** 选区可见期间每帧巡检：分两条路径
   *  1) 表格视口位移（滚动/缩放/外层布局）→ 只同步层位置（fixed 层不随内容滚动，逐帧贴回）；
   *  2) 首个选中格相对表格漂移（列宽/行高再分配，渲染晚到）→ 全量重绘 */
  scheduleLiveSync() {
    this.stopLiveSync();
    const tick = () => {
      this.rafId = 0;
      if (!this.rects.length || !this.layer)
        return;
      if (!this.table.isConnected) {
        this.layer.style.display = `none`;
        return;
      }
      const tRect = this.table.getBoundingClientRect();
      const g = this.geo;
      const posMoved = !!g && (Math.abs(g.left - tRect.left) > 0.5 || Math.abs(g.top - tRect.top) > 0.5);
      const sizeChanged = !g || Math.abs(g.width - tRect.width) > 0.5 || Math.abs(g.height - tRect.height) > 0.5;
      if (sizeChanged) {
        this.redraw();
      } else if (posMoved) {
        this.placeLayer();
      } else {
        let cellMoved = false;
        outer:
          for (const rect of this.rects) {
            for (let r = rect.r1; r <= rect.r2; r++) {
              for (let c = rect.c1; c <= rect.c2; c++) {
                const td = this.cellMap[r]?.[c];
                if (!td)
                  continue;
                const b = td.getBoundingClientRect();
                if (Math.abs(b.left - tRect.left - this.cellAnchor.x) > 0.5 || Math.abs(b.top - tRect.top - this.cellAnchor.y) > 0.5) {
                  cellMoved = true;
                }
                break outer;
              }
            }
          }
        if (cellMoved) {
          this.redraw();
        }
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }
  redraw() {
    if (!this.rects.length) {
      this.stopLiveSync();
      if (this.layer)
        this.layer.style.display = `none`;
      return;
    }
    this.ensureLayer();
    const d = this.buildPath();
    if (!d) {
      this.layer.style.display = `none`;
      return;
    }
    this.placeLayer();
    this.path.setAttribute("d", d);
  }
  /** 层/svg 定位与尺寸：fixed 视口坐标 + BLEED 出血（描边贴边不被裁） */
  placeLayer() {
    const tRect = this.table.getBoundingClientRect();
    const B = _SelOverlay.BLEED;
    this.geo = {
      left: tRect.left,
      top: tRect.top,
      width: tRect.width,
      height: tRect.height
    };
    const layer = this.layer;
    layer.style.display = `block`;
    layer.style.left = `${tRect.left - B}px`;
    layer.style.top = `${tRect.top - B}px`;
    layer.style.width = `${tRect.width + B * 2}px`;
    layer.style.height = `${tRect.height + B * 2}px`;
    const w = Math.max(1, tRect.width + B * 2);
    const h = Math.max(1, tRect.height + B * 2);
    this.svg.setAttribute("width", String(w));
    this.svg.setAttribute("height", String(h));
    this.svg.setAttribute("viewBox", `${-B} ${-B} ${w} ${h}`);
  }
  ensureLayer() {
    if (this.layer && this.layer.isConnected)
      return;
    this.layer?.remove();
    this.layer = document.body.createDiv({ cls: "vt-sel-layer" });
    this.layer.style.position = `fixed`;
    this.layer.style.pointerEvents = `none`;
    this.layer.style.overflow = `visible`;
    this.layer.style.zIndex = `1`;
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.style.overflow = `visible`;
    this.path = document.createElementNS(SVG_NS, "path");
    this.path.style.fill = `var(--interactive-accent, #7c3aed)`;
    this.path.style.fillOpacity = `0.10`;
    this.path.style.fillRule = `evenodd`;
    this.path.style.stroke = `var(--interactive-accent, #7c3aed)`;
    this.path.style.strokeWidth = `2`;
    this.svg.appendChild(this.path);
    this.layer.appendChild(this.svg);
  }
  /** 选区矩形 → 覆盖的可见单元格像素盒（相对表格原点，视口坐标差） */
  buildPath() {
    const tableRect = this.table.getBoundingClientRect();
    if (tableRect.width <= 0 || tableRect.height <= 0)
      return "";
    const px = [];
    for (const rect of this.rects) {
      for (let r = rect.r1; r <= rect.r2; r++) {
        for (let c = rect.c1; c <= rect.c2; c++) {
          const td = this.cellMap[r]?.[c];
          if (!td)
            continue;
          const b = td.getBoundingClientRect();
          if (b.width <= 0 || b.height <= 0)
            continue;
          px.push({ x: b.left - tableRect.left, y: b.top - tableRect.top, w: b.width, h: b.height });
        }
      }
    }
    if (px.length)
      this.cellAnchor = { x: px[0].x, y: px[0].y };
    return unionOutlinePath(px);
  }
};
var SelOverlay = _SelOverlay;
/** 描边一半 + 圆角余量的出血边距 */
SelOverlay.BLEED = 8;

// src/drag.ts
var import_obsidian = require("obsidian");
var START_THRESHOLD = 4;
var _isTouch = import_obsidian.Platform.isMobile || import_obsidian.Platform.isTablet;
var GRIP = _isTouch ? 24 : 16;
var GRIP_COL = _isTouch ? 16 : 12;
var GAP = 2;
var EDGE_GAP_TOUCH = 26;
function computeColGripBox(opts) {
  const top = Math.max(
    opts.docTop + opts.gap,
    Math.min(opts.tableTop - opts.gripHeight - opts.gap, opts.docBottom - opts.gripHeight - 2)
  );
  const colBarTop = Math.max(opts.docTop + 2, opts.wrapTop);
  const colBarOverlapsVertically = top + opts.gripHeight > colBarTop;
  const colBarPushedInward = opts.docRight - 18 < opts.wrapRight + 2;
  const rightLimit = opts.isTouch && colBarOverlapsVertically && colBarPushedInward ? Math.min(opts.wrapRight, opts.docRight - opts.edgeGapTouch) : opts.wrapRight;
  const visL = Math.max(opts.colLeft, opts.wrapLeft);
  const visR = Math.min(opts.colLeft + opts.colWidth, rightLimit);
  const visW = visR - visL;
  if (visW <= 0)
    return null;
  return { left: visL, top, width: visW, height: opts.gripHeight };
}
var lastMouse = null;
var persistedRC = null;
var activeUid = null;
var activeCleanup = null;
var activeRefresh = null;
function refreshRowColDrag() {
  activeRefresh?.();
}
function bindRowColDrag(table, data, wrap, editing, hooks) {
  activeCleanup?.();
  activeCleanup = null;
  const grid = data.rows;
  const rows = Array.from(table.querySelectorAll("tr"));
  const cols = colCount(grid);
  if (!editing || rows.length < 1 || cols < 1)
    return;
  const rowOk = rows.map((_, r) => rowDraggable(grid, r));
  const colOk = Array.from({ length: cols }, (_, c) => colDraggable(grid, c));
  const tableRect = () => table.getBoundingClientRect();
  const wrapRect = () => wrap.getBoundingClientRect();
  function colX(c) {
    const tb = tableRect();
    const td = table.querySelector(`td[data-vt-c="${c}"], th[data-vt-c="${c}"]`);
    if (td)
      return td.getBoundingClientRect().left - tb.left;
    const cov = Array.from(table.querySelectorAll("td,th")).find((el) => {
      const c0 = parseInt(el.dataset.vtC ?? "-1", 10);
      const cs = el.colSpan || 1;
      return c0 >= 0 && c0 < c && c < c0 + cs;
    });
    if (cov) {
      const c0 = parseInt(cov.dataset.vtC ?? "0", 10);
      const b = cov.getBoundingClientRect();
      return b.left - tb.left + b.width * (c - c0) / Math.max(1, cov.colSpan || 1);
    }
    return tb.width * c / cols;
  }
  function colW(c) {
    return (c >= cols ? tableRect().width : colX(c + 1)) - colX(c);
  }
  const doc = document.body;
  const rowGrips = rows.map((tr, r) => {
    const g = doc.createDiv({ cls: "vt-drag-grip vt-drag-row" });
    if (!rowOk[r])
      g.addClass("vt-drag-off");
    return g;
  });
  const colGrips = [];
  for (let c = 0; c < cols; c++) {
    const g = doc.createDiv({ cls: "vt-drag-grip vt-drag-col" });
    if (!colOk[c])
      g.addClass("vt-drag-off");
    colGrips.push(g);
  }
  const dropLine = wrap.createDiv({ cls: "vt-drop-line" });
  dropLine.style.display = `none`;
  const hideLine = () => {
    dropLine.style.display = `none`;
  };
  const showLine = (horizontal, pos, cross, bad) => {
    dropLine.style.display = `block`;
    dropLine.classList.toggle("vt-drop-h", horizontal);
    dropLine.classList.toggle("vt-drop-bad", bad);
    if (horizontal) {
      dropLine.style.left = `0px`;
      dropLine.style.width = `${cross}px`;
      dropLine.style.top = `${pos}px`;
      dropLine.style.height = `2px`;
    } else {
      dropLine.style.top = `0px`;
      dropLine.style.height = `${cross}px`;
      dropLine.style.left = `${pos}px`;
      dropLine.style.width = `2px`;
    }
  };
  let hoverRC = null;
  let focusRC = null;
  const placeGrips = () => {
    const tb = tableRect();
    const wr = wrap.getBoundingClientRect();
    const wrapRight = wrap.clientWidth > 0 ? wr.left + wrap.clientWidth : wr.right;
    const scroller = wrap.closest(".cm-scroller");
    const scRect = scroller ? scroller.getBoundingClientRect() : null;
    const docTop = scRect ? scRect.top : 0;
    const docBottom = scRect ? scRect.bottom : window.innerHeight;
    const docRight = scRect ? scRect.right : window.innerWidth;
    rows.forEach((tr, r) => {
      const g = rowGrips[r];
      if (!g.classList.contains("vt-drag-on"))
        return;
      const b = tr.getBoundingClientRect();
      const visT = Math.max(b.top, wr.top, docTop);
      const visB = Math.min(b.bottom, wr.bottom, docBottom);
      const visH = visB - visT;
      if (visH <= 0) {
        g.style.display = `none`;
        return;
      }
      g.style.display = ``;
      g.style.left = `${Math.max(wr.left - GRIP - GAP, Math.min(Math.max(GAP, b.left - GRIP - GAP), wr.right - GRIP))}px`;
      g.style.top = `${visT}px`;
      g.style.width = `${GRIP}px`;
      g.style.height = `${visH}px`;
    });
    colGrips.forEach((g, c) => {
      if (!g.classList.contains("vt-drag-on"))
        return;
      const box = computeColGripBox({
        colLeft: colX(c) + tb.left,
        colWidth: colW(c),
        wrapLeft: wr.left,
        wrapRight,
        wrapTop: wr.top,
        tableTop: tb.top,
        docTop,
        docBottom,
        docRight,
        gripHeight: GRIP_COL,
        gap: GAP,
        isTouch: _isTouch,
        edgeGapTouch: EDGE_GAP_TOUCH
      });
      if (!box) {
        g.style.display = `none`;
        return;
      }
      g.style.display = ``;
      g.style.left = `${box.left}px`;
      g.style.top = `${box.top}px`;
      g.style.width = `${box.width}px`;
      g.style.height = `${box.height}px`;
    });
  };
  const apply = () => {
    const cur = hoverRC ?? focusRC;
    const selHide = (hooks.sortEnabled?.() ?? true) && hooks.getSelection().length > 0;
    const showR = !selHide && cur && rowOk[cur.r] ? cur.r : -1;
    const showC = !selHide && cur && colOk[cur.c] ? cur.c : -1;
    rowGrips.forEach((g, r) => {
      g.classList.toggle("vt-drag-on", r === showR);
    });
    colGrips.forEach((g, c) => g.classList.toggle("vt-drag-on", c === showC));
    const sel = hooks.getSelection();
    const litRows = !selHide && sel.length > 0 && sel.every((rc) => rc.c1 === 0 && rc.c2 === cols - 1);
    const litCols = !selHide && sel.length > 0 && sel.every((rc) => rc.r1 === 0 && rc.r2 === grid.length - 1);
    rowGrips.forEach((g) => g.classList.toggle("vt-drag-lit", litRows));
    colGrips.forEach((g) => g.classList.toggle("vt-drag-lit", litCols));
    placeGrips();
  };
  function locateAt(x, y) {
    const resolve = (hit2) => {
      if (!hit2)
        return null;
      const r0 = parseInt(hit2.dataset.vtR ?? "-1", 10);
      const c0 = parseInt(hit2.dataset.vtC ?? "-1", 10);
      if (r0 < 0 || c0 < 0)
        return null;
      const rs = hit2.rowSpan > 1 ? hit2.rowSpan : 1;
      const cs = hit2.colSpan > 1 ? hit2.colSpan : 1;
      const b = hit2.getBoundingClientRect();
      const r = r0 + Math.min(rs - 1, Math.floor((y - b.top) / b.height * rs));
      const c = c0 + Math.min(cs - 1, Math.floor((x - b.left) / b.width * cs));
      return { r: Math.max(0, r), c: Math.max(0, c) };
    };
    const probe = document.elementFromPoint(x, y);
    const hit = probe != null && probe.instanceOf(HTMLElement) ? probe.closest("td,th") : null;
    if (hit && table.contains(hit))
      return resolve(hit);
    let fallback = null;
    for (const td of table.querySelectorAll("td,th")) {
      const b = td.getBoundingClientRect();
      if (x >= b.left && x < b.right && y >= b.top && y < b.bottom) {
        fallback = td;
        break;
      }
    }
    return resolve(fallback);
  }
  const isOurGrip = (el) => {
    const g = el?.closest?.(".vt-drag-grip");
    return !!g && (rowGrips.includes(g) || colGrips.includes(g));
  };
  const onMove = (e) => {
    lastMouse = { x: e.clientX, y: e.clientY };
    if (drag)
      return;
    const td = e.target?.closest("td,th") ?? null;
    if (td && table.contains(td))
      hoverRC = locateAt(e.clientX, e.clientY);
    apply();
  };
  const onLeave = (e) => {
    if (isOurGrip(e.relatedTarget))
      return;
    if (e.pointerType === "touch")
      return;
    hoverRC = null;
    if (!drag)
      apply();
  };
  wrap.addEventListener("pointermove", onMove);
  wrap.addEventListener("pointerleave", onLeave);
  wrap.addEventListener("pointerdown", (e) => {
    if (drag)
      return;
    const td = e.target?.closest("td,th") ?? null;
    if (!td || !table.contains(td)) {
      if (e.pointerType === "touch" && hoverRC) {
        hoverRC = null;
        apply();
      }
      return;
    }
    const r = parseInt(td.dataset.vtR ?? "-1", 10);
    const c = parseInt(td.dataset.vtC ?? "-1", 10);
    if (r < 0 || c < 0)
      return;
    hoverRC = { r, c };
    apply();
  });
  rowGrips.forEach((g, r) => {
    g.addEventListener("pointerenter", () => {
      if (drag || !rowOk[r])
        return;
      hoverRC = { r, c: -1 };
      apply();
    });
    g.addEventListener("pointerleave", (e) => {
      if (drag || isOurGrip(e.relatedTarget))
        return;
      hoverRC = null;
      apply();
    });
  });
  colGrips.forEach((g, c) => {
    g.addEventListener("pointerenter", () => {
      if (drag || !colOk[c])
        return;
      hoverRC = { r: -1, c };
      apply();
    });
    g.addEventListener("pointerleave", (e) => {
      if (drag || isOurGrip(e.relatedTarget))
        return;
      hoverRC = null;
      apply();
    });
  });
  table.addEventListener("focusin", (e) => {
    const td = e.target?.closest("td,th") ?? null;
    if (!td)
      return;
    const r = parseInt(td.dataset.vtR ?? "-1", 10);
    const c = parseInt(td.dataset.vtC ?? "-1", 10);
    if (r >= 0 && c >= 0) {
      focusRC = { r, c };
      if (!hoverRC)
        apply();
    }
  });
  let drag = null;
  const startDrag = (e, dir, from, shift) => {
    hooks.onDragStart?.();
    const tb = tableRect();
    let edges;
    if (dir === "col") {
      edges = [];
      for (let c = 0; c <= cols; c++)
        edges.push(colX(c) + tb.left);
    } else {
      edges = rows.map((tr) => tr.getBoundingClientRect().top);
      edges.push(rows[rows.length - 1].getBoundingClientRect().bottom);
    }
    drag = {
      dir,
      from,
      startX: e.clientX,
      startY: e.clientY,
      started: false,
      curB: from,
      shift,
      badNow: false,
      edges,
      axisMin: tb.top,
      axisMax: dir === "row" ? tb.bottom : tb.bottom,
      grabD: 0,
      gripSpan: dir === "col" ? GRIP : GRIP
    };
    if (dir === "col")
      drag.gripEl = colGrips[from];
    else
      drag.gripEl = rowGrips[from];
    rowGrips.forEach((g) => {
      if (g !== drag.gripEl)
        g.classList.remove("vt-drag-on");
    });
    colGrips.forEach((g) => {
      if (g !== drag.gripEl)
        g.classList.remove("vt-drag-on");
    });
    placeGrips();
    const gr = drag.gripEl.getBoundingClientRect();
    drag.grabD = dir === "col" ? e.clientX - gr.left : e.clientY - gr.top;
    drag.gripSpan = dir === "col" ? Math.max(gr.width, 1) : Math.max(gr.height, 1);
  };
  const edgeAt = (v) => {
    const { edges } = drag;
    for (let i = 0; i < edges.length - 1; i++) {
      if (v >= edges[i] && v < edges[i + 1]) {
        return v < (edges[i] + edges[i + 1]) / 2 ? i : i + 1;
      }
    }
    return v < edges[0] ? 0 : edges.length - 1;
  };
  const edgeViewportPos = (b0) => {
    const { edges } = drag;
    return edges[b0];
  };
  const onGripDown = (dir, from) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    startDrag(e, dir, from, e.shiftKey);
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
    window.addEventListener("pointercancel", onDragCancel);
  };
  const onDragMove = (e) => {
    if (!drag)
      return;
    if (!drag.started) {
      if (Math.abs(e.clientX - drag.startX) < START_THRESHOLD && Math.abs(e.clientY - drag.startY) < START_THRESHOLD)
        return;
      drag.started = true;
    }
    const g = drag.gripEl;
    const wr = wrapRect();
    if (drag.dir === "col") {
      g.style.left = `${Math.max(wr.left, Math.min(e.clientX - drag.grabD, wr.right - drag.gripSpan))}px`;
      const b0 = edgeAt(e.clientX);
      let b = b0 <= drag.from ? b0 : b0 - 1;
      b = Math.max(0, Math.min(cols - 1, b));
      const bad = colMoveBlocked(grid, drag.from, b);
      drag.badNow = bad;
      drag.curB = b;
      const lx = edgeViewportPos(b0) - wr.left + wrap.scrollLeft;
      showLine(false, lx, table.offsetHeight, bad);
    } else {
      g.style.top = `${Math.max(wr.top, Math.min(e.clientY - drag.grabD, wr.bottom - drag.gripSpan))}px`;
      const b0 = edgeAt(e.clientY);
      let b = b0 <= drag.from ? b0 : b0 - 1;
      b = Math.max(0, Math.min(rows.length - 1, b));
      const bad = rowMoveBlocked(grid, drag.from, b);
      drag.badNow = bad;
      drag.curB = b;
      const ly = edgeViewportPos(b0) - wr.top + wrap.scrollTop;
      showLine(true, ly, table.offsetWidth, bad);
    }
  };
  const detachDragListeners = () => {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragUp);
    window.removeEventListener("pointercancel", onDragCancel);
  };
  const onDragCancel = () => {
    detachDragListeners();
    drag = null;
    hideLine();
    apply();
  };
  const onDragUp = (e) => {
    detachDragListeners();
    const d = drag;
    drag = null;
    hideLine();
    if (!d)
      return;
    if (!d.started) {
      const rect = d.dir === "col" ? { r1: 0, c1: d.from, r2: grid.length - 1, c2: d.from } : { r1: d.from, c1: 0, r2: d.from, c2: cols - 1 };
      hooks.selectCells([rect], d.shift);
      apply();
      return;
    }
    if (d.badNow || d.curB === d.from) {
      apply();
      return;
    }
    let focusNew;
    const focusNow = hooks.getFocused();
    if (focusNow) {
      const a0 = d.dir === "col" ? focusNow.c : focusNow.r;
      let a1;
      if (a0 === d.from)
        a1 = d.curB;
      else {
        a1 = a0 < d.from ? a0 : a0 - 1;
        if (a1 >= d.curB)
          a1 += 1;
      }
      focusNew = d.dir === "col" ? { r: focusNow.r, c: a1 } : { r: a1, c: focusNow.c };
    }
    persistedRC = focusNow ? focusNew : d.dir === "col" ? { r: 0, c: d.curB } : { r: d.curB, c: 0 };
    if (d.dir === "col") {
      moveCol(grid, d.from, d.curB);
      if (data.colWidths) {
        const w = data.colWidths.splice(d.from, 1)[0];
        if (w !== void 0)
          data.colWidths.splice(d.curB, 0, w);
      }
    } else {
      moveRow(grid, d.from, d.curB);
      if (data.rowHeights) {
        const h = data.rowHeights.splice(d.from, 1)[0];
        if (h !== void 0)
          data.rowHeights.splice(d.curB, 0, h);
      }
    }
    hooks.onMutate(focusNew);
    apply();
  };
  for (let r = 0; r < rows.length; r++) {
    if (rowOk[r]) {
      rowGrips[r].addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
      rowGrips[r].addEventListener("pointerdown", onGripDown("row", r));
    }
  }
  for (let c = 0; c < cols; c++) {
    if (colOk[c]) {
      colGrips[c].addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
      colGrips[c].addEventListener("pointerdown", onGripDown("col", c));
    }
  }
  const cleanup = () => {
    rowGrips.forEach((g) => g.remove());
    colGrips.forEach((g) => g.remove());
    dropLine.remove();
  };
  activeCleanup = cleanup;
  activeRefresh = apply;
  const uid = Symbol("vtDrag");
  activeUid = uid;
  const tick = () => {
    window.requestAnimationFrame(tick);
    if (activeUid !== uid)
      return;
    if (!table.isConnected) {
      cleanup();
      return;
    }
    if (drag)
      return;
    if (rowGrips.some((g) => g.classList.contains("vt-drag-on")) || colGrips.some((g) => g.classList.contains("vt-drag-on"))) {
      placeGrips();
    }
  };
  window.requestAnimationFrame(tick);
  const onScroll = () => {
    if (!drag && (rowGrips.some((g) => g.classList.contains("vt-drag-on")) || colGrips.some((g) => g.classList.contains("vt-drag-on")))) {
      placeGrips();
    }
  };
  wrap.addEventListener("scroll", onScroll, { passive: true });
  if (persistedRC) {
    focusRC = { ...persistedRC };
  }
  const ae = document.activeElement;
  if (ae && table.contains(ae) && ae.dataset?.vtR != null && ae.dataset?.vtC != null) {
    const fr = parseInt(ae.dataset.vtR ?? "-1", 10);
    const fc = parseInt(ae.dataset.vtC ?? "-1", 10);
    if (fr >= 0 && fc >= 0)
      focusRC = { r: fr, c: fc };
  }
  if (lastMouse) {
    const wr = wrap.getBoundingClientRect();
    const tb = tableRect();
    if (lastMouse.x >= wr.left && lastMouse.x <= wr.right && lastMouse.y >= Math.min(wr.top, tb.top - GRIP_COL - GAP) && lastMouse.y <= wr.bottom) {
      hoverRC = locateAt(lastMouse.x, lastMouse.y);
    }
  }
  if (hoverRC || focusRC)
    apply();
}

// src/fill.ts
var CYCLES = [
  {
    words: ["\u661F\u671F\u4E00", "\u661F\u671F\u4E8C", "\u661F\u671F\u4E09", "\u661F\u671F\u56DB", "\u661F\u671F\u4E94", "\u661F\u671F\u516D", "\u661F\u671F\u65E5"],
    aliases: { \u661F\u671F\u5929: 6 }
  },
  {
    words: ["\u5468\u4E00", "\u5468\u4E8C", "\u5468\u4E09", "\u5468\u56DB", "\u5468\u4E94", "\u5468\u516D", "\u5468\u65E5"],
    aliases: { \u5468\u5929: 6 }
  },
  { words: ["\u4E00\u6708", "\u4E8C\u6708", "\u4E09\u6708", "\u56DB\u6708", "\u4E94\u6708", "\u516D\u6708", "\u4E03\u6708", "\u516B\u6708", "\u4E5D\u6708", "\u5341\u6708", "\u5341\u4E00\u6708", "\u5341\u4E8C\u6708"] },
  { words: ["1\u6708", "2\u6708", "3\u6708", "4\u6708", "5\u6708", "6\u6708", "7\u6708", "8\u6708", "9\u6708", "10\u6708", "11\u6708", "12\u6708"] },
  {
    words: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    aliases: { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
  },
  {
    words: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December"
    ],
    aliases: {
      Jan: 0,
      Feb: 1,
      Mar: 2,
      Apr: 3,
      Jun: 5,
      Jul: 6,
      Aug: 7,
      Sep: 8,
      Sept: 8,
      Oct: 9,
      Nov: 10,
      Dec: 11
    }
  }
];
var EN_MONTHS = [
  { full: "January", abbr: "Jan" },
  { full: "February", abbr: "Feb" },
  { full: "March", abbr: "Mar" },
  { full: "April", abbr: "Apr" },
  { full: "May", abbr: "May" },
  { full: "June", abbr: "Jun" },
  { full: "July", abbr: "Jul" },
  { full: "August", abbr: "Aug" },
  { full: "September", abbr: "Sep" },
  { full: "October", abbr: "Oct" },
  { full: "November", abbr: "Nov" },
  { full: "December", abbr: "Dec" }
];
var EN_MONTH_LOOKUP = (() => {
  const map = {};
  EN_MONTHS.forEach((e, i) => {
    map[e.full.toLowerCase()] = { m: i + 1, abbr: false };
    map[e.abbr.toLowerCase()] = { m: i + 1, abbr: true };
  });
  map["sept"] = { m: 9, abbr: true };
  return map;
})();
var fmtNum = (v, dec, pad) => {
  let s = dec > 0 ? v.toFixed(dec) : String(v);
  if (pad > 0) {
    const dot = s.indexOf(".");
    const ip = dot === -1 ? s : s.slice(0, dot);
    const fp = dot === -1 ? "" : s.slice(dot);
    s = ip.padStart(pad, "0") + fp;
  }
  return s;
};
var isLeap = (y) => y % 4 === 0 && y % 100 !== 0 || y % 400 === 0;
var monthDays = (m, y) => new Date(y, m, 0).getDate();
function parseStart(v0, year = new Date().getFullYear()) {
  for (const cyc of CYCLES) {
    let i = cyc.words.indexOf(v0);
    if (i >= 0)
      return { kind: "cycle", list: cyc.words, idx: i };
    if (cyc.aliases && v0 in cyc.aliases) {
      return { kind: "cycle", list: cyc.words, idx: cyc.aliases[v0] };
    }
    if (/[a-zA-Z]/.test(v0)) {
      const lower = v0.toLowerCase();
      i = cyc.words.findIndex((w) => w.toLowerCase() === lower);
      if (i >= 0)
        return { kind: "cycle", list: cyc.words, idx: i };
      if (cyc.aliases) {
        for (const [alias, idx] of Object.entries(cyc.aliases)) {
          if (alias.toLowerCase() === lower) {
            return { kind: "cycle", list: cyc.words, idx };
          }
        }
      }
    }
  }
  const mdy = v0.match(/^(\d{1,4})年(\d{1,2})月(\d{1,2})日$/);
  if (mdy) {
    const y = parseInt(mdy[1], 10);
    const mo = parseInt(mdy[2], 10);
    const day = parseInt(mdy[3], 10);
    if (y >= 1 && mo >= 1 && mo <= 12 && day >= 1 && day <= monthDays(mo, y)) {
      let idx = 0;
      for (let m2 = 1; m2 < mo; m2++)
        idx += monthDays(m2, y);
      idx += day - 1;
      return { kind: "date", idx, year: y, yearLen: isLeap(y) ? 366 : 365, withYear: true };
    }
  }
  const md = v0.match(/^(\d{1,2})月(\d{1,2})日$/);
  if (md) {
    const mo = parseInt(md[1], 10);
    const day = parseInt(md[2], 10);
    if (mo >= 1 && mo <= 12 && day >= 1 && day <= monthDays(mo, year)) {
      let idx = 0;
      for (let m2 = 1; m2 < mo; m2++)
        idx += monthDays(m2, year);
      idx += day - 1;
      return { kind: "date", idx, year, yearLen: isLeap(year) ? 366 : 365, withYear: false };
    }
  }
  const myd = v0.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/);
  if (myd) {
    const y = parseInt(myd[1], 10);
    const mo = parseInt(myd[3], 10);
    const day = parseInt(myd[4], 10);
    if (mo >= 1 && mo <= 12 && day >= 1 && day <= monthDays(mo, y)) {
      let idx = 0;
      for (let m2 = 1; m2 < mo; m2++)
        idx += monthDays(m2, y);
      idx += day - 1;
      return {
        kind: "date",
        idx,
        year: y,
        yearLen: isLeap(y) ? 366 : 365,
        withYear: true,
        // ISO 风格默认补零：两部分都两位（含自然两位如 12/31）→ 补零；
        // 任一部分一位（如 2027/2/28）→ 跟随不补零
        out: { t: "ymd", sep: myd[2], pad: myd[3].length === 2 && myd[4].length === 2 }
      };
    }
  }
  const mmd = v0.match(/^(\d{1,2})([-/.])(\d{1,2})$/);
  if (mmd) {
    let mo = parseInt(mmd[1], 10);
    let day = parseInt(mmd[3], 10);
    let dayFirst = false;
    if (mo > 12 && day <= 12) {
      [mo, day] = [day, mo];
      dayFirst = true;
    }
    if (mo >= 1 && mo <= 12 && day >= 1 && day <= monthDays(mo, year)) {
      let idx = 0;
      for (let m2 = 1; m2 < mo; m2++)
        idx += monthDays(m2, year);
      idx += day - 1;
      return {
        kind: "date",
        idx,
        year,
        yearLen: isLeap(year) ? 366 : 365,
        withYear: false,
        out: { t: "md", sep: mmd[2], dayFirst, pad: mmd[1].length === 2 && mmd[1][0] === "0" || mmd[3].length === 2 && mmd[3][0] === "0" }
      };
    }
  }
  {
    const wmd = v0.match(/^([A-Za-z]+)\.? (\d{1,2})(, | )?(\d{4})?$/);
    const wdm = v0.match(/^(\d{1,2}) ([A-Za-z]+)\.?(, | )?(\d{4})?$/);
    if (wmd) {
      const hit = EN_MONTH_LOOKUP[wmd[1].toLowerCase()];
      if (hit) {
        const mo = hit.m, day = parseInt(wmd[2], 10), y = wmd[4] ? parseInt(wmd[4], 10) : null;
        if (day >= 1 && day <= monthDays(mo, y ?? year)) {
          let idx = 0;
          const yv = y ?? year;
          for (let m2 = 1; m2 < mo; m2++)
            idx += monthDays(m2, yv);
          idx += day - 1;
          return {
            kind: "date",
            idx,
            year: yv,
            yearLen: isLeap(yv) ? 366 : 365,
            withYear: y !== null,
            out: { t: "word", dm: false, abbr: hit.abbr, comma: wmd[3] === ", " }
          };
        }
      }
    }
    if (wdm) {
      const hit = EN_MONTH_LOOKUP[wdm[2].toLowerCase()];
      if (hit) {
        const mo = hit.m, day = parseInt(wdm[1], 10), y = wdm[4] ? parseInt(wdm[4], 10) : null;
        if (day >= 1 && day <= monthDays(mo, y ?? year)) {
          let idx = 0;
          const yv = y ?? year;
          for (let m2 = 1; m2 < mo; m2++)
            idx += monthDays(m2, yv);
          idx += day - 1;
          return {
            kind: "date",
            idx,
            year: yv,
            yearLen: isLeap(yv) ? 366 : 365,
            withYear: y !== null,
            out: { t: "word", dm: true, abbr: hit.abbr, comma: wdm[3] === ", " }
          };
        }
      }
    }
  }
  const m = v0.match(/^[+-]?\d+(\.\d+)?$/);
  if (m) {
    const dec = m[1] ? m[1].length - 1 : 0;
    const ip = v0.split(".")[0].replace(/^[+-]/, "");
    const pad = ip.length > 1 && ip[0] === "0" ? ip.length : 0;
    return { kind: "num", v: parseFloat(v0), dec, pad };
  }
  const mm = v0.match(/^(.*?)(\d+)(\D*)$/);
  if (mm) {
    const digits = mm[2];
    const pad = digits.length > 1 && digits[0] === "0" ? digits.length : 0;
    return { kind: "mix", pre: mm[1], v: parseInt(digits, 10), pad, suf: mm[3] };
  }
  return { kind: "copy" };
}
var doyToMD = (doy, year) => {
  let m = 1;
  while (doy >= monthDays(m, year)) {
    doy -= monthDays(m, year);
    m++;
  }
  return [m, doy + 1];
};
var renderDate = (y, mo, d, withYear, out) => {
  if (!out)
    return withYear ? `${y}\u5E74${mo}\u6708${d}\u65E5` : `${mo}\u6708${d}\u65E5`;
  if (out.t === "ymd") {
    const ms = out.pad ? String(mo).padStart(2, "0") : String(mo);
    const ds = out.pad ? String(d).padStart(2, "0") : String(d);
    return `${y}${out.sep}${ms}${out.sep}${ds}`;
  }
  if (out.t === "md") {
    const ms = out.pad ? String(mo).padStart(2, "0") : String(mo);
    const ds = out.pad ? String(d).padStart(2, "0") : String(d);
    return out.dayFirst ? `${ds}${out.sep}${ms}` : `${ms}${out.sep}${ds}`;
  }
  const name = out.abbr ? EN_MONTHS[mo - 1].abbr : EN_MONTHS[mo - 1].full;
  if (out.dm)
    return withYear ? `${d} ${name} ${y}` : `${d} ${name}`;
  return withYear ? `${name} ${d}${out.comma ? "," : ""} ${y}` : `${name} ${d}`;
};
function genSeries(v0, n, sign, year = new Date().getFullYear()) {
  const s = parseStart(v0, year);
  const out = [];
  for (let k = 1; k <= n; k++) {
    if (s.kind === "cycle") {
      const len = s.list.length;
      out.push(s.list[((s.idx + sign * k) % len + len) % len]);
    } else if (s.kind === "date") {
      if (s.withYear) {
        const base = new Date(s.year, 0, 1 + s.idx);
        const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + sign * k);
        out.push(renderDate(d.getFullYear(), d.getMonth() + 1, d.getDate(), true, s.out));
      } else {
        const doy = ((s.idx + sign * k) % s.yearLen + s.yearLen) % s.yearLen;
        const [mo, dd] = doyToMD(doy, s.year);
        out.push(renderDate(s.year, mo, dd, false, s.out));
      }
    } else if (s.kind === "num") {
      out.push(fmtNum(s.v + sign * k, s.dec, s.pad));
    } else if (s.kind === "mix") {
      out.push(s.pre + fmtNum(s.v + sign * k, 0, s.pad) + s.suf);
    } else {
      out.push(v0);
    }
  }
  return out;
}
var mkDiv = (cls, parent) => {
  const d = createDiv();
  d.className = cls;
  parent.appendChild(d);
  return d;
};
var emptyEl = (el) => {
  while (el.firstChild)
    el.removeChild(el.firstChild);
};
var HANDLE_SIZE = 9;
var DOT_SIZE = 7;
var triPathD = (size) => {
  const r = size * 0.28;
  const k = r * 0.7071;
  return `M${size - k},${k} Q${size},0 ${size},${r} L${size},${size - r} Q${size},${size} ${size - r},${size} L${r},${size} Q0,${size} ${k},${size - k} Z`;
};
var HIT_PAD = 4;
var HANDLE_OUT_PAD = 14;
var mkTri = (size, outPad = HIT_PAD) => {
  const e = HIT_PAD;
  const hit = createDiv();
  hit.className = "vt-fill-tri-hit";
  hit.style.position = `absolute`;
  hit.style.left = `0`;
  hit.style.top = `0`;
  hit.style.width = `${size + e + Math.max(e, outPad)}px`;
  hit.style.height = `${size + e + Math.max(e, outPad)}px`;
  hit.style.pointerEvents = `auto`;
  const s2 = size + Math.max(e, outPad);
  const t2 = Math.max(0, size - e * 1.414);
  hit.style.clipPath = `polygon(${s2}px 0, ${s2}px ${s2}px, 0 ${s2}px, 0 ${t2}px, ${t2}px 0)`;
  const draw = createDiv();
  draw.className = "vt-fill-tri-draw";
  draw.style.position = `absolute`;
  draw.style.left = `0`;
  draw.style.top = `0`;
  draw.style.width = `${size}px`;
  draw.style.height = `${size}px`;
  draw.style.pointerEvents = `none`;
  const d = triPathD(size);
  draw.style.clipPath = `path('${d}')`;
  draw.style.background = `var(--interactive-accent, #7c3aed)`;
  draw.style.opacity = `0.55`;
  return [hit, draw];
};
var FillHandle = class {
  constructor(deps) {
    this.deps = deps;
    // 递增/递减选择框
    this.anchor = null;
    this.drag = null;
    this.menuState = null;
    this.rafId = 0;
    this.disposed = false;
    /** 锚格尺寸监听：编辑中格变长/变高 → 柄实时跟到新的右下角 */
    this.ro = new ResizeObserver(() => {
      if (!this.disposed && this.anchor)
        this.placeHandle();
    });
    this.onScroll = () => {
      if (this.disposed)
        return;
      window.cancelAnimationFrame(this.rafId);
      this.rafId = window.requestAnimationFrame(() => this.reposition());
    };
    this.onDocPointerDown = (e) => {
      if (!this.menuState)
        return;
      if (this.menu.contains(e.target))
        return;
      this.closeMenu();
    };
    this.onKeyDown = (e) => {
      if (this.menuState && e.key === "Escape") {
        e.stopPropagation();
        this.closeMenu();
      }
    };
    for (const cls of ["vt-fill-handle", "vt-fill-dots"]) {
      document.body.querySelectorAll("." + cls).forEach((n) => n.remove());
    }
    this.el = mkDiv("vt-fill-handle", document.body);
    const [hHit, hDraw] = mkTri(HANDLE_SIZE, HANDLE_OUT_PAD);
    this.el.appendChild(hHit);
    this.el.appendChild(hDraw);
    this.el.style.display = `none`;
    this.dots = mkDiv("vt-fill-dots", document.body);
    this.dots.style.display = `none`;
    this.menu = mkDiv("vt-fill-menu", document.body);
    this.menu.style.display = `none`;
    this.el.addEventListener("pointerdown", (e) => this.onHandleDown(e));
    this.el.addEventListener("pointermove", (e) => this.onHandleMove(e));
    this.el.addEventListener("pointerup", (e) => this.onHandleUp(e));
    this.el.addEventListener("pointercancel", () => this.cancelDrag());
    document.addEventListener("scroll", this.onScroll, true);
    window.addEventListener("resize", this.onScroll);
    document.addEventListener("pointerdown", this.onDocPointerDown, true);
    document.addEventListener("keydown", this.onKeyDown, true);
  }
  /** 表格销毁后惰性清理（body 浮层不随容器移除，需自检） */
  checkDisposed() {
    if (this.disposed)
      return true;
    if (this.anchor && !this.deps.cellTd(this.anchor.r, this.anchor.c)?.isConnected) {
      this.destroy();
      return true;
    }
    return false;
  }
  destroy() {
    if (this.disposed)
      return;
    this.disposed = true;
    this.ro.disconnect();
    window.cancelAnimationFrame(this.rafId);
    this.anchor = null;
    this.drag = null;
    this.el.remove();
    this.dots.remove();
    if (this.menuState && this.menu.style.display !== "none")
      return;
    this.menuState = null;
    this.menu.remove();
    document.removeEventListener("scroll", this.onScroll, true);
    window.removeEventListener("resize", this.onScroll);
    document.removeEventListener("pointerdown", this.onDocPointerDown, true);
    document.removeEventListener("keydown", this.onKeyDown, true);
  }
  /* ---------- 显示/隐藏 ---------- */
  showAt(r, c) {
    if (this.checkDisposed())
      return;
    if (this.drag)
      return;
    this.anchor = { r, c };
    this.placeHandle();
    this.ro.disconnect();
    const td = this.deps.cellTd(r, c);
    if (td)
      this.ro.observe(td);
  }
  hide() {
    if (this.drag)
      return;
    this.anchor = null;
    this.ro.disconnect();
    this.el.style.display = `none`;
    this.clearDots();
  }
  reposition() {
    if (this.checkDisposed())
      return;
    if (this.anchor)
      this.placeHandle();
    if (this.drag)
      this.refreshDots();
    if (this.menuState)
      this.placeMenu();
  }
  /** 问题8：编辑区可视矩形（.cm-scroller）。柄/圆点/菜单都是 body 直挂 fixed，
   *  仅靠 z-index 仍会画在 Obsidian 标签栏/顶栏之上——必须按几何钳进编辑区矩形。 */
  editorRect(td) {
    const sc = td?.closest(".cm-scroller") ?? document.querySelector(".workspace-leaf.mod-active .cm-scroller") ?? null;
    if (sc) {
      const r = sc.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }
    return { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
  }
  placeHandle() {
    const a = this.anchor;
    const td = this.deps.cellTd(a.r, a.c);
    if (!td || !td.isConnected) {
      this.el.style.display = `none`;
      return;
    }
    this.el.style.display = ``;
    const rect = td.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      this.el.style.display = `none`;
      return;
    }
    const wrapEl = td.closest(".vt-table-wrap");
    if (wrapEl) {
      const wr = wrapEl.getBoundingClientRect();
      if (rect.right > wr.right + 1 || rect.bottom > wr.bottom + 1 || rect.left < wr.left - 1 || rect.top < wr.top - 1) {
        this.el.style.display = `none`;
        return;
      }
    }
    const S = HANDLE_SIZE;
    const cs = getComputedStyle(td);
    const vgap = (parseFloat(cs.borderBottomWidth) || 0) + 4;
    const hgap = (parseFloat(cs.borderRightWidth) || 0) + 2;
    const left = Math.round(rect.right - hgap - S);
    const top = Math.round(rect.bottom - vgap - S);
    const doc = this.editorRect(td);
    if (top < doc.top || top + S > doc.bottom || left < doc.left || left + S > doc.right) {
      this.el.style.display = `none`;
      return;
    }
    this.el.style.display = `block`;
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
  }
  /* ---------- 拖动 ---------- */
  onHandleDown(e) {
    if (e.button !== 0 || !this.anchor || this.disposed)
      return;
    e.preventDefault();
    e.stopPropagation();
    this.closeMenu();
    this.deps.flushActive();
    const { r, c } = this.anchor;
    this.drag = {
      r0: r,
      c0: c,
      curR: r,
      curC: c,
      cells: [{ r, c }]
    };
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
    }
    this.refreshDots();
  }
  onHandleMove(e) {
    const d = this.drag;
    if (!d || this.disposed)
      return;
    const hit = this.tdAt(e.clientX, e.clientY);
    if (!hit)
      return;
    let r = hit.r;
    let c = hit.c;
    if (Math.abs(r - d.r0) >= Math.abs(c - d.c0))
      c = d.c0;
    else
      r = d.r0;
    if (r === d.curR && c === d.curC)
      return;
    d.curR = r;
    d.curC = c;
    this.rebuildCells(d);
    this.refreshDots();
  }
  onHandleUp(e) {
    const d = this.drag;
    if (!d || this.disposed)
      return;
    this.drag = null;
    this.clearDots();
    try {
      this.el.releasePointerCapture(e.pointerId);
    } catch {
    }
    const cells = d.cells;
    if (cells.length <= 1) {
      this.anchor = { r: d.r0, c: d.c0 };
      this.placeHandle();
      return;
    }
    const sign = d.curR > d.r0 || d.curC > d.c0 ? 1 : -1;
    const v0 = this.deps.cellValue(d.r0, d.c0);
    const vals = genSeries(v0, cells.length - 1, sign);
    const writes = [];
    for (let i = 1; i < cells.length; i++) {
      const cell2 = cells[i];
      if (!this.deps.cellVisible(cell2.r, cell2.c))
        continue;
      writes.push({ r: cell2.r, c: cell2.c, v: vals[i - 1] });
    }
    if (!writes.length)
      return;
    const last = cells[cells.length - 1];
    const lastTd = this.deps.cellTd(last.r, last.c);
    const lastRect = lastTd?.isConnected ? lastTd.getBoundingClientRect() : null;
    this.deps.applyFill(writes, { r: d.r0, c: d.c0 });
    const kind = parseStart(v0).kind;
    if (kind !== "copy" && lastRect) {
      this.menuState = { cells, v0, sign, anchorRect: lastRect };
      this.openMenu();
    }
    this.anchor = { r: d.r0, c: d.c0 };
  }
  cancelDrag() {
    if (!this.drag)
      return;
    this.drag = null;
    this.clearDots();
  }
  tdAt(x, y) {
    const elm = document.elementFromPoint(x, y);
    const td = elm?.closest("td, th");
    if (!td)
      return null;
    const r = parseInt(td.dataset.vtR ?? "-1", 10);
    const c = parseInt(td.dataset.vtC ?? "-1", 10);
    if (r < 0 || c < 0)
      return null;
    return { r, c };
  }
  rebuildCells(d) {
    const cells = [{ r: d.r0, c: d.c0 }];
    if (d.curR !== d.r0) {
      const step = d.curR > d.r0 ? 1 : -1;
      for (let r = d.r0 + step; ; r += step) {
        cells.push({ r, c: d.c0 });
        if (r === d.curR)
          break;
      }
    } else if (d.curC !== d.c0) {
      const step = d.curC > d.c0 ? 1 : -1;
      for (let c = d.c0 + step; ; c += step) {
        cells.push({ r: d.r0, c });
        if (c === d.curC)
          break;
      }
    }
    d.cells = cells;
  }
  refreshDots() {
    const d = this.drag;
    if (!d)
      return;
    this.clearDots();
    if (d.cells.length <= 1)
      return;
    this.dots.style.display = `block`;
    for (let i = 1; i < d.cells.length; i++) {
      const cell2 = d.cells[i];
      const td = this.deps.cellTd(cell2.r, cell2.c);
      if (!td || !td.isConnected)
        continue;
      const rect = td.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0)
        continue;
      const [hit, draw] = mkTri(DOT_SIZE);
      const cs = getComputedStyle(td);
      const vgap = (parseFloat(cs.borderBottomWidth) || 0) + 4;
      const hgap = (parseFloat(cs.borderRightWidth) || 0) + 2;
      const left = Math.round(rect.right - hgap - DOT_SIZE);
      const top = Math.round(rect.bottom - vgap - DOT_SIZE);
      const doc = this.editorRect(td);
      if (top < doc.top || top + DOT_SIZE > doc.bottom || left < doc.left || left + DOT_SIZE > doc.right)
        continue;
      hit.style.left = `${left}px`;
      hit.style.top = `${top}px`;
      draw.style.left = `${left}px`;
      draw.style.top = `${top}px`;
      this.dots.appendChild(hit);
      this.dots.appendChild(draw);
    }
  }
  clearDots() {
    this.dots.style.display = `none`;
    emptyEl(this.dots);
  }
  /* ---------- 递增/递减选择框 ---------- */
  openMenu() {
    const m = this.menuState;
    if (!m)
      return;
    emptyEl(this.menu);
    const btnAsc = this.menu.createEl("button");
    btnAsc.className = "vt-fill-menu-btn";
    btnAsc.textContent = t("\u9012\u589E", "Inc");
    btnAsc.addEventListener("click", () => this.applyMenu(1));
    const btnDesc = this.menu.createEl("button");
    btnDesc.className = "vt-fill-menu-btn";
    btnDesc.textContent = t("\u9012\u51CF", "Dec");
    btnDesc.addEventListener("click", () => this.applyMenu(-1));
    this.menu.appendChild(btnAsc);
    this.menu.appendChild(btnDesc);
    this.placeMenu();
    this.menu.style.transition = `none`;
    this.menu.style.visibility = `hidden`;
    this.menu.style.display = `flex`;
    this.menu.style.transform = `scale(0.8) translateY(6px)`;
    this.menu.style.opacity = `0.7`;
    void this.menu.offsetWidth;
    this.menu.style.visibility = `visible`;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!this.menuState)
          return;
        this.menu.style.transition = ``;
        this.menu.style.transform = `scale(1) translateY(0)`;
        this.menu.style.opacity = `1`;
      });
    });
    this.refreshMenuHighlight();
  }
  placeMenu() {
    const m = this.menuState;
    if (!m)
      return;
    const rect = m.anchorRect;
    const wasDisplay = this.menu.style.display;
    if (wasDisplay === "none") {
      this.menu.style.display = `flex`;
      this.menu.style.visibility = `hidden`;
    }
    const mw = this.menu.offsetWidth;
    const mh = this.menu.offsetHeight;
    if (wasDisplay === "none") {
      this.menu.style.display = `none`;
      this.menu.style.visibility = ``;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = this.editorRect(this.deps.cellTd(m.cells[0]?.r ?? -1, m.cells[0]?.c ?? -1));
    let left = rect.right - mw;
    left = Math.max(doc.left + 8, Math.min(left, Math.min(vw, doc.right) - mw - 8));
    let top = rect.bottom + 6;
    if (top + mh > Math.min(vh, doc.bottom) - 8)
      top = rect.top - mh - 6;
    top = Math.max(doc.top + 8, top);
    this.menu.style.left = `${Math.round(left)}px`;
    this.menu.style.top = `${Math.round(top)}px`;
  }
  refreshMenuHighlight() {
    const m = this.menuState;
    if (!m)
      return;
    const btns = this.menu.querySelectorAll(".vt-fill-menu-btn");
    btns[0]?.classList.toggle("vt-fill-on", m.sign === 1);
    btns[1]?.classList.toggle("vt-fill-on", m.sign === -1);
  }
  applyMenu(sign) {
    const m = this.menuState;
    if (!m)
      return;
    m.sign = sign;
    const vals = genSeries(m.v0, m.cells.length - 1, sign);
    const writes = [];
    for (let i = 1; i < m.cells.length; i++) {
      const cell2 = m.cells[i];
      if (!this.deps.cellVisible(cell2.r, cell2.c))
        continue;
      writes.push({ r: cell2.r, c: cell2.c, v: vals[i - 1] });
    }
    if (writes.length)
      this.deps.applyFill(writes, { r: m.cells[0].r, c: m.cells[0].c });
    this.refreshMenuHighlight();
  }
  closeMenu() {
    if (!this.menuState)
      return;
    this.menuState = null;
    this.menu.style.display = `none`;
    emptyEl(this.menu);
    if (this.disposed) {
      this.menu.remove();
      document.removeEventListener("pointerdown", this.onDocPointerDown, true);
      document.removeEventListener("keydown", this.onKeyDown, true);
    }
  }
};

// src/sort.ts
var import_obsidian2 = require("obsidian");

// src/formula.ts
function colIndex(col) {
  let n = 0;
  for (let i = 0; i < col.length; i++)
    n = n * 26 + col.charCodeAt(i) - 64;
  return n - 1;
}
function parseRef(ref) {
  const m = ref.match(/^([A-Z]+)(\d+)$/);
  if (!m)
    return null;
  return { col: colIndex(m[1]), row: parseInt(m[2]) - 1 };
}
function parseRange(range) {
  const parts = range.split(":");
  if (parts.length !== 2)
    return null;
  const a = parseRef(parts[0].trim());
  const b = parseRef(parts[1].trim());
  if (!a || !b)
    return null;
  return {
    r0: Math.min(a.row, b.row),
    c0: Math.min(a.col, b.col),
    r1: Math.max(a.row, b.row),
    c1: Math.max(a.col, b.col)
  };
}
function cellToNumber(cell2) {
  let s = cell2.t.replace(/<[^>]*>/g, "");
  s = mdInlineToHtml(s);
  s = s.replace(/<[^>]*>/g, "");
  s = s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}
function collectNums(grid, range) {
  const r = parseRange(range);
  if (!r)
    return [];
  const out = [];
  for (let row = r.r0; row <= r.r1; row++) {
    for (let col = r.c0; col <= r.c1; col++) {
      const cell2 = grid[row]?.[col];
      if (!cell2 || cell2.rs === 0 || cell2.cs === 0)
        continue;
      const n = cellToNumber(cell2);
      if (n !== null)
        out.push(n);
    }
  }
  return out;
}
var FUNCTIONS = {
  SUM(grid, args) {
    const vals = collectNums(grid, args);
    return vals.reduce((a, b) => a + b, 0).toString();
  },
  AVERAGE(grid, args) {
    const vals = collectNums(grid, args);
    return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toString() : "0";
  },
  COUNT(grid, args) {
    return collectNums(grid, args).length.toString();
  },
  MIN(grid, args) {
    const vals = collectNums(grid, args);
    return vals.length ? Math.min(...vals).toString() : "0";
  },
  MAX(grid, args) {
    const vals = collectNums(grid, args);
    return vals.length ? Math.max(...vals).toString() : "0";
  }
};
function evalFormula(grid, text) {
  const m = text.match(/^=([A-Z]+)\((.+)\)$/i);
  if (!m)
    return text;
  const fn = FUNCTIONS[m[1].toUpperCase()];
  if (!fn)
    return text;
  try {
    return fn(grid, m[2]);
  } catch {
    return text;
  }
}

// src/sort.ts
function sortFlatText(src) {
  let s = src.replace(/<br\s*\/?>/gi, " ");
  s = s.replace(/<[^>]*>/g, "");
  s = mdInlineToHtml(s);
  s = s.replace(/<[^>]*>/g, "");
  s = s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ");
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  return s.replace(/\s+/g, " ").trim();
}
var TRAIL_NUM = /[+-]?\d+(?:\.\d+)?$/;
var FIRST_NUM = /[+-]?\d+(?:\.\d+)?/;
var NUM_TOKEN = /[+-]?\d+(?:\.\d+)?/g;
function sequencesOf(flat) {
  const nums = [];
  const before = [];
  let last = 0;
  for (const m of flat.matchAll(NUM_TOKEN)) {
    const at = m.index ?? 0;
    before.push(flat.slice(last, at).trim());
    nums.push(parseFloat(m[0]));
    last = at + m[0].length;
  }
  if (!nums.length)
    return { nums: [], texts: [] };
  const trailing = flat.slice(last).trim();
  if (nums.length === 1) {
    const all = (before[0] + trailing).trim();
    return { nums, texts: all ? [all] : [] };
  }
  return { nums, texts: [...before, trailing].filter(Boolean) };
}
function keyOfCell(cell2, grid) {
  const blank = () => ({ kind: "blank", value: null, flat: "", prefix: "", firstNum: null, rank: 0, nums: [], texts: [] });
  if (!cell2 || cell2.rs === 0 && cell2.cs === 0)
    return blank();
  let flat = sortFlatText(cell2.t);
  if (/^=[A-Za-z]+\(/.test(cell2.t))
    flat = sortFlatText(evalFormula(grid, cell2.t));
  if (!flat)
    return blank();
  const { nums, texts } = sequencesOf(flat);
  const fm0 = flat.match(FIRST_NUM);
  const prefix0 = fm0 ? flat.slice(0, fm0.index) : flat;
  const firstNum0 = fm0 ? parseFloat(fm0[0]) : null;
  const tm = flat.match(TRAIL_NUM);
  if (tm) {
    return {
      kind: "num",
      value: tm[0].length === flat.length ? parseFloat(flat) : parseFloat(tm[0]),
      flat,
      prefix: prefix0,
      firstNum: firstNum0,
      rank: tm[0].length === flat.length ? 3 : 2,
      // 纯数字 3 / 文末数字 2
      nums,
      texts
    };
  }
  return { kind: "text", value: null, flat, prefix: prefix0, firstNum: firstNum0, rank: fm0 ? 1 : 0, nums, texts };
}
function detectFlow(keys) {
  const nb = keys.filter((k) => k.kind !== "blank");
  if (!nb.length)
    return "text";
  const cats = new Set(nb.map((k) => k.rank === 0 || k.rank === 3 ? k.rank : 2));
  if (cats.size >= 2)
    return "mix";
  if (nb.every((k) => k.nums.length > 0 && k.texts.length > 0)) {
    const sig = (k) => k.texts.join("");
    if (nb.every((k) => sig(k) === sig(nb[0])))
      return "numonly";
    return "dual";
  }
  if (nb.every((k) => k.kind === "num" && k.prefix === ""))
    return "num";
  return "text";
}
function coll(a, b) {
  const ga = isHanLead(a), gb = isHanLead(b);
  if (ga !== gb)
    return ga ? 1 : -1;
  return a.localeCompare(b, "zh-Hans-CN", { sensitivity: "base" });
}
var isHanLead = (s) => /^[\u3400-\u4dbf\u4e00-\u9fff]/.test(s);
function cmpNums(a, b, dir) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a[i] - b[i];
    if (d !== 0)
      return dir === "asc" ? d : -d;
  }
  return 0;
}
function orderKeys(entries, flow, numDir, textDir) {
  const nums = [], txts = [], blanks = [];
  for (const e of entries) {
    if (e.key.kind === "blank")
      blanks.push(e);
    else if (e.key.kind === "num")
      nums.push(e);
    else
      txts.push(e);
  }
  if (flow === "mix") {
    const ladder = [[], [], [], []];
    for (const e of entries) {
      if (e.key.kind === "blank")
        continue;
      ladder[e.key.rank].push(e);
    }
    const order = textDir === "asc" ? [0, 1, 2, 3] : [3, 2, 1, 0];
    return [...order.flatMap((rk) => ladder[rk]), ...blanks];
  }
  if (flow === "numonly") {
    if (numDir === "skip")
      return [...entries.filter((e) => e.key.kind !== "blank"), ...blanks];
    const all = entries.filter((e) => e.key.kind !== "blank");
    const sorted = all.slice().sort((x, y) => cmpNums(x.key.nums, y.key.nums, numDir));
    return [...sorted, ...blanks];
  }
  const pick = flow === "num" ? numDir : textDir;
  const sgn = pick === "desc" ? -1 : 1;
  nums.sort((x, y) => sgn * ((x.key.value ?? 0) - (y.key.value ?? 0)));
  txts.sort((x, y) => sgn * coll(x.key.flat, y.key.flat));
  return [...nums, ...txts, ...blanks];
}
function columnsFromRects(rects) {
  const cols = /* @__PURE__ */ new Map();
  for (const rc of rects) {
    for (let c = rc.c1; c <= rc.c2; c++) {
      for (let r = rc.r1; r <= rc.r2; r++) {
        const arr = cols.get(c);
        if (arr) {
          if (!arr.includes(r))
            arr.push(r);
        } else
          cols.set(c, [r]);
      }
    }
  }
  for (const arr of cols.values())
    arr.sort((a, b) => a - b);
  return cols;
}
var session = null;
var flowSnapshot = null;
var captureFlowSnapshot = () => {
  if (!session)
    return;
  flowSnapshot = {
    rects: session.rects.map((rc) => ({ ...rc })),
    cols: new Map([...session.cols].map(([k, v]) => [k, { ...v }]))
  };
};
var sameRects = (a, b) => a.length === b.length && a.every((rc, i) => rc.r1 === b[i].r1 && rc.c1 === b[i].c1 && rc.r2 === b[i].r2 && rc.c2 === b[i].c2);
var SortBar = class {
  constructor(ctx) {
    this.ctx = ctx;
    this.layer = null;
    this.raf = 0;
    this.deferred = [];
    this.lastSig = "";
    this.onShiftUp = (e) => {
      if (e.key !== "Shift")
        return;
      this.flushDeferred();
    };
    this.onWinBlur = () => {
      this.flushDeferred();
    };
    /* ===== 定位：每帧校准（滚动/布局变化自动跟随，同把手模式） ===== */
    this.tick = () => {
      this.raf = window.requestAnimationFrame(this.tick);
      if (!this.layer)
        return;
      if (!this.ctx.tableEl().isConnected) {
        this.destroy(true);
        return;
      }
      if (!this.ctx.getRects().length) {
        this.destroy(false);
        return;
      }
      this.positionPills();
    };
  }
  /** 选区变化同步点（renderSel 调）：空选区/开关关闭 = 流程静默结束（已执行的保留） */
  sync() {
    if (!this.ctx.enabled()) {
      if (this.layer)
        this.destroy(false);
      return;
    }
    const rects = this.ctx.getRects();
    const rid = this.ctx.renderId();
    if (!rects.length) {
      const pending = this.ctx.pendingRestore();
      if (this.layer)
        this.destroy(pending);
      if (pending)
        return;
      if (session && session.renderId === rid)
        session = null;
      flowSnapshot = null;
      return;
    }
    if (session && (session.renderId !== rid || !sameRects(session.rects, rects)))
      session = null;
    if (!session)
      session = { renderId: rid, rects: rects.map((rc) => ({ ...rc })), cols: /* @__PURE__ */ new Map() };
    if (!this.layer) {
      this.layer = document.body.createDiv({ cls: "vt-sort-layer" });
      document.addEventListener("keyup", this.onShiftUp);
      window.addEventListener("blur", this.onWinBlur);
      this.raf = window.requestAnimationFrame(this.tick);
    }
    this.buildPills();
  }
  /** 排序后重渲染回灌（render 侧在源码匹配时调用，先于 renderSel）：
   *  按快照恢复整列流程状态（当前 step），选区由 render 侧设好。
   *  快照丢失时退回沿用旧会话（同选区），保证 step 不丢 */
  restoreFlow(rects) {
    if (!rects.length)
      return;
    const rid = this.ctx.renderId();
    const snap = flowSnapshot;
    if (snap && sameRects(snap.rects, rects)) {
      session = {
        renderId: rid,
        rects: rects.map((rc) => ({ ...rc })),
        cols: new Map([...snap.cols].map(([k, v]) => [k, { ...v }]))
      };
    } else if (session && sameRects(session.rects, rects)) {
      session = {
        renderId: rid,
        rects: rects.map((rc) => ({ ...rc })),
        cols: new Map([...session.cols].map(([k, v]) => [k, { ...v }]))
      };
    }
  }
  /** 层销毁（表格销毁/选区清空）。keepSession：宿主重渲染销毁时保留会话供新层续接 */
  destroy(keepSession) {
    if (this.raf)
      window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    document.removeEventListener("keyup", this.onShiftUp);
    window.removeEventListener("blur", this.onWinBlur);
    this.layer?.remove();
    this.layer = null;
    this.deferred = [];
    this.lastSig = "";
    if (!keepSession && session && session.renderId === this.ctx.renderId())
      session = null;
  }
  /** 符号构建：未处理的列各一粒（processed 的不建）；dual 按当前 step 显示数字/文字组符号 */
  buildPills() {
    if (!this.layer || !session)
      return;
    const rects = this.ctx.getRects();
    const sig = JSON.stringify([rects, [...session.cols.entries()]]);
    if (sig === this.lastSig)
      return;
    this.lastSig = sig;
    this.layer.empty();
    const cols = columnsFromRects(rects);
    const grid = this.ctx.grid();
    for (const [c, rows] of cols) {
      const st = session.cols.get(c) ?? { processed: false, step: 0 };
      session.cols.set(c, st);
      if (st.processed)
        continue;
      if (rows.length < 2) {
        st.processed = true;
        continue;
      }
      const keys = rows.map((r) => keyOfCell(grid[r]?.[c], grid));
      const nbk = keys.filter((k) => k.kind !== "blank");
      if (!nbk.length || nbk.every((k) => k.flat === nbk[0].flat)) {
        st.processed = true;
        continue;
      }
      const flow = detectFlow(keys);
      if (flow === "dual") {
        const maxNums = Math.max(...nbk.map((k) => k.nums.length));
        const maxTexts = Math.max(...nbk.map((k) => k.texts.length));
        const plan = this.stepPlan(maxNums, maxTexts);
        if (st.step >= plan.length) {
          st.processed = true;
          continue;
        }
        const step = plan[st.step];
        this.layer.appendChild(this.buildStepPill(c, step.type === "num", step.index, st, rows.length, plan.length));
        continue;
      }
      this.layer.appendChild(this.buildPill(c, flow, st, rows.length));
    }
    this.layer.style.display = this.layer.childElementCount ? "" : "none";
    this.positionPills();
  }
  buildPill(c, flow, st, rowCount) {
    const pill = createDiv({ cls: "vt-sort-pill" });
    pill.dataset.c = String(c);
    pill.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    const mkCh = (act, ch, label) => {
      const s = createSpan({
        cls: "vt-sort-ch" + (act == null ? " vt-sort-lab" : ""),
        text: ch,
        attr: { "aria-label": label }
      });
      if (act != null)
        s.addEventListener("click", (e) => this.onChoice(c, flow, st, act, e));
      pill.appendChild(s);
    };
    if (flow === "mix") {
      mkCh("asc", "A", t("\u7EAF\u6587\u5B57\u5728\u524D\uFF08\u6587\u5B57\u2192\u6587\u4E2D\u6570\u5B57\u2192\u6587\u672B\u6570\u5B57\u2192\u6570\u5B57\uFF09", "Text first (text \u2192 mid-number \u2192 trailing-number \u2192 number)"));
      mkCh("desc", "1", t("\u6570\u5B57\u5728\u524D\uFF08\u6570\u5B57\u2192\u6587\u672B\u6570\u5B57\u2192\u6587\u4E2D\u6570\u5B57\u2192\u7EAF\u6587\u5B57\uFF09", "Numbers first (number \u2192 trailing-number \u2192 mid-number \u2192 text)"));
    } else if (flow === "num" || flow === "numonly") {
      mkCh(null, "1", t("\u6570\u5B57\u5217", "Number column"));
      mkCh("desc", "\u2191", t("\u4ECE\u5927\u5230\u5C0F", "Descending"));
      mkCh("asc", "\u2193", t("\u4ECE\u5C0F\u5230\u5927", "Ascending"));
      if (flow === "numonly")
        mkCh("skip", "\u2192", t("\u4E0D\u6392\u6570\u5B57\uFF08\u4FDD\u6301\u539F\u6837\uFF09", "Skip sorting (keep as is)"));
    } else if (flow === "text") {
      mkCh("asc", "A", t("\u4ECEA\u5230Z", "A to Z"));
      mkCh("desc", "Z", t("\u4ECEZ\u5230A", "Z to A"));
    }
    if (rowCount < 2)
      pill.addClass("vt-sort-idle");
    return pill;
  }
  /** dual 的单个步骤符号：第 index 个数字 / 第 index 段文字（每一步独立排序）。
   *  开头的 `n/total` 是步骤进度（一眼看出这列到底有几步，排到第几步） */
  buildStepPill(c, isNum, index, st, rowCount, total) {
    const pill = createDiv({ cls: "vt-sort-pill" });
    pill.dataset.c = String(c);
    pill.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    const stepNo = createSpan({
      cls: "vt-sort-stepno",
      text: `${st.step + 1}/${total}`,
      attr: { "aria-label": t(`\u7B2C ${st.step + 1} \u6B65\uFF0C\u5171 ${total} \u6B65`, `Step ${st.step + 1} of ${total}`) }
    });
    pill.appendChild(stepNo);
    const mkCh = (act, ch, label) => {
      const s = createSpan({
        cls: "vt-sort-ch" + (act == null ? " vt-sort-lab" : ""),
        text: ch,
        attr: { "aria-label": label }
      });
      if (act != null)
        s.addEventListener("click", (e) => this.onChoice(c, "dual", st, act, e));
      pill.appendChild(s);
    };
    const n = index + 1;
    if (isNum) {
      mkCh("desc", "\u2191", t(`\u6570\u5B57\u6B65\uFF08\u7B2C ${n} \u7EC4\uFF09\u4ECE\u5927\u5230\u5C0F`, `Number step ${n}, descending`));
      mkCh("asc", "\u2193", t(`\u6570\u5B57\u6B65\uFF08\u7B2C ${n} \u7EC4\uFF09\u4ECE\u5C0F\u5230\u5927`, `Number step ${n}, ascending`));
      mkCh("skip", "\u2192", t("\u8DF3\u8FC7\u8FD9\u7EC4\u6570\u5B57", "Skip this group\u2019s numbers"));
    } else {
      mkCh("asc", "A", t(`\u6587\u5B57\u6B65\uFF08\u7B2C ${n} \u7EC4\uFF09`, `Text step (group ${n})`));
      mkCh("desc", "Z", t("\u4ECEZ\u5230A", "Z to A"));
      mkCh("skip", "\u2192", t("\u8DF3\u8FC7\u8FD9\u7EC4\u6587\u5B57", "Skip this group\u2019s text"));
    }
    if (rowCount < 2)
      pill.addClass("vt-sort-idle");
    return pill;
  }
  onChoice(c, flow, st, act, ev) {
    if (!session)
      return;
    const rects = this.ctx.getRects();
    const rows = columnsFromRects(rects).get(c) ?? [];
    if (!rows.length)
      return;
    const ai = this.ctx.anchorIndex();
    const grid = this.ctx.grid();
    for (const r of rows) {
      const a = ai.get(`${r},${c}`) ?? { r, c };
      const cell2 = grid[a.r]?.[a.c];
      if (cell2 && (cell2.rs > 1 || cell2.cs > 1)) {
        new import_obsidian2.Notice(t("\u6240\u9009\u5217\u8303\u56F4\u5305\u542B\u5408\u5E76\u5355\u5143\u683C\uFF0C\u65E0\u6CD5\u6392\u5E8F", "The selected column range contains merged cells; sorting is not available"));
        return;
      }
    }
    if (flow === "dual") {
      const keys = rows.map((r) => keyOfCell(grid[r]?.[c], grid));
      const maxNums = Math.max(...keys.map((k) => k.nums.length));
      const maxTexts = Math.max(...keys.map((k) => k.texts.length));
      const plan = this.stepPlan(maxNums, maxTexts);
      const step = plan[st.step];
      if (!step) {
        st.processed = true;
        this.buildPills();
        return;
      }
      st.step += 1;
      if (st.step >= plan.length)
        st.processed = true;
      this.lastSig = "";
      if (act === "skip") {
        if (this.isAllDone())
          this.ctx.applySort(() => {
          }, true);
        else {
          captureFlowSnapshot();
          this.buildPills();
        }
        return;
      }
      this.execStep(c, rows, step.index, step.type === "num", act, ev.shiftKey);
      return;
    }
    if (flow === "num" || flow === "numonly")
      this.completeColumn(c, rows, act, "skip", ev.shiftKey);
    else
      this.completeColumn(c, rows, "skip", act, ev.shiftKey);
  }
  /** 一列流程走完（立即执行或入队）：标记 processed（流程收尾）后交 execColumn */
  completeColumn(c, rows, numDir, textDir, withShift) {
    if (!session)
      return;
    const st = session.cols.get(c);
    if (!st)
      return;
    st.processed = true;
    this.execColumn(c, rows, numDir, textDir, withShift);
  }
  /** 非 dual 单步：算好顺序后统一落定 */
  execColumn(c, rows, numDir, textDir, withShift) {
    if (!session)
      return;
    this.ctx.flushActive();
    const grid = this.ctx.grid();
    const entries = rows.map((r) => ({ r, key: keyOfCell(grid[r]?.[c], grid) }));
    const flow = detectFlow(entries.map((e) => e.key));
    const sortedEntries = orderKeys(entries, flow, numDir, textDir);
    const order = sortedEntries.map((e) => grid[e.r][c]);
    this.commitOrder(c, rows, order, sortedEntries.map((e) => e.r), withShift);
  }
  /** dual 的单步：只按第 index 个数字 / 第 index 段文字排（每一步独立，不看上一步结果） */
  execStep(c, rows, index, isNum, dir, withShift) {
    if (!session)
      return;
    this.ctx.flushActive();
    const grid = this.ctx.grid();
    const entries = rows.map((r) => ({ r, key: keyOfCell(grid[r]?.[c], grid) }));
    const sortedEntries = entries.slice().sort((x, y) => {
      if (isNum) {
        const a2 = x.key.nums[index], b2 = y.key.nums[index];
        if (a2 == null || b2 == null)
          return 0;
        const d = a2 - b2;
        return dir === "asc" ? d : -d;
      }
      const a = x.key.texts[index], b = y.key.texts[index];
      if (a == null || b == null)
        return 0;
      const cc = coll(a, b);
      return dir === "asc" ? cc : -cc;
    });
    const order = sortedEntries.map((e) => grid[e.r][c]);
    this.commitOrder(c, rows, order, sortedEntries.map((e) => e.r), withShift);
  }
  /** 一列的步骤计划：第 1 数字 → 第 1 文字 → 第 2 数字 → 第 2 文字…
   *  两个序列长度不同时，多出来的那组各成一步。
   *  例：A2Z7M（2 数字 + 3 文字）= 5 步；A2Z7 = 4 步；香蕉3个 = 2 步 */
  stepPlan(maxNums, maxTexts) {
    const plan = [];
    const n = Math.max(maxNums, maxTexts);
    for (let i = 0; i < n; i++) {
      if (i < maxNums)
        plan.push({ type: "num", index: i });
      if (i < maxTexts)
        plan.push({ type: "text", index: i });
    }
    return plan;
  }
  /** 落定：入队/提交、整行模式、快照、写回。
   *  dual 每一步独立覆盖（不走 deferred，保证跨重渲染续接） */
  commitOrder(c, rows, order, sortedRs, withShift) {
    this.lastSig = "";
    if (withShift) {
      this.deferred.push({ c, rows, order });
      this.buildPills();
      return;
    }
    const allDone = this.isAllDone();
    const grid = this.ctx.grid();
    if (this.ctx.fullRow()) {
      for (const r of rows) {
        for (const cd of grid[r]) {
          if ((cd?.rs ?? 1) > 1) {
            new import_obsidian2.Notice(t("\u884C\u5185\u6709\u8DE8\u884C\u5408\u5E76\u5355\u5143\u683C\uFF0C\u65E0\u6CD5\u6574\u884C\u6392\u5E8F", "Rows contain vertically merged cells; full-row sorting is not available"));
            return;
          }
        }
      }
    }
    const applyMutate = this.ctx.fullRow() ? () => {
      const moved = sortedRs.map((r) => grid[r]);
      rows.forEach((r, i) => {
        grid[r] = moved[i];
      });
      const data = this.ctx.data();
      if (data.mode === "RC" && data.rowHeights) {
        for (const r of rows)
          data.rowHeights[r] = 0;
      }
    } : () => this.applyColumn(c, rows, order);
    if (allDone)
      flowSnapshot = null;
    else
      captureFlowSnapshot();
    this.ctx.applySort(applyMutate, allDone);
    this.buildPills();
  }
  /** 松开 shift：队列统一执行（一次提交） */
  flushDeferred() {
    if (!this.deferred.length || !this.layer)
      return;
    const items = this.deferred;
    this.deferred = [];
    const allDone = this.isAllDone();
    if (allDone)
      flowSnapshot = null;
    else
      captureFlowSnapshot();
    this.ctx.applySort(() => {
      for (const it of items)
        this.applyColumn(it.c, it.rows, it.order);
    }, allDone);
    this.lastSig = "";
    this.buildPills();
  }
  applyColumn(c, rows, order) {
    const grid = this.ctx.grid();
    rows.forEach((r, i) => {
      const cell2 = order[i];
      if (cell2)
        grid[r][c] = { ...cell2, rs: 1, cs: 1 };
    });
    const data = this.ctx.data();
    if (data.mode === "RC" && data.rowHeights) {
      for (const r of rows)
        data.rowHeights[r] = 0;
    }
  }
  isAllDone() {
    if (!session)
      return true;
    const cols = columnsFromRects(session.rects);
    for (const c of cols.keys()) {
      const st = session.cols.get(c);
      if (!st || !st.processed)
        return false;
    }
    return true;
  }
  positionPills() {
    if (!this.layer || !session)
      return;
    const cols = columnsFromRects(this.ctx.getRects());
    const placed = [];
    for (const pill of Array.from(this.layer.children)) {
      if (!(pill != null && pill.instanceOf(HTMLDivElement)))
        continue;
      const c = parseInt(pill.dataset.c ?? "-1", 10);
      const rows = cols.get(c);
      if (!rows)
        continue;
      let td = null;
      for (const r of rows) {
        td = this.ctx.cellTd(r, c);
        if (td)
          break;
      }
      if (!td)
        continue;
      const rect = td.getBoundingClientRect();
      const w = pill.offsetWidth, h = pill.offsetHeight;
      placed.push({
        el: pill,
        left: rect.left + rect.width / 2 - w / 2,
        top: rect.top - h - 3,
        w
      });
    }
    placed.sort((a, b) => a.left - b.left);
    let prevRight = -Infinity;
    for (const p of placed) {
      const left = Math.max(p.left, prevRight + 2);
      p.el.style.left = `${Math.round(left)}px`;
      p.el.style.top = `${Math.round(p.top)}px`;
      prevRight = left + p.w;
    }
  }
};

// src/diag.ts
var SVG_NS2 = "http://www.w3.org/2000/svg";
function isDiag(cd) {
  return !!cd && cd.dg !== void 0;
}
function diagPlainText(html) {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n"), "text/html");
  return (doc.body.textContent ?? "").replace(/\n+/g, " ").trim();
}
function diagDisplayText(v) {
  if (!v.includes("<") && !v.includes("\n"))
    return v;
  return diagPlainText(v);
}
function buildDiagDom(td, dg, t2) {
  td.classList.add("vt-diag");
  td.contentEditable = "false";
  td.tabIndex = 0;
  const svg = document.createElementNS(SVG_NS2, "svg");
  svg.setAttribute("class", "vt-diag-line");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(SVG_NS2, "line");
  line.setAttribute("x1", "0");
  line.setAttribute("y1", "0");
  line.setAttribute("x2", "100%");
  line.setAttribute("y2", "100%");
  svg.appendChild(line);
  td.appendChild(svg);
  const zoneA = createDiv();
  zoneA.className = "vt-diag-zone vt-diag-a";
  zoneA.contentEditable = "true";
  const zoneB = createDiv();
  zoneB.className = "vt-diag-zone vt-diag-b";
  zoneB.contentEditable = "true";
  td.appendChild(zoneA);
  td.appendChild(zoneB);
  const probe = createDiv();
  probe.className = "vt-diag-probe";
  const probeA = createSpan();
  const probeB = createSpan();
  probe.appendChild(probeA);
  probe.appendChild(probeB);
  td.appendChild(probe);
  syncDiagText({ zoneA, zoneB, probeA, probeB }, dg, t2);
  return { zoneA, zoneB, probeA, probeB };
}
function syncDiagText(dom, dg, t2) {
  const a = diagDisplayText(dg);
  const b = diagDisplayText(t2);
  dom.zoneA.textContent = a;
  dom.zoneB.textContent = b;
  dom.probeA.textContent = a;
  dom.probeB.textContent = b;
}
function pointInZoneA(td, clientX, clientY) {
  const rect = td.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  if (rect.width <= 0 || rect.height <= 0)
    return false;
  return y * rect.width < x * rect.height;
}
var ZONE_SEL = ".vt-diag-zone";
function bindDiagTd(td, handlers) {
  td.addEventListener("focusin", (e) => {
    const zone = e.target;
    if (!zone.matches?.(ZONE_SEL))
      return;
    handlers.onZoneFocus(zone);
  });
  td.addEventListener("input", (e) => {
    const zone = e.target;
    if (!zone.matches?.(ZONE_SEL))
      return;
    syncProbeFromZone(td, zone);
  });
  td.addEventListener("paste", (e) => {
    const zone = e.target;
    if (!zone.matches?.(ZONE_SEL))
      return;
    const clip = e.clipboardData;
    if (!clip)
      return;
    e.preventDefault();
    const text = (clip.getData("text/plain") ?? "").replace(/[\r\n]+/g, " ");
    insertPlainTextAtCaret(zone, text);
    syncProbeFromZone(td, zone);
  });
  td.addEventListener("drop", (e) => {
    const zone = e.target?.closest?.(ZONE_SEL);
    if (!zone) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    const text = (e.dataTransfer?.getData("text/plain") ?? "").replace(/[\r\n]+/g, " ");
    insertPlainTextAtCaret(zone, text);
    syncProbeFromZone(td, zone);
  });
  td.addEventListener("focusout", (e) => {
    const zone = e.target;
    if (!zone.matches?.(ZONE_SEL))
      return;
    writeDiagZoneText(td, zone);
    const to = e.relatedTarget;
    if (to && td.contains(to))
      return;
    handlers.onZoneLeave();
  });
  td.addEventListener("keydown", (e) => {
    const zone = e.target;
    if (!zone.matches?.(ZONE_SEL))
      return;
    const isA = zone.classList.contains("vt-diag-a");
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      if (isA)
        switchZone(td, "b");
      else
        handlers.onExitCell();
      return;
    }
    if (e.isComposing)
      return;
    if (e.key === "ArrowUp" && isA) {
      e.preventDefault();
      handlers.move(-1, 0);
      return;
    }
    if (e.key === "ArrowDown" && !isA) {
      e.preventDefault();
      handlers.move(1, 0);
      return;
    }
    if (e.key === "ArrowLeft" && isA && caretAtStart(zone)) {
      e.preventDefault();
      handlers.move(0, -1);
      return;
    }
    if (e.key === "ArrowRight" && !isA && caretAtEnd(zone)) {
      e.preventDefault();
      handlers.move(0, 1);
      return;
    }
  });
}
function enterDiagZone(td, target) {
  const wantB = target ? target.classList.contains("vt-diag-b") : (td.dataset.vtDiagZone ?? "b") === "b";
  const zone = wantB ? td.querySelector(".vt-diag-b") : td.querySelector(".vt-diag-a");
  if (!zone)
    return;
  td.dataset.vtDiagZone = wantB ? "b" : "a";
  if (document.activeElement !== zone) {
    zone.focus();
  }
  placeCaretAtEnd(zone);
}
function prepareDiagEdit(td) {
  td.dataset.vtView = "edit";
  td.querySelectorAll(".vt-diag-zone").forEach((z) => {
    z.spellcheck = false;
  });
}
function exitDiagEdit(td, dg, t2) {
  td.dataset.vtView = "view";
  const dom = {
    zoneA: td.querySelector(".vt-diag-a"),
    zoneB: td.querySelector(".vt-diag-b"),
    probeA: td.querySelector(".vt-diag-probe span:nth-child(1)"),
    probeB: td.querySelector(".vt-diag-probe span:nth-child(2)")
  };
  syncDiagText(dom, dg, t2);
}
function readZoneText(zone) {
  return (zone.textContent ?? "").replace(/[\r\n]+/g, " ");
}
function syncProbeFromZone(td, zone) {
  const probe = td.querySelector(".vt-diag-probe");
  if (!probe)
    return;
  const idx = zone.classList.contains("vt-diag-a") ? 1 : 2;
  const span = probe.querySelector(`span:nth-child(${idx})`);
  if (span)
    span.textContent = readZoneText(zone);
}
function writeDiagZoneText(td, zone) {
  const text = (zone.textContent ?? "").replace(/[\r\n]+/g, " ");
  td.dataset[zone.classList.contains("vt-diag-a") ? "vtDiagA" : "vtDiagB"] = text;
}
function switchZone(td, to) {
  const from = td.querySelector(to === "b" ? ".vt-diag-a" : ".vt-diag-b");
  if (from)
    from.blur();
  const zone = td.querySelector(to === "b" ? ".vt-diag-b" : ".vt-diag-a");
  if (!zone)
    return;
  td.dataset.vtDiagZone = to;
  zone.focus();
  placeCaretAtEnd(zone);
}
function caretAtStart(zone) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed)
    return false;
  const node = sel.focusNode;
  if (node === zone)
    return (sel.focusOffset ?? 0) === 0;
  if (node?.parentElement === zone && node.nodeType === Node.TEXT_NODE)
    return (sel.focusOffset ?? 0) === 0;
  return false;
}
function caretAtEnd(zone) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed)
    return false;
  const node = sel.focusNode;
  const len = zone.textContent?.length ?? 0;
  if (node === zone)
    return (sel.focusOffset ?? 0) === len;
  if (node?.parentElement === zone && node.nodeType === Node.TEXT_NODE) {
    return (sel.focusOffset ?? 0) === (node.textContent?.length ?? 0);
  }
  return false;
}
function placeCaretAtEnd(zone) {
  const sel = window.getSelection();
  if (!sel)
    return;
  const range = document.createRange();
  range.selectNodeContents(zone);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}
function insertPlainTextAtCaret(zone, text) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !zone.contains(sel.focusNode)) {
    zone.appendChild(document.createTextNode(text));
    return;
  }
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

// src/html.ts
var VT_HTML_PARSER = new DOMParser();
function parseTrustedHtml(html) {
  const frag = VT_HTML_PARSER.parseFromString(html, "text/html");
  frag.body.querySelectorAll("script, iframe, object, embed").forEach((n) => n.remove());
  return frag.body;
}

// src/wysiwyg.ts
var import_obsidian3 = require("obsidian");
var HTML_PAIR_TAGS = /* @__PURE__ */ new Set([
  "b",
  "i",
  "u",
  "s",
  "em",
  "strong",
  "mark",
  "sub",
  "sup",
  "small",
  "big",
  "font",
  "span",
  "kbd",
  "del",
  "ins",
  "cite",
  "q",
  "abbr"
]);
function isNoWrapSegEl(el) {
  if (!(el instanceof HTMLElement) || !el.classList.contains(SEG_CLS))
    return false;
  if (el.dataset.kind !== "md")
    return false;
  const raw = el.dataset.src ?? "";
  return /<(?:span\b[^>]*style=["'][^"']*\b(?:color|font-size)\s*[:=]|font\b|small\b|big\b|b\b|strong\b|i\b|em\b|u\b|s\b|mark\b)/i.test(raw);
}
var TRIGGER_RE = /[*`~=$[!<&_#]/;
var SYNTAX_INPUT_RE = /[`*_~=$[\]!<&#]/;
function matchPairClose(line, contentStart, tag) {
  const lower = line.toLowerCase();
  const name = tag.toLowerCase();
  let depth = 1;
  let pos = contentStart;
  while (pos < line.length) {
    const lt = lower.indexOf("<", pos);
    if (lt < 0)
      return -1;
    if (lower.startsWith(`</${name}>`, lt)) {
      depth -= 1;
      const closeEnd = lt + name.length + 3;
      if (depth === 0)
        return closeEnd;
      pos = closeEnd;
      continue;
    }
    if (lower.startsWith(`<${name}`, lt)) {
      const nextCh = lower[lt + name.length + 1] ?? "";
      if (nextCh === ">") {
        depth += 1;
        pos = lt + name.length + 2;
        continue;
      }
      if (nextCh === "/") {
        const gt = lower.indexOf(">", lt);
        if (gt < 0)
          return -1;
        pos = gt + 1;
        continue;
      }
      if (/\s/.test(nextCh)) {
        const gt = lower.indexOf(">", lt);
        if (gt < 0)
          return -1;
        if (lower[gt - 1] === "/") {
          pos = gt + 1;
          continue;
        }
        depth += 1;
        pos = gt + 1;
        continue;
      }
    }
    pos = lt + 1;
  }
  return -1;
}
function parseSegments(src) {
  const segs = [];
  let pos = 0;
  let textStart = -1;
  const flushText = (upto) => {
    if (textStart >= 0 && upto > textStart) {
      segs.push({ kind: "text", raw: src.slice(textStart, upto), start: textStart, end: upto, prefix: 0, suffix: 0 });
    }
    textStart = -1;
  };
  while (pos < src.length) {
    const rest = src.slice(pos);
    const brM = /<br\s*\/?>/i.exec(rest);
    const lineRest = brM ? rest.slice(0, brM.index) : rest;
    let m;
    if (m = /^<br\s*\/?>/i.exec(rest)) {
      pushVoid("br", m[0]);
      continue;
    }
    if (m = /^<img\b[^>]*\/?>/i.exec(lineRest)) {
      pushVoid("void-img", m[0]);
      continue;
    }
    if (m = /^&nbsp;/i.exec(lineRest)) {
      pushVoid("void-entity", m[0]);
      continue;
    }
    if (m = /^!\[([^\]\n]*)\]\(([^)\s]+)\)/.exec(lineRest)) {
      pushVoid("void-img", m[0]);
      continue;
    }
    if (m = /^!\[\[([^\]\n]+)\]\]/.exec(lineRest)) {
      pushVoid("void-img", m[0]);
      continue;
    }
    if (m = /^#([^\s<#][^\s<]*)/.exec(lineRest)) {
      pushMd(m[0], 1, 0);
      continue;
    }
    if (m = /^\$\$([^$\n]+?)\$\$/.exec(lineRest)) {
      pushMd(m[0], 2, 2);
      continue;
    }
    if (m = /^\$(?!\s)([^$\n]*?\S)\$/.exec(lineRest)) {
      pushMd(m[0], 1, 1);
      continue;
    }
    if (m = /^\*\*\*(?=\S)([^\n]*?\S)\*\*\*/.exec(lineRest)) {
      pushMd(m[0], 3, 3);
      continue;
    }
    if ((m = /^___(?=\S)([^\n]*?\S)___/.exec(lineRest)) && wordOk(pos, m[0].length)) {
      pushMd(m[0], 3, 3);
      continue;
    }
    if (m = /^\*\*(?=\S)([^\n]*?\S)\*\*/.exec(lineRest)) {
      pushMd(m[0], 2, 2);
      continue;
    }
    if ((m = /^__(?!_)(?=\S)([^\n]*?\S)__(?!\w)/.exec(lineRest)) && wordOk(pos, m[0].length)) {
      pushMd(m[0], 2, 2);
      continue;
    }
    if (m = /^\*(?=\S)([^\n]*?\S)\*/.exec(lineRest)) {
      pushMd(m[0], 1, 1);
      continue;
    }
    if ((m = /^_(?=\S)([^\n]*?\S)_(?!\w)/.exec(lineRest)) && wordOk(pos, m[0].length)) {
      pushMd(m[0], 1, 1);
      continue;
    }
    if (m = /^==(?=\S)([^\n]*?\S)==/.exec(lineRest)) {
      pushMd(m[0], 2, 2);
      continue;
    }
    if (m = /^~~(?=\S)([^\n]*?\S)~~/.exec(lineRest)) {
      pushMd(m[0], 2, 2);
      continue;
    }
    if (m = /^`([^`\n]+)`/.exec(lineRest)) {
      pushMd(m[0], 1, 1);
      continue;
    }
    if (m = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(lineRest)) {
      pushMd(m[0], 1, 1);
      continue;
    }
    if (m = /^\[\[([^\]\n]+)\]\]/.exec(lineRest)) {
      pushMd(m[0], 2, 2);
      continue;
    }
    if ((m = /^<([a-zA-Z][a-zA-Z0-9]*)((?:\s[^<>]*)?)>/.exec(lineRest)) && HTML_PAIR_TAGS.has(m[1].toLowerCase())) {
      const tag = m[1];
      const rawLen = matchPairClose(lineRest, m[0].length, tag);
      if (rawLen > 0) {
        pushMd(lineRest.slice(0, rawLen), m[0].length, tag.length + 3);
        continue;
      }
    }
    if (textStart < 0)
      textStart = pos;
    const restStr = src.slice(pos + 1);
    const nextIdx = restStr.search(TRIGGER_RE);
    pos = nextIdx >= 0 ? pos + 1 + nextIdx : src.length;
  }
  flushText(src.length);
  return segs;
  function wordOk(start, len) {
    const before = start > 0 ? src[start - 1] : "";
    const after = src[start + len] ?? "";
    const isW = (ch) => /\w/.test(ch);
    return !isW(before) && !isW(after);
  }
  function pushVoid(kind, raw) {
    flushText(pos);
    segs.push({ kind, raw, start: pos, end: pos + raw.length, prefix: 0, suffix: 0 });
    pos += raw.length;
  }
  function pushMd(raw, prefix, suffix) {
    flushText(pos);
    segs.push({ kind: "md", raw, start: pos, end: pos + raw.length, prefix, suffix });
    pos += raw.length;
  }
}
var SEG_CLS = "vt-seg";
function isWysiwyg(td) {
  return td.dataset.vtWysiwyg === "1";
}
var COMP_END_GRACE_MS = 600;
var IME_PENDING_MS = 1200;
var TYPING_IDLE_MS = 800;
var MODIFIER_KEYS = /* @__PURE__ */ new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock"]);
function isImeKeyEvent(e) {
  if (e.isComposing === true)
    return true;
  if (e.key === "Process" || e.key === "Dead")
    return true;
  return (compatKeyCode(e) || 0) === 229;
}
function isComposingCell(td) {
  return tdStates.get(td)?.composing === true;
}
function isImeKeyPending(td, pendingMs = IME_PENDING_MS) {
  const st = tdStates.get(td);
  if (!st || !st.imePending || st.lastImeKeyAt == null)
    return false;
  if (Date.now() - st.lastImeKeyAt < pendingMs)
    return true;
  st.imePending = false;
  st.lastImeKeyAt = void 0;
  return false;
}
function isImeBusyCell(td) {
  return isComposingCell(td) || isImeKeyPending(td);
}
function isInCompositionGrace(td, graceMs = COMP_END_GRACE_MS) {
  const st = tdStates.get(td);
  if (!st)
    return false;
  if (st.composing)
    return true;
  if (isImeKeyPending(td))
    return true;
  return st.lastCompEndAt != null && Date.now() - st.lastCompEndAt < graceMs;
}
function enterWysiwyg(td, src, ctx) {
  td.dataset.vtWysiwyg = "1";
  td.textContent = "";
  for (const seg of parseSegments(src)) {
    td.appendChild(buildSegEl(seg, ctx));
  }
  const lastChild = td.lastChild;
  const lastIsBr = lastChild != null && lastChild.instanceOf(HTMLBRElement);
  const lastIsRenderSeg = lastChild != null && lastChild.instanceOf(HTMLElement) && lastChild.classList.contains(SEG_CLS) && lastChild.dataset.view === "render";
  if (lastIsBr || lastIsRenderSeg) {
    const tail = createSpan();
    tail.className = SEG_CLS;
    tail.dataset.kind = "text";
    tail.dataset.view = "src";
    tail.dataset.src = "";
    tail.dataset.s = String(src.length);
    tail.dataset.e = String(src.length);
    tail.dataset.prefix = "0";
    tail.dataset.suffix = "0";
    tail.textContent = lastIsBr ? "\u200B" : "\xA0";
    td.appendChild(tail);
  }
}
function isStrictComposingWithin(root) {
  for (const td of root.querySelectorAll("td")) {
    if (isComposingCell(td))
      return true;
  }
  return false;
}
function isComposingWithin(root) {
  for (const td of root.querySelectorAll("td")) {
    if (isInCompositionGrace(td))
      return true;
    const st = tdStates.get(td);
    if (st && st.compTimer != null)
      return true;
  }
  return false;
}
function isTypingActiveWithin(root, idleMs = TYPING_IDLE_MS) {
  const now = Date.now();
  for (const td of root.querySelectorAll("td")) {
    if (isInCompositionGrace(td))
      return true;
    const st = tdStates.get(td);
    if (!st)
      continue;
    if (st.compTimer != null)
      return true;
    if (st.lastTypingAt != null && now - st.lastTypingAt < idleMs)
      return true;
  }
  return false;
}
function getDeferDelayMs(root, minIdleMs) {
  const now = Date.now();
  let wait = minIdleMs;
  for (const td of root.querySelectorAll("td")) {
    const st = tdStates.get(td);
    if (!st)
      continue;
    if (st.composing || st.compTimer != null) {
      wait = Math.max(wait, IME_PENDING_MS);
      continue;
    }
    if (st.imePending && st.lastImeKeyAt != null) {
      wait = Math.max(wait, IME_PENDING_MS - (now - st.lastImeKeyAt));
    }
    if (st.lastCompEndAt != null) {
      wait = Math.max(wait, COMP_END_GRACE_MS - (now - st.lastCompEndAt));
    }
    if (st.lastTypingAt != null) {
      wait = Math.max(wait, TYPING_IDLE_MS - (now - st.lastTypingAt));
    }
  }
  return Math.max(minIdleMs, Math.ceil(wait));
}
function exitWysiwyg(td) {
  delete td.dataset.vtWysiwyg;
}
function buildSegEl(seg, ctx) {
  if (seg.kind === "br") {
    const br = createEl("br");
    br.dataset.vtBr = "1";
    return br;
  }
  const el = createSpan();
  el.className = SEG_CLS;
  el.dataset.kind = seg.kind;
  el.dataset.src = seg.raw;
  el.dataset.s = String(seg.start);
  el.dataset.e = String(seg.end);
  el.dataset.prefix = String(seg.prefix);
  el.dataset.suffix = String(seg.suffix);
  if (seg.kind === "text") {
    el.dataset.view = "src";
    el.textContent = seg.raw;
  } else {
    renderSegContent(el, seg, ctx);
  }
  return el;
}
function attachImgResize(seg) {
  const raw = seg.dataset.src ?? "";
  if (!/^!\[\[[^\]\n]+\]\]$/.test(raw))
    return;
  const img = seg.querySelector("img");
  if (!img)
    return;
  seg.classList.add("vt-img-seg");
  const grip = createDiv();
  grip.className = "vt-img-resize";
  grip.setAttribute("aria-hidden", "true");
  const svg = createSvg("svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = createSvg("path");
  path.setAttribute("d", "M17 5 L17 17 L5 17");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2.75");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  grip.appendChild(svg);
  seg.appendChild(grip);
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = img.getBoundingClientRect().width;
    const onMove = (ev) => {
      const w = Math.max(24, Math.round(startW + (ev.clientX - startX)));
      img.style.width = `${w}px`;
      syncImgSrcWidth(seg, w);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });
}
function syncImgSrcWidth(seg, w) {
  const raw = seg.dataset.src ?? "";
  let next;
  if (/\|\s*\d+\s*\]\]$/.test(raw))
    next = raw.replace(/\|(\s*)\d+(\s*\]\])$/, `|$1${w}$2`);
  else if (/\|[^\]]*\]\]$/.test(raw))
    next = raw.replace(/\]\]$/, `|${w}]]`);
  else
    next = raw.replace(/\]\]$/, ` | ${w}]]`);
  seg.dataset.src = next;
}
function renderSegContent(el, seg, ctx) {
  el.dataset.view = "render";
  el.dataset.src = seg.raw;
  switch (seg.kind) {
    case "void-entity":
      el.textContent = "\xA0";
      break;
    case "void-img":
      el.replaceChildren(...parseTrustedHtml(seg.raw).childNodes);
      ctx.renderPasses(el, ctx);
      if (ctx.imgResizeEnabled !== false)
        attachImgResize(el);
      break;
    default: {
      if (seg.kind === "md" && seg.raw.startsWith("#")) {
        const content = seg.raw.slice(1);
        const c = tagColor(content);
        const pill = el.createSpan({ cls: "vt-tag-pill", text: content });
        pill.style.backgroundColor = c.bg;
        pill.style.color = c.fg;
        break;
      }
      if (seg.kind === "md" && seg.raw.length >= 2 && seg.raw.startsWith("`") && seg.raw.endsWith("`")) {
        el.createEl("code", { cls: "vt-inline-code", text: seg.raw.slice(1, -1) });
        break;
      }
      el.replaceChildren(...parseTrustedHtml(seg.raw).childNodes);
      ctx.renderPasses(el, ctx);
    }
  }
}
function setSegSource(el, raw) {
  el.dataset.view = "src";
  el.dataset.src = raw;
  el.textContent = raw;
}
function projectSource(td) {
  let out = "";
  for (const child of Array.from(td.childNodes)) {
    if (!(child != null && child.instanceOf(HTMLElement)) || !child.classList.contains(SEG_CLS)) {
      out += looseNodeSource(child);
      continue;
    }
    if (child.dataset.view === "src")
      out += srcTextOf(child);
    else
      out += child.dataset.src ?? child.textContent ?? "";
  }
  return out;
}
function atTailAnchor(td, off) {
  const last = td.lastChild;
  if (!(last != null && last.instanceOf(HTMLElement)) || last.dataset.src !== "" || !last.classList.contains(SEG_CLS))
    return false;
  return parseInt(last.dataset.s ?? "-1", 10) === off;
}
function looseNodeSource(n) {
  if (n.nodeType === Node.TEXT_NODE)
    return n.textContent ?? "";
  if (n != null && n.instanceOf(HTMLBRElement))
    return "<br>";
  if (n != null && n.instanceOf(HTMLElement)) {
    const isBlock = /^(DIV|P|LI|UL|OL|H[1-6])$/i.test(n.tagName);
    const inner = Array.from(n.childNodes).map(looseNodeSource).join("");
    return isBlock ? "<br>" + inner : inner;
  }
  return n.textContent ?? "";
}
function srcTextOf(el) {
  const isAnchor = el.dataset.src === "";
  let out = "";
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === Node.TEXT_NODE)
      out += n.textContent ?? "";
    else if (n != null && n.instanceOf(HTMLBRElement))
      out += "<br>";
    else if (n != null && n.instanceOf(HTMLElement) && /^(DIV|P|LI|UL|OL|H[1-6])$/i.test(n.tagName)) {
      out += "<br>" + Array.from(n.childNodes).map(looseNodeSource).join("");
    } else
      out += n.textContent ?? "";
  }
  return isAnchor ? out.replace(/[\u200B\u00A0]/g, "") : out;
}
function segEls(td) {
  return Array.from(td.children).filter(
    (c) => c != null && c.instanceOf(HTMLElement) && c.classList.contains(SEG_CLS)
  );
}
function locateStart(td, range) {
  const node = range.startContainer;
  const offset = range.startOffset;
  if (node.nodeType === Node.TEXT_NODE) {
    const host2 = node.parentElement?.closest(`.${SEG_CLS}`);
    if (host2 != null && host2.instanceOf(HTMLElement) && td.contains(host2)) {
      const f = textOffsetWithin(host2, node, offset);
      return { el: host2, kind: host2.dataset.kind ?? "text", where: "inner", innerF: f };
    }
    return { el: null, kind: null, where: "inner", innerF: 0 };
  }
  if (node === td) {
    const childNodes = Array.from(td.childNodes);
    const next = childNodes[offset] != null && childNodes[offset].instanceOf(HTMLElement) && childNodes[offset].classList.contains(SEG_CLS) ? childNodes[offset] : null;
    const prev = offset > 0 && (childNodes[offset - 1] != null && childNodes[offset - 1].instanceOf(HTMLElement)) && childNodes[offset - 1].classList.contains(SEG_CLS) ? childNodes[offset - 1] : null;
    const isRenderable = (el) => el.dataset.view !== "src" && el.dataset.kind !== "text";
    if (next && isRenderable(next))
      return { el: next, kind: next.dataset.kind, where: "front", innerF: 0 };
    if (prev && isRenderable(prev))
      return { el: prev, kind: prev.dataset.kind, where: "back", innerF: 0 };
    if (next)
      return { el: next, kind: next.dataset.kind, where: "front", innerF: 0 };
    if (prev)
      return { el: prev, kind: prev.dataset.kind, where: "back", innerF: 0 };
    return { el: null, kind: null, where: "inner", innerF: 0 };
  }
  const host = (node != null && node.instanceOf(HTMLElement) ? node : node.parentElement)?.closest(`.${SEG_CLS}`);
  if (host != null && host.instanceOf(HTMLElement) && td.contains(host)) {
    const elChildren = Array.from(host.childNodes);
    const nextInSeg = elChildren[offset];
    const prevInSeg = offset > 0 ? elChildren[offset - 1] : null;
    if (isVoidRenderEl(nextInSeg))
      return { el: host, kind: host.dataset.kind, where: "front", innerF: 0 };
    if (isVoidRenderEl(prevInSeg))
      return { el: host, kind: host.dataset.kind, where: "back", innerF: 0 };
    if (host.dataset.view === "src") {
      const f2 = srcOffsetWithin(host, node, offset);
      return { el: host, kind: host.dataset.kind, where: "inner", innerF: f2 };
    }
    const f = textOffsetWithin(host, node, offset);
    return { el: host, kind: host.dataset.kind, where: "inner", innerF: f };
  }
  return { el: null, kind: null, where: "inner", innerF: 0 };
}
function isVoidRenderEl(n) {
  if (!(n != null && n.instanceOf(HTMLElement)))
    return false;
  if (n != null && n.instanceOf(HTMLBRElement))
    return true;
  if (n != null && n.instanceOf(HTMLImageElement))
    return true;
  return n.classList.contains(SEG_CLS) && n.dataset.view === "render" && (n.dataset.kind ?? "").startsWith("void");
}
function textOffsetWithin(el, target, offset) {
  if (target.nodeType === Node.TEXT_NODE) {
    let acc = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while (n = walker.nextNode()) {
      if (n === target)
        return acc + offset;
      acc += n.textContent?.length ?? 0;
    }
    return acc;
  }
  if (target !== el && !el.contains(target)) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let acc = 0;
    let n;
    while (n = walker.nextNode())
      acc += n.textContent?.length ?? 0;
    return acc;
  }
  try {
    const probe = document.createRange();
    probe.selectNodeContents(el);
    probe.setEnd(target, offset);
    return probe.toString().length;
  } catch {
    let acc = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while (n = walker.nextNode())
      acc += n.textContent?.length ?? 0;
    return acc;
  }
}
function skipTag(s, start) {
  let i = start + 1;
  let quote = "";
  while (i < s.length) {
    const ch = s[i];
    if (quote) {
      if (ch === quote)
        quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i + 1;
    }
    i += 1;
  }
  return s.length;
}
function entityEnd(s, start) {
  if (s[start] !== "&")
    return -1;
  const semi = s.indexOf(";", start);
  if (semi <= start + 1 || semi - start > 12)
    return -1;
  return semi + 1;
}
function renderOffToContentSourceOff(content, target, snapToText = false) {
  let render = 0;
  let i = 0;
  while (i < content.length) {
    if (snapToText && render >= target)
      return i;
    const ch = content[i];
    if (ch === "<") {
      i = skipTag(content, i);
      continue;
    }
    if (ch === "&") {
      const ee = entityEnd(content, i);
      if (ee > 0) {
        if (render >= target)
          return i;
        render += 1;
        i = ee;
        continue;
      }
    }
    if (render >= target)
      return i;
    render += 1;
    i += 1;
  }
  return content.length;
}
function contentSourceOffToRenderOff(content, src) {
  let render = 0;
  let i = 0;
  while (i < content.length && i < src) {
    const ch = content[i];
    if (ch === "<") {
      const next = skipTag(content, i);
      if (next > src)
        return render;
      i = next;
      continue;
    }
    if (ch === "&") {
      const ee = entityEnd(content, i);
      if (ee > 0) {
        if (ee > src)
          return render;
        render += 1;
        i = ee;
        continue;
      }
    }
    render += 1;
    i += 1;
  }
  return render;
}
function segContentSourceOffset(host, node, offset, snapToText = false) {
  const raw = host.dataset.src ?? "";
  const prefix = segPrefix(host);
  const suffix = segSuffix(host);
  const content = raw.slice(prefix, Math.max(prefix, raw.length - suffix));
  const target = textOffsetWithin(host, node, offset);
  if (raw.startsWith("`"))
    return prefix + Math.min(target, content.length);
  return prefix + renderOffToContentSourceOff(content, target, snapToText);
}
function renderSegDomPos(el, local) {
  const raw = el.dataset.src ?? "";
  const prefix = segPrefix(el);
  const content = raw.slice(prefix, Math.max(prefix, raw.length - segSuffix(el)));
  const contentOff = Math.max(0, Math.min(local - prefix, content.length));
  const renderOff = raw.startsWith("`") ? contentOff : contentSourceOffToRenderOff(content, contentOff);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let acc = 0;
  let last = null;
  let n;
  while (n = walker.nextNode()) {
    const t2 = n;
    const len = t2.length;
    if (acc + len >= renderOff)
      return { node: t2, offset: Math.max(0, Math.min(renderOff - acc, len)) };
    acc += len;
    last = t2;
  }
  return last ? { node: last, offset: last.length } : null;
}
function srcOffsetWithin(el, target, offset) {
  let acc = 0;
  for (const n of Array.from(el.childNodes)) {
    if (n === target) {
      if (n.nodeType === Node.TEXT_NODE)
        return acc + offset;
      if (n != null && n.instanceOf(HTMLBRElement))
        return acc + (offset > 0 ? 4 : 0);
      return acc + Math.min(offset, n.textContent?.length ?? 0);
    }
    if (n.nodeType === Node.TEXT_NODE)
      acc += n.textContent?.length ?? 0;
    else if (n != null && n.instanceOf(HTMLBRElement))
      acc += 4;
    else
      acc += n.textContent?.length ?? 0;
  }
  return acc;
}
function anchorSourceOffsetWithin(el, target, offset) {
  const stripPlaceholder = (s) => s.replace(/[\u200B\u00A0]/g, "");
  if (target === el) {
    let accSelf = 0;
    const kids = Array.from(el.childNodes);
    for (let i = 0; i < Math.min(offset, kids.length); i++) {
      const n = kids[i];
      if (n.nodeType === Node.TEXT_NODE)
        accSelf += stripPlaceholder(n.textContent ?? "").length;
      else if (n.instanceOf(HTMLBRElement))
        accSelf += 4;
      else
        accSelf += stripPlaceholder(looseNodeSource(n)).length;
    }
    return accSelf;
  }
  let acc = 0;
  for (const n of Array.from(el.childNodes)) {
    if (n === target) {
      if (n.nodeType === Node.TEXT_NODE) {
        return acc + stripPlaceholder((n.textContent ?? "").slice(0, offset)).length;
      }
      if (n.instanceOf(HTMLBRElement))
        return acc + (offset > 0 ? 4 : 0);
      const inner = Array.from(n.childNodes).slice(0, offset).map(looseNodeSource).join("");
      return acc + stripPlaceholder(inner).length;
    }
    if (n.nodeType === Node.TEXT_NODE)
      acc += stripPlaceholder(n.textContent ?? "").length;
    else if (n.instanceOf(HTMLBRElement))
      acc += 4;
    else
      acc += stripPlaceholder(looseNodeSource(n)).length;
  }
  return acc;
}
function resolveCompositionEndCaret(opts) {
  const best = opts.currentCaret ?? opts.lastCaret;
  const { startCaret, committed, fullSource } = opts;
  if (startCaret != null && committed.length > 0 && best <= startCaret && fullSource.slice(startCaret, startCaret + committed.length) === committed) {
    return startCaret + committed.length;
  }
  return best;
}
function looseOffsetAt(td, idx) {
  let acc = 0;
  const childNodes = Array.from(td.childNodes);
  for (let i = 0; i < childNodes.length; i++) {
    if (i === idx)
      break;
    const n = childNodes[i];
    if (n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS))
      acc = parseInt(n.dataset.e ?? "0", 10);
    else if (n != null && n.instanceOf(HTMLBRElement))
      acc += 4;
    else
      acc += n.textContent?.length ?? 0;
  }
  return acc;
}
function caretSourceOffset(td) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return null;
  const range = sel.getRangeAt(0);
  if (!range.collapsed || !td.contains(range.startContainer))
    return null;
  if (range.startContainer.nodeType === Node.TEXT_NODE && range.startContainer.parentElement === td) {
    const tn = range.startContainer;
    let acc0 = 0;
    for (const n of Array.from(td.childNodes)) {
      if (n === tn) {
        acc0 += range.startOffset;
        break;
      }
      if (n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS))
        acc0 = parseInt(n.dataset.e ?? "0", 10);
      else if (n != null && n.instanceOf(HTMLBRElement))
        acc0 += 4;
      else
        acc0 += n.textContent?.length ?? 0;
    }
    return acc0;
  }
  const loc = locateStart(td, range);
  if (!loc.el) {
    const childNodes = Array.from(td.childNodes);
    const idx = range.startOffset;
    let acc = 0;
    for (let i = 0; i < childNodes.length; i++) {
      const n = childNodes[i];
      if (i === idx)
        break;
      if (n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS))
        acc = parseInt(n.dataset.e ?? "0", 10);
      else if (n != null && n.instanceOf(HTMLBRElement))
        acc += 4;
      else
        acc += n.textContent?.length ?? 0;
    }
    return acc;
  }
  const s = parseInt(loc.el.dataset.s ?? "0", 10);
  if (loc.el.dataset.view === "src") {
    if (loc.el.dataset.src === "" && loc.el.classList.contains(SEG_CLS)) {
      const real = srcTextOf(loc.el);
      if (!real)
        return s;
      if (loc.where === "front")
        return s;
      if (loc.where === "back")
        return s + (range.startContainer === td ? real.length : loc.innerF);
      return s + anchorSourceOffsetWithin(loc.el, range.startContainer, range.startOffset);
    }
    if (loc.where === "front")
      return s;
    if (loc.where === "back")
      return s + (range.startContainer === td ? srcTextOf(loc.el).length : loc.innerF);
    return s + loc.innerF;
  }
  const raw = loc.el.dataset.src ?? "";
  if (loc.where === "back") {
    const idx = Array.from(td.childNodes).indexOf(loc.el) + 1;
    return looseOffsetAt(td, idx);
  }
  if (loc.where === "front")
    return s + segPrefix(loc.el);
  const prefix = segPrefix(loc.el);
  const contentLen = Math.max(0, raw.length - prefix - segSuffix(loc.el));
  if (raw.includes("<") && loc.where === "inner") {
    return s + segContentSourceOffset(loc.el, range.startContainer, range.startOffset);
  }
  return s + prefix + Math.min(loc.innerF, contentLen);
}
function segPrefix(el) {
  return parseInt(el.dataset.prefix ?? "0", 10) || 0;
}
function segSuffix(el) {
  return parseInt(el.dataset.suffix ?? "0", 10) || 0;
}
function totalLen(td) {
  const segs = segEls(td);
  return segs.length ? parseInt(segs[segs.length - 1].dataset.e ?? "0", 10) : 0;
}
function selectionSourceRange(td) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return null;
  const range = sel.getRangeAt(0);
  if (range.collapsed || !td.contains(range.startContainer) || !td.contains(range.endContainer))
    return null;
  const a = rangeOffset(td, range.startContainer, range.startOffset, true);
  const b = rangeOffset(td, range.endContainer, range.endOffset, true);
  if (a == null || b == null)
    return null;
  return { a: Math.min(a, b), b: Math.max(a, b) };
}
function rangeOffset(td, node, offset, snapToText = false) {
  const tmp = document.createRange();
  try {
    tmp.selectNodeContents(td);
  } catch {
    return null;
  }
  try {
    tmp.setEnd(node, offset);
    tmp.collapse(false);
  } catch {
    return null;
  }
  const host = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node != null && node.instanceOf(HTMLElement) ? node : node.parentElement)?.closest(`.${SEG_CLS}`);
  if (host != null && host.instanceOf(HTMLElement) && td.contains(host)) {
    const s = parseInt(host.dataset.s ?? "0", 10);
    if (host.dataset.view === "src")
      return s + srcOffsetWithin(host, node, offset);
    if (host.dataset.kind === "md" && (host.dataset.src ?? "").includes("<")) {
      return s + segContentSourceOffset(host, node, offset, snapToText);
    }
    const f = textOffsetWithin(host, node, offset);
    const raw = host.dataset.src ?? "";
    const prefix = segPrefix(host);
    const contentLen = Math.max(0, raw.length - prefix - segSuffix(host));
    return s + prefix + Math.min(f, contentLen);
  }
  if (node.nodeType === Node.TEXT_NODE && node.parentElement === td) {
    const idx = Array.from(td.childNodes).indexOf(node);
    if (idx >= 0)
      return looseOffsetAt(td, idx) + offset;
  }
  if (node != null && node.instanceOf(HTMLBRElement) && node.parentElement === td) {
    const childNodes = Array.from(td.childNodes);
    const idx = childNodes.indexOf(node);
    let nextSeg = null;
    for (let i = idx + 1; i < childNodes.length; i++) {
      const n = childNodes[i];
      if (n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS)) {
        nextSeg = n;
        break;
      }
    }
    if (offset >= 1)
      return nextSeg ? parseInt(nextSeg.dataset.s ?? "0", 10) : totalLen(td);
    return nextSeg ? Math.max(0, parseInt(nextSeg.dataset.s ?? "0", 10) - 4) : Math.max(0, totalLen(td) - 4);
  }
  if (node === td) {
    const childNodes = Array.from(td.childNodes);
    const next = childNodes[offset];
    if (next != null && next.instanceOf(HTMLElement) && next.classList.contains(SEG_CLS))
      return parseInt(next.dataset.s ?? "0", 10);
    const prev = offset > 0 ? childNodes[offset - 1] : null;
    if (prev != null && prev.instanceOf(HTMLElement) && prev.classList.contains(SEG_CLS))
      return parseInt(prev.dataset.e ?? "0", 10);
    return offset <= 0 ? 0 : totalLen(td);
  }
  return null;
}
function tailAnchorAfterRender(td) {
  const last = td.lastChild;
  if (!(last != null && last.instanceOf(HTMLElement)) || !last.classList.contains(SEG_CLS) || last.dataset.src !== "")
    return null;
  const prev = last.previousSibling;
  if (!(prev != null && prev.instanceOf(HTMLElement)) || !prev.classList.contains(SEG_CLS) || prev.dataset.view !== "render" || prev.dataset.kind === "text")
    return null;
  return { anchor: last, block: prev };
}
function swallowFakeSpaceAtBlockEnd(td, off) {
  const t2 = tailAnchorAfterRender(td);
  if (!t2 || parseInt(t2.anchor.dataset.s ?? "-1", 10) !== off)
    return;
  t2.anchor.textContent = "";
}
function normalizeTailAnchorCaret(td) {
  const t2 = tailAnchorAfterRender(td);
  if (!t2 || t2.anchor.textContent !== "\xA0")
    return false;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount)
    return false;
  const r = sel.getRangeAt(0);
  if (r.startContainer.nodeType !== Node.TEXT_NODE || r.startContainer.parentElement !== t2.anchor)
    return false;
  t2.anchor.textContent = "";
  placeCaretAtSourceOffset(td, parseInt(t2.anchor.dataset.s ?? "-1", 10));
  return true;
}
function placeCaretAtSourceOffset(td, off) {
  const segs = segEls(td);
  const sel = window.getSelection();
  if (!sel)
    return;
  if (!td.isConnected)
    return;
  swallowFakeSpaceAtBlockEnd(td, off);
  const range = document.createRange();
  if (!segs.length) {
    range.selectNodeContents(td);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    return;
  }
  {
    const nodes = Array.from(td.childNodes);
    let acc = 0;
    for (const n of nodes) {
      if (n != null && n.instanceOf(HTMLBRElement)) {
        const brS = acc;
        const brE = acc + 4;
        if (off <= brE) {
          try {
            if (off <= brS) {
              range.setStartBefore(n);
            } else {
              range.setStartAfter(n);
            }
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            return;
          } catch {
          }
        }
        acc = brE;
        continue;
      }
      if (n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS)) {
        const e2 = parseInt(n.dataset.e ?? "0", 10);
        const s2 = parseInt(n.dataset.s ?? "0", 10);
        if (off < s2 && off <= acc) {
          try {
            range.setStart(n);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            return;
          } catch {
          }
        }
        if (off > acc && off < e2)
          break;
        acc = Math.max(acc, e2);
        continue;
      }
      const len = n.textContent?.length ?? 0;
      if (off < acc + len) {
        try {
          range.setStart(n.firstChild ?? n, off - acc);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          return;
        } catch {
        }
      }
      acc += len;
    }
  }
  for (const el of segs) {
    const s = parseInt(el.dataset.s ?? "0", 10);
    const e = parseInt(el.dataset.e ?? "0", 10);
    if (off < s || off === s && false)
      continue;
    if (off <= e || el === segs[segs.length - 1]) {
      const local = Math.max(0, Math.min(off - s, e - s));
      if (el.dataset.view === "src") {
        const pos = srcDomPos(el, local);
        if (pos) {
          try {
            range.setStart(pos.node, pos.offset);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            return;
          } catch {
          }
        }
      }
      try {
        if (local > 0 && local < e - s && (el.dataset.src ?? "").includes("<")) {
          const pos = renderSegDomPos(el, local);
          if (pos) {
            range.setStart(pos.node, pos.offset);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
            return;
          }
        }
        if (local <= 0) {
          range.setStartBefore(el);
        } else {
          range.setStartAfter(el);
        }
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      } catch {
      }
    }
  }
  range.selectNodeContents(td);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}
function srcDomPos(el, local) {
  let acc = 0;
  for (const n of Array.from(el.childNodes)) {
    const len = n.nodeType === Node.TEXT_NODE ? n.textContent?.length ?? 0 : n != null && n.instanceOf(HTMLBRElement) ? 4 : n.textContent?.length ?? 0;
    if (acc + len >= local) {
      if (n.nodeType === Node.TEXT_NODE)
        return { node: n, offset: local - acc };
      return { node: n, offset: 0 };
    }
    acc += len;
  }
  const last = el.lastChild;
  return last ? { node: last, offset: last.textContent?.length ?? 0 } : null;
}
function setRangeAtSourceOffsets(td, a, b) {
  if (!td.isConnected)
    return;
  placeCaretAtSourceOffset(td, a);
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return;
  const anchor = sel.getRangeAt(0).cloneRange();
  const segs = segEls(td);
  const focusRange = document.createRange();
  placeCaretInto(focusRange, td, b);
  try {
    const r = document.createRange();
    r.setStart(anchor.startContainer, anchor.startOffset);
    const fr = document.createRange();
    placeCaretInto(fr, td, b);
    r.setEnd(fr.startContainer, fr.startOffset);
    sel.removeAllRanges();
    sel.addRange(r);
  } catch {
  }
}
function placeCaretInto(range, td, off) {
  const segs = segEls(td);
  if (!segs.length) {
    range.selectNodeContents(td);
    range.collapse(false);
    return;
  }
  for (const el of segs) {
    const s = parseInt(el.dataset.s ?? "0", 10);
    const e = parseInt(el.dataset.e ?? "0", 10);
    if (off <= e || el === segs[segs.length - 1]) {
      const local = Math.max(0, Math.min(off - s, e - s));
      if (el.dataset.view === "src") {
        const pos = srcDomPos(el, local);
        if (pos) {
          range.setStart(pos.node, pos.offset);
          range.collapse(true);
          return;
        }
      }
      if (el.dataset.view === "render" && local > 0 && local < e - s && (el.dataset.src ?? "").includes("<")) {
        const pos = renderSegDomPos(el, local);
        if (pos) {
          range.setStart(pos.node, pos.offset);
          range.collapse(true);
          return;
        }
      }
      if (local <= 0)
        range.setStartBefore(el);
      else
        range.setStartAfter(el);
      range.collapse(true);
      return;
    }
  }
  range.selectNodeContents(td);
  range.collapse(false);
}
var tdStates = /* @__PURE__ */ new WeakMap();
var selectionHookInstalled = false;
function activeWysiwygTd() {
  const ae = document.activeElement;
  if (!(ae != null && ae.instanceOf(HTMLElement)))
    return null;
  if (ae.tagName !== "TD" || !isWysiwyg(ae))
    return null;
  return ae;
}
function execCellCommand(td) {
  if (!isWysiwyg(td))
    return false;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return false;
  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer != null && range.startContainer.instanceOf(Element) ? range.startContainer : null;
  if (!startEl)
    return false;
  if (!td.contains(range.startContainer) || !td.contains(range.endContainer))
    return false;
  const st = tdStates.get(td);
  if (!st || st.editing)
    return false;
  const snap = st.undoStack.pop() ?? adoptStashedUndo(td, st);
  if (!snap)
    return true;
  st.undoing = true;
  try {
    const cur = projectSource(td);
    programEdit(td, st, 0, cur.length, snap.src);
    placeSuppressed(td, st, Math.max(0, Math.min(snap.caret, snap.src.length)));
  } finally {
    st.undoing = false;
  }
  return true;
}
function hashSource(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
var stashedUndo = null;
function stashUndoForRebuild(td, key, r, c) {
  const st = tdStates.get(td);
  if (!st || !st.undoStack.length)
    return;
  stashedUndo = { key, r, c, stack: st.undoStack.slice(), at: Date.now() };
}
function adoptStashedUndo(td, st) {
  const s = stashedUndo;
  if (!s)
    return void 0;
  if (Date.now() - s.at > 3e5) {
    stashedUndo = null;
    return void 0;
  }
  if (td.dataset.vtR !== String(s.r) || td.dataset.vtC !== String(s.c))
    return void 0;
  if (td.closest("table")?.dataset.vtSrcKey !== s.key)
    return void 0;
  st.undoStack.push(...s.stack);
  stashedUndo = null;
  return st.undoStack.pop();
}
function notifyInput(td, st) {
  if (st.composing)
    return;
  if (!isWysiwyg(td))
    return;
  st.ctx.onInput?.();
}
function attachWysiwyg(td, ctx) {
  if (tdStates.has(td))
    return;
  const st = { ctx, composing: false, suppress: false, editing: false, lastSrcSeg: null, lastCaret: 0, lastLoc: null, undoStack: [], queuedCaret: 0, hugged: /* @__PURE__ */ new Set() };
  tdStates.set(td, st);
  td.addEventListener("keydown", (e) => {
    if (!isWysiwyg(td))
      return;
    const now = Date.now();
    const imeEvt = isImeKeyEvent(e);
    if (imeEvt) {
      st.imePending = true;
      st.lastImeKeyAt = now;
      st.lastTypingAt = now;
      return;
    }
    if (MODIFIER_KEYS.has(e.key))
      return;
    st.imePending = false;
    st.lastImeKeyAt = void 0;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey || e.key === "Backspace" || e.key === "Delete" || e.key === "Enter") {
      st.lastTypingAt = now;
    }
  }, true);
  const armCompTimer = () => {
    if (st.compTimer)
      window.clearTimeout(st.compTimer);
    st.compTimer = window.setTimeout(() => {
      st.composing = false;
      st.compTimer = null;
    }, 3e3);
  };
  td.addEventListener("compositionstart", () => {
    st.composing = true;
    st.lastTypingAt = Date.now();
    st.compStartCaret = caretSourceOffset(td) ?? st.lastCaret;
    armCompTimer();
  });
  td.addEventListener("compositionupdate", () => {
    st.composing = true;
    st.lastTypingAt = Date.now();
    armCompTimer();
  });
  td.addEventListener("compositionend", (e) => {
    const now = Date.now();
    const compStartCaret = st.compStartCaret;
    st.compStartCaret = void 0;
    st.composing = false;
    st.imePending = false;
    st.lastImeKeyAt = void 0;
    st.lastCompEndAt = now;
    st.lastTypingAt = now;
    if (st.compTimer) {
      window.clearTimeout(st.compTimer);
      st.compTimer = null;
    }
    const committed = e.data ?? "";
    if (committed === "\uFF1A") {
      const fixColonCaret = () => {
        if (!isWysiwyg(td) || st.composing || isImeKeyPending(td))
          return;
        if (document.activeElement !== td)
          return;
        const off = caretSourceOffset(td);
        if (off == null)
          return;
        const src = projectSource(td);
        if (src[off] === ":") {
          placeSuppressed(td, st, off + 1);
        }
      };
      window.setTimeout(fixColonCaret, 60);
      window.setTimeout(fixColonCaret, 300);
      window.setTimeout(fixColonCaret, 800);
    }
    const inPlace = trySyncPlainTextInPlace(td, committed);
    const offNow = caretSourceOffset(td);
    const resolvedCaret = resolveCompositionEndCaret({
      startCaret: compStartCaret,
      currentCaret: offNow,
      lastCaret: st.lastCaret,
      committed,
      fullSource: projectSource(td)
    });
    st.lastCaret = resolvedCaret;
    if (inPlace) {
      if (offNow != null && resolvedCaret > offNow) {
        placeSuppressed(td, st, resolvedCaret);
      }
    } else {
      scheduleRebuild(td, st, false);
    }
    notifyInput(td, st);
  });
  const healStuckComposing = (ie) => {
    if (!st.composing)
      return false;
    if (ie.isComposing === true)
      return false;
    const it = ie.inputType ?? "";
    if (!it || /composition/i.test(it))
      return false;
    if (!EXPLICIT_NON_COMPOSITION_INPUT_TYPES.has(it))
      return false;
    st.composing = false;
    if (st.compTimer) {
      window.clearTimeout(st.compTimer);
      st.compTimer = null;
    }
    scheduleRebuild(td, st);
    return true;
  };
  td.addEventListener("keydown", (e) => {
    if (!isWysiwyg(td) || st.editing)
      return;
    if (!td.isConnected && detachedKeySink.push(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!st.undoing && (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "Enter")) {
      const srcU = projectSource(td);
      const top = st.undoStack[st.undoStack.length - 1];
      if (!top || top.src !== srcU) {
        st.undoStack.push({ src: srcU, caret: st.lastCaret });
        if (st.undoStack.length > 50)
          st.undoStack.shift();
      }
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      const off = caretSourceOffset(td) ?? st.lastCaret;
      const srcK = projectSource(td);
      st.delHasText = segHasText(srcK, off);
      st.delHadBlankOnly = segIsBlankOnly(srcK, off);
      if (e.key === "Backspace" && off === 1 && srcK[0] === "`" && srcK.indexOf("`", 1) === -1) {
        const inner = srcK.slice(1);
        if (inner[0] !== "!" && inner.length > 1) {
          let x = 0;
          const mMd = /^([`*_~=$·]{1,4})(.+)\1$/.exec(inner);
          if (mMd)
            x = mMd[1].length;
          else {
            const mTag = /^<([a-zA-Z][a-zA-Z0-9]*)>(.+)<\/\1\s*>$/.exec(inner);
            if (mTag && HTML_PAIR_TAGS.has(mTag[1].toLowerCase()))
              x = mTag[1].length + 2;
          }
          if (x > 0)
            st.unwrapShift = x + 1;
        }
      }
    }
  });
  td.addEventListener("beforeinput", (e) => {
    if (!isWysiwyg(td))
      return;
    const ie = e;
    st.lastTypingAt = Date.now();
    if (!st.composing && (ie.isComposing === true || ie.inputType === "insertCompositionText")) {
      st.composing = true;
      if (st.compStartCaret == null)
        st.compStartCaret = caretSourceOffset(td) ?? st.lastCaret;
      armCompTimer();
      return;
    }
    if (st.composing) {
      healStuckComposing(ie);
      if (st.composing)
        return;
    }
    if (ie.inputType === "insertParagraph") {
      const sel0 = window.getSelection();
      if (sel0 && sel0.rangeCount) {
        const loc0 = locateStart(td, sel0.getRangeAt(0));
        if (loc0.el && loc0.el.dataset.view === "render" && loc0.where === "back") {
          e.preventDefault();
          programEdit(td, st, parseInt(loc0.el.dataset.e ?? "0", 10), parseInt(loc0.el.dataset.e ?? "0", 10), "<br>");
          return;
        }
        const r0 = sel0.getRangeAt(0);
        if (r0.collapsed && r0.startContainer.nodeType === Node.TEXT_NODE && r0.startContainer.textContent === "\u200B") {
          const hostP = r0.startContainer.parentElement;
          if (hostP != null && hostP.instanceOf(HTMLElement) && td.contains(hostP) && hostP.classList.contains(SEG_CLS) && hostP.dataset.src === "" && hostP === td.lastChild) {
            const offP = caretSourceOffset(td);
            if (offP != null) {
              e.preventDefault();
              programEdit(td, st, offP, offP, "<br>");
              return;
            }
          }
        }
      }
    }
    if (ie.inputType === "deleteContentBackward") {
      const selB = window.getSelection();
      if (selB && selB.rangeCount) {
        const rB = selB.getRangeAt(0);
        if (rB.startContainer.nodeType === Node.TEXT_NODE && rB.collapsed) {
          const hostB = rB.startContainer.parentElement;
          if (hostB != null && hostB.instanceOf(HTMLElement) && td.contains(hostB) && hostB.classList.contains(SEG_CLS) && hostB.dataset.src === "" && hostB === td.lastChild && hostB.previousSibling != null && hostB.previousSibling.instanceOf(HTMLBRElement)) {
            const sB = parseInt(hostB.dataset.s ?? "-1", 10);
            if (sB >= 4) {
              e.preventDefault();
              programEdit(td, st, sB - 4, sB, "");
              return;
            }
          }
        }
      }
    }
    if (ie.inputType === "insertText" && ie.data) {
      const offTail = caretSourceOffset(td);
      if (offTail != null && atTailAnchor(td, offTail)) {
        e.preventDefault();
        programEdit(td, st, offTail, offTail, ie.data.replace(/\r?\n/g, "<br>"));
        return;
      }
      if (ie.data.includes("\n")) {
        e.preventDefault();
        const offNL = caretSourceOffset(td) ?? st.lastCaret;
        if (offNL >= 0)
          programEdit(td, st, offNL, offNL, ie.data.replace(/\r?\n/g, "<br>"));
        return;
      }
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range0 = sel.getRangeAt(0);
        const loc = locateStart(td, range0);
        if (st.ctx.noColorFontWrapper && loc.el && isNoWrapSegEl(loc.el) && loc.where === "inner") {
          e.preventDefault();
          const s = parseInt(loc.el.dataset.s ?? "0", 10);
          const eS = parseInt(loc.el.dataset.e ?? "0", 10);
          const contentLen = eS - s - segPrefix(loc.el) - segSuffix(loc.el);
          if (loc.innerF >= contentLen && /^\s$/.test(ie.data)) {
            programEdit(td, st, eS, eS, ie.data);
          } else {
            const inner = segContentSourceOffset(loc.el, range0.startContainer, range0.startOffset);
            const off = s + Math.min(inner, eS - parseInt(loc.el.dataset.suffix ?? "0", 10));
            programEdit(td, st, off, off, ie.data);
          }
          return;
        }
        if (loc.el && loc.el.dataset.view === "render" && loc.kind !== "text") {
          e.preventDefault();
          const s = parseInt(loc.el.dataset.s ?? "0", 10);
          let off;
          if (loc.where === "front" || loc.where === "back") {
            const idx = range0.startContainer === td ? range0.startOffset : Array.from(td.childNodes).indexOf(loc.el) + 1;
            off = looseOffsetAt(td, idx);
          } else {
            const ee = parseInt(loc.el.dataset.e ?? "0", 10);
            const pl = segPrefix(loc.el);
            off = s + pl + Math.min(loc.innerF, Math.max(0, ee - s - pl - segSuffix(loc.el)));
          }
          programEdit(td, st, off, off, ie.data);
        }
      }
    } else if (ie.inputType === "insertFromDrop") {
      e.preventDefault();
      const text = ie.dataTransfer?.getData("text/plain") ?? "";
      if (text)
        programEdit(td, st, null, null, text);
    } else if (ie.inputType === "deleteContentBackward" || ie.inputType === "deleteContentForward") {
      if (window.getSelection()?.rangeCount) {
        const locD = locateStart(td, window.getSelection().getRangeAt(0));
        if (st.ctx.noColorFontWrapper && locD.el && isNoWrapSegEl(locD.el)) {
          const sD = parseInt(locD.el.dataset.s ?? "0", 10);
          const eD = parseInt(locD.el.dataset.e ?? "0", 10);
          const plD = segPrefix(locD.el);
          const slD = segSuffix(locD.el);
          const contentLen = eD - sD - plD - slD;
          const rangeD = window.getSelection().getRangeAt(0);
          if (!rangeD.collapsed && locD.where === "inner") {
            const rr = selectionSourceRange(td);
            const from = rr ? Math.max(rr.a, sD + plD) : sD + plD;
            const to = rr ? Math.min(rr.b, eD - slD) : eD - slD;
            if (from < to) {
              e.preventDefault();
              programEdit(td, st, from, to, "");
              return;
            }
          }
          if (locD.where === "inner") {
            e.preventDefault();
            const inner = segContentSourceOffset(locD.el, rangeD.startContainer, rangeD.startOffset);
            const innerOff = sD + Math.min(inner, eD - slD);
            if (ie.inputType === "deleteContentBackward") {
              if (locD.innerF <= 1 && contentLen > 0) {
                programEdit(td, st, sD, eD, "");
              } else {
                programEdit(td, st, Math.max(sD + plD, innerOff - 1), innerOff, "");
              }
            } else {
              if (locD.innerF >= contentLen - 1 && contentLen > 0) {
                programEdit(td, st, sD, eD, "");
              } else {
                programEdit(td, st, innerOff, Math.min(eD - slD, innerOff + 1), "");
              }
            }
            return;
          }
          if (locD.where === "front" && ie.inputType === "deleteContentBackward" && sD > 0) {
            e.preventDefault();
            programEdit(td, st, sD - 1, sD, "");
            return;
          }
        }
        if (locD.el && locD.el.dataset.view === "render" && locD.kind !== "text") {
          const sD = parseInt(locD.el.dataset.s ?? "0", 10);
          const eD = parseInt(locD.el.dataset.e ?? "0", 10);
          if (ie.inputType === "deleteContentBackward" && locD.where === "back" && eD > sD) {
            e.preventDefault();
            programEdit(td, st, eD - 1, eD, "");
            return;
          }
          if (ie.inputType === "deleteContentForward" && locD.where === "front" && eD > sD) {
            e.preventDefault();
            programEdit(td, st, sD, sD + 1, "");
            return;
          }
        }
      }
    }
  });
  td.addEventListener("input", (e) => {
    if (!isWysiwyg(td))
      return;
    const ie = e;
    st.lastTypingAt = Date.now();
    if (!st.composing && (ie.isComposing === true || ie.inputType === "insertCompositionText")) {
      st.composing = true;
      if (st.compStartCaret == null)
        st.compStartCaret = st.lastCaret;
      armCompTimer();
      if ((ie.inputType ?? "").startsWith("delete"))
        pendingCollapse = "del";
      const offNow = caretSourceOffset(td);
      if (offNow != null)
        st.lastCaret = offNow;
      return;
    }
    if (st.composing) {
      healStuckComposing(ie);
      if (st.composing) {
        if ((ie.inputType ?? "").startsWith("delete"))
          pendingCollapse = "del";
        const offNow = caretSourceOffset(td);
        if (offNow != null)
          st.lastCaret = offNow;
        return;
      }
    }
    if (ie.inputType === "insertText" && ie.data) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const r = sel.getRangeAt(0);
        const hostEl = r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer.parentElement : r.startContainer;
        const hostSeg = hostEl?.closest?.(`.${SEG_CLS}`);
        if (hostSeg && hostSeg.dataset.view === "render" && hostSeg.dataset.kind !== "text" && td.contains(hostSeg)) {
          const len = ie.data.length;
          if (r.startContainer.nodeType === Node.TEXT_NODE && r.startOffset >= len) {
            const del = document.createRange();
            del.setStart(r.startContainer, r.startOffset - len);
            del.setEnd(r.startContainer, r.startOffset);
            del.deleteContents();
          } else if (r.startContainer.nodeType === Node.TEXT_NODE) {
            const t2 = r.startContainer;
            t2.textContent = (t2.textContent?.slice(0, r.startOffset) ?? "") + (t2.textContent?.slice(r.startOffset + len) ?? "");
          } else {
            renderSegContent(hostSeg, {
              kind: hostSeg.dataset.kind,
              raw: hostSeg.dataset.src ?? "",
              start: parseInt(hostSeg.dataset.s ?? "0", 10),
              end: parseInt(hostSeg.dataset.e ?? "0", 10),
              prefix: segPrefix(hostSeg),
              suffix: segSuffix(hostSeg)
            }, st.ctx);
          }
          const s2 = parseInt(hostSeg.dataset.s ?? "0", 10);
          const ee = parseInt(hostSeg.dataset.e ?? "0", 10);
          const pre = st.lastLoc && st.lastLoc.el === hostSeg ? st.lastLoc.where : "inner";
          let off2;
          if (pre === "front" || pre === "back") {
            const idx = r.startContainer === td ? r.startOffset : Array.from(td.childNodes).indexOf(hostSeg) + 1;
            off2 = looseOffsetAt(td, idx);
          } else {
            const pl = segPrefix(hostSeg);
            const innerF = st.lastLoc && st.lastLoc.el === hostSeg ? st.lastLoc.innerF : 0;
            off2 = s2 + pl + Math.min(innerF, Math.max(0, ee - s2 - pl - segSuffix(hostSeg)));
          }
          programEdit(td, st, off2, off2, ie.data);
          return;
        }
      }
      if (ie.data.includes("\n")) {
        scheduleRebuild(td, st);
        return;
      }
      if (SYNTAX_INPUT_RE.test(ie.data)) {
        notifyInput(td, st);
        scheduleRebuild(td, st);
        return;
      }
      const off = caretSourceOffset(td);
      if (off == null) {
        if (!trySyncPlainTextInPlace(td, ie.data))
          scheduleRebuild(td, st);
        notifyInput(td, st);
        return;
      }
      const seg = segAtOffset(td, off);
      if (!seg) {
        if (!trySyncPlainTextInPlace(td, ie.data))
          scheduleRebuild(td, st);
        notifyInput(td, st);
        return;
      }
      const s = parseInt(seg.dataset.s ?? "0", 10);
      const e2 = parseInt(seg.dataset.e ?? "0", 10);
      if (off <= s || off >= e2) {
        if (!trySyncPlainTextInPlace(td, ie.data))
          scheduleRebuild(td, st);
      }
      notifyInput(td, st);
      return;
    }
    if (ie.inputType === "historyUndo" || ie.inputType === "historyRedo") {
      scheduleRebuild(td, st);
      return;
    }
    if (ie.inputType === "deleteContentBackward" || ie.inputType === "deleteContentForward" || ie.inputType === "deleteByCut") {
      if (ie.inputType === "deleteContentBackward") {
        const offBk = caretSourceOffset(td);
        if (offBk != null && offBk >= 4 && atTailAnchor(td, offBk)) {
          e.preventDefault();
          programEdit(td, st, offBk - 4, offBk, "");
          return;
        }
      }
      if (st.delHasText || st.delHadBlankOnly || ie.inputType === "deleteByCut" || ie.inputType === "deleteByDrag") {
        pendingCollapse = "del";
        st.delHasText = false;
        st.delHadBlankOnly = false;
      }
      if (ie.inputType === "deleteContentBackward") {
        const selBk = window.getSelection();
        if (selBk && selBk.rangeCount) {
          const locBk = locateStart(td, selBk.getRangeAt(0));
          if (locBk.el && locBk.el.dataset.view === "render" && locBk.where === "inner" && locBk.innerF > 0 && locBk.innerF >= (locBk.el.textContent ?? "").replace(/\n/g, "").length) {
            scheduleRebuild(td, st, false, parseInt(locBk.el.dataset.e ?? "0", 10));
            return;
          }
        }
      }
      scheduleRebuild(td, st);
      return;
    }
    if (ie.inputType === "insertParagraph" || ie.inputType === "insertLineBreak") {
      const off = st.lastCaret;
      {
        const sel0 = window.getSelection();
        if (sel0 && sel0.rangeCount) {
          const loc0 = locateStart(td, sel0.getRangeAt(0));
          if (loc0.el && loc0.el.dataset.view === "render") {
            const len = (loc0.el.textContent ?? "").replace(/\n/g, "").length;
            const edgeEnd = loc0.where === "back" || loc0.where === "inner" && loc0.innerF > 0 && loc0.innerF >= len;
            const edgeStart = loc0.where === "front" || loc0.where === "inner" && loc0.innerF <= 0;
            if (edgeEnd || edgeStart) {
              const sAt = parseInt(loc0.el.dataset.s ?? "0", 10);
              const eAt = parseInt(loc0.el.dataset.e ?? "0", 10);
              const at = edgeEnd ? eAt : sAt;
              e.preventDefault();
              programEdit(td, st, at, at, "<br>");
              return;
            }
          }
        }
      }
      {
        const lastN = td.lastChild;
        if (lastN != null && lastN.instanceOf(HTMLElement) && lastN.classList.contains(SEG_CLS) && lastN.dataset.view === "src" && lastN.dataset.src === "") {
          const prevN = lastN.previousSibling;
          if (prevN != null && prevN.instanceOf(HTMLElement) && prevN.classList.contains(SEG_CLS) && prevN.dataset.view === "render") {
            const eAt = parseInt(prevN.dataset.e ?? "0", 10);
            e.preventDefault();
            programEdit(td, st, eAt, eAt, "<br>");
            return;
          }
        }
      }
      const tbl = td.closest("table");
      const isHS = !!(tbl && tbl.classList.contains("vt-mode-hs"));
      if (isHS && !(off >= 0 && atTailAnchor(td, off)))
        pendingCollapse = "enter";
      scheduleRebuild(td, st, false, off >= 0 ? off + 4 : void 0);
      return;
    }
  });
  td.addEventListener("copy", (e) => handleCopyCut(td, st, e, "copy"));
  td.addEventListener("cut", (e) => handleCopyCut(td, st, e, "cut"));
  td.addEventListener("paste", (e) => {
    if (!isWysiwyg(td) || st.composing)
      return;
    e.preventDefault();
    const cd = e.clipboardData;
    const text = cd?.getData("text/plain") ?? "";
    const mdRows = ctx.onMdGridPaste ? parseMarkdownTable(text) : null;
    if (mdRows) {
      const r0 = parseInt(td.dataset.vtR ?? "-1", 10);
      const c0 = parseInt(td.dataset.vtC ?? "-1", 10);
      if (r0 >= 0 && c0 >= 0) {
        ctx.onMdGridPaste(r0, c0, mdRows);
        return;
      }
    }
    const vtSrc = cd?.getData(VTABLE_SRC_MIME) ?? "";
    const htmlPiece = htmlToSourcePiece(cd?.getData("text/html") ?? "");
    const distorted = /<(img|input|a)[\s>]/i.test(htmlPiece);
    const piece = distorted ? vtSrc || htmlPiece : htmlPiece || vtSrc;
    if (piece) {
      programEdit(td, st, null, null, piece);
      return;
    }
    if (text)
      programEdit(td, st, null, null, text);
  }, true);
  if (!selectionHookInstalled) {
    selectionHookInstalled = true;
    document.addEventListener("selectionchange", () => {
      const active = document.activeElement;
      if (!active || !active.matches?.("td"))
        return;
      const s = tdStates.get(active);
      if (s)
        onSelectionChange(active, s);
    });
  }
}
function segAtOffset(td, off) {
  const segs = segEls(td);
  for (const el of segs) {
    const s = parseInt(el.dataset.s ?? "0", 10);
    const e = parseInt(el.dataset.e ?? "0", 10);
    if (off >= s && off <= e)
      return el;
  }
  return null;
}
function onSelectionChange(td, st) {
  if (!isWysiwyg(td) || st.composing || st.suppress)
    return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return;
  const range = sel.getRangeAt(0);
  if (!td.contains(range.startContainer) || !td.contains(range.endContainer))
    return;
  const off = caretSourceOffset(td);
  if (off != null)
    st.lastCaret = off;
  if (isImeKeyPending(td))
    return;
  if (st.editing)
    return;
  if (range.collapsed && normalizeTailAnchorCaret(td))
    return;
  {
    const t2 = tailAnchorAfterRender(td);
    if (t2 && t2.anchor.textContent === "" && off != null && off !== parseInt(t2.anchor.dataset.s ?? "-1", 10)) {
      t2.anchor.textContent = "\xA0";
    }
  }
  if (!range.collapsed) {
    st.lastLoc = { el: (range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer)?.closest(`.${SEG_CLS}`) ?? null, where: "inner", innerF: 0 };
    revealSegmentsInRange(td, st, range);
    return;
  }
  const loc = locateStart(td, range);
  const cur = loc.el;
  const adj = caretNeighborSegs(td, range);
  if (expireHugged(td, st, adj, off)) {
    return;
  }
  if (st.lastSrcSeg && st.lastSrcSeg.isConnected && st.lastSrcSeg.dataset.view === "src") {
    if (st.lastSrcSeg !== cur && !adj.includes(st.lastSrcSeg)) {
      st.lastSrcSeg = null;
      rebuild(td, st, off ?? st.lastCaret);
      const sel2 = window.getSelection();
      if (sel2 && sel2.rangeCount)
        hugReveal(td, st, caretNeighborSegs(td, sel2.getRangeAt(0)));
      return;
    }
    if (st.lastSrcSeg === cur) {
      hugReveal(td, st, adj);
      return;
    }
  }
  if (!cur) {
    hugReveal(td, st, adj);
    return;
  }
  st.lastSrcSeg = cur.dataset.view === "src" ? cur : null;
  if (shouldReveal(loc, st.ctx)) {
    revealSeg(td, st, cur, loc);
  } else {
    hugReveal(td, st, adj);
  }
  st.lastLoc = cur ? { el: cur, where: loc.where, innerF: loc.innerF } : null;
}
function shouldReveal(loc, ctx) {
  if (!loc.el || loc.kind === "text")
    return false;
  if (ctx?.noColorFontWrapper && isNoWrapSegEl(loc.el))
    return false;
  if (loc.el.dataset.view === "src")
    return false;
  if (loc.kind === "void-img" || loc.kind === "void-entity")
    return true;
  return loc.where === "inner";
}
function caretNeighborSegs(td, range) {
  if (!range.collapsed)
    return [];
  const node = range.startContainer;
  const off = range.startOffset;
  const res = [];
  const isSegEl = (n) => n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS);
  const push = (n) => {
    if (isSegEl(n) && !res.includes(n))
      res.push(n);
  };
  if (node === td) {
    const kids = td.childNodes;
    push(off > 0 ? kids[off - 1] : null);
    push(kids[off] ?? null);
    return res;
  }
  const host = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node != null && node.instanceOf(HTMLElement) ? node : node.parentElement)?.closest(`.${SEG_CLS}`) ?? null;
  if (host && (host != null && host.instanceOf(HTMLElement)) && td.contains(host)) {
    const atStart = off <= 0;
    const atEnd = node.nodeType === Node.TEXT_NODE ? off >= (node.textContent?.length ?? 0) : off >= host.childNodes.length;
    if (atStart)
      push(host.previousSibling);
    if (atEnd)
      push(host.nextSibling);
    return res;
  }
  if (node.nodeType === Node.TEXT_NODE && node.parentElement === td) {
    if (off <= 0)
      push(node.previousSibling);
    if (off >= (node.textContent?.length ?? 0))
      push(node.nextSibling);
  }
  return res;
}
function hugReveal(td, st, segs) {
  for (const el of segs) {
    if (el.dataset.view === "render" && el.dataset.kind !== "text" && !(st.ctx.noColorFontWrapper && isNoWrapSegEl(el))) {
      setSegSource(el, el.dataset.src ?? "");
      st.hugged.add(el);
    }
  }
}
function expireHugged(td, st, adj, off) {
  if (!st.hugged.size)
    return false;
  let expired = false;
  for (const el of st.hugged) {
    if (!el.isConnected)
      continue;
    if (adj.includes(el))
      continue;
    if (el === st.lastSrcSeg)
      continue;
    if (el.dataset.view === "src")
      expired = true;
  }
  if (!expired)
    return false;
  st.hugged.clear();
  rebuild(td, st, off ?? st.lastCaret);
  return true;
}
function revealSeg(td, st, el, loc) {
  const raw = el.dataset.src ?? "";
  const s = parseInt(el.dataset.s ?? "0", 10);
  const e = parseInt(el.dataset.e ?? "0", 10);
  let target;
  if (loc.where === "front")
    target = s + segPrefix(el);
  else if (loc.where === "back")
    target = e - segSuffix(el);
  else {
    const prefix = segPrefix(el);
    const contentLen = Math.max(0, raw.length - prefix - segSuffix(el));
    const inner = raw.includes("<") && !raw.startsWith("`") ? renderOffToContentSourceOff(raw.slice(prefix, Math.max(prefix, raw.length - segSuffix(el))), loc.innerF) : loc.innerF;
    if (loc.innerF <= 0)
      target = s + prefix;
    else if (loc.innerF >= contentLen)
      target = e;
    else
      target = s + prefix + inner;
  }
  setSegSource(el, raw);
  st.lastSrcSeg = el;
  placeSuppressed(td, st, target);
}
function revealSegmentsInRange(td, st, range) {
  const a = rangeOffset(td, range.startContainer, range.startOffset);
  const b = rangeOffset(td, range.endContainer, range.endOffset);
  if (a == null || b == null)
    return;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  let touched = false;
  for (const el of segEls(td)) {
    const s = parseInt(el.dataset.s ?? "0", 10);
    const e = parseInt(el.dataset.e ?? "0", 10);
    if (e <= lo || s >= hi)
      continue;
    const kind = el.dataset.kind;
    if (el.dataset.view !== "src" && kind !== "text" && !(st.ctx.noColorFontWrapper && isNoWrapSegEl(el))) {
      setSegSource(el, el.dataset.src ?? "");
      touched = true;
    }
  }
  if (touched) {
    st.suppress = true;
    setRangeAtSourceOffsets(td, lo, hi);
    window.setTimeout(() => {
      st.suppress = false;
    }, 0);
  }
}
function placeSuppressed(td, st, off) {
  st.suppress = true;
  placeCaretAtSourceOffset(td, off);
  st.lastCaret = off;
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    const loc = locateStart(td, sel.getRangeAt(0));
    st.lastLoc = loc.el ? { el: loc.el, where: loc.where, innerF: loc.innerF } : null;
  }
  window.setTimeout(() => {
    st.suppress = false;
  }, 0);
}
function resyncCellFromSource(td, src) {
  const st = tdStates.get(td);
  if (!st)
    return;
  enterWysiwyg(td, src, st.ctx);
  placeCaretAtSourceOffset(td, src.length);
}
function arrowIntoSegTail(left, extend) {
  if (!left)
    return false;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return false;
  if (extend ? sel.isCollapsed : !sel.isCollapsed)
    return false;
  const fNode = sel.focusNode;
  if (!fNode)
    return false;
  const fEl = fNode.nodeType === 1 ? fNode : fNode.parentElement;
  if (!fEl)
    return false;
  const td = fEl.closest("td");
  if (!td)
    return false;
  const st = tdStates.get(td);
  if (!st || st.composing || st.suppress)
    return false;
  let prevSeg = null;
  const inSeg = fEl.closest(`.${SEG_CLS}`);
  if (inSeg instanceof HTMLElement) {
    if ((inSeg.dataset.src ?? "") !== "")
      return false;
    prevSeg = inSeg.previousElementSibling;
  } else if (fNode === td) {
    let n = sel.focusOffset > 0 ? td.childNodes[sel.focusOffset - 1] : null;
    while (n && !(n.nodeType === 1 && n.classList.contains(SEG_CLS)))
      n = n.previousSibling;
    prevSeg = n;
  } else if (fNode.nodeType === 3 && fNode.parentElement === td) {
    let n = sel.focusOffset === 0 ? fNode.previousSibling : null;
    while (n && !(n.nodeType === 1 && n.classList.contains(SEG_CLS)))
      n = n.previousSibling;
    prevSeg = n;
  } else {
    return false;
  }
  while (prevSeg && !prevSeg.classList.contains(SEG_CLS))
    prevSeg = prevSeg.previousElementSibling;
  if (!prevSeg)
    return false;
  const prev = prevSeg;
  const raw = prev.dataset.src ?? "";
  if (!raw)
    return false;
  if (prev.dataset.view === "render")
    setSegSource(prev, raw);
  const textNode = prev.firstChild;
  if (!textNode || textNode.nodeType !== 3)
    return false;
  const len = textNode.length;
  if (len < 1)
    return false;
  const target = len - 1;
  try {
    if (extend) {
      if (!sel.anchorNode)
        return false;
      sel.setBaseAndExtent(sel.anchorNode, sel.anchorOffset, textNode, target);
    } else {
      const r2 = document.createRange();
      r2.setStart(textNode, target);
      r2.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r2);
    }
  } catch {
    return false;
  }
  st.suppress = true;
  st.lastSrcSeg = prev;
  window.setTimeout(() => {
    st.suppress = false;
  }, 0);
  return true;
}
var EXPLICIT_NON_COMPOSITION_INPUT_TYPES = /* @__PURE__ */ new Set([
  "insertText",
  "deleteContentBackward",
  "deleteContentForward",
  "deleteByCut",
  "deleteByDrag",
  "insertParagraph",
  "insertLineBreak",
  "insertFromPaste",
  "historyUndo",
  "historyRedo"
]);
function canSyncPlainTextInPlace(committedData, fullSrc, hasPendingCollapse) {
  if (hasPendingCollapse)
    return false;
  if (/[\r\n]/.test(committedData) || SYNTAX_INPUT_RE.test(committedData))
    return false;
  if (/[\r\n]/.test(fullSrc))
    return false;
  return true;
}
function trySyncPlainTextInPlaceReason(td, committedData) {
  const src = projectSource(td);
  if (pendingCollapse != null)
    return "pendingCollapse";
  if (/[\r\n]/.test(committedData))
    return "committedNL";
  if (SYNTAX_INPUT_RE.test(committedData))
    return "committedSyntax";
  if (/[\r\n]/.test(src))
    return "srcNL";
  if (!canSyncPlainTextInPlace(committedData, src, false))
    return "cannotSync";
  if (td.childNodes.length === 1 && td.firstChild?.nodeType === Node.TEXT_NODE) {
    if (SYNTAX_INPUT_RE.test(src))
      return "bareTextSyntax";
    if (/<br/i.test(src))
      return "bareTextBr";
    return null;
  }
  const segNodes = [];
  let tailAnchor = null;
  for (const n of Array.from(td.childNodes)) {
    if (!n || !n.instanceOf(HTMLElement))
      return `nonEl:${n?.nodeType}`;
    if (n.instanceOf(HTMLBRElement) && n.dataset.vtBr === "1") {
      segNodes.push(n);
      continue;
    }
    if (!n.classList.contains(SEG_CLS))
      return `nonSeg:${n.tagName}`;
    if (n.dataset.src === "" && n.dataset.kind === "text" && n === td.lastChild) {
      tailAnchor = n;
    } else {
      segNodes.push(n);
    }
  }
  const parsed = parseSegments(src);
  if (parsed.length !== segNodes.length)
    return `segCount:${parsed.length}!=${segNodes.length}`;
  for (let i = 0; i < parsed.length; i++) {
    const seg = parsed[i];
    const el = segNodes[i];
    if (seg.kind === "br") {
      if (!el.instanceOf(HTMLBRElement) || el.dataset.vtBr !== "1")
        return `brMismatch:${i}`;
      continue;
    }
    if ((el.dataset.kind ?? "") !== seg.kind)
      return `kindMismatch:${i}:${el.dataset.kind}!=${seg.kind}`;
    if (seg.kind !== "text" && (el.dataset.src ?? "") !== seg.raw)
      return `srcMismatch:${i}`;
    if (seg.kind === "text" && el.dataset.view !== "src")
      return `viewMismatch:${i}`;
  }
  for (let i = 0; i < parsed.length; i++) {
    const seg = parsed[i];
    if (seg.kind === "br")
      continue;
    const el = segNodes[i];
    el.dataset.s = String(seg.start);
    el.dataset.e = String(seg.end);
    if (seg.kind === "text")
      el.dataset.src = seg.raw;
  }
  if (tailAnchor) {
    tailAnchor.dataset.s = String(src.length);
    tailAnchor.dataset.e = String(src.length);
  }
  return null;
}
function trySyncPlainTextInPlace(td, committedData) {
  return trySyncPlainTextInPlaceReason(td, committedData) === null;
}
var pendingCollapse = null;
function segHasText(t2, off) {
  const parts = t2.split(/<br>/i);
  let acc = 0;
  for (let i = 0; i < parts.length; i++) {
    const segEnd = acc + parts[i].length;
    if (off <= segEnd)
      return /[^\s\u00A0]/i.test(parts[i]);
    acc = segEnd + 4;
  }
  return /[^\s\u00A0]/i.test(parts[parts.length - 1]);
}
function segIsBlankOnly(t2, off) {
  const parts = t2.split(/<br>/i);
  let acc = 0;
  const check = (line) => {
    const withoutNbsp = line.replace(/\u00A0/g, "");
    return withoutNbsp.length > 0 && !/[^\s]/.test(withoutNbsp);
  };
  for (let i = 0; i < parts.length; i++) {
    const segEnd = acc + parts[i].length;
    if (off <= segEnd)
      return check(parts[i]);
    acc = segEnd + 4;
  }
  return check(parts[parts.length - 1]);
}
function collapseDelLight(t2, caretOff) {
  if (segHasText(t2, caretOff))
    return t2;
  if (!/[^\s\u00A0]/i.test(t2.replace(/<br>/gi, "")))
    return "";
  if (!/(<br>[\s\u00A0]*){2,}$/i.test(t2))
    return t2;
  return t2.replace(/[\s\u00A0]*<br>$/i, "");
}
function collapseEnterTail(t2) {
  if (!/(<br>[\s\u00A0]*){2,}$/i.test(t2))
    return t2;
  const rest = t2.replace(/[\s\u00A0]*<br>$/i, "");
  if (!rest || !/[^\s\u00A0]/i.test(rest.replace(/<br>/gi, "")))
    return t2;
  return rest;
}
function settleCaretAfterEdit(td, st, caretAt) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount)
    return;
  const loc = locateStart(td, sel.getRangeAt(0));
  if (st.ctx.noColorFontWrapper && loc.el && isNoWrapSegEl(loc.el)) {
    st.lastSrcSeg = null;
    return;
  }
  if (loc.el && loc.el.dataset.view === "render" && loc.kind !== "text" && caretAt != null) {
    const s2 = parseInt(loc.el.dataset.s ?? "0", 10);
    const e2 = parseInt(loc.el.dataset.e ?? "0", 10);
    if (caretAt > s2 && caretAt < e2) {
      setSegSource(loc.el, loc.el.dataset.src ?? "");
      st.lastSrcSeg = loc.el;
      placeSuppressed(td, st, caretAt);
      return;
    }
  }
  if (st.ctx.noColorFontWrapper && loc.el && isNoWrapSegEl(loc.el)) {
    st.lastSrcSeg = null;
  } else if (shouldReveal(loc, st.ctx)) {
    revealSeg(td, st, loc.el, loc);
  } else {
    st.lastSrcSeg = loc.el && loc.el.dataset.view === "src" ? loc.el : null;
    hugReveal(td, st, caretNeighborSegs(td, sel.getRangeAt(0)));
  }
}
function scheduleDeferredRebuild(td, st) {
  if (st.deferredRebuildTimer)
    window.clearTimeout(st.deferredRebuildTimer);
  const remaining = st.imePending && st.lastImeKeyAt != null ? Math.max(120, IME_PENDING_MS - (Date.now() - st.lastImeKeyAt)) : 120;
  st.deferredRebuildTimer = window.setTimeout(() => {
    st.deferredRebuildTimer = null;
    if (!isWysiwyg(td) || !td.isConnected)
      return;
    if (st.composing || isImeKeyPending(td)) {
      scheduleDeferredRebuild(td, st);
      return;
    }
    rebuild(td, st, caretSourceOffset(td) ?? st.queuedCaret);
    notifyInput(td, st);
  }, remaining);
}
function scheduleRebuild(td, st, trustSnapshot = true, caretOverride) {
  const snap = caretOverride ?? (trustSnapshot ? caretSourceOffset(td) ?? st.lastCaret : st.lastCaret);
  if (st.rebuildQueued) {
    st.queuedCaret = snap;
    return;
  }
  st.rebuildQueued = true;
  st.queuedCaret = snap;
  window.setTimeout(() => {
    st.rebuildQueued = false;
    if (!isWysiwyg(td) || !td.isConnected) {
      return;
    }
    if (st.composing) {
      return;
    }
    if (isImeKeyPending(td)) {
      scheduleDeferredRebuild(td, st);
      return;
    }
    if (st.deferredRebuildTimer) {
      window.clearTimeout(st.deferredRebuildTimer);
      st.deferredRebuildTimer = null;
    }
    rebuild(td, st, st.queuedCaret);
    notifyInput(td, st);
  }, 0);
}
function promoteTailNewlines(td, src) {
  if (!/\n$/.test(src))
    return src;
  const kids = Array.from(td.childNodes);
  for (let i = kids.length - 1; i >= 0; i--) {
    const n = kids[i];
    if (n.nodeType === Node.TEXT_NODE && !(n.textContent ?? "").trim())
      continue;
    return n != null && n.instanceOf(HTMLElement) && n.classList.contains(SEG_CLS) && n.dataset.view === "render" ? src.replace(/\n+$/, (m) => "<br>".repeat(m.length)) : src;
  }
  return src;
}
function rebuild(td, st, caretOff) {
  if (st.editing)
    return;
  st.editing = true;
  try {
    let src = normalizeCellNewlines(promoteTailNewlines(td, projectSource(td)));
    if (pendingCollapse) {
      const mode = pendingCollapse;
      pendingCollapse = null;
      if (mode === "del")
        src = collapseDelLight(src, caretOff);
      else
        src = collapseEnterTail(src);
    }
    enterWysiwyg(td, src, st.ctx);
    st.hugged.clear();
    placeSuppressed(td, st, Math.max(0, Math.min(caretOff, src.length)));
    settleCaretAfterEdit(td, st, caretOff);
    if (st.unwrapShift != null) {
      const sh = st.unwrapShift;
      st.unwrapShift = void 0;
      placeSuppressed(td, st, Math.max(0, Math.min(caretOff - sh, src.length)));
    }
  } finally {
    st.editing = false;
  }
}
function programEdit(td, st, delFrom, delTo, insert) {
  if (st.editing)
    return;
  if (!st.undoing) {
    const curSrc = projectSource(td);
    const top = st.undoStack[st.undoStack.length - 1];
    if (!top || top.src !== curSrc) {
      st.undoStack.push({ src: curSrc, caret: st.lastCaret });
      if (st.undoStack.length > 50)
        st.undoStack.shift();
    }
  }
  st.editing = true;
  try {
    const src = projectSource(td);
    let a = delFrom ?? null;
    let b = delTo ?? null;
    if (a == null || b == null) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.getRangeAt(0).collapsed) {
        const rng = selectionSourceRange(td);
        if (rng) {
          a = rng.a;
          b = rng.b;
        }
      }
    }
    let next;
    let caret;
    if (a != null && b != null) {
      next = src.slice(0, a) + insert + src.slice(b);
      caret = a + insert.length;
    } else {
      const off = caretSourceOffset(td) ?? st.lastCaret ?? src.length;
      next = src.slice(0, off) + insert + src.slice(off);
      caret = off + insert.length;
    }
    enterWysiwyg(td, next, st.ctx);
    placeSuppressed(td, st, caret);
    settleCaretAfterEdit(td, st, caret);
  } finally {
    st.editing = false;
  }
  notifyInput(td, st);
}
var detachedKeySink = { push: () => false };
function insertCommittedText(td, text) {
  if (!text)
    return false;
  const st = tdStates.get(td);
  if (!st || !isWysiwyg(td) || st.editing || st.composing)
    return false;
  programEdit(td, st, null, null, text);
  return true;
}
function replayKeys(td, keys) {
  const st = tdStates.get(td);
  if (!st || !isWysiwyg(td))
    return;
  for (const key of keys) {
    if (!isWysiwyg(td) || st.editing || st.composing)
      break;
    if (key.length === 1) {
      programEdit(td, st, null, null, key);
      continue;
    }
    const sel = window.getSelection();
    const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    if (!r || !td.contains(r.startContainer))
      break;
    if (!r.collapsed) {
      const rr = selectionSourceRange(td);
      if (rr)
        programEdit(td, st, rr.a, rr.b, "");
      continue;
    }
    if (key === "Enter") {
      const off = caretSourceOffset(td);
      if (off != null)
        programEdit(td, st, off, off, "<br>");
      continue;
    }
    if (key !== "Backspace" && key !== "Delete")
      continue;
    if (r.startContainer.nodeType !== Node.TEXT_NODE)
      continue;
    const t2 = r.startContainer;
    const at = r.startOffset;
    if (key === "Backspace" ? at <= 0 : at >= t2.length)
      continue;
    const cut = key === "Backspace" ? at - 1 : at;
    t2.deleteData(cut, 1);
    const nr = document.createRange();
    nr.setStart(t2, cut);
    nr.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nr);
    const inputType = key === "Backspace" ? "deleteContentBackward" : "deleteContentForward";
    td.dispatchEvent(typeof InputEvent === "function" ? new InputEvent("input", { inputType, bubbles: true }) : Object.assign(new Event("input", { bubbles: true }), { inputType }));
  }
}
var VTABLE_SRC_MIME = "application/x-vtable-source";
function selectedHtml(range) {
  const box = createDiv();
  box.appendChild(range.cloneContents());
  for (const el of Array.from(box.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      const keep = el.tagName === "A" && attr.name === "href" || el.tagName === "IMG" && (attr.name === "src" || attr.name === "alt");
      if (!keep)
        el.removeAttribute(attr.name);
    }
  }
  return box.innerHTML;
}
function htmlToSourcePiece(html) {
  if (!html || !/<[a-z][^>]*>/i.test(html) || /<table[\s>]/i.test(html))
    return "";
  const body = parseTrustedHtml(html);
  body.querySelectorAll("style, link, meta, title").forEach((n) => n.remove());
  const stripComments = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE)
        child.remove();
      else
        stripComments(child);
    }
  };
  stripComments(body);
  for (const el of Array.from(body.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      const keep = el.tagName === "A" && attr.name === "href" || el.tagName === "IMG" && (attr.name === "src" || attr.name === "alt");
      if (!keep)
        el.removeAttribute(attr.name);
    }
  }
  for (let round = 0; round < 8; round++) {
    const blocks = Array.from(body.querySelectorAll("div, p, ul, ol, li, h1, h2, h3, h4, h5, h6, blockquote, pre"));
    if (!blocks.length)
      break;
    for (const el of blocks)
      el.replaceWith(...Array.from(el.childNodes), createEl("br"));
  }
  for (const el of Array.from(body.querySelectorAll("span"))) {
    if (!el.attributes.length)
      el.replaceWith(...Array.from(el.childNodes));
  }
  return body.innerHTML.replace(/[\u200B\uFEFF]/g, "").trim();
}
function handleCopyCut(td, st, e, type) {
  if (!isWysiwyg(td) || st.composing)
    return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return;
  const range = sel.getRangeAt(0);
  if (range.collapsed || !td.contains(range.startContainer))
    return;
  e.stopPropagation();
  const rng = selectionSourceRange(td);
  if (!rng)
    return;
  if (type === "copy") {
    if (!import_obsidian3.Platform.isAndroidApp) {
      try {
        e.clipboardData?.setData(VTABLE_SRC_MIME, projectSource(td).slice(rng.a, rng.b));
      } catch {
      }
    }
    return;
  }
  e.preventDefault();
  let copied = false;
  try {
    copied = compatExecCommand(document, "copy");
  } catch {
    copied = false;
  }
  if (!copied) {
    const cd = e.clipboardData;
    const html = selectedHtml(range);
    try {
      cd?.setData("text/plain", sel.toString() || projectSource(td).slice(rng.a, rng.b));
    } catch {
    }
    if (html) {
      try {
        cd?.setData("text/html", html);
      } catch {
      }
    }
  }
  programEdit(td, st, rng.a, rng.b, "");
}

// src/modes.ts
var import_obsidian4 = require("obsidian");
var cornerBinds = (wrap) => wrap;
var MODE_HINTS = {
  OL: "\u539F\u59CB\u6362\u884C\u6A21\u5F0F",
  HS: "\u6A2A\u5411\u62C9\u957F\u6A21\u5F0F",
  RC: "\u81EA\u7531\u62D6\u62FD\u884C\u9AD8\u5217\u5BBD"
};
var MODE_ICONS = {
  OL: "wrap-text",
  HS: "move-horizontal",
  RC: "move"
};
var ModeSwitcher = class {
  constructor(parent) {
    this.onChange = null;
    this.el = parent.createDiv({ cls: "vt-mode-bar" });
    this.el.style.display = `none`;
    for (const mode of ["OL", "HS", "RC"]) {
      const btn = this.el.createDiv({ cls: "vt-mode-btn" });
      btn.dataset.mode = mode;
      btn.title = MODE_HINTS[mode];
      btn.setAttribute("aria-label", MODE_HINTS[mode]);
      (0, import_obsidian4.setIcon)(btn, MODE_ICONS[mode]);
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        document.body.dataset.vtModeClick = "1";
        this.onChange?.(mode);
        window.setTimeout(() => {
          delete document.body.dataset.vtModeClick;
        }, 300);
      });
    }
  }
  setHandler(fn) {
    this.onChange = fn;
  }
  show(active) {
    this.el.style.display = `flex`;
    this.setActive(active);
  }
  hide() {
    this.el.style.display = `none`;
  }
  setActive(mode) {
    this.el.querySelectorAll(".vt-mode-btn").forEach((el) => {
      el.toggleClass("is-active", el.dataset.mode === mode);
    });
  }
};
function shouldShowHsBar(opts) {
  return opts.scrollWidth > opts.clientWidth + 1;
}
function applyModeStyles(wrap, table, data, hsBar) {
  table.removeClass("vt-mode-ol", "vt-mode-hs", "vt-mode-rc");
  table.addClass(`vt-mode-${data.mode.toLowerCase()}`);
  const isOl = data.mode === "OL";
  const isHs = data.mode === "HS";
  const isRc = data.mode === "RC";
  wrap.toggleClass("vt-ol-scroll", isOl);
  wrap.toggleClass("vt-hs-scroll", isHs);
  wrap.toggleClass("vt-rc-scroll", isRc);
  if (hsBar) {
    hsBar.style.display = shouldShowHsBar({
      mode: data.mode,
      scrollWidth: wrap.scrollWidth,
      clientWidth: wrap.clientWidth
    }) ? "block" : "none";
  }
  if (data.mode !== "RC") {
    table.querySelectorAll("tr, td, col").forEach((el) => {
      el.style.removeProperty("height");
      el.style.removeProperty("width");
      el.style.removeProperty("min-height");
    });
    table.querySelector("colgroup")?.remove();
    wrap.querySelector(".vt-rc-overlay")?.remove();
    return;
  }
  let colgroup = table.querySelector("colgroup");
  if (!colgroup) {
    colgroup = table.createEl("colgroup");
    table.prepend(colgroup);
  }
  colgroup.empty();
  const cols = data.rows[0]?.length ?? 0;
  for (let c = 0; c < cols; c++) {
    const col = colgroup.createEl("col");
    const w = data.colWidths?.[c];
    if (w && w > 0)
      col.style.width = `${w}px`;
    else
      col.style.width = `120px`;
  }
  table.querySelectorAll("tr").forEach((tr, r) => {
    const h = data.rowHeights?.[r];
    if (h && h > 0)
      tr.style.height = `${h}px`;
    else
      tr.style.removeProperty("height");
  });
  table.querySelectorAll("td").forEach((td) => {
    const rh = data.rowHeights?.[parseInt(td.dataset.vtR ?? "-1", 10)];
    if (rh && rh > 0 && (td.rowSpan ?? 1) <= 1)
      td.style.minHeight = `${rh}px`;
    else
      td.style.removeProperty("min-height");
  });
}
function setupHsScrollBar(wrap, barEl) {
  const track = barEl.querySelector(".vt-hs-track");
  const thumb = barEl.querySelector(".vt-hs-thumb");
  if (!track || !thumb)
    return;
  const syncThumb = () => {
    if (!wrap.hasClass("vt-ol-scroll") && !wrap.hasClass("vt-hs-scroll") && !wrap.hasClass("vt-rc-scroll")) {
      barEl.style.display = `none`;
      return;
    }
    const maxScroll = wrap.scrollWidth - wrap.clientWidth;
    if (maxScroll <= 1) {
      barEl.style.display = `none`;
      return;
    }
    barEl.style.display = `block`;
    const ratio = wrap.clientWidth / wrap.scrollWidth;
    const thumbW = Math.max(24, track.clientWidth * ratio);
    thumb.style.width = `${thumbW}px`;
    const maxThumbLeft = Math.max(0, track.clientWidth - thumbW);
    thumb.style.left = `${maxScroll > 0 ? wrap.scrollLeft / maxScroll * maxThumbLeft : 0}px`;
  };
  wrap.addEventListener("scroll", syncThumb);
  new ResizeObserver(syncThumb).observe(wrap);
  const tbl = wrap.querySelector("table");
  if (tbl)
    new ResizeObserver(syncThumb).observe(tbl);
  syncThumb();
  let dragging = false;
  let startX = 0;
  let startLeft = 0;
  thumb.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    startX = e.clientX;
    startLeft = thumb.offsetLeft;
    thumb.setPointerCapture(e.pointerId);
  });
  thumb.addEventListener("pointermove", (e) => {
    if (!dragging)
      return;
    const trackW = track.clientWidth;
    const thumbW = thumb.offsetWidth;
    const maxThumbLeft = trackW - thumbW;
    if (maxThumbLeft <= 0)
      return;
    const newLeft = Math.max(0, Math.min(maxThumbLeft, startLeft + (e.clientX - startX)));
    const maxScroll = wrap.scrollWidth - wrap.clientWidth;
    wrap.scrollLeft = maxScroll > 0 ? newLeft / maxThumbLeft * maxScroll : 0;
  });
  const stopDrag = (e) => {
    dragging = false;
    try {
      thumb.releasePointerCapture(e.pointerId);
    } catch {
    }
  };
  thumb.addEventListener("pointerup", stopDrag);
  thumb.addEventListener("pointercancel", stopDrag);
  track.addEventListener("pointerdown", (e) => {
    if (e.target === thumb)
      return;
    const rect = track.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const maxScroll = wrap.scrollWidth - wrap.clientWidth;
    wrap.scrollLeft = ratio * maxScroll;
  });
}
function bindRcResizeHandles(table, data, editing, onUpdate, enabled = true, minWidth = 40, minHeight = 24) {
  const wrap = table.closest(".vt-table-wrap");
  if (!wrap)
    return;
  let overlay = wrap.querySelector(".vt-rc-overlay");
  if (data.mode !== "RC" || !editing || !enabled) {
    overlay?.remove();
    return;
  }
  if (!overlay) {
    overlay = wrap.createDiv({ cls: "vt-rc-overlay" });
  }
  overlay.empty();
  const rows = Array.from(table.querySelectorAll("tr"));
  const cols = rows[0] ? Array.from(rows[0].querySelectorAll("td")).reduce((s, td) => s + td.colSpan, 0) : 0;
  const cellCoveringCol = (c) => {
    for (const tr of rows) {
      for (const td of Array.from(tr.querySelectorAll("td"))) {
        if (parseInt(td.dataset.vtC ?? "-1", 10) === c && td.colSpan === 1)
          return td;
      }
    }
    for (const tr of rows) {
      for (const td of Array.from(tr.querySelectorAll("td"))) {
        const c0 = parseInt(td.dataset.vtC ?? "-1", 10);
        if (c >= c0 && c < c0 + td.colSpan)
          return td;
      }
    }
    return null;
  };
  const hit = import_obsidian4.Platform.isMobile || import_obsidian4.Platform.isTablet ? 12 : 6;
  const placeHandles = () => {
    const tableRect0 = table.getBoundingClientRect();
    const visL = wrap.scrollLeft;
    const visR = wrap.scrollLeft + wrap.clientWidth - hit;
    const wrapW = wrap.clientWidth;
    const tableW = table.offsetWidth;
    const tableH = table.offsetHeight;
    const colPos = [];
    wrap.querySelectorAll(".vt-rc-handle-col").forEach((g) => {
      const c = parseInt(g.dataset.vtC ?? "-1", 10);
      const targetCell = cellCoveringCol(c);
      if (!targetCell)
        return;
      const rect = targetCell.getBoundingClientRect();
      const base = Math.min(rect.right - tableRect0.left - hit / 2, tableW - hit);
      colPos.push({ g, left: Math.max(visL, Math.min(base, visR)) });
    });
    const rowPos = [];
    wrap.querySelectorAll(".vt-rc-handle-row").forEach((g) => {
      const rr = parseInt(g.dataset.vtR ?? "-1", 10);
      const tr = rows[rr];
      if (!tr)
        return;
      const rect = tr.getBoundingClientRect();
      rowPos.push({ g, top: Math.min(rect.bottom - tableRect0.top - hit / 2, tableH - hit) });
    });
    for (const { g, left } of colPos)
      g.style.left = `${left}px`;
    for (const { g, top } of rowPos) {
      g.style.top = `${top}px`;
      g.style.left = `${visL}px`;
      g.style.width = `${wrapW}px`;
    }
  };
  for (let c = 0; c < cols; c++) {
    const targetCell = cellCoveringCol(c);
    if (!targetCell)
      continue;
    const rect = targetCell.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const colHandle = overlay.createDiv({ cls: "vt-rc-handle vt-rc-handle-col" });
    colHandle.dataset.vtC = String(c);
    colHandle.style.left = `${Math.max(wrap.scrollLeft, Math.min(rect.right - tableRect.left - hit / 2, table.offsetWidth - hit, wrap.scrollLeft + wrap.clientWidth - hit))}px`;
    colHandle.style.top = `0`;
    colHandle.style.height = `${table.offsetHeight}px`;
    colHandle.style.width = `${hit}px`;
    colHandle.addEventListener("touchstart", (te) => te.preventDefault(), { passive: false });
    colHandle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!data.colWidths)
        data.colWidths = [];
      const startX = e.clientX;
      const startW = data.colWidths[c] ?? targetCell.offsetWidth;
      try {
        colHandle.setPointerCapture(e.pointerId);
      } catch {
      }
      const onMove = (ev) => {
        const newW = Math.max(minWidth, Math.round(startW + (ev.clientX - startX)));
        data.colWidths[c] = newW;
        const colgroup = table.querySelector("colgroup");
        const col = colgroup?.children[c];
        if (col)
          col.style.width = `${newW}px`;
      };
      const onUp = (ev) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        try {
          colHandle.releasePointerCapture(ev.pointerId);
        } catch {
        }
        onUpdate();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  }
  rows.forEach((tr, r) => {
    const rect = tr.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const rowHandle = overlay.createDiv({ cls: "vt-rc-handle vt-rc-handle-row" });
    rowHandle.style.top = `${Math.min(rect.bottom - tableRect.top - hit / 2, table.offsetHeight - hit)}px`;
    rowHandle.style.left = `${wrap.scrollLeft}px`;
    rowHandle.style.width = `${wrap.clientWidth}px`;
    rowHandle.style.height = `${hit}px`;
    rowHandle.dataset.vtR = String(r);
    rowHandle.addEventListener("touchstart", (te) => te.preventDefault(), { passive: false });
    rowHandle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!data.rowHeights)
        data.rowHeights = [];
      const startY = e.clientY;
      const startH = data.rowHeights[r] ?? tr.offsetHeight;
      table.querySelectorAll("tr").forEach((t2, i) => {
        if (data.rowHeights[i] == null)
          data.rowHeights[i] = t2.offsetHeight;
      });
      table.querySelectorAll("td").forEach((t2) => {
        if ((t2.rowSpan ?? 1) > 1)
          return;
        const tR = parseInt(t2.dataset.vtR ?? "-1", 10);
        if (tR === r)
          return;
        t2.style.minHeight = `${t2.offsetHeight}px`;
      });
      try {
        rowHandle.setPointerCapture(e.pointerId);
      } catch {
      }
      const onMove = (ev) => {
        const newH = Math.max(minHeight, Math.round(startH + (ev.clientY - startY)));
        data.rowHeights[r] = newH;
        tr.style.height = `${newH}px`;
        tr.querySelectorAll("td").forEach((td) => {
          if ((td.rowSpan ?? 1) > 1)
            return;
          td.style.minHeight = `${newH}px`;
        });
      };
      const onUp = (ev) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        try {
          rowHandle.releasePointerCapture(ev.pointerId);
        } catch {
        }
        placeHandles();
        onUpdate();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  });
  const cornerSize = Math.max(hit, 14);
  const corner = overlay.createDiv({ cls: "vt-rc-handle vt-rc-corner" });
  const placeCorner = () => {
    corner.style.left = `${Math.min(table.offsetWidth, wrap.scrollLeft + wrap.clientWidth) - cornerSize}px`;
    corner.style.top = `${wrap.scrollTop + table.offsetHeight - cornerSize}px`;
    corner.style.width = `${cornerSize}px`;
    corner.style.height = `${cornerSize}px`;
  };
  placeCorner();
  if (!cornerBinds(wrap).__vtCornerROBound) {
    cornerBinds(wrap).__vtCornerROBound = true;
    new ResizeObserver(() => {
      placeCorner();
      placeHandles();
    }).observe(table);
  }
  if (!cornerBinds(wrap).__vtCornerScrollBound) {
    cornerBinds(wrap).__vtCornerScrollBound = true;
    wrap.addEventListener("scroll", () => {
      const c = wrap.querySelector(".vt-rc-corner");
      if (!c)
        return;
      const cs = Math.max(hit, 14);
      c.style.left = `${Math.min(table.offsetWidth, wrap.scrollLeft + wrap.clientWidth) - cs}px`;
      c.style.top = `${wrap.scrollTop + table.offsetHeight - cs}px`;
    }, { passive: true });
  }
  placeHandles();
  if (!cornerBinds(wrap).__vtHandleScrollBound) {
    cornerBinds(wrap).__vtHandleScrollBound = true;
    wrap.addEventListener("scroll", placeHandles, { passive: true });
  }
  corner.addEventListener("touchstart", (te) => te.preventDefault(), { passive: false });
  corner.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const colgroup = table.querySelector("colgroup");
    if (cols < 1 || rows.length < 1)
      return;
    if (!data.colWidths)
      data.colWidths = [];
    if (!data.rowHeights)
      data.rowHeights = [];
    for (let c = 0; c < cols; c++) {
      if (data.colWidths[c] == null) {
        const col = colgroup?.children[c];
        const w = col ? parseFloat(col.style.width) : NaN;
        const cells = Array.from(rows[0]?.querySelectorAll("td") ?? []);
        const td = cells.find((x) => parseInt(x.dataset.vtC ?? "-1", 10) === c);
        data.colWidths[c] = Number.isFinite(w) ? w : td?.offsetWidth ?? 120;
      }
    }
    rows.forEach((tr, r) => {
      if (data.rowHeights[r] == null)
        data.rowHeights[r] = tr.offsetHeight;
    });
    const startWs = [];
    for (let c = 0; c < cols; c++)
      startWs[c] = data.colWidths[c] ?? 120;
    const startHs = rows.map((_, r) => data.rowHeights[r] ?? 24);
    const startX = e.clientX;
    const startY = e.clientY;
    const applyPreview = (dx, dy) => {
      for (let c = 0; c < cols; c++) {
        const w = Math.max(minWidth, Math.round(startWs[c] + dx / cols));
        data.colWidths[c] = w;
        const col = colgroup?.children[c];
        if (col)
          col.style.width = `${w}px`;
      }
      rows.forEach((tr, r) => {
        const h = Math.max(minHeight, Math.round(startHs[r] + dy / rows.length));
        data.rowHeights[r] = h;
        tr.style.height = `${h}px`;
        tr.querySelectorAll("td").forEach((td) => {
          if ((td.rowSpan ?? 1) > 1)
            return;
          td.style.minHeight = `${h}px`;
        });
      });
      placeCorner();
    };
    const onMove = (ev) => {
      applyPreview(Math.round(ev.clientX - startX), Math.round(ev.clientY - startY));
    };
    const onUp = (ev) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      try {
        corner.releasePointerCapture(ev.pointerId);
      } catch {
      }
      onUpdate();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });
}
function autoExpandRowHeight(td, data, r, contentChanged) {
  if (data.mode !== "RC" || !contentChanged)
    return;
  if (td.scrollHeight <= td.clientHeight)
    return;
  const needed = td.scrollHeight + 4;
  if (!data.rowHeights)
    data.rowHeights = [];
  const cur = data.rowHeights[r] ?? 0;
  if (needed > cur) {
    data.rowHeights[r] = needed;
    const tr = td.closest("tr");
    if (tr)
      tr.style.height = `${needed}px`;
    if ((td.rowSpan ?? 1) <= 1)
      td.style.minHeight = `${needed}px`;
  }
}

// src/render.ts
var mathJaxReady = null;
function ensureMathJax() {
  if (!mathJaxReady)
    mathJaxReady = (0, import_obsidian5.loadMathJax)();
  return mathJaxReady;
}
function scheduleMathRender(root) {
  void ensureMathJax().then(() => {
    if (renderMathInNode(root))
      void (0, import_obsidian5.finishRenderMath)();
  });
}
var activeController = null;
var liveControllers = /* @__PURE__ */ new Set();
function flushAllTableControllers() {
  for (const ctrl of liveControllers)
    ctrl.flushCommit();
}
var editingRegistry = /* @__PURE__ */ new Set();
function deactivateOtherTables(owner) {
  for (const entry of editingRegistry) {
    if (entry.owner !== owner)
      entry.deactivate();
  }
}
var appearanceRegistry = /* @__PURE__ */ new Map();
function refreshAllTableAppearance() {
  for (const [host, refresh] of appearanceRegistry) {
    if (!host.isConnected) {
      appearanceRegistry.delete(host);
      continue;
    }
    refresh();
  }
}
function parseColorToRgb(color) {
  const s = color.trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) {
    const [r, g, b] = m[1].split("").map((ch) => parseInt(ch + ch, 16));
    return { r, g, b };
  }
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255 };
  }
  m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m)
    return { r: +m[1], g: +m[2], b: +m[3] };
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/i);
  if (m) {
    const h = +m[1] / 360, sa = +m[2] / 100, li = +m[3] / 100;
    const q = li < 0.5 ? li * (1 + sa) : li + sa - li * sa;
    const p = 2 * li - q;
    const hue2rgb = (t2) => {
      if (t2 < 0)
        t2 += 1;
      if (t2 > 1)
        t2 -= 1;
      if (t2 < 1 / 6)
        return p + (q - p) * 6 * t2;
      if (t2 < 1 / 2)
        return q;
      if (t2 < 2 / 3)
        return p + (q - p) * (2 / 3 - t2) * 6;
      return p;
    };
    return {
      r: Math.round(hue2rgb(h + 1 / 3) * 255),
      g: Math.round(hue2rgb(h) * 255),
      b: Math.round(hue2rgb(h - 1 / 3) * 255)
    };
  }
  return null;
}
function resolveThemeAccent(el) {
  const vars = ["--interactive-accent", "--accent-color"];
  for (const host of [document.body, el]) {
    const cs = getComputedStyle(host);
    for (const name of vars) {
      const raw = cs.getPropertyValue(name).trim();
      if (raw && parseColorToRgb(raw))
        return raw;
    }
    const h = cs.getPropertyValue("--accent-h").trim() || cs.getPropertyValue("--accent-H").trim();
    const sa = cs.getPropertyValue("--accent-s").trim() || cs.getPropertyValue("--accent-S").trim();
    const li = cs.getPropertyValue("--accent-l").trim() || cs.getPropertyValue("--accent-L").trim();
    if (h && sa && li) {
      const s2 = sa.endsWith("%") ? sa : `${sa}%`;
      const l2 = li.endsWith("%") ? li : `${li}%`;
      return `hsl(${parseFloat(h)}, ${s2}, ${l2})`;
    }
  }
  const probe = createSpan();
  probe.style.color = `var(--interactive-accent, var(--accent-color, transparent))`;
  el.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  if (computed && !/transparent/i.test(computed) && !/^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(computed)) {
    return computed;
  }
  return null;
}
function contrastTextColor(bg) {
  const rgb = parseColorToRgb(bg);
  if (!rgb)
    return "#000000";
  const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
  return lum > 150 ? "#000000" : "#ffffff";
}
function effTblStyle(data, settings) {
  if (data.style === "off")
    return null;
  if (data.style)
    return data.style;
  return settings.tblStyleEnabled && settings.tblStyle !== "none" ? settings.tblStyle : null;
}
function effZebra(data, settings) {
  if (data.zebra !== void 0)
    return data.zebra;
  return settings.zebraEnabled && settings.zebraStyle !== "none";
}
function zebraTintOf(settings, el) {
  if (settings.zebraStyle === "custom" && (settings.zebraColor ?? "").trim()) {
    const bg2 = settings.zebraColor.trim();
    return { bg: bg2, fg: contrastTextColor(bg2) };
  }
  const accent = resolveThemeAccent(el) ?? "#7c3aed";
  const rgb = parseColorToRgb(accent);
  const bg = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)` : accent;
  return { bg, fg: "" };
}
var pendingFocusRestore = null;
var pendingSelectionRestore = null;
var renderSeq = 0;
var normSourceForRestore = (s) => s.replace(/\r\n/g, "\n").trimEnd();
var hostInstances = /* @__PURE__ */ new WeakMap();
var CLEAN_SKIP_MS = 1e3;
var sameSource = (a, b) => a === b || normSourceForRestore(a) === normSourceForRestore(b);
function isImeSinkElement(el) {
  return !!el && !!el.classList?.contains("vt-ime-sink");
}
function shouldDeferInputCommit(isComposing, inGrace) {
  return isComposing || inGrace;
}
function shouldHoldAutoSaveWhileEditing(opts) {
  if (opts.force)
    return false;
  return opts.focusInEditableCell || opts.focusInImeSink;
}
function shouldProjectDomIntoGrid(gridStructureDirty) {
  return !gridStructureDirty;
}
function shouldFlushOnOutsidePointer(opts) {
  return !opts.isVtableUi && !opts.isAnyTable && !opts.inEditor;
}
function resolveClipboardWriteStrategy(isAndroidApp) {
  return isAndroidApp ? "text-only" : "rich";
}
function resolveClipboardReadStrategy(isAndroidApp) {
  return isAndroidApp ? "text-only" : "rich";
}
function isCompactPhoneScreen(opts) {
  if (opts.isTablet)
    return false;
  if (opts.isPhone)
    return true;
  return Math.min(opts.viewportW, opts.viewportH) < 600;
}
function computeFirstRowsMaxHeight(opts) {
  const count = Math.max(1, opts.count ?? 2);
  if (!opts.rowBottoms.length)
    return Math.max(80, opts.maxViewportHeight);
  const idx = Math.min(count, opts.rowBottoms.length) - 1;
  const raw = Math.ceil(opts.rowBottoms[idx] - opts.containerTop + opts.padBottom + 2);
  return Math.max(64, Math.min(raw, Math.max(64, opts.maxViewportHeight)));
}
function isPointInRects(rects, x, y, pad = 4) {
  for (const r of rects) {
    if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) {
      return true;
    }
  }
  return false;
}
function shouldSelectCellOnDoubleTap(opts) {
  return !opts.hitText && !opts.hadTextSelectionBeforeTap;
}
function computePopoverMenuPos(opts) {
  const margin = opts.margin ?? 8;
  const gap = opts.gap ?? 12;
  const centerX = (opts.anchorRect.left + opts.anchorRect.right) / 2;
  const rawLeft = centerX - opts.menuW / 2;
  const maxLeft = Math.max(margin, opts.viewportW - opts.menuW - margin);
  const left = Math.round(Math.max(margin, Math.min(rawLeft, maxLeft)));
  const preferBelow = opts.preferBelow !== false;
  const belowTop = opts.anchorRect.bottom + gap;
  const aboveTop = opts.anchorRect.top - opts.menuH - gap;
  const fitsBelow = belowTop + opts.menuH <= opts.viewportH - margin;
  const fitsAbove = aboveTop >= margin;
  let top;
  if (preferBelow) {
    top = fitsBelow ? belowTop : fitsAbove ? aboveTop : belowTop;
  } else {
    top = fitsAbove ? aboveTop : fitsBelow ? belowTop : aboveTop;
  }
  const maxTop = Math.max(margin, opts.viewportH - opts.menuH - margin);
  top = Math.round(Math.max(margin, Math.min(top, maxTop)));
  return { left, top };
}
function shouldAutoOpenSelectionMenu(opts) {
  if (!opts.isMobileOrTablet || opts.isComposing || !opts.hasRange || !opts.rangeKey)
    return false;
  if (opts.lastDismissedKey === opts.rangeKey)
    return false;
  if (opts.menuAlreadyOpenForKey === opts.rangeKey)
    return false;
  return true;
}
function shouldIncludeCustomClipboardMime(isAndroidApp) {
  return !isAndroidApp;
}
function shouldTreatAsUserMovedFocusAway(opts) {
  if (!opts.holder || !opts.holder.isConnected)
    return false;
  if (opts.table.contains(opts.holder))
    return false;
  if (opts.isImeSink)
    return false;
  if (opts.holder.closest(".vt-bar, .vt-bottom-bar, .vt-c-strip, .vt-a-strip, .vt-pop-menu"))
    return false;
  if (!opts.isStealLike)
    return true;
  return opts.msSinceOutsidePointer < 2e3;
}
function shouldHideToolbarOnD2Timeout(opts) {
  return opts.tableConnected && !opts.focusInTable && !opts.focusInImeSink && !opts.hasSelection && !opts.popupOpen && !opts.uiClick && !opts.restorePending;
}
var focusRestoreArmed = false;
var focusRestoreArmTimer = null;
var pendingKeys = [];
var imeSink = null;
var imeSinkComposing = false;
var imeSinkSafetyTimer = null;
var pendingImeTransfer = null;
var IME_SINK_SAFETY_MS = 5e3;
var clearPendingImeTransfer = () => {
  if (pendingImeTransfer) {
    window.clearTimeout(pendingImeTransfer.timer);
    pendingImeTransfer = null;
  }
};
var clearImeSinkSafetyTimer = () => {
  if (imeSinkSafetyTimer !== null) {
    window.clearTimeout(imeSinkSafetyTimer);
    imeSinkSafetyTimer = null;
  }
};
var removeImeSink = () => {
  clearImeSinkSafetyTimer();
  imeSinkComposing = false;
  if (imeSink) {
    const sink = imeSink;
    imeSink = null;
    sink.textContent = "";
    sink.remove();
  }
};
var armImeSinkSafetyTimer = () => {
  clearImeSinkSafetyTimer();
  imeSinkSafetyTimer = window.setTimeout(() => {
    imeSinkSafetyTimer = null;
    imeSinkComposing = false;
    if (pendingImeTransfer) {
      const text = imeSink?.textContent ?? "";
      const transfer = pendingImeTransfer;
      clearPendingImeTransfer();
      removeImeSink();
      transfer.run(text);
    } else if (!focusRestoreArmed) {
      removeImeSink();
    }
  }, IME_SINK_SAFETY_MS);
};
var setPendingImeTransfer = (run) => {
  clearPendingImeTransfer();
  const timer = window.setTimeout(() => {
    if (!pendingImeTransfer)
      return;
    const text = imeSink?.textContent ?? "";
    const transfer = pendingImeTransfer;
    clearPendingImeTransfer();
    removeImeSink();
    transfer.run(text);
  }, IME_SINK_SAFETY_MS);
  pendingImeTransfer = { run, timer };
};
var refreshPendingImeTransferTimer = () => {
  if (!pendingImeTransfer)
    return;
  window.clearTimeout(pendingImeTransfer.timer);
  pendingImeTransfer.timer = window.setTimeout(() => {
    if (!pendingImeTransfer)
      return;
    const text = imeSink?.textContent ?? "";
    const transfer = pendingImeTransfer;
    clearPendingImeTransfer();
    removeImeSink();
    transfer.run(text);
  }, IME_SINK_SAFETY_MS);
};
var disarmFocusRestore = () => {
  focusRestoreArmed = false;
  pendingKeys.length = 0;
  if (focusRestoreArmTimer !== null) {
    window.clearTimeout(focusRestoreArmTimer);
    focusRestoreArmTimer = null;
  }
  if (imeSink && !imeSinkComposing && !pendingImeTransfer) {
    if (document.activeElement === imeSink)
      removeImeSink();
    else
      drainImeSink();
  }
};
var armFocusRestore = () => {
  focusRestoreArmed = true;
  if (focusRestoreArmTimer !== null)
    window.clearTimeout(focusRestoreArmTimer);
  focusRestoreArmTimer = window.setTimeout(disarmFocusRestore, 1500);
};
var focusNetInstalled = false;
var netCapture = (e) => {
  if (!focusRestoreArmed || e.isComposing)
    return false;
  const k = e.key;
  const printable = k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
  if (!printable && k !== "Backspace" && k !== "Delete" && k !== "Enter")
    return false;
  if (pendingKeys.length < 32)
    pendingKeys.push(k);
  return true;
};
var installFocusNet = () => {
  if (focusNetInstalled)
    return;
  focusNetInstalled = true;
  document.addEventListener("keydown", (e) => {
    if (document.activeElement !== document.body)
      return;
    if (focusRestoreArmed && (e.key === "Process" || compatKeyCode(e) === 229)) {
      focusImeSink();
      return;
    }
    if (netCapture(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  detachedKeySink.push = (e) => {
    if (focusRestoreArmed && (e.key === "Process" || compatKeyCode(e) === 229)) {
      focusImeSink();
      return false;
    }
    return netCapture(e);
  };
  document.addEventListener("pointerdown", () => {
    clearPendingImeTransfer();
    if (focusRestoreArmed)
      disarmFocusRestore();
    if (imeSink && document.activeElement === imeSink)
      removeImeSink();
  }, true);
};
var drainImeSink = (targetTd) => {
  if (!imeSink || imeSinkComposing || document.activeElement === imeSink)
    return;
  const text = imeSink.textContent ?? "";
  const td = targetTd ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  removeImeSink();
  if (text && td && td.instanceOf(HTMLElement) && td.tagName === "TD" && isWysiwyg(td)) {
    if (!insertCommittedText(td, text))
      replayKeys(td, [...text]);
  }
};
var focusImeSink = () => {
  const existing = imeSink && imeSink.isConnected ? imeSink : null;
  if (!existing) {
    imeSink = document.body.createDiv({ cls: "vt-ime-sink", attr: { contenteditable: "true" } });
    imeSink.addEventListener("compositionstart", () => {
      imeSinkComposing = true;
      armImeSinkSafetyTimer();
      refreshPendingImeTransferTimer();
    });
    imeSink.addEventListener("compositionupdate", () => {
      armImeSinkSafetyTimer();
      refreshPendingImeTransferTimer();
    });
    imeSink.addEventListener("compositionend", (e) => {
      imeSinkComposing = false;
      clearImeSinkSafetyTimer();
      const text = imeSink?.textContent || e.data || "";
      if (pendingImeTransfer) {
        const transfer = pendingImeTransfer;
        clearPendingImeTransfer();
        removeImeSink();
        transfer.run(text);
        return;
      }
      if (focusRestoreArmed) {
        armImeSinkSafetyTimer();
        return;
      }
      drainImeSink();
      if (imeSink)
        removeImeSink();
    });
    imeSink.addEventListener("input", () => {
      if (!imeSinkComposing && document.activeElement !== imeSink)
        drainImeSink();
    });
  } else if (!imeSinkComposing && !existing.textContent) {
    existing.textContent = "";
  }
  if (document.activeElement !== imeSink)
    imeSink?.focus();
};
var flushPendingKeys = (td) => {
  if (!focusRestoreArmed && !pendingKeys.length && !imeSink)
    return;
  const keys = pendingKeys.splice(0, pendingKeys.length);
  clearPendingImeTransfer();
  disarmFocusRestore();
  if (keys.length)
    replayKeys(td, keys);
  drainImeSink(td);
};
function reassertCaretNextFrame(td, place) {
  window.requestAnimationFrame(() => {
    if (!td.isConnected || document.activeElement !== td)
      return;
    if (isImeBusyCell(td))
      return;
    const sel = window.getSelection();
    if (sel && sel.rangeCount && td.contains(sel.getRangeAt(0).startContainer))
      return;
    place();
  });
}
var lastTableFocus = null;
var lastOutsidePointerAt = 0;
function isStealLikeFocus(dest, tableHost) {
  if (document.body.dataset.vtPopupOpen === "1" && dest?.closest?.(".vt-c-strip, .vt-a-strip"))
    return false;
  if (isImeSinkElement(dest))
    return true;
  if (!dest || dest === document.body)
    return true;
  if (tableHost.contains(dest))
    return false;
  return !!dest.closest?.(".cm-editor");
}
var lastTouchScrollAt = 0;
if (typeof document !== "undefined") {
  const markTouch = () => {
    lastTouchScrollAt = Date.now();
  };
  document.addEventListener("touchstart", markTouch, { passive: true, capture: true });
  document.addEventListener("touchmove", markTouch, { passive: true, capture: true });
  document.addEventListener("touchend", markTouch, { passive: true, capture: true });
  document.addEventListener("touchcancel", markTouch, { passive: true, capture: true });
}
var pendingScrollAnchor = null;
function noteScrollAnchor(el) {
  const scroller = el.closest(".cm-scroller") ?? el.closest(".markdown-preview-view, .markdown-reading-view");
  if (!scroller)
    return;
  pendingScrollAnchor = {
    host: el,
    scroller,
    scrollTop: scroller.scrollTop,
    offsetTop: el.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
    // 重渲染管线（含大文档/多表）可能持续数秒，放宽到 6s
    expires: Date.now() + 6e3
  };
}
function requestInitialFocus(r, c, expectSource) {
  pendingFocusRestore = { r, c, caretAtEnd: false, expires: Date.now() + 2500, expectSource, createdAt: Date.now() };
  startFocusPoll();
}
var focusRunnerLog = [];
var FOCUS_RUNNER_LOG_MAX = 12;
var focusPollTimer = null;
function startFocusPoll() {
  if (focusPollTimer !== null)
    return;
  focusPollTimer = window.setInterval(() => {
    const req = pendingFocusRestore;
    if (!req || req.expires === void 0 || Date.now() > req.expires) {
      if (focusPollTimer !== null) {
        window.clearInterval(focusPollTimer);
        focusPollTimer = null;
      }
      return;
    }
    if (req.expectSource === void 0)
      return;
    let cand = null;
    for (const ent of focusRunnerLog) {
      if (ent.source !== req.expectSource)
        continue;
      if (req.createdAt !== void 0 && ent.buildAt < req.createdAt)
        continue;
      if (!cand || ent.buildAt < cand.buildAt)
        cand = ent;
    }
    if (!cand)
      return;
    if (cand.runner(req.r, req.c, req.caretAtEnd, req.textOffset ?? null)) {
      pendingFocusRestore = null;
      if (focusPollTimer !== null) {
        window.clearInterval(focusPollTimer);
        focusPollTimer = null;
      }
    }
  }, 100);
}
function getActiveTableController() {
  return activeController ?? selectionOwner;
}
var selectionOwner = null;
var ghostMap = /* @__PURE__ */ new WeakMap();
function clearVisualSnapshot(el) {
  const g = ghostMap.get(el);
  if (g) {
    g.remove();
    ghostMap.delete(el);
  }
}
function preserveVisualSnapshot(el) {
  clearVisualSnapshot(el);
  if (!el.isConnected)
    return;
  const old = el.firstElementChild;
  if (!old || !old.classList.contains("vtable-container"))
    return;
  const r = old.getBoundingClientRect();
  if (r.width < 2 || r.height < 2)
    return;
  const ghost = old.cloneNode(true);
  ghost.classList.add("vt-ghost");
  ghost.setAttribute("aria-hidden", "true");
  for (const [p, v] of [
    ["position", "fixed"],
    ["left", `${r.left}px`],
    ["top", `${r.top}px`],
    ["width", `${r.width}px`],
    ["height", `${r.height}px`],
    ["margin", "0"],
    ["z-index", "999"],
    ["pointer-events", "none"],
    ["overflow", "hidden"],
    ["background", "var(--background-primary, #ffffff)"]
  ])
    ghost.style.setProperty(p, v);
  document.body.appendChild(ghost);
  ghostMap.set(el, ghost);
  window.setTimeout(() => clearVisualSnapshot(el), 600);
}
function renderBlock(source, el, toolbar, settings, sourcePath, resolveImage, onCommit, onConvertToMd, onConvertToHtml, onExitTable, onPickColor, onOpenLink, obsidianCommand, onConvertToChart) {
  installFocusNet();
  let builtFromHandover = false;
  {
    const inst = hostInstances.get(el);
    const composingNow = !!inst && isComposingWithin(el);
    if (inst?.clean && (Date.now() - inst.clean.at < CLEAN_SKIP_MS || composingNow) && el.isConnected && inst.live() && sameSource(inst.clean.source, source)) {
      pendingFocusRestore = null;
      disarmFocusRestore();
      inst.refresh();
      return;
    }
    if (composingNow && inst && el.isConnected && inst.live()) {
      pendingFocusRestore = null;
      disarmFocusRestore();
      inst.refresh();
      return;
    }
    if (inst) {
      const newest = inst.takeOver(source);
      if (hostInstances.get(el) !== inst)
        return;
      if (newest != null) {
        source = newest;
        builtFromHandover = true;
      } else if (inst.handedOver != null && sameSource(inst.handedOver, source))
        builtFromHandover = true;
    }
  }
  let pendingDirty = false;
  let gridStructureDirty = false;
  let lastCommittedSource = source;
  {
    const rawCommit = onCommit;
    onCommit = (out) => {
      pendingDirty = false;
      lastCommittedSource = out;
      if (pendingFocusRestore)
        armFocusRestore();
      rawCommit(out);
    };
  }
  const renderStart = Date.now();
  const renderId = ++renderSeq;
  let reviveRC = null;
  {
    const ae0 = document.activeElement;
    if (ae0 instanceof HTMLElement && el.contains(ae0)) {
      const td0 = ae0.closest("td");
      if (td0) {
        const r0 = parseInt(td0.dataset.vtR ?? "-1", 10);
        const c0 = parseInt(td0.dataset.vtC ?? "-1", 10);
        if (r0 >= 0 && c0 >= 0) {
          reviveRC = { r: r0, c: c0, off: null, end: null };
          if (isWysiwyg(td0)) {
            const sr0 = selectionSourceRange(td0);
            if (sr0)
              reviveRC = { r: r0, c: c0, off: sr0.a, end: sr0.b };
            else {
              const off0 = caretTextOffsetInTd(td0);
              if (off0 != null)
                reviveRC = { r: r0, c: c0, off: off0, end: null };
            }
          }
        }
      }
    }
  }
  preserveVisualSnapshot(el);
  el.empty();
  el.classList.add("vtable-container");
  el.closest(".cm-embed-block")?.addClass("vt-embedded");
  if (!pendingFocusRestore)
    toolbar.hideIfStale();
  const data = parseSource(source);
  const grid = data.rows;
  const modeBar = new ModeSwitcher(el);
  const wrap = el.createDiv({ cls: "vt-table-wrap" });
  const hasChartHeader = (grid[0] ?? []).some(
    (c) => (c?.t ?? "").trim() === "vbarchart" || (c?.t ?? "").trim() === "vline" || (c?.t ?? "").trim() === "vpie"
  );
  if (hasChartHeader) {
    const chartUid = `u${Math.random().toString(36).slice(2, 10)}`;
    el.dataset.vtChartUid = chartUid;
    const chartBtn = document.body.createDiv({ cls: "vt-chart-btn" });
    chartBtn.dataset.vtUid = chartUid;
    chartBtn.setAttribute("aria-label", t("\u8F6C\u6362\u4E3A\u56FE\u8868", "Convert to chart"));
    (0, import_obsidian5.setIcon)(chartBtn, "bar-chart-3");
    chartBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onConvertToChart(el);
    });
    const placeChartBtn = () => {
      const wr = wrap.getBoundingClientRect();
      const offscreen = wr.bottom < -4 || wr.top > window.innerHeight + 4 || wr.right < -4 || wr.left > window.innerWidth + 4;
      chartBtn.classList.toggle("vt-chart-hidden", offscreen);
      if (offscreen)
        return;
      const scroller = el.closest(".cm-scroller");
      const docTop = scroller ? scroller.getBoundingClientRect().top : 0;
      const docBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      chartBtn.style.left = `${Math.round(Math.min(wr.right + 6, window.innerWidth - 32))}px`;
      chartBtn.style.top = `${Math.round(Math.min(Math.max(wr.bottom - 26, docTop), docBottom - 28))}px`;
    };
    let disconnectedFrames = 0;
    const chartTick = () => {
      if (chartBtn.dataset.vtUid !== (el.dataset.vtChartUid ?? "")) {
        chartBtn.remove();
        return;
      }
      window.requestAnimationFrame(chartTick);
      if (!el.isConnected) {
        chartBtn.classList.add("vt-chart-hidden");
        disconnectedFrames++;
        if (disconnectedFrames > 600) {
          chartBtn.remove();
          return;
        }
        return;
      }
      disconnectedFrames = 0;
      if (!chartBtn.isConnected)
        document.body.appendChild(chartBtn);
      placeChartBtn();
    };
    window.requestAnimationFrame(chartTick);
  }
  const table = wrap.createEl("table", { cls: "vt" });
  table.dataset.vtSrcKey = hashSource(source);
  const tbody = table.createEl("tbody");
  const hsBar = el.createDiv({ cls: "vt-hs-bar" });
  hsBar.style.display = `none`;
  const hsTrack = hsBar.createDiv({ cls: "vt-hs-track" });
  hsTrack.createDiv({ cls: "vt-hs-thumb" });
  setupHsScrollBar(wrap, hsBar);
  if (settings.enableMiddleDragScroll) {
    let midPan = null;
    wrap.addEventListener("pointerdown", (e) => {
      if (e.button !== 1)
        return;
      e.preventDefault();
      midPan = { x: e.clientX, left: wrap.scrollLeft };
      wrap.addClass("vt-mid-panning");
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch {
      }
    });
    wrap.addEventListener("pointermove", (e) => {
      if (!midPan)
        return;
      e.preventDefault();
      wrap.scrollLeft = midPan.left - (e.clientX - midPan.x);
    });
    const endMidPan = (e) => {
      if (!midPan)
        return;
      midPan = null;
      wrap.removeClass("vt-mid-panning");
      try {
        wrap.releasePointerCapture(e.pointerId);
      } catch {
      }
    };
    wrap.addEventListener("pointerup", endMidPan);
    wrap.addEventListener("pointercancel", endMidPan);
    wrap.addEventListener("auxclick", (e) => {
      if (e.button === 1)
        e.preventDefault();
    });
  }
  const cellMap = [];
  let focusedR = 0;
  let focusedC = 0;
  let editing = false;
  let lastCaretRC = null;
  let lastCaretOffset = null;
  let lastCaretEnd = null;
  const toolbarAnchorCell = () => {
    if (document.body.dataset.vtPopupOpen !== "1")
      return null;
    const ae = document.activeElement;
    if (!(ae instanceof HTMLElement) || !ae.closest(".vt-c-strip, .vt-a-strip"))
      return null;
    const tc = toolbar.cellEl;
    return tc && tc.matches("td") && table.contains(tc) ? tc : null;
  };
  const captureCaret = (active) => {
    if (isWysiwyg(active)) {
      const sr = selectionSourceRange(active);
      if (sr)
        return { off: sr.a, end: sr.b };
      const off = caretSourceOffset(active);
      if (off != null)
        return { off, end: null };
    } else {
      const off = caretTextOffsetInTd(active);
      if (off != null)
        return { off, end: null };
    }
    if (toolbarAnchorCell() === active) {
      const ss = toolbar.getSavedSel();
      if (ss)
        return { off: ss.a, end: ss.b > ss.a ? ss.b : null };
    }
    return null;
  };
  const syncTableFocusCaret = (rr, cc) => {
    const f = lastTableFocus;
    if (f && f.host === el && f.r === rr && f.c === cc) {
      f.off = lastCaretOffset;
      f.end = lastCaretEnd;
    }
  };
  const flushActiveCell = () => {
    if (!shouldProjectDomIntoGrid(gridStructureDirty))
      return;
    let active = document.activeElement;
    if (!active?.matches("td") || !table.contains(active)) {
      active = toolbarAnchorCell();
      if (!active || !isWysiwyg(active))
        return;
    }
    const rr = parseInt(active.dataset.vtR ?? "-1", 10);
    const cc = parseInt(active.dataset.vtC ?? "-1", 10);
    if (rr < 0 || cc < 0)
      return;
    lastCaretRC = { r: rr, c: cc };
    const cap = captureCaret(active);
    lastCaretOffset = cap?.off ?? null;
    lastCaretEnd = cap?.end ?? null;
    syncTableFocusCaret(rr, cc);
    const html = normalizeCellHtml(stripRcHandles(isWysiwyg(active) ? projectSource(active) : active.innerHTML));
    grid[rr][cc].t = normalizeCellNewlines(html);
  };
  const handleOpenLink = (link) => {
    flushActiveCell();
    commit();
    onOpenLink(link);
  };
  const flushCommit = () => {
    if (!shouldProjectDomIntoGrid(gridStructureDirty))
      return;
    flushInputCommit(true);
    if (table.isConnected) {
      projectActiveCellNow();
      flushActiveCell();
      flushDiagZone();
    } else if (document.activeElement instanceof HTMLElement && document.activeElement.matches("td")) {
      const active = document.activeElement;
      const rr = parseInt(active.dataset.vtR ?? "-1", 10);
      const cc = parseInt(active.dataset.vtC ?? "-1", 10);
      if (rr >= 0 && cc >= 0 && grid[rr]?.[cc]) {
        const html = normalizeCellNewlines(normalizeCellHtml(stripRcHandles(isWysiwyg(active) ? projectSource(active) : active.innerHTML)));
        if (grid[rr][cc].t !== html) {
          grid[rr][cc].t = html;
          pendingDirty = true;
        }
      }
    }
    if (pendingDirty) {
      pendingDirty = false;
      commit();
    }
  };
  const flushDiagZone = () => {
    const z = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!z || !(z != null && z.instanceOf(Element)) || !z.classList.contains("vt-diag-zone") || !table.contains(z))
      return;
    const td = z.closest("td");
    if (!td)
      return;
    const p = tdCoords(td);
    const cell2 = grid[p.r]?.[p.c];
    if (!isDiag(cell2))
      return;
    writeDiagZoneText(td, z);
    const aTxt = td.dataset.vtDiagA ?? cell2.dg;
    const bTxt = td.dataset.vtDiagB ?? cell2.t;
    delete td.dataset.vtDiagA;
    delete td.dataset.vtDiagB;
    cell2.dg = aTxt;
    cell2.t = bTxt;
  };
  const commit = (keepFocus = false, caretAtEnd3 = false) => {
    if (keepFocus) {
      const sameCell = lastCaretRC?.r === focusedR && lastCaretRC?.c === focusedC && lastCaretOffset != null;
      pendingFocusRestore = {
        r: focusedR,
        c: focusedC,
        caretAtEnd: caretAtEnd3,
        textOffset: sameCell ? lastCaretOffset : null,
        textOffsetEnd: sameCell ? lastCaretEnd : null
      };
    }
    const out = serialize(data);
    {
      const tdEl = cellMap[focusedR]?.[focusedC];
      if (tdEl && tdEl.isConnected && document.activeElement === tdEl) {
        stashUndoForRebuild(tdEl, hashSource(out), focusedR, focusedC);
      }
    }
    lastCommittedSource = out;
    onCommit(out);
  };
  const projectActiveCellNow = () => {
    if (!shouldProjectDomIntoGrid(gridStructureDirty))
      return;
    let active = document.activeElement;
    if (!active?.matches("td") || !table.contains(active)) {
      active = toolbarAnchorCell();
      if (!active || !isWysiwyg(active))
        return;
    }
    const rr = parseInt(active.dataset.vtR ?? "-1", 10);
    const cc = parseInt(active.dataset.vtC ?? "-1", 10);
    if (rr < 0 || cc < 0 || !grid[rr]?.[cc])
      return;
    lastCaretRC = { r: rr, c: cc };
    const cap = captureCaret(active);
    lastCaretOffset = cap?.off ?? null;
    lastCaretEnd = cap?.end ?? null;
    syncTableFocusCaret(rr, cc);
    const html = normalizeCellNewlines(normalizeCellHtml(stripRcHandles(isWysiwyg(active) ? projectSource(active) : active.innerHTML)));
    if (grid[rr][cc].t !== html) {
      grid[rr][cc].t = html;
      pendingDirty = true;
    }
  };
  const INPUT_COMMIT_IDLE_MS = 300;
  const INPUT_COMMIT_MAX_WAIT_MS = 1e3;
  let inputCommitTimer = null;
  let inputCommitFirstAt = 0;
  const isFocusedInEditableCell = () => {
    const ae = document.activeElement;
    if (!(ae instanceof HTMLElement) || !table.contains(ae))
      return false;
    const td = ae.matches("td") ? ae : ae.closest("td");
    if (!td)
      return false;
    return isWysiwyg(td) || ae.getAttribute?.("contenteditable") === "true" || ae.isContentEditable === true;
  };
  const flushInputCommit = (force = false) => {
    if (inputCommitTimer != null) {
      window.clearTimeout(inputCommitTimer);
      inputCommitTimer = null;
    }
    if (!table.isConnected || !shouldProjectDomIntoGrid(gridStructureDirty)) {
      inputCommitFirstAt = 0;
      return;
    }
    const inComp = !!(imeSink && imeSinkComposing) || isStrictComposingWithin(table);
    const focusInEditableCell = isFocusedInEditableCell();
    const focusInImeSink = isImeSinkElement(document.activeElement);
    if (shouldHoldAutoSaveWhileEditing({ force, focusInEditableCell, focusInImeSink })) {
      projectActiveCellNow();
      inputCommitFirstAt = 0;
      return;
    }
    const typingActive = inComp || isTypingActiveWithin(table);
    if (inComp || !force && shouldDeferInputCommit(false, typingActive)) {
      projectActiveCellNow();
      const delay = getDeferDelayMs(table, INPUT_COMMIT_IDLE_MS);
      inputCommitTimer = window.setTimeout(() => {
        inputCommitTimer = null;
        flushInputCommit(false);
      }, delay);
      return;
    }
    inputCommitFirstAt = 0;
    projectActiveCellNow();
    const next = serialize(data);
    if (next === lastCommittedSource) {
      pendingDirty = false;
      return;
    }
    pendingDirty = false;
    markClean(next);
    commit(true);
  };
  const queueInputCommit = () => {
    if (!shouldProjectDomIntoGrid(gridStructureDirty))
      return;
    projectActiveCellNow();
    const inComp = !!(imeSink && imeSinkComposing) || isStrictComposingWithin(table);
    const focusInEditableCell = isFocusedInEditableCell();
    const focusInImeSink = isImeSinkElement(document.activeElement);
    if (shouldHoldAutoSaveWhileEditing({ force: false, focusInEditableCell, focusInImeSink })) {
      if (inputCommitTimer != null) {
        window.clearTimeout(inputCommitTimer);
        inputCommitTimer = null;
      }
      inputCommitFirstAt = 0;
      return;
    }
    const now = Date.now();
    if (inputCommitFirstAt === 0)
      inputCommitFirstAt = now;
    const defer = shouldDeferInputCommit(inComp, isTypingActiveWithin(table));
    if (!defer && now - inputCommitFirstAt >= INPUT_COMMIT_MAX_WAIT_MS) {
      flushInputCommit(false);
      return;
    }
    if (inputCommitTimer != null)
      window.clearTimeout(inputCommitTimer);
    const delay = defer ? getDeferDelayMs(table, INPUT_COMMIT_IDLE_MS) : INPUT_COMMIT_IDLE_MS;
    inputCommitTimer = window.setTimeout(() => {
      inputCommitTimer = null;
      flushInputCommit(false);
    }, delay);
  };
  const applyFocusRestore = (dr, dc, resetCaret) => {
    if (!table.contains(document.activeElement) && !toolbarAnchorCell()) {
      pendingFocusRestore = null;
      return;
    }
    const sameCell = !resetCaret && dr === 0 && dc === 0 && lastCaretRC?.r === focusedR && lastCaretRC?.c === focusedC && lastCaretOffset != null;
    pendingFocusRestore = {
      r: focusedR + dr,
      c: focusedC + dc,
      caretAtEnd: false,
      textOffset: sameCell ? lastCaretOffset : null,
      textOffsetEnd: sameCell ? lastCaretEnd : null
    };
  };
  const shiftRestore = (deltasR, deltasC, resetCaret = false) => {
    if (!table.contains(document.activeElement)) {
      pendingFocusRestore = null;
      return;
    }
    let r = focusedR;
    let c = focusedC;
    let removed = resetCaret;
    if (deltasR) {
      const s = shiftIndex(focusedR, deltasR);
      if (s < 0) {
        removed = true;
        r = Math.min(focusedR, grid.length - 1);
      } else
        r = s;
    }
    if (deltasC) {
      const s = shiftIndex(focusedC, deltasC);
      if (s < 0) {
        removed = true;
        c = Math.min(focusedC, (grid[0]?.length ?? 1) - 1);
      } else
        c = s;
    }
    const sameCell = !removed && r === focusedR && c === focusedC && lastCaretRC?.r === focusedR && lastCaretRC?.c === focusedC && lastCaretOffset != null;
    pendingFocusRestore = { r, c, caretAtEnd: false, textOffset: sameCell ? lastCaretOffset : null };
  };
  const rerenderMode = () => {
    applyModeStyles(wrap, table, data, hsBar);
    bindRcResizeHandles(table, data, editing, () => {
      pendingFocusRestore = { r: focusedR, c: focusedC, caretAtEnd: false };
      flushActiveCell();
      onCommit(serialize(data));
    }, settings.enableRcScale, settings.rcMinColWidth, settings.rcMinRowHeight);
    bindRowColDrag(table, data, wrap, editing, {
      getFocused: () => ({ r: focusedR, c: focusedC }),
      selectCells: (rects, additive) => {
        if (!additive)
          clearSelection();
        for (const rc of rects)
          selRects.push(normalizeSelRect(rc, grid, anchorIndex));
        renderSel();
      },
      getSelection: () => selRects,
      sortEnabled: () => settings.enableSortBar,
      onDragStart: () => flushActiveCell(),
      onMutate: (focus) => {
        pendingFocusRestore = focus ? { r: focus.r, c: focus.c, caretAtEnd: false } : { r: focusedR, c: focusedC, caretAtEnd: false };
        gridStructureDirty = true;
        pendingDirty = false;
        onCommit(serialize(data));
      }
    });
  };
  const placeCaret = (td, atEnd) => {
    const sel = window.getSelection();
    if (!sel)
      return;
    const range = document.createRange();
    range.selectNodeContents(td);
    range.collapse(!atEnd);
    sel.removeAllRanges();
    sel.addRange(range);
  };
  const focusCell = (r, c, caretAtEnd3 = false, textOffset = null, textOffsetEnd = null) => {
    if (r < 0 || r >= grid.length || c < 0 || c >= (grid[0]?.length ?? 0))
      return false;
    if (!visible(grid[r][c]))
      return false;
    const td = cellMap[r]?.[c];
    if (!td)
      return false;
    td.focus();
    focusedR = r;
    focusedC = c;
    if (isDiag(grid[r][c]))
      return true;
    const place = () => {
      if (textOffset != null && textOffsetEnd != null && textOffsetEnd > textOffset && isWysiwyg(td)) {
        setRangeAtSourceOffsets(td, textOffset, textOffsetEnd);
      } else if (textOffset != null)
        placeCaretAtTextOffset(td, textOffset);
      else
        placeCaret(td, caretAtEnd3);
    };
    place();
    {
      const f = lastTableFocus;
      if (f && f.host === el && f.r === r && f.c === c) {
        f.off = textOffset ?? null;
        f.end = textOffsetEnd ?? null;
      }
    }
    if (import_obsidian5.Platform.isIosApp) {
      window.requestAnimationFrame(() => {
        if (td.isConnected && document.activeElement === td && !isImeBusyCell(td))
          place();
      });
    } else {
      reassertCaretNextFrame(td, place);
    }
    return true;
  };
  const moveFocus = (dr, dc) => {
    let r = focusedR + dr;
    let c = focusedC + dc;
    const maxR = grid.length;
    const maxC = grid[0]?.length ?? 0;
    while (r >= 0 && r < maxR && c >= 0 && c < maxC) {
      if (visible(grid[r][c]) && cellMap[r]?.[c]) {
        return focusCell(r, c, dc < 0 || dr < 0);
      }
      r += dr;
      c += dc;
    }
    return false;
  };
  const setMode = (mode) => {
    if (data.mode === mode)
      return;
    flushActiveCell();
    clearSelection();
    if (mode === "RC" && data.colWidths === void 0) {
      const cols = grid[0]?.length ?? 0;
      data.colWidths = [];
      const firstRow = tbody.querySelector("tr");
      if (firstRow) {
        for (let c = 0; c < cols; c++) {
          const td = Array.from(firstRow.querySelectorAll("td")).find((cell2) => parseInt(cell2.dataset.vtC ?? "-1", 10) === c);
          data.colWidths[c] = td ? Math.max(120, td.offsetWidth) : 120;
        }
      }
    }
    data.mode = mode;
    modeBar.setActive(mode);
    pendingFocusRestore = { r: focusedR, c: focusedC, caretAtEnd: false };
    onCommit(serialize(data));
  };
  const showEditingUi = () => {
    if (!table.closest(".cm-editor"))
      return;
    const wasEditing = editing;
    deactivateOtherTables(el);
    editing = true;
    el.addClass("vt-editing");
    applyTableStyle();
    if (settings.enableModeSwitcher) {
      modeBar.show(data.mode);
    }
    if (!wasEditing)
      rerenderMode();
    updateEdgeBars();
    startScrollClamp();
  };
  const hideEditingUi = () => {
    editing = false;
    el.removeClass("vt-editing");
    stopScrollClamp();
    modeBar.hide();
    rerenderMode();
    applyTableStyle();
    if (activeController?.moveCell === controller.moveCell)
      activeController = null;
  };
  const registryEntry = {
    owner: el,
    deactivate: () => {
      if (!editing)
        return;
      hideEditingUi();
      const tc = toolbar.cellEl;
      if (!tc || table.contains(tc))
        toolbar.hide();
    }
  };
  editingRegistry.add(registryEntry);
  const registryObserver = new ResizeObserver(() => {
    if (!el.isConnected) {
      editingRegistry.delete(registryEntry);
      liveControllers.delete(controller);
      registryObserver.disconnect();
    }
  });
  registryObserver.observe(el);
  let clampRaf = null;
  let clampLast = 0;
  const stopScrollClamp = () => {
    if (clampRaf !== null) {
      window.cancelAnimationFrame(clampRaf);
      clampRaf = null;
    }
  };
  const startScrollClamp = () => {
    if (clampRaf !== null)
      return;
    const tick = (t2) => {
      if (!el.isConnected) {
        clampRaf = null;
        return;
      }
      clampRaf = window.requestAnimationFrame(tick);
      if (t2 - clampLast < 120)
        return;
      clampLast = t2;
      if (Date.now() - lastTouchScrollAt < 800)
        return;
      const vw = wrap.clientWidth;
      const cap = Math.max(0, Math.min(
        wrap.scrollWidth - vw,
        Math.round(table.getBoundingClientRect().width) - vw + 16
      ));
      if (wrap.scrollLeft > cap)
        wrap.scrollLeft = cap;
    };
    clampRaf = window.requestAnimationFrame(tick);
  };
  const applyTableStyle = () => {
    const style = editing ? null : effTblStyle(data, settings);
    el.removeClass("vt-tbl-three", "vt-tbl-noline", "vt-tbl-hline");
    wrap.classList.remove("vt-tbl-three", "vt-tbl-noline", "vt-tbl-hline");
    if (style)
      wrap.classList.add(`vt-tbl-${style}`);
    table.querySelectorAll("td.vt-zebra-tint").forEach((td) => {
      td.classList.remove("vt-zebra-tint");
      td.style.background = ``;
      td.style.color = ``;
    });
    if (editing)
      return;
    if (effZebra(data, settings)) {
      const tint = zebraTintOf(settings, el);
      const hdrSuppressed = (grid[0] ?? []).some((cd) => cd && visible(cd) && cd.rs > 1);
      const hdrActive = (settings.headerStyle ?? "none") !== "none" && !data.noHeaderBg && !hdrSuppressed;
      const base = hdrActive ? 2 : 0;
      const rows = table.querySelectorAll("tbody tr");
      rows.forEach((tr, i) => {
        if ((i - base) % 2 !== 0)
          return;
        tr.querySelectorAll("td").forEach((td) => {
          if (td.style.background)
            return;
          td.classList.add("vt-zebra-tint");
          td.style.background = tint.bg;
          if (tint.fg)
            td.style.color = tint.fg;
        });
      });
    }
  };
  modeBar.setHandler(setMode);
  const anchorIndex = buildAnchorIndex(grid);
  const selOverlay = new SelOverlay(wrap, table);
  let selRects = [];
  let selGesture = null;
  let lastTap = null;
  let gestureMove = null;
  let gestureUp = null;
  const tdCoords = (td) => ({
    r: parseInt(td.dataset.vtR ?? "-1", 10),
    c: parseInt(td.dataset.vtC ?? "-1", 10)
  });
  const normCell = (r, c) => normalizeSelRect({ r1: r, c1: c, r2: r, c2: c }, grid, anchorIndex);
  const normRange = (r1, c1, r2, c2) => normalizeSelRect({
    r1: Math.min(r1, r2),
    c1: Math.min(c1, c2),
    r2: Math.max(r1, r2),
    c2: Math.max(c1, c2)
  }, grid, anchorIndex);
  const renderSel = (extra) => {
    const hasSel = selRects.length > 0 || !!extra;
    wrap.classList.toggle("vt-has-sel", hasSel);
    if (hasSel) {
      const dom = window.getSelection();
      if (dom && !dom.isCollapsed && dom.rangeCount > 0 && table.contains(dom.getRangeAt(0).startContainer)) {
        dom.removeAllRanges();
      }
      if (activeCompactMenu?.autoOpened)
        closeCompactCellMenu();
    }
    if (selRects.length)
      selectionOwner = controller;
    else if (!extra && selectionOwner === controller)
      selectionOwner = null;
    selOverlay.update(extra ? [...selRects, extra] : selRects, cellMap);
    syncFillHandle();
    sortBar.sync();
    refreshRowColDrag();
    if (selRects.length)
      ensureSelectionBar();
  };
  const clearSelection = () => {
    const had = selRects.length > 0;
    selRects = [];
    selGesture = null;
    pendingSelectionRestore = null;
    renderSel();
    if (had && editing && !table.contains(document.activeElement)) {
      toolbar.hide();
      hideEditingUi();
    }
  };
  const commitKeepingSelection = () => {
    if (selRects.length && !pendingSelectionRestore) {
      const now = Date.now();
      pendingSelectionRestore = {
        rects: selRects.slice(),
        source: serialize(data),
        path: sourcePath,
        at: now,
        expires: now + 6e4
      };
    }
    commit();
  };
  let popupSettleTimer = null;
  const schedulePopupSettle = (td, r, c) => {
    if (popupSettleTimer !== null)
      window.clearTimeout(popupSettleTimer);
    const tick = () => {
      popupSettleTimer = null;
      if (!table.isConnected)
        return;
      if (document.body.dataset.vtPopupOpen === "1") {
        popupSettleTimer = window.setTimeout(tick, 150);
        return;
      }
      if (table.contains(document.activeElement))
        return;
      if (lastTableFocus?.host === el)
        lastTableFocus = null;
      if (pendingDirty) {
        pendingDirty = false;
        const out = serialize(data);
        if (out !== lastCommittedSource) {
          lastCommittedSource = out;
          onCommit(out);
        }
      }
      if (!table.isConnected || table.contains(document.activeElement))
        return;
      const cell2 = grid[r]?.[c];
      if (cell2 && isWysiwyg(td)) {
        exitWysiwyg(td);
        populateCell(td, cell2.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
        td.dataset.vtView = "view";
        scheduleMathRender(td);
      }
      if (toolbar.cellEl === td)
        toolbar.hide();
      hideEditingUi();
      updateEdgeBars();
    };
    popupSettleTimer = window.setTimeout(tick, 150);
  };
  const sortBar = new SortBar({
    hostEl: () => el,
    tableEl: () => table,
    getRects: () => selRects,
    cellTd: (r, c) => cellMap[r]?.[c] ?? null,
    grid: () => grid,
    data: () => data,
    anchorIndex: () => anchorIndex,
    flushActive: () => flushActiveCell(),
    enabled: () => settings.enableSortBar,
    renderId: () => renderId,
    pendingRestore: () => !!pendingSelectionRestore,
    fullRow: () => settings.enableSortFullRow,
    applySort: (apply, allDone) => {
      flushActiveCell();
      const before = serialize(data);
      apply();
      const act0 = document.activeElement;
      if (act0 && act0.instanceOf(HTMLElement) && act0.tagName === "TD" && isWysiwyg(act0) && table.contains(act0)) {
        const rr0 = parseInt(act0.dataset.vtR ?? "-1", 10);
        const cc0 = parseInt(act0.dataset.vtC ?? "-1", 10);
        const cd0 = grid[rr0]?.[cc0];
        if (cd0 && projectSource(act0) !== cd0.t)
          resyncCellFromSource(act0, cd0.t);
      }
      const after = serialize(data);
      if (after === before) {
        if (allDone)
          clearSelection();
        return;
      }
      const act = document.activeElement;
      if (act?.matches("td") && table.contains(act)) {
        const rr = parseInt(act.dataset.vtR ?? "-1", 10);
        const cc = parseInt(act.dataset.vtC ?? "-1", 10);
        if (rr >= 0 && cc >= 0)
          pendingFocusRestore = { r: rr, c: cc, caretAtEnd: true };
      }
      if (allDone) {
        pendingSelectionRestore = null;
      } else {
        const now = Date.now();
        pendingSelectionRestore = {
          rects: selRects.slice(),
          source: after,
          path: sourcePath,
          at: now,
          expires: now + 3e5
          // 5 分钟：覆盖"中途停顿再继续"的正常节奏
        };
      }
      onCommit(after);
    }
  });
  const mobileFillOff = (import_obsidian5.Platform.isMobile || import_obsidian5.Platform.isTablet) && !settings.enableMobileFillHandle;
  let fillHandle = !settings.enableFillHandle || mobileFillOff ? null : new FillHandle({
    cellTd: (r, c) => cellMap[r]?.[c] ?? null,
    cellValue: (r, c) => grid[r]?.[c]?.t ?? "",
    cellVisible: (r, c) => visible(grid[r]?.[c] ?? null),
    flushActive: () => flushActiveCell(),
    applyFill: (writes, anchor) => {
      for (const w of writes) {
        const cd = grid[w.r]?.[w.c];
        if (cd)
          cd.t = w.v;
      }
      if (anchor)
        pendingFocusRestore = { r: anchor.r, c: anchor.c, caretAtEnd: false };
      onCommit(serialize(data));
      clearSelection();
    }
  });
  const syncFillHandle = () => {
    if (!fillHandle)
      return;
    if (!settings.enableFillHandle) {
      fillHandle.hide();
      return;
    }
    let a = null;
    if (selRects.length === 1 && selRects[0].r1 === selRects[0].r2 && selRects[0].c1 === selRects[0].c2) {
      a = { r: selRects[0].r1, c: selRects[0].c1 };
    } else if (!selRects.length) {
      const active = document.activeElement;
      if (active?.matches("td") && table.contains(active)) {
        const p = tdCoords(active);
        if (p.r >= 0 && p.c >= 0)
          a = p;
      }
    }
    if (a && isDiag(grid[a.r]?.[a.c]))
      a = null;
    if (a)
      fillHandle.showAt(a.r, a.c);
    else
      fillHandle.hide();
  };
  table.addEventListener("focusin", () => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(syncFillHandle));
  });
  const flushPendingOnLeave = () => {
    if (!shouldProjectDomIntoGrid(gridStructureDirty) || !el.isConnected)
      return;
    projectActiveCellNow();
    flushDiagZone();
    if (inputCommitTimer != null) {
      window.clearTimeout(inputCommitTimer);
      inputCommitTimer = null;
    }
    inputCommitFirstAt = 0;
    if (!pendingDirty)
      return;
    const next = serialize(data);
    if (next === lastCommittedSource) {
      pendingDirty = false;
      return;
    }
    pendingDirty = false;
    commit(false);
  };
  let pardonRibbon = false;
  const onOutsidePointer = (e) => {
    if (!el.isConnected) {
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      return;
    }
    const t2 = e.target;
    const isRibbon = !!(t2 && !el.contains(t2) && t2.closest?.(".workspace-ribbon"));
    pardonRibbon = isRibbon;
    const isVtableUi = !!t2?.closest?.(".vt-bar, .vt-bottom-bar, .vt-c-strip, .vt-a-strip, .vt-pop-menu, .vt-drag-grip, .vt-ghost, .vt-sort-pill, .vt-edge-bar, .vt-fill-handle, .vt-fill-dots, .vt-fill-menu, .vt-rc-handle, .menu, .modal, .modal-container, .suggestion-container, .prompt");
    const isAnyTable = !!t2?.closest?.(".vtable-container");
    const inEditor = !!t2?.closest?.(".cm-editor");
    if (!t2 || el.contains(t2))
      return;
    if (shouldFlushOnOutsidePointer({ inEditor, isVtableUi, isAnyTable })) {
      flushPendingOnLeave();
    }
    if (isVtableUi || isRibbon)
      return;
    if (isAnyTable)
      return;
    lastOutsidePointerAt = Date.now();
    clearSelection();
    closeCompactCellMenu();
    toolbar.hide();
  };
  document.addEventListener("pointerdown", onOutsidePointer, true);
  const onVisibilityFlush = () => {
    if (!el.isConnected) {
      document.removeEventListener("visibilitychange", onVisibilityFlush);
      window.removeEventListener("pagehide", onPageHideFlush);
      return;
    }
    if (document.visibilityState === "hidden") {
      flushCommit();
    }
  };
  const onPageHideFlush = () => {
    if (!el.isConnected) {
      document.removeEventListener("visibilitychange", onVisibilityFlush);
      window.removeEventListener("pagehide", onPageHideFlush);
      return;
    }
    flushCommit();
  };
  document.addEventListener("visibilitychange", onVisibilityFlush);
  window.addEventListener("pagehide", onPageHideFlush);
  let lastSelDeleteAt = 0;
  const onStructDeleteKey = (e) => {
    if (!el.isConnected) {
      document.removeEventListener("keydown", onStructDeleteKey, true);
      return;
    }
    if (e.isComposing)
      return;
    const isDel = e.key === "Delete" || compatKeyCode(e) === 46;
    const isMacDel = e.key === "Backspace" && e.metaKey;
    if (!isDel && !isMacDel)
      return;
    if (!(e.ctrlKey || e.metaKey))
      return;
    if (!selRects.length)
      return;
    const rawOf = (rc) => ({
      c1: rc.rawC1 ?? rc.c1,
      c2: rc.rawC2 ?? rc.c2,
      r1: rc.rawR1 ?? rc.r1,
      r2: rc.rawR2 ?? rc.r2
    });
    const isFullRow = selRects.every((rc) => {
      const w = rawOf(rc);
      return w.c1 === 0 && w.c2 === colCount(grid) - 1;
    });
    const isFullCol = selRects.every((rc) => {
      const w = rawOf(rc);
      return w.r1 === 0 && w.r2 === grid.length - 1;
    });
    e.preventDefault();
    e.stopPropagation();
    lastSelDeleteAt = Date.now();
    if (!isFullRow && !isFullCol) {
      new import_obsidian5.Notice("\u4EC5\u652F\u6301\u6574\u884C\u6216\u6574\u5217\u9009\u533A\u7684\u5220\u9664\uFF08Ctrl+Delete\uFF09");
      clearSelection();
      return;
    }
    if (isFullRow)
      selOps.delRows();
    else
      selOps.delCols();
  };
  document.addEventListener("keydown", onStructDeleteKey, true);
  const buildSelMarkdown = (rects) => {
    if (!rects.length)
      return "";
    const b = unionSelBounds(rects);
    const esc = (s) => s.replace(/<br\s*\/?>/gi, "<br>").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
    const lines = [];
    for (let r = b.r1; r <= b.r2; r++) {
      const cells = [];
      for (let c = b.c1; c <= b.c2; c++) {
        const cd = grid[r]?.[c];
        cells.push(esc((cd ? cd.t : "").trim()));
      }
      lines.push("| " + cells.join(" | ") + " |");
    }
    const nCols = b.c2 - b.c1 + 1;
    lines.splice(1, 0, "| " + Array(nCols).fill("---").join(" | ") + " |");
    return lines.join("\n");
  };
  const pasteGridRows = (r0, c0, rows, extend) => {
    if (!rows.length)
      return false;
    flushActiveCell();
    let maxCols = 0;
    for (const row of rows)
      maxCols = Math.max(maxCols, row.length);
    if (extend) {
      const needR = r0 + rows.length - grid.length;
      const needC = c0 + maxCols - colCount(grid);
      if (needR > 0) {
        insertRowsBelow(grid, grid.length - 1, needR);
        noteInsertedRows(data, grid.length - needR, needR, settings.defaultRowHeight);
      }
      if (needC > 0) {
        insertColsRight(grid, colCount(grid) - 1, needC);
        noteInsertedCols(data, colCount(grid) - needC, needC, settings.defaultColWidth);
      }
    }
    for (let dr = 0; dr < rows.length; dr++) {
      for (let dc = 0; dc < rows[dr].length; dc++) {
        const rr = r0 + dr, cc = c0 + dc;
        if (rr >= grid.length || cc >= colCount(grid))
          continue;
        const cd = grid[rr][cc];
        if (!visible(cd))
          continue;
        cd.t = rows[dr][dc];
      }
    }
    onCommit(serialize(data));
    return true;
  };
  const onGridPasteKey = (e) => {
    if (!el.isConnected) {
      document.removeEventListener("keydown", onGridPasteKey, true);
      return;
    }
    if (e.isComposing)
      return;
    const ae = document.activeElement;
    if (!ae || !el.contains(ae))
      return;
    if (!(e.key === "v" || e.key === "V" || compatKeyCode(e) === 86))
      return;
    if (!(e.ctrlKey || e.metaKey) || !e.altKey)
      return;
    e.preventDefault();
    e.stopPropagation();
    const tr = focusedR, tc = focusedC;
    navigator.clipboard?.readText?.().then((text) => {
      if (!table.isConnected)
        return;
      const md = parseMarkdownTable(text ?? "");
      if (!md)
        return;
      pasteGridRows(tr, tc, md, true);
      clearSelection();
    }).catch(() => {
    });
  };
  document.addEventListener("keydown", onGridPasteKey, true);
  const trySelDelete = () => {
    if (!selRects.length)
      return;
    lastSelDeleteAt = Date.now();
    selOps.clearContent();
  };
  const isSelDeleteKey = (e) => e.key === "Delete" || e.key === "Backspace" || compatKeyCode(e) === 46 || compatKeyCode(e) === 8;
  const onSelKeyDown = (e) => {
    if (!el.isConnected) {
      document.removeEventListener("keydown", onSelKeyDown, true);
      document.removeEventListener("keyup", onSelKeyUp, true);
      return;
    }
    if (e.isComposing)
      return;
    if (!selRects.length)
      return;
    const kt = e.target;
    if (kt && !table.contains(kt) && kt.closest?.(".modal-container, .suggestion-container, .menu, .prompt"))
      return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "c" || e.key === "C" || compatKeyCode(e) === 67)) {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(buildSelMarkdown(selRects));
      return;
    }
    if (!isSelDeleteKey(e))
      return;
    if (e.ctrlKey || e.metaKey || e.altKey)
      return;
    e.preventDefault();
    e.stopPropagation();
    trySelDelete();
  };
  const onSelKeyUp = (e) => {
    if (!el.isConnected)
      return;
    if (e.isComposing)
      return;
    if (!selRects.length)
      return;
    const ku = e.target;
    if (ku && !table.contains(ku) && ku.closest?.(".modal-container, .suggestion-container, .menu, .prompt"))
      return;
    if (!isSelDeleteKey(e))
      return;
    if (e.ctrlKey || e.metaKey || e.altKey)
      return;
    if (Date.now() - lastSelDeleteAt < 250)
      return;
    trySelDelete();
  };
  document.addEventListener("keydown", onSelKeyDown, true);
  document.addEventListener("keyup", onSelKeyUp, true);
  table.addEventListener("focusout", (e) => {
    if (!selRects.length)
      return;
    if (pendingFocusRestore || pendingSelectionRestore && (!table.isConnected || Date.now() - pendingSelectionRestore.at < 1e3))
      return;
    const related = e.relatedTarget;
    if (related && (el.contains(related) || related.closest(".vt-bar, .vt-bottom-bar, .vt-c-strip, .vt-a-strip, .vt-pop-menu, .vt-drag-grip, .vt-ghost, .vt-sort-pill, .menu, .modal, .modal-container, .suggestion-container, .workspace-ribbon, .prompt")))
      return;
    if (!related && pardonRibbon) {
      pardonRibbon = false;
      return;
    }
    clearSelection();
  });
  const tdFromPoint = (x, y) => {
    const hit = document.elementFromPoint(x, y);
    const td = hit?.closest?.("td");
    return td && table.contains(td) ? td : null;
  };
  const detachGesture = () => {
    if (gestureMove)
      window.removeEventListener("pointermove", gestureMove);
    if (gestureUp) {
      window.removeEventListener("pointerup", gestureUp);
      window.removeEventListener("pointercancel", gestureUp);
    }
    gestureMove = null;
    gestureUp = null;
  };
  const startGesture = (originR, originC) => {
    detachGesture();
    selGesture = { originR, originC, liveR: originR, liveC: originC };
    gestureMove = (e) => {
      if (!selGesture)
        return;
      const td = tdFromPoint(e.clientX, e.clientY);
      if (td) {
        const { r, c } = tdCoords(td);
        if (r !== selGesture.liveR || c !== selGesture.liveC) {
          selGesture.liveR = r;
          selGesture.liveC = c;
          renderSel(normRange(selGesture.originR, selGesture.originC, r, c));
        }
      }
      const dom = window.getSelection();
      if (dom && !dom.isCollapsed)
        dom.removeAllRanges();
      e.preventDefault();
    };
    gestureUp = () => {
      if (selGesture) {
        const { originR: originR2, originC: originC2, liveR, liveC } = selGesture;
        selGesture = null;
        selRects.push(normRange(originR2, originC2, liveR, liveC));
        renderSel();
      }
      detachGesture();
    };
    window.addEventListener("pointermove", gestureMove);
    window.addEventListener("pointerup", gestureUp);
    window.addEventListener("pointercancel", gestureUp);
  };
  let hadTextSelBeforeTap = false;
  const isPointOnCellText = (td, x, y) => {
    try {
      const rects = [];
      const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      let node;
      while (node = walker.nextNode()) {
        if (!node.nodeValue || !node.nodeValue.trim())
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width > 0.5 && r.height > 0.5)
            rects.push(r);
        }
      }
      for (const el2 of Array.from(td.querySelectorAll('img, input[type="checkbox"]'))) {
        const r = el2.getBoundingClientRect();
        if (r.width > 0.5 && r.height > 0.5)
          rects.push(r);
      }
      if (!rects.length)
        return false;
      return isPointInRects(rects, x, y, 4);
    } catch {
      return false;
    }
  };
  wrap.addEventListener("pointerdown", (e) => {
    if (e.button !== 0)
      return;
    const dom = window.getSelection();
    hadTextSelBeforeTap = !!(dom && !dom.isCollapsed && dom.rangeCount > 0 && table.contains(dom.getRangeAt(0).startContainer));
  }, true);
  wrap.addEventListener("pointerup", (e) => {
    if (e.button !== 0)
      return;
    if (selGesture)
      return;
    const target = e.target instanceof Element ? e.target : null;
    const td = target?.closest("td");
    if (!td || !table.contains(td))
      return;
    const { r, c } = tdCoords(td);
    if (r < 0 || c < 0)
      return;
    const now = performance.now();
    if (lastTap && now - lastTap.t < 350 && Math.abs(e.clientX - lastTap.x) < 30 && Math.abs(e.clientY - lastTap.y) < 30 && lastTap.r === r && lastTap.c === c) {
      lastTap = null;
      const hitText = isPointOnCellText(td, e.clientX, e.clientY);
      if (!shouldSelectCellOnDoubleTap({ hitText, hadTextSelectionBeforeTap: hadTextSelBeforeTap })) {
        return;
      }
      const dom = window.getSelection();
      if (dom && !dom.isCollapsed)
        dom.removeAllRanges();
      selRects.push(normCell(r, c));
      renderSel();
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY, r, c };
  });
  const rangeNums = (a, b) => {
    const out = [];
    for (let v = a; v <= b; v++)
      out.push(v);
    return out;
  };
  const selRowCount = (rects) => {
    const s = /* @__PURE__ */ new Set();
    for (const rc of rects)
      for (let r = rc.r1; r <= rc.r2; r++)
        s.add(r);
    return s.size;
  };
  const selColCount = (rects) => {
    const s = /* @__PURE__ */ new Set();
    for (const rc of rects)
      for (let c = rc.c1; c <= rc.c2; c++)
        s.add(c);
    return s.size;
  };
  const forEachSelectedAnchor = (rects, fn) => {
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
        if (!visible(grid[r][c]))
          continue;
        if (!rects.some((rc) => rectContains(rc, r, c)))
          continue;
        fn(r, c);
      }
    }
  };
  const effectiveRects = () => {
    if (selRects.length)
      return selRects;
    const active = document.activeElement;
    if (!active?.matches("td") || !table.contains(active))
      return null;
    const r = parseInt(active.dataset.vtR ?? "-1", 10);
    const c = parseInt(active.dataset.vtC ?? "-1", 10);
    if (r < 0 || c < 0)
      return null;
    return [{ r1: r, c1: c, r2: r, c2: c }];
  };
  const commitSel = (mutate, restore, restoreFocus) => {
    const rects = effectiveRects();
    if (!rects)
      return;
    const isFallback = rects !== selRects;
    flushActiveCell();
    const before = serialize(data);
    const snapshot = rects.slice();
    mutate(snapshot);
    const after = serialize(data);
    if (after === before)
      return;
    pendingSelectionRestore = null;
    if (restoreFocus && !isFallback)
      restoreFocus(snapshot);
    else
      applyFocusRestore(0, 0, false);
    onCommit(after);
    clearSelection();
  };
  const restoreSelEnd = (rects) => {
    if (!table.contains(document.activeElement)) {
      pendingFocusRestore = null;
      return;
    }
    let rMax = -1, cMax = -1;
    for (const rc of rects) {
      for (let r = rc.r1; r <= rc.r2; r++) {
        for (let c = rc.c1; c <= rc.c2; c++) {
          if (r > rMax || r === rMax && c > cMax) {
            rMax = r;
            cMax = c;
          }
        }
      }
    }
    const anchor = rMax >= 0 ? anchorIndex.get(`${rMax},${cMax}`) : void 0;
    pendingFocusRestore = anchor ? { r: anchor.r, c: anchor.c, caretAtEnd: true, textOffset: null } : { r: focusedR, c: focusedC, caretAtEnd: false, textOffset: null };
  };
  const selOps = {
    get rects() {
      return selRects;
    },
    insRowAbove: () => commitSel((rects) => {
      let offset = 0;
      for (const run of runsFromRects(rects, "rows")) {
        const n = run.end - run.start + 1;
        insertRowsAbove(grid, run.start + offset, n);
        offset += n;
      }
    }, false, (rects) => shiftRestore(
      runsFromRects(rects, "rows").map((run) => ({ at: run.start, d: run.end - run.start + 1 })),
      void 0
    )),
    insRowBelow: () => commitSel((rects) => {
      const runs = runsFromRects(rects, "rows");
      for (let i = runs.length - 1; i >= 0; i--) {
        const run = runs[i];
        insertRowsBelow(grid, run.end, run.end - run.start + 1);
      }
    }, false, (rects) => shiftRestore(
      runsFromRects(rects, "rows").map((run) => ({ at: run.end + 1, d: run.end - run.start + 1 })),
      void 0
    )),
    delRows: () => {
      if (selRowCount(selRects) >= grid.length) {
        new import_obsidian5.Notice("\u81F3\u5C11\u9700\u8981\u4FDD\u7559\u4E00\u884C");
        clearSelection();
        return;
      }
      commitSel((rects) => {
        deleteRows(grid, runsFromRects(rects, "rows").flatMap((run) => rangeNums(run.start, run.end)));
      }, false, (rects) => shiftRestore(
        runsFromRects(rects, "rows").map((run) => ({ at: run.start, d: -(run.end - run.start + 1) })),
        void 0,
        true
      ));
    },
    insColLeft: () => commitSel((rects) => {
      let offset = 0;
      for (const run of runsFromRects(rects, "cols")) {
        const n = run.end - run.start + 1;
        insertColsLeft(grid, run.start + offset, n);
        offset += n;
      }
    }, false, (rects) => shiftRestore(
      void 0,
      runsFromRects(rects, "cols").map((run) => ({ at: run.start, d: run.end - run.start + 1 }))
    )),
    insColRight: () => commitSel((rects) => {
      const runs = runsFromRects(rects, "cols");
      for (let i = runs.length - 1; i >= 0; i--) {
        const run = runs[i];
        insertColsRight(grid, run.end, run.end - run.start + 1);
      }
    }, false, (rects) => shiftRestore(
      void 0,
      runsFromRects(rects, "cols").map((run) => ({ at: run.end + 1, d: run.end - run.start + 1 }))
    )),
    delCols: () => {
      if (selColCount(selRects) >= (grid[0]?.length ?? 0)) {
        new import_obsidian5.Notice("\u81F3\u5C11\u9700\u8981\u4FDD\u7559\u4E00\u5217");
        clearSelection();
        return;
      }
      commitSel((rects) => {
        deleteCols(grid, runsFromRects(rects, "cols").flatMap((run) => rangeNums(run.start, run.end)));
      }, false, (rects) => shiftRestore(
        void 0,
        runsFromRects(rects, "cols").map((run) => ({ at: run.start, d: -(run.end - run.start + 1) })),
        true
      ));
    },
    merge: () => {
      if (!selRects.length)
        return;
      if (!isSolidUnion(selRects)) {
        new import_obsidian5.Notice("\u6240\u9009\u533A\u57DF\u4E0D\u662F\u5B8C\u6574\u77E9\u5F62\uFF0C\u65E0\u6CD5\u5408\u5E76");
        return;
      }
      const bounds = unionSelBounds(selRects);
      commitSel(() => {
        mergeRange(grid, bounds.r1, bounds.c1, bounds.r2, bounds.c2);
      }, false, () => applyFocusRestore(bounds.r1 - focusedR, bounds.c1 - focusedC, true));
      clearSelection();
    },
    split: () => {
      const targets = [];
      forEachSelectedAnchor(selRects, (r, c) => {
        const cd = grid[r][c];
        if (cd.rs > 1 || cd.cs > 1)
          targets.push([r, c]);
      });
      if (!targets.length) {
        new import_obsidian5.Notice("\u6240\u9009\u533A\u57DF\u6CA1\u6709\u5408\u5E76\u5355\u5143\u683C");
        return;
      }
      const wasFocusedAnchor = targets.some(([r, c]) => r === focusedR && c === focusedC);
      const focusedInside = selRects.some((rc) => rectContains(rc, focusedR, focusedC));
      commitSel(() => {
        for (const [r, c] of targets)
          splitCell(grid, r, c);
      }, true, () => applyFocusRestore(0, 0, focusedInside && !wasFocusedAnchor));
    },
    bold: () => selOps.wrapTag("b"),
    italic: () => selOps.wrapTag("i"),
    // 样式族泛化底座（2026-11-04）：整格对称标签包裹，选区批量
    wrapTag: (tag) => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        grid[r][c].t = toggleWrapTag(grid[r][c].t, tag);
      });
    }, true, restoreSelEnd),
    // 行内代码（markdown 反引号语法族）：整格包裹/解包
    code: () => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        grid[r][c].t = toggleWrapMd(grid[r][c].t, "`");
      });
    }, true, restoreSelEnd),
    // 剥除选区整格的内联格式标签（span 一并剥除 = 字号一并清除）
    stripFormat: () => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        grid[r][c].t = stripInlineFormat(grid[r][c].t);
      });
    }, true, restoreSelEnd),
    // 任务1：选区对齐（l/c/r；存进 Cell.a，重渲染后由内联样式生效）
    align: (mode) => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        const cd = grid[r][c];
        if (mode === "l")
          delete cd.a;
        else
          cd.a = mode;
      });
    }, true, restoreSelEnd),
    // 垂直对齐（t/m/b；存进 Cell.va，重渲染后由内联样式生效；顶对齐=默认，字段瘦身）
    alignV: (mode) => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        const cd = grid[r][c];
        if (mode === "t")
          delete cd.va;
        else
          cd.va = mode;
      });
    }, true, restoreSelEnd),
    // 任务2：选区底色（null = 清除）
    setColor: (color) => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        const cd = grid[r][c];
        if (color)
          cd.bg = color;
        else
          delete cd.bg;
      });
    }, true, restoreSelEnd),
    // 任务3：清空选区内容（不动行列结构，选区保持）
    clearContent: () => commitSel((rects) => {
      forEachSelectedAnchor(rects, (r, c) => {
        grid[r][c].t = "";
      });
    }, true, restoreSelEnd),
    // 任务2：取色弹窗（main.ts 提供弹窗实现）；无选区时对聚焦格取色（任务10）
    pickColor: () => {
      const rects = effectiveRects();
      if (!rects)
        return;
      const first = rects[0];
      const cd = grid[first.r1]?.[first.c1];
      onPickColor(cd?.bg ?? "", (color) => selOps.setColor(color));
    }
  };
  const controller = {
    moveCell(dr, dc) {
      return moveFocus(dr, dc);
    },
    setMode,
    toolbar,
    getMode: () => data.mode,
    hasSelection: () => selRects.length > 0,
    alignSel: (mode) => selOps.align(mode),
    alignVSel: (mode) => selOps.alignV(mode),
    colorSel: (color) => selOps.setColor(color),
    clearSelContent: () => selOps.clearContent(),
    pickColor: () => selOps.pickColor(),
    flushCommit,
    toggleHeaderBg() {
      data.noHeaderBg = !data.noHeaderBg;
      refreshHeader();
      onCommit(serialize(data));
      return !data.noHeaderBg;
    },
    addHeaderBg() {
      if (!data.noHeaderBg)
        return false;
      delete data.noHeaderBg;
      refreshHeader();
      onCommit(serialize(data));
      return true;
    },
    toggleDiag() {
      const targets = [];
      if (selRects.length) {
        for (const rc of selRects) {
          for (let r = rc.r1; r <= rc.r2; r++) {
            for (let c = rc.c1; c <= rc.c2; c++) {
              if (visible(grid[r][c]))
                targets.push({ r, c });
            }
          }
        }
      } else if (focusedR >= 0 && focusedC >= 0 && grid[focusedR]?.[focusedC]) {
        targets.push({ r: focusedR, c: focusedC });
      }
      if (!targets.length)
        return false;
      const first = grid[targets[0].r][targets[0].c];
      const turnOn = first.dg === void 0;
      flushActiveCell();
      let hit = false;
      for (const { r, c } of targets) {
        const cd = grid[r][c];
        if (turnOn) {
          if (isDiag(cd))
            continue;
          cd.dg = "";
          cd.t = diagPlainText(cd.t);
          hit = true;
        } else {
          if (!isDiag(cd))
            continue;
          const parts = [cd.t, cd.dg].filter((s) => s !== "");
          cd.t = parts.length ? parts.map(escapeHtml).join("<br>") : "";
          delete cd.dg;
          hit = true;
        }
      }
      if (!hit)
        return false;
      const f = targets[0];
      pendingFocusRestore = { r: f.r, c: f.c, caretAtEnd: true };
      commit();
      return true;
    },
    async styleCall(pick) {
      const cur = effTblStyle(data, settings);
      const opts = [
        { value: "three", name: t("\u4E09\u7EBF\u8868", "Three-line table"), checked: cur === "three" },
        { value: "noline", name: t("\u65E0\u683C\u7EBF", "No grid lines"), checked: cur === "noline" },
        { value: "hline", name: t("\u5168\u6A2A\u7EBF", "Horizontal lines only"), checked: cur === "hline" }
      ];
      const picked = await pick(opts);
      if (!picked)
        return;
      data.style = cur === picked ? "off" : picked;
      applyTableStyle();
      commit();
    },
    /** 命令「删除表格样式」：只删不加——表格有样式（线风格/隔行/表头底色）→ 全部取消；
     *  本来就没有 → 原样返回 false（调用方提示"无样式可删"） */
    toggleStyleAll() {
      const hasAny = !!effTblStyle(data, settings) || effZebra(data, settings) || (settings.headerStyle ?? "none") !== "none" && !data.noHeaderBg;
      if (!hasAny)
        return false;
      if (settings.tblStyleEnabled && settings.tblStyle !== "none")
        data.style = "off";
      else
        delete data.style;
      data.zebra = false;
      data.noHeaderBg = true;
      refreshHeader();
      applyTableStyle();
      commit();
      return true;
    },
    distributeCols() {
      if (data.mode !== "RC")
        return false;
      const cols = grid[0]?.length ?? 0;
      if (cols < 1)
        return false;
      flushActiveCell();
      if (!data.colWidths)
        data.colWidths = [];
      const firstRow = tbody.querySelector("tr");
      const widths = [];
      for (let c = 0; c < cols; c++) {
        const td = Array.from(firstRow?.querySelectorAll("td") ?? []).find((x) => parseInt(x.dataset.vtC ?? "-1", 10) === c);
        widths.push(data.colWidths[c] ?? td?.offsetWidth ?? settings.defaultColWidth);
      }
      const avg = Math.max(settings.rcMinColWidth, Math.round(widths.reduce((a, b) => a + b, 0) / cols));
      for (let c = 0; c < cols; c++)
        data.colWidths[c] = avg;
      pendingFocusRestore = { r: focusedR, c: focusedC, caretAtEnd: false };
      rerenderMode();
      onCommit(serialize(data));
      return true;
    },
    distributeRows() {
      if (data.mode !== "RC")
        return false;
      const rows = grid.length;
      if (rows < 1)
        return false;
      flushActiveCell();
      if (!data.rowHeights)
        data.rowHeights = [];
      const trs = Array.from(tbody.querySelectorAll("tr"));
      const heights = [];
      for (let r = 0; r < rows; r++)
        heights.push(data.rowHeights[r] ?? trs[r]?.offsetHeight ?? settings.defaultRowHeight);
      const avg = Math.max(settings.rcMinRowHeight, Math.round(heights.reduce((a, b) => a + b, 0) / rows));
      for (let r = 0; r < rows; r++)
        data.rowHeights[r] = avg;
      pendingFocusRestore = { r: focusedR, c: focusedC, caretAtEnd: false };
      rerenderMode();
      onCommit(serialize(data));
      return true;
    },
    toggleZebra() {
      const on = effZebra(data, settings);
      data.zebra = !on;
      applyTableStyle();
      commit();
      return !on;
    }
  };
  liveControllers.add(controller);
  const edgeUid = `u${Math.random().toString(36).slice(2, 10)}`;
  el.dataset.vtEdgeUid = edgeUid;
  const addRowBar = document.body.createDiv({ cls: "vt-edge-bar vt-edge-row", text: "+" });
  const addColBar = document.body.createDiv({ cls: "vt-edge-bar vt-edge-col", text: "+" });
  addRowBar.dataset.vtUid = edgeUid;
  addColBar.dataset.vtUid = edgeUid;
  const hideEdgeBars = () => {
    addRowBar.classList.remove("vt-edge-on");
    addColBar.classList.remove("vt-edge-on");
  };
  const editorRect = () => {
    const sc = el.closest(".cm-scroller");
    if (sc) {
      const r = sc.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }
    return { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
  };
  const placeEdgeBars = () => {
    const wr = wrap.getBoundingClientRect();
    const tr = table.getBoundingClientRect();
    const vh = window.innerHeight;
    const doc = editorRect();
    const hsH = hsBar.offsetHeight > 0 ? hsBar.offsetHeight + 6 : 0;
    const rowLeft = Math.max(doc.left + 2, Math.min(wr.left, doc.right - 20));
    addRowBar.style.left = `${Math.round(rowLeft)}px`;
    addRowBar.style.top = `${Math.round(Math.max(doc.top + 2, Math.min(wr.bottom + 5 + hsH, vh - 18, doc.bottom - 18)))}px`;
    addRowBar.style.width = `${Math.round(Math.max(18, Math.min(wr.width, doc.right - rowLeft - 2)))}px`;
    const wrapRightVis = wr.left + wrap.clientWidth;
    const colTop = Math.max(doc.top + 2, wr.top);
    addColBar.style.top = `${Math.round(colTop)}px`;
    addColBar.style.left = `${Math.round(Math.max(doc.left + 2, Math.min(tr.right + 2, wrapRightVis + 2, doc.right - 18)))}px`;
    addColBar.style.height = `${Math.round(Math.max(18, Math.min(wr.height - (colTop - wr.top), doc.bottom - colTop - 2)))}px`;
  };
  const edgeTick = () => {
    window.requestAnimationFrame(edgeTick);
    if (addRowBar.dataset.vtUid !== (el.dataset.vtEdgeUid ?? "")) {
      addRowBar.remove();
      addColBar.remove();
      return;
    }
    if (!el.isConnected) {
      addRowBar.remove();
      addColBar.remove();
      return;
    }
    if (!addRowBar.isConnected)
      document.body.appendChild(addRowBar);
    if (!addColBar.isConnected)
      document.body.appendChild(addColBar);
    updateEdgeBars();
  };
  window.requestAnimationFrame(edgeTick);
  const updateEdgeBars = () => {
    if (!table.contains(document.activeElement)) {
      hideEdgeBars();
      return;
    }
    const doc = editorRect();
    const wr0 = wrap.getBoundingClientRect();
    if (wr0.bottom < doc.top || wr0.top > doc.bottom) {
      hideEdgeBars();
      return;
    }
    const onLastRow = focusedR === grid.length - 1;
    const onLastCol = focusedC === (grid[0]?.length ?? 1) - 1;
    if (onLastRow || onLastCol)
      placeEdgeBars();
    addRowBar.classList.toggle("vt-edge-on", onLastRow);
    addColBar.classList.toggle("vt-edge-on", onLastCol);
  };
  const addRowAtEnd = () => {
    flushActiveCell();
    insertRowsBelow(grid, grid.length - 1, 1);
    noteInsertedRows(data, grid.length - 1, 1, settings.defaultRowHeight);
    applyFocusRestore(0, 0, false);
    onCommit(serialize(data));
  };
  const addColAtEnd = () => {
    flushActiveCell();
    insertColsRight(grid, (grid[0]?.length ?? 1) - 1, 1);
    noteInsertedCols(data, colCount(grid) - 1, 1, settings.defaultColWidth);
    applyFocusRestore(0, 0, false);
    onCommit(serialize(data));
  };
  const toolbarCommit = (s) => {
    const shift = toolbar.consumeFocusShift();
    applyFocusRestore(shift?.dr ?? 0, shift?.dc ?? 0, shift?.resetCaret ?? false);
    onCommit(s);
  };
  const toolbarQueueInput = () => {
    pendingDirty = true;
    queueInputCommit();
  };
  const toolbarFlushInput = () => {
    pendingDirty = true;
    flushInputCommit(true);
  };
  const toolbarRefocus = (r, c, sel) => {
    focusCell(r, c, false, sel ? sel.a : null, sel ? sel.b : null);
  };
  const toolbarSyncCell = (rr, cc, sel) => {
    const td2 = cellMap[rr]?.[cc];
    const cd2 = grid[rr]?.[cc];
    if (!td2 || !cd2 || isDiag(cd2))
      return;
    if (isWysiwyg(td2))
      resyncCellFromSource(td2, cd2.t);
    else {
      populateCell(td2, cd2.t, grid, sourcePath, resolveImage, onTodoToggle(rr, cc), handleOpenLink);
      td2.dataset.vtView = "view";
      scheduleMathRender(td2);
    }
    if (!sel)
      return;
    lastCaretRC = { r: rr, c: cc };
    lastCaretOffset = sel.a;
    lastCaretEnd = sel.b;
    syncTableFocusCaret(rr, cc);
  };
  const toolbarBind = (td, r, c, rebind) => {
    const args = [
      td,
      data,
      r,
      c,
      toolbarCommit,
      flushActiveCell,
      () => onConvertToMd(grid),
      () => onConvertToHtml(grid),
      selOps,
      toolbarSyncCell,
      toolbarQueueInput,
      toolbarFlushInput,
      toolbarRefocus,
      projectActiveCellNow
    ];
    if (rebind)
      toolbar.rebind(...args);
    else
      toolbar.show(...args);
  };
  const showBarForCell = (td) => {
    const { r, c } = tdCoords(td);
    if (r < 0 || c < 0)
      return;
    showEditingUi();
    updateEdgeBars();
    syncFillHandle();
    if (import_obsidian5.Platform.isDesktop) {
      if (!settings.enableDesktopToolbar)
        return;
      toolbar.setBottomBar((settings.desktopToolbarStyle ?? "floating") === "bottom");
    } else {
      if (!settings.enableMobileToolbar)
        return;
      toolbar.setBottomBar((settings.mobileToolbarStyle ?? "floating") === "bottom");
    }
    toolbarBind(td, r, c, false);
  };
  const ensureSelectionBar = () => {
    if (!selRects.length || !table.closest(".cm-editor"))
      return;
    const ae = document.activeElement;
    let td = null;
    if (ae instanceof HTMLElement && ae.matches("td") && table.contains(ae))
      td = ae;
    if (!td) {
      const rc = selRects[0];
      td = cellMap[rc?.r1]?.[rc?.c1] ?? null;
    }
    if (!td || toolbar.shownFor(td))
      return;
    showBarForCell(td);
  };
  const clearExpandPreview = () => {
    wrap.parentElement?.querySelectorAll(".vt-expand-preview").forEach((el2) => el2.remove());
    document.querySelectorAll(".vt-expand-preview").forEach((el2) => el2.remove());
  };
  const showExpandPreview = (count) => {
    clearExpandPreview();
    if (count <= 0)
      return;
    const wr = wrap.getBoundingClientRect();
    const tr = table.getBoundingClientRect();
    const preview = document.body.createDiv({ cls: "vt-expand-preview vt-expand-row" });
    const doc = editorRect();
    const unit = data.rowHeights?.[data.rowHeights.length - 1] ?? 28;
    const maxH = Math.max(0, doc.bottom - (tr.bottom + 2) - 2);
    preview.style.left = `${Math.round(wr.left)}px`;
    preview.style.top = `${Math.round(Math.min(tr.bottom + 2, doc.bottom - 2))}px`;
    preview.style.width = `${Math.round(Math.min(tr.width, wr.width))}px`;
    preview.style.maxHeight = `${Math.round(maxH)}px`;
    const cols = grid[0]?.length ?? 1;
    for (let i = 0; i < count; i++) {
      const line = preview.createDiv({ cls: "vt-expand-preview-line" });
      line.style.height = `${unit}px`;
      for (let c = 0; c < cols; c++)
        line.createDiv({ cls: "vt-expand-preview-cell" });
    }
  };
  addRowBar.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  addColBar.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  addColBar.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === "mouse")
      return;
    addColAtEnd();
  });
  addRowBar.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === "mouse")
      return;
    if (!settings.enablePlusDragExpand) {
      addRowAtEnd();
      return;
    }
    const start = e.clientY;
    const unit = data.rowHeights?.[data.rowHeights.length - 1] ?? 28;
    let count = 0;
    const move = (ev) => {
      const next = Math.max(0, Math.floor((ev.clientY - start) / (unit * 0.75)));
      if (next !== count) {
        count = next;
        showExpandPreview(count);
      }
    };
    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.clearTimeout(staleGuard);
      clearExpandPreview();
      flushActiveCell();
      const n = count > 0 ? count : 1;
      insertRowsBelow(grid, grid.length - 1, n);
      noteInsertedRows(data, grid.length - n, n, settings.defaultRowHeight);
      applyFocusRestore(0, 0, false);
      onCommit(serialize(data));
      updateEdgeBars();
    };
    const staleGuard = window.setTimeout(() => {
      if (!el.isConnected) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        clearExpandPreview();
      }
    }, 800);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  });
  const exitTable = (td, direction) => {
    if (selRects.length)
      clearSelection();
    td.blur();
    window.setTimeout(() => onExitTable(direction), 0);
  };
  const onTodoToggle = (r, c) => (idx, checked) => {
    flushActiveCell();
    const active = document.activeElement;
    if (active != null && active.instanceOf(HTMLElement) && table.contains(active))
      active.blur();
    const cd = grid[r][c];
    const next = toggleTodoMark(cd.t, idx, checked);
    if (next === cd.t)
      return;
    cd.t = next;
    onCommit(serialize(data));
  };
  const refreshFormulaCells = () => {
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
        const cd = grid[r]?.[c];
        const td = cellMap[r]?.[c];
        if (!cd || !td || !visible(cd) || isDiag(cd) || isWysiwyg(td))
          continue;
        if (!/^=[A-Z]+\(/i.test(cd.t))
          continue;
        populateCell(td, cd.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
      }
    }
  };
  let handoverOut = null;
  hostInstances.set(el, {
    clean: null,
    live: () => table.isConnected && el.contains(table),
    refresh: refreshFormulaCells,
    get handedOver() {
      return handoverOut;
    },
    takeOver: (incoming) => {
      if (!shouldProjectDomIntoGrid(gridStructureDirty) || !pendingDirty)
        return null;
      const mine = serialize(data);
      if (sameSource(mine, incoming))
        return null;
      if (!sameSource(lastCommittedSource, incoming))
        return null;
      flushDiagZone();
      const out = serialize(data);
      pendingDirty = false;
      const req = pendingFocusRestore;
      if (lastCaretRC && lastCaretOffset != null && (!req || req.expires === void 0 && req.r === lastCaretRC.r && req.c === lastCaretRC.c)) {
        pendingFocusRestore = {
          r: lastCaretRC.r,
          c: lastCaretRC.c,
          caretAtEnd: false,
          textOffset: lastCaretOffset,
          textOffsetEnd: lastCaretEnd
        };
      }
      handoverOut = out;
      commit();
      return out;
    }
  });
  const markClean = (out) => {
    const inst = hostInstances.get(el);
    if (inst)
      inst.clean = { source: out, at: Date.now() };
  };
  if (builtFromHandover)
    markClean(source);
  let lastTablePointerDown = 0;
  let recentPointerTd = null;
  table.addEventListener("pointerdown", () => {
    lastTablePointerDown = Date.now();
  }, true);
  grid.forEach((row, r) => {
    cellMap[r] = [];
    const tr = tbody.createEl("tr");
    const visCols = [];
    row.forEach((cd, i) => {
      if (visible(cd))
        visCols.push(i);
    });
    const domFirstCol = visCols.length ? visCols[0] : 0;
    const domLastCol = visCols.length ? visCols[visCols.length - 1] : 0;
    row.forEach((cellData, c) => {
      if (!visible(cellData))
        return;
      const td = tr.createEl("td");
      td.contentEditable = "true";
      td.dataset.vtR = String(r);
      td.dataset.vtC = String(c);
      cellMap[r][c] = td;
      if (cellData.rs > 1) {
        td.rowSpan = cellData.rs;
        if (r + cellData.rs >= grid.length)
          td.addClass("vt-edge-bottom");
      }
      if (cellData.cs > 1)
        td.colSpan = cellData.cs;
      if (c === 0)
        td.addClass("vt-edge-left");
      if (c + cellData.cs >= colCount(grid))
        td.addClass("vt-edge-right");
      if (c === domFirstCol && c > 0)
        td.addClass("vt-prot-left");
      if (c === domLastCol && c + cellData.cs < colCount(grid))
        td.addClass("vt-prot-right");
      if (cellData.a)
        td.style.textAlign = cellData.a === "c" ? "center" : cellData.a === "r" ? "right" : "left";
      if (cellData.va && !isDiag(cellData)) {
        td.style.verticalAlign = cellData.va === "m" ? "middle" : cellData.va === "b" ? "bottom" : "top";
      }
      if (cellData.bg) {
        td.style.background = cellData.bg;
        td.style.color = contrastTextColor(cellData.bg);
      }
      if (isDiag(cellData)) {
        buildDiagDom(td, cellData.dg, cellData.t);
        bindDiagTd(td, {
          move: (dr, dc) => moveFocus(dr, dc),
          onZoneFocus: (zone) => {
            focusedR = r;
            focusedC = c;
            activeController = controller;
            prepareDiagEdit(td);
            td.dataset.vtDiagZone = zone.classList.contains("vt-diag-a") ? "a" : "b";
            showEditingUi();
            updateEdgeBars();
            syncFillHandle();
          },
          onExitCell: () => {
            moveFocus(1, 0);
          },
          onZoneLeave: () => {
            window.setTimeout(() => {
              if (td.contains(document.activeElement))
                return;
              finishDiagEdit();
            }, 0);
          }
        });
      } else {
        populateCell(td, cellData.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
      }
      const wysiwygCtx = {
        sourcePath,
        resolveImage,
        imgResizeEnabled: settings.enableImgResize,
        noColorFontWrapper: settings.noColorFontWrapper,
        onTodoToggle: onTodoToggle(r, c),
        onOpenLink: handleOpenLink,
        onMdGridPaste: (r0, c0, rows) => {
          pasteGridRows(r0, c0, rows, false);
          clearSelection();
        },
        // 问题1：每个输入字符落盘一次（合帧），不再依赖 blur/layout-change
        onInput: () => queueInputCommit(),
        renderPasses: (el2) => {
          renderInlineCode(el2);
          renderMarkdown(el2);
          renderTodos(el2, onTodoToggle(r, c));
          renderImages(el2, sourcePath, resolveImage);
          renderWikiLinks(el2, handleOpenLink);
        }
      };
      if (!isDiag(cellData))
        attachWysiwyg(td, wysiwygCtx);
      td.addEventListener("pointerdown", (e) => {
        if (isDiag(cellData)) {
          td.dataset.vtDiagZone = pointInZoneA(td, e.clientX, e.clientY) ? "a" : "b";
        }
        if (!td.closest(".cm-editor") || e.button !== 0)
          return;
        recentPointerTd = td;
        const resetDown = () => {
          window.removeEventListener("pointerup", resetDown);
          window.removeEventListener("pointercancel", resetDown);
        };
        window.addEventListener("pointerup", resetDown);
        window.addEventListener("pointercancel", resetDown);
        if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
          e.preventDefault();
          const { r: r3, c: c3 } = tdCoords(td);
          startGesture(r3, c3);
          renderSel(normCell(r3, c3));
          return;
        }
        const { r: r2, c: c2 } = tdCoords(td);
        if ((import_obsidian5.Platform.isMobile || import_obsidian5.Platform.isTablet) && selRects.length) {
          if (selRects.some((rc) => rectContains(rc, r2, c2)))
            clearSelection();
          else
            e.preventDefault();
          return;
        }
        if (selRects.length)
          clearSelection();
        if (document.activeElement === td && !toolbar.shownFor(td)) {
          showBarFor();
        }
      });
      const showBarFor = () => showBarForCell(td);
      td.addEventListener("focus", () => {
        if (!td.closest(".cm-editor")) {
          td.blur();
          return;
        }
        focusedR = r;
        focusedC = c;
        activeController = controller;
        lastTableFocus = { host: el, r, c, at: Date.now(), off: null, end: null };
        if (isDiag(cellData)) {
          prepareDiagEdit(td);
          enterDiagZone(td);
          return;
        }
        if (td.dataset.vtView !== "edit") {
          td.dataset.vtView = "edit";
          const src = grid[r][c].t;
          enterWysiwyg(td, src, wysiwygCtx);
          placeCaretAtSourceOffset(td, src.length);
          reassertCaretNextFrame(td, () => {
            if (td.dataset.vtView !== "edit")
              return;
            placeCaretAtSourceOffset(td, (grid[r]?.[c]?.t ?? "").length);
          });
        }
        showBarFor();
        window.setTimeout(() => {
          if (!el.isConnected || document.activeElement !== td)
            return;
          fillHandle?.hide();
          syncFillHandle();
        }, 150);
      });
      const finishDiagEdit = () => {
        const cell2 = grid[r]?.[c];
        if (!cell2 || !isDiag(cell2))
          return;
        const aTxt = td.dataset.vtDiagA ?? cell2.dg;
        const bTxt = td.dataset.vtDiagB ?? cell2.t;
        delete td.dataset.vtDiagA;
        delete td.dataset.vtDiagB;
        delete td.dataset.vtDiagZone;
        const contentChanged = aTxt !== cell2.dg || bTxt !== cell2.t;
        if (contentChanged) {
          cell2.dg = aTxt;
          cell2.t = bTxt;
          pendingDirty = true;
        }
        if (!table.isConnected) {
          if (contentChanged) {
            commit();
            pendingDirty = false;
          }
          return;
        }
        autoExpandRowHeight(td, data, r, contentChanged);
        exitDiagEdit(td, cell2.dg, cell2.t);
        td.dataset.vtView = "view";
        if (table.contains(document.activeElement))
          return;
        if (Date.now() - lastTablePointerDown < 400)
          return;
        commit();
        const uiClick = document.body.dataset.vtBarClick === "1" || document.body.dataset.vtModeClick === "1";
        if (!uiClick) {
          toolbar.hide();
          hideEditingUi();
        }
        updateEdgeBars();
      };
      td.addEventListener("blur", (e) => {
        if (!shouldProjectDomIntoGrid(gridStructureDirty))
          return;
        {
          const rel = e.relatedTarget;
          const toPopup = !!rel && !!rel.closest(".vt-c-strip, .vt-a-strip");
          if (document.body.dataset.vtPopupOpen === "1" && toolbar.cellEl === td && grid[r]?.[c] && !isDiag(grid[r][c]) && (toPopup || toolbarAnchorCell() === td)) {
            const cellNow = grid[r][c];
            const htmlS = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
            if (cellNow.t !== htmlS) {
              cellNow.t = normalizeCellNewlines(htmlS);
              pendingDirty = true;
            }
            const ss = toolbar.getSavedSel();
            lastCaretRC = { r, c };
            lastCaretOffset = ss ? ss.a : null;
            lastCaretEnd = ss && ss.b > ss.a ? ss.b : null;
            syncTableFocusCaret(r, c);
            schedulePopupSettle(td, r, c);
            return;
          }
        }
        if (recentPointerTd === td && Date.now() - lastTablePointerDown < 500) {
          const html2 = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
          const cellNow = grid[r]?.[c];
          if (cellNow && cellNow.t !== html2) {
            cellNow.t = normalizeCellNewlines(html2);
            pendingDirty = true;
          }
          window.setTimeout(() => {
            if (Date.now() - lastTablePointerDown < 500 || !td.isConnected)
              return;
            if (table.contains(document.activeElement))
              return;
            td.dispatchEvent(new FocusEvent("blur", { relatedTarget: document.activeElement }));
          }, 520 - (Date.now() - lastTablePointerDown) + 30);
          return;
        }
        if (lastTableFocus?.host === el)
          lastTableFocus = null;
        const cell2 = grid[r]?.[c];
        if (!cell2)
          return;
        fillHandle?.hide();
        if (isDiag(cell2)) {
          if (!td.contains(document.activeElement))
            finishDiagEdit();
          return;
        }
        const stealDest = e.relatedTarget ?? document.activeElement;
        if (isStealLikeFocus(stealDest, el)) {
          const htmlS = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
          if (cell2.t !== htmlS) {
            cell2.t = htmlS;
            pendingDirty = true;
            autoExpandRowHeight(td, data, r, true);
          }
          if (Date.now() - lastOutsidePointerAt < 400 && !selRects.length)
            hideEditingUi();
          window.setTimeout(() => {
            if (pendingDirty && !table.contains(document.activeElement) && !isImeSinkElement(document.activeElement)) {
              pendingDirty = false;
              commitKeepingSelection();
            }
            if (!table.isConnected || table.contains(document.activeElement))
              return;
            if (isImeSinkElement(document.activeElement))
              return;
            if (isWysiwyg(td))
              exitWysiwyg(td);
            populateCell(td, cell2.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
            td.dataset.vtView = "view";
            scheduleMathRender(td);
            const uiClick = document.body.dataset.vtBarClick === "1" || document.body.dataset.vtModeClick === "1";
            const popupOpen = toolbar.popupOpen || document.body.dataset.vtPopupOpen === "1";
            if (shouldHideToolbarOnD2Timeout({
              tableConnected: table.isConnected,
              focusInTable: table.contains(document.activeElement),
              focusInImeSink: isImeSinkElement(document.activeElement),
              hasSelection: selRects.length > 0,
              popupOpen,
              uiClick,
              restorePending: !!pendingFocusRestore || focusRestoreArmed || !!pendingImeTransfer
            })) {
              if (toolbar.cellEl === td)
                toolbar.hide();
              hideEditingUi();
              updateEdgeBars();
            }
          }, 100);
          return;
        }
        const html = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
        if (isWysiwyg(td))
          exitWysiwyg(td);
        const contentChanged = cell2.t !== html;
        if (contentChanged) {
          cell2.t = html;
          pendingDirty = true;
        }
        if (!table.isConnected) {
          if (contentChanged || pendingDirty) {
            pendingDirty = false;
            commit();
          }
          return;
        }
        autoExpandRowHeight(td, data, r, contentChanged);
        populateCell(td, html, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
        td.dataset.vtView = "view";
        scheduleMathRender(td);
        if (e.relatedTarget) {
          const related = e.relatedTarget;
          if (related?.closest(".vt") !== td.closest(".vt")) {
            commitKeepingSelection();
            const uiClick = document.body.dataset.vtBarClick === "1" || document.body.dataset.vtModeClick === "1";
            if (!uiClick && !selRects.length) {
              toolbar.hide();
              if (!table.contains(document.activeElement))
                hideEditingUi();
            }
            updateEdgeBars();
          }
        } else {
          window.setTimeout(() => {
            if (pendingDirty && !table.contains(document.activeElement)) {
              pendingDirty = false;
              commitKeepingSelection();
            }
            if (!table.isConnected)
              return;
            if (table.contains(document.activeElement))
              return;
            if (Date.now() - lastTablePointerDown < 400)
              return;
            commitKeepingSelection();
            const uiClick = document.body.dataset.vtBarClick === "1" || document.body.dataset.vtModeClick === "1";
            if (!uiClick && !selRects.length) {
              toolbar.hide();
              hideEditingUi();
            }
            updateEdgeBars();
          }, 0);
        }
      });
      td.addEventListener("keydown", (e) => {
        if (!td.closest(".cm-editor"))
          return;
        if (isDiag(cellData) && e.target?.matches?.(".vt-diag-zone")) {
          if ((e.ctrlKey || e.metaKey) && (e.key === "a" || e.key === "A"))
            return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "a" || e.key === "A")) {
          e.preventDefault();
          e.stopPropagation();
          const sel = window.getSelection();
          sel?.removeAllRanges();
          const range = document.createRange();
          range.selectNodeContents(td);
          sel?.addRange(range);
          return;
        }
        if (e.metaKey && !e.altKey && e.key === "Backspace" && !selRects.length) {
          e.preventDefault();
          if (grid.length > 1) {
            flushActiveCell();
            deleteRow(grid, focusedR);
            gridStructureDirty = true;
            pendingDirty = false;
            pendingFocusRestore = { r: Math.min(focusedR, grid.length - 1), c: focusedC, caretAtEnd: false };
            onCommit(serialize(data));
          }
          return;
        }
        if ((e.key === "Delete" || e.key === "Backspace") && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const delSel = window.getSelection();
          if (delSel && delSel.rangeCount > 0 && !delSel.isCollapsed) {
            e.preventDefault();
            e.stopPropagation();
            compatExecCommand(document, "delete");
            return;
          }
        }
        if (e.ctrlKey || e.metaKey || e.altKey)
          return;
        if (e.key === "Tab") {
          e.preventDefault();
          const dc = e.shiftKey ? -1 : 1;
          if (moveFocus(0, dc))
            return;
          if (dc > 0)
            moveFocus(1, -focusedC);
          return;
        }
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown" && e.key !== "ArrowLeft" && e.key !== "ArrowRight")
          return;
        if (e.shiftKey) {
          if (e.key === "ArrowLeft" && arrowIntoSegTail(true, true)) {
            e.preventDefault();
            return;
          }
          return;
        }
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          const left = e.key === "ArrowLeft";
          const sel = window.getSelection();
          const caretInTd = !!sel && sel.rangeCount > 0 && sel.isCollapsed && !!sel.focusNode && td.contains(sel.focusNode);
          if (caretInTd) {
            if (left && arrowIntoSegTail(true, false)) {
              e.preventDefault();
              return;
            }
            const atEdge = left ? caretAtStart2(td) : caretAtEnd2(td);
            if (!atEdge)
              return;
          }
          e.preventDefault();
          moveFocus(0, left ? -1 : 1);
          return;
        }
        const up = e.key === "ArrowUp";
        const onEdge = up ? caretOnFirstLine(td) : caretOnLastLine(td);
        if (!onEdge)
          return;
        e.preventDefault();
        const selB = window.getSelection();
        let oldX = null;
        if (selB && selB.rangeCount > 0 && selB.isCollapsed) {
          const cr = selB.getRangeAt(0).getBoundingClientRect();
          if (!(cr.left === 0 && cr.top === 0 && cr.width === 0 && cr.height === 0)) {
            oldX = cr.left;
          }
        }
        const moved = up ? moveFocus(-1, 0) : moveFocus(1, 0);
        if (!moved)
          exitTable(td, up ? -1 : 1);
        else if (oldX != null) {
          const ntd = cellMap[focusedR]?.[focusedC];
          if (ntd)
            keepCaretXInTd(ntd, oldX);
        }
      });
      td.addEventListener("paste", (e) => {
        if (isWysiwyg(td))
          return;
        e.preventDefault();
        const text = e.clipboardData?.getData("text/plain") ?? "";
        const md = parseMarkdownTable(text);
        if (md) {
          const { r: r2, c: c2 } = tdCoords(td);
          pasteGridRows(r2, c2, md, false);
          clearSelection();
          return;
        }
        compatExecCommand(document, "insertText", text);
      });
      td.addEventListener("contextmenu", (e) => {
        if (!td.closest(".cm-editor"))
          return;
        e.preventDefault();
        e.stopPropagation();
        const { r: r2, c: c2 } = tdCoords(td);
        const inSelection = selRects.some((rc) => rectContains(rc, r2, c2));
        if (selRects.length && !inSelection)
          clearSelection();
        let textSel = null;
        if (!inSelection && isWysiwyg(td)) {
          projectActiveCellNow();
          const sr = selectionSourceRange(td);
          if (sr && sr.b > sr.a)
            textSel = { a: sr.a, b: sr.b };
        }
        let anchorRect = null;
        const domSel = window.getSelection();
        if (!inSelection && domSel && domSel.rangeCount > 0 && !domSel.isCollapsed && td.contains(domSel.getRangeAt(0).startContainer)) {
          const rr = domSel.getRangeAt(0).getBoundingClientRect();
          if (rr.width > 0 || rr.height > 0)
            anchorRect = { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom };
        }
        const inPlaceApply = (rr, cc, nextSrc, caret, sel) => {
          suppressAutoMenuUntil = Date.now() + 700;
          const cellTd = cellMap[rr]?.[cc];
          if (cellTd && cellTd.isConnected && isWysiwyg(cellTd)) {
            resyncCellFromSource(cellTd, nextSrc);
            if (sel) {
              setRangeAtSourceOffsets(cellTd, sel.a, sel.b);
              lastCaretRC = { r: rr, c: cc };
              lastCaretOffset = sel.a;
              lastCaretEnd = sel.b;
              syncTableFocusCaret(rr, cc);
            } else {
              const off = Math.min(caret, nextSrc.length);
              placeCaretAtSourceOffset(cellTd, off);
              lastCaretRC = { r: rr, c: cc };
              lastCaretOffset = off;
              lastCaretEnd = null;
              syncTableFocusCaret(rr, cc);
            }
          } else if (cellTd && cellTd.isConnected) {
            populateCell(cellTd, nextSrc, grid, sourcePath, resolveImage, onTodoToggle(rr, cc), handleOpenLink);
            cellTd.dataset.vtView = "view";
            scheduleMathRender(cellTd);
          }
          pendingDirty = true;
          queueInputCommit();
        };
        showCellMenu(e, data, r2, c2, toolbar, flushActiveCell, (shift) => {
          applyFocusRestore(shift?.dr ?? 0, shift?.dc ?? 0, shift?.resetCaret ?? false);
          onCommit(serialize(data));
        }, setMode, inSelection ? selOps : null, settings, obsidianCommand, textSel, td, onPickColor, {
          projectCell: projectActiveCellNow,
          applyInPlace: inPlaceApply,
          useCompactPopover: import_obsidian5.Platform.isMobile || import_obsidian5.Platform.isTablet,
          anchorRect
        });
      });
    });
  });
  let suppressAutoMenuUntil = 0;
  if (import_obsidian5.Platform.isMobile || import_obsidian5.Platform.isTablet) {
    let selMenuTimer = null;
    let lastDismissedSelKey = null;
    const onMobileSelectionChange = () => {
      if (!el.isConnected || !table.isConnected) {
        if (selMenuTimer !== null)
          window.clearTimeout(selMenuTimer);
        document.removeEventListener("selectionchange", onMobileSelectionChange);
        return;
      }
      if (Date.now() < suppressAutoMenuUntil)
        return;
      if (selMenuTimer !== null)
        window.clearTimeout(selMenuTimer);
      selMenuTimer = window.setTimeout(() => {
        selMenuTimer = null;
        if (!table.isConnected || Date.now() < suppressAutoMenuUntil)
          return;
        const domSel = window.getSelection();
        if (!domSel || domSel.rangeCount === 0 || domSel.isCollapsed) {
          lastDismissedSelKey = null;
          if (activeCompactMenu?.autoOpened)
            closeCompactCellMenu();
          return;
        }
        if (selRects.length > 0) {
          if (table.contains(domSel.getRangeAt(0).startContainer))
            domSel.removeAllRanges();
          if (activeCompactMenu?.autoOpened)
            closeCompactCellMenu();
          return;
        }
        const range = domSel.getRangeAt(0);
        const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        const td = startEl?.closest?.("td");
        if (!td || !table.contains(td) || !isWysiwyg(td))
          return;
        if (!td.contains(range.endContainer))
          return;
        if (isImeBusyCell(td))
          return;
        const { r, c } = tdCoords(td);
        if (r < 0 || c < 0 || !grid[r]?.[c] || isDiag(grid[r][c]))
          return;
        projectActiveCellNow();
        const sr = selectionSourceRange(td);
        if (!sr || sr.b <= sr.a)
          return;
        const rangeKey = `${r}:${c}:${sr.a}:${sr.b}`;
        if (!shouldAutoOpenSelectionMenu({
          isMobileOrTablet: true,
          isComposing: isImeBusyCell(td),
          hasRange: true,
          rangeKey,
          lastDismissedKey: lastDismissedSelKey,
          menuAlreadyOpenForKey: activeCompactMenu?.rangeKey ?? null
        }))
          return;
        const rr = range.getBoundingClientRect();
        const tr = td.getBoundingClientRect();
        const anchorRect = rr.width > 0 || rr.height > 0 ? { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom } : { left: tr.left, top: tr.top, right: tr.right, bottom: tr.bottom };
        const inPlaceApply = (rr2, cc2, nextSrc, caret, sel) => {
          suppressAutoMenuUntil = Date.now() + 700;
          const cellTd = cellMap[rr2]?.[cc2];
          if (cellTd && cellTd.isConnected && isWysiwyg(cellTd)) {
            resyncCellFromSource(cellTd, nextSrc);
            if (sel) {
              setRangeAtSourceOffsets(cellTd, sel.a, sel.b);
              lastCaretRC = { r: rr2, c: cc2 };
              lastCaretOffset = sel.a;
              lastCaretEnd = sel.b;
              syncTableFocusCaret(rr2, cc2);
            } else {
              const off = Math.min(caret, nextSrc.length);
              placeCaretAtSourceOffset(cellTd, off);
              lastCaretRC = { r: rr2, c: cc2 };
              lastCaretOffset = off;
              lastCaretEnd = null;
              syncTableFocusCaret(rr2, cc2);
            }
          }
          pendingDirty = true;
          queueInputCommit();
        };
        showCellMenu(null, data, r, c, toolbar, flushActiveCell, (shift) => {
          applyFocusRestore(shift?.dr ?? 0, shift?.dc ?? 0, shift?.resetCaret ?? false);
          onCommit(serialize(data));
        }, setMode, null, settings, obsidianCommand, { a: sr.a, b: sr.b }, td, onPickColor, {
          projectCell: projectActiveCellNow,
          applyInPlace: inPlaceApply,
          useCompactPopover: true,
          anchorRect,
          autoOpened: true,
          rangeKey,
          onDismiss: () => {
            lastDismissedSelKey = rangeKey;
          }
        });
      }, 320);
    };
    document.addEventListener("selectionchange", onMobileSelectionChange);
  }
  applyModeStyles(wrap, table, data, hsBar);
  bindRcResizeHandles(table, data, false, () => {
  }, settings.enableRcScale, settings.rcMinColWidth, settings.rcMinRowHeight);
  scheduleMathRender(table);
  const refreshHeader = () => {
    const style = settings.headerStyle ?? "none";
    const suppressed = (grid[0] ?? []).some((cd) => cd && visible(cd) && cd.rs > 1);
    if (style !== "none") {
      const cur = suppressed ? "1" : "0";
      if (el.dataset.vtHdrSupp !== void 0 && el.dataset.vtHdrSupp !== cur) {
        new import_obsidian5.Notice(suppressed ? "\u8868\u5934\u884C\u53C2\u4E0E\u4E86\u7EB5\u5411\u5408\u5E76\uFF0C\u8868\u5934\u5E95\u8272\u5DF2\u6682\u65F6\u505C\u7528" : "\u7EB5\u5411\u5408\u5E76\u5DF2\u62C6\u5206\uFF0C\u8868\u5934\u5E95\u8272\u5DF2\u6062\u590D");
      }
      el.dataset.vtHdrSupp = cur;
    } else {
      delete el.dataset.vtHdrSupp;
    }
    let bg = null;
    if (!suppressed && !data.noHeaderBg) {
      if (style === "theme") {
        bg = resolveThemeAccent(el) ?? "#7c3aed";
      } else if (style === "custom") {
        bg = (settings.headerColor ?? "").trim() || null;
      }
    }
    const rowCells = cellMap[0] ?? [];
    for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
      const td = rowCells[c];
      if (!td)
        continue;
      const cd = grid[0][c];
      if (bg) {
        td.style.background = bg;
        td.style.color = contrastTextColor(bg);
      } else if (cd.bg) {
        td.style.background = cd.bg;
        td.style.color = contrastTextColor(cd.bg);
      } else {
        td.style.background = ``;
        td.style.color = ``;
      }
    }
  };
  const refreshAppearance = () => {
    const radius = Math.max(0, Math.min(24, Math.round(settings.tableRadius ?? 0)));
    if (radius > 0) {
      wrap.style.borderRadius = `${radius}px`;
      wrap.addClass("vt-radius");
    } else {
      wrap.style.borderRadius = ``;
      wrap.removeClass("vt-radius");
    }
    refreshHeader();
    applyTableStyle();
    if (data.mode === "RC")
      rerenderMode();
  };
  appearanceRegistry.set(el, refreshAppearance);
  refreshAppearance();
  if (pendingSelectionRestore) {
    const req = pendingSelectionRestore;
    if (req.expires < Date.now()) {
      pendingSelectionRestore = null;
    } else if (req.path === sourcePath && (req.source === source || normSourceForRestore(req.source) === normSourceForRestore(source))) {
      const maxR = grid.length - 1;
      const maxC = (grid[0]?.length ?? 1) - 1;
      selRects = req.rects.map((rc) => normalizeSelRect({
        r1: Math.max(0, Math.min(rc.r1, maxR)),
        c1: Math.max(0, Math.min(rc.c1, maxC)),
        r2: Math.max(0, Math.min(rc.r2, maxR)),
        c2: Math.max(0, Math.min(rc.c2, maxC))
      }, grid, anchorIndex)).filter((rc) => rc.r1 <= rc.r2 && rc.c1 <= rc.c2);
      sortBar.restoreFlow(selRects);
      renderSel();
    }
  }
  const finishInitialFocus = (fr, fc) => {
    showEditingUi();
    const td = cellMap[fr]?.[fc];
    if (td && (import_obsidian5.Platform.isDesktop && settings.enableDesktopToolbar || (import_obsidian5.Platform.isMobile || import_obsidian5.Platform.isTablet) && settings.enableMobileToolbar)) {
      const style = import_obsidian5.Platform.isDesktop ? settings.desktopToolbarStyle : settings.mobileToolbarStyle;
      toolbar.setBottomBar((style ?? "floating") === "bottom");
      toolbarBind(td, fr, fc, false);
    }
    const bringBack = () => {
      if (td && td.isConnected && table.contains(document.activeElement)) {
        td.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };
    window.requestAnimationFrame(bringBack);
    window.setTimeout(bringBack, 250);
  };
  focusRunnerLog.push({
    source,
    buildAt: renderStart,
    runner: (r, c, caretAtEnd3, textOffset) => {
      const td = cellMap[r]?.[c];
      if (!td || !td.isConnected)
        return false;
      if (document.activeElement !== td) {
        if (!focusCell(r, c, caretAtEnd3, textOffset))
          return false;
        if (document.activeElement !== td)
          return false;
      }
      finishInitialFocus(r, c);
      return true;
    }
  });
  if (focusRunnerLog.length > FOCUS_RUNNER_LOG_MAX) {
    focusRunnerLog.splice(0, focusRunnerLog.length - FOCUS_RUNNER_LOG_MAX);
  }
  let restoredNow = false;
  if (pendingFocusRestore) {
    const req = pendingFocusRestore;
    if (req.expectSource !== void 0 && source !== req.expectSource) {
      if (req.expires !== void 0 && Date.now() > req.expires)
        pendingFocusRestore = null;
    } else if (req.createdAt !== void 0 && renderStart < req.createdAt) {
      if (req.expires !== void 0 && Date.now() > req.expires)
        pendingFocusRestore = null;
    } else {
      pendingFocusRestore = null;
      const fr = req.r, fc = req.c, caretAtEnd3 = req.caretAtEnd;
      const textOffset = req.textOffset ?? null;
      const textOffsetEnd = req.textOffsetEnd ?? null;
      const isCreation = req.expires !== void 0;
      const userMovedFocusAway = () => {
        const holder = document.activeElement;
        if (holder == null || !holder.instanceOf(HTMLElement))
          return false;
        const isSink = isImeSinkElement(holder);
        return shouldTreatAsUserMovedFocusAway({
          holder,
          table,
          isStealLike: isStealLikeFocus(holder, table),
          isImeSink: isSink,
          msSinceOutsidePointer: Date.now() - lastOutsidePointerAt
        });
      };
      const popupCell = toolbar.cellRC;
      const holder0 = document.activeElement;
      const rebindPopup = !isCreation && toolbar.popupOpen && popupCell != null && popupCell.r === fr && popupCell.c === fc && holder0 != null && holder0.instanceOf(HTMLElement) && !!holder0.closest(".vt-c-strip, .vt-a-strip");
      const rebindNow = () => {
        const tdP = cellMap[fr]?.[fc];
        if (!tdP || !tdP.isConnected)
          return false;
        toolbarBind(tdP, fr, fc, true);
        showEditingUi();
        restoredNow = true;
        disarmFocusRestore();
        return true;
      };
      const tryInitialFocus = () => {
        const td = cellMap[fr]?.[fc];
        if (!td || !td.isConnected) {
          if (isCreation && req.expires !== void 0 && Date.now() < req.expires) {
            pendingFocusRestore = req;
          }
          return false;
        }
        if (!isCreation && userMovedFocusAway())
          return false;
        if (!isCreation && imeSink && imeSinkComposing && imeSink.isConnected) {
          setPendingImeTransfer((text) => {
            if (!td.isConnected) {
              disarmFocusRestore();
              return;
            }
            if (focusCell(fr, fc, caretAtEnd3, textOffset, textOffsetEnd) || document.activeElement === td) {
              const keys = pendingKeys.splice(0, pendingKeys.length);
              disarmFocusRestore();
              if (keys.length)
                replayKeys(td, keys);
              if (text) {
                if (!insertCommittedText(td, text))
                  replayKeys(td, [...text]);
              }
              finishInitialFocus(fr, fc);
            } else {
              disarmFocusRestore();
              const tc = toolbar.cellEl;
              if ((!tc || !tc.isConnected || table.contains(tc)) && !selRects.length && !toolbar.popupOpen && document.body.dataset.vtPopupOpen !== "1") {
                toolbar.hide();
                hideEditingUi();
              }
            }
          });
          restoredNow = true;
          return true;
        }
        if (document.activeElement === td || focusCell(fr, fc, caretAtEnd3, textOffset, textOffsetEnd)) {
          if (document.activeElement === td) {
            flushPendingKeys(td);
            finishInitialFocus(fr, fc);
            return true;
          }
        }
        if (!isCreation)
          return false;
        if (req.expires !== void 0 && Date.now() < req.expires) {
          const holder = document.activeElement;
          const yieldsToUser = holder != null && holder.instanceOf(HTMLElement) && holder !== document.body && !isImeSinkElement(holder) && !holder.closest(".cm-editor");
          if (!yieldsToUser)
            window.setTimeout(tryInitialFocus, 150);
        }
        return false;
      };
      if (rebindPopup) {
        if (!rebindNow())
          window.requestAnimationFrame(() => {
            if (!rebindNow())
              disarmFocusRestore();
          });
      } else if (isCreation) {
        window.requestAnimationFrame(tryInitialFocus);
      } else if (!(restoredNow = tryInitialFocus())) {
        window.requestAnimationFrame(() => {
          if (!tryInitialFocus()) {
            disarmFocusRestore();
            if (!table.contains(document.activeElement) && !isImeSinkElement(document.activeElement) && !selRects.length && !toolbar.popupOpen && document.body.dataset.vtPopupOpen !== "1") {
              const tc = toolbar.cellEl;
              if (!tc || !tc.isConnected || table.contains(tc))
                toolbar.hide();
              hideEditingUi();
            }
          }
        });
      }
    }
  }
  if (!pendingFocusRestore && !restoredNow && !imeSinkComposing) {
    const rc = reviveRC ?? (lastTableFocus && lastTableFocus.host === el && Date.now() - lastTableFocus.at < 2e3 && Date.now() - lastOutsidePointerAt > 2e3 ? { r: lastTableFocus.r, c: lastTableFocus.c, off: lastTableFocus.off, end: lastTableFocus.end } : null);
    if (rc) {
      const tdRv = cellMap[rc.r]?.[rc.c];
      if (tdRv?.isConnected) {
        focusCell(rc.r, rc.c, false, rc.off, rc.end);
      }
    }
  }
  if (pendingScrollAnchor && pendingScrollAnchor.host === el) {
    const anchor = pendingScrollAnchor;
    pendingScrollAnchor = null;
    const restore = () => {
      if (!anchor.scroller.isConnected || !el.isConnected || Date.now() > anchor.expires)
        return;
      if (Date.now() - lastTouchScrollAt < 800)
        return;
      const nowOffset = el.getBoundingClientRect().top - anchor.scroller.getBoundingClientRect().top;
      const target = Math.max(0, anchor.scrollTop + (anchor.offsetTop - nowOffset));
      if (Math.abs(anchor.scroller.scrollTop - target) > 4) {
        anchor.scroller.scrollTop = target;
      }
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(restore));
    for (const t2 of [100, 250, 450, 700, 1e3, 1400, 1900, 2500, 3200, 4e3]) {
      window.setTimeout(restore, t2);
    }
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => clearVisualSnapshot(el)));
}
function caretAtStart2(td) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed)
    return false;
  const cr = sel.getRangeAt(0);
  if (!td.contains(cr.startContainer))
    return false;
  const probe = document.createRange();
  probe.selectNodeContents(td);
  probe.setEnd(cr.startContainer, cr.startOffset);
  return probe.toString().length === 0;
}
function caretAtEnd2(td) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed)
    return false;
  const cr = sel.getRangeAt(0);
  if (!td.contains(cr.endContainer))
    return false;
  const probe = document.createRange();
  probe.selectNodeContents(td);
  probe.setStart(cr.endContainer, cr.endOffset);
  return probe.toString().length === 0;
}
function caretLineTop(td) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.focusNode)
    return null;
  const node = sel.focusNode;
  const off = sel.focusOffset;
  const direct = Array.from(sel.getRangeAt(0).getClientRects());
  if (direct.length > 0)
    return direct[0].top;
  const probe = document.createRange();
  try {
    const len = node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length;
    probe.setStart(node, off);
    probe.setEnd(node, Math.min(off + 1, len));
    if (!probe.collapsed) {
      const rects = Array.from(probe.getClientRects());
      if (rects.length > 0)
        return rects[0].top;
    }
    probe.setEnd(node, off);
    probe.setStart(node, Math.max(0, off - 1));
    if (!probe.collapsed) {
      const rects = Array.from(probe.getClientRects());
      if (rects.length > 0)
        return rects[rects.length - 1].top;
    }
  } catch {
  }
  return null;
}
function contentLineTop(td, first) {
  const range = document.createRange();
  range.selectNodeContents(td);
  const rects = Array.from(range.getClientRects());
  if (rects.length === 0)
    return null;
  return first ? Math.min(...rects.map((r) => r.top)) : Math.max(...rects.map((r) => r.top));
}
function caretOnFirstLine(td) {
  const top = caretLineTop(td);
  if (top === null)
    return true;
  const first = contentLineTop(td, true);
  if (first === null)
    return true;
  return top - first <= 6;
}
function caretOnLastLine(td) {
  const top = caretLineTop(td);
  if (top === null)
    return true;
  const last = contentLineTop(td, false);
  if (last === null)
    return true;
  return last - top <= 6;
}
function keepCaretXInTd(td, x) {
  const rect = td.getBoundingClientRect();
  const y = rect.top + rect.height / 2;
  const doc = document;
  let node = null;
  let off = 0;
  try {
    const hit = compatCaretRangeFromPoint(doc, x, y);
    if (hit) {
      node = hit.startContainer;
      off = hit.startOffset;
    } else {
      const p = doc.caretPositionFromPoint ? doc.caretPositionFromPoint(x, y) : null;
      if (p) {
        node = p.offsetNode;
        off = p.offset;
      }
    }
  } catch {
    return;
  }
  if (!node)
    return;
  if (!td.contains(node)) {
    placeCaretAtTextOffset(td, x > rect.left + rect.width / 2 ? td.textContent?.length ?? 0 : 0);
    return;
  }
  const rng = document.createRange();
  rng.setStart(node, off);
  rng.collapse(true);
  const sel = window.getSelection();
  if (!sel)
    return;
  sel.removeAllRanges();
  sel.addRange(rng);
}
function normalizeCellHtml(html) {
  const trimmed = html.replace(/^[\u00a0\u200B\uFEFF\t\n\r\f\v]+/, "");
  if (!trimmed.trim())
    return "";
  if (/^(?:(?:<div[^>]*>)?\s*<br\s*\/?>\s*(?:<\/div>)?|(?:&nbsp;|\u00a0|\s))+$/.test(trimmed))
    return "";
  return trimmed.replace(/^<(div|p)>\s*(<br\s*\/?>)?\s*<\/\1>/i, "").replace(/^(&nbsp;|\u00a0|[\t\n\r\f\v])+/, "").replace(/&lt;(br\s*\/?)&gt;/gi, "<$1>");
}
function caretTextOffsetInTd(td) {
  if (isWysiwyg(td))
    return caretSourceOffset(td);
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0)
    return null;
  const range = sel.getRangeAt(0);
  if (!range.collapsed || !td.contains(range.startContainer))
    return null;
  const probe = range.cloneRange();
  probe.selectNodeContents(td);
  try {
    probe.setEnd(range.startContainer, range.startOffset);
  } catch {
    return null;
  }
  const len = probe.toString().length;
  return Number.isFinite(len) ? len : null;
}
function placeCaretAtTextOffset(td, offset) {
  if (isWysiwyg(td))
    return placeCaretAtSourceOffset(td, offset);
  const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, offset);
  let node;
  while (node = walker.nextNode()) {
    const len = node.textContent?.length ?? 0;
    if (remaining <= len) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      const range = document.createRange();
      try {
        range.setStart(node, remaining);
        range.collapse(true);
        sel?.addRange(range);
      } catch {
        break;
      }
      return;
    }
    remaining -= len;
  }
  placeCaretFallbackAtEnd(td);
}
function placeCaretFallbackAtEnd(td) {
  const sel = window.getSelection();
  if (!sel)
    return;
  const range = document.createRange();
  range.selectNodeContents(td);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}
function shiftIndex(v, deltas) {
  const sorted = deltas.slice().sort((a, b) => a.at - b.at);
  let out = v;
  let cursor = 0;
  for (const { at, d } of sorted) {
    const atNow = at + cursor;
    if (d > 0) {
      if (out >= atNow)
        out += d;
      cursor += d;
    } else {
      const n = -d;
      if (out >= atNow && out <= atNow + n - 1)
        return -1;
      if (out > atNow + n - 1)
        out -= n;
      cursor -= n;
    }
  }
  return out;
}
function populateCell(td, raw, grid, sourcePath, resolveImage, onTodoToggle, onOpenLink) {
  const protectedRaw = raw.replace(/`([^`\n]+)`/g, (_m, c) => "<code>" + escapeHtml(c) + "</code>");
  td.replaceChildren(...parseTrustedHtml(protectedRaw).childNodes);
  if (/^=[A-Z]+\(/i.test(raw)) {
    td.textContent = evalFormula(grid, raw);
  }
  renderHtml(td);
  renderInlineCode(td);
  renderMarkdown(td);
  renderTodos(td, onTodoToggle);
  renderImages(td, sourcePath, resolveImage);
  renderWikiLinks(td, onOpenLink);
}
var MATH_RE = /\$\$([^$]+?)\$\$|\$(\S(?:[^$\n]*?\S)?)\$/g;
function renderMathInNode(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !text.includes("$"))
      continue;
    if (node.parentElement?.closest("code"))
      continue;
    targets.push(node);
  }
  let found = false;
  for (const textNode of targets) {
    const frag = splitMath(textNode.textContent);
    if (!frag)
      continue;
    textNode.replaceWith(frag);
    found = true;
  }
  return found;
}
function splitMath(text) {
  MATH_RE.lastIndex = 0;
  let match;
  let last = 0;
  let matched = false;
  const frag = createFragment();
  ;
  ;
  while (match = MATH_RE.exec(text)) {
    if (match.index > last)
      frag.appendChild(document.createTextNode(text.slice(last, match.index)));
    const display = match[1] !== void 0;
    const source = (match[1] ?? match[2] ?? "").trim();
    try {
      frag.appendChild((0, import_obsidian5.renderMath)(source, display));
    } catch {
      frag.appendChild(document.createTextNode(match[0]));
    }
    matched = true;
    last = MATH_RE.lastIndex;
  }
  if (!matched)
    return null;
  if (last < text.length)
    frag.appendChild(document.createTextNode(text.slice(last)));
  return frag;
}
function renderHtml(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !text.includes("<"))
      continue;
    if (node.parentElement?.closest("code"))
      continue;
    targets.push(node);
  }
  for (const textNode of targets) {
    const text = textNode.textContent;
    if (!/<[a-z][a-z0-9]*\b[^>]*>/i.test(text) && !/<\/[a-z]+>/i.test(text))
      continue;
    textNode.replaceWith(...parseTrustedHtml(text).childNodes);
  }
}
function renderMarkdown(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !/[*_~=`#]/.test(text))
      continue;
    if (node.parentElement?.closest("b, i, mark, s, a, code, img, label"))
      continue;
    targets.push(node);
  }
  for (const textNode of targets) {
    const html = mdInlineToHtml(textNode.textContent);
    if (html === textNode.textContent)
      continue;
    textNode.replaceWith(...parseTrustedHtml(html).childNodes);
  }
}
function renderInlineCode(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !text.includes("`"))
      continue;
    if (node.parentElement?.closest("code"))
      continue;
    targets.push(node);
  }
  for (const textNode of targets) {
    if (!/`[^`]+`/.test(textNode.textContent))
      continue;
    const html = mdInlineToHtml(textNode.textContent);
    if (html === textNode.textContent)
      continue;
    textNode.replaceWith(...parseTrustedHtml(html).childNodes);
  }
}
var TODO_LINE_RE = /^-\s*\[([ xX])\]\s*(.*)$/;
function renderTodos(root, onTodoToggle) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !/-\s*\[[ xX]\]/.test(text))
      continue;
    if (node.parentElement?.closest("code, label"))
      continue;
    targets.push(node);
  }
  for (const textNode of targets) {
    const text = textNode.textContent;
    const lines = text.split("\n");
    let hasTodo = false;
    const frag = createFragment();
    ;
    ;
    const buildTaskItem = (m) => {
      hasTodo = true;
      const item = createDiv();
      item.className = "vt-task-item";
      const cb = item.createEl("input");
      cb.type = "checkbox";
      cb.checked = m[1] !== " ";
      cb.dataset.vtOn = cb.checked ? "1" : "0";
      cb.tabIndex = -1;
      cb.style.margin = `0.225em 0 0`;
      cb.style.fontSize = `inherit`;
      cb.style.width = `1em`;
      cb.style.height = `1em`;
      cb.style.boxSizing = `border-box`;
      const hit = createSpan();
      hit.className = "vt-cb-hit";
      hit.style.display = `inline-flex`;
      hit.style.padding = `5px`;
      hit.style.margin = `-5px`;
      hit.style.marginTop = `calc(-5px + 0.1em)`;
      hit.style.cursor = `pointer`;
      hit.style.borderRadius = `4px`;
      hit.addEventListener("mousedown", (e) => e.preventDefault());
      if (onTodoToggle) {
        hit.addEventListener("pointerdown", (e) => e.stopPropagation());
        hit.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!root.closest(".cm-editor"))
            return;
          const boxes = Array.from(root.querySelectorAll('.vt-task-item input[type="checkbox"]'));
          const idx = boxes.indexOf(cb);
          if (idx < 0)
            return;
          const next = cb.dataset.vtOn !== "1";
          cb.checked = next;
          cb.dataset.vtOn = next ? "1" : "0";
          onTodoToggle(idx, next);
        });
      }
      hit.appendChild(cb);
      item.appendChild(hit);
      const span = createSpan();
      span.textContent = m[2] ?? "";
      item.appendChild(span);
      return item;
    };
    const outs = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(TODO_LINE_RE);
      if (m) {
        outs.push({ kind: "task", s: line, m });
        continue;
      }
      if (!line.trim()) {
        let nx = -1;
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].trim()) {
            nx = j;
            break;
          }
        }
        if (nx >= 0 && TODO_LINE_RE.test(lines[nx]))
          continue;
      }
      outs.push({ kind: "text", s: line + (i < lines.length - 1 ? "\n" : "") });
    }
    for (let i = 0; i < outs.length; i++) {
      if (outs[i].kind !== "task")
        continue;
      const prev = outs[i - 1];
      if (prev && prev.kind === "text")
        prev.s = prev.s.replace(/\n+$/, "");
      const next = outs[i + 1];
      if (next && next.kind === "text")
        next.s = next.s.replace(/^\n+/, "");
    }
    for (const out of outs) {
      if (out.kind === "task") {
        frag.appendChild(buildTaskItem(out.m));
      } else if (out.s) {
        frag.appendChild(document.createTextNode(out.s));
      }
    }
    if (!hasTodo)
      continue;
    const head = frag.firstChild;
    const tail = frag.lastChild;
    textNode.replaceWith(frag);
    const isItem = (n) => !!n && n.nodeName === "DIV" && n.classList.contains("vt-task-item");
    if (isItem(tail)) {
      let s = tail.nextSibling;
      while (s && s.nodeName === "BR") {
        const nx = s.nextSibling;
        s.remove();
        s = nx;
      }
    }
    if (isItem(head)) {
      let s = head.previousSibling;
      while (s && s.nodeName === "BR") {
        const pv = s.previousSibling;
        s.remove();
        s = pv;
      }
    }
  }
}
var IMG_RE = /!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g;
function renderImages(root, sourcePath, resolveImage) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (!text || !text.includes("!"))
      continue;
    if (node.parentElement?.closest("code, img"))
      continue;
    targets.push(node);
  }
  for (const textNode of targets) {
    IMG_RE.lastIndex = 0;
    const text = textNode.textContent;
    let match;
    let last = 0;
    let found = false;
    const frag = createFragment();
    ;
    ;
    while (match = IMG_RE.exec(text)) {
      if (match.index > last)
        frag.appendChild(document.createTextNode(text.slice(last, match.index)));
      if (isWikiLinkInsideBackticks(text, match.index)) {
        frag.appendChild(document.createTextNode(match[0]));
        found = true;
        last = IMG_RE.lastIndex;
        continue;
      }
      const linkText = match[1].trim();
      const sizeText = (match[2] ?? "").trim();
      const sizeNum = /^\d+$/.test(sizeText) ? parseInt(sizeText, 10) : null;
      const altText = sizeNum === null ? sizeText : "";
      const src = resolveImage(linkText);
      if (src) {
        const img = frag.createEl("img");
        img.src = src;
        img.alt = altText || linkText;
        img.style.maxWidth = `100%`;
        if (sizeNum !== null)
          img.style.width = `${sizeNum}px`;
        frag.appendChild(img);
      } else {
        frag.appendChild(document.createTextNode(match[0]));
      }
      found = true;
      last = IMG_RE.lastIndex;
    }
    if (!found)
      continue;
    if (last < text.length)
      frag.appendChild(document.createTextNode(text.slice(last)));
    textNode.replaceWith(frag);
  }
}
var WIKILINK_RE = /\[\[([^\]|#^]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;
function renderWikiLinks(root, onOpenLink) {
  if (!onOpenLink)
    return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  let node;
  while (node = walker.nextNode()) {
    const text = node.textContent;
    if (text && text.includes("[["))
      targets.push(node);
  }
  for (const textNode of targets) {
    const text = textNode.textContent;
    WIKILINK_RE.lastIndex = 0;
    if (!WIKILINK_RE.test(text))
      continue;
    const frag = createFragment();
    ;
    ;
    let last = 0;
    WIKILINK_RE.lastIndex = 0;
    let m;
    while (m = WIKILINK_RE.exec(text)) {
      if (m.index > 0 && text[m.index - 1] === "!")
        continue;
      if (isWikiLinkInsideBackticks(text, m.index))
        continue;
      if (m.index > last)
        frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const linkText = m[1].trim();
      const display = m[2]?.trim() || linkText;
      const a = frag.createEl("a");
      a.className = "internal-link";
      a.href = linkText;
      a.textContent = display;
      let jumped = false;
      const jump = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (jumped)
          return;
        jumped = true;
        window.setTimeout(() => {
          jumped = false;
        }, 500);
        onOpenLink(linkText);
      };
      a.addEventListener("pointerdown", jump);
      a.addEventListener("click", jump);
      frag.appendChild(a);
      last = WIKILINK_RE.lastIndex;
    }
    if (last < text.length)
      frag.appendChild(document.createTextNode(text.slice(last)));
    textNode.replaceWith(frag);
  }
}
function cellPlainText(html) {
  return parseTrustedHtml(html.replace(/<br\s*\/?>/gi, "\n")).textContent ?? "";
}
function toggleWrapMd(src, delim) {
  if (src.length >= delim.length * 2 && src.startsWith(delim) && src.endsWith(delim)) {
    return src.slice(delim.length, src.length - delim.length);
  }
  if (!src.trim())
    return src;
  return delim + src + delim;
}
function stripInlineFormat(src) {
  return src.replace(/<\/?(?:b|i|u|s|em|strong|mark|sub|sup|small|big|del|ins|kbd|font|span)\b[^>]*>/gi, "");
}
var VTABLE_CELLS_MIME = "web application/x-vtable-source";
function cellHtmlForClipboard(src) {
  return src.replace(/\r?\n/g, "<br>");
}
function packVtCells(cells) {
  return JSON.stringify({ v: 1, cells });
}
function unpackVtCells(json) {
  try {
    const o = JSON.parse(json);
    if (o == null || typeof o !== "object" || !("cells" in o))
      return null;
    const cells = o.cells;
    if (!Array.isArray(cells))
      return null;
    const out = [];
    for (const row of cells) {
      if (!Array.isArray(row))
        return null;
      const line = [];
      for (const cell2 of row) {
        if (typeof cell2 !== "string")
          return null;
        line.push(cell2);
      }
      out.push(line);
    }
    return out.length ? out : null;
  } catch {
    return null;
  }
}
function writeSystemClipboard(plain, html, vtCells) {
  const clip = navigator.clipboard;
  const legacyCopy = () => {
    const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    try {
      const ta = document.body.createEl("textarea");
      ta.value = plain;
      ta.setAttribute("readonly", "");
      ta.setCssProps({ position: "fixed", opacity: "0", left: "-9999px", top: "0" });
      ta.focus();
      ta.select();
      const ok = compatExecCommand(document, "copy");
      ta.remove();
      if (prevActive && prevActive.isConnected)
        prevActive.focus();
      return !!ok;
    } catch {
      if (prevActive && prevActive.isConnected)
        prevActive.focus();
      return false;
    }
  };
  const writePlainOnly = (notifyOnFail) => {
    const onFail = () => {
      const ok = legacyCopy();
      if (!ok && notifyOnFail) {
        new import_obsidian5.Notice(t("\u5199\u5165\u7CFB\u7EDF\u526A\u8D34\u677F\u5931\u8D25\uFF08\u53EF\u80FD\u672A\u6388\u6743\uFF09", "Failed to write system clipboard"));
      }
    };
    if (!clip || typeof clip.writeText !== "function") {
      onFail();
      return;
    }
    try {
      const p = clip.writeText(plain);
      void p?.catch?.(() => onFail());
    } catch {
      onFail();
    }
  };
  if (resolveClipboardWriteStrategy(import_obsidian5.Platform.isAndroidApp) === "text-only") {
    writePlainOnly(true);
    return;
  }
  if (!clip || typeof clip.write !== "function" || typeof ClipboardItem === "undefined") {
    writePlainOnly(false);
    return;
  }
  try {
    if (!shouldIncludeCustomClipboardMime(import_obsidian5.Platform.isAndroidApp)) {
      writePlainOnly(true);
      return;
    }
    void clip.write([new ClipboardItem({ "text/plain": plain, "text/html": html, [VTABLE_CELLS_MIME]: vtCells })]).catch(() => writePlainOnly(false));
  } catch {
    writePlainOnly(false);
  }
}
function copyCtxToClipboard(ctx) {
  const srcCells = [];
  const ts = ctx.textSel;
  if (!(ctx.sel && ctx.sel.rects.length) && ts && ts.b > ts.a) {
    const src = ctx.grid[ctx.r]?.[ctx.c]?.t ?? "";
    const piece = src.slice(Math.max(0, ts.a), Math.min(src.length, ts.b));
    writeSystemClipboard(cellPlainText(piece), "<table><tr><td>" + cellHtmlForClipboard(piece) + "</td></tr></table>", packVtCells([[piece]]));
    return;
  }
  if (ctx.sel && ctx.sel.rects.length) {
    for (const rc of ctx.sel.rects) {
      for (let r = rc.r1; r <= rc.r2; r++) {
        const row = [];
        for (let c = rc.c1; c <= rc.c2; c++) {
          const cd = ctx.grid[r]?.[c];
          row.push(cd ? cd.t : "");
        }
        srcCells.push(row);
      }
    }
  } else {
    const cd = ctx.grid[ctx.r]?.[ctx.c];
    srcCells.push([cd ? cd.t : ""]);
  }
  const plain = srcCells.map((row) => row.map(cellPlainText).join("	")).join("\n");
  const html = "<table>" + srcCells.map((row) => "<tr>" + row.map((src) => "<td>" + cellHtmlForClipboard(src) + "</td>").join("") + "</tr>").join("") + "</table>";
  writeSystemClipboard(plain, html, packVtCells(srcCells));
}
function clearCtxContent(ctx) {
  if (ctx.sel && ctx.sel.rects.length) {
    ctx.sel.clearContent();
    return;
  }
  const ts = ctx.textSel;
  const cd = ctx.grid[ctx.r]?.[ctx.c];
  if (ts && ts.b > ts.a && cd) {
    const a = Math.max(0, ts.a);
    const b = Math.min(cd.t.length, ts.b);
    ctx.apply(() => {
      cd.t = cd.t.slice(0, a) + cd.t.slice(b);
    });
    return;
  }
  ctx.apply(() => {
    ctx.grid[ctx.r][ctx.c].t = "";
  });
}
function plainToCellHtml(text) {
  return escapeHtml(text).replace(/\n/g, "<br>");
}
function applyClipboardText(ctx, text) {
  const rows = text.replace(/\r/g, "").split("\n").map((l) => l.split("	"));
  if (ctx.sel && ctx.sel.rects.length) {
    const rc = ctx.sel.rects[0];
    ctx.apply(() => {
      for (let dr = 0; dr < rows.length; dr++) {
        for (let dc = 0; dc < rows[dr].length; dc++) {
          const cd = ctx.grid[rc.r1 + dr]?.[rc.c1 + dc];
          if (!cd || !visible(cd))
            continue;
          cd.t = plainToCellHtml(rows[dr][dc]);
        }
      }
    });
    return;
  }
  ctx.apply(() => {
    const cd = ctx.grid[ctx.r]?.[ctx.c];
    if (!cd)
      return;
    cd.t = plainToCellHtml(text);
  });
}
function pasteCtxCells(ctx, cells) {
  const sel = ctx.sel;
  const r0 = sel && sel.rects.length ? sel.rects[0].r1 : ctx.r;
  const c0 = sel && sel.rects.length ? sel.rects[0].c1 : ctx.c;
  ctx.apply(() => {
    for (let dr = 0; dr < cells.length; dr++) {
      for (let dc = 0; dc < cells[dr].length; dc++) {
        const cd = ctx.grid[r0 + dr]?.[c0 + dc];
        if (!cd || !visible(cd))
          continue;
        cd.t = cells[dr][dc];
      }
    }
  });
}
function applyClipboardHtml(ctx, html) {
  if (/<table[\s>]/i.test(html)) {
    const rows = [];
    for (const tr of Array.from(parseTrustedHtml(html).querySelectorAll("tr"))) {
      const row = [];
      for (const cellEl of Array.from(tr.querySelectorAll("td, th"))) {
        const piece2 = htmlToSourcePiece(cellEl.innerHTML);
        row.push(piece2 || (cellEl.textContent ?? ""));
      }
      if (row.length)
        rows.push(row);
    }
    if (!rows.length)
      return false;
    pasteCtxCells(ctx, rows);
    return true;
  }
  const piece = htmlToSourcePiece(html);
  if (!piece)
    return false;
  pasteCtxCells(ctx, [[piece]]);
  return true;
}
function pasteCtxFromClipboard(ctx) {
  const clip = navigator.clipboard;
  const byText = () => {
    if (!clip || typeof clip.readText !== "function") {
      new import_obsidian5.Notice(t("\u65E0\u6CD5\u8BFB\u53D6\u526A\u8D34\u677F\uFF08\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\uFF09", "Cannot read clipboard (unsupported)"));
      return;
    }
    void clip.readText().then((text) => {
      if (text)
        applyClipboardText(ctx, text);
      else
        new import_obsidian5.Notice(t("\u526A\u8D34\u677F\u4E3A\u7A7A", "Clipboard is empty"));
    }).catch(() => {
      new import_obsidian5.Notice(t("\u65E0\u6CD5\u8BFB\u53D6\u526A\u8D34\u677F\uFF08\u53EF\u80FD\u672A\u6388\u6743\uFF09", "Cannot read clipboard (permission denied)"));
    });
  };
  if (resolveClipboardReadStrategy(import_obsidian5.Platform.isAndroidApp) === "text-only" || !clip || typeof clip.read !== "function" || typeof ClipboardItem === "undefined") {
    byText();
    return;
  }
  void clip.read().then(async (items) => {
    for (const item of items) {
      const types = item.types ?? [];
      try {
        const vtType = types.find((ty) => ty.toLowerCase() === VTABLE_CELLS_MIME);
        if (vtType) {
          const cells = unpackVtCells(await (await item.getType(vtType)).text());
          if (cells) {
            pasteCtxCells(ctx, cells);
            return;
          }
        }
        if (types.includes("text/html")) {
          const html = await (await item.getType("text/html")).text();
          if (applyClipboardHtml(ctx, html))
            return;
        }
      } catch {
      }
    }
    for (const item of items) {
      try {
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          if (text) {
            applyClipboardText(ctx, text);
            return;
          }
        }
      } catch {
      }
    }
    byText();
  }).catch(() => byText());
}
function alignCtx(ctx, mode) {
  if (ctx.sel) {
    ctx.sel.align(mode);
    return;
  }
  ctx.apply(() => {
    const cd = ctx.grid[ctx.r]?.[ctx.c];
    if (!cd)
      return;
    if (mode === "l")
      delete cd.a;
    else
      cd.a = mode;
  });
}
function alignVCtx(ctx, mode) {
  if (ctx.sel) {
    ctx.sel.alignV(mode);
    return;
  }
  ctx.apply(() => {
    const cd = ctx.grid[ctx.r]?.[ctx.c];
    if (!cd)
      return;
    if (mode === "t")
      delete cd.va;
    else
      cd.va = mode;
  });
}
function noticeNoSelTarget() {
  new import_obsidian5.Notice(t("\u8BF7\u5148\u9009\u4E2D\u5355\u5143\u683C\u6216\u5355\u5143\u683C\u5185\u7684\u6587\u5B57", "Select some cells or text inside a cell first"));
}
function wrapCtx(ctx, tag) {
  if (ctx.sel && ctx.sel.rects.length) {
    ctx.sel.wrapTag(tag);
    return;
  }
  if (!ctx.textSel) {
    noticeNoSelTarget();
    return;
  }
  const { a, b } = ctx.textSel;
  ctx.applyFragment((src) => {
    const wrapped = toggleWrapTag(src.slice(a, b), tag);
    const end = a + wrapped.length;
    return { next: src.slice(0, a) + wrapped + src.slice(b), caret: end, sel: { a, b: end } };
  });
}
function codeCtx(ctx) {
  if (ctx.sel && ctx.sel.rects.length) {
    ctx.sel.code();
    return;
  }
  if (!ctx.textSel) {
    noticeNoSelTarget();
    return;
  }
  const { a, b } = ctx.textSel;
  ctx.applyFragment((src) => {
    const wrapped = toggleWrapMd(src.slice(a, b), "`");
    const end = a + wrapped.length;
    return { next: src.slice(0, a) + wrapped + src.slice(b), caret: end, sel: { a, b: end } };
  });
}
function clearFormatCtx(ctx) {
  if (ctx.sel && ctx.sel.rects.length) {
    ctx.sel.stripFormat();
    return;
  }
  if (!ctx.textSel) {
    noticeNoSelTarget();
    return;
  }
  const { a, b } = ctx.textSel;
  ctx.applyFragment((src) => {
    const stripped = stripInlineFormat(src.slice(a, b));
    const end = a + stripped.length;
    return { next: src.slice(0, a) + stripped + src.slice(b), caret: end, sel: { a, b: end } };
  });
}
function clearContentCtx(ctx) {
  if (ctx.sel && ctx.sel.rects.length) {
    ctx.sel.clearContent();
    return;
  }
  if (!ctx.textSel) {
    noticeNoSelTarget();
    return;
  }
  const { a, b } = ctx.textSel;
  ctx.applyFragment((src) => {
    if (!src.slice(a, b).trim())
      return null;
    return { next: src.slice(0, a) + src.slice(b), caret: a };
  });
}
function pickColorCtx(ctx) {
  if (ctx.sel && ctx.sel.rects.length) {
    ctx.sel.pickColor();
    return;
  }
  const cd = ctx.grid[ctx.r]?.[ctx.c];
  if (!ctx.onPickColor)
    return;
  ctx.onPickColor(cd?.bg ?? "", (color) => {
    ctx.apply(() => {
      const cd2 = ctx.grid[ctx.r]?.[ctx.c];
      if (!cd2)
        return;
      if (color)
        cd2.bg = color;
      else
        delete cd2.bg;
    });
  });
}
var VT_MENU_ACTIONS = {
  "vt.copy": { zh: "\u590D\u5236", en: "Copy", icon: "copy", exec: (ctx) => copyCtxToClipboard(ctx) },
  "vt.paste": { zh: "\u7C98\u8D34", en: "Paste", icon: "clipboard-paste", exec: (ctx) => pasteCtxFromClipboard(ctx) },
  "vt.cut": {
    zh: "\u526A\u5207",
    en: "Cut",
    icon: "scissors",
    exec: (ctx) => {
      copyCtxToClipboard(ctx);
      clearCtxContent(ctx);
    }
  },
  "vt.delete": { zh: "\u5220\u9664\u5185\u5BB9", en: "Delete content", icon: "eraser", exec: (ctx) => clearCtxContent(ctx) },
  "vt.clearContent": { zh: "\u6E05\u7A7A\u6240\u9009\u5185\u5BB9", en: "Clear selection", icon: "eraser", exec: (ctx) => clearContentCtx(ctx) },
  "vt.bold": { zh: "\u52A0\u7C97", en: "Bold", icon: "bold", exec: (ctx) => wrapCtx(ctx, "b") },
  "vt.italic": { zh: "\u659C\u4F53", en: "Italic", icon: "italic", exec: (ctx) => wrapCtx(ctx, "i") },
  // 样式族扩编（2026-11-04 用户令：markdown/html 多加）：目标=用户选区（选框批量/文字选区片段），
  // 存储与 b/i 同形（HTML 对称标签，均在 wysiwyg HTML_PAIR_TAGS 内）；code 走 markdown 反引号族
  "vt.strike": { zh: "\u5220\u9664\u7EBF", en: "Strikethrough", icon: "strikethrough", exec: (ctx) => wrapCtx(ctx, "s") },
  "vt.highlight": { zh: "\u9AD8\u4EAE", en: "Highlight", icon: "highlighter", exec: (ctx) => wrapCtx(ctx, "mark") },
  "vt.underline": { zh: "\u4E0B\u5212\u7EBF", en: "Underline", icon: "underline", exec: (ctx) => wrapCtx(ctx, "u") },
  "vt.subscript": { zh: "\u4E0B\u6807", en: "Subscript", icon: "subscript", exec: (ctx) => wrapCtx(ctx, "sub") },
  "vt.superscript": { zh: "\u4E0A\u6807", en: "Superscript", icon: "superscript", exec: (ctx) => wrapCtx(ctx, "sup") },
  "vt.code": { zh: "\u884C\u5185\u4EE3\u7801", en: "Inline code", icon: "code", exec: (ctx) => codeCtx(ctx) },
  "vt.clearFormat": { zh: "\u6E05\u9664\u683C\u5F0F", en: "Clear formatting", icon: "remove-formatting", exec: (ctx) => clearFormatCtx(ctx) },
  // 对齐六项：有选区走选区批量；无选区（右键单格，ctx.sel=null）对右键格直接生效
  "vt.alignL": { zh: "\u5C45\u5DE6", en: "Align left", icon: "align-left", exec: (ctx) => alignCtx(ctx, "l") },
  "vt.alignC": { zh: "\u5C45\u4E2D", en: "Align center", icon: "align-center", exec: (ctx) => alignCtx(ctx, "c") },
  "vt.alignR": { zh: "\u5C45\u53F3", en: "Align right", icon: "align-right", exec: (ctx) => alignCtx(ctx, "r") },
  "vt.alignT": { zh: "\u9876\u5BF9\u9F50", en: "Align top", icon: "arrow-up-to-line", exec: (ctx) => alignVCtx(ctx, "t") },
  "vt.alignM": { zh: "\u5782\u76F4\u5C45\u4E2D", en: "Align middle", icon: "align-vertical-justify-center", exec: (ctx) => alignVCtx(ctx, "m") },
  "vt.alignB": { zh: "\u5E95\u5BF9\u9F50", en: "Align bottom", icon: "arrow-down-to-line", exec: (ctx) => alignVCtx(ctx, "b") },
  // 底色（恒可见）：选框 → 批量；无选框 → 右键格单格
  "vt.pickColor": { zh: "\u8BBE\u7F6E\u5E95\u8272\u2026", en: "Set color\u2026", icon: "paintbrush", exec: (ctx) => pickColorCtx(ctx) },
  "vt.insRowAbove": {
    zh: "\u4E0A\u65B9\u63D2\u5165\u884C",
    en: "Insert row above",
    icon: "arrow-up",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.insRowAbove();
        return;
      }
      const fr = ctx.focusR();
      ctx.apply(() => insertRow(ctx.grid, ctx.r - 1), { dr: fr >= 0 && fr >= ctx.r ? 1 : 0 });
    }
  },
  "vt.insRowBelow": {
    zh: "\u4E0B\u65B9\u63D2\u5165\u884C",
    en: "Insert row below",
    icon: "arrow-down",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.insRowBelow();
        return;
      }
      const fr = ctx.focusR();
      ctx.apply(() => insertRow(ctx.grid, ctx.r), { dr: fr >= 0 && fr > ctx.r ? 1 : 0 });
    }
  },
  "vt.delRow": {
    zh: "\u5220\u9664\u672C\u884C",
    en: "Delete row",
    icon: "trash",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.delRows();
        return;
      }
      ctx.apply(() => deleteRow(ctx.grid, ctx.r), { dr: -1, resetCaret: true });
    }
  },
  "vt.insColLeft": {
    zh: "\u5DE6\u4FA7\u63D2\u5165\u5217",
    en: "Insert column left",
    icon: "arrow-left",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.insColLeft();
        return;
      }
      const fc = ctx.focusC();
      ctx.apply(() => insertCol(ctx.grid, ctx.c - 1), { dc: fc >= 0 && fc >= ctx.c ? 1 : 0 });
    }
  },
  "vt.insColRight": {
    zh: "\u53F3\u4FA7\u63D2\u5165\u5217",
    en: "Insert column right",
    icon: "arrow-right",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.insColRight();
        return;
      }
      const fc = ctx.focusC();
      ctx.apply(() => insertCol(ctx.grid, ctx.c), { dc: fc >= 0 && fc > ctx.c ? 1 : 0 });
    }
  },
  "vt.delCol": {
    zh: "\u5220\u9664\u672C\u5217",
    en: "Delete column",
    icon: "trash",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.delCols();
        return;
      }
      ctx.apply(() => deleteCol(ctx.grid, ctx.c), { dc: -1, resetCaret: true });
    }
  },
  "vt.mergeRight": {
    zh: "\u5411\u53F3\u5408\u5E76",
    en: "Merge right",
    icon: "arrow-right-to-line",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.merge();
        return;
      }
      ctx.apply(
        () => mergeRight(ctx.grid, ctx.r, ctx.c),
        { dr: ctx.r - ctx.focusR(), dc: ctx.c - ctx.focusC(), resetCaret: true }
      );
    }
  },
  "vt.mergeDown": {
    zh: "\u5411\u4E0B\u5408\u5E76",
    en: "Merge down",
    icon: "arrow-down-to-line",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.merge();
        return;
      }
      ctx.apply(
        () => mergeDown(ctx.grid, ctx.r, ctx.c),
        { dr: ctx.r - ctx.focusR(), dc: ctx.c - ctx.focusC(), resetCaret: true }
      );
    }
  },
  "vt.split": {
    zh: "\u62C6\u5206\u5355\u5143\u683C",
    en: "Split cell",
    icon: "split-square-horizontal",
    exec: (ctx) => {
      if (ctx.sel?.rects.length) {
        ctx.sel.split();
        return;
      }
      ctx.apply(
        () => splitCell(ctx.grid, ctx.r, ctx.c),
        { dr: ctx.r - ctx.focusR(), dc: ctx.c - ctx.focusC(), resetCaret: true }
      );
    }
  },
  "vt.modeOL": { zh: "\u5207\u6362\u5230 OL \u6A21\u5F0F", en: "OL mode", icon: "list", checked: (ctx) => ctx.data.mode === "OL", exec: (ctx) => ctx.setMode("OL") },
  "vt.modeHS": { zh: "\u5207\u6362\u5230 HS \u6A21\u5F0F", en: "HS mode", icon: "move-horizontal", checked: (ctx) => ctx.data.mode === "HS", exec: (ctx) => ctx.setMode("HS") },
  "vt.modeRC": { zh: "\u5207\u6362\u5230 RC \u6A21\u5F0F", en: "RC mode", icon: "table", checked: (ctx) => ctx.data.mode === "RC", exec: (ctx) => ctx.setMode("RC") }
};
var DEFAULT_CONTEXT_MENU = [
  "vt.bold\uFF5Cvt.italic\uFF5Cvt.highlight",
  "---",
  "vt.copy\uFF5Cvt.paste\uFF5Cvt.cut\uFF5Cvt.delete",
  "---",
  "vt.insRowAbove",
  "vt.insRowBelow",
  "vt.delRow",
  "---",
  "vt.insColLeft",
  "vt.insColRight",
  "vt.delCol",
  "---",
  "vt.alignL\uFF5Cvt.alignC\uFF5Cvt.alignR",
  "vt.alignT\uFF5Cvt.alignM\uFF5Cvt.alignB"
].join("\n");
function parseMenuConfig(src) {
  const out = [];
  for (const raw of src.split("\n")) {
    const line = raw.trim();
    if (!line)
      continue;
    if (line === "---") {
      if (out.length && out[out.length - 1].kind !== "sep")
        out.push({ kind: "sep" });
      continue;
    }
    if (line.includes("\uFF5C")) {
      const ids = line.split("\uFF5C").map((s) => s.trim()).filter(Boolean);
      if (ids.length)
        out.push({ kind: "group", ids });
      continue;
    }
    const bar = line.indexOf("|");
    out.push(bar >= 0 ? { kind: "act", id: line.slice(0, bar).trim(), icon: line.slice(bar + 1).trim() || void 0 } : { kind: "act", id: line });
  }
  while (out.length && out[out.length - 1].kind === "sep")
    out.pop();
  return out;
}
function buildCellMenu(settings, ctx, obsidianCommand) {
  const menu = new import_obsidian5.Menu();
  for (const spec of parseMenuConfig(settings.contextMenu || DEFAULT_CONTEXT_MENU)) {
    if (spec.kind === "sep") {
      menu.addSeparator();
      continue;
    }
    if (spec.kind === "group") {
      const acts = spec.ids.map((id) => VT_MENU_ACTIONS[id]).filter((a) => !!a);
      if (!acts.length)
        continue;
      menu.addItem((i) => {
        i.setTitle("");
        const wrap = i.titleEl.createSpan({ cls: "vt-menu-icons" });
        acts.forEach((act2, idx) => {
          if (idx > 0)
            wrap.createSpan({ cls: "vt-menu-icon-sep" });
          const btn = wrap.createSpan({
            cls: "vt-menu-icon" + (act2.checked?.(ctx) ? " is-checked" : ""),
            attr: { "aria-label": t(act2.zh, act2.en) }
          });
          (0, import_obsidian5.setIcon)(btn, act2.icon || "circle");
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            menu.close();
            act2.exec(ctx);
          });
        });
      });
      continue;
    }
    if (spec.id.startsWith("cmd:")) {
      const cmd = obsidianCommand(spec.id.slice(4));
      if (!cmd)
        continue;
      menu.addItem((i) => i.setTitle(cmd.name).setIcon(spec.icon || "lucide-terminal").onClick(() => cmd.run()));
      continue;
    }
    const act = VT_MENU_ACTIONS[spec.id];
    if (!act)
      continue;
    menu.addItem((i) => {
      i.setTitle(t(act.zh, act.en)).setIcon(spec.icon || act.icon);
      if (act.checked?.(ctx))
        i.setChecked(true);
      i.onClick(() => act.exec(ctx));
    });
  }
  return menu;
}
var activeCompactMenu = null;
function closeCompactCellMenu(notifyDismiss = false) {
  if (!activeCompactMenu)
    return;
  const cur = activeCompactMenu;
  activeCompactMenu = null;
  cur.cleanup();
  cur.el.remove();
  if (notifyDismiss) {
    cur.el.dispatchEvent(new Event("vt-dismiss"));
  }
}
function showCompactCellMenu(settings, ctx, obsidianCommand, anchorRect, opts) {
  closeCompactCellMenu(false);
  const pop = document.body.createDiv({ cls: "vt-pop-menu" });
  let lastTouchAt = 0;
  const bindItemPress = (el, fn) => {
    const run = () => {
      document.body.dataset.vtBarClick = "1";
      window.setTimeout(() => {
        delete document.body.dataset.vtBarClick;
      }, 250);
      try {
        fn();
      } finally {
        closeCompactCellMenu(false);
        opts?.onDismiss?.();
      }
    };
    let touchStartX = 0;
    let touchStartY = 0;
    let touchMoved = false;
    el.addEventListener("touchstart", (ev) => {
      const pt = ev.touches[0];
      touchStartX = pt?.clientX ?? 0;
      touchStartY = pt?.clientY ?? 0;
      touchMoved = false;
      document.body.dataset.vtBarClick = "1";
      window.setTimeout(() => {
        delete document.body.dataset.vtBarClick;
      }, 350);
    }, { passive: true });
    el.addEventListener("touchmove", (ev) => {
      const pt = ev.touches[0];
      if (!pt)
        return;
      if (Math.hypot(pt.clientX - touchStartX, pt.clientY - touchStartY) > 8)
        touchMoved = true;
    }, { passive: true });
    el.addEventListener("touchend", (ev) => {
      if (touchMoved)
        return;
      ev.preventDefault();
      ev.stopPropagation();
      lastTouchAt = Date.now();
      run();
    }, { passive: false });
    el.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (Date.now() - lastTouchAt < 500)
        return;
      run();
    });
  };
  for (const spec of parseMenuConfig(settings.contextMenu || DEFAULT_CONTEXT_MENU)) {
    if (spec.kind === "sep") {
      pop.createDiv({ cls: "vt-pop-sep" });
      continue;
    }
    if (spec.kind === "group") {
      const acts = spec.ids.map((id) => VT_MENU_ACTIONS[id]).filter((a) => !!a);
      if (!acts.length)
        continue;
      const row2 = pop.createDiv({ cls: "vt-pop-group" });
      acts.forEach((act2, idx) => {
        if (idx > 0)
          row2.createSpan({ cls: "vt-menu-icon-sep" });
        const btn = row2.createSpan({
          cls: "vt-menu-icon vt-pop-icon" + (act2.checked?.(ctx) ? " is-checked" : ""),
          attr: { "aria-label": t(act2.zh, act2.en) }
        });
        (0, import_obsidian5.setIcon)(btn, act2.icon || "circle");
        bindItemPress(btn, () => act2.exec(ctx));
      });
      continue;
    }
    if (spec.id.startsWith("cmd:")) {
      const cmd = obsidianCommand(spec.id.slice(4));
      if (!cmd)
        continue;
      const row2 = pop.createDiv({ cls: "vt-pop-item" });
      const ic2 = row2.createSpan({ cls: "vt-pop-item-icon" });
      (0, import_obsidian5.setIcon)(ic2, spec.icon || "lucide-terminal");
      row2.createSpan({ cls: "vt-pop-item-label", text: cmd.name });
      bindItemPress(row2, () => cmd.run());
      continue;
    }
    const act = VT_MENU_ACTIONS[spec.id];
    if (!act)
      continue;
    const row = pop.createDiv({ cls: "vt-pop-item" + (act.checked?.(ctx) ? " is-checked" : "") });
    const ic = row.createSpan({ cls: "vt-pop-item-icon" });
    (0, import_obsidian5.setIcon)(ic, spec.icon || act.icon);
    row.createSpan({ cls: "vt-pop-item-label", text: t(act.zh, act.en) });
    bindItemPress(row, () => act.exec(ctx));
  }
  const place = () => {
    const maxViewportH = Math.max(120, window.innerHeight - 24);
    const compactPhone = isCompactPhoneScreen({
      isPhone: import_obsidian5.Platform.isPhone,
      isTablet: import_obsidian5.Platform.isTablet,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight
    });
    if (compactPhone) {
      const rows = Array.from(pop.querySelectorAll(".vt-pop-group, .vt-pop-item"));
      const popRect = pop.getBoundingClientRect();
      const cs = window.getComputedStyle(pop);
      const padBottom = parseFloat(cs.paddingBottom) || 4;
      const maxH = computeFirstRowsMaxHeight({
        rowBottoms: rows.map((row) => row.getBoundingClientRect().bottom),
        containerTop: popRect.top,
        padBottom,
        maxViewportHeight: maxViewportH,
        count: 2
      });
      pop.style.maxHeight = `${maxH}px`;
      pop.classList.add("vt-pop-scrollable");
    } else {
      pop.style.maxHeight = `${maxViewportH}px`;
      pop.classList.remove("vt-pop-scrollable");
    }
    const pos = computePopoverMenuPos({
      anchorRect,
      menuW: pop.offsetWidth || 184,
      menuH: Math.min(pop.offsetHeight || 220, maxViewportH),
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
      preferBelow: true,
      margin: 8,
      gap: 12
    });
    pop.style.left = `${pos.left}px`;
    pop.style.top = `${pos.top}px`;
  };
  pop.setCssProps({ visibility: "hidden" });
  void pop.offsetWidth;
  place();
  pop.setCssProps({ visibility: "visible" });
  const onOutside = (ev) => {
    const target = ev.target;
    if (target && pop.contains(target))
      return;
    closeCompactCellMenu(false);
    opts?.onDismiss?.();
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") {
      closeCompactCellMenu(false);
      opts?.onDismiss?.();
    }
  };
  const onScrollOrResize = (ev) => {
    if (ev.type === "scroll" && ev.target instanceof Node && pop.contains(ev.target))
      return;
    closeCompactCellMenu(false);
    opts?.onDismiss?.();
  };
  const attachTimer = window.setTimeout(() => {
    document.addEventListener("pointerdown", onOutside, true);
  }, 0);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", onScrollOrResize);
  document.addEventListener("scroll", onScrollOrResize, true);
  activeCompactMenu = {
    el: pop,
    autoOpened: !!opts?.autoOpened,
    rangeKey: opts?.rangeKey ?? null,
    cleanup: () => {
      window.clearTimeout(attachTimer);
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onScrollOrResize);
      document.removeEventListener("scroll", onScrollOrResize, true);
    }
  };
}
function showCellMenu(e, data, r, c, toolbar, flushCell, onCommit, setMode, sel, settings, obsidianCommand, textSel, td, onPickColor, opts) {
  const grid = data.rows;
  const apply = (fn, shift) => {
    flushCell();
    fn();
    const ae = document.activeElement;
    if (ae && ae.instanceOf(HTMLElement) && ae.tagName === "TD" && isWysiwyg(ae)) {
      const rr = parseInt(ae.dataset.vtR ?? "-1", 10);
      const cc = parseInt(ae.dataset.vtC ?? "-1", 10);
      const cd2 = grid[rr]?.[cc];
      if (cd2 && projectSource(ae) !== cd2.t)
        resyncCellFromSource(ae, cd2.t);
    }
    onCommit(shift);
  };
  const applyFragment = (fn) => {
    const cd = grid[r]?.[c];
    if (!cd || !textSel)
      return;
    if (opts?.applyInPlace && td && td.isConnected && isWysiwyg(td)) {
      opts.projectCell?.();
      const res2 = fn(cd.t ?? "");
      if (!res2 || res2.next === cd.t)
        return;
      cd.t = res2.next;
      opts.applyInPlace(r, c, res2.next, res2.caret, res2.sel);
      return;
    }
    const res = fn(cd.t ?? "");
    if (!res || res.next === cd.t)
      return;
    cd.t = res.next;
    if (opts?.applyInPlace && td && td.isConnected) {
      opts.applyInPlace(r, c, res.next, res.caret, res.sel);
      return;
    }
    if (td && isWysiwyg(td)) {
      resyncCellFromSource(td, res.next);
      if (res.sel)
        setRangeAtSourceOffsets(td, res.sel.a, res.sel.b);
      else
        placeCaretAtSourceOffset(td, Math.min(res.caret, res.next.length));
      flushCell();
    }
    onCommit();
  };
  const focusR = () => document.activeElement != null && document.activeElement.instanceOf(HTMLElement) ? parseInt(document.activeElement.dataset.vtR ?? "-1", 10) : -1;
  const focusC = () => document.activeElement != null && document.activeElement.instanceOf(HTMLElement) ? parseInt(document.activeElement.dataset.vtC ?? "-1", 10) : -1;
  const ctx = { r, c, grid, data, apply, sel, setMode, focusR, focusC, textSel, td, onPickColor, applyFragment };
  if (opts?.useCompactPopover || !e) {
    const anchor = opts?.anchorRect ?? (e ? { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY } : { left: 24, top: 80, right: 24, bottom: 80 });
    showCompactCellMenu(settings, ctx, obsidianCommand, anchor, {
      autoOpened: opts?.autoOpened,
      rangeKey: opts?.rangeKey,
      onDismiss: opts?.onDismiss
    });
    return;
  }
  buildCellMenu(settings, ctx, obsidianCommand).showAtMouseEvent(e);
}
function isWikiLinkInsideBackticks(text, matchIndex) {
  const before = text.slice(0, matchIndex);
  const tickCount = (before.match(/`/g) ?? []).length;
  return tickCount % 2 === 1;
}

// src/icons.ts
var LUCIDE_ICONS = [
  // 文字格式
  "bold",
  "italic",
  "underline",
  "strikethrough",
  "highlighter",
  "superscript",
  "subscript",
  "case-upper",
  "case-lower",
  "code",
  "remove-formatting",
  "type",
  "heading",
  "pilcrow",
  "wrap-text",
  // 颜色
  "paintbrush",
  "palette",
  "eraser",
  // 编辑
  "copy",
  "clipboard",
  "clipboard-paste",
  "clipboard-copy",
  "scissors",
  "trash",
  "trash-2",
  "undo-2",
  "redo-2",
  "search",
  "replace",
  // 表格与列表
  "table",
  "table-2",
  "list",
  "list-ordered",
  "list-todo",
  "merge",
  "split",
  "combine",
  "split-square-horizontal",
  "split-square-vertical",
  "move-horizontal",
  "move-vertical",
  "move-up",
  "move-down",
  // 对齐
  "align-left",
  "align-center",
  "align-right",
  "align-justify",
  "align-vertical-justify-start",
  "align-vertical-justify-center",
  "align-vertical-justify-end",
  // 方向
  "arrow-up",
  "arrow-down",
  "arrow-left",
  "arrow-right",
  "arrow-up-to-line",
  "arrow-down-to-line",
  "arrow-left-to-line",
  "arrow-right-to-line",
  "corner-down-left",
  "corner-down-right",
  "chevron-up",
  "chevron-down",
  "chevron-left",
  "chevron-right",
  "chevrons-up",
  "chevrons-down",
  "chevrons-left",
  "chevrons-right",
  "rotate-cw",
  "rotate-ccw",
  // 内容对象
  "link",
  "unlink",
  "image",
  "paperclip",
  "hash",
  "quote",
  "star",
  "heart",
  "bookmark",
  "tag",
  "clock",
  "calendar",
  "mail",
  "external-link",
  // 状态与杂项
  "check",
  "x",
  "plus",
  "minus",
  "circle",
  "square",
  "info",
  "zap",
  "sun",
  "moon",
  "file-text",
  "folder",
  "terminal",
  "settings",
  "eye",
  "pin"
];

// src/inline-style.ts
var VOID_TAGS = /* @__PURE__ */ new Set(["br", "img", "hr", "input", "wbr", "area", "base", "col", "embed", "source", "track"]);
var isAlnum = (ch) => !!ch && /[0-9A-Za-z]/.test(ch);
var isSpace = (ch) => !!ch && /\s/.test(ch);
function tagEnd(s, i) {
  let quote = "";
  for (let j = i + 1; j < s.length; j++) {
    const ch = s[j];
    if (quote) {
      if (ch === quote)
        quote = "";
      continue;
    }
    if (ch === '"' || ch === "'")
      quote = ch;
    else if (ch === ">")
      return j + 1;
  }
  return -1;
}
function findCtor(stack, kind, tag) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const c = stack[i];
    if (c && c.kind === kind && c.tag === tag)
      return i;
  }
  return -1;
}
function applyClose(stack, kind, tag) {
  const idx = findCtor(stack, kind, tag);
  if (idx >= 0)
    stack.length = idx;
}
function mdMarkerAt(s, i, stack) {
  const ch = s[i];
  if (ch !== "*" && ch !== "_" && ch !== "~" && ch !== "=")
    return null;
  const prev = s[i - 1];
  const three = s.slice(i, i + 3);
  if (three === "***" || three === "___") {
    if (findCtor(stack, "md", three) >= 0)
      return three;
    return i + 3 < s.length && !isSpace(s[i + 3]) ? three : null;
  }
  const two = s.slice(i, i + 2);
  if (two === "**" || two === "__" || two === "~~" || two === "==") {
    if (findCtor(stack, "md", two) >= 0)
      return two;
    return i + 2 < s.length && !isSpace(s[i + 2]) ? two : null;
  }
  if (ch === "~" || ch === "=")
    return null;
  if (findCtor(stack, "md", ch) >= 0)
    return isSpace(prev) ? null : ch;
  if (ch === "*")
    return i + 1 < s.length && !isSpace(s[i + 1]) ? ch : null;
  if (isAlnum(prev) || i + 1 >= s.length || isSpace(s[i + 1]))
    return null;
  return ch;
}
function tokenize(s) {
  const toks = [];
  const stack = [];
  let i = 0;
  let textStart = 0;
  const flushText = (end) => {
    if (end > textStart)
      toks.push({ t: "text", s: textStart, e: end });
  };
  while (i < s.length) {
    const ch = s[i];
    if (ch === "<" && /^[a-zA-Z/!]/.test(s[i + 1] ?? "")) {
      const e = tagEnd(s, i);
      if (e > 0) {
        flushText(i);
        const raw = s.slice(i, e);
        if (s[i + 1] === "/") {
          const tag = /^<\/\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(raw)?.[1]?.toLowerCase() ?? "";
          toks.push({ t: "close", s: i, e, kind: "html", tag });
          applyClose(stack, "html", tag);
        } else if (s[i + 1] === "!") {
          toks.push({ t: "void", s: i, e });
        } else {
          const tag = /^<\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(raw)?.[1]?.toLowerCase() ?? "";
          if (VOID_TAGS.has(tag) || /\/\s*>$/.test(raw)) {
            toks.push({ t: "void", s: i, e });
          } else {
            const sm = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(raw);
            const style = sm ? sm[1] ?? sm[2] ?? "" : null;
            const c = { kind: "html", tag, open: raw, close: `</${tag}>`, style, at: i };
            toks.push({ t: "open", s: i, e, c });
            stack.push(c);
          }
        }
        i = e;
        textStart = i;
        continue;
      }
      i++;
      continue;
    }
    if (ch === "`") {
      let k = 0;
      while (s[i + k] === "`")
        k++;
      let j = i + k;
      let found = -1;
      while (j < s.length) {
        if (s[j] === "`") {
          let k2 = 0;
          while (s[j + k2] === "`")
            k2++;
          if (k2 === k) {
            found = j + k;
            break;
          }
          j += k2;
        } else
          j++;
      }
      if (found > 0) {
        flushText(i);
        toks.push({ t: "code", s: i, e: found });
        i = found;
        textStart = i;
        continue;
      }
      i++;
      continue;
    }
    const marker = mdMarkerAt(s, i, stack);
    if (marker) {
      flushText(i);
      const idx = findCtor(stack, "md", marker);
      if (idx >= 0) {
        toks.push({ t: "close", s: i, e: i + marker.length, kind: "md", tag: marker });
        stack.length = idx;
      } else {
        const c = { kind: "md", tag: marker, open: marker, close: marker, style: null, at: i };
        toks.push({ t: "open", s: i, e: i + marker.length, c });
        stack.push(c);
      }
      i += marker.length;
      textStart = i;
      continue;
    }
    i++;
  }
  flushText(s.length);
  return toks;
}
function stackAt(s, pos) {
  const stack = [];
  for (const tk of tokenize(s)) {
    if (tk.s >= pos)
      break;
    if (tk.t === "open")
      stack.push(tk.c);
    else if (tk.t === "close")
      applyClose(stack, tk.kind, tk.tag);
  }
  return stack;
}
function mdHtml(tag) {
  switch (tag) {
    case "**":
    case "__":
      return { open: "<b>", close: "</b>" };
    case "*":
    case "_":
      return { open: "<i>", close: "</i>" };
    case "***":
    case "___":
      return { open: "<b><i>", close: "</i></b>" };
    case "~~":
      return { open: "<s>", close: "</s>" };
    case "==":
      return { open: "<mark>", close: "</mark>" };
    default:
      return null;
  }
}
function convertStraddlingMd(src, a, b) {
  const wanted = /* @__PURE__ */ new Set();
  for (const c of [...stackAt(src, a), ...stackAt(src, b)]) {
    if (c.kind === "md")
      wanted.add(c.at);
  }
  if (!wanted.size)
    return null;
  const subs = /* @__PURE__ */ new Map();
  const stack = [];
  for (const tk of tokenize(src)) {
    if (tk.t === "open")
      stack.push(tk.c);
    else if (tk.t === "close") {
      const idx = findCtor(stack, tk.kind, tk.tag);
      if (idx < 0)
        continue;
      const c = stack[idx];
      if (c.kind === "md" && wanted.has(c.at)) {
        const h = mdHtml(c.tag);
        if (h) {
          subs.set(c.at, h.open);
          subs.set(tk.s, h.close);
        }
      }
      stack.length = idx;
    }
  }
  if (!subs.size)
    return null;
  let out = "";
  let delta = 0;
  let pa = a;
  let pb = b;
  let mappedA = false;
  let mappedB = false;
  for (const tk of tokenize(src)) {
    if (!mappedA && a <= tk.s) {
      pa = a + delta;
      mappedA = true;
    }
    if (!mappedB && b <= tk.s) {
      pb = b + delta;
      mappedB = true;
    }
    const rep = subs.get(tk.s);
    if (rep !== void 0) {
      out += rep;
      delta += rep.length - (tk.e - tk.s);
    } else
      out += src.slice(tk.s, tk.e);
  }
  if (!mappedA)
    pa = a + delta;
  if (!mappedB)
    pb = b + delta;
  return { out, a: pa, b: pb };
}
function provides(c, fmt) {
  if (fmt.kind === "tag") {
    if (c.kind === "html")
      return fmt.tag === "b" ? c.tag === "b" || c.tag === "strong" : c.tag === "i" || c.tag === "em";
    return fmt.tag === "b" ? c.tag === "**" || c.tag === "__" || c.tag === "***" || c.tag === "___" : c.tag === "*" || c.tag === "_" || c.tag === "***" || c.tag === "___";
  }
  return c.kind === "html" && c.tag === "span" && !!c.style && new RegExp(`(?:^|;)\\s*${fmt.prop}\\s*:`).test(c.style);
}
function residual(c, fmt) {
  if (c.kind === "md") {
    if (fmt.kind === "tag" && c.tag.length === 3) {
      const rest = fmt.tag === "b" ? c.tag.slice(2) : c.tag.slice(0, 2);
      return { open: rest, close: rest };
    }
    return null;
  }
  if (fmt.kind !== "prop" || c.tag !== "span" || !c.style)
    return null;
  const kept = c.style.split(";").map((d) => d.trim()).filter((d) => d && (d.split(":")[0] ?? "").trim().toLowerCase() !== fmt.prop);
  if (!kept.length)
    return null;
  return { open: `<span style="${kept.join("; ")}">`, close: "</span>" };
}
function unwrapTarget(content, fmt) {
  let out = "";
  const stack = [];
  for (const tk of tokenize(content)) {
    if (tk.t === "open") {
      const hit = provides(tk.c, fmt);
      stack.push({ c: tk.c, drop: hit });
      if (hit) {
        const r = residual(tk.c, fmt);
        if (r)
          out += r.open;
      } else
        out += tk.c.open;
    } else if (tk.t === "close") {
      const top = stack.pop();
      if (top && top.drop) {
        const r = residual(top.c, fmt);
        if (r)
          out += r.close;
      } else
        out += content.slice(tk.s, tk.e);
    } else {
      out += content.slice(tk.s, tk.e);
    }
  }
  return out;
}
function tidy(s, marks) {
  let out = s;
  let pts = marks.slice();
  for (let pass = 0; pass < 60; pass++) {
    const toks = tokenize(out);
    const stack = [];
    let cut = null;
    for (let i = 0; i < toks.length && !cut; i++) {
      const tk = toks[i];
      if (tk.t === "open") {
        const nx = toks[i + 1];
        if (nx && nx.t === "close" && nx.kind === tk.c.kind && nx.tag === tk.c.tag && nx.s === tk.e) {
          cut = [tk.s, nx.e];
        } else
          stack.push(tk.c);
      } else if (tk.t === "close") {
        const top = stack.pop();
        const nx = toks[i + 1];
        if (top && nx && nx.t === "open" && nx.s === tk.e && nx.c.kind === top.kind && nx.c.tag === top.tag && nx.c.open === top.open) {
          cut = [tk.s, nx.e];
        }
      }
    }
    if (!cut)
      break;
    const d1 = cut[0];
    const d2 = cut[1];
    const map = (p) => p <= d1 ? p : p >= d2 ? p - (d2 - d1) : d1;
    pts = pts.map(map);
    out = out.slice(0, d1) + out.slice(d2);
  }
  return { out, marks: pts };
}
function textIndexAt(src, off) {
  let n = 0;
  for (const tk of tokenize(src)) {
    if (tk.s >= off)
      break;
    if (tk.t === "text" || tk.t === "code")
      n += Math.min(tk.e, off) - tk.s;
    else if (tk.t === "void")
      n += 1;
  }
  return n;
}
function sourceOffsetAtText(src, n) {
  let acc = 0;
  for (const tk of tokenize(src)) {
    if (tk.t === "text" || tk.t === "code") {
      const len = tk.e - tk.s;
      if (acc + len >= n)
        return tk.s + (n - acc);
      acc += len;
    } else if (tk.t === "void") {
      if (acc + 1 >= n)
        return tk.e;
      acc += 1;
    }
  }
  return src.length;
}
function rangeHasFormat(s, a, b, fmt) {
  if (!(a >= 0 && b > a && b <= s.length))
    return false;
  const stack = [];
  let sawText = false;
  for (const tk of tokenize(s)) {
    if (tk.s >= b)
      break;
    if (tk.t === "open") {
      stack.push(tk.c);
      continue;
    }
    if (tk.t === "close") {
      applyClose(stack, tk.kind, tk.tag);
      continue;
    }
    if (tk.t !== "text")
      continue;
    const lo = Math.max(a, tk.s);
    const hi = Math.min(b, tk.e);
    if (hi <= lo || !s.slice(lo, hi).trim())
      continue;
    if (!stack.some((c) => provides(c, fmt)))
      return false;
    sawText = true;
  }
  return sawText;
}
function restyleRange(src0, a0, b0, fmt, mode, value = "") {
  if (!(a0 >= 0 && b0 > a0 && b0 <= src0.length))
    return null;
  const conv = convertStraddlingMd(src0, a0, b0);
  const src = conv ? conv.out : src0;
  const a = conv ? conv.a : a0;
  const b = conv ? conv.b : b0;
  const stackA = stackAt(src, a);
  const stackB = stackAt(src, b);
  const closesB = [...stackB].reverse().map((c) => c.close).join("");
  const opensB = stackB.map((c) => c.open).join("");
  let out = src.slice(0, b) + closesB + opensB + src.slice(b);
  const closesA = [...stackA].reverse().map((c) => c.close).join("");
  const opensA = stackA.map((c) => c.open).join("");
  out = out.slice(0, a) + closesA + opensA + out.slice(a);
  const rs = a + closesA.length;
  const re = b + closesA.length + opensA.length + closesB.length;
  const content = unwrapTarget(out.slice(rs, re), fmt);
  let common = 0;
  while (common < stackA.length && common < stackB.length && stackA[common].kind === stackB[common].kind && stackA[common].at === stackB[common].at)
    common++;
  const kept = stackA.slice(0, common).filter((c) => !provides(c, fmt));
  const kOpens = kept.map((c) => c.open).join("");
  const kCloses = [...kept].reverse().map((c) => c.close).join("");
  let core = content;
  if (kOpens && content.startsWith(kOpens) && content.endsWith(kCloses)) {
    core = content.slice(kOpens.length, content.length - kCloses.length);
  }
  const wrapOpen = fmt.kind === "prop" ? `<span style="${fmt.prop}: ${value}">` : `<${fmt.tag}>`;
  const wrapClose = fmt.kind === "prop" ? "</span>" : `</${fmt.tag}>`;
  const head = kOpens + (mode === "add" ? wrapOpen : "");
  const tail = (mode === "add" ? wrapClose : "") + kCloses;
  const newRange = head + core + tail;
  out = out.slice(0, rs) + newRange + out.slice(re);
  const t2 = tidy(out, [rs, rs + head.length, rs + head.length + core.length, rs + newRange.length]);
  const m = t2.marks;
  const ra = m[0] ?? rs;
  const rb = m[3] ?? ra;
  const innerA = Math.max(ra, Math.min(m[1] ?? ra, rb));
  const innerB = Math.max(innerA, Math.min(m[2] ?? innerA, rb));
  return { out: t2.out, range: { a: ra, b: rb }, inner: { a: innerA, b: innerB } };
}

// src/bar.ts
var import_obsidian6 = require("obsidian");
var Toolbar = class {
  constructor() {
    this.cell = null;
    this.data = null;
    this.cellR = 0;
    this.cellC = 0;
    this.onCommit = null;
    /** 按新 grid 源码重投聚焦格段 DOM（render.ts 提供；浮窗文本类操作后 DOM 与数据闭环用）。
     *  问题2/3：第三个参数给出处理后应保留的文字选区（源码偏移），render 侧直接登记——
     *  焦点在弹出条输入框里时文档选区不保证读得回来，不能只靠 DOM 选区传递 */
    this.syncCell = null;
    this.flushCell = null;
    this.onConvertToMd = null;
    this.onConvertToHtml = null;
    this.selOps = null;
    /** 问题6：新增行列时写入的 RC 默认尺寸（由渲染上下文提供） */
    this.defaultColWidth = 120;
    this.defaultRowHeight = 28;
    /** 问题7：工具条按键 mousedown 时抢在焦点转移前保存格内文字选区（源码偏移） */
    this.savedTextSel = null;
    /** 问题6：字号滑条拖动期间的基准——首次套用时记下当时的源码、选区（sel=false 为整格）
     *  与折叠光标，之后每个刻度都从同一份基准重算（不在上一次结果上叠加）；
     *  滑动会话结束（点到滑区外 / 切格 / 浮窗收起）即作废 */
    this.sizeBase = null;
    /** 滑条最近一次预览的字号 */
    this.sizeLast = 0;
    /** 滑动会话的数据通道（render.ts 提供）：queueInput = 这一刻的值已进 grid、安排一次节流落盘
     *  （与逐字输入同一条通道：停顿 300ms 落盘、连滑不停满 1000ms 也落）；flushInput = 立刻落盘
     *  （松手 / 弹出条关闭）。没有这两个通道时滑条只预览不落盘 */
    this.queueInput = null;
    this.flushInput = null;
    /** 仅把当前编辑格 DOM 投影进内存 grid（不触发 flushCell 的 replaceRange 整表重建） */
    this.projectCell = null;
    /** 最近一次由 touchstart 触发按钮动作的时间戳（防止随后合成的 mousedown 二次切换格式） */
    this.lastTouchActAt = 0;
    /** 弹出条因点击工具条自身（别的按钮 / 触发按钮）而关闭后，把焦点交还它引用的格子 */
    this.refocusCell = null;
    /** 触发按钮刚把弹出条点关：紧随其后的 mousedown 不得再把它点开（pointerdown 先于 mousedown 收条） */
    this.reopenGuard = null;
    /** 单格结构操作待消费的聚焦修正（bug2：光标跟随原格） */
    this.focusShift = null;
    this.animated = false;
    this.animatedTimer = null;
    /** 任务8：底浮条模式（官方风格 + 横滑查看更多） */
    this.bottomBar = false;
    /** 任务10：颜色/字号无包裹模式 */
    this.noWrapper = true;
    /** 任务10：C/A 弹出条（重建时销毁） */
    this.colorStrip = null;
    this.sizeStrip = null;
    /** 窗口缩放跟随（2026-10-18：窗口大小/位置改变后浮窗留在旧视口坐标偏离正中间） */
    this.onWinResize = () => {
      if (this.el.style.display !== "none")
        this.reposition();
    };
    /** 滑动会话只在"点到滑区之外"时结束（用户令 2026-12-05：无论滑几下都不消失，点到滑条之外
     *  的任何一个位置才收）。弹出条打开期间，文档内任何 pointerdown 只要不在弹出条上就收掉它——
     *  包括再点一次触发按钮、点工具条上的别的按钮、点表格、点表外。收之前把已预览的值落盘。
     *  点的是工具条自身时把焦点交还格子：按钮的 mousedown 紧随其后，它读的格内选区必须已经有效 */
    this.onOutsidePointerDown = (e) => {
      if (!this.sizeStrip && !this.colorStrip)
        return;
      const t2 = e.target;
      if (!t2)
        return;
      if (this.sizeStrip?.contains(t2) || this.colorStrip?.contains(t2))
        return;
      const inBar = this.el.contains(t2);
      const kind = this.sizeStrip ? "size" : "color";
      const trig = t2.instanceOf(Element) ? t2.closest("[data-vt-trigger]") : null;
      if (inBar && trig?.dataset.vtTrigger === kind)
        this.reopenGuard = { kind, until: Date.now() + 400 };
      const r = this.cellR, c = this.cellC;
      const sel = this.savedTextSel;
      const cellAlive = !!this.cell && this.cell.isConnected;
      this.closePopups({ deferFlush: true });
      if (inBar && cellAlive)
        this.refocusCell?.(r, c, sel);
    };
    this.el = document.body.createDiv({ cls: "vt-bar" });
    this.el.style.display = `none`;
    this.buildRows();
    window.addEventListener("resize", this.onWinResize);
    document.addEventListener("pointerdown", this.onOutsidePointerDown, true);
  }
  /** 所有工具条按钮按下时统一调用：焦点还没离开 td 时保存文字选区 */
  captureTextSel() {
    this.savedTextSel = null;
    if (this.cell && isWysiwyg(this.cell)) {
      const sr = selectionSourceRange(this.cell);
      if (sr)
        this.savedTextSel = sr;
      else {
        const off = caretSourceOffset(this.cell);
        if (off != null)
          this.savedTextSel = { a: off, b: off };
      }
    }
    document.body.dataset.vtBarClick = "1";
    window.setTimeout(() => {
      delete document.body.dataset.vtBarClick;
    }, 250);
  }
  /** 绑定工具条按钮：移动端在 touchstart 就 preventDefault 并同步执行，避免 Android WebView
   *  在合成 mousedown 之前先 blur 单元格/清选区；桌面端仍走 mousedown。 */
  bindBarBtn(btn, onPress, captureSel = true) {
    const run = () => {
      if (captureSel)
        this.captureTextSel();
      else {
        document.body.dataset.vtBarClick = "1";
        window.setTimeout(() => {
          delete document.body.dataset.vtBarClick;
        }, 250);
      }
      onPress();
    };
    btn.addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.lastTouchActAt = Date.now();
      run();
    }, { passive: false });
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (Date.now() - this.lastTouchActAt < 500)
        return;
      run();
    });
  }
  /** 是否可走原地更新通道（只重投本格 DOM + 标记 pendingDirty 延迟落盘，不触发整表重建） */
  canEditInPlace() {
    return !!(this.queueInput && this.cell && this.cell.isConnected && isWysiwyg(this.cell));
  }
  /** 浮窗当前引用的格（render.ts 判定"焦点在本表浮窗的弹出条上"时用） */
  get cellEl() {
    return this.cell;
  }
  /** 弹出条（颜色 / 字号）是否有开着的 */
  get popupOpen() {
    return !!(this.sizeStrip || this.colorStrip);
  }
  /** 浮窗当前引用格的坐标（render.ts 重渲染后判断"弹出条还属于这一格"用） */
  get cellRC() {
    return this.cell ? { r: this.cellR, c: this.cellC } : null;
  }
  /** 按钮按下时保存的格内选区 / 光标（源码偏移）；a === b 表示折叠光标 */
  getSavedSel() {
    return this.savedTextSel;
  }
  /* ===== 构建两行 ===== */
  /** 语言切换/模式切换后重建按钮 */
  rebuild(options) {
    if (options?.bottomBar !== void 0)
      this.bottomBar = options.bottomBar;
    if (options?.noWrapper !== void 0)
      this.noWrapper = options.noWrapper;
    this.closePopups();
    this.el.empty();
    this.el.toggleClass("vt-bottom-bar", this.bottomBar);
    this.el.toggleClass("vt-bar", !this.bottomBar);
    this.buildRows();
  }
  /** 由插件根据设置调用（onload 与设置变更时） */
  setBottomBar(enabled) {
    if (this.bottomBar === enabled)
      return;
    this.rebuild({ bottomBar: enabled });
  }
  setNoWrapper(enabled) {
    if (this.noWrapper === enabled)
      return;
    this.rebuild({ noWrapper: enabled });
  }
  /** 问题6：新增行列的 RC 默认尺寸（设置面板变更时同步） */
  setDefaultSizes(colWidth, rowHeight) {
    this.defaultColWidth = colWidth;
    this.defaultRowHeight = rowHeight;
  }
  buildRows() {
    if (this.bottomBar) {
      this.buildBottomBar();
      return;
    }
    const row1 = this.el.createDiv({ cls: "vt-bar-row" });
    const fmtDefs = [
      ["B", t("\u52A0\u7C97", "Bold"), "b"],
      ["I", t("\u659C\u4F53", "Italic"), "i"]
    ];
    for (const [label, hint, tag] of fmtDefs) {
      const btn = row1.createEl("button", { cls: "vt-bar-btn", text: label });
      btn.title = hint;
      this.bindBarBtn(btn, () => this.wrap(tag));
    }
    const cBtn = row1.createEl("button", { cls: "vt-bar-btn vt-bar-color-btn", text: "C" });
    cBtn.dataset.vtTrigger = "color";
    cBtn.title = t("\u6587\u5B57\u989C\u8272", "Text color");
    this.bindBarBtn(cBtn, () => this.toggleColorStrip(cBtn));
    const aBtn = row1.createEl("button", { cls: "vt-bar-btn vt-bar-size-btn", text: "A" });
    aBtn.dataset.vtTrigger = "size";
    aBtn.title = t("\u6587\u5B57\u5927\u5C0F", "Text size");
    this.bindBarBtn(aBtn, () => this.toggleSizeStrip(aBtn));
    row1.createSpan({ cls: "vt-bar-sep" });
    const splitBtn = row1.createEl("button", { cls: "vt-bar-btn", text: t("\u62C6", "SP") });
    splitBtn.title = t("\u62C6\u5206\u5355\u5143\u683C", "Split cell");
    this.bindBarBtn(splitBtn, () => this.structOp("split", splitCell), false);
    const mergeDefs = [
      [t("\u5408\u2193", "M\u2193"), t("\u5411\u4E0B\u5408\u5E76\u5355\u5143\u683C", "Merge down"), mergeDown],
      [t("\u5408\u2192", "M\u2192"), t("\u5411\u53F3\u5408\u5E76\u5355\u5143\u683C", "Merge right"), mergeRight]
    ];
    for (const [label, hint, fn] of mergeDefs) {
      const btn = row1.createEl("button", { cls: "vt-bar-btn", text: label });
      btn.title = hint;
      this.bindBarBtn(btn, () => this.structOp("merge", fn), false);
    }
    const row2 = this.el.createDiv({ cls: "vt-bar-row" });
    const opDefs = [
      [t("\uFF0B\u884C", "+R"), "insRowBelow", t("\u4E0B\u65B9\u63D2\u5165\u884C", "Insert row below"), (g, r) => insertRow(g, r)],
      [t("\uFF0B\u5217", "+C"), "insColRight", t("\u53F3\u4FA7\u63D2\u5165\u5217", "Insert column right"), (g, _r, c) => insertCol(g, c)],
      [t("\uFF0D\u884C", "-R"), "delRows", t("\u5220\u9664\u672C\u884C", "Delete row"), (g, r) => deleteRow(g, r)],
      [t("\uFF0D\u5217", "-C"), "delCols", t("\u5220\u9664\u672C\u5217", "Delete column"), (g, _r, c) => deleteCol(g, c)]
    ];
    for (const [label, kind, hint, fn] of opDefs) {
      const btn = row2.createEl("button", { cls: "vt-bar-btn", text: label });
      btn.title = hint;
      this.bindBarBtn(btn, () => this.structOp(kind, fn), false);
    }
    row2.createSpan({ cls: "vt-bar-sep" });
    const mdBtn = row2.createEl("button", { cls: "vt-bar-btn", text: "MD" });
    mdBtn.title = t("\u8F6C\u6362\u4E3A markdown \u8868\u683C", "Convert to Markdown table");
    this.bindBarBtn(mdBtn, () => {
      const convert = this.onConvertToMd;
      this.hide();
      if (convert)
        convert();
    }, false);
    const htmlBtn = row2.createEl("button", { cls: "vt-bar-btn", text: "H5" });
    htmlBtn.title = t("\u8F6C\u6362\u4E3A HTML \u8868\u683C", "Convert to HTML table");
    this.bindBarBtn(htmlBtn, () => {
      const convert = this.onConvertToHtml;
      this.hide();
      if (convert)
        convert();
    }, false);
  }
  /* ===== 任务10：C（颜色）/ A（字号）弹出条 ===== */
  closePopups(options) {
    if (this.sizeBase && this.data && this.cell?.isConnected) {
      const flush = this.flushInput;
      if (options?.deferFlush)
        window.setTimeout(() => flush?.(), 0);
      else
        flush?.();
    }
    this.sizeBase = null;
    this.sizeLast = 0;
    this.colorStrip?.remove();
    this.colorStrip = null;
    this.sizeStrip?.remove();
    this.sizeStrip = null;
    delete document.body.dataset.vtPopupOpen;
  }
  /** 弹出条整个生命周期内打标：焦点进输入框/滑条引发的 td blur
   *  不能被判成"离表"而收掉浮窗（浮窗一收，弹出条也被 hide() 连带关闭） */
  markPopupOpen() {
    document.body.dataset.vtPopupOpen = "1";
  }
  /** 弹出条定位：按钮上方居中，固定定位防代码块容器裁剪 */
  placeStrip(strip, anchor) {
    const r = anchor.getBoundingClientRect();
    strip.style.left = `${Math.round(r.left + r.width / 2 - strip.offsetWidth / 2)}px`;
    strip.style.top = `${Math.round(r.top - strip.offsetHeight - 8)}px`;
  }
  toggleColorStrip(anchor) {
    if (this.colorStrip) {
      this.closePopups();
      return;
    }
    if (this.reopenGuard?.kind === "color" && Date.now() < this.reopenGuard.until)
      return;
    this.closePopups();
    this.markPopupOpen();
    const strip = document.body.createDiv({ cls: "vt-c-strip" });
    this.colorStrip = strip;
    const presets = ["#e74c3c", "#3498db", "#2ecc71"];
    for (const color of presets) {
      const sw = strip.createDiv({ cls: "vt-c-swatch" });
      sw.style.background = color;
      sw.title = color;
      sw.addEventListener("touchstart", (e) => {
        e.preventDefault();
        this.applyTextColor(color);
        this.closePopups();
      }, { passive: false });
      sw.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.applyTextColor(color);
        this.closePopups();
      });
    }
    const input = strip.createEl("input", { cls: "vt-c-input" });
    input.type = "text";
    input.placeholder = "#Rrggbb";
    const dot = strip.createDiv({ cls: "vt-c-dot" });
    dot.title = t("\u5E94\u7528\u989C\u8272", "Apply color");
    dot.addEventListener("touchstart", (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (v && CSS.supports("color", v))
        this.applyTextColor(v);
      this.closePopups();
    }, { passive: false });
    dot.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (v && CSS.supports("color", v))
        this.applyTextColor(v);
      this.closePopups();
    });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        const v = input.value.trim();
        if (v && CSS.supports("color", v))
          this.applyTextColor(v);
        this.closePopups();
      }
    });
    strip.addEventListener("mousedown", (e) => {
      if (e.target?.closest?.("input"))
        return;
      e.preventDefault();
    });
    this.placeStrip(strip, anchor);
    window.requestAnimationFrame(() => strip.addClass("vt-strip-in"));
    input.focus();
  }
  toggleSizeStrip(anchor) {
    if (this.sizeStrip) {
      this.closePopups();
      return;
    }
    if (this.reopenGuard?.kind === "size" && Date.now() < this.reopenGuard.until)
      return;
    this.closePopups();
    this.markPopupOpen();
    const strip = document.body.createDiv({ cls: "vt-a-strip" });
    this.sizeStrip = strip;
    const current = this.currentFontSize();
    const slider = strip.createEl("input", { cls: "vt-a-slider" });
    slider.type = "range";
    slider.min = "10";
    slider.max = "32";
    slider.step = "1";
    slider.value = `${current}`;
    const label = strip.createSpan({ cls: "vt-a-label", text: `${current}px` });
    slider.addEventListener("input", () => {
      label.textContent = `${slider.value}px`;
      this.applyFontSize(parseInt(slider.value, 10), false);
    });
    slider.addEventListener("change", () => {
      label.textContent = `${slider.value}px`;
      this.applyFontSize(parseInt(slider.value, 10), true);
    });
    strip.addEventListener("mousedown", (e) => {
      if (e.target?.closest?.("input"))
        return;
      e.preventDefault();
    });
    this.placeStrip(strip, anchor);
    window.requestAnimationFrame(() => strip.addClass("vt-strip-in"));
  }
  /** 当前字号（从 td 计算样式或源码 <big>/<small> 栈推得），供滑条反映状态 */
  currentFontSize() {
    const td = this.cell;
    if (!td)
      return 14;
    const size = parseFloat(window.getComputedStyle(td).fontSize);
    return Number.isFinite(size) ? Math.max(10, Math.min(32, Math.round(size))) : 14;
  }
  /** 应用文字颜色：仅覆盖原有 <span style="color:..."> 包裹，不动其它样式块 */
  applyTextColor(color) {
    if (this.canEditInPlace()) {
      this.projectCell?.();
      if (this.applyInline("color", color, "preview"))
        this.queueInput?.();
      return;
    }
    this.applyInline("color", color);
  }
  /** 应用字号：每个刻度都从首次记下的原始基准（源码 + 选区）重算，不在上一次结果上叠加。
   *  final=false（拖动中）→ 改数据 + 渲染本格 + 安排节流落盘；final=true（松手）→ 同上并立刻落盘 */
  applyFontSize(size, final) {
    const ok = this.applyInline("font-size", `${size}px`, "preview", true);
    if (!ok)
      return;
    this.sizeLast = size;
    if (final)
      this.flushInput?.();
    else
      this.queueInput?.();
  }
  /** 当前生效的格内文字选区（源码偏移）：优先 DOM 实时选区，其次按钮按下时保存的快照。
   *  折叠光标的快照 a === b，由 selectionOrWhole 判为"无选区"。 */
  currentTextSel() {
    const td = this.cell;
    if (!td || !isWysiwyg(td))
      return this.savedTextSel;
    return selectionSourceRange(td) ?? this.savedTextSel;
  }
  /** 本次操作的范围：有格内文字选区 → 选区（sel 非空）；否则 → 整格 [0, len)（sel 为 null）。
   *  base 给出时（滑条拖动中）沿用它的范围。 */
  selectionOrWhole(cd, base) {
    if (base)
      return { a: base.a, b: base.b, sel: base.sel ? { a: base.a, b: base.b } : null };
    const sr = this.currentTextSel();
    if (sr && sr.b > sr.a && sr.a >= 0 && sr.b <= cd.t.length)
      return { a: sr.a, b: sr.b, sel: sr };
    return { a: 0, b: cd.t.length, sel: null };
  }
  /** restyleRange 的结果落地：写 grid → 重投本格 → 把文字选区 / 折叠光标放回原处。
   *  选区留在原文字上（不折叠到末尾）：用户可以接着对同一段叠加 / 切换其它格式；
   *  提交引起的整表重渲染之后，由 render.ts 的 pendingFocusRestore 按同样的偏移把选区恢复回来。
   *  整格操作时光标按"文字序号"映射（caretOff 是 src 里的源码偏移）——包裹标签的增删
   *  不改文字，直接沿用旧源码偏移会落进标签里（光标跳格首）。 */
  settleRestyle(res, sel, caretOff, src) {
    if (!this.data)
      return;
    const cd = this.data.rows[this.cellR]?.[this.cellC];
    if (!cd)
      return;
    cd.t = res.out;
    const keep = sel ? { a: res.inner.a, b: res.inner.b } : null;
    this.syncCell?.(this.cellR, this.cellC, keep);
    if (keep)
      this.savedTextSel = keep;
    const td = this.cell;
    if (!td || !isWysiwyg(td))
      return;
    if (keep)
      setRangeAtSourceOffsets(td, keep.a, keep.b);
    else if (caretOff != null) {
      placeCaretAtSourceOffset(td, sourceOffsetAtText(res.out, textIndexAt(src, caretOff)));
    }
  }
  /** 单一入口：在源码域把颜色 / 字号套到格内文字选区上；无选区则套整格。
   *  问题2：选区必须精准——起点 / 终点落在原有格式块中间时，把原块在边界处断开
   *  （红 ABCDE 选 BC 改蓝 → 红 A｜蓝 BC｜红 DE），区间内原有的同格式包裹先摘掉再统一套上。
   *  - mode：'commit' 立即提交；'preview' 只写 grid + 重投本格（不直接触发整表重渲染——字号滑条
   *    每一刻走这条，落盘由 applyFontSize 另行安排节流提交）
   *  - fromBase：滑条专用——每个刻度都从 sizeBase（首次的源码 + 选区）重算。
   *  返回是否真的改了源码 */
  applyInline(prop, value, mode = "commit", fromBase = false) {
    if (!this.data || !this.onCommit)
      return false;
    if (mode === "commit")
      this.flushCell?.();
    const td = this.cell;
    const cd = this.data.rows[this.cellR]?.[this.cellC];
    if (!cd)
      return false;
    const base = fromBase ? this.sizeBase : null;
    const { a, b, sel } = this.selectionOrWhole(cd, base);
    const src = base ? base.src : cd.t;
    const caretOff = !sel && td && isWysiwyg(td) ? base ? base.caret : caretSourceOffset(td) : null;
    if (mode === "preview" && !base) {
      this.sizeBase = { src, a, b, sel: !!sel, caret: caretOff };
    }
    const res = restyleRange(src, a, b, { kind: "prop", prop }, "add", value);
    if (!res)
      return false;
    this.settleRestyle(res, sel, caretOff, src);
    if (mode !== "commit")
      return true;
    this.sizeBase = null;
    this.sizeLast = 0;
    this.flushCell?.();
    this.onCommit(serialize(this.data));
    return true;
  }
  /** 任务8：底部工具栏（贴近 Obsidian 官方底栏：单行图标、可横滑、外缘形状同浮窗） */
  buildBottomBar() {
    const fmt = (tag, icon, hint) => ({
      icon,
      label: tag,
      hint,
      run: () => this.wrap(tag)
    });
    const acts = [
      fmt("b", "bold", t("\u52A0\u7C97", "Bold")),
      fmt("i", "italic", t("\u659C\u4F53", "Italic")),
      { icon: "palette", label: "C", hint: t("\u6587\u5B57\u989C\u8272", "Text color"), trigger: "color", run: () => this.toggleColorStrip(this.el.querySelector(".vt-bar-color-btn") ?? this.el) },
      { icon: "type", label: "A", hint: t("\u6587\u5B57\u5927\u5C0F", "Text size"), trigger: "size", run: () => this.toggleSizeStrip(this.el.querySelector(".vt-bar-size-btn") ?? this.el) },
      { label: t("\u62C6", "SP"), hint: t("\u62C6\u5206\u5355\u5143\u683C", "Split cell"), run: () => this.structOp("split", splitCell) },
      { label: t("\u5408\u2193", "M\u2193"), hint: t("\u5411\u4E0B\u5408\u5E76\u5355\u5143\u683C", "Merge down"), run: () => this.structOp("merge", mergeDown) },
      { label: t("\u5408\u2192", "M\u2192"), hint: t("\u5411\u53F3\u5408\u5E76\u5355\u5143\u683C", "Merge right"), run: () => this.structOp("merge", mergeRight) },
      { label: t("\uFF0B\u884C", "+R"), hint: t("\u4E0B\u65B9\u63D2\u5165\u884C", "Insert row below"), run: () => this.structOp("insRowBelow", (g, r) => insertRow(g, r)) },
      { label: t("\uFF0B\u5217", "+C"), hint: t("\u53F3\u4FA7\u63D2\u5165\u5217", "Insert column right"), run: () => this.structOp("insColRight", (g, _r, c) => insertCol(g, c)) },
      { label: t("\uFF0D\u884C", "-R"), hint: t("\u5220\u9664\u672C\u884C", "Delete row"), run: () => this.structOp("delRows", (g, r) => deleteRow(g, r)) },
      { label: t("\uFF0D\u5217", "-C"), hint: t("\u5220\u9664\u672C\u5217", "Delete column"), run: () => this.structOp("delCols", (g, _r, c) => deleteCol(g, c)) },
      {
        icon: "table",
        label: "MD",
        hint: t("\u8F6C\u6362\u4E3A markdown \u8868\u683C", "Convert to Markdown table"),
        run: () => {
          const convert = this.onConvertToMd;
          document.body.dataset.vtBarClick = "1";
          this.hide();
          if (convert)
            convert();
          window.setTimeout(() => {
            delete document.body.dataset.vtBarClick;
          }, 200);
        }
      },
      {
        icon: "code",
        label: "H5",
        hint: t("\u8F6C\u6362\u4E3A HTML \u8868\u683C", "Convert to HTML table"),
        run: () => {
          const convert = this.onConvertToHtml;
          document.body.dataset.vtBarClick = "1";
          this.hide();
          if (convert)
            convert();
          window.setTimeout(() => {
            delete document.body.dataset.vtBarClick;
          }, 200);
        }
      }
    ];
    for (const act of acts) {
      const btn = this.el.createEl("button", { cls: "vt-bar-btn vt-bottom-btn", text: act.icon ? "" : act.label });
      btn.title = act.hint;
      if (act.trigger)
        btn.dataset.vtTrigger = act.trigger;
      if (act.icon)
        (0, import_obsidian6.setIcon)(btn, act.icon);
      this.bindBarBtn(btn, () => act.run());
    }
  }
  /** 执行结构操作：有选区 → 按选区批量执行；无选区 → 单格（原有行为 + 光标位置保持）。
   *  kind = null：纯单格文本类操作（字号族），选区路径已由调用方自行处理 */
  structOp(kind, fn) {
    if (kind && this.selActive()) {
      this.selOps[kind]();
      return;
    }
    if (!this.data || !this.onCommit)
      return;
    this.flushCell?.();
    const g = this.data.rows;
    const commit = this.onCommit;
    const r = this.cellR;
    const c = this.cellC;
    const shifts = {
      insRowBelow: { dr: 0 },
      // 行插在聚焦行下方 → 聚焦行不动
      insColRight: { dc: 0 },
      // 列插在聚焦列右侧 → 聚焦列不动
      delRows: { dr: -1, resetCaret: true },
      // 聚焦行被删 → 落到上一行
      delCols: { dc: -1, resetCaret: true },
      // 聚焦列被删 → 落到左一列
      merge: { resetCaret: true }
      // 合并后内容变化 → 光标落格首
    };
    this.focusShift = (kind ? shifts[kind] : void 0) ?? null;
    if (kind === "insRowBelow")
      noteInsertedRows(this.data, r + 1, 1, this.defaultRowHeight);
    if (kind === "insColRight")
      noteInsertedCols(this.data, c + 1, 1, this.defaultColWidth);
    fn(g, r, c);
    this.syncCell?.(r, c);
    commit(serialize(this.data));
    this.focusShift = null;
  }
  /** 提交闭包消费聚焦修正（一次性） */
  consumeFocusShift() {
    const s = this.focusShift;
    this.focusShift = null;
    return s;
  }
  /** bug1：浮窗引用的单元格已脱离 DOM（重渲染/切标签页）时立即隐藏，防止幽灵浮窗 */
  hideIfStale() {
    if (this.cell && !this.cell.isConnected)
      this.hide();
  }
  /** 浮窗当前是否正为该格显示（pointerdown 自愈判定用：焦点在格但浮窗已丢的场景） */
  shownFor(cell2) {
    return this.cell === cell2 && this.el.style.display !== "none";
  }
  /** 富文本格式：有选区 → 逐格整块包裹；B / I → 按格内文字选区（无选区 = 整格）做切换；
   *  其它 tag 走原有整格包裹通道。
   *  单格不再走 execCommand：其 DOM 修改会被 wysiwyg 源码投影丢弃（加粗/斜体不保存），
   *  改与选区批量同语义直接改 grid 源码，经 commit 重渲染后持久化。
   *  字号复用本通道：tag = 'small' / 'big'，只写包裹标签，不涉及字号数值与内联样式 */
  wrap(tag) {
    if (this.selActive()) {
      this.selOps.wrapTag(tag);
      return;
    }
    if (tag === "b" || tag === "i") {
      this.toggleTag(tag);
      return;
    }
    const td = this.cell;
    if (td && isWysiwyg(td) && this.data) {
      const inPlace = this.canEditInPlace();
      if (inPlace)
        this.projectCell?.();
      else
        this.flushCell?.();
      const sr = this.currentTextSel();
      const cd = this.data.rows[this.cellR]?.[this.cellC];
      if (sr && cd && sr.b > sr.a && sr.a >= 0 && sr.b <= cd.t.length) {
        const frag = cd.t.slice(sr.a, sr.b);
        const wrapped = toggleWrapTag(frag, tag);
        if (wrapped !== frag) {
          cd.t = cd.t.slice(0, sr.a) + wrapped + cd.t.slice(sr.b);
          const keep = { a: sr.a, b: sr.a + wrapped.length };
          this.syncCell?.(this.cellR, this.cellC, keep);
          this.savedTextSel = keep;
          setRangeAtSourceOffsets(td, keep.a, keep.b);
          if (inPlace) {
            this.queueInput?.();
          } else {
            this.flushCell?.();
            this.onCommit?.(serialize(this.data));
          }
        }
        return;
      }
      if (inPlace && cd) {
        const src = cd.t;
        const caretOff = caretSourceOffset(td);
        const next = toggleWrapTag(src, tag);
        if (next !== src) {
          cd.t = next;
          this.syncCell?.(this.cellR, this.cellC);
          if (caretOff != null) {
            placeCaretAtSourceOffset(td, sourceOffsetAtText(next, textIndexAt(src, caretOff)));
          }
          this.queueInput?.();
        }
        return;
      }
    }
    this.structOp(null, (g, r, c) => {
      const cd = g[r]?.[c];
      if (cd)
        cd.t = toggleWrapTag(cd.t, tag);
    });
  }
  /** 问题3：B / I 是切换键。范围内（格内文字选区；没选文字 = 整格）每个字都已带该格式
   *  （`<b>` / `<strong>` 或 `**` / `__`；斜体同理）→ 再点一下取消；否则加上。
   *  取消时跨界包裹在选区边界处分段：`<b>bold</b>` 选 ol → `<b>b</b>ol<b>d</b>`。
   *  处理后文字选区原样保留，再点一次同一个键就是反向切换。 */
  toggleTag(tag) {
    if (!this.data)
      return;
    const inPlace = this.canEditInPlace();
    if (inPlace)
      this.projectCell?.();
    else
      this.flushCell?.();
    const td = this.cell;
    const cd = this.data.rows[this.cellR]?.[this.cellC];
    if (!cd)
      return;
    const { a, b, sel } = this.selectionOrWhole(cd, null);
    if (b <= a)
      return;
    const fmt = { kind: "tag", tag };
    const mode = rangeHasFormat(cd.t, a, b, fmt) ? "remove" : "add";
    const res = restyleRange(cd.t, a, b, fmt, mode);
    if (!res || res.out === cd.t)
      return;
    const caretOff = !sel && td && isWysiwyg(td) ? caretSourceOffset(td) : null;
    this.settleRestyle(res, sel, caretOff, cd.t);
    if (inPlace) {
      this.queueInput?.();
      return;
    }
    this.flushCell?.();
    this.onCommit?.(serialize(this.data));
  }
  selActive() {
    return !!this.selOps && this.selOps.rects.length > 0;
  }
  /* ===== 显示/隐藏/定位 ===== */
  show(cell2, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps = null, syncCell = () => {
  }, queueInput = null, flushInput = null, refocusCell = null, projectCell = null) {
    if (this.cell !== cell2)
      this.closePopups();
    this.attach(cell2, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell);
    this.savedTextSel = null;
    this.present();
  }
  /** 重渲染后把浮窗接到同一格的新 td 上。焦点还在弹出条上（字号滑条会话中触发了重渲染）时不能
   *  走 show：show 会因"引用格换了"收掉弹出条、清掉保存的选区，正在滑的会话就断了。这里原样
   *  保留弹出条 / 保存的选区 / 拖动基准，只把引用格与回调换成新实例的；弹出条已不在时等同 show */
  rebind(cell2, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps = null, syncCell = () => {
  }, queueInput = null, flushInput = null, refocusCell = null, projectCell = null) {
    const keep = this.popupOpen && this.cellR === r && this.cellC === c;
    if (!keep) {
      this.show(cell2, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell);
      return;
    }
    this.attach(cell2, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell);
    if (this.el.style.display === "none")
      this.present();
    else
      this.scheduleRepositionRetries();
  }
  /** 把浮窗接到某一格上（引用 + 回调），不碰显示状态、弹出条与保存的选区 */
  attach(cell2, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell) {
    this.cell = cell2;
    this.data = data;
    this.cellR = r;
    this.cellC = c;
    this.onCommit = onCommit;
    this.flushCell = flushCell;
    this.onConvertToMd = onConvertToMd;
    this.onConvertToHtml = onConvertToHtml;
    this.selOps = selOps;
    this.syncCell = syncCell;
    this.queueInput = queueInput;
    this.flushInput = flushInput;
    this.refocusCell = refocusCell;
    this.projectCell = projectCell;
  }
  /** 浮窗上屏（含首次出现的入场动画与随后的位置重算） */
  present() {
    if (this.animatedTimer !== null) {
      window.clearTimeout(this.animatedTimer);
      this.animatedTimer = null;
    }
    const animate = !this.animated;
    if (!this.prepareVisible(animate))
      return;
    if (animate) {
      this.animated = true;
      this.el.style.transition = ``;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          this.el.style.transform = `scale(1) translateY(0)`;
          this.el.style.opacity = `1`;
          this.reposition();
        });
      });
    }
    this.scheduleRepositionRetries();
  }
  /** 先隐藏布局再测量尺寸，避免首次显示时 offsetWidth 为 0 导致定位偏移 */
  prepareVisible(animate) {
    this.el.style.transition = `none`;
    this.el.style.visibility = `hidden`;
    this.el.style.display = `flex`;
    this.el.style.transform = animate ? "scale(0.8) translateY(6px)" : "scale(1) translateY(0)";
    this.el.style.opacity = animate ? "0.7" : "1";
    void this.el.offsetWidth;
    if (!this.reposition()) {
      this.el.style.display = `none`;
      this.el.style.visibility = ``;
      return false;
    }
    this.el.style.visibility = `visible`;
    void this.el.offsetWidth;
    return true;
  }
  /** Obsidian 刚启动时编辑器布局可能尚未稳定，短延迟内重算位置 */
  scheduleRepositionRetries() {
    window.requestAnimationFrame(() => this.reposition());
    window.setTimeout(() => this.reposition(), 0);
    window.setTimeout(() => this.reposition(), 120);
  }
  hide() {
    this.closePopups();
    this.el.style.transform = ``;
    this.el.style.opacity = ``;
    this.el.setCssProps({ display: "none" });
    this.cell = null;
    this.data = null;
    this.onCommit = null;
    this.flushCell = null;
    this.onConvertToMd = null;
    this.onConvertToHtml = null;
    this.selOps = null;
    this.queueInput = null;
    this.flushInput = null;
    this.refocusCell = null;
    this.projectCell = null;
    if (this.animatedTimer !== null)
      window.clearTimeout(this.animatedTimer);
    this.animatedTimer = window.setTimeout(() => {
      this.animated = false;
      this.animatedTimer = null;
    }, 400);
  }
  reposition() {
    const scroller = document.querySelector(".workspace-leaf.mod-active .cm-scroller");
    if (!scroller)
      return false;
    const sRect = scroller.getBoundingClientRect();
    if (sRect.width <= 0 || sRect.height <= 0)
      return false;
    let w = this.el.offsetWidth || 280;
    const isMobile = document.body.classList.contains("is-mobile") || document.body.classList.contains("is-tablet");
    const hRef = isMobile ? scroller : scroller.querySelector(".cm-content") ?? scroller;
    const hRect = hRef.getBoundingClientRect();
    const refRect = hRect.width > 50 ? hRect : sRect;
    const avail = Math.max(160, refRect.width - 16);
    if (this.bottomBar) {
      this.el.setCssProps({ width: "" });
      w = this.el.offsetWidth || 280;
    }
    const barW = this.bottomBar ? Math.min(avail, w) : w;
    const left = Math.max(8, Math.min(
      refRect.left + (refRect.width - barW) / 2,
      window.innerWidth - barW - 8
    ));
    this.el.style.position = `fixed`;
    this.el.style.left = `${left}px`;
    this.el.style.width = this.bottomBar ? `${Math.round(barW)}px` : "";
    if (this.bottomBar) {
      this.el.style.top = `${Math.max(sRect.top, sRect.bottom - this.el.offsetHeight - 12)}px`;
    } else {
      const topBar = document.querySelector(".top-bar, .titlebar, .app-toolbar");
      const minTop = topBar ? topBar.getBoundingClientRect().bottom + 4 : 8;
      this.el.style.top = `${Math.max(minTop, sRect.top + sRect.height * 0.8)}px`;
    }
    this.el.style.zIndex = `var(--layer-menu, 65)`;
    return true;
  }
  /* ===== 文本格式化 ===== */
  exec(cmd, value) {
    compatExecCommand(document, cmd, value);
  }
  destroy() {
    if (this.animatedTimer !== null)
      window.clearTimeout(this.animatedTimer);
    window.removeEventListener("resize", this.onWinResize);
    document.removeEventListener("pointerdown", this.onOutsidePointerDown, true);
    this.el.remove();
  }
};

// src/chart-labels.ts
var TITLE_VARIANTS = ["\u6807\u9898", "Title"];
var X_RANGE_VARIANTS = ["x\u8303\u56F4", "x range"];
var Y_RANGE_VARIANTS = ["y\u8303\u56F4", "y range"];
function isChartTitle(t2) {
  return TITLE_VARIANTS.includes(t2);
}
function isChartXRange(t2) {
  return X_RANGE_VARIANTS.includes(t2);
}
function isChartYRange(t2) {
  return Y_RANGE_VARIANTS.includes(t2);
}
function isChartPercentOn(t2) {
  return t2 === "\u662F" || t2 === "yes" || t2 === "1";
}

// src/vbarchart.ts
function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function generateBarChart(grid) {
  if (grid.length < 7)
    return null;
  if ((grid[0]?.[0]?.t?.trim() ?? "") !== "vbarchart")
    return null;
  let title = "", xLabel = "", yLabel = "", yRangeRaw = "", vPercent = "";
  for (let i = 0; i < grid.length; i++) {
    const a = grid[i]?.[0]?.t?.trim() ?? "";
    const b = grid[i]?.[1]?.t?.trim() ?? "";
    if (isChartTitle(a))
      title = b;
    else if (a === "x")
      xLabel = b;
    else if (isChartYRange(a))
      yRangeRaw = b;
    else if (a === "y")
      yLabel = b;
    else if (a === "v%")
      vPercent = b;
  }
  let yMax = 100;
  const yMatch = yRangeRaw.match(/([\d.]+)\s*-\s*([\d.]+)/);
  if (yMatch)
    yMax = parseFloat(yMatch[2]);
  const data = [];
  for (let i = 0; i < grid.length; i++) {
    const label = grid[i]?.[0]?.t?.trim();
    const valStr = grid[i]?.[1]?.t?.trim();
    if (!label || !valStr)
      continue;
    if (label === "v%" || isChartTitle(label) || isChartXRange(label) || label === "x" || isChartYRange(label) || label === "y" || label === "vbarchart")
      continue;
    if (/^…+/.test(label))
      continue;
    const value = parseFloat(valStr.replace(/[^0-9.-]/g, ""));
    if (isNaN(value))
      continue;
    data.push({ label, value });
  }
  if (data.length === 0)
    return null;
  const showPercent = isChartPercentOn(vPercent);
  const n = data.length;
  const chartTop = 80;
  const chartBottom = 330;
  const chartHeight = chartBottom - chartTop;
  const chartLeft = 80;
  const chartRight = 540;
  const chartWidth = chartRight - chartLeft;
  const barWidth = 55;
  const pixelPerUnit = yMax > 0 ? chartHeight / yMax : 1;
  const spacing = (chartWidth - n * barWidth) / (n + 1);
  const lightColors = ["#111", "#333", "#555", "#777", "#999", "#aaa"];
  const darkColor = "#60A5FA";
  const cls = ".chart-container";
  const mc = ".main-title";
  const gl = ".grid-line";
  const al = ".axis-line";
  const at = ".axis-label";
  const bv = ".bar-value";
  const xl = ".x-label";
  const sLight = `${cls}{width:650px;padding:30px;background:#fff;border-radius:20px;box-shadow:0 10px 30px rgba(0,0,0,.08);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}${mc}{text-align:center;font-size:28px;font-weight:700;margin:10px 0 24px;color:#111}${gl}{stroke:#eee}${al}{stroke:#333}${at}{fill:#666}${bv}{fill:#111}${xl}{fill:#333}`;
  let sBars = "";
  for (let i = 0; i < n; i++)
    sBars += `.bar-${i}{fill:${lightColors[i % lightColors.length]}}`;
  const sDark = `.theme-dark ${cls}{background:#111827;box-shadow:0 12px 40px rgba(0,0,0,.45)}.theme-dark ${mc}{color:#F9FAFB}.theme-dark ${gl}{stroke:rgba(255,255,255,.08)}.theme-dark ${al}{stroke:#6B7280}.theme-dark ${at}{fill:#9CA3AF}.theme-dark ${bv}{fill:#F9FAFB}.theme-dark ${xl}{fill:#D1D5DB}`;
  let sBarsDark = "";
  for (let i = 0; i < n; i++)
    sBarsDark += `.theme-dark .bar-${i}{fill:${darkColor}}`;
  const style = sLight + sBars + sDark + sBarsDark;
  const parts = [];
  const ySteps = 4;
  for (let i = 1; i <= ySteps; i++) {
    const y = chartTop + chartHeight / ySteps * i;
    parts.push(`<line x1="${chartLeft}" y1="${y}" x2="${chartRight}" y2="${y}" class="grid-line"/>`);
  }
  for (let i = 0; i <= ySteps; i++) {
    const y = chartBottom - chartHeight / ySteps * i;
    const val = Math.round(yMax * i / ySteps);
    const label = showPercent ? val + "%" : String(val);
    parts.push(`<text x="${chartLeft - 25}" y="${y + 4}" text-anchor="end" font-size="12" class="axis-label">${label}</text>`);
  }
  parts.push(`<line x1="${chartLeft}" y1="${chartTop}" x2="${chartLeft}" y2="${chartBottom}" class="axis-line" stroke-width="2"/>`);
  parts.push(`<line x1="${chartLeft}" y1="${chartBottom}" x2="${chartRight}" y2="${chartBottom}" class="axis-line" stroke-width="2"/>`);
  for (let i = 0; i < n; i++) {
    const x = Math.round(chartLeft + spacing + i * (barWidth + spacing));
    const barHeight = Math.min(data[i].value * pixelPerUnit, chartHeight);
    const barY = chartBottom - barHeight;
    parts.push(`<rect x="${x}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="8" class="bar-${i}"/>`);
    const displayVal = showPercent ? Math.round(data[i].value) + "%" : String(Math.round(data[i].value * 10) / 10);
    parts.push(`<text x="${x + barWidth / 2}" y="${barY - 15}" text-anchor="middle" font-size="14" font-weight="600" class="bar-value">${escapeXml(displayVal)}</text>`);
    parts.push(`<text x="${x + barWidth / 2}" y="${chartBottom + 30}" text-anchor="middle" font-size="14" class="x-label">${escapeXml(data[i].label)}</text>`);
  }
  if (xLabel) {
    parts.push(`<text x="310" y="${chartBottom + 70}" text-anchor="middle" font-size="14" class="axis-label">${escapeXml(xLabel)}</text>`);
  }
  if (yLabel) {
    parts.push(`<text x="20" y="210" transform="rotate(-90 20 210)" text-anchor="middle" font-size="14" class="axis-label">${escapeXml(yLabel)}</text>`);
  }
  const svgContent = parts.join("");
  const svg = `<svg width="600" height="${chartBottom + 90}" viewBox="0 0 600 ${chartBottom + 90}">${svgContent}</svg>`;
  const titleHtml = title ? `<h1 class="main-title">${escapeXml(title)}</h1>` : "";
  return `<div class="chart-container"><style>${style}</style>${titleHtml}${svg}</div>`;
}

// src/vpiechart.ts
function generatePieChart(grid) {
  if (grid.length < 3)
    return null;
  if ((grid[0]?.[0]?.t?.trim() ?? "") !== "vpie")
    return null;
  const title = isChartTitle(grid[1]?.[0]?.t?.trim() ?? "") ? grid[1]?.[1]?.t?.trim() ?? "" : "";
  const data = [];
  for (let i = 1; i < grid.length; i++) {
    const label = grid[i]?.[0]?.t?.trim();
    if (isChartTitle(label ?? ""))
      continue;
    const valStr = grid[i]?.[1]?.t?.trim();
    if (!label || !valStr)
      continue;
    if (/^…+/.test(label))
      continue;
    const value = parseFloat(valStr.replace(/[^0-9.-]/g, ""));
    if (isNaN(value) || value <= 0)
      continue;
    data.push({ label, value });
  }
  if (data.length === 0)
    return null;
  const lines = [];
  lines.push("```mermaid");
  lines.push("pie showData");
  if (title)
    lines.push(`    title ${title}`);
  for (const d of data) {
    lines.push(`    "${d.label}" : ${d.value}`);
  }
  lines.push("```");
  return lines.join("\n");
}

// src/vlinechart.ts
function escapeXml2(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function generateLineChart(grid) {
  if (grid.length < 7)
    return null;
  if ((grid[0]?.[0]?.t?.trim() ?? "") !== "vline")
    return null;
  let title = "", xLabel = "", yLabel = "", yRangeRaw = "";
  for (let i = 0; i < grid.length; i++) {
    const a = grid[i]?.[0]?.t?.trim() ?? "";
    const b = grid[i]?.[1]?.t?.trim() ?? "";
    if (isChartTitle(a))
      title = b;
    else if (a === "x")
      xLabel = b;
    else if (isChartYRange(a))
      yRangeRaw = b;
    else if (a === "y")
      yLabel = b;
  }
  let yMax = 100;
  const yMatch = yRangeRaw.match(/([\d.]+)\s*-\s*([\d.]+)/);
  if (yMatch)
    yMax = parseFloat(yMatch[2]);
  const data = [];
  for (let i = 1; i < grid.length; i++) {
    const label = grid[i]?.[0]?.t?.trim();
    const valStr = grid[i]?.[1]?.t?.trim();
    if (!label || !valStr)
      continue;
    if (isChartTitle(label) || label === "x" || isChartYRange(label) || label === "y" || label === "v%" || label === "vline")
      continue;
    if (/^…+/.test(label))
      continue;
    const value = parseFloat(valStr.replace(/[^0-9.-]/g, ""));
    if (isNaN(value))
      continue;
    data.push({ label, value });
  }
  if (data.length < 2)
    return null;
  const n = data.length;
  const chartTop = 80;
  const chartBottom = 330;
  const chartHeight = chartBottom - chartTop;
  const chartLeft = 80;
  const chartRight = 540;
  const chartWidth = chartRight - chartLeft;
  const pixelPerUnit = yMax > 0 ? chartHeight / yMax : 1;
  const stepX = chartWidth / (n - 1);
  const points = [];
  for (let i = 0; i < n; i++) {
    const x = Math.round(chartLeft + i * stepX);
    const y = Math.round(chartBottom - data[i].value * pixelPerUnit);
    points.push({ x, y });
  }
  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(" ");
  const cls = ".chart-container";
  const mc = ".main-title";
  const gl = ".grid-line";
  const al = ".axis-line";
  const at = ".axis-label";
  const dv = ".data-value";
  const xl = ".x-label";
  const ln = ".line-path";
  const dot = ".data-dot";
  const sLight = `${cls}{width:650px;padding:30px;background:#fff;border-radius:20px;box-shadow:0 10px 30px rgba(0,0,0,.08);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}${mc}{text-align:center;font-size:28px;font-weight:700;margin:10px 0 24px;color:#111}${gl}{stroke:#eee}${al}{stroke:#333}${at}{fill:#666}${dv}{fill:#111}${xl}{fill:#333}${ln}{fill:none;stroke:#111;stroke-width:3;stroke-linejoin:round;stroke-linecap:round}${dot}{fill:#111}`;
  const sDark = `.theme-dark ${cls}{background:#111827;box-shadow:0 12px 40px rgba(0,0,0,.45)}.theme-dark ${mc}{color:#F9FAFB}.theme-dark ${gl}{stroke:rgba(255,255,255,.08)}.theme-dark ${al}{stroke:#6B7280}.theme-dark ${at}{fill:#9CA3AF}.theme-dark ${dv}{fill:#F9FAFB}.theme-dark ${xl}{fill:#D1D5DB}.theme-dark ${ln}{stroke:#60A5FA}.theme-dark ${dot}{fill:#60A5FA}`;
  const style = sLight + sDark;
  const parts = [];
  const ySteps = 4;
  for (let i = 1; i <= ySteps; i++) {
    const y = chartTop + chartHeight / ySteps * i;
    parts.push(`<line x1="${chartLeft}" y1="${y}" x2="${chartRight}" y2="${y}" class="grid-line"/>`);
  }
  for (let i = 0; i <= ySteps; i++) {
    const y = chartBottom - chartHeight / ySteps * i;
    const val = Math.round(yMax * i / ySteps);
    parts.push(`<text x="${chartLeft - 10}" y="${y + 4}" text-anchor="end" font-size="12" class="axis-label">${val}</text>`);
  }
  parts.push(`<line x1="${chartLeft}" y1="${chartTop}" x2="${chartLeft}" y2="${chartBottom}" class="axis-line" stroke-width="2"/>`);
  parts.push(`<line x1="${chartLeft}" y1="${chartBottom}" x2="${chartRight}" y2="${chartBottom}" class="axis-line" stroke-width="2"/>`);
  parts.push(`<polyline points="${polylinePoints}" class="line-path" fill="none" stroke="#111" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />`);
  for (let i = 0; i < n; i++) {
    const { x, y } = points[i];
    parts.push(`<circle cx="${x}" cy="${y}" r="5" class="data-dot"/>`);
    const displayVal = String(Math.round(data[i].value * 10) / 10);
    parts.push(`<text x="${x}" y="${y - 15}" text-anchor="middle" font-size="14" font-weight="600" class="data-value">${escapeXml2(displayVal)}</text>`);
    parts.push(`<text x="${x}" y="${chartBottom + 30}" text-anchor="middle" font-size="14" class="x-label">${escapeXml2(data[i].label)}</text>`);
  }
  if (xLabel) {
    parts.push(`<text x="310" y="${chartBottom + 70}" text-anchor="middle" font-size="14" class="axis-label">${escapeXml2(xLabel)}</text>`);
  }
  if (yLabel) {
    parts.push(`<text x="20" y="210" transform="rotate(-90 20 210)" text-anchor="middle" font-size="14" class="axis-label">${escapeXml2(yLabel)}</text>`);
  }
  const svgContent = parts.join("");
  const svg = `<svg width="600" height="${chartBottom + 90}" viewBox="0 0 600 ${chartBottom + 90}">${svgContent}</svg>`;
  const titleHtml = title ? `<h1 class="main-title">${escapeXml2(title)}</h1>` : "";
  return `<div class="chart-container"><style>${style}</style>${titleHtml}${svg}</div>`;
}

// src/vcombochart.ts
function escapeXml3(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function parseRange2(raw) {
  const m = raw.match(/(-?[\d.]+)\s*-\s*(-?[\d.]+)/);
  if (m) {
    const min = parseFloat(m[1]);
    const max = parseFloat(m[2]);
    if (!isNaN(min) && !isNaN(max) && max > min)
      return { min, max };
  }
  const v = parseFloat(raw.replace(/[^0-9.-]/g, ""));
  if (!isNaN(v) && v > 0)
    return { min: 0, max: v };
  return { min: 0, max: 100 };
}
function scanSegments(grid) {
  const segs = [];
  const row0 = grid[0] ?? [];
  for (let c = 0; c < row0.length; c++) {
    const t2 = row0[c]?.t?.trim() ?? "";
    if (t2 === "vbarchart")
      segs.push({ type: "bar", col: c });
    else if (t2 === "vline")
      segs.push({ type: "line", col: c });
  }
  return segs;
}
function generateComboChart(grid) {
  if (grid.length < 5)
    return null;
  const segments = scanSegments(grid);
  if (segments.length === 0)
    return null;
  const KEYWORDS = /* @__PURE__ */ new Set(["\u6807\u9898", "Title", "x\u8303\u56F4", "x range", "x", "y\u8303\u56F4", "y range", "y", "v%", "vbarchart", "vline", "vpie"]);
  const parsed = segments.map((s) => ({ type: s.type, range: { min: 0, max: 100 }, data: [] }));
  let title = "";
  let xAxisName = "";
  let yAxisName = "";
  let vPercent = "";
  for (let i = 1; i < grid.length; i++) {
    for (let k = 0; k < segments.length; k++) {
      const a = grid[i]?.[segments[k].col]?.t?.trim() ?? "";
      const b = grid[i]?.[segments[k].col + 1]?.t?.trim() ?? "";
      const seg = parsed[k];
      if (isChartYRange(a)) {
        seg.range = parseRange2(b);
        continue;
      }
      if (a === "v%" && seg.type === "bar") {
        if (isChartPercentOn(b))
          vPercent = b;
        continue;
      }
      if (a && !KEYWORDS.has(a)) {
        const v = parseFloat(b.replace(/[^0-9.-]/g, ""));
        if (!isNaN(v))
          seg.data.push({ label: a, value: v });
      }
      if (k === 0) {
        if (isChartTitle(a))
          title = b;
        else if (a === "x")
          xAxisName = b;
        else if (a === "y")
          yAxisName = b;
      }
    }
  }
  const active = parsed.filter((s) => s.data.length > 0);
  if (active.length === 0)
    return null;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const s of active) {
    yMin = Math.min(yMin, s.range.min);
    yMax = Math.max(yMax, s.range.max);
  }
  const span = yMax - yMin;
  if (!(span > 0))
    return null;
  const showPercent = vPercent === "\u662F" || vPercent === "yes" || vPercent === "1";
  const barSegs = active.filter((s) => s.type === "bar");
  const axisSeg = barSegs[0] ?? active[0];
  const cats = axisSeg.data.map((d) => d.label);
  const catIndex = new Map(cats.map((c, i) => [c, i]));
  const n = cats.length;
  if (n === 0)
    return null;
  const chartTop = 80;
  const chartBottom = 330;
  const chartHeight = chartBottom - chartTop;
  const chartLeft = 80;
  const chartRight = 540;
  const chartWidth = chartRight - chartLeft;
  const pixelPerUnit = chartHeight / span;
  const yOf = (v) => chartBottom - (v - yMin) * pixelPerUnit;
  const slotW = chartWidth / n;
  const barCount = barSegs.length;
  const barWidth = Math.min(55, slotW * 0.7 / Math.max(1, barCount));
  const barGap = 6;
  const cx = (i) => chartLeft + slotW * (i + 0.5);
  const barLeft0 = (k) => chartLeft + (slotW - barCount * barWidth - (barCount - 1) * barGap) / 2 + k * (barWidth + barGap);
  const cls = ".chart-container";
  const mc = ".main-title";
  const gl = ".grid-line";
  const al = ".axis-line";
  const at = ".axis-label";
  const bv = ".bar-value";
  const dv = ".data-value";
  const xl = ".x-label";
  const lightBarColors = ["#111", "#333", "#555", "#777", "#999", "#aaa"];
  const darkBarColors = ["#93C5FD", "#7DD3FC", "#A5B4FC", "#6EE7B7", "#67E8F9", "#C4B5FD"];
  const lightLineColors = ["#1E40AF", "#0E7490", "#6D28D9", "#0F766E", "#9A3412", "#B45309"];
  const darkLineColors = ["#FDBA74", "#FDE68A", "#FCA5A5", "#F9A8D4", "#FDBA74", "#FDE68A"];
  const sLight = `${cls}{width:650px;padding:30px;background:#fff;border-radius:20px;box-shadow:0 10px 30px rgba(0,0,0,.08);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}${mc}{text-align:center;font-size:28px;font-weight:700;margin:10px 0 24px;color:#111}${gl}{stroke:#eee}${al}{stroke:#333}${at}{fill:#666}${bv}{fill:#111}${xl}{fill:#333}`;
  let sSegs = "";
  let sSegsDark = "";
  let barK = 0;
  let lineK = 0;
  const segColorIdx = active.map((s) => s.type === "bar" ? barK++ : lineK++);
  active.forEach((s, k) => {
    const ci = segColorIdx[k];
    if (s.type === "bar") {
      for (let i = 0; i < n; i++) {
        sSegs += `.cbar-${k}-${i}{fill:${lightBarColors[(ci * 2 + i) % lightBarColors.length]}}`;
        sSegsDark += `.theme-dark .cbar-${k}-${i}{fill:${darkBarColors[ci % darkBarColors.length]}}`;
      }
    } else {
      sSegs += `.cline-${k}{fill:none;stroke:${lightLineColors[ci % lightLineColors.length]};stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}.cdot-${k}{fill:${lightLineColors[ci % lightLineColors.length]}}.cval-${k}{fill:${lightLineColors[ci % lightLineColors.length]}}`;
      sSegsDark += `.theme-dark .cline-${k}{stroke:${darkLineColors[ci % darkLineColors.length]}}.theme-dark .cdot-${k}{fill:${darkLineColors[ci % darkLineColors.length]}}.theme-dark .cval-${k}{fill:${darkLineColors[ci % darkLineColors.length]}}`;
    }
  });
  const sDark = `.theme-dark ${cls}{background:#111827;box-shadow:0 12px 40px rgba(0,0,0,.45)}.theme-dark ${mc}{color:#F9FAFB}.theme-dark ${gl}{stroke:rgba(255,255,255,.08)}.theme-dark ${al}{stroke:#6B7280}.theme-dark ${at}{fill:#9CA3AF}.theme-dark ${bv}{fill:#F9FAFB}.theme-dark ${xl}{fill:#D1D5DB}.theme-dark ${dv}{fill:#60A5FA}`;
  const style = sLight + sSegs + sDark + sSegsDark;
  const parts = [];
  const ySteps = 4;
  for (let i = 1; i <= ySteps; i++) {
    const y = chartTop + chartHeight / ySteps * i;
    parts.push(`<line x1="${chartLeft}" y1="${y}" x2="${chartRight}" y2="${y}" class="grid-line"/>`);
  }
  for (let i = 0; i <= ySteps; i++) {
    const y = chartBottom - chartHeight / ySteps * i;
    const val = Math.round(yMin + span * i / ySteps);
    const label = showPercent ? val + "%" : String(val);
    parts.push(`<text x="${chartLeft - 25}" y="${y + 4}" text-anchor="end" font-size="12" class="axis-label">${label}</text>`);
  }
  parts.push(`<line x1="${chartLeft}" y1="${chartTop}" x2="${chartLeft}" y2="${chartBottom}" class="axis-line" stroke-width="2"/>`);
  parts.push(`<line x1="${chartLeft}" y1="${chartBottom}" x2="${chartRight}" y2="${chartBottom}" class="axis-line" stroke-width="2"/>`);
  active.forEach((s, k) => {
    if (s.type !== "bar")
      return;
    const ci = segColorIdx[k];
    for (let i = 0; i < n; i++) {
      const d = s.data.find((x2) => x2.label === cats[i]);
      if (!d)
        continue;
      const x = Math.round(barLeft0(k) + slotW * i);
      const barHeight = Math.max(0, Math.min((d.value - yMin) * pixelPerUnit, chartHeight));
      const barY = chartBottom - barHeight;
      const barColor = lightBarColors[(ci * 2 + i) % lightBarColors.length];
      parts.push(`<rect x="${x}" y="${barY}" width="${Math.round(barWidth)}" height="${barHeight}" rx="8" fill="${barColor}" class="cbar-${k}-${i}"/>`);
      const displayVal = showPercent ? Math.round(d.value) + "%" : String(Math.round(d.value * 10) / 10);
      parts.push(`<text x="${x + barWidth / 2}" y="${barY - 15}" text-anchor="middle" font-size="14" font-weight="600" fill="#111" class="bar-value">${escapeXml3(displayVal)}</text>`);
    }
  });
  for (let i = 0; i < n; i++) {
    parts.push(`<text x="${cx(i)}" y="${chartBottom + 30}" text-anchor="middle" font-size="14" class="x-label">${escapeXml3(cats[i])}</text>`);
  }
  active.forEach((s, k) => {
    if (s.type !== "line")
      return;
    const ci = segColorIdx[k];
    const pts = [];
    for (const d of s.data) {
      const i = catIndex.get(d.label);
      if (i === void 0)
        continue;
      pts.push({ x: Math.round(cx(i)), y: Math.round(yOf(d.value)), value: d.value });
    }
    if (pts.length >= 2) {
      const lineColor = lightLineColors[ci % lightLineColors.length];
      parts.push(`<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${lineColor}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" class="cline-${k}"/>`);
    }
    for (const p of pts) {
      const lineColor = lightLineColors[ci % lightLineColors.length];
      parts.push(`<circle cx="${p.x}" cy="${p.y}" r="5" fill="${lineColor}" class="cdot-${k}"/>`);
      const displayVal = String(Math.round(p.value * 10) / 10);
      parts.push(`<text x="${p.x}" y="${p.y - 15}" text-anchor="middle" font-size="14" font-weight="600" fill="${lineColor}" class="cval-${k}">${escapeXml3(displayVal)}</text>`);
    }
  });
  if (xAxisName) {
    parts.push(`<text x="310" y="${chartBottom + 70}" text-anchor="middle" font-size="14" class="axis-label">${escapeXml3(xAxisName)}</text>`);
  }
  if (yAxisName) {
    parts.push(`<text x="20" y="210" transform="rotate(-90 20 210)" text-anchor="middle" font-size="14" class="axis-label">${escapeXml3(yAxisName)}</text>`);
  }
  const svgContent = parts.join("");
  const svg = `<svg width="600" height="${chartBottom + 90}" viewBox="0 0 600 ${chartBottom + 90}">${svgContent}</svg>`;
  const titleHtml = title ? `<h1 class="main-title">${escapeXml3(title)}</h1>` : "";
  return `<div class="chart-container"><style>${style}</style>${titleHtml}${svg}</div>`;
}

// src/charts.ts
var CHART_HEADERS = {
  bar: "vbarchart",
  pie: "vpie",
  line: "vline",
  combo: "vbarchart+vline"
};
function detectChartType(grid) {
  const row0 = grid[0] ?? [];
  const marks = [];
  for (let c = 0; c < row0.length; c++) {
    const h = row0[c]?.t?.trim() ?? "";
    if (h === CHART_HEADERS.bar)
      marks.push({ t: "bar", col: c });
    else if (h === CHART_HEADERS.line)
      marks.push({ t: "line", col: c });
  }
  if (marks.length >= 2 || marks.length === 1 && marks[0].col !== 0)
    return "combo";
  if (marks.length === 1)
    return marks[0].t;
  if ((row0[0]?.t?.trim() ?? "") === CHART_HEADERS.pie)
    return "pie";
  return null;
}
function gridToChart(grid) {
  const type = detectChartType(grid);
  if (!type)
    return null;
  switch (type) {
    case "bar":
      return generateBarChart(grid);
    case "pie":
      return generatePieChart(grid);
    case "line":
      return generateLineChart(grid);
    case "combo":
      return generateComboChart(grid);
  }
}

// src/donation.ts
var WECHAT_QR_BASE64 = "data:image/jpeg;base64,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";

// src/main.ts
var LANG = "vtable";
function resolveEffectiveToolbarMode(opts) {
  if (opts.isDesktop)
    return opts.enableDesktopToolbar ? opts.desktopToolbarStyle : "off";
  return opts.enableMobileToolbar ? opts.mobileToolbarStyle : "off";
}
var DEFAULT_SETTINGS = {
  enableDesktopToolbar: false,
  desktopToolbarStyle: "floating",
  enableMobileToolbar: false,
  mobileToolbarStyle: "floating",
  enableModeSwitcher: true,
  tableRadius: 0,
  headerStyle: "none",
  headerColor: "#4a90d9",
  mdHtmlTags: true,
  uiLang: "zh",
  contextMenu: DEFAULT_CONTEXT_MENU,
  tblStyle: "none",
  tblStyleEnabled: false,
  zebraStyle: "none",
  zebraColor: "#e8f0fe",
  zebraEnabled: false,
  enableFillHandle: true,
  enableRcScale: true,
  enableImgResize: true,
  enableSortBar: true,
  enableSortFullRow: false,
  rcMinColWidth: 40,
  rcMinRowHeight: 24,
  defaultColWidth: 120,
  defaultRowHeight: 28,
  enableMiddleDragScroll: true,
  enablePlusDragExpand: true,
  hideToolbarWhenRightMenuOpen: false,
  enableMobileFillHandle: true,
  noColorFontWrapper: true
};
var LEGACY_DEFAULT_CONTEXT_MENU = [
  "vt.alignL\uFF5Cvt.alignC\uFF5Cvt.alignR",
  "vt.alignT\uFF5Cvt.alignM\uFF5Cvt.alignB",
  "vt.bold\uFF5Cvt.italic\uFF5Cvt.strike\uFF5Cvt.highlight",
  "vt.underline\uFF5Cvt.subscript\uFF5Cvt.superscript\uFF5Cvt.code\uFF5Cvt.clearFormat",
  "vt.pickColor"
].join("\n");
function cancelPendingEditorReveal(editor) {
  const cm = editor.cm;
  const viewState = cm?.viewState;
  if (viewState && "scrollTarget" in viewState)
    viewState.scrollTarget = null;
}
function menuActionKey(src) {
  return src.split("\n").flatMap((line) => line.split("\uFF5C")).map((item) => item.trim().split("|")[0].trim()).filter((id) => id && id !== "---").sort().join(",");
}
function isLegacyDefaultMenu(src) {
  const key = menuActionKey(src);
  return key === menuActionKey(LEGACY_DEFAULT_CONTEXT_MENU) || key === menuActionKey(LEGACY_DEFAULT_CONTEXT_MENU + "\nvt.paste");
}
var VtPlugin = class extends import_obsidian7.Plugin {
  constructor() {
    super(...arguments);
    /** 阅读模式写回定位缓存：渲染完成后 getSectionInfo 可用性最高，缓存行号供后续写回兜底
     *  （阅读模式下 CM posAtDOM 不可用——el 不在编辑器 DOM 里，两条旧路径全失败 = 勾选不保存的根因） */
    this.sectionInfoCache = /* @__PURE__ */ new WeakMap();
  }
  // 图表模板按需添加（设置面板按钮调用；启动时不再自动写入）
  // 第二列全部留空，让用户自己填；文件已存在则跳过不覆盖
  async addChartTemplates(lang2) {
    const vault = this.app.vault;
    let templateFolder = "TEMPLATE";
    const internalPlugins = this.app.internalPlugins;
    const templatesPlugin = internalPlugins.getPluginById("templates");
    if (templatesPlugin?.enabled) {
      const folder = templatesPlugin.instance?.options?.folder;
      if (folder)
        templateFolder = folder;
    }
    if (vault.getAbstractFileByPath((0, import_obsidian7.normalizePath)(templateFolder)) == null) {
      try {
        await vault.createFolder(templateFolder);
      } catch (err) {
        if (!String(err.message ?? err).includes("already exists"))
          throw err;
      }
    }
    const templates = lang2 === "zh" ? [
      {
        name: "\u67F1\u72B6\u56FE\u6A21\u677F.md",
        content: '```vtable\n{"rows":[\n  [{"t":"vbarchart"},{"t":""}],\n  [{"t":"\u6807\u9898"},{"t":"\u6708\u5EA6\u9500\u91CF"}],\n  [{"t":"x\u8303\u56F4"},{"t":"\u6708\u4EFD"}],\n  [{"t":"x"},{"t":"\u6708\u4EFD"}],\n  [{"t":"y\u8303\u56F4"},{"t":"0-100"}],\n  [{"t":"y"},{"t":"\u9500\u91CF"}],\n  [{"t":"\u4E00\u6708"},{"t":"35"}],\n  [{"t":"\u4E8C\u6708"},{"t":"62"}],\n  [{"t":"\u4E09\u6708"},{"t":"48"}],\n  [{"t":"\u56DB\u6708"},{"t":"90"}],\n  [{"t":"v%"},{"t":"\u5426"}]\n]}\n```'
      },
      {
        name: "\u997C\u56FE\u6A21\u677F.md",
        content: '```vtable\n{"rows":[\n  [{"t":"vpie"},{"t":""}],\n  [{"t":"\u6807\u9898"},{"t":"\u9500\u552E\u5360\u6BD4"}],\n  [{"t":"\u4EA7\u54C1A"},{"t":"30"}],\n  [{"t":"\u4EA7\u54C1B"},{"t":"25"}],\n  [{"t":"\u4EA7\u54C1C"},{"t":"20"}],\n  [{"t":"\u4EA7\u54C1D"},{"t":"15"}],\n  [{"t":"\u5176\u4ED6"},{"t":"10"}]\n]}\n```'
      },
      {
        name: "\u6298\u7EBF\u56FE\u6A21\u677F.md",
        content: '```vtable\n{"rows":[\n  [{"t":"vline"},{"t":""}],\n  [{"t":"\u6807\u9898"},{"t":"\u6708\u5EA6\u5229\u6DA6"}],\n  [{"t":"x\u8303\u56F4"},{"t":"\u6708\u4EFD"}],\n  [{"t":"x"},{"t":"\u6708\u4EFD"}],\n  [{"t":"y\u8303\u56F4"},{"t":"0-100"}],\n  [{"t":"y"},{"t":"\u5229\u6DA6"}],\n  [{"t":"\u4E00\u6708"},{"t":"20"}],\n  [{"t":"\u4E8C\u6708"},{"t":"45"}],\n  [{"t":"\u4E09\u6708"},{"t":"38"}],\n  [{"t":"\u56DB\u6708"},{"t":"66"}],\n  [{"t":"\u4E94\u6708"},{"t":"80"}],\n  [{"t":"\u516D\u6708"},{"t":"95"}]\n]}\n```'
      }
    ] : [
      {
        name: "Bar Chart Template.md",
        content: '```vtable\n{"rows":[\n  [{"t":"vbarchart"},{"t":""}],\n  [{"t":"Title"},{"t":"Monthly Sales"}],\n  [{"t":"x range"},{"t":"Month"}],\n  [{"t":"x"},{"t":"Month"}],\n  [{"t":"y range"},{"t":"0-100"}],\n  [{"t":"y"},{"t":"Sales"}],\n  [{"t":"January"},{"t":"35"}],\n  [{"t":"February"},{"t":"62"}],\n  [{"t":"March"},{"t":"48"}],\n  [{"t":"April"},{"t":"90"}],\n  [{"t":"v%"},{"t":"no"}]\n]}\n```'
      },
      {
        name: "Pie Chart Template.md",
        content: '```vtable\n{"rows":[\n  [{"t":"vpie"},{"t":""}],\n  [{"t":"Title"},{"t":"Sales Share"}],\n  [{"t":"Product A"},{"t":"30"}],\n  [{"t":"Product B"},{"t":"25"}],\n  [{"t":"Product C"},{"t":"20"}],\n  [{"t":"Product D"},{"t":"15"}],\n  [{"t":"Others"},{"t":"10"}]\n]}\n```'
      },
      {
        name: "Line Chart Template.md",
        content: '```vtable\n{"rows":[\n  [{"t":"vline"},{"t":""}],\n  [{"t":"Title"},{"t":"Monthly Profit"}],\n  [{"t":"x range"},{"t":"Month"}],\n  [{"t":"x"},{"t":"Month"}],\n  [{"t":"y range"},{"t":"0-100"}],\n  [{"t":"y"},{"t":"Profit"}],\n  [{"t":"January"},{"t":"20"}],\n  [{"t":"February"},{"t":"45"}],\n  [{"t":"March"},{"t":"38"}],\n  [{"t":"April"},{"t":"66"}],\n  [{"t":"May"},{"t":"80"}],\n  [{"t":"June"},{"t":"95"}]\n]}\n```'
      }
    ];
    for (const tpl of templates) {
      const filePath = `${templateFolder}/${tpl.name}`;
      if (vault.getAbstractFileByPath((0, import_obsidian7.normalizePath)(filePath)) == null) {
        try {
          await vault.create(filePath, tpl.content);
        } catch (err) {
          if (!String(err.message ?? err).includes("already exists"))
            throw err;
        }
      }
    }
    new import_obsidian7.Notice(lang2 === "zh" ? `\u5DF2\u5C06\u4E2D\u6587\u56FE\u8868\u6A21\u677F\u6DFB\u52A0\u81F3\u6A21\u677F\u6587\u4EF6\u5939\u300C${templateFolder}\u300D` : `English chart templates added to the templates folder "${templateFolder}"`);
  }
  /** 官方"加载失败"提示不带技术细节：onload 全量捕获，错误消息直达 Notice 供真机定位 */
  async onload() {
    try {
      await this.onloadInner();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const first = e instanceof Error && e.stack ? (e.stack.split("\n")[1] || "").trim() : "";
      console.error("[Vtable] onload \u5931\u8D25\uFF1A", e);
      new import_obsidian7.Notice(`Vtable \u52A0\u8F7D\u5931\u8D25\uFF1A${msg}
${first}`, 0);
      throw e;
    }
  }
  async onloadInner() {
    const savedSettings = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, savedSettings);
    if (savedSettings?.useBottomBar !== void 0) {
      const legacyStyle = savedSettings.useBottomBar ? "bottom" : "floating";
      if (savedSettings.desktopToolbarStyle === void 0)
        this.settings.desktopToolbarStyle = legacyStyle;
      if (savedSettings.mobileToolbarStyle === void 0)
        this.settings.mobileToolbarStyle = legacyStyle;
    }
    if (!savedSettings || savedSettings.uiLang === void 0) {
      this.settings.uiLang = import_obsidian7.moment.locale().startsWith("zh") ? "zh" : "en";
    }
    if (isLegacyDefaultMenu(this.settings.contextMenu)) {
      this.settings.contextMenu = DEFAULT_CONTEXT_MENU;
      await this.saveSettings();
    }
    if (!this.settings.contextMenu.includes("vt.alignL")) {
      const lines = this.settings.contextMenu.split("\n");
      const mi = lines.findIndex((l) => l.trim() === "vt.mergeRight");
      const ins = ["vt.alignL\uFF5Cvt.alignC\uFF5Cvt.alignR", "vt.alignT\uFF5Cvt.alignM\uFF5Cvt.alignB"];
      if (mi >= 0)
        lines.splice(mi, 0, ...ins);
      else
        lines.push("---", ...ins);
      this.settings.contextMenu = lines.join("\n");
      await this.saveSettings();
    }
    if (!this.settings.contextMenu.includes("vt.paste")) {
      const lines = this.settings.contextMenu.split("\n");
      const ci = lines.findIndex((l) => l.trim() === "vt.cut");
      if (ci >= 0)
        lines.splice(ci, 0, "vt.paste");
      else {
        const ci2 = lines.findIndex((l) => l.trim() === "vt.copy");
        if (ci2 >= 0)
          lines.splice(ci2 + 1, 0, "vt.paste");
        else
          lines.unshift("vt.paste");
      }
      this.settings.contextMenu = lines.join("\n");
      await this.saveSettings();
    }
    setUiLang(this.settings.uiLang);
    this.addCommand({
      id: "delete-current-table",
      name: t("\u5220\u9664\u5F53\u524D Vtable \u8868\u683C", "Delete current vtable"),
      callback: () => {
        const ed = this.activeEditor();
        if (!ed) {
          new import_obsidian7.Notice(t("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u7F16\u8F91\u5668", "No active editor"));
          return;
        }
        this.deleteCurrentVtable(ed);
      }
    });
    this.toolbar = new Toolbar();
    const initMode = resolveEffectiveToolbarMode({
      isDesktop: import_obsidian7.Platform.isDesktop,
      enableDesktopToolbar: this.settings.enableDesktopToolbar,
      desktopToolbarStyle: this.settings.desktopToolbarStyle,
      enableMobileToolbar: this.settings.enableMobileToolbar,
      mobileToolbarStyle: this.settings.mobileToolbarStyle
    });
    this.toolbar.rebuild({ bottomBar: initMode === "bottom", noWrapper: this.settings.noColorFontWrapper });
    if (initMode === "off")
      this.toolbar.hide();
    this.toolbar.setDefaultSizes(
      Math.max(8, Math.round(this.settings.defaultColWidth || 120)),
      Math.max(12, Math.round(this.settings.defaultRowHeight || 28))
    );
    this.addSettingTab(new VtSettingTab(this.app, this));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      flushAllTableControllers();
      this.syncRightSidebarToolbar();
    }));
    const rightSplit = document.querySelector(".workspace-split.mod-right-split, .workspace-right");
    if (rightSplit && typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver(() => this.syncRightSidebarToolbar());
      mo.observe(rightSplit, { attributes: true, attributeFilter: ["class", "style"], childList: true, subtree: false });
      this.register(() => mo.disconnect());
    }
    this.syncRightSidebarToolbar();
    this.registerDomEvent(window, "blur", () => this.toolbar.hide());
    this.registerDomEvent(document, "visibilitychange", () => {
      if (document.visibilityState === "hidden")
        this.toolbar.hide();
    });
    this.registerDomEvent(window, "beforeunload", () => {
      flushAllTableControllers();
    });
    this.registerEvent(this.app.workspace.on("quit", () => {
      flushAllTableControllers();
    }));
    this.registerDomEvent(document, "keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        flushAllTableControllers();
      }
    }, true);
    this.registerDomEvent(document, "focusin", () => {
      this.toolbar.hideIfStale();
    });
    this.registerMarkdownCodeBlockProcessor(LANG, (source, el, ctx) => {
      const cacheSectionInfo = () => {
        const info = ctx.getSectionInfo(el);
        if (info)
          this.sectionInfoCache.set(el, { lineStart: info.lineStart, lineEnd: info.lineEnd });
      };
      cacheSectionInfo();
      window.requestAnimationFrame(() => {
        if (el.isConnected)
          cacheSectionInfo();
      });
      renderBlock(
        source,
        el,
        this.toolbar,
        this.settings,
        ctx.sourcePath,
        (linkText) => this.resolveImage(linkText, ctx.sourcePath),
        (newSource) => this.writeBack(el, ctx, newSource),
        (grid) => this.convertBlockToMarkdown(el, ctx, grid),
        (grid) => this.convertBlockToHtml(el, ctx, grid),
        (direction) => this.exitTableToEditor(el, ctx, direction),
        (initial, cb) => new VtColorModal(this.app, initial, cb).open(),
        (linkText) => {
          void this.app.workspace.openLinkText(linkText, ctx.sourcePath, false);
        },
        (cmdId) => {
          const c = this.app.commands.commands[cmdId];
          if (!c)
            return null;
          return {
            name: c.name,
            run: () => this.app.commands.executeCommandById(cmdId)
          };
        },
        // 图表表格右下角小按钮：点击直接转换（与"转换为图表"命令等效，无需跳出表格）
        (elHost) => {
          const ed = this.activeEditor();
          if (!ed) {
            new import_obsidian7.Notice(t("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u7F16\u8F91\u5668", "No active editor"));
            return;
          }
          let anchor = -1;
          const info = ctx.getSectionInfo(elHost);
          if (info) {
            for (let ln = info.lineStart; ln <= info.lineEnd; ln++) {
              if (/^```vtable\s*$/.test(ed.getLine(ln).trim())) {
                anchor = ln;
                break;
              }
            }
          }
          if (anchor >= 0) {
            ed.setCursor({ line: anchor + 1, ch: 0 });
          } else if (!findVtableBlock(ed)) {
            new import_obsidian7.Notice(t("\u672A\u627E\u5230\u53EF\u8F6C\u6362\u7684\u56FE\u8868 vtable \u6A21\u677F", "No chart vtable template found"));
            return;
          }
          this.vtableToChart(ed);
        }
      );
      window.requestAnimationFrame(() => {
        const info = ctx.getSectionInfo(el);
        if (info)
          this.sectionInfoCache.set(el, { lineStart: info.lineStart, lineEnd: info.lineEnd });
      });
    });
    this.addCommand({
      id: "vt-create",
      name: t("\u521B\u5EFA vtable", "Create vtable"),
      callback: () => this.runWithEditor((ed) => this.insertTable(ed))
    });
    this.addCommand({
      id: "vt-convert",
      name: t("\u8F6C\u6362\u4E3A vtable", "Convert to vtable"),
      callback: () => this.runWithEditor((ed) => this.convertAtCursor(ed))
    });
    this.addCommand({
      id: "vt-to-markdown",
      name: t("\u8F6C\u6362\u4E3A markdown \u8868\u683C", "Convert to Markdown table"),
      callback: () => this.runWithEditor((ed) => this.vtableToMarkdown(ed))
    });
    this.addCommand({
      id: "vt-to-html",
      name: t("\u8F6C\u6362\u4E3A HTML \u8868\u683C", "Convert to HTML table"),
      callback: () => this.runWithEditor((ed) => this.vtableToHtml(ed))
    });
    this.addCommand({
      id: "vt-to-chart",
      name: t("\u8F6C\u6362\u4E3A\u56FE\u8868", "Convert to chart"),
      callback: () => this.runWithEditor((ed) => this.vtableToChart(ed))
    });
    this.addCommand({
      id: "vt-select-above",
      name: t("\u9009\u4E2D\u4E0A\u65B9 vtable \u8868\u683C", "Select vtable above"),
      callback: () => this.runWithEditor((ed) => this.selectVtableAbove(ed))
    });
    this.registerCellNavCommands();
    this.registerModeCommands();
    this.registerRcLayoutCommands();
    this.registerHeaderBgCommand();
    this.registerSelectionFormatCommands();
    this.registerArrowIntoTable();
    this.addRibbonIcon("table-2", "\u8F6C\u6362\u4E3A vtable", () => {
      this.runWithEditor((ed) => this.convertAtCursor(ed));
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, ed) => {
        menu.addItem(
          (item) => item.setTitle("\u521B\u5EFA vtable").setIcon("table").onClick(() => this.insertTable(ed))
        );
      })
    );
  }
  onunload() {
    flushAllTableControllers();
    this.toolbar?.destroy();
  }
  registerCellNavCommands() {
    const dirs = [
      ["vt-cell-up", t("\u4E0A\u79FB\u5355\u5143\u683C", "Move cell up"), -1, 0],
      ["vt-cell-down", t("\u4E0B\u79FB\u5355\u5143\u683C", "Move cell down"), 1, 0],
      ["vt-cell-left", t("\u5DE6\u79FB\u5355\u5143\u683C", "Move cell left"), 0, -1],
      ["vt-cell-right", t("\u53F3\u79FB\u5355\u5143\u683C", "Move cell right"), 0, 1]
    ];
    for (const [id, name, dr, dc] of dirs) {
      this.addCommand({
        id,
        name,
        callback: () => {
          const ctrl = getActiveTableController();
          if (!ctrl) {
            new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
            return;
          }
          ctrl.moveCell(dr, dc);
        }
      });
    }
  }
  registerModeCommands() {
    const modes = [
      ["vt-mode-ol", t("OL \u6362\u884C\u6A21\u5F0F", "OL wrap mode"), "OL"],
      ["vt-mode-hs", t("HS \u6A2A\u5411\u62C9\u957F\u6A21\u5F0F", "HS stretch mode"), "HS"],
      ["vt-mode-rc", t("RC \u81EA\u7531\u62D6\u62FD\u6A21\u5F0F", "RC free drag mode"), "RC"]
    ];
    for (const [id, name, mode] of modes) {
      this.addCommand({
        id,
        name,
        callback: () => {
          const ctrl = getActiveTableController();
          if (!ctrl) {
            new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
            return;
          }
          ctrl.setMode(mode);
        }
      });
    }
  }
  /** RC 模式尺寸均分命令（任务11） */
  registerRcLayoutCommands() {
    const defs = [
      [
        "vt-rc-even-cols",
        t("\u5E73\u5747\u5206\u5E03\u5217\u5BBD\uFF08RC\uFF09", "Distribute columns evenly (RC)"),
        t("RC \u6A21\u5F0F\u4E0B\u628A\u6240\u6709\u5217\u5BBD\u8BBE\u4E3A\u76F8\u540C\u503C\uFF08\u603B\u5BBD\u4E0D\u53D8\uFF09", "Set all column widths equal in RC mode (total width unchanged)"),
        "distributeCols"
      ],
      [
        "vt-rc-even-rows",
        t("\u5E73\u5747\u5206\u5E03\u884C\u9AD8\uFF08RC\uFF09", "Distribute rows evenly (RC)"),
        t("RC \u6A21\u5F0F\u4E0B\u628A\u6240\u6709\u884C\u9AD8\u8BBE\u4E3A\u76F8\u540C\u503C\uFF08\u603B\u9AD8\u4E0D\u53D8\uFF09", "Set all row heights equal in RC mode (total height unchanged)"),
        "distributeRows"
      ]
    ];
    for (const [id, name, , method] of defs) {
      this.addCommand({
        id,
        name,
        callback: () => {
          const ctrl = getActiveTableController();
          if (!ctrl) {
            new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
            return;
          }
          if (!ctrl[method]()) {
            new import_obsidian7.Notice(t("\u8BF7\u5148\u5207\u6362\u5230 RC \u6A21\u5F0F", "Switch to RC mode first"));
          }
        }
      });
    }
  }
  /** 命令：删除表格样式（只删不加：线风格+隔行+表头底色一次全取消）+
   *  命令：添加/删除表头底色（单表格级开关，覆盖全局 headerStyle；全局未启用时报错） */
  registerHeaderBgCommand() {
    this.addCommand({
      id: "vt-remove-style",
      name: t("\u5220\u9664\u8868\u683C\u6837\u5F0F", "Remove table styles"),
      callback: () => {
        const ctrl = getActiveTableController();
        if (!ctrl) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first"));
          return;
        }
        const removed = ctrl.toggleStyleAll();
        new import_obsidian7.Notice(removed ? t("\u5DF2\u53D6\u6D88\u672C\u8868\u5168\u90E8\u6837\u5F0F", "All styles removed for this table") : t("\u672C\u8868\u6CA1\u6709\u53EF\u5220\u9664\u7684\u6837\u5F0F", "No styles to remove on this table"));
      }
    });
    this.addCommand({
      id: "vt-toggle-header-bg",
      name: t("\u6DFB\u52A0\u8868\u5934\u5E95\u8272", "Add header background"),
      callback: () => {
        const ctrl = getActiveTableController();
        if (!ctrl) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first"));
          return;
        }
        if (this.settings.headerStyle === "none") {
          new import_obsidian7.Notice(t("\u672A\u542F\u7528\u8868\u5934\u5E95\u8272\uFF1A\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u5C06\u300C\u8868\u5934\u5E95\u8272\u300D\u8BBE\u4E3A\u4E3B\u9898\u8272\u6216\u81EA\u5B9A\u4E49\u8272", "Header background is off: set it to Theme color or Custom color in settings first"));
          return;
        }
        const added = ctrl.addHeaderBg();
        new import_obsidian7.Notice(added ? t("\u5DF2\u6DFB\u52A0\u8868\u5934\u5E95\u8272", "Header background added") : t("\u672C\u8868\u5DF2\u6709\u8868\u5934\u5E95\u8272", "Header background already on"));
      }
    });
    this.addCommand({
      id: "vt-style-call",
      name: t("\u8868\u683C\u6837\u5F0F\u8C03\u7528", "Table style call"),
      callback: () => {
        const ctrl = getActiveTableController();
        if (!ctrl) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
          return;
        }
        void ctrl.styleCall((options) => new Promise((resolve) => {
          const menu = new import_obsidian7.Menu();
          for (const o of options) {
            menu.addItem((i) => {
              i.setTitle(o.checked ? `\u2713 ${o.name}` : o.name);
              i.onClick(() => resolve(o.value));
            });
          }
          menu.onHide(() => resolve(null));
          const td = document.activeElement;
          const rect = td?.matches?.("td") ? td.getBoundingClientRect() : null;
          menu.showAtPosition(rect ? { x: rect.left + rect.width / 2, y: rect.bottom + 4 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
        }));
      }
    });
    this.addCommand({
      id: "vt-toggle-zebra",
      name: t("\u9694\u884C\u53D8\u8272\u6837\u5F0F", "Zebra stripe style"),
      callback: () => {
        const ctrl = getActiveTableController();
        if (!ctrl) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
          return;
        }
        const on = ctrl.toggleZebra();
        new import_obsidian7.Notice(on ? t("\u5DF2\u5E94\u7528\u9694\u884C\u53D8\u8272", "Zebra stripes applied") : t("\u5DF2\u53D6\u6D88\u9694\u884C\u53D8\u8272", "Zebra stripes removed"));
      }
    });
    this.addCommand({
      id: "vt-diag-toggle",
      name: t("\u659C\u5206\u5355\u5143\u683C\uFF08\u5BF9\u89D2\u7EBF\uFF0C\u5206\u4E24\u4E2A\u8F93\u5165\u533A\uFF09", "Diagonal split cell (two input areas)"),
      callback: () => {
        const ctrl = getActiveTableController();
        if (!ctrl) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
          return;
        }
        ctrl.toggleDiag();
      }
    });
  }
  registerSelectionFormatCommands() {
    const aligns = [
      ["vt-align-left", t("\u9009\u4E2D\u5355\u5143\u683C\u5C45\u5DE6", "Align cells left"), "l"],
      ["vt-align-center", t("\u9009\u4E2D\u5355\u5143\u683C\u5C45\u4E2D", "Align cells center"), "c"],
      ["vt-align-right", t("\u9009\u4E2D\u5355\u5143\u683C\u5C45\u53F3", "Align cells right"), "r"]
    ];
    const vAligns = [
      ["vt-align-top", t("\u9009\u4E2D\u5355\u5143\u683C\u9876\u5BF9\u9F50", "Align cells top"), "t"],
      ["vt-align-middle", t("\u9009\u4E2D\u5355\u5143\u683C\u5782\u76F4\u5C45\u4E2D", "Align cells middle"), "m"],
      ["vt-align-bottom", t("\u9009\u4E2D\u5355\u5143\u683C\u5E95\u5BF9\u9F50", "Align cells bottom"), "b"]
    ];
    for (const [id, name, mode] of [...aligns, ...vAligns]) {
      this.addCommand({
        id,
        name,
        callback: () => {
          const ctrl = getActiveTableController();
          if (!ctrl) {
            new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
            return;
          }
          if (mode === "t" || mode === "m" || mode === "b")
            ctrl.alignVSel(mode);
          else
            ctrl.alignSel(mode);
        }
      });
    }
    this.addCommand({
      id: "vt-cell-color",
      name: t("\u9009\u4E2D\u5355\u5143\u683C\u8BBE\u7F6E\u5E95\u8272", "Set cell background"),
      callback: () => {
        const ctrl = getActiveTableController();
        if (!ctrl) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
          return;
        }
        ctrl.pickColor();
      }
    });
    this.addCommand({
      id: "vt-undo",
      name: t("\u64A4\u9500\u4E0A\u4E00\u6B21\u683C\u5185\u7F16\u8F91", "Undo last in-cell edit"),
      callback: () => {
        const td = activeWysiwygTd();
        if (!td || !execCellCommand(td)) {
          new import_obsidian7.Notice(t("\u8BF7\u5148\u70B9\u51FB vtable \u8868\u683C\u4E2D\u7684\u4EFB\u610F\u5355\u5143\u683C\u8FDB\u5165\u7F16\u8F91\u72B6\u6001", "Click any cell in a vtable table first to enter edit mode"));
        }
      }
    });
  }
  insertTable(ed) {
    const dc = Math.max(8, Math.round(this.settings.defaultColWidth || 120));
    const dr = Math.max(12, Math.round(this.settings.defaultRowHeight || 28));
    const source = serialize({
      mode: "OL",
      rows: blankGrid(2, 2),
      colWidths: [dc, dc],
      rowHeights: [dr, dr]
    });
    const block = "```" + LANG + "\n" + source + "\n```";
    const cur = ed.getCursor();
    const end = { line: cur.line, ch: ed.getLine(cur.line).length };
    ed.replaceRange("\n" + block + "\n", end);
    const view = this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    const currentMode = view?.currentMode;
    if (currentMode?.sourceMode) {
      ed.setCursor({ line: cur.line + 2, ch: 0 });
    } else {
      requestInitialFocus(0, 0, source);
    }
  }
  /** 同步当前端生效的工具栏样式（浮窗 / 底部工具栏 / 关闭） */
  syncToolbarStyle() {
    if (!this.toolbar)
      return;
    const mode = resolveEffectiveToolbarMode({
      isDesktop: import_obsidian7.Platform.isDesktop,
      enableDesktopToolbar: this.settings.enableDesktopToolbar,
      desktopToolbarStyle: this.settings.desktopToolbarStyle,
      enableMobileToolbar: this.settings.enableMobileToolbar,
      mobileToolbarStyle: this.settings.mobileToolbarStyle
    });
    if (mode === "off") {
      this.toolbar.hide();
      return;
    }
    this.toolbar.setBottomBar(mode === "bottom");
  }
  /** 任务6：右侧菜单（右边栏）打开时隐藏浮窗/底浮条，关闭后恢复 */
  syncRightSidebarToolbar() {
    if (!this.toolbar)
      return;
    let open = false;
    const right = document.querySelector(".workspace-split.mod-right-split, .workspace-right");
    if (right) {
      open = !right.hasClass("is-collapsed") && right.getBoundingClientRect().width > 1;
      if (open && right.querySelectorAll(".workspace-leaf").length === 0)
        open = false;
    }
    document.body.classList.toggle("vt-right-sidebar-open", this.settings.hideToolbarWhenRightMenuOpen && open);
    if (this.settings.hideToolbarWhenRightMenuOpen && open)
      this.toolbar.hide();
  }
  /** 获取当前活动编辑器（常驻命令用：拿不到时提示而非隐藏命令） */
  activeEditor() {
    return this.app.workspace.activeEditor?.editor ?? this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView)?.editor ?? null;
  }
  /** 常驻命令统一入口：确保有活动编辑器再执行 */
  runWithEditor(fn) {
    const ed = this.activeEditor();
    if (!ed) {
      new import_obsidian7.Notice(t("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u7F16\u8F91\u5668", "No active editor"));
      return;
    }
    fn(ed);
  }
  /** 从表格跳出：把编辑器光标放到代码块上方/下方的文本行（供方向键跳出表格使用） */
  exitTableToEditor(el, ctx, direction) {
    const info = ctx.getSectionInfo(el);
    if (!info)
      return;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    if (!view)
      return;
    const editor = view.editor;
    if (direction < 0) {
      if (info.lineStart <= 0)
        return;
      const line = info.lineStart - 1;
      editor.focus();
      editor.setCursor({ line, ch: editor.getLine(line).length });
    } else {
      if (info.lineEnd >= editor.lineCount() - 1)
        return;
      editor.focus();
      editor.setCursor({ line: info.lineEnd + 1, ch: 0 });
    }
  }
  /** 方向键入表（跳出表格的逆操作）：光标在 vtable 代码块上一行按 ↓ 进首格、下一行按 ↑ 进末格，
   *  不再进入源码视图。关键点：Obsidian 内置 keymap（cursorDown 等）注册在前会先吞键，
   *  必须用 Prec.highest(keymap.of(...)) 把绑定排到全部 keymap 之前；require 失败时降级
   *  document 捕获（原生 addEventListener 显式 capture，registerDomEvent 的 options 转发不可靠） */
  registerArrowIntoTable() {
    const tryEnter = (key, view) => {
      try {
        const contentDOM = view?.contentDOM;
        const ae = document.activeElement;
        if (contentDOM && ae !== contentDOM && !contentDOM.contains(ae))
          return false;
        if (ae && ae.closest?.(".vtable-container"))
          return false;
        const doc = view.state.doc;
        const sel = view.state.selection.main;
        if (!sel.empty)
          return false;
        const line = doc.lineAt(sel.head);
        let target = null;
        let fenceLine = -1;
        if (key === "ArrowDown") {
          if (line.number >= doc.lines)
            return false;
          const next = doc.line(line.number + 1);
          if (next.text.startsWith("```vtable")) {
            target = "first";
            fenceLine = next.number;
          }
        } else {
          if (line.number <= 1)
            return false;
          const prev = doc.line(line.number - 1);
          if (prev.text.startsWith("```")) {
            for (let n = prev.number - 1; n >= Math.max(1, prev.number - 200); n--) {
              const t2 = doc.line(n).text;
              if (t2.startsWith("```")) {
                if (t2.startsWith("```vtable")) {
                  target = "last";
                  fenceLine = n;
                }
                break;
              }
            }
          }
        }
        if (!target)
          return false;
        const el = this.locateTableEl(key, view, doc, fenceLine);
        if (!el) {
          new import_obsidian7.Notice(t("Vtable\uFF1A\u65B9\u5411\u952E\u5DF2\u547D\u4E2D\u8868\u683C\uFF0C\u4F46\u672A\u5B9A\u4F4D\u5230\u6E32\u67D3\u5BB9\u5668\uFF08\u8BF7\u628A\u6B64\u63D0\u793A\u53CD\u9988\u7ED9\u5F00\u53D1\u8005\uFF09", "Vtable: arrow key matched a table but its container was not found (please report this to the developer)"));
          return false;
        }
        if (target === "first") {
          const first = el.querySelector("table.vt td");
          if (!first)
            return false;
          first.focus();
        } else {
          let lastRowTds = [];
          let lastR = -1;
          el.querySelectorAll("table.vt td[data-vt-r]").forEach((td) => {
            const r = parseInt(td.dataset.vtR ?? "-1", 10);
            if (r > lastR) {
              lastR = r;
              lastRowTds = [td];
            } else if (r === lastR) {
              lastRowTds.push(td);
            }
          });
          const cell2 = lastRowTds[0] ?? el.querySelector("table.vt td");
          if (!cell2)
            return false;
          cell2.focus();
        }
        return true;
      } catch {
        return false;
      }
    };
    let registered = false;
    try {
      const cmView = compatRequire("@codemirror/view");
      const cmState = compatRequire("@codemirror/state");
      const keymap = cmView?.keymap;
      const Prec = cmState?.Prec;
      if (keymap?.of && Prec?.highest) {
        this.registerEditorExtension(Prec.highest(keymap.of([
          { key: "ArrowDown", run: (view) => tryEnter("ArrowDown", view) },
          { key: "ArrowUp", run: (view) => tryEnter("ArrowUp", view) }
        ])));
        registered = true;
      }
    } catch {
    }
    if (!registered) {
      const onKey = (e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp")
          return;
        if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing)
          return;
        const view = this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
        if (!view)
          return;
        const cm = view.editor.cm;
        if (!cm?.state || typeof cm.hasFocus !== "function" || !cm.hasFocus)
          return;
        if (tryEnter(e.key, cm)) {
          e.preventDefault();
          e.stopPropagation();
        }
      };
      document.addEventListener("keydown", onKey, { capture: true });
      this.register(() => document.removeEventListener("keydown", onKey));
    }
  }
  /** 定位光标行紧邻的 vtable 渲染容器：路径1 光标行 cm-line 兄弟扫描 → 路径2 domAtPos 近邻 → 路径3 posAtDOM 反查 */
  locateTableEl(key, view, doc, fenceLine) {
    try {
      const at = view.domAtPos(view.state.selection.main.head);
      let node = at.node;
      if (node && node.nodeType !== 1)
        node = node.parentElement;
      const lineEl = node?.closest(".cm-line") ?? null;
      if (lineEl) {
        let sib = lineEl;
        for (let i = 0; i < 3 && sib; i++) {
          sib = key === "ArrowDown" ? sib.nextElementSibling : sib.previousElementSibling;
          if (!sib)
            break;
          const embed = sib.classList.contains("cm-embed-block") ? sib : sib.querySelector(".cm-embed-block");
          const vt = embed?.querySelector(".vtable-container");
          if (vt)
            return vt;
        }
      }
    } catch {
    }
    try {
      const at = view.domAtPos(doc.line(fenceLine).from);
      const host = at.node;
      if (host && host.nodeType === 1) {
        const kids = Array.from(host.children);
        for (let i = Math.max(0, at.offset - 2); i <= Math.min(kids.length - 1, at.offset + 2); i++) {
          const embed = kids[i]?.closest(".cm-embed-block") ?? null;
          const vt = embed?.querySelector(".vtable-container");
          if (vt)
            return vt;
        }
      }
    } catch {
    }
    try {
      const fenceFrom = doc.line(fenceLine).from;
      const containers = document.querySelectorAll(".vtable-container");
      let fallback = null;
      for (const c of Array.from(containers)) {
        if (!c.isConnected)
          continue;
        try {
          const p = view.posAtDOM(c, 0);
          if (doc.lineAt(p).from === fenceFrom)
            return c;
          if (doc.lineAt(p).number === fenceLine + 1)
            fallback = c;
        } catch {
        }
      }
      if (fallback)
        return fallback;
    } catch {
    }
    return null;
  }
  /** 删除光标上方紧邻的 vtable 代码块（光标需位于表格下方第一个空行） */
  deleteCurrentVtable(ed) {
    const hint = () => new import_obsidian7.Notice(t("\u8BF7\u5C06\u5149\u6807\u653E\u5728\u8981\u5220\u9664\u7684 vtable \u8868\u683C\u4E0B\u65B9\u7D27\u90BB\u7684\u7A7A\u884C\u4E0A\u518D\u6267\u884C\u5220\u9664", "Put the cursor on the empty line right below the vtable block to delete it"));
    const cursor = ed.getCursor();
    const currentLine = cursor.line;
    if (ed.getLine(currentLine).trim() !== "") {
      hint();
      return;
    }
    if (currentLine === 0) {
      hint();
      return;
    }
    const prevLine = currentLine - 1;
    if (ed.getLine(prevLine).trim() !== "```") {
      hint();
      return;
    }
    let startLine = -1;
    const endLine = prevLine;
    for (let i = prevLine - 1; i >= 0; i--) {
      const lineText = ed.getLine(i);
      if (lineText.trim() === "```vtable") {
        startLine = i;
        break;
      }
      if (lineText.trim() === "```" && i !== prevLine)
        break;
    }
    if (startLine === -1) {
      new import_obsidian7.Notice(t("\u4E0A\u65B9\u672A\u627E\u5230 vtable \u4EE3\u7801\u5757", "No vtable code block found above"));
      return;
    }
    ed.replaceRange("", { line: startLine, ch: 0 }, { line: endLine, ch: ed.getLine(endLine).length });
    if (ed.getLine(startLine) === "") {
      ed.replaceRange("", { line: startLine, ch: 0 }, { line: startLine + 1, ch: 0 });
    }
  }
  /** 把光标所在的 markdown 表格或 HTML 表格转换为 vtable 代码块（二者共用同一入口） */
  convertAtCursor(ed) {
    const mdRange = findMdTable(ed);
    if (mdRange) {
      const md = ed.getRange(mdRange.from, mdRange.to);
      const block = "```" + LANG + "\n" + mdTableToSource(
        md,
        Math.max(8, Math.round(this.settings.defaultColWidth || 120)),
        Math.max(12, Math.round(this.settings.defaultRowHeight || 28))
      ) + "\n```";
      ed.replaceRange(block, mdRange.from, mdRange.to);
      return;
    }
    const htmlRange = findHtmlTable(ed);
    if (htmlRange) {
      const html = ed.getRange(htmlRange.from, htmlRange.to);
      const block = "```" + LANG + "\n" + htmlTableToSource(html) + "\n```";
      ed.replaceRange(block, htmlRange.from, htmlRange.to);
    }
  }
  /** 把光标所在的 vtable 代码块转换回 markdown 表格 */
  vtableToMarkdown(ed) {
    const range = findVtableBlock(ed);
    if (!range)
      return;
    const source = ed.getRange(range.contentFrom, range.contentTo);
    const data = parseSource(source);
    const grid = data.rows;
    const md = gridToMdTable(grid, { htmlTags: this.settings.mdHtmlTags });
    ed.replaceRange(md, range.blockFrom, range.blockTo);
  }
  /** 依据表格数据与设置生成 HTML 导出的完整样式（任务3：所有生效样式固化） */
  htmlExportStyle(data, host) {
    const s = this.settings;
    const line = data.style === "off" ? null : data.style ?? (s.tblStyleEnabled && s.tblStyle !== "none" ? s.tblStyle : null);
    let headerBg = null;
    if (s.headerStyle !== "none" && !data.noHeaderBg) {
      headerBg = s.headerStyle === "theme" ? (host ? resolveThemeAccent(host) : null) ?? "#4a90d9" : s.headerColor;
    }
    let zebraBg = null;
    if (data.zebra !== false && (data.zebra === true || s.zebraEnabled)) {
      zebraBg = s.zebraStyle === "theme" ? (host ? resolveThemeAccent(host) : null) ?? "#e8f0fe" : s.zebraStyle === "custom" ? s.zebraColor : "#e8f0fe";
    }
    return {
      mode: data.mode,
      colWidths: data.colWidths,
      rowHeights: data.rowHeights,
      radius: s.tableRadius,
      headerBg,
      headerFg: headerBg ? contrastTextColor(headerBg) : void 0,
      lineStyle: line,
      zebraBg
    };
  }
  /** 把光标所在的 vtable 代码块转换回 HTML 表格 */
  vtableToHtml(ed) {
    const range = findVtableBlock(ed);
    if (!range)
      return;
    const source = ed.getRange(range.contentFrom, range.contentTo);
    const data = parseSource(source);
    const host = document.querySelector(".workspace-leaf.mod-active .cm-editor, .cm-editor");
    const html = gridToHtmlTable(data.rows, this.htmlExportStyle(data, host));
    ed.replaceRange(html, range.blockFrom, range.blockTo);
  }
  /** 转换为图表：自动检测类型 */
  vtableToChart(ed) {
    const range = findVtableBlock(ed);
    if (!range) {
      new import_obsidian7.Notice(t("\u672A\u627E\u5230\u53EF\u8F6C\u6362\u7684\u56FE\u8868 vtable \u6A21\u677F", "No chart template found"));
      return;
    }
    const source = ed.getRange(range.contentFrom, range.contentTo);
    const grid = parseSource(source).rows;
    if (!detectChartType(grid)) {
      new import_obsidian7.Notice(t("\u4E0D\u662F\u6709\u6548\u7684\u56FE\u8868\u6A21\u677F\uFF08\u8868\u5934\u5E94\u4E3A vbarchart / vpie / vline\uFF09", "Not a valid chart template (header must be vbarchart / vpie / vline)"));
      return;
    }
    const output = gridToChart(grid);
    if (!output) {
      new import_obsidian7.Notice(t("\u8868\u683C\u5F62\u5F0F\u4E0D\u89C4\u8303\uFF1A\u6570\u636E\u884C\u7F3A\u5931\u6216\u683C\u5F0F\u6709\u8BEF", "Malformed table: data rows missing or invalid"));
      return;
    }
    const insertLine = range.blockTo.line;
    ed.replaceRange("\n" + output + "\n", { line: insertLine + 1, ch: 0 });
  }
  /** 选中光标上方最近的 vtable 代码块 */
  selectVtableAbove(ed) {
    const block = findVtableBlockAbove(ed);
    if (!block) {
      new import_obsidian7.Notice(t("\u4E0A\u65B9\u672A\u627E\u5230 vtable \u8868\u683C", "No vtable table found above"));
      return;
    }
    ed.setSelection(block.blockFrom, block.blockTo);
    ed.scrollIntoView(block.blockFrom, true);
  }
  /** 将新的表格源文本写回代码块内部（围栏之间的行） */
  writeBack(el, ctx, newSource) {
    const sourcePath = ctx.sourcePath;
    let view = this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    const switched = !!(view && view.file?.path !== sourcePath);
    if (!view || switched) {
      const owner = this.app.workspace.getLeavesOfType("markdown").find((leaf) => leaf.view.file?.path === sourcePath);
      if (!owner) {
        new import_obsidian7.Notice(t("\u8868\u683C\u6240\u5728\u7B14\u8BB0\u5F53\u524D\u672A\u6253\u5F00\uFF0C\u672C\u6B21\u66F4\u6539\u672A\u5199\u5165", "Vtable: the note containing this table is not open; this change was not saved"));
        return;
      }
      view = owner.view;
    }
    const editor = view.editor;
    let info = ctx.getSectionInfo(el);
    if (info)
      this.sectionInfoCache.set(el, { lineStart: info.lineStart, lineEnd: info.lineEnd });
    else
      info = this.sectionInfoCache.get(el) ?? null;
    if (!info)
      info = this.locateBlockByDom(el, view);
    if (info && switched) {
      const fenceOpen = editor.getLine(info.lineStart).startsWith("```");
      const fenceClose = editor.getLine(info.lineEnd).startsWith("```");
      const headSame = editor.getLine(info.lineStart + 1).slice(0, 16) === newSource.slice(0, 16);
      if (!fenceOpen || !fenceClose || !headSame) {
        new import_obsidian7.Notice(t("\u8868\u683C\u6240\u5728\u7B14\u8BB0\u5185\u5BB9\u5DF2\u53D8\u5316\uFF0C\u672C\u6B21\u66F4\u6539\u672A\u5199\u5165", "Vtable: the note containing this table has changed; this change was not saved"));
        return;
      }
    }
    if (!info) {
      new import_obsidian7.Notice(t("\u65E0\u6CD5\u5B9A\u4F4D\u8868\u683C\u5728\u6587\u6863\u4E2D\u7684\u4F4D\u7F6E\uFF0C\u672C\u6B21\u66F4\u6539\u6682\u672A\u5199\u5165\u6587\u4EF6", "Vtable: table position in the document not found; this change was not written to file"));
      return;
    }
    const scroller = el.closest(".cm-scroller");
    const before = scroller ? { top: scroller.scrollTop, height: scroller.scrollHeight } : null;
    const from = { line: info.lineStart + 1, ch: 0 };
    const to = { line: info.lineEnd, ch: 0 };
    noteScrollAnchor(el);
    editor.replaceRange(newSource + "\n", from, to);
    cancelPendingEditorReveal(editor);
    if (scroller && before) {
      const check = () => {
        if (!scroller.isConnected)
          return;
        if (Math.abs(scroller.scrollTop - before.top) > 120 && Math.abs(scroller.scrollHeight - before.height) < 120) {
          scroller.scrollTop = before.top;
        }
      };
      window.requestAnimationFrame(() => window.requestAnimationFrame(check));
      window.setTimeout(check, 300);
    }
  }
  /** 任务7：live preview 下 getSectionInfo 为 null 时，用 CM6 从渲染容器反查代码块行号范围 */
  locateBlockByDom(el, view) {
    const cm = view.editor.cm;
    if (!cm || typeof cm.posAtDOM !== "function")
      return null;
    try {
      const doc = cm.state.doc;
      const pos = cm.posAtDOM(el, 0);
      const cur = doc.lineAt(pos).number;
      const isFence = (n) => doc.line(n).text.startsWith("```");
      let start = -1;
      for (let n = cur; n >= Math.max(1, cur - 200); n--) {
        if (isFence(n)) {
          start = n;
          break;
        }
      }
      if (start < 0)
        return null;
      let end = -1;
      for (let n = cur + 1; n <= Math.min(doc.lines, cur + 5e3); n++) {
        if (isFence(n)) {
          end = n;
          break;
        }
      }
      if (end < 0)
        return null;
      return { lineStart: start - 1, lineEnd: end - 1 };
    } catch {
      return null;
    }
  }
  /** 把整个 vtable 代码块（含围栏）替换为 markdown 表格 */
  convertBlockToMarkdown(el, ctx, grid) {
    const info = ctx.getSectionInfo(el);
    if (!info)
      return;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    if (!view)
      return;
    const editor = view.editor;
    const from = { line: info.lineStart, ch: 0 };
    const to = { line: info.lineEnd, ch: editor.getLine(info.lineEnd).length };
    editor.replaceRange(gridToMdTable(grid, { htmlTags: this.settings.mdHtmlTags }), from, to);
  }
  /** 把整个 vtable 代码块（含围栏）替换为 HTML 表格 */
  convertBlockToHtml(el, ctx, grid) {
    const info = ctx.getSectionInfo(el);
    if (!info)
      return;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian7.MarkdownView);
    if (!view)
      return;
    const editor = view.editor;
    const source = editor.getRange({ line: info.lineStart + 1, ch: 0 }, { line: info.lineEnd, ch: 0 });
    const data = parseSource(source);
    const from = { line: info.lineStart, ch: 0 };
    const to = { line: info.lineEnd, ch: editor.getLine(info.lineEnd).length };
    editor.replaceRange(gridToHtmlTable(grid, this.htmlExportStyle(data, el)), from, to);
  }
  /** 通过 Obsidian API 解析 ![[linkText]] 为可用的图片 URL */
  resolveImage(linkText, sourcePath) {
    const file = this.app.metadataCache.getFirstLinkpathDest(linkText, sourcePath);
    if (!file)
      return null;
    return this.app.vault.getResourcePath(file);
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
};
var VtSettingTab = class extends import_obsidian7.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    /** 右键菜单文本框未保存缓冲：update() 重跑 render 回调时保住用户未点保存的输入 */
    this.menuTaBuf = null;
    this.plugin = plugin;
  }
  /** 声明式设置（1.13 官方契约）：简单项 name/desc 在外层、控件嵌套在 control 字段
   *  （key 直绑 plugin.settings，框架经 get/setControlValue 读写并自动保存）；
   *  特殊 UI（图表按钮/折叠样式区/菜单自定义）走 render 回调自理（render 不带 type 字段，
   *  文档链接走 desc 片段——官方链接标准形态）。详见官方迁移指南 Path A */
  /** 使用文档行（2026-11-14 TA：居中，开头结尾同款） */
  docRowDefs() {
    return {
      name: t("\u4F7F\u7528\u6587\u6863", "Documentation"),
      render: (s) => {
        s.settingEl.empty();
        s.settingEl.addClass("vt-doc-row");
        const box = s.settingEl.createDiv({ cls: "vt-doc-box" });
        box.appendChild(makeDocLinksFrag());
      }
    };
  }
  getSettingDefinitions() {
    const defs = [];
    defs.push(this.docRowDefs());
    defs.push({
      name: t("\u754C\u9762\u8BED\u8A00", "UI language"),
      desc: t("\u8BBE\u7F6E\u9762\u677F\u3001\u6D6E\u7A97\u6309\u94AE\u4E0E\u53F3\u952E\u83DC\u5355\u6587\u672C\u7684\u8BED\u8A00\u3002\u672A\u4E3B\u52A8\u9009\u62E9\u8FC7\u65F6\u8DDF\u968F Obsidian \u7CFB\u7EDF\u8BED\u8A00\uFF0C\u9009\u62E9\u540E\u56FA\u5B9A\u3002", "Language of the settings panel, toolbar buttons and context menus. Follows the Obsidian system language until you pick one explicitly."),
      control: {
        type: "dropdown",
        key: "uiLang",
        options: { zh: "\u4E2D\u6587", en: "English" }
      }
    });
    defs.push({
      name: t("\u6D6E\u7A97\u6309\u94AE\u8BF4\u660E", "Floating toolbar legend"),
      desc: makeLegendFrag(),
      visible: () => this.plugin.settings.uiLang === "en"
    });
    defs.push({
      name: t("\u4F53\u9A8C\u81EA\u5B9A\u4E49", "Experience customization"),
      render: (s) => {
        s.settingEl.empty();
        s.settingEl.addClass("vt-style-section-host");
        this.buildExperienceSection(s.settingEl);
      }
    });
    defs.push({
      name: t("\u8868\u683C\u6837\u5F0F", "Table style"),
      render: (s) => {
        s.settingEl.empty();
        s.settingEl.addClass("vt-style-section-host");
        this.buildStyleSection(s.settingEl);
      }
    });
    defs.push(this.docRowDefs());
    defs.push({
      name: t("\u6350\u8D60", "Donation"),
      render: (s) => {
        s.settingEl.empty();
        s.settingEl.addClass("vt-donation-row");
        const btn = s.settingEl.createEl("button", { text: "\u2615\uFE0F wechat \u5FAE\u4FE1" });
        btn.addEventListener("click", () => new VtDonationModal(this.app).open());
      }
    });
    return defs;
  }
  /** 体验自定义板块（2026-11-14 TA）：图表模板 + 浮窗/模式/把手类开关，details 默认折叠 */
  buildExperienceSection(host) {
    host.empty();
    const section = host.createEl("details", { cls: "vt-style-section" });
    section.createEl("summary", { text: t("\u4F53\u9A8C\u81EA\u5B9A\u4E49", "Experience customization") });
    new import_obsidian7.Setting(section).setName(t("\u56FE\u8868\u6A21\u677F", "Chart templates")).setDesc(t("\u628A\u5BF9\u5E94\u8BED\u8A00\u7684\u56FE\u8868\u6A21\u677F\uFF08\u67F1\u72B6\u56FE/\u997C\u56FE/\u6298\u7EBF\u56FE\uFF09\u6DFB\u52A0\u5230\u6A21\u677F\u6587\u4EF6\u5939\uFF0C\u5199\u5165\u68C0\u6D4B\u5230\u7684\u6A21\u677F\u76EE\u5F55\u3002", "Add the chart templates (bar/pie/line) in the chosen language to the detected templates folder.")).addButton((b) => b.setButtonText("+\u4E2D\u6587\u56FE\u8868\u6A21\u677F").onClick(() => {
      this.plugin.addChartTemplates("zh").catch(() => new import_obsidian7.Notice(t("\u56FE\u8868\u6A21\u677F\u6DFB\u52A0\u5931\u8D25", "Failed to add chart templates")));
    })).addButton((b) => b.setButtonText("+\u82F1\u6587\u56FE\u8868\u6A21\u677F").onClick(() => {
      this.plugin.addChartTemplates("en").catch(() => new import_obsidian7.Notice(t("\u56FE\u8868\u6A21\u677F\u6DFB\u52A0\u5931\u8D25", "Failed to add chart templates")));
    }));
    const addToggle = (name, nameEn, desc, descEn, key) => {
      new import_obsidian7.Setting(section).setName(t(name, nameEn)).setDesc(t(desc, descEn)).addToggle((tg) => tg.setValue(this.plugin.settings[key] ?? false).onChange(async (value) => {
        this.plugin.settings[key] = value;
        await this.plugin.saveSettings();
        if (key === "hideToolbarWhenRightMenuOpen")
          this.plugin.syncRightSidebarToolbar();
        if (key === "noColorFontWrapper") {
          this.plugin.toolbar.setNoWrapper(value);
          refreshAllTableAppearance();
        }
      }));
    };
    const addToolbarRow = (name, nameEn, desc, descEn, enableKey, styleKey) => {
      let ddEl = null;
      const updateDdState = (enabled) => {
        if (!ddEl)
          return;
        ddEl.disabled = !enabled;
        ddEl.classList.toggle("vt-select-disabled", !enabled);
      };
      new import_obsidian7.Setting(section).setName(t(name, nameEn)).setDesc(t(desc, descEn)).addDropdown((dd) => {
        ddEl = dd.selectEl;
        dd.addOption("floating", t("\u6D6E\u7A97\u5DE5\u5177\u680F", "Floating toolbar")).addOption("bottom", t("\u5E95\u90E8\u5DE5\u5177\u680F", "Bottom toolbar")).setValue(this.plugin.settings[styleKey] ?? "floating").onChange(async (val) => {
          this.plugin.settings[styleKey] = val === "bottom" ? "bottom" : "floating";
          await this.plugin.saveSettings();
          this.plugin.syncToolbarStyle();
        });
        updateDdState(!!this.plugin.settings[enableKey]);
      }).addToggle((tg) => tg.setValue(!!this.plugin.settings[enableKey]).onChange(async (value) => {
        this.plugin.settings[enableKey] = value;
        updateDdState(value);
        await this.plugin.saveSettings();
        this.plugin.syncToolbarStyle();
      }));
    };
    addToolbarRow(
      "\u7535\u8111\u7AEF\u5DE5\u5177\u680F",
      "Desktop toolbar",
      "\u5728\u7535\u8111\u7AEF\u7F16\u8F91\u5355\u5143\u683C\u65F6\u663E\u793A\u5DE5\u5177\u680F\uFF1B\u5173\u95ED\u540E\u4E0D\u663E\u793A\u4E14\u6837\u5F0F\u4E0B\u62C9\u4E0D\u53EF\u9009\u3002",
      "Show toolbar while editing cells on desktop; when off, style selection is disabled.",
      "enableDesktopToolbar",
      "desktopToolbarStyle"
    );
    addToolbarRow(
      "\u79FB\u52A8\u7AEF\u5DE5\u5177\u680F",
      "Mobile / tablet toolbar",
      "\u5728\u624B\u673A/\u5E73\u677F\u8BBE\u5907\u4E0A\u7F16\u8F91\u5355\u5143\u683C\u65F6\u663E\u793A\u5DE5\u5177\u680F\uFF1B\u5173\u95ED\u540E\u4E0D\u663E\u793A\u4E14\u6837\u5F0F\u4E0B\u62C9\u4E0D\u53EF\u9009\u3002",
      "Show toolbar while editing cells on phones and tablets; when off, style selection is disabled.",
      "enableMobileToolbar",
      "mobileToolbarStyle"
    );
    addToggle(
      "\u6A21\u5F0F\u5207\u6362\u6309\u94AE",
      "Mode switcher",
      "\u7F16\u8F91\u8868\u683C\u65F6\u663E\u793A OL / HS / RC \u4E09\u79CD\u6A21\u5F0F\u7684\u5207\u6362\u6309\u94AE",
      "Show the OL / HS / RC mode switcher while editing",
      "enableModeSwitcher"
    );
    addToggle(
      "\u81EA\u52A8\u586B\u5145\u67C4",
      "Auto fill handle",
      "\u9009\u4E2D\u5355\u5143\u683C\u65F6\u5728\u53F3\u4E0B\u89D2\u663E\u793A\u586B\u5145\u67C4\uFF0C\u62D6\u62FD\u53EF\u590D\u5236\u6216\u6309\u5E8F\u5217\u586B\u5145\u76F8\u90BB\u5355\u5143\u683C\uFF08\u684C\u9762\u7AEF\u4E13\u5C5E\uFF09\u3002",
      "Show a fill handle at the bottom-right corner of the selected cell; drag to copy or fill neighbors in a series (desktop only).",
      "enableFillHandle"
    );
    addToggle(
      "RC \u6574\u4F53\u7F29\u653E\u628A\u624B",
      "RC whole-table scaling handle",
      "RC \u6A21\u5F0F\u4E0B\u5728\u8868\u683C\u53F3\u4E0B\u89D2\u663E\u793A\u7F29\u653E\u628A\u624B\uFF0C\u62D6\u62FD\u53EF\u6574\u4F53\u62C9\u4F38\u6240\u6709\u884C\u9AD8\u5217\u5BBD\u3002",
      "In RC mode, show a handle at the bottom-right corner to resize all rows and columns at once by dragging.",
      "enableRcScale"
    );
    addToggle(
      "\u56FE\u7247\u7F29\u653E\u67C4",
      "Image resize handle",
      "\u7F16\u8F91\u65F6\u5728\u5D4C\u5165\u56FE\u7247\u65C1\u663E\u793A L \u5F62\u62D6\u67C4\uFF0C\u62D6\u62FD\u8C03\u6574\u56FE\u7247\u5BBD\u5EA6\uFF08\u5199\u56DE |\u6570\u5B57 \u5C3A\u5BF8\u8BED\u6CD5\uFF09\u3002",
      "Show an L-shaped grip next to embedded images while editing; drag to set the image width (writes the |number size syntax).",
      "enableImgResize"
    );
    addToggle(
      "\u5217\u5185\u6392\u5E8F\u7B26\u53F7",
      "Column sort markers",
      "\u5F00\u542F\u540E\uFF0C\u9009\u4E2D\u5355\u5143\u683C\u8303\u56F4\u65F6\u5404\u5217\u4E0A\u65B9\u51FA\u73B0\u6392\u5E8F\u5C0F\u7B26\u53F7\uFF08\u62D6\u52A8\u628A\u624B\u6682\u65F6\u8BA9\u4F4D\uFF09\uFF1B\u5173\u95ED\u540E\u6392\u5E8F\u7B26\u53F7\u4E0D\u51FA\u73B0\uFF0C\u9009\u6846\u65F6\u62D6\u52A8\u628A\u624B\u7167\u5E38\u663E\u793A\u3002",
      "When on, small sort markers appear above each covered column while a selection is active (drag handles step aside); when off, no sort markers appear and the drag handles show as usual during selections.",
      "enableSortBar"
    );
    addToggle(
      "\u6392\u5E8F\u505A\u4E00\u6574\u884C\u7684\u66F4\u6539",
      "Sort moves whole rows",
      "\u5F00\u542F\u540E\uFF0C\u6392\u5E8F\u632A\u52A8\u67D0\u683C\u65F6\u8BE5\u683C\u6240\u5728\u6574\u884C\u8DDF\u7740\u632A\uFF08\u884C\u95F4\u79FB\u52A8\uFF09\uFF1B\u9ED8\u8BA4\u5173\u95ED\u65F6\u53EA\u632A\u5217\u5185\u88AB\u9009\u683C\u3002\u884C\u5185\u6709\u8DE8\u884C\u5408\u5E76\u5355\u5143\u683C\u65F6\u6574\u884C\u6392\u5E8F\u4E0D\u53EF\u7528\u3002",
      "When on, moving a cell in a sort moves its entire row (row-level moves); off by default \u2014 only the selected cells of the column move. Full-row sorting is unavailable when rows contain vertically merged cells.",
      "enableSortFullRow"
    );
    addToggle(
      "\u4E2D\u952E\u62D6\u52A8\u6A2A\u5411\u6EDA\u52A8",
      "Middle-drag horizontal scroll",
      "\u6309\u4F4F\u9F20\u6807\u4E2D\u952E\u62D6\u52A8\u5373\u53EF\u5FEB\u901F\u5DE6\u53F3\u6EDA\u52A8\u5BBD\u8868\u3002",
      "Hold and drag the middle mouse button to quickly scroll wide tables horizontally.",
      "enableMiddleDragScroll"
    );
    addToggle(
      "\u52A0\u53F7\u62D6\u62FD\u6279\u91CF\u6269\u5C55",
      "Plus-button drag expansion",
      "\u6309\u4F4F\u5E95\u90E8/\u53F3\u4FA7\u52A0\u53F7\u62D6\u52A8\u8D85\u8FC7 0.75 \u683C\u5373\u53EF\u9884\u89C8\u5E76\u4E00\u6B21\u6DFB\u52A0\u591A\u884C/\u5217\u3002",
      "Hold the bottom/right plus button and drag beyond 0.75 of a cell to preview and add multiple rows/columns at once.",
      "enablePlusDragExpand"
    );
    addToggle(
      "\u53F3\u4FA7\u83DC\u5355\u6253\u5F00\u65F6\u9690\u85CF\u6D6E\u7A97",
      "Hide toolbar when right sidebar is open",
      "\u5F00\u542F\u540E\uFF0C\u53EA\u8981\u53F3\u4FA7\u8FB9\u680F\u83DC\u5355\u5904\u4E8E\u6253\u5F00\u72B6\u6001\uFF0C\u6D6E\u52A8\u5DE5\u5177\u680F\u5C31\u4E0D\u663E\u793A\uFF1B\u5173\u95ED\u540E\u6062\u590D\u663E\u793A\u3002",
      "When on, the floating toolbar hides while the right sidebar is open; otherwise it stays visible.",
      "hideToolbarWhenRightMenuOpen"
    );
    addToggle(
      "\u79FB\u52A8\u7AEF\u81EA\u52A8\u586B\u5145\u67C4",
      "Mobile fill handle",
      "\u79FB\u52A8\u7AEF\u5355\u72EC\u5F00\u5173\uFF1A\u5173\u95ED\u540E\u624B\u673A\u4E0A\u4E0D\u663E\u793A\u81EA\u52A8\u586B\u5145\u67C4\uFF08\u684C\u9762\u7AEF\u4E0D\u53D7\u5F71\u54CD\uFF09\u3002",
      "Mobile-only switch: turn off to hide the auto fill handle on phones (desktop unaffected).",
      "enableMobileFillHandle"
    );
    addToggle(
      "\u989C\u8272/\u5B57\u53F7\u65E0\u5305\u88F9",
      "No wrapper for color & font size",
      "\u5F00\u542F\u540E\u989C\u8272\u4E0E\u5B57\u53F7\u6807\u7B7E\u6C38\u4E0D\u663E\u793A\u5305\u88F9\u3001\u65E0\u6CD5\u624B\u52A8\u7F16\u8F91\u5305\u88F9\uFF1B\u5173\u95ED\u5219\u6CBF\u7528\u539F\u6765\u7684\u6807\u7B7E\u7F16\u8F91\u903B\u8F91\u3002",
      "When on, color and font-size tags never show wrappers and cannot be edited manually; when off, the original logic applies.",
      "noColorFontWrapper"
    );
    const addSlider = (name, nameEn, desc, descEn, key, min, max, step) => {
      new import_obsidian7.Setting(section).setName(t(name, nameEn)).setDesc(t(desc, descEn)).addSlider((s) => s.setLimits(min, max, step).setValue(this.plugin.settings[key] ?? 0).onChange(async (value) => {
        this.plugin.settings[key] = value;
        await this.plugin.saveSettings();
        if (key === "defaultColWidth" || key === "defaultRowHeight") {
          this.plugin.toolbar.setDefaultSizes(
            Math.max(8, Math.round(this.plugin.settings.defaultColWidth || 120)),
            Math.max(12, Math.round(this.plugin.settings.defaultRowHeight || 28))
          );
        }
        refreshAllTableAppearance();
      }));
    };
    addSlider(
      "RC \u6700\u5C0F\u5217\u5BBD",
      "RC minimum column width",
      "RC \u6A21\u5F0F\u62D6\u52A8\u5217\u5BBD\u65F6\u7684\u6700\u5C0F\u5BBD\u5EA6\uFF08\u50CF\u7D20\uFF09\u3002\u65B0\u5EFA\u884C\u5217\u4E0D\u53D7\u6B64\u9650\u5236\u3002",
      "Minimum column width in RC mode when dragging (pixels). New rows/columns are not affected.",
      "rcMinColWidth",
      20,
      120,
      1
    );
    addSlider(
      "RC \u6700\u5C0F\u884C\u9AD8",
      "RC minimum row height",
      "RC \u6A21\u5F0F\u62D6\u52A8\u884C\u9AD8\u65F6\u7684\u6700\u5C0F\u9AD8\u5EA6\uFF08\u50CF\u7D20\uFF09\u3002\u65B0\u5EFA\u884C\u5217\u4E0D\u53D7\u6B64\u9650\u5236\u3002",
      "Minimum row height in RC mode when dragging (pixels). New rows/columns are not affected.",
      "rcMinRowHeight",
      16,
      80,
      1
    );
    addSlider(
      "\u65B0\u5EFA\u8868\u683C\u9ED8\u8BA4\u5217\u5BBD",
      "Default column width for new tables",
      "\u65B0\u5EFA\u8868\u683C\u65F6\u6BCF\u5217\u7684\u521D\u59CB\u5BBD\u5EA6\uFF08\u50CF\u7D20\uFF09\uFF0C\u4E0D\u4F1A\u4F4E\u4E8E\u4E00\u4E2A\u6807\u51C6\u5B57\u7B26\u5BBD\u5EA6\u3002",
      "Initial width of each column in a new table (pixels), never below one standard character width.",
      "defaultColWidth",
      40,
      400,
      4
    );
    addSlider(
      "\u65B0\u5EFA\u8868\u683C\u9ED8\u8BA4\u884C\u9AD8",
      "Default row height for new tables",
      "\u65B0\u5EFA\u8868\u683C\u65F6\u6BCF\u884C\u7684\u521D\u59CB\u9AD8\u5EA6\uFF08\u50CF\u7D20\uFF09\uFF0C\u4E0D\u4F1A\u4F4E\u4E8E\u4E00\u4E2A\u6807\u51C6\u5B57\u7B26\u9AD8\u5EA6\u3002",
      "Initial height of each row in a new table (pixels), never below one standard character height.",
      "defaultRowHeight",
      18,
      120,
      2
    );
  }
  /** 声明式控件读写：key 直绑 plugin.settings；变更副作用按 key 分派 */
  getControlValue(key) {
    return this.plugin.settings[key];
  }
  setControlValue(key, value) {
    this.plugin.settings[key] = value;
    void this.plugin.saveSettings();
    if (key === "uiLang") {
      setUiLang(this.plugin.settings.uiLang);
      this.plugin.toolbar.rebuild();
      this.update();
    }
  }
  /** 表格样式折叠区（圆角/表头底色/线风格/隔行变色）。区内下拉切换「自定义颜色」时
   *  只重绘本区（原为全局 display() 重绘，效果等价：自定义颜色行显隐变化，扰动更小） */
  buildStyleSection(host) {
    host.empty();
    const styleSection = host.createEl("details", { cls: "vt-style-section" });
    styleSection.createEl("summary", { text: t("\u8868\u683C\u6837\u5F0F", "Table style") });
    new import_obsidian7.Setting(styleSection).setName(t("\u8868\u683C\u5916\u6846\u5706\u89D2", "Table corner radius")).setDesc(t("\u62D6\u52A8\u8C03\u6574\u8868\u683C\u56DB\u4E2A\u5916\u89D2\u7684\u5706\u89D2\u5927\u5C0F\uFF0C0 \u4E3A\u76F4\u89D2\u3002\u4FEE\u6539\u540E\u5BF9\u6240\u6709\u5DF2\u6253\u5F00\u7684\u8868\u683C\u5373\u65F6\u751F\u6548\uFF08\u5168\u5C40\u8BBE\u7F6E\uFF0C\u4E0D\u80FD\u5BF9\u5355\u4E2A\u8868\u683C\u53D6\u6D88\uFF09\u3002", "Rounded corners of the table outline, 0 = square. Applies to all open tables immediately (global only, cannot be disabled per table).")).addSlider((s) => s.setLimits(0, 20, 1).setValue(this.plugin.settings.tableRadius).onChange(async (value) => {
      this.plugin.settings.tableRadius = value;
      await this.plugin.saveSettings();
      refreshAllTableAppearance();
    }));
    new import_obsidian7.Setting(styleSection).setName(t("\u8868\u5934\u5E95\u8272", "Header background")).setDesc(t("\u4E3B\u9898\u8272\u4F1A\u81EA\u52A8\u9002\u914D\u6587\u5B57\u989C\u8272\uFF08\u5E95\u8272\u6DF1\u5219\u767D\u5B57\uFF0C\u6D45\u5219\u9ED1\u5B57\uFF09\uFF1B\u7B2C\u4E00\u884C\u53C2\u4E0E\u4E0A\u4E0B\u5408\u5E76\u65F6\u5E95\u8272\u81EA\u52A8\u505C\u7528\u3002", "Theme color adapts text color automatically; disabled while the first row participates in vertical merges.")).addDropdown((d) => d.addOptions({
      "none": t("\u65E0\u8868\u5934\u5E95\u8272\uFF08\u9ED8\u8BA4\uFF09", "None (default)"),
      "theme": t("\u4E3B\u9898\u8272", "Theme color"),
      "custom": t("\u81EA\u5B9A\u4E49\u989C\u8272", "Custom color")
    }).setValue(this.plugin.settings.headerStyle).onChange(async (value) => {
      this.plugin.settings.headerStyle = value;
      await this.plugin.saveSettings();
      refreshAllTableAppearance();
      this.buildStyleSection(host);
    }));
    if (this.plugin.settings.headerStyle === "custom") {
      const colorSetting = new import_obsidian7.Setting(styleSection).setName(t("\u81EA\u5B9A\u4E49\u8868\u5934\u989C\u8272", "Custom header color")).setDesc(t("\u586B\u5199\u5341\u516D\u8FDB\u5236\u989C\u8272\u7F16\u7801\uFF0C\u5982 #4a90d9", "Hex color, e.g. #4a90d9"));
      const preview = createSpan();
      preview.className = "vt-color-preview";
      preview.style.background = this.plugin.settings.headerColor;
      colorSetting.nameEl.appendChild(preview);
      colorSetting.addText((txt) => txt.setValue(this.plugin.settings.headerColor).setPlaceholder(t("\u989C\u8272\u503C\uFF08\u989C\u8272\u540D\u6216\u5341\u516D\u8FDB\u5236\uFF09", "Color name or hex value")).onChange(async (value) => {
        this.plugin.settings.headerColor = value.trim();
        await this.plugin.saveSettings();
        refreshAllTableAppearance();
        if (CSS.supports("background-color", value.trim())) {
          preview.style.background = value.trim();
        }
      }));
    }
    new import_obsidian7.Setting(styleSection).setName(t("\u8868\u683C\u7EBF\u98CE\u683C", "Table line style")).setDesc(t("\u4E09\u7EBF\u8868=\u9876\u7EBF/\u8868\u5934\u4E0B\u7EBF/\u5E95\u7EBF\uFF1B\u65E0\u683C\u7EBF=\u6CA1\u6709\u4EFB\u4F55\u683C\u7EBF\uFF1B\u5168\u6A2A\u7EBF=\u53EA\u4FDD\u7559\u6A2A\u7EBF\u3002\u4EC5\u663E\u793A\u6001\u5E94\u7528\uFF0C\u7F16\u8F91\u5355\u5143\u683C\u65F6\u4FDD\u6301\u539F\u72B6\u3002", "Three-line / no grid / horizontal-only. Applied when not editing cells.")).addDropdown((d) => d.addOptions({
      "none": t("\u65E0\uFF08\u9ED8\u8BA4\uFF09", "None (default)"),
      "three": t("\u4E09\u7EBF\u8868", "Three-line table"),
      "noline": t("\u65E0\u683C\u7EBF", "No grid lines"),
      "hline": t("\u5168\u6A2A\u7EBF", "Horizontal lines only")
    }).setValue(this.plugin.settings.tblStyle).onChange(async (value) => {
      this.plugin.settings.tblStyle = value;
      await this.plugin.saveSettings();
      refreshAllTableAppearance();
    })).addToggle((tg) => tg.setTooltip(t("\u542F\u7528\u8868\u683C\u7EBF\u98CE\u683C", "Enable table line style")).setValue(this.plugin.settings.tblStyleEnabled).onChange(async (value) => {
      this.plugin.settings.tblStyleEnabled = value;
      await this.plugin.saveSettings();
      refreshAllTableAppearance();
    }));
    new import_obsidian7.Setting(styleSection).setName(t("\u9694\u884C\u53D8\u8272", "Zebra stripes")).setDesc(t("\u6BCF\u9694\u4E00\u884C\u81EA\u52A8\u586B\u8272\uFF08\u53EF\u88AB\u5355\u683C\u5E95\u8272\u8986\u76D6\uFF09\u3002\u542F\u7528\u8868\u5934\u5E95\u8272\u65F6\u4ECE\u7B2C 3 \u884C\u5F00\u59CB\u3002\u547D\u4EE4\u300C\u9694\u884C\u53D8\u8272\u6837\u5F0F\u300D\u4F7F\u7528\u8FD9\u91CC\u6700\u540E\u4E00\u6B21\u8BBE\u7F6E\u7684\u989C\u8272\u3002", 'Fills every other row (single-cell colors still win). Starts at row 3 when the header background is on. The "Zebra stripe style" command uses the last color configured here.')).addDropdown((d) => d.addOptions({
      "none": t("\u65E0\uFF08\u547D\u4EE4\u65F6\u7528\u4E3B\u9898\u8272\uFF09", "None (command falls back to theme)"),
      "theme": t("\u4E3B\u9898\u8272", "Theme color"),
      "custom": t("\u81EA\u5B9A\u4E49\u989C\u8272", "Custom color")
    }).setValue(this.plugin.settings.zebraStyle).onChange(async (value) => {
      this.plugin.settings.zebraStyle = value;
      await this.plugin.saveSettings();
      refreshAllTableAppearance();
      this.buildStyleSection(host);
    })).addToggle((tg) => tg.setTooltip(t("\u542F\u7528\u9694\u884C\u53D8\u8272", "Enable zebra stripes")).setValue(this.plugin.settings.zebraEnabled).onChange(async (value) => {
      this.plugin.settings.zebraEnabled = value;
      await this.plugin.saveSettings();
      refreshAllTableAppearance();
    }));
    if (this.plugin.settings.zebraStyle === "custom") {
      const zcSetting = new import_obsidian7.Setting(styleSection).setName(t("\u9694\u884C\u53D8\u8272\u81EA\u5B9A\u4E49\u989C\u8272", "Custom zebra color")).setDesc(t("\u586B\u5199\u5341\u516D\u8FDB\u5236\u989C\u8272\u7F16\u7801\uFF0C\u5982 #e8f0fe\u3002\u989C\u8272\u8FC7\u6DF1\u65F6\u6587\u5B57\u81EA\u52A8\u53CD\u767D\u3002", "Hex color, e.g. #e8f0fe. Dark colors get white text automatically."));
      const zcPreview = createSpan();
      zcPreview.className = "vt-color-preview";
      zcPreview.style.background = this.plugin.settings.zebraColor;
      zcSetting.nameEl.appendChild(zcPreview);
      zcSetting.addText((txt) => txt.setValue(this.plugin.settings.zebraColor).setPlaceholder(t("\u989C\u8272\u503C\uFF08\u989C\u8272\u540D\u6216\u5341\u516D\u8FDB\u5236\uFF09", "Color name or hex value")).onChange(async (value) => {
        this.plugin.settings.zebraColor = value.trim();
        await this.plugin.saveSettings();
        refreshAllTableAppearance();
        if (CSS.supports("background-color", value.trim())) {
          zcPreview.style.background = value.trim();
        }
      }));
    }
    new import_obsidian7.Setting(styleSection).setName(t("\u5BFC\u51FA Markdown \u4FDD\u7559\u5BF9\u9F50\u4E0E\u5E95\u8272", "Keep alignment & colors in Markdown export")).setDesc(t('\u8F6C\u4E3A Markdown \u8868\u683C\u65F6\uFF0C\u7528\u5D4C\u5957 HTML \u6807\u7B7E\uFF08<center>\u3001<span style="background-color:..."> \u7B49\uFF09\u4FDD\u7559\u5355\u5143\u683C\u7684\u5BF9\u9F50\u4E0E\u5E95\u8272\u3002', 'When converting to Markdown, wrap cells in nested HTML tags (<center>, <span style="background-color:...">, etc.) to preserve alignment and colors.')).addToggle((t2) => t2.setValue(this.plugin.settings.mdHtmlTags).onChange(async (value) => {
      this.plugin.settings.mdHtmlTags = value;
      await this.plugin.saveSettings();
    }));
    this.displayContextMenuSection(styleSection);
  }
  /** 右键菜单自定义板块：文本框（一行一项，"---"=分隔线）+ 保存按钮 + 对照表 */
  displayContextMenuSection(containerEl) {
    new import_obsidian7.Setting(containerEl).setName(t("\u53F3\u952E\u83DC\u5355\u81EA\u5B9A\u4E49", "Context menu customization")).setHeading();
    const taRef = { el: null };
    const taSetting = new import_obsidian7.Setting(containerEl).setName(t("\u83DC\u5355\u7ED3\u6784\uFF08\u6587\u672C\u65B9\u5F0F\uFF09", "Menu layout (text)")).setDesc(t(
      '\u4E00\u884C\u4EE3\u8868\u83DC\u5355\u91CC\u7684\u4E00\u884C\uFF1B"---" \u4EE3\u8868\u5206\u9694\u7EBF\uFF1B"cmd:\u547D\u4EE4id" \u4EE3\u8868\u4EFB\u610F Obsidian \u547D\u4EE4\uFF1B"\u52A8\u4F5Cid|\u56FE\u6807\u540D" \u53EF\u81EA\u5B9A\u4E49\u56FE\u6807\uFF08\u56FE\u6807\u90E8\u5206\u53EF\u7701\u7565\uFF09\u3002\u4FEE\u6539\u540E\u8BF7\u70B9\u51FB\u4E0B\u65B9\u4FDD\u5B58\u6309\u94AE\u3002',
      'One menu row per line; "---" = separator; "cmd:commandId" = any Obsidian command; "actionId|iconName" overrides the icon. Press Save below to apply.'
    )).then((s) => {
      s.settingEl.classList.add("vt-menu-ta-setting");
    });
    const ta = taSetting.settingEl.createEl("textarea");
    ta.className = "text-input vt-menu-ta";
    ta.value = this.menuTaBuf ?? this.plugin.settings.contextMenu;
    taSetting.settingEl.insertAdjacentElement("afterend", ta);
    taRef.el = ta;
    ta.addEventListener("input", () => {
      this.menuTaBuf = ta.value;
    });
    new import_obsidian7.Setting(containerEl).setName(t("\u4FDD\u5B58\u83DC\u5355\u914D\u7F6E", "Save menu layout")).setDesc(t("\u70B9\u51FB\u4FDD\u5B58\u540E\u7ACB\u5373\u5BF9\u6240\u6709\u8868\u683C\u751F\u6548\uFF1B\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\u5728\u5173\u95ED\u8BBE\u7F6E\u540E\u4E22\u5F03\u3002", "Applies to all tables immediately; unsaved edits are discarded when settings close.")).addButton((b) => b.setButtonText(t("\u4FDD\u5B58", "Save")).setCta().onClick(async () => {
      if (!taRef.el)
        return;
      this.plugin.settings.contextMenu = taRef.el.value;
      this.menuTaBuf = null;
      await this.plugin.saveSettings();
      new import_obsidian7.Notice(t("\u53F3\u952E\u83DC\u5355\u914D\u7F6E\u5DF2\u4FDD\u5B58", "Context menu saved"));
    }));
    const wrap = containerEl.createDiv({ cls: "vt-menu-lookup" });
    wrap.createDiv({
      cls: "vt-menu-lookup-title",
      text: t("\u5BF9\u7167\u8868\uFF08\u8F85\u52A9\u8F93\u5165\uFF09\uFF1A\u8F93\u5165\u5173\u952E\u8BCD\u7B5B\u9009\u547D\u4EE4\uFF0C\u70B9\u9009\u540E\u5728\u4E0B\u65B9\u590D\u5236\u751F\u6210\u7684\u884C\uFF0C\u7C98\u8D34\u5230\u4E0A\u9762\u7684\u6587\u672C\u6846", "Lookup helper: filter commands, click one, copy the generated line and paste it above")
    });
    const search = wrap.createEl("input", { type: "text" });
    search.placeholder = t("\u8F93\u5165\u5173\u952E\u8BCD\u7B5B\u9009\uFF08vtable \u52A8\u4F5C + Obsidian \u547D\u4EE4\uFF09\u2026", "Filter (vtable actions + Obsidian commands)\u2026");
    search.style.width = `100%`;
    const listBox = wrap.createDiv({ cls: "vt-menu-lookup-list" });
    const iconFieldLabel = wrap.createDiv({ cls: "vt-menu-field-label" });
    iconFieldLabel.createSpan({ text: t("\u56FE\u6807", "Icon") });
    iconFieldLabel.createSpan({ cls: "vt-optional-tag", text: t("\u53EF\u9009", "Optional") });
    const genIcon = wrap.createEl("input", { type: "text" });
    genIcon.placeholder = t("\u56FE\u6807\u540D\uFF08lucide \u540D\u79F0\uFF0C\u5982 bold\uFF09", "Icon name (lucide, e.g. bold)");
    genIcon.style.width = `100%`;
    const genLine = wrap.createDiv({ cls: "vt-menu-lookup-line", text: t("\uFF08\u5C1A\u672A\u9009\u62E9\u547D\u4EE4\uFF09", "(no command selected)") });
    let selectedLine = "";
    const iconPicker = wrap.createDiv({ cls: "vt-icon-picker" });
    const iconSearch = iconPicker.createEl("input", { type: "text" });
    iconSearch.placeholder = t("\u641C\u7D22\u56FE\u6807\uFF08\u70B9\u9009\u586B\u5165\u56FE\u6807\u540D\uFF09\u2026", "Search icons (click to pick)\u2026");
    iconSearch.style.width = `100%`;
    const iconGrid = iconPicker.createDiv({ cls: "vt-icon-grid" });
    const renderIcons = () => {
      const q = iconSearch.value.trim().toLowerCase();
      iconGrid.empty();
      const cur = genIcon.value.trim().toLowerCase();
      const hits = LUCIDE_ICONS.filter((n) => !q || n.includes(q)).slice(0, 60);
      for (const name of hits) {
        const cell2 = iconGrid.createSpan({
          cls: "vt-icon-cell" + (name === cur ? " is-selected" : ""),
          attr: { title: name, "aria-label": name }
        });
        (0, import_obsidian7.setIcon)(cell2, name);
        cell2.addEventListener("click", () => {
          genIcon.value = name;
          if (selectedLine)
            genLine.setText(t("\u751F\u6210\u7684\u884C\uFF1A", "Generated line: ") + `${selectedLine}|${name}`);
          renderIcons();
        });
      }
      if (!hits.length)
        iconGrid.createDiv({ cls: "vt-icon-empty", text: t("\u65E0\u5339\u914D\u56FE\u6807", "No matching icons") });
    };
    iconSearch.addEventListener("input", renderIcons);
    renderIcons();
    const copyBtn = wrap.createEl("button", { text: t("\u590D\u5236\u751F\u6210\u7684\u884C", "Copy generated line") });
    copyBtn.addEventListener("click", () => {
      if (!selectedLine)
        return;
      const icon = genIcon.value.trim();
      const line = icon ? `${selectedLine}|${icon}` : selectedLine;
      void navigator.clipboard?.writeText(line);
      new import_obsidian7.Notice(t("\u5DF2\u590D\u5236\uFF0C\u8BF7\u7C98\u8D34\u5230\u4E0A\u65B9\u6587\u672C\u6846", "Copied \u2014 paste it into the box above"));
    });
    const sources = [];
    for (const [id, act] of Object.entries(VT_MENU_ACTIONS)) {
      sources.push({ line: id, name: `${act.zh} / ${act.en}` });
    }
    const cmds = this.app.commands.commands;
    for (const [id, c] of Object.entries(cmds ?? {})) {
      sources.push({ line: `cmd:${id}`, name: `${c.name} (Obsidian)` });
    }
    const renderList = () => {
      const q = search.value.trim().toLowerCase();
      listBox.empty();
      const hits = sources.filter((s) => !q || s.name.toLowerCase().includes(q) || s.line.toLowerCase().includes(q)).slice(0, 15);
      for (const s of hits) {
        const item = listBox.createDiv({ cls: "vt-menu-lookup-item" });
        item.createSpan({ cls: "vt-menu-lookup-name", text: s.name });
        item.createEl("code", { cls: "vt-menu-lookup-code", text: s.line });
        item.addEventListener("click", () => {
          selectedLine = s.line;
          genIcon.value = "";
          renderIcons();
          genLine.setText(t("\u751F\u6210\u7684\u884C\uFF1A", "Generated line: ") + s.line);
        });
      }
      if (!hits.length)
        listBox.createDiv({ text: t("\u65E0\u5339\u914D\u547D\u4EE4", "No matching commands") });
    };
    genIcon.addEventListener("input", () => {
      if (selectedLine)
        genLine.setText(t("\u751F\u6210\u7684\u884C\uFF1A", "Generated line: ") + `${selectedLine}|${genIcon.value.trim()}`);
    });
    search.addEventListener("input", renderList);
    renderList();
    const help = containerEl.createDiv({ cls: "vt-setting-hint" });
    help.createSpan({
      text: t(
        '\u7528\u6CD5\uFF1A\u83DC\u5355\u7ED3\u6784\u91CC\u4E00\u884C\u4E00\u9879\uFF0C"---" \u662F\u5206\u5272\u7EBF\uFF1B\u5BF9\u7167\u8868\u70B9\u9009\u547D\u4EE4\u540E\u590D\u5236\u751F\u6210\u7684\u884C\u7C98\u8D34\u8FDB\u6765\u5373\u53EF\uFF1B\u56FE\u6807\u53EF\u7559\u7A7A\u4F7F\u7528\u9ED8\u8BA4\u3002\u8BE6\u7EC6\u6587\u6863\u89C1 ',
        'Usage: one item per line, "---" inserts a separator; pick a command in the lookup, copy the generated line and paste it above; leave the icon blank for the default. Full docs: '
      )
    });
    help.createEl("a", { text: "README", href: `${REPO_URL}#right-click-menu` }).setAttribute("target", "_blank");
  }
};
function makeDocLinksFrag() {
  return createFragment((f) => {
    f.createSpan({ text: t("\u4F7F\u7528\u6587\u6863\uFF1A", "Documentation: ") });
    f.createEl("a", { text: t("\u4E2D\u6587\u6587\u6863", "Chinese documentation"), href: `${REPO_URL}/blob/main/README_CN.md` }).setAttribute("target", "_blank");
    f.createSpan({ text: " | " });
    f.createEl("a", { text: t("\u82F1\u6587\u6587\u6863", "English documentation"), href: `${REPO_URL}/blob/main/README.md` }).setAttribute("target", "_blank");
  });
}
function makeLegendFrag() {
  return createFragment((f) => {
    const all = `${t("\u6D6E\u7A97\u6309\u94AE\u8BF4\u660E\uFF1A", "Floating toolbar legend:")}
${barLegend()}`;
    const lines = all.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (i > 0)
        f.createEl("br");
      f.createSpan({ text: lines[i] });
    }
  });
}
function findHtmlTable(ed) {
  const cur = ed.getCursor().line;
  const n = ed.lineCount();
  let start = -1;
  for (let l = cur; l >= 0; l--) {
    if (/<table[\s>]/i.test(ed.getLine(l))) {
      start = l;
      break;
    }
    if (l !== cur && /<\/table\s*>/i.test(ed.getLine(l)))
      break;
  }
  if (start === -1)
    return null;
  let end = -1;
  for (let l = start; l < n; l++) {
    if (/<\/table\s*>/i.test(ed.getLine(l))) {
      end = l;
      break;
    }
  }
  if (end === -1 || cur > end)
    return null;
  if (start > 0 && /data-vt-export\s*=/.test(ed.getLine(start - 1)))
    start -= 1;
  if (end + 1 < n && ed.getLine(end + 1).trim() === "</div>")
    end += 1;
  return { from: { line: start, ch: 0 }, to: { line: end, ch: ed.getLine(end).length } };
}
function findMdTable(ed) {
  const line = ed.getCursor().line;
  if (!ed.getLine(line).includes("|"))
    return null;
  let start = line;
  while (start > 0 && ed.getLine(start - 1).includes("|"))
    start--;
  let end = line;
  const n = ed.lineCount();
  while (end < n - 1 && ed.getLine(end + 1).includes("|"))
    end++;
  if (end - start < 1)
    return null;
  for (let l = start; l <= end; l++) {
    if (/^\s*\|?[\s\-:|]+\|?\s*$/.test(ed.getLine(l)) && ed.getLine(l).includes("-")) {
      return { from: { line: start, ch: 0 }, to: { line: end, ch: ed.getLine(end).length } };
    }
  }
  return null;
}
function findVtableBlock(ed) {
  const cur = ed.getCursor().line;
  let start = cur;
  while (start > 0) {
    const line = ed.getLine(start);
    if (/^```vtable\s*$/.test(line.trim()))
      break;
    start--;
  }
  if (start === 0 && !/^```vtable\s*$/.test(ed.getLine(0).trim()))
    return null;
  let end = start + 1;
  const n = ed.lineCount();
  while (end < n) {
    if (/^```\s*$/.test(ed.getLine(end).trim()))
      break;
    end++;
  }
  if (end >= n || cur > end)
    return null;
  return {
    blockFrom: { line: start, ch: 0 },
    blockTo: { line: end, ch: ed.getLine(end).length },
    contentFrom: { line: start + 1, ch: 0 },
    contentTo: { line: end, ch: 0 }
  };
}
function getAllVtableBlocks(ed) {
  const lines = ed.getValue().split("\n");
  const n = lines.length;
  const blocks = [];
  let i = 0;
  while (i < n) {
    if (lines[i].trim() === "```vtable") {
      const start = i;
      let end = i + 1;
      while (end < n && lines[end].trim() !== "```")
        end++;
      if (end < n) {
        blocks.push({
          blockFrom: { line: start, ch: 0 },
          blockTo: { line: end, ch: lines[end].length },
          contentFrom: { line: start + 1, ch: 0 },
          contentTo: { line: end, ch: 0 }
        });
      }
      i = end + 1;
    } else {
      i++;
    }
  }
  return blocks;
}
function findVtableBlockAbove(ed) {
  const cur = ed.getCursor().line;
  const blocks = getAllVtableBlocks(ed);
  let best = null;
  for (const b of blocks) {
    if (b.blockTo.line < cur)
      best = b;
    else if (b.blockFrom.line > cur)
      break;
  }
  return best;
}
var VtDonationModal = class extends import_obsidian7.Modal {
  onOpen() {
    this.modalEl.addClass("vt-donation-modal");
    const { contentEl } = this;
    contentEl.empty();
    const backRow = contentEl.createDiv({ cls: "vt-donation-back" });
    const backBtn = backRow.createEl("button", {
      cls: "clickable-icon vt-donation-back-btn",
      attr: { "aria-label": t("\u8FD4\u56DE", "Back") }
    });
    (0, import_obsidian7.setIcon)(backBtn, "arrow-left");
    backBtn.addEventListener("click", () => this.close());
    const img = contentEl.createEl("img", { cls: "vt-donation-img" });
    img.src = WECHAT_QR_BASE64;
    img.alt = t("\u5FAE\u4FE1\u6536\u6B3E\u7801", "WeChat QR code");
  }
  onClose() {
    this.contentEl.empty();
  }
};
var VtColorModal = class extends import_obsidian7.Modal {
  constructor(app, initial, onOk) {
    super(app);
    this.selected = null;
    this.onOk = onOk;
    this.selected = initial || null;
  }
  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass("vt-color-modal");
    contentEl.createEl("h3", { text: "\u8BBE\u7F6E\u9009\u4E2D\u5355\u5143\u683C\u5E95\u8272" });
    const presets = [
      ["#e74c3c", "\u7EA2"],
      ["#e67e22", "\u6A59"],
      ["#f1c40f", "\u9EC4"],
      ["#2ecc71", "\u7EFF"],
      ["#1abc9c", "\u9752"],
      ["#3498db", "\u84DD"],
      ["#9b59b6", "\u7D2B"],
      ["#95a5a6", "\u7070"],
      ["#ffffff", "\u767D"],
      ["#000000", "\u9ED1"]
    ];
    const grid = contentEl.createDiv({ cls: "vt-color-grid" });
    const swatches = [];
    const select = (el, color) => {
      this.selected = color;
      this.inputEl.value = color ?? "";
      preview.style.background = color || "transparent";
      swatches.forEach((s) => s.removeClass("is-selected"));
      el.addClass("is-selected");
    };
    for (const [hex] of presets) {
      const sw = grid.createEl("button", { cls: "vt-color-swatch" });
      sw.style.background = hex;
      sw.title = hex;
      sw.addEventListener("click", () => select(sw, hex));
      swatches.push(sw);
      if (this.selected?.toLowerCase() === hex)
        sw.addClass("is-selected");
    }
    const clear = grid.createEl("button", { cls: "vt-color-swatch vt-color-clear" });
    clear.title = "\u65E0\u586B\u5145";
    (0, import_obsidian7.setIcon)(clear, "paintbrush");
    clear.addEventListener("click", () => select(clear, null));
    swatches.push(clear);
    if (!this.selected)
      clear.addClass("is-selected");
    const row = contentEl.createDiv({ cls: "vt-color-input-row" });
    const preview = row.createSpan({ cls: "vt-color-preview" });
    preview.style.background = this.selected || "transparent";
    this.inputEl = row.createEl("input", { type: "text", value: this.selected ?? "" });
    this.inputEl.placeholder = t("\u989C\u8272\u503C\uFF08\u989C\u8272\u540D\u6216\u5341\u516D\u8FDB\u5236\uFF09", "Color name or hex value");
    this.inputEl.addEventListener("input", () => {
      const v = this.inputEl.value.trim();
      if (v && CSS.supports("background-color", v)) {
        this.selected = v;
        preview.style.background = v;
        swatches.forEach((s) => s.removeClass("is-selected"));
      }
    });
    this.inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.confirm();
      }
    });
    const actions = contentEl.createDiv({ cls: "vt-color-actions" });
    actions.createEl("button", { text: "\u53D6\u6D88" }).addEventListener("click", () => this.close());
    actions.createEl("button", { text: "\u786E\u5B9A", cls: "mod-cta" }).addEventListener("click", () => this.confirm());
    window.setTimeout(() => this.inputEl.focus(), 50);
  }
  confirm() {
    const v = this.inputEl.value.trim();
    if (v && !CSS.supports("background-color", v)) {
      new import_obsidian7.Notice(t("\u65E0\u6548\u7684\u989C\u8272\u7F16\u7801", "Invalid color code"));
      return;
    }
    this.close();
    this.onOk(v || null);
  }
};
