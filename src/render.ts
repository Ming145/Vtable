/**
 * render.ts
 * vtable 代码块处理器：可编辑表格、模式切换、富文本渲染
 */

import { Menu, Notice, loadMathJax, renderMath, finishRenderMath, Platform, setIcon } from 'obsidian';
import { compatCaretRangeFromPoint, compatKeyCode, compatExecCommand } from './compat';
import { t } from './i18n';
import {
        parseSource, serialize, visible, Grid, VtData, VtMode, normalizeCellNewlines,
        insertRow, deleteRow, insertCol, deleteCol,
        mergeRight, mergeDown, splitCell,
        mergeRange, deleteRows, deleteCols,
        insertRowsAbove, insertRowsBelow, insertColsLeft, insertColsRight,
        noteInsertedRows, noteInsertedCols, toggleWrapTag, toggleTodoMark,
        mdInlineToHtml, stripRcHandles, colCount, escapeHtml,
} from './builder';
import { parseMarkdownTable } from './paste-grid';
import {
        buildAnchorIndex, normalizeSelRect, rectContains, runsFromRects,
        unionSelBounds, isSolidUnion,
        SelOverlay, SelRect, SelOps, FocusShift,
} from './sel';
import { Toolbar } from './bar';
import { bindRowColDrag, refreshRowColDrag } from './drag';
import { FillHandle } from './fill';
import { SortBar } from './sort';
import {
        isDiag, buildDiagDom, bindDiagTd,
        prepareDiagEdit, enterDiagZone, exitDiagEdit,
        pointInZoneA, diagPlainText, writeDiagZoneText,
} from './diag';
import { evalFormula } from './formula';
import {
        attachWysiwyg,
        enterWysiwyg,
        exitWysiwyg,
        projectSource,
        caretSourceOffset,
        placeCaretAtSourceOffset,
        setRangeAtSourceOffsets,
        replayKeys,
        insertCommittedText,
        detachedKeySink,
        resyncCellFromSource,
        selectionSourceRange,
        arrowIntoSegTail,
        isComposingWithin,
        isStrictComposingWithin,
        isTypingActiveWithin,
        getDeferDelayMs,
        isWysiwyg,
        isImeBusyCell,
        stashUndoForRebuild,
        hashSource,
        htmlToSourcePiece,
        type WysiwygCtx,
} from './wysiwyg';
import {
        ModeSwitcher, applyModeStyles, bindRcResizeHandles, autoExpandRowHeight,
        setupHsScrollBar,
} from './modes';
import type { VtSettings } from './main';
import { parseTrustedHtml } from './html';

let mathJaxReady: Promise<void> | null = null;
function ensureMathJax(): Promise<void> {
        if (!mathJaxReady) mathJaxReady = loadMathJax();
        return mathJaxReady;
}

function scheduleMathRender(root: HTMLElement) {
        void ensureMathJax().then(() => {
                if (renderMathInNode(root)) void finishRenderMath();
        });
}

/** 当前聚焦的可编辑表格控制器（供命令/快捷键使用） */
export interface TableController {
        moveCell: (dr: number, dc: number) => boolean;
        setMode: (mode: VtMode) => void;
        getMode: () => VtMode;
        /** 当前是否存在选框模式选区 */
        hasSelection: () => boolean;
        /** 选区设置水平对齐（命令/快捷键入口） */
        alignSel: (mode: 'l' | 'c' | 'r') => void;
        /** 选区设置垂直对齐（t/m/b；命令入口） */
        alignVSel: (mode: 't' | 'm' | 'b') => void;
        /** 选区设置底色；null = 清除（命令/快捷键入口） */
        colorSel: (color: string | null) => void;
        /** 清空选区内容（不动结构） */
        clearSelContent: () => void;
        /** 打开选区底色取色弹窗 */
        pickColor: () => void;
        /** 浮窗实例（诊断命令 vt-diag-bar 走此引用读内部状态） */
        toolbar: Toolbar;
        /** 提交未落盘的编辑（切视图/布局变化时宿主调用）：
         *  Obsidian 切阅读视图可能只隐藏编辑容器而不摘 DOM → td 不触发 blur，
         *  未失焦的编辑内容停留在此表格实例的内存 grid 里，需要外部钩子提交 */
        flushCommit: () => void;
        /** 命令「添加/删除表头底色」：切换单表格底色开关（写 data.noHeaderBg），
         *  立即重应用外观并写回源码。返回切换后是否显示底色 */
        toggleHeaderBg: () => boolean;
        /** 命令「添加表头底色」：只加不删（幂等）——单表强制开启表头底色（清 noHeaderBg）。
         *  返回是否实际执行了添加（本来就有时为 false） */
        addHeaderBg: () => boolean;
        /** 命令「斜分单元格」：对光标所在格/选区格切换对角线斜分（开=两区单行输入）。
         *  开区文本进 dg（右上）、原文本转纯文本留 t（左下）；关时两区文本拼回 t。
         *  返回是否执行了切换 */
        toggleDiag: () => boolean;
        /** 命令「表格样式调用」：弹出选择框（三线表/无格线/全横线），写 data.style 单表覆盖；
         *  点当前生效项 = 显式取消（'off'）。由 main.ts 提供选择框 UI */
        styleCall: (pick: (opts: Array<{ value: TblStyle; name: string; checked: boolean }>) => Promise<TblStyle | null>) => Promise<void>;
        /** 命令「删除表格样式」：只删不加——表格有任何样式（线风格/隔行/表头底色）→ 全部取消。
         *  返回是否实际取消了样式（本来无样式时返回 false） */
        toggleStyleAll: () => boolean;
        /** 命令「隔行变色样式」：切换单表隔行变色（颜色取设置里最后一次配置的色；
         *  从未配置 → 主题色）。返回切换后是否开启 */
        toggleZebra: () => boolean;
        /** 命令「平均分布列宽 / 行高」（仅 RC 模式）：返回是否实际生效 */
        distributeCols: () => boolean;
        distributeRows: () => boolean;
}

let activeController: TableController | null = null;

/** bug1：所有仍挂在文档中的表格控制器都登记 flushCommit——切阅读模式时
 *  焦点可能已被 CM 挪走（activeController 清空），只靠"当前控制器"会漏掉正在编辑的表。
 *  flushAllTableControllers 无条件把各表未落盘的编辑写回，保证切换/布局变化不丢字。 */
const liveControllers = new Set<TableController>();
export function flushAllTableControllers() {
        for (const ctrl of liveControllers) ctrl.flushCommit();
}

/** bug14：跨表焦点守卫——每张渲染表登记自己的"退出编辑态"回调；任一张表进入编辑态时，
 *  先把其它表的模式条/浮窗收掉。不依赖 blur 的 relatedTarget 时序（劫持形态不可靠）。 */
const editingRegistry = new Set<{ owner: object; deactivate: () => void }>();
function deactivateOtherTables(owner: object) {
        for (const entry of editingRegistry) {
                if (entry.owner !== owner) entry.deactivate();
        }
}

/** 外观刷新注册表：设置变更（圆角/表头底色）时对所有在文档中的表格即时生效 */
const appearanceRegistry = new Map<HTMLElement, () => void>();

/** 设置变更后调用：刷新所有已渲染表格的圆角与表头底色 */

/** 受控 HTML → DocumentFragment：统一走 parseTrustedHtml（html.ts，官方 eslint 合规路径） */

export function refreshAllTableAppearance() {
        for (const [host, refresh] of appearanceRegistry) {
                if (!host.isConnected) { appearanceRegistry.delete(host); continue; }
                refresh();
        }
}


/** 解析 CSS 颜色为 RGB；不认识的格式返回 null */
function parseColorToRgb(color: string): { r: number; g: number; b: number } | null {
        const s = color.trim();
        let m = s.match(/^#([0-9a-f]{3})$/i);
        if (m) {
                const [r, g, b] = m[1].split('').map(ch => parseInt(ch + ch, 16));
                return { r: r, g: g, b: b };
        }
        m = s.match(/^#([0-9a-f]{6})$/i);
        if (m) {
                const n = parseInt(m[1], 16);
                return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
        }
        m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (m) return { r: +m[1], g: +m[2], b: +m[3] };
        // hsl() / hsla()（默认主题的强调色分量按 HSL 组合，需支持）
        m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/i);
        if (m) {
                const h = +m[1] / 360, sa = +m[2] / 100, li = +m[3] / 100;
                const q = li < 0.5 ? li * (1 + sa) : li + sa - li * sa;
                const p = 2 * li - q;
                const hue2rgb = (t: number): number => {
                        if (t < 0) t += 1;
                        if (t > 1) t -= 1;
                        if (t < 1 / 6) return p + (q - p) * 6 * t;
                        if (t < 1 / 2) return q;
                        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
                        return p;
                };
                return {
                        r: Math.round(hue2rgb(h + 1 / 3) * 255),
                        g: Math.round(hue2rgb(h) * 255),
                        b: Math.round(hue2rgb(h - 1 / 3) * 255),
                };
        }
        return null;
}

/**
 * 解析 Obsidian 主题强调色（表头底色「主题色」用）。
 * 逐级尝试：变量声明直接读（社区主题）→ 默认主题 HSL 分量组合 → 探针 computed
 * （解析嵌套 var() 链后的最终色）。全部失败才返回 null（调用方兜底）。
 * 兼容默认主题与社区主题两套变量体系：
 *   社区主题常定义 --interactive-accent；
 *   默认主题用 --accent-color（自定义主色）/ --accent-h|s|l（HSL 分量）。
 */
export function resolveThemeAccent(el: HTMLElement): string | null {
        const vars = ['--interactive-accent', '--accent-color'];
        for (const host of [document.body, el]) {
                const cs = getComputedStyle(host);
                for (const name of vars) {
                        const raw = cs.getPropertyValue(name).trim();
                        if (raw && parseColorToRgb(raw)) return raw;
                }
                // 默认主题：HSL 分量（大小写两套历史变量名都试）
                const h = cs.getPropertyValue('--accent-h').trim() || cs.getPropertyValue('--accent-H').trim();
                const sa = cs.getPropertyValue('--accent-s').trim() || cs.getPropertyValue('--accent-S').trim();
                const li = cs.getPropertyValue('--accent-l').trim() || cs.getPropertyValue('--accent-L').trim();
                if (h && sa && li) {
                        const s2 = sa.endsWith('%') ? sa : `${sa}%`;
                        const l2 = li.endsWith('%') ? li : `${li}%`;
                        return `hsl(${parseFloat(h)}, ${s2}, ${l2})`;
                }
        }
        // 探针：浏览器解析嵌套 var() 后的最终色（恒为 rgb()/rgba()，能识别全部主题写法）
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

/** 底色足够深 → 白字，足够浅 → 黑字（表头/单元格底色的对比文字色） */
export function contrastTextColor(bg: string): string {
        const rgb = parseColorToRgb(bg);
        if (!rgb) return '#000000';
        const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
        return lum > 150 ? '#000000' : '#ffffff';
}

/* ===== 表格样式（三线表/无格线/全横线/隔行变色） ===== */

export type TblStyle = 'three' | 'noline' | 'hline';

/** 单表生效的线风格：单表覆盖（data.style）优先于全局设置；'off' = 显式取消 → null */
export function effTblStyle(data: VtData, settings: VtSettings): TblStyle | null {
        if (data.style === 'off') return null;
        if (data.style) return data.style;
        return settings.tblStyleEnabled && settings.tblStyle !== 'none' ? settings.tblStyle : null;
}

/** 单表生效的隔行变色：单表开关（data.zebra）优先于全局设置 */
export function effZebra(data: VtData, settings: VtSettings): boolean {
        if (data.zebra !== undefined) return data.zebra;
        return settings.zebraEnabled && settings.zebraStyle !== 'none';
}

/** 隔行色（命令/应用通用）：设置里最后一次配置的色；自定义色 → 深色反白文字；
 *  主题色（或从未设置）→ 强调色低透明度（色淡不抢文字，无需反色） */
export function zebraTintOf(settings: VtSettings, el: HTMLElement): { bg: string; fg: string } {
        if (settings.zebraStyle === 'custom' && (settings.zebraColor ?? '').trim()) {
                const bg = settings.zebraColor.trim();
                return { bg, fg: contrastTextColor(bg) };
        }
        const accent = resolveThemeAccent(el) ?? '#7c3aed';
        const rgb = parseColorToRgb(accent);
        const bg = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.16)` : accent;
        return { bg, fg: '' };
}

        /** 提交后恢复聚焦的单元格（re-render 时使用） */
        let pendingFocusRestore: {
                r: number;
                c: number;
                caretAtEnd: boolean;
                /** 恢复时把光标放到此字符偏移处（bug2：插入行列后光标留在原位置）；null = 走 caretAtEnd 逻辑 */
                textOffset?: number | null;
                /** 恢复的是一段文字选区 [textOffset, textOffsetEnd)（问题2/3：浮窗给选中的文字上了格式之后，
                 *  选区跨重渲染原样留着，用户可以接着对同一段叠加 / 切换格式）；null / 缺省 = 折叠光标 */
                textOffsetEnd?: number | null;
        /** 创建表格的自动聚焦：有效期（防重复消费与过期重挂） */
        expires?: number;
        /** 创建表格的自动聚焦：目标代码块源文本（多表文档里只有匹配的块可消费此请求） */
        expectSource?: string;
        /** 创建表格的自动聚焦：请求发出时刻。源文本可能撞车（新建空表与文档中同内容表格
         *  源文本完全相同，expectSource 区分不了）——只有"请求发出后完成构建"的表格才可消费 */
        createdAt?: number;
} | null = null;

/** 提交后恢复选区（排序流程未走完时）：代码块 widget 每次重渲染都是新 el（noReuse），
 *  不能用宿主判等——按"排序写回的源码 + 文件路径"匹配，且在每次重渲染尾部回灌（不消费），
 *  CM 连渲多轮时最后一轮也能恢复。清选区（用户操作/流程完成）时作废。 */
let pendingSelectionRestore: {
        rects: SelRect[];
        /** 排序写回后的 bloc 源码（下一次重渲染的 source 与它相等） */
        source: string;
        path: string;
        /** 请求时刻（重渲染撕 DOM 期间的 focusout 赦免窗口用） */
        at: number;
        /** 兜底过期：超时后不再回灌（防切文档/长期停留后突然冒出旧选框） */
        expires: number;
} | null = null;

/** 每次渲染块递增：代码块 widget 的 el 每轮都换新，用它做"本次渲染"的身份 */
let renderSeq = 0;
/** 源码比较归一（末尾换行/CRLF 不算差异） */
const normSourceForRestore = (s: string): string => s.replace(/\r\n/g, '\n').trimEnd();

/** 同一宿主 el 上的表格实例登记（问题：快速输入 `**123**` 卡顿、丢星号）。每个 renderBlock 实例
 *  往自己的 el 上登记一份，下一轮处理器在同一个 el 上跑时据此做两件事：
 *
 *  ① clean（"自渲染干净"）：本实例刚写回的源码——此刻 DOM 已与之一致——连同写回时刻。
 *     宿主因这次写回重跑 postProcessor 时（源码一致、实例仍在、1s 内）直接沿用本实例、不重建。
 *     根因：整表重建会摘掉正在编辑的 td，焦点落到 body、要到下一帧才放回——落进这扇空窗的按键被
 *     直接吞掉（第一个 * 之后一停顿就触发一次写回，下一个 * 正好敲在空窗里），而且每次重建
 *     都是一次可见的卡顿。表格 DOM 本来就是最新的，重建纯属重复劳动。
 *     refresh：不重建的补偿——公式格只在整表渲染时求值，就地重算。
 *  ② takeOver（未落盘编辑的接管）：写回之后、宿主重渲染之前又敲了字（旧 DOM 还在、字进了旧实例的
 *     内存 grid 但还没轮到落盘），宿主这时带着旧源码来重渲染——不接管的话新表按旧源码建、随后的
 *     字敲在缺了前面几个字的表上，旧实例 blur 时的补交再被覆盖 → 丢字。接管 = 以旧实例的最新内容
 *     为准建表并代它落盘。 */
interface HostInstance {
        clean: { source: string; at: number } | null;
        live: () => boolean;
        refresh: () => void;
        /** 最近一次接管并代为落盘的源码（接管里的提交若让宿主同步重入处理器，重入的那一轮据此
         *  把自己登记成 clean——它建的表就是这份源码） */
        readonly handedOver: string | null;
        /** 宿主带着 incoming 源码重渲染：本实例有比它更新的未落盘编辑 → 落盘并返回最新源码；否则 null */
        takeOver: (incoming: string) => string | null;
}
const hostInstances = new WeakMap<HTMLElement, HostInstance>();
const CLEAN_SKIP_MS = 1000;
const sameSource = (a: string, b: string): boolean => a === b || normSourceForRestore(a) === normSourceForRestore(b);

/** 判断元素是否是内部临时输入法承接元素（.vt-ime-sink） */
export function isImeSinkElement(el: Element | null | undefined): boolean {
        return !!el && !!el.classList?.contains('vt-ime-sink');
}

/** 连续输入节流落盘是否应因 IME 拼字或拼字刚结束的保护窗口而延后 */
export function shouldDeferInputCommit(isComposing: boolean, inGrace: boolean): boolean {
        return isComposing || inGrace;
}

/** 焦点仍在本表可编辑单元格（或内部 imeSink）内时，是否挂起定时 replaceRange 自动落盘。
 *  真机日志实锤：Windows 搜狗输入法在 Electron 124 中拼字全程不派发 keydown / composition* 事件，
 *  任何定时 replaceRange 都会重建表格 DOM 并把焦点丢到 BODY 约 100ms，吞掉开头字母甚至整词。
 *  期间每个字符仍实时投影到内存 grid（pendingDirty=true），改在离表/切视图/隐藏/手动保存/工具栏操作时落盘。 */
export function shouldHoldAutoSaveWhileEditing(opts: {
        force: boolean;
        focusInEditableCell: boolean;
        focusInImeSink: boolean;
}): boolean {
        if (opts.force) return false;
        return opts.focusInEditableCell || opts.focusInImeSink;
}

/** 行列移动/删除已原地改动 grid 后，旧 DOM td 的 dataset/闭包坐标不再对应新 grid；
 *  此时严禁把旧 td DOM 反向投影回 grid 或由失焦钩子二次提交（否则会把目标格覆写成原格内容）。 */
export function shouldProjectDomIntoGrid(gridStructureDirty: boolean): boolean {
        return !gridStructureDirty;
}

/** 指针落在表格与 Vtable 控件之外且不在文档编辑器（.cm-editor）内时（如点击顶部「阅读视图」按钮、
 *  标签栏、移动端导航栏或侧边栏），应在 Obsidian 切换视图/摘除 DOM 前先行落盘未提交编辑。
 *  打字期间不会触发此类 pointerdown，对 Windows 搜狗防吞字逻辑零影响。 */
export function shouldFlushOnOutsidePointer(opts: {
        inEditor: boolean;
        isVtableUi: boolean;
        isAnyTable: boolean;
}): boolean {
        return !opts.isVtableUi && !opts.isAnyTable && !opts.inEditor;
}

/** 系统剪贴板写入策略：
 *  Android WebView 下使用 ClipboardItem（含 Blob/HTML/自定义 MIME）会被 Obsidian Android 当成临时文件流
 *  ([[temp*.plain]])；改用原生 writeText 纯文本直接写入系统剪贴板（兼容所有外部应用与 Markdown 编辑器）。
 *  桌面/iPad 维持富文本 ClipboardItem。 */
export function resolveClipboardWriteStrategy(isAndroidApp: boolean): 'text-only' | 'rich' {
        return isAndroidApp ? 'text-only' : 'rich';
}

/** 系统剪贴板读取策略：Android 直接走 readText() 读系统纯文本（避免 clip.read()/ClipboardItem 失败）；
 *  桌面/iPad 维持富文本 clip.read() 优先、readText() 兜底。 */
export function resolveClipboardReadStrategy(isAndroidApp: boolean): 'text-only' | 'rich' {
        return isAndroidApp ? 'text-only' : 'rich';
}

/** 是否为手机端紧凑屏（平板/iPad 不缩减菜单高度，仅手机端默认只露出前两行并支持上下滑动） */
export function isCompactPhoneScreen(opts: {
        isPhone: boolean;
        isTablet: boolean;
        viewportW: number;
        viewportH: number;
}): boolean {
        if (opts.isTablet) return false;
        if (opts.isPhone) return true;
        return Math.min(opts.viewportW, opts.viewportH) < 600;
}

/** 计算紧凑菜单前 N 行的完整显示高度（含底内边距缓冲，确保不被截断） */
export function computeFirstRowsMaxHeight(opts: {
        rowBottoms: number[];
        containerTop: number;
        padBottom: number;
        maxViewportHeight: number;
        count?: number;
}): number {
        const count = Math.max(1, opts.count ?? 2);
        if (!opts.rowBottoms.length) return Math.max(80, opts.maxViewportHeight);
        const idx = Math.min(count, opts.rowBottoms.length) - 1;
        const raw = Math.ceil(opts.rowBottoms[idx] - opts.containerTop + opts.padBottom + 2);
        return Math.max(64, Math.min(raw, Math.max(64, opts.maxViewportHeight)));
}

/** 坐标点是否落在任一文本矩形内（带小量容差 pad） */
export function isPointInRects(
        rects: Array<{ left: number; top: number; right: number; bottom: number }>,
        x: number,
        y: number,
        pad = 4,
): boolean {
        for (const r of rects) {
                if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) {
                        return true;
                }
        }
        return false;
}

/** 双击/双触是否应进入单元格选中态：命中文字区域或双击前已有文字框选时严格禁止选中单元格 */
export function shouldSelectCellOnDoubleTap(opts: {
        hitText: boolean;
        hadTextSelectionBeforeTap: boolean;
}): boolean {
        return !opts.hitText && !opts.hadTextSelectionBeforeTap;
}

/** 紧凑浮层菜单视口钳制定位（默认优先放在选区下方，避开 iPadOS 系统编辑条） */
export function computePopoverMenuPos(opts: {
        anchorRect: { left: number; top: number; right: number; bottom: number };
        menuW: number;
        menuH: number;
        viewportW: number;
        viewportH: number;
        preferBelow?: boolean;
        margin?: number;
        gap?: number;
}): { left: number; top: number } {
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

        let top: number;
        if (preferBelow) {
                top = fitsBelow ? belowTop : (fitsAbove ? aboveTop : belowTop);
        } else {
                top = fitsAbove ? aboveTop : (fitsBelow ? belowTop : aboveTop);
        }
        const maxTop = Math.max(margin, opts.viewportH - opts.menuH - margin);
        top = Math.round(Math.max(margin, Math.min(top, maxTop)));
        return { left, top };
}

/** 移动端框选后是否自动弹出紧凑菜单 */
export function shouldAutoOpenSelectionMenu(opts: {
        isMobileOrTablet: boolean;
        isComposing: boolean;
        hasRange: boolean;
        rangeKey: string;
        lastDismissedKey: string | null;
        menuAlreadyOpenForKey: string | null;
}): boolean {
        if (!opts.isMobileOrTablet || opts.isComposing || !opts.hasRange || !opts.rangeKey) return false;
        if (opts.lastDismissedKey === opts.rangeKey) return false;
        if (opts.menuAlreadyOpenForKey === opts.rangeKey) return false;
        return true;
}

/** 是否在系统剪贴板 ClipboardItem 中附加自定义 `web ` MIME。
 *  Android WebView 下附带自定义 `web ` 类型会导致剪贴板暴露为临时文件流（Obsidian 粘成 [[temp*.plain]]），
 *  故 Android 上仅写标准 text/plain + text/html Blob。 */
export function shouldIncludeCustomClipboardMime(isAndroidApp: boolean): boolean {
        return !isAndroidApp;
}

/** 判断焦点是否已被用户主动移离本表（供 tryInitialFocus 使用）。
 *  核心修复：临时 .vt-ime-sink 是插件自己的输入法承接元素，绝不能判定为“用户移走了焦点”，
 *  否则保存重建期间只要首键落入 imeSink 就会死锁：焦点永久困在不可见 2x2 div、光标消失且浮窗残留。 */
export function shouldTreatAsUserMovedFocusAway(opts: {
        holder: HTMLElement | null;
        table: HTMLElement;
        isStealLike: boolean;
        isImeSink: boolean;
        msSinceOutsidePointer: number;
}): boolean {
        if (!opts.holder || !opts.holder.isConnected) return false;
        if (opts.table.contains(opts.holder)) return false;
        if (opts.isImeSink) return false;
        if (opts.holder.closest('.vt-bar, .vt-bottom-bar, .vt-c-strip, .vt-a-strip, .vt-pop-menu')) return false;
        if (!opts.isStealLike) return true;
        return opts.msSinceOutsidePointer < 2000;
}

/** D2 劫持分支 100ms 后焦点仍未归位、即将退出 wysiwyg 回显示态时，是否应同步收起浮窗与编辑态 */
export function shouldHideToolbarOnD2Timeout(opts: {
        tableConnected: boolean;
        focusInTable: boolean;
        focusInImeSink: boolean;
        hasSelection: boolean;
        popupOpen: boolean;
        uiClick: boolean;
        restorePending: boolean;
}): boolean {
        return opts.tableConnected
                && !opts.focusInTable
                && !opts.focusInImeSink
                && !opts.hasSelection
                && !opts.popupOpen
                && !opts.uiClick
                && !opts.restorePending;
}

/** 焦点恢复空窗的按键截留（兜底）：宿主换了新容器等情况下重建不可避免，从旧 td 被摘除到新 td
 *  获得焦点之间 document.activeElement 是 body，这期间的 keydown 会被直接吞掉。
 *  窗口内把可编辑按键先截下来，焦点放回后补发（wysiwyg.replayKeys）。指针一点到别处即作废。 */
let focusRestoreArmed = false;
let focusRestoreArmTimer: number | null = null;
const pendingKeys: string[] = [];
/** 输入法承接元素：空窗里只接一次合成。合成进行中不搬（等它收尾），焦点回到编辑格时原子搬入 */
let imeSink: HTMLDivElement | null = null;
let imeSinkComposing = false;
let imeSinkSafetyTimer: number | null = null;
let pendingImeTransfer: { run: (text: string) => void; timer: number } | null = null;
const IME_SINK_SAFETY_MS = 5000;

const clearPendingImeTransfer = () => {
        if (pendingImeTransfer) {
                window.clearTimeout(pendingImeTransfer.timer);
                pendingImeTransfer = null;
        }
};
const clearImeSinkSafetyTimer = () => {
        if (imeSinkSafetyTimer !== null) {
                window.clearTimeout(imeSinkSafetyTimer);
                imeSinkSafetyTimer = null;
        }
};
const removeImeSink = () => {
        clearImeSinkSafetyTimer();
        imeSinkComposing = false;
        if (imeSink) {
                const sink = imeSink;
                imeSink = null;
                sink.textContent = '';
                sink.remove();
        }
};
const armImeSinkSafetyTimer = () => {
        clearImeSinkSafetyTimer();
        imeSinkSafetyTimer = window.setTimeout(() => {
                imeSinkSafetyTimer = null;
                imeSinkComposing = false;
                if (pendingImeTransfer) {
                        const text = imeSink?.textContent ?? '';
                        const transfer = pendingImeTransfer;
                        clearPendingImeTransfer();
                        removeImeSink();
                        transfer.run(text);
                } else if (!focusRestoreArmed) {
                        removeImeSink();
                }
        }, IME_SINK_SAFETY_MS);
};
const setPendingImeTransfer = (run: (text: string) => void) => {
        clearPendingImeTransfer();
        const timer = window.setTimeout(() => {
                if (!pendingImeTransfer) return;
                const text = imeSink?.textContent ?? '';
                const transfer = pendingImeTransfer;
                clearPendingImeTransfer();
                removeImeSink();
                transfer.run(text);
        }, IME_SINK_SAFETY_MS);
        pendingImeTransfer = { run, timer };
};

const refreshPendingImeTransferTimer = () => {
        if (!pendingImeTransfer) return;
        window.clearTimeout(pendingImeTransfer.timer);
        pendingImeTransfer.timer = window.setTimeout(() => {
                if (!pendingImeTransfer) return;
                const text = imeSink?.textContent ?? '';
                const transfer = pendingImeTransfer;
                clearPendingImeTransfer();
                removeImeSink();
                transfer.run(text);
        }, IME_SINK_SAFETY_MS);
};

const disarmFocusRestore = () => {
        focusRestoreArmed = false;
        pendingKeys.length = 0;
        if (focusRestoreArmTimer !== null) {
                window.clearTimeout(focusRestoreArmTimer);
                focusRestoreArmTimer = null;
        }
        // 不得把焦点永久遗留在不可见的 .vt-ime-sink 中：没有进行中的合成或交接任务时立即清理
        if (imeSink && !imeSinkComposing && !pendingImeTransfer) {
                if (document.activeElement === imeSink) removeImeSink();
                else drainImeSink();
        }
};
const armFocusRestore = () => {
        focusRestoreArmed = true;
        if (focusRestoreArmTimer !== null) window.clearTimeout(focusRestoreArmTimer);
        focusRestoreArmTimer = window.setTimeout(disarmFocusRestore, 1500); // 迟迟不恢复：放弃，别截留无关按键
};
let focusNetInstalled = false;
/** 截留判定（document 级网与游离 td 的 sink 共用）：可编辑键才截，输入法合成中不截 */
const netCapture = (e: KeyboardEvent): boolean => {
        if (!focusRestoreArmed || e.isComposing) return false;
        const k = e.key;
        const printable = k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
        if (!printable && k !== 'Backspace' && k !== 'Delete' && k !== 'Enter') return false;
        if (pendingKeys.length < 32) pendingKeys.push(k);
        return true;
};
const installFocusNet = () => {
        if (focusNetInstalled) return;
        focusNetInstalled = true;
        document.addEventListener('keydown', (e) => {
                if (document.activeElement !== document.body) return; // 焦点在别处：不是空窗
                // 2026-12-20 用户线索「刚保存完迅速开打下一串，开头被吞」（Windows 中文输入）：
                // 保存重建的空窗里，普通按键有下面的截留补发保护；输入法合成的首键（Process / 229）
                // 不截也没法「补发」——直接被吞。给它一个承接用的可编辑元素接住这次合成，
                // 焦点回到格子后把承接到的文字搬进去（见 flushPendingKeys / pendingImeTransfer）
                if (focusRestoreArmed && (e.key === 'Process' || compatKeyCode(e) === 229)) { focusImeSink(); return; }
                if (netCapture(e)) {
                        e.preventDefault();
                        e.stopPropagation();
                }
        }, true);
        // 焦点还挂在已被摘除的旧 td 上（内核延迟归还 body）：keydown 只到得了 td 自己，从那里接进来；
        // 若此刻是输入法首键（Process / 229），同样转入 imeSink 避免首字母直接丢失
        detachedKeySink.push = (e: KeyboardEvent): boolean => {
                if (focusRestoreArmed && (e.key === 'Process' || compatKeyCode(e) === 229)) {
                        focusImeSink();
                        return false;
                }
                return netCapture(e);
        };
        document.addEventListener('pointerdown', () => {
                clearPendingImeTransfer();
                if (focusRestoreArmed) disarmFocusRestore();
                if (imeSink && document.activeElement === imeSink) removeImeSink();
        }, true);
};
const drainImeSink = (targetTd?: HTMLElement) => {
        if (!imeSink || imeSinkComposing || document.activeElement === imeSink) return;
        const text = imeSink.textContent ?? '';
        const td = targetTd ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
        removeImeSink();
        if (text && td && td.instanceOf(HTMLElement) && td.tagName === 'TD' && isWysiwyg(td)) {
                if (!insertCommittedText(td, text)) replayKeys(td, [...text]);
        }
};
const focusImeSink = () => {
        const existing = imeSink && imeSink.isConnected ? imeSink : null;
        if (!existing) {
                imeSink = document.body.createDiv({ cls: 'vt-ime-sink', attr: { contenteditable: 'true' } });
                imeSink.addEventListener('compositionstart', () => {
                        imeSinkComposing = true;
                        armImeSinkSafetyTimer();
                        refreshPendingImeTransferTimer();
                });
                imeSink.addEventListener('compositionupdate', () => {
                        armImeSinkSafetyTimer();
                        refreshPendingImeTransferTimer();
                });
                imeSink.addEventListener('compositionend', (e) => {
                        imeSinkComposing = false;
                        clearImeSinkSafetyTimer();
                        const text = imeSink?.textContent || e.data || '';
                        if (pendingImeTransfer) {
                                const transfer = pendingImeTransfer;
                                clearPendingImeTransfer();
                                removeImeSink();
                                transfer.run(text);
                                return;
                        }
                        if (focusRestoreArmed) {
                                // 重建尚未到达 tryInitialFocus：保留文字在 sink 内，等新格就绪立即搬入；
                                // 同时挂安全定时器，防止永无新格时焦点滞留
                                armImeSinkSafetyTimer();
                                return;
                        }
                        drainImeSink();
                        if (imeSink) removeImeSink();
                });
                imeSink.addEventListener('input', () => {
                        if (!imeSinkComposing && document.activeElement !== imeSink) drainImeSink();
                });
        } else if (!imeSinkComposing && !existing.textContent) {
                // 仅在无进行中合成且无待搬运文本时才清空，避免二次 Process 键擦掉前几个字母
                existing.textContent = '';
        }
        if (document.activeElement !== imeSink) imeSink?.focus();
};

/** 焦点已放回格子：把空窗里截留的按键补发进去（见 installFocusNet），再搬入输入法承接到的文字 */
const flushPendingKeys = (td: HTMLElement) => {
        if (!focusRestoreArmed && !pendingKeys.length && !imeSink) return;
        const keys = pendingKeys.splice(0, pendingKeys.length);
        clearPendingImeTransfer();
        disarmFocusRestore();
        if (keys.length) replayKeys(td, keys);
        drainImeSink(td);
};

/** 2026-12-14「换行等操作后退出编辑状态」：焦点进了格子但文字选区没落进去（被复位到表格外层
 *  容器上）→ 浏览器认为无处可插，之后的键入被静默吞掉，表象就是「退出了编辑状态」。
 *  首次点击进入、写回重建后恢复焦点都会出现（实测桌面环境必现，不止换行一种操作）。
 *  下一帧复核：焦点仍在本格且选区不在格内 → 重放一次光标放置；
 *  选区已在格内（用户已点选好位置）→ 不动，绝不覆盖用户的光标；
 *  IME 拼字中不动（避免 removeAllRanges 打断正在进行的拼音合成） */
function reassertCaretNextFrame(td: HTMLElement, place: () => void): void {
        window.requestAnimationFrame(() => {
                if (!td.isConnected || document.activeElement !== td) return;
                if (isImeBusyCell(td)) return;
                const sel = window.getSelection();
                if (sel && sel.rangeCount && td.contains(sel.getRangeAt(0).startContainer)) return;
                place();
        });
}

/** 被动重渲染焦点回退登记（2026-10-30 场景8）：td focus 时登记；被 CM/内核挪走焦点后
 *  重渲染（reviveRC 记不到）时回退恢复。真离表（blur 正常收尾/表外 pointerdown）清除/拦截 */
let lastTableFocus: { host: HTMLElement; r: number; c: number; at: number; off: number | null; end: number | null } | null = null;
/** 最近一次点表外时刻（onOutsidePointer 登记）：表外点击若引发光标离开代码块的 widget 重建，
 *  回退登记不得把焦点抢回来 */
let lastOutsidePointerAt = 0;

/** 焦点落点是否"劫持形态"（CM/内核挪移焦点，非用户离表意图）——blur 收尾判定用：
 *  无落点/body、内部 .vt-ime-sink，或落在本表之外的编辑器内部（cm-content/cm-editor 等）。
 *  本表内元素、浮窗/菜单/弹窗/侧栏按钮等真实目的地都返回 false（走正常收尾） */
function isStealLikeFocus(dest: HTMLElement | null, tableHost: HTMLElement): boolean {
        // 浮窗 C/A 弹出条存续期间，焦点进色号输入框/字号滑条是工具条交互，不是离表
        if (document.body.dataset.vtPopupOpen === '1' && dest?.closest?.('.vt-c-strip, .vt-a-strip')) return false;
        if (isImeSinkElement(dest)) return true;
        if (!dest || dest === document.body) return true;
        if (tableHost.contains(dest)) return false;
        return !!dest.closest?.('.cm-editor');
}

/** 最近一次触摸滚动的时刻：iOS WKWebView 已知死锁——程序性写 scrollTop 撞上触摸
 *  惯性滚动会令触摸滚动永久失效（"页面划不动、重启才恢复"）。restore 写入前必须确认
 *  触摸已静默足够久，绝不与惯性滚动竞争 */
let lastTouchScrollAt = 0;
if (typeof document !== 'undefined') {
        const markTouch = () => { lastTouchScrollAt = Date.now(); };
        document.addEventListener('touchstart', markTouch, { passive: true, capture: true });
        document.addEventListener('touchmove', markTouch, { passive: true, capture: true });
        document.addEventListener('touchend', markTouch, { passive: true, capture: true });
        document.addEventListener('touchcancel', markTouch, { passive: true, capture: true });
}

/** bug4：写回前记录表格在滚动容器内的视口偏移，重渲染稳定后按锚点还原滚动位置 */
let pendingScrollAnchor: {
        host: HTMLElement;
        scroller: HTMLElement;
        scrollTop: number;
        offsetTop: number;
        expires: number;
} | null = null;

/** writeBack 前调用：记录当前滚动锚点 */
export function noteScrollAnchor(el: HTMLElement) {
        // 实时预览滚在 .cm-scroller；阅读模式滚在预览视图
        const scroller = (el.closest<HTMLElement>('.cm-scroller')
                ?? el.closest<HTMLElement>('.markdown-preview-view, .markdown-reading-view'));
        if (!scroller) return;
        pendingScrollAnchor = {
                host: el,
                scroller,
                scrollTop: scroller.scrollTop,
                offsetTop: el.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
                // 重渲染管线（含大文档/多表）可能持续数秒，放宽到 6s
                expires: Date.now() + 6000,
        };
}

/** 预约下一次渲染的 vtable 自动聚焦到指定单元格（用于「创建 vtable」后直接进入 A1 编辑）。
 *  expectSource：创建命令传入新代码块源文本——多表文档里其它 vtable 重渲染时不得偷走此请求。
 *  createdAt：同源撞车防线——新建表源文本固定，文档中已存在的同内容表格（如此前创建的空表）
 *  会与其源文本完全相同；只有请求发出之后构建的表格才允许消费，创建前渲染过的旧表一律不认 */
export function requestInitialFocus(r: number, c: number, expectSource?: string) {
        pendingFocusRestore = { r, c, caretAtEnd: false, expires: Date.now() + 2500, expectSource, createdAt: Date.now() };
        startFocusPoll();
}

/* ===== 创建后聚焦：轮询兜底 =====
 *  renderBlock 内的消费路径有时序盲区：CM 渲染 code block 时可能重建 widget（连渲两轮），
 *  第一轮消费请求后其 DOM 被丢弃——"挂回"依赖下一次 renderBlock，但 widget 重建不重跑
 *  markdown processor，请求会挂到过期（症状：创建后光标一直停在表格上方）。
 *  轮询器不依赖 renderBlock 再次执行：检查"构建登记表"里源匹配且在请求发出后构建的表格，
 *  就绪即聚焦。不变量：pendingFocusRestore 挂着 = 聚焦任务未完成。
 *  为什么登记表而非"最新一张"（latest）：同源撞车——新建空表源文本固定，下方已存在的
 *  同内容表格若渲染得更晚，"最新"就会被它冒领，光标跳进别的表格；改取"请求后构建的
 *  同源表格中最早构建者"（新插入块所在 section 最先重渲，几乎必然先于下方表格）。 */
type FocusRunnerEntry = {
        source: string;
        /** 该表格 renderBlock 开始构建的时刻（>= 请求 createdAt 才有资格消费创建请求） */
        buildAt: number;
        runner: (r: number, c: number, caretAtEnd: boolean, textOffset: number | null) => boolean;
};
const focusRunnerLog: FocusRunnerEntry[] = [];
const FOCUS_RUNNER_LOG_MAX = 12;
let focusPollTimer: number | null = null;

function startFocusPoll() {
        if (focusPollTimer !== null) return;
        focusPollTimer = window.setInterval(() => {
                const req = pendingFocusRestore;
                if (!req || req.expires === undefined || Date.now() > req.expires) {
                        if (focusPollTimer !== null) { window.clearInterval(focusPollTimer); focusPollTimer = null; }
                        return;
                }
                if (req.expectSource === undefined) return;
                // 同源撞车防线：创建请求只认"请求发出后构建"的同源表格；多张匹配取最早构建者
                let cand: FocusRunnerEntry | null = null;
                for (const ent of focusRunnerLog) {
                        if (ent.source !== req.expectSource) continue;
                        if (req.createdAt !== undefined && ent.buildAt < req.createdAt) continue;
                        if (!cand || ent.buildAt < cand.buildAt) cand = ent;
                }
                if (!cand) return;
                if (cand.runner(req.r, req.c, req.caretAtEnd, req.textOffset ?? null)) {
                        pendingFocusRestore = null;
                        if (focusPollTimer !== null) { window.clearInterval(focusPollTimer); focusPollTimer = null; }
                }
        }, 100);
}

export function getActiveTableController(): TableController | null {
        // 优先聚焦控制器；无焦点但存在选框选区时回退到选区所属表格（侧栏命令按钮场景）
        return activeController ?? selectionOwner;
}

/** 当前持有选框选区的表格控制器（选区在、焦点不在时供命令使用） */
let selectionOwner: TableController | null = null;

/* ===== 重渲染视觉冻结（防"闪一下"） =====
 * 写回/勾选/拖动落定都走 onCommit → Obsidian replaceRange → processor 重跑：
 * 旧表先被 empty 清掉、新表稍后才插入，中间的空档在 iPad 上肉眼可见（"拖动松手后闪一下"）。
 * 做法：渲染前把旧容器克隆成 fixed 死快照盖在原位，新内容就绪后移除——
 * 过渡期用户看到的是静止的旧画面（位置尺寸一致），切换无空档。 */
const ghostMap = new WeakMap<HTMLElement, HTMLElement>();

function clearVisualSnapshot(el: HTMLElement) {
        const g = ghostMap.get(el);
        if (g) { g.remove(); ghostMap.delete(el); }
}

function preserveVisualSnapshot(el: HTMLElement) {
        clearVisualSnapshot(el); // 上一轮快照仍在（CM 连渲两轮）→ 新一轮已就绪，直接清
        if (!el.isConnected) return;
        const old = el.firstElementChild as HTMLElement | null;
        if (!old || !old.classList.contains('vtable-container')) return;
        const r = old.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return;
        const ghost = old.cloneNode(true) as HTMLElement;
        ghost.classList.add('vt-ghost');
        ghost.setAttribute('aria-hidden', 'true');
        // 拖动幽灵快照的定位样式：clone 副本自身无 inline 样式，逐条设置等价原写法
        for (const [p, v] of [
                ['position', 'fixed'], ['left', `${r.left}px`], ['top', `${r.top}px`],
                ['width', `${r.width}px`], ['height', `${r.height}px`], ['margin', '0'],
                ['z-index', '999'], ['pointer-events', 'none'], ['overflow', 'hidden'],
                ['background', 'var(--background-primary, #ffffff)'],
        ] as const) ghost.style.setProperty(p, v);
        document.body.appendChild(ghost);
        ghostMap.set(el, ghost);
        window.setTimeout(() => clearVisualSnapshot(el), 600); // 兜底（正常由渲染完成回调清除）
}

export function renderBlock(
        source: string,
        el: HTMLElement,
        toolbar: Toolbar,
        settings: VtSettings,
        sourcePath: string,
        resolveImage: (linkText: string) => string | null,
        onCommit: (newSource: string) => void,
        onConvertToMd: (grid: Grid) => void,
        onConvertToHtml: (grid: Grid) => void,
        onExitTable: (direction: -1 | 1) => void,
        onPickColor: (initial: string, cb: (color: string | null) => void) => void,
        onOpenLink: (linkText: string) => void,
        obsidianCommand: (cmdId: string) => { name: string; run: () => void } | null,
        onConvertToChart: (elHost: HTMLElement) => void,
) {
        installFocusNet();
        // 本轮是否按"接管代为落盘的源码"建表（建好后登记 clean：宿主为那次落盘再跑处理器时沿用不重建）
        let builtFromHandover = false;
        // 必须排在一切之前——此刻旧 DOM（连同正在编辑的 td）还原封不动地在 el 里
        {
                const inst = hostInstances.get(el);
                // ① 自己刚写回的内容引起的重渲染：源码一致、实例仍在 → 沿用，不重建
                // 2026-12-21 用户报「下一串拼音打到一半，开头几个字母被吞、后面的还在预览区」：
                // 宿主自己重跑处理器（自动保存等）时若已过沿用窗口，下面会「按内存最新内容重建」——
                // 拼字中的拼音字母此刻已在内存里，重建会摘掉正在拼字的格子、打断合成。拼字期间一律沿用
                const composingNow = !!inst && isComposingWithin(el);
                if (inst?.clean && (Date.now() - inst.clean.at < CLEAN_SKIP_MS || composingNow) && el.isConnected && inst.live()
                        && sameSource(inst.clean.source, source)) {
                        pendingFocusRestore = null; // 没有重建，焦点从未离开
                        disarmFocusRestore();
                        inst.refresh();
                        return;
                }
                // 拼字进行中（输入法合成未结束）：宿主此刻重跑处理器一律沿用不重建——
                // 下面「按内存最新内容重建」会把拼到一半的拼音当正式内容固化、打断合成
                //（2026-12-22 用户换输入法对照实锤：微软拼音下丢的字母被直接固化进格、其余仍在预览）
                if (composingNow && inst && el.isConnected && inst.live()) {
                        pendingFocusRestore = null; // 没有重建，焦点从未离开
                        disarmFocusRestore();
                        inst.refresh();
                        return;
                }
                // ② 旧实例还有更新的未落盘编辑 → 以它为准建表（否则那几个字会被旧源码吞掉）
                if (inst) {
                        const newest = inst.takeOver(source);
                        // 接管里的提交若让宿主同步重入了处理器：那一轮已按最新源码建好，本轮作废
                        if (hostInstances.get(el) !== inst) return;
                        if (newest != null) { source = newest; builtFromHandover = true; }
                        else if (inst.handedOver != null && sameSource(inst.handedOver, source)) builtFromHandover = true;
                }
        }
        /** 有编辑写进了内存 grid 但还没落盘（blur 时容器只是被隐藏而非摘除的场景）。
         *  任何一次提交写的都是整张 grid → 提交即清（见 takeOver：true = 内存里有文件上没有的内容） */
        let pendingDirty = false;
        /** moveCol/moveRow/deleteRow 原地修改 grid 后置 true：旧 DOM td 坐标已失效，
         *  禁止 blur/flush/takeOver 再把旧 DOM 投影进新 grid 或触发二次提交 */
        let gridStructureDirty = false;
        /** 问题1：最近一次已写回文件的源码——逐字落盘据此去重（内容未变不重渲染） */
        let lastCommittedSource = source;
        // 带焦点恢复请求的提交（逐字落盘 / 行列操作 / 结构按钮…）都会在重建期间出现焦点空窗
        //（旧 td 被摘、新 td 尚未聚焦）→ 统一在提交出口武装按键截留兜底（见 installFocusNet）
        {
                const rawCommit = onCommit;
                onCommit = (out: string) => {
                        // 先清后交：宿主的处理器可能在 replaceRange 里同步重入，重入时本实例须已是干净状态
                        pendingDirty = false;
                        lastCommittedSource = out;
                        if (pendingFocusRestore) armFocusRestore();
                        rawCommit(out);
                };
        }
        // 本轮构建开始时刻：创建请求消费校验用它区分"请求前已存在的表格"与"请求后新构建的表格"
        const renderStart = Date.now();
        // 本次渲染的身份（排序流程跨重渲染续接用；el 每轮都是新的，不能当身份）
        const renderId = ++renderSeq;
        // 被动重渲染焦点恢复（2026-10-30）：CM 装饰重建等场景 postProcessor 重跑时，此前焦点在
        // 本表内 → el.empty() 后 td 脱离、focus 落 body、浮窗被 hideIfStale 收走且无人恢复 →
        // "点两次单元格浮窗消失"。此处记录焦点格坐标，渲染完成后放回同格（浮窗/编辑态随
        // focus 事件自然恢复）。仅认同一宿主 el 内的焦点——切视图/预览时宿主整体替换
        //（新 el 不含旧焦点），自然跳过；程序性恢复（pendingFocusRestore）在渲染尾部优先消费。
        // 光标位置一并记下：只放回同格的话光标会跳到格首（打字中途的被动重渲染 = 下一字敲到格首）
        let reviveRC: { r: number; c: number; off: number | null; end: number | null } | null = null;
        {
                const ae0 = document.activeElement;
                if (ae0 instanceof HTMLElement && el.contains(ae0)) {
                        const td0 = ae0.closest('td') as HTMLElement | null;
                        if (td0) {
                                // tdCoords 定义在本函数更后方（TDZ），此处内联同逻辑解析 dataset 坐标
                                const r0 = parseInt(td0.dataset.vtR ?? '-1', 10);
                                const c0 = parseInt(td0.dataset.vtC ?? '-1', 10);
                                if (r0 >= 0 && c0 >= 0) {
                                        reviveRC = { r: r0, c: c0, off: null, end: null };
                                        if (isWysiwyg(td0)) {
                                                const sr0 = selectionSourceRange(td0);
                                                if (sr0) reviveRC = { r: r0, c: c0, off: sr0.a, end: sr0.b };
                                                else {
                                                        const off0 = caretTextOffsetInTd(td0);
                                                        if (off0 != null) reviveRC = { r: r0, c: c0, off: off0, end: null };
                                                }
                                        }
                                }
                        }
                }
        }
        preserveVisualSnapshot(el);
        el.empty();
        el.classList.add('vtable-container');
        // 官方审查优化：替代 CSS :has(table.vt)——渲染时给宿主代码块容器加类，避免 :has 的选择器失效开销
        el.closest('.cm-embed-block')?.addClass('vt-embedded');

        // bug1：浮窗引用的格已脱离 DOM（重渲染/切标签页/焦点元素被摘除时 blur 不触发）→ 立即隐藏
        // （排序回灌请求是长期的，不再用它挡 hide；浮窗随焦点恢复自然重挂）
        if (!pendingFocusRestore) toolbar.hideIfStale();

        const data = parseSource(source);
        const grid = data.rows;

        const modeBar = new ModeSwitcher(el);
        const wrap = el.createDiv({ cls: 'vt-table-wrap' });

        // 图表模板检测（需求 2026-10-17）：首行任一列出现 vbarchart / vline / vpie（数量不限）
        // → 表格外右下角贴"转换为图表"小按钮（仅图标），点击等效转换命令但无需跳出表格。
        // 按钮挂 document.body + fixed（照 edge-bar 先例：el 内 absolute/fixed 会被
        // .cm-embed-block 的 overflow/contain 裁剪——按钮"从未出现"同源根因）；rAF 轮询同步位置。
        const hasChartHeader = (grid[0] ?? []).some(
                (c) => (c?.t ?? '').trim() === 'vbarchart' || (c?.t ?? '').trim() === 'vline' || (c?.t ?? '').trim() === 'vpie',
        );
        if (hasChartHeader) {
                const chartUid = `u${Math.random().toString(36).slice(2, 10)}`;
                el.dataset.vtChartUid = chartUid;
                const chartBtn = document.body.createDiv({ cls: 'vt-chart-btn' });
                chartBtn.dataset.vtUid = chartUid;
                chartBtn.setAttribute('aria-label', t('转换为图表', 'Convert to chart'));
                setIcon(chartBtn, 'bar-chart-3');
                chartBtn.addEventListener('click', (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        onConvertToChart(el);
                });
                const placeChartBtn = () => {
                        const wr = wrap.getBoundingClientRect();
                        // 表格完全离开视口（上下滑动滚出）→ 隐藏；回到视口内 → 恢复常显
                        const offscreen = wr.bottom < -4 || wr.top > window.innerHeight + 4 || wr.right < -4 || wr.left > window.innerWidth + 4;
                        chartBtn.classList.toggle('vt-chart-hidden', offscreen);
                        if (offscreen) return;
                        // 钳进文档区（编辑器滚动容器 rect，同 drag.ts 把手钳制基准），不贴 app 顶/底栏
                        const scroller = el.closest<HTMLElement>('.cm-scroller');
                        const docTop = scroller ? scroller.getBoundingClientRect().top : 0;
                        const docBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
                        // 右下角外贴 6px；贴近视口边缘时内收，保证可点
                        chartBtn.style.left = `${Math.round(Math.min(wr.right + 6, window.innerWidth - 32))}px`;
                        chartBtn.style.top = `${Math.round(Math.min(Math.max(wr.bottom - 26, docTop), docBottom - 28))}px`;
                };
                let disconnectedFrames = 0;
                const chartTick = () => {
                        // 宿主被新渲染替换（新渲染设了新 uid）→ 旧按钮销毁、链终止（新按钮有自己的链）
                        if (chartBtn.dataset.vtUid !== (el.dataset.vtChartUid ?? '')) {
                                chartBtn.remove();
                                return;
                        }
                        window.requestAnimationFrame(chartTick);
                        if (!el.isConnected) {
                                // 宿主短暂脱离（重渲染/CM 装饰重建/滚动）→ 只隐藏待复活，不删；
                                // 超约 10s 视为真销毁，链终止
                                chartBtn.classList.add('vt-chart-hidden');
                                disconnectedFrames++;
                                if (disconnectedFrames > 600) {
                                        chartBtn.remove();
                                        return;
                                }
                                return;
                        }
                        disconnectedFrames = 0;
                        // 自愈：宿主存活而按钮不在 DOM（曾被脱离期清理/外部移除）→ 挂回。
                        // 转换一张表会 replaceRange 使其它表行号位移、CM 重建装饰，
                        // 全文档按钮都靠这条自愈保活
                        if (!chartBtn.isConnected) document.body.appendChild(chartBtn);
                        placeChartBtn();
                };
                window.requestAnimationFrame(chartTick);
        }

        const table = wrap.createEl('table', { cls: 'vt' });
        // 表源码指纹：落盘重建后「跨重建的撤销栈」据此认领是同一张表（见 wysiwyg.stashUndoForRebuild）
        table.dataset.vtSrcKey = hashSource(source);
        const tbody = table.createEl('tbody');
        const hsBar = el.createDiv({ cls: 'vt-hs-bar' });
        hsBar.style.display = `none`;
        const hsTrack = hsBar.createDiv({ cls: 'vt-hs-track' });
        hsTrack.createDiv({ cls: 'vt-hs-thumb' });
        setupHsScrollBar(wrap, hsBar);

        // 任务2：中键按住/按下拖动横向平移宽表（auxclick 抑制自动滚动，pointer 事件统一鼠标）
        if (settings.enableMiddleDragScroll) {
                let midPan: { x: number; left: number } | null = null;
                wrap.addEventListener('pointerdown', (e) => {
                        if (e.button !== 1) return;
                        e.preventDefault();
                        midPan = { x: e.clientX, left: wrap.scrollLeft };
                        wrap.addClass('vt-mid-panning');
                        try { wrap.setPointerCapture(e.pointerId); } catch { /* 忽略无效指针 */ }
                });
                wrap.addEventListener('pointermove', (e) => {
                        if (!midPan) return;
                        e.preventDefault();
                        wrap.scrollLeft = midPan.left - (e.clientX - midPan.x);
                });
                const endMidPan = (e: PointerEvent) => {
                        if (!midPan) return;
                        midPan = null;
                        wrap.removeClass('vt-mid-panning');
                        try { wrap.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
                };
                wrap.addEventListener('pointerup', endMidPan);
                wrap.addEventListener('pointercancel', endMidPan);
                wrap.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
        }

        const cellMap: HTMLTableCellElement[][] = [];
        let focusedR = 0;
        let focusedC = 0;
        let editing = false;
        // 最近一次 flush 时光标所在的格与字符偏移（bug2：结构操作后光标留在原位置）
        let lastCaretRC: { r: number; c: number } | null = null;
        let lastCaretOffset: number | null = null;
        /** 最近一次 flush 时选区非折叠：记其终点（与 lastCaretOffset 组成 [a, b)）。
         *  问题2/3：浮窗给选中的文字上了格式之后，选区要跨重渲染原样留着 */
        let lastCaretEnd: number | null = null;

        /** 问题6：焦点落在本表浮窗的弹出条上（颜色输入框 / 字号滑条拿走了焦点）时，返回浮窗当前
         *  引用的格（须在本表内）。这是在用工具，不是离表——投影 / 落盘 / 光标登记都继续认这一格。 */
        const toolbarAnchorCell = (): HTMLElement | null => {
                if (document.body.dataset.vtPopupOpen !== '1') return null;
                const ae = document.activeElement;
                if (!(ae instanceof HTMLElement) || !ae.closest('.vt-c-strip, .vt-a-strip')) return null;
                const tc = toolbar.cellEl;
                return tc && tc.matches('td') && table.contains(tc) ? tc : null;
        };

        /** 当前格的光标 / 选区：非折叠文字选区 → {off: 起点, end: 终点}；折叠 → {off, end: null} */
        const captureCaret = (active: HTMLElement): { off: number; end: number | null } | null => {
                if (isWysiwyg(active)) {
                        const sr = selectionSourceRange(active);
                        if (sr) return { off: sr.a, end: sr.b };
                        const off = caretSourceOffset(active);
                        if (off != null) return { off, end: null };
                } else {
                        const off = caretTextOffsetInTd(active);
                        if (off != null) return { off, end: null };
                }
                // 问题6：焦点在浮窗弹出条的颜色输入框里时，文档选区落在输入框内、格内的读不到
                // → 用工具栏保存的快照（浮窗每应用一次格式都会把它更新成处理后的选区）
                if (toolbarAnchorCell() === active) {
                        const ss = toolbar.getSavedSel();
                        if (ss) return { off: ss.a, end: ss.b > ss.a ? ss.b : null };
                }
                return null;
        };

        /** 模块级焦点登记同步带上最新光标 / 选区偏移（函数尾部被动重渲染的回退链据此恢复光标位置，
         *  原来只放回同格 → 光标跳格首）。只认同一个 el 上同一格的登记 */
        const syncTableFocusCaret = (rr: number, cc: number) => {
                const f = lastTableFocus;
                if (f && f.host === el && f.r === rr && f.c === cc) {
                        f.off = lastCaretOffset;
                        f.end = lastCaretEnd;
                }
        };

        const flushActiveCell = () => {
                if (!shouldProjectDomIntoGrid(gridStructureDirty)) return;
                let active = document.activeElement as HTMLElement | null;
                if (!active?.matches('td') || !table.contains(active)) {
                        // 问题6：焦点在浮窗弹出条上 → 仍投影浮窗引用的那一格
                        active = toolbarAnchorCell();
                        // 显示态的格（非编辑态）不能投影：innerHTML 是渲染结果，不是源码
                        if (!active || !isWysiwyg(active)) return;
                }
                const rr = parseInt(active.dataset.vtR ?? '-1', 10);
                const cc = parseInt(active.dataset.vtC ?? '-1', 10);
                if (rr < 0 || cc < 0) return;
                // 先捕获光标偏移（此时 DOM 选区尚未被破坏）
                lastCaretRC = { r: rr, c: cc };
                const cap = captureCaret(active);
                lastCaretOffset = cap?.off ?? null;
                lastCaretEnd = cap?.end ?? null;
                syncTableFocusCaret(rr, cc);
                const html = normalizeCellHtml(stripRcHandles(isWysiwyg(active) ? projectSource(active) : active.innerHTML));
                // grid 域净化：\n 归一 <br>、锚点段零宽字符过滤（与 serialize 同规则，内存态即干净态）
                grid[rr][cc].t = normalizeCellNewlines(html);
        };

        /** 双链跳转入口：焦点还压在格内（未离焦）时，先把当前编辑内容提交再跳，
         *  否则跳转后内容仍停留在未 flush 的格 DOM 里，回来就丢了 */
        const handleOpenLink = (link: string) => {
                flushActiveCell();
                commit();
                onOpenLink(link);
        };

        /** 布局变化钩子（切阅读视图/分栏调整等）：提交未落盘的编辑。
         *  bug 修复：切阅读模式可能先把 widget 摘除再派布局事件——不能再拿 isConnected 当门，
         *  blur 已把编辑投影进 grid/pendingDirty，这里必须无条件落盘，否则内容只存在即将
         *  销毁的实例内存里（用户表现为"切阅读模式后刚才打的字没了"）。 */
        const flushCommit = () => {
                if (!shouldProjectDomIntoGrid(gridStructureDirty)) return;
                // 问题1：还挂着待落盘的逐字输入 → 立刻写，不等停顿节流窗口 / 连续拼字保护窗口
                flushInputCommit(true);
                if (table.isConnected) {
                        projectActiveCellNow(); // 兜底：焦点仍在本表时再投影一次
                        flushActiveCell(); // 焦点仍在本表（容器隐藏但元素可聚焦）→ 先同步内容
                        flushDiagZone();   // 斜分格 zone 编辑中（activeElement 非 td，flushActiveCell 不覆盖）
                } else if (document.activeElement instanceof HTMLElement && document.activeElement.matches('td')) {
                        // 容器已被摘除但 td 仍是 activeElement（切阅读模式的中间态）：
                        // flushActiveCell 的 table.contains 检查会挡住，这里按 data-vt-r/c 直接投影
                        const active = document.activeElement;
                        const rr = parseInt(active.dataset.vtR ?? '-1', 10);
                        const cc = parseInt(active.dataset.vtC ?? '-1', 10);
                        if (rr >= 0 && cc >= 0 && grid[rr]?.[cc]) {
                                const html = normalizeCellNewlines(normalizeCellHtml(stripRcHandles(isWysiwyg(active) ? projectSource(active) : active.innerHTML)));
                                if (grid[rr][cc].t !== html) { grid[rr][cc].t = html; pendingDirty = true; }
                        }
                }
                if (pendingDirty) {
                        pendingDirty = false;
                        commit();
                }
        };

        /** 斜分格：zone 仍是 activeElement 时（容器被隐藏但未失焦），把编辑内容写回 grid */
        const flushDiagZone = () => {
                const z = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                if (!z || !((z != null && z.instanceOf(Element))) || !z.classList.contains('vt-diag-zone') || !table.contains(z)) return;
                const td = z.closest<HTMLTableCellElement>('td');
                if (!td) return;
                const p = tdCoords(td);
                const cell = grid[p.r]?.[p.c];
                if (!isDiag(cell)) return;
                writeDiagZoneText(td, z); // focusout 没跑（未失焦）：手动暂存
                const aTxt = td.dataset.vtDiagA ?? cell.dg!;
                const bTxt = td.dataset.vtDiagB ?? cell.t;
                delete td.dataset.vtDiagA;
                delete td.dataset.vtDiagB;
                cell.dg = aTxt;
                cell.t = bTxt;
        };

        const commit = (keepFocus = false, caretAtEnd = false) => {
                if (keepFocus) {
                        const sameCell = lastCaretRC?.r === focusedR && lastCaretRC?.c === focusedC && lastCaretOffset != null;
                        pendingFocusRestore = {
                                r: focusedR, c: focusedC, caretAtEnd,
                                textOffset: sameCell ? lastCaretOffset : null,
                                textOffsetEnd: sameCell ? lastCaretEnd : null,
                        };
                }
                const out = serialize(data);
                // 落盘重建会清掉本格的撤销栈（2026-12-16「撤销命令无效」）：提交前转存，新格撤销时认领接回。
                // 只在焦点仍在本格时转存（blur 收尾的提交没有可撤销的编辑语境）
                {
                        const tdEl = cellMap[focusedR]?.[focusedC];
                        if (tdEl && tdEl.isConnected && document.activeElement === tdEl) {
                                stashUndoForRebuild(tdEl, hashSource(out), focusedR, focusedC);
                        }
                }
                lastCommittedSource = out; // 单一落盘漏斗：逐字提交据此去重
                onCommit(out);
        };

        /** 问题1：把当前编辑格的 DOM 投影进 grid（便宜、不触发重渲染）。
         *  每个输入字符都做一次 —— 这样即使宿主随后立刻摘除 widget（切阅读模式），
         *  内容也已在内存 grid 里，不再依赖"layout-change 时还能读到 td DOM"。
         *  上一版丢字的真正原因：layout-change 时 td 已被摘除，flushActiveCell 读不到 DOM。 */
        const projectActiveCellNow = () => {
                if (!shouldProjectDomIntoGrid(gridStructureDirty)) return;
                let active = document.activeElement as HTMLElement | null;
                if (!active?.matches('td') || !table.contains(active)) {
                        // 问题6：焦点在浮窗弹出条上（字号滑条拖动中）→ 仍投影浮窗引用的那一格
                        active = toolbarAnchorCell();
                        // 显示态的格不能投影（innerHTML 是渲染结果不是源码）
                        if (!active || !isWysiwyg(active)) return;
                }
                const rr = parseInt(active.dataset.vtR ?? '-1', 10);
                const cc = parseInt(active.dataset.vtC ?? '-1', 10);
                if (rr < 0 || cc < 0 || !grid[rr]?.[cc]) return;
                // 同步登记光标（commit(true) 的 pendingFocusRestore 依赖它重放光标）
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

        /** 问题1：把最新内容写回文件（重：会触发宿主重建本代码块）。
         *  只在输入停顿 INPUT_COMMIT_IDLE_MS 或连打满 INPUT_COMMIT_MAX_WAIT_MS 时执行，避免逐键整块重渲染。
         *  两个阈值都不宜小（2026-12-05 用户报"逐字快速输入 **123** 特别卡、丢星号"）：每落一次盘
         *  宿主就可能把整张表重建一次（换了新容器时躲不掉），打字中途每落一次就是一次可见卡顿——
         *  原来的 120ms / 600ms 让平均手速下每三五个字就重建一次，连打满 600ms 还会在手正快的
         *  时候强制重建。每个字符照旧即时进内存 grid，失焦 / 切视图 / 布局变化仍是立即落盘。 */
        const INPUT_COMMIT_IDLE_MS = 300;
        const INPUT_COMMIT_MAX_WAIT_MS = 1000;
        let inputCommitTimer: number | null = null;
        let inputCommitFirstAt = 0;
        const isFocusedInEditableCell = (): boolean => {
                const ae = document.activeElement;
                if (!(ae instanceof HTMLElement) || !table.contains(ae)) return false;
                const td = ae.matches('td') ? ae : ae.closest('td');
                if (!td) return false;
                return isWysiwyg(td) || ae.getAttribute?.('contenteditable') === 'true' || ae.isContentEditable === true;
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
                // 搜狗在 Windows Electron 中拼字期间无任何 keydown/composition* 事件，
                // 只要焦点还在单元格内就不做定时 replaceRange（否则 Obsidian 必重建表格并丢焦到 BODY ~100ms）。
                if (shouldHoldAutoSaveWhileEditing({ force, focusInEditableCell, focusInImeSink })) {
                        projectActiveCellNow();
                        inputCommitFirstAt = 0;
                        return;
                }
                // IME 拼字中（或非强制落盘且整表尚处 IME 按键 Process/229 / 连续打字活跃期）：
                // commit 的整块重渲染/replaceRange 可能会让 Obsidian 换新容器并摧毁下一串拼音会话
                // （搜狗丢开头 1-3 字母 / 微软拼音固化首字母）。期间每个字符仍实时投影进内存 grid，
                // 等用户真正停顿后（或失焦/切视图/隐藏页面强制落盘）再写回文件。
                const typingActive = inComp || isTypingActiveWithin(table);
                if (inComp || (!force && shouldDeferInputCommit(false, typingActive))) {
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
                        return; // 内容未变（纯光标移动）不重渲染
                }
                pendingDirty = false;
                // 先登记"写回后 DOM 已是最新"（见 cleanInstances）：宿主因这次写回重跑处理器时
                // 同一 el 上直接沿用本实例、不重建——不摘焦点、不卡顿。
                // 万一宿主换了新容器仍要重建：commit(true) 的恢复请求 + 提交出口武装的按键截留兜底
                markClean(next);
                commit(true);
        };
        const queueInputCommit = () => {
                if (!shouldProjectDomIntoGrid(gridStructureDirty)) return;
                projectActiveCellNow(); // 每字符：先进内存 grid（不重渲染）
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
                if (inputCommitFirstAt === 0) inputCommitFirstAt = now;
                const defer = shouldDeferInputCommit(inComp, isTypingActiveWithin(table));
                if (!defer && now - inputCommitFirstAt >= INPUT_COMMIT_MAX_WAIT_MS) { flushInputCommit(false); return; } // 非打字活跃路径（如滑条）保留最长等待
                if (inputCommitTimer != null) window.clearTimeout(inputCommitTimer);
                const delay = defer ? getDeferDelayMs(table, INPUT_COMMIT_IDLE_MS) : INPUT_COMMIT_IDLE_MS;
                inputCommitTimer = window.setTimeout(() => {
                        inputCommitTimer = null;
                        flushInputCommit(false);
                }, delay);
        };

        /** 结构操作后设置聚焦恢复目标：坐标平移 (dr,dc)；resetCaret 时光标落格首（内容已变的格） */
        const applyFocusRestore = (dr: number, dc: number, resetCaret: boolean) => {
                // 问题6：焦点在本表浮窗的弹出条上（字号滑条 / 颜色输入框）不算离表——
                // 提交后的重渲染要把焦点放回格子，而不是让表格就此失焦
                if (!table.contains(document.activeElement) && !toolbarAnchorCell()) {
                        pendingFocusRestore = null;
                        return;
                }
                const sameCell = !resetCaret
                        && dr === 0 && dc === 0
                        && lastCaretRC?.r === focusedR && lastCaretRC?.c === focusedC
                        && lastCaretOffset != null;
                pendingFocusRestore = {
                        r: focusedR + dr,
                        c: focusedC + dc,
                        caretAtEnd: false,
                        textOffset: sameCell ? lastCaretOffset : null,
                        textOffsetEnd: sameCell ? lastCaretEnd : null,
                };
        };

        /** 批量行列增删后的聚焦坐标平移（delta 以原始坐标描述，删除所在行/列返回 -1 → 落到顶替行、重置光标） */
        const shiftRestore = (
                deltasR: Array<{ at: number; d: number }> | undefined,
                deltasC: Array<{ at: number; d: number }> | undefined,
                resetCaret = false,
        ) => {
                if (!table.contains(document.activeElement)) {
                        pendingFocusRestore = null;
                        return;
                }
                let r = focusedR;
                let c = focusedC;
                let removed = resetCaret;
                if (deltasR) {
                        const s = shiftIndex(focusedR, deltasR);
                        if (s < 0) { removed = true; r = Math.min(focusedR, grid.length - 1); }
                        else r = s;
                }
                if (deltasC) {
                        const s = shiftIndex(focusedC, deltasC);
                        if (s < 0) { removed = true; c = Math.min(focusedC, (grid[0]?.length ?? 1) - 1); }
                        else c = s;
                }
                const sameCell = !removed
                        && r === focusedR && c === focusedC
                        && lastCaretRC?.r === focusedR && lastCaretRC?.c === focusedC
                        && lastCaretOffset != null;
                pendingFocusRestore = { r, c, caretAtEnd: false, textOffset: sameCell ? lastCaretOffset : null };
        };

        const rerenderMode = () => {
                applyModeStyles(wrap, table, data, hsBar);
                bindRcResizeHandles(table, data, editing, () => {
                        pendingFocusRestore = { r: focusedR, c: focusedC, caretAtEnd: false };
                        // 未离焦就拖把手：正在编辑格的内容还在 DOM 没回 grid，不 flush 会被 serialize 回滚成旧值（内容"消失"）
                        flushActiveCell();
                        onCommit(serialize(data));
                }, settings.enableRcScale, settings.rcMinColWidth, settings.rcMinRowHeight);
                // 行列自由拖动把手（编辑态全模式；把手悬浮挂 body，不依赖 rc-overlay）
                bindRowColDrag(table, data, wrap, editing, {
                        getFocused: () => ({ r: focusedR, c: focusedC }),
                        selectCells: (rects, additive) => {
                                if (!additive) clearSelection();
                                for (const rc of rects) selRects.push(normalizeSelRect(rc, grid, anchorIndex));
                                renderSel();
                        },
                        getSelection: () => selRects,
                        sortEnabled: () => settings.enableSortBar,
                        onDragStart: () => flushActiveCell(),
                        onMutate: (focus) => {
                                pendingFocusRestore = focus
                                        ? { r: focus.r, c: focus.c, caretAtEnd: false }
                                        : { r: focusedR, c: focusedC, caretAtEnd: false };
                                // flush 已在 onDragStart（拖动开始、DOM/grid 同序时）完成；
                                // 此处不可再 flush——moveCol/moveRow 已执行，td dataset 还是旧坐标，
                                // 置 gridStructureDirty 拦截随后的 blur/flush/takeOver 反向覆写新 grid
                                gridStructureDirty = true;
                                pendingDirty = false;
                                onCommit(serialize(data));
                        },
                });
        };

        const placeCaret = (td: HTMLElement, atEnd: boolean) => {
                const sel = window.getSelection();
                if (!sel) return;
                const range = document.createRange();
                range.selectNodeContents(td);
                range.collapse(!atEnd);
                sel.removeAllRanges();
                sel.addRange(range);
        };

        const focusCell = (
                r: number, c: number, caretAtEnd = false, textOffset: number | null = null, textOffsetEnd: number | null = null,
        ): boolean => {
                if (r < 0 || r >= grid.length || c < 0 || c >= (grid[0]?.length ?? 0)) return false;
                if (!visible(grid[r][c])) return false;
                const td = cellMap[r]?.[c];
                if (!td) return false;
                td.focus();
                focusedR = r;
                focusedC = c;
                // 斜分格：td.focus() 的 focus 事件里已路由到区子元素（zone），此处不再放 td 选区
                if (isDiag(grid[r][c])) return true;
                const place = () => {
                        // 问题2/3：恢复的是一段文字选区（上格式前的选区）→ 原样放回，可接着叠加 / 切换格式
                        if (textOffset != null && textOffsetEnd != null && textOffsetEnd > textOffset && isWysiwyg(td)) {
                                setRangeAtSourceOffsets(td, textOffset, textOffsetEnd);
                        } else if (textOffset != null) placeCaretAtTextOffset(td, textOffset);
                        else placeCaret(td, caretAtEnd);
                };
                place();
                // 回退链用：登记里带上刚放好的光标位置（被动重渲染只恢复到格首的问题由此消除）
                {
                        const f = lastTableFocus;
                        if (f && f.host === el && f.r === r && f.c === c) {
                                f.off = textOffset ?? null;
                                f.end = textOffsetEnd ?? null;
                        }
                }
                // iPadOS：focus 切换异步生效，focus() 返回时文档 selection 还没切到 td，
                // 同步 placeCaret 的选区会被焦点完成时的 selection 复位覆盖 → caret 不绘制
                //（症状：能打字但光标不显现，敲一个字后才出现；桌面/Android 无此行为）。
                // 焦点稳定后（下一帧）重设选区，caret 才真正落位；桌面主路径不变
                if (Platform.isIosApp) {
                        window.requestAnimationFrame(() => {
                                if (td.isConnected && document.activeElement === td && !isImeBusyCell(td)) place();
                        });
                } else {
                        // 2026-12-14 用户报「换行等操作后退出表格编辑状态」：桌面/安卓同样存在上面这种
                        // 选区被复位的现象（实测：首次进入、写回重建后恢复焦点时，焦点进了格子但选区
                        // 被冲到表格外层容器上）→ 浏览器认为无处可插，之后的键入被静默吞掉，表象就是
                        // 「退出了编辑状态」（不止换行，凡触发重建+恢复焦点的操作都会）。见 reassertCaretNextFrame
                        reassertCaretNextFrame(td, place);
                }
                return true;
        };

        const moveFocus = (dr: number, dc: number): boolean => {
                let r = focusedR + dr;
                let c = focusedC + dc;
                const maxR = grid.length;
                const maxC = grid[0]?.length ?? 0;
                while (r >= 0 && r < maxR && c >= 0 && c < maxC) {
                        if (visible(grid[r][c]) && cellMap[r]?.[c]) {
                                // 对称落点语义：←/↑ 落目标格末尾，→/↓ 落目标格开头
                                return focusCell(r, c, dc < 0 || dr < 0);
                        }
                        r += dr;
                        c += dc;
                }
                return false;
        };

        const setMode = (mode: VtMode) => {
                if (data.mode === mode) return;
                flushActiveCell();
                // 选区随模式切换清空：选框 overlay 的几何按旧模式布局计算，切模式后
                // 行列几何全部重建，残留选框既错位又无法消除（用户实测：不取消选择就切模式，选框不消失）
                clearSelection();

                // 切换到 RC 模式时，仅在首次（colWidths 为 undefined）时捕获当前列宽作为初始值
                if (mode === 'RC' && data.colWidths === undefined) {
                        const cols = grid[0]?.length ?? 0;
                        data.colWidths = [];
                        const firstRow = tbody.querySelector('tr');
                        if (firstRow) {
                                for (let c = 0; c < cols; c++) {
                                        const td = Array.from(firstRow.querySelectorAll<HTMLTableCellElement>('td'))
                                                .find(cell => parseInt(cell.dataset.vtC ?? '-1', 10) === c);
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
                if (!table.closest('.cm-editor')) return;
                const wasEditing = editing;
                // bug14：本表即将显示模式条 → 先收掉其它表的编辑 UI（跨表焦点不残留）
                deactivateOtherTables(el);
                editing = true;
                el.addClass('vt-editing');
                // 表格样式（三线表/无格线/全横线/隔行）：编辑态不应用、保持原状
                applyTableStyle();
                if (settings.enableModeSwitcher) {
                        modeBar.show(data.mode);
                }
                // 已在编辑态时跳过重建：rerenderMode 在 RC 下会整层清空重建行列把手
                //（O(rows+cols) 的 DOM 创建 + 布局读取 + 监听器重挂）——逐格跳转
                // 每次 focusin 都触发 → RC 跳格卡顿（OL/HS 无把手层不受影响）
                if (!wasEditing) rerenderMode();
                // 统一刷新边缘条：覆盖所有进入编辑态的路径（focus 事件 / 焦点恢复等），防止漏更新
                updateEdgeBars();
                // iPad 编辑态横滑钳制（见下方 startScrollClamp 注释）：进入编辑态启动、离开即停
                startScrollClamp();
        };

        const hideEditingUi = () => {
                editing = false;
                el.removeClass('vt-editing');
                stopScrollClamp();
                modeBar.hide();
                rerenderMode();
                // 焦点离开 vtable：应用表格样式（所见即所存）
                applyTableStyle();
                if (activeController?.moveCell === controller.moveCell) activeController = null;
        };

        // bug14：登记本表的退出编辑态回调（供其它表聚焦时调用；不依赖 blur 时序）
        const registryEntry = {
                owner: el as object,
                deactivate: () => {
                        if (!editing) return;
                        hideEditingUi();
                        // 浮窗已不归本表（重渲染后的新实例刚接手 / 已挂到别的表上）就不动它——
                        // 连同它开着的弹出条（字号滑条会话）一起留给接手的那一方。
                        // 正常的跨表切焦点不受影响：那时浮窗还引用着本表的格，照旧收掉
                        const tc = toolbar.cellEl;
                        if (!tc || table.contains(tc)) toolbar.hide();
                },
        };
        editingRegistry.add(registryEntry);
        // 表被移除时清理注册，防泄漏
        const registryObserver = new ResizeObserver(() => {
                if (!el.isConnected) {
                        editingRegistry.delete(registryEntry);
                        liveControllers.delete(controller);
                        registryObserver.disconnect();
                }
        });
        registryObserver.observe(el);

        /** ===== iPad 编辑态横滑"划过头无回弹"钳制 =====
         *  用户实锤：编辑模式下一次性横滑到右侧最底，没有边缘限制、视图也不回弹，停在
         *  表格内容右侧的空白里；阅读模式/离开 vtable 正常。机理未拿到诊断数据（用户暂
         *  无法跑命令），按"编辑态限定钳制"防御性修复：
         *  - rAF 轮询（节流 ~120ms）仅在编辑态运行，离开编辑态即停；
         *  - 硬边界 = min(容器物理边界, 表格宽 - 视口 + 16)：后项把 scrollWidth 里的任何
         *    虚增（把手外伸/内容溢出）一并钳掉，滑动到表格右缘即有"边缘限制"；
         *  - 写入前必须距最近触摸 ≥800ms（惯性静默）——绝不与惯性滚动竞争（Bug3 死锁防御），
         *    惯性停在超界位后的第一个静默帧即钳回，等效"回弹"。 */
        let clampRaf: number | null = null;
        let clampLast = 0;
        const stopScrollClamp = () => {
                if (clampRaf !== null) { window.cancelAnimationFrame(clampRaf); clampRaf = null; }
        };
        const startScrollClamp = () => {
                if (clampRaf !== null) return;
                const tick = (t: number) => {
                        if (!el.isConnected) { clampRaf = null; return; } // 表格被移除：自清理防泄漏
                        clampRaf = window.requestAnimationFrame(tick);
                        if (t - clampLast < 120) return; // 节流
                        clampLast = t;
                        if (Date.now() - lastTouchScrollAt < 800) return; // 惯性静默期绝不写
                        const vw = wrap.clientWidth;
                        const cap = Math.max(0, Math.min(
                                wrap.scrollWidth - vw,
                                Math.round(table.getBoundingClientRect().width) - vw + 16,
                        ));
                        if (wrap.scrollLeft > cap) wrap.scrollLeft = cap;
                };
                clampRaf = window.requestAnimationFrame(tick);
        };

        /** 表格样式应用（三线表/无格线/全横线 + 隔行变色）。
         *  编辑态一律旁路（类与 tint 全清、保持原状）；离开编辑态按 单表覆盖>全局 生效。
         *  风格类挂 wrap（外框边线也归风格管：三线/无格/全横线要去掉 wrap 外框）。
         *  隔行：只给无自身底色的 td 上色（用户单格底色优先），标记 vt-zebra-tint 便于整体撤销。 */
        const applyTableStyle = () => {
                const style = editing ? null : effTblStyle(data, settings);
                // 风格类必须挂 wrap：CSS 规则全部以 .vt-table-wrap.vt-tbl-* 为前提（格线+wrap 外框一起管）。
                // 曾错挂 el（vtable-container）导致选择器永不匹配、三种预设样式自上线起从未生效（10-07 真机诊断实锤）
                el.removeClass('vt-tbl-three', 'vt-tbl-noline', 'vt-tbl-hline');
                wrap.classList.remove('vt-tbl-three', 'vt-tbl-noline', 'vt-tbl-hline');
                if (style) wrap.classList.add(`vt-tbl-${style}`);

                table.querySelectorAll<HTMLElement>('td.vt-zebra-tint').forEach((td) => {
                        td.classList.remove('vt-zebra-tint');
                        td.style.background = ``;
                        td.style.color = ``;
                });
                if (editing) return;

                if (effZebra(data, settings)) {
                        const tint = zebraTintOf(settings, el);
                        // 隔行起点：表头底色生效时从第 3 行（r=2）起第一次出现
                        const hdrSuppressed = (grid[0] ?? []).some(cd => cd && visible(cd) && cd.rs > 1);
                        const hdrActive = (settings.headerStyle ?? 'none') !== 'none' && !data.noHeaderBg && !hdrSuppressed;
                        const base = hdrActive ? 2 : 0;
                        const rows = table.querySelectorAll('tbody tr');
                        rows.forEach((tr, i) => {
                                if ((i - base) % 2 !== 0) return;
                                tr.querySelectorAll<HTMLElement>('td').forEach((td) => {
                                        if (td.style.background) return; // 单格底色/表头色优先
                                        td.classList.add('vt-zebra-tint');
                                        td.style.background = tint.bg;
                                        if (tint.fg) td.style.color = tint.fg;
                                });
                        });
                }
        };

        modeBar.setHandler(setMode);

        /* ===== 单元格框选（选中功能） ===== */
        const anchorIndex = buildAnchorIndex(grid);
        const selOverlay = new SelOverlay(wrap, table);
        let selRects: SelRect[] = [];
        let selGesture: { originR: number; originC: number; liveR: number; liveC: number } | null = null;
        let lastTap: { t: number; x: number; y: number; r: number; c: number } | null = null;
        let gestureMove: ((e: PointerEvent) => void) | null = null;
        let gestureUp: (() => void) | null = null;

        const tdCoords = (td: Element): { r: number; c: number } => ({
                r: parseInt((td as HTMLElement).dataset.vtR ?? '-1', 10),
                c: parseInt((td as HTMLElement).dataset.vtC ?? '-1', 10),
        });

        const normCell = (r: number, c: number) =>
                normalizeSelRect({ r1: r, c1: c, r2: r, c2: c }, grid, anchorIndex);
        const normRange = (r1: number, c1: number, r2: number, c2: number) =>
                normalizeSelRect({
                        r1: Math.min(r1, r2), c1: Math.min(c1, c2),
                        r2: Math.max(r1, r2), c2: Math.max(c1, c2),
                }, grid, anchorIndex);

        const renderSel = (extra?: SelRect) => {
                const hasSel = selRects.length > 0 || !!extra;
                wrap.classList.toggle('vt-has-sel', hasSel);
                if (hasSel) {
                        // 互斥规则：进入/持有单元格选中态时，严禁同时存在文字框选态
                        const dom = window.getSelection();
                        if (dom && !dom.isCollapsed && dom.rangeCount > 0 && table.contains(dom.getRangeAt(0).startContainer)) {
                                dom.removeAllRanges();
                        }
                        if (activeCompactMenu?.autoOpened) closeCompactCellMenu();
                }
                // 选区归属跟踪：有选区时记为命令兜底控制器，清空时交还
                if (selRects.length) selectionOwner = controller;
                else if (!extra && selectionOwner === controller) selectionOwner = null;
                selOverlay.update(extra ? [...selRects, extra] : selRects, cellMap);
                syncFillHandle();
                sortBar.sync();          // 排序符号层跟随选区（空选区 = 流程静默结束）
                refreshRowColDrag();    // 把手显隐重估（选框存在 → 让位给排序符号）
                // 问题1：选框出现 / 回灌 ⇒ 浮窗在场（ensureSelectionBar 定义在后方，此处只会事件期调用）
                if (selRects.length) ensureSelectionBar();
        };

        const clearSelection = () => {
                const had = selRects.length > 0;
                selRects = [];
                selGesture = null;
                // 用户/其它操作清选区 = 排序流程被放弃：作废跨重渲染回灌请求
                pendingSelectionRestore = null;
                renderSel();
                // 问题1：选框是本表唯一的"在场凭证"时（表内已无焦点），选框一收编辑态与浮窗也要收
                if (had && editing && !table.contains(document.activeElement)) {
                        toolbar.hide();
                        hideEditingUi();
                }
        };

        /** 问题1：选框在场时提交——重渲染前登记回灌请求，新 DOM 上选框原样回来。
         *  （focusout 对命令面板 / 弹窗 / 侧栏不放选框，blur 路径又不再收浮窗，见 td blur 处注释） */
        const commitKeepingSelection = () => {
                if (selRects.length && !pendingSelectionRestore) {
                        const now = Date.now();
                        pendingSelectionRestore = {
                                rects: selRects.slice(),
                                source: serialize(data),
                                path: sourcePath,
                                at: now,
                                expires: now + 60_000,
                        };
                }
                commit();
        };

        /** 问题6：浮窗弹出条（颜色 / 字号）关闭后的收尾。焦点进弹出条时 td blur 被豁免
         *  （编辑态保持、内容已投影）；弹出条关闭后：
         *  · 焦点已回到表内 → 什么都不做（focus 处理器已接管一切）；
         *  · 焦点仍不在表内 → 按离表处理：落盘、回显示态、收编辑态与浮窗。
         *  弹出条还开着就每 150ms 再看一次。 */
        let popupSettleTimer: number | null = null;
        const schedulePopupSettle = (td: HTMLTableCellElement, r: number, c: number) => {
                if (popupSettleTimer !== null) window.clearTimeout(popupSettleTimer);
                const tick = () => {
                        popupSettleTimer = null;
                        if (!table.isConnected) return;
                        if (document.body.dataset.vtPopupOpen === '1') {
                                popupSettleTimer = window.setTimeout(tick, 150);
                                return;
                        }
                        if (table.contains(document.activeElement)) return; // 焦点已回表内
                        // 真离表：清模块级焦点登记，防随后的重渲染把焦点抢回表格
                        if (lastTableFocus?.host === el) lastTableFocus = null;
                        if (pendingDirty) {
                                pendingDirty = false;
                                const out = serialize(data);
                                if (out !== lastCommittedSource) {
                                        lastCommittedSource = out;
                                        onCommit(out);
                                }
                        }
                        if (!table.isConnected || table.contains(document.activeElement)) return;
                        const cell = grid[r]?.[c];
                        if (cell && isWysiwyg(td)) {
                                exitWysiwyg(td);
                                populateCell(td, cell.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
                                td.dataset.vtView = 'view';
                                scheduleMathRender(td);
                        }
                        if (toolbar.cellEl === td) toolbar.hide();
                        hideEditingUi();
                        updateEdgeBars();
                };
                popupSettleTimer = window.setTimeout(tick, 150);
        };

        /* ===== 列内排序符号层（2026-11-07）：选框存在 → 把手让位，列上方小符号 =====
         *  2026-11-09 设置开关 enableSortBar：关 = 符号层完全不工作（sync 直接清场），
         *  拖动把手在选框时照常显示（drag.apply 的 selHide 同走开关） */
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
                        // 2026-12-20 用户报「排序后内容同化而不是换位」+ 用户定位「光标所在格没换成功、被某种覆盖回去」：
                        // 排序只改了数据，焦点格仍在编辑态显示排序前的旧内容——提交链里再投影一次焦点格，
                        // 就把本格的排序结果盖回旧内容（列里出现重复、缺一个）。先把编辑格的显示同步成新数据
                        const act0 = document.activeElement;
                        if (act0 && act0.instanceOf(HTMLElement) && act0.tagName === 'TD' && isWysiwyg(act0) && table.contains(act0)) {
                                const rr0 = parseInt(act0.dataset.vtR ?? '-1', 10);
                                const cc0 = parseInt(act0.dataset.vtC ?? '-1', 10);
                                const cd0 = grid[rr0]?.[cc0];
                                if (cd0 && projectSource(act0) !== cd0.t) resyncCellFromSource(act0, cd0.t);
                        }
                        const after = serialize(data);
                        if (after === before) { // 排序无实际变化：不提交，选区维持
                                if (allDone) clearSelection(); // 同时作废 pendingSelectionRestore
                                return;
                        }
                        // 焦点在表内：恢复到原聚焦格（内容已变，光标落末尾安全位）
                        const act = document.activeElement as HTMLElement | null;
                        if (act?.matches('td') && table.contains(act)) {
                                const rr = parseInt(act.dataset.vtR ?? '-1', 10);
                                const cc = parseInt(act.dataset.vtC ?? '-1', 10);
                                if (rr >= 0 && cc >= 0) pendingFocusRestore = { r: rr, c: cc, caretAtEnd: true };
                        }
                        if (allDone) {
                                // 流程走完：选区按用户约定消失，不再回灌
                                pendingSelectionRestore = null;
                        } else {
                                // 还有未处理列：记下"排序后源码"，重渲染尾部按源码匹配回灌。
                                // 代码块 widget 每次重渲染都换新 el（noReuse），不能按宿主判等
                                const now = Date.now();
                                pendingSelectionRestore = {
                                        rects: selRects.slice(),
                                        source: after,
                                        path: sourcePath,
                                        at: now,
                                        expires: now + 300_000, // 5 分钟：覆盖"中途停顿再继续"的正常节奏
                                };
                        }
                        onCommit(after);
                },
        });

        // 自动填充：桌面端由 enableFillHandle 控制；移动端需要 enableFillHandle + enableMobileFillHandle 双开
        const mobileFillOff = (Platform.isMobile || Platform.isTablet) && !settings.enableMobileFillHandle;
        let fillHandle: FillHandle | null = (!settings.enableFillHandle || mobileFillOff)
                ? null
                : new FillHandle({
                        cellTd: (r, c) => cellMap[r]?.[c] ?? null,
                        cellValue: (r, c) => grid[r]?.[c]?.t ?? '',
                        cellVisible: (r, c) => visible(grid[r]?.[c] ?? null),
                        flushActive: () => flushActiveCell(),
                        applyFill: (writes, anchor) => {
                                for (const w of writes) {
                                        const cd = grid[w.r]?.[w.c];
                                        if (cd) cd.t = w.v;
                                }
                                // 重渲染后光标回到填充起点格：拖到表格边缘时表格不失焦，
                                // 递增/递减选择框的交互前提是表格仍处于活跃状态
                                if (anchor) pendingFocusRestore = { r: anchor.r, c: anchor.c, caretAtEnd: false };
                                onCommit(serialize(data));
                                clearSelection(); // 用户约定：批量操作完成后选框不残留
                        },
                });
        // 填充柄同步：单格选区（含退化聚焦格）显示柄，其余隐藏；斜分格不参与填充；
        // 设置关闭 → 即时隐藏（渲染中表格无需重渲染）
        const syncFillHandle = () => {
                if (!fillHandle) return;
                if (!settings.enableFillHandle) { fillHandle.hide(); return; }
                let a: { r: number; c: number } | null = null;
                if (selRects.length === 1 && selRects[0].r1 === selRects[0].r2
                        && selRects[0].c1 === selRects[0].c2) {
                        a = { r: selRects[0].r1, c: selRects[0].c1 };
                } else if (!selRects.length) {
                        const active = document.activeElement as HTMLElement | null;
                        if (active?.matches('td') && table.contains(active)) {
                                const p = tdCoords(active);
                                if (p.r >= 0 && p.c >= 0) a = p;
                        }
                }
                if (a && isDiag(grid[a.r]?.[a.c])) a = null;
                if (a) fillHandle.showAt(a.r, a.c);
                else fillHandle.hide();
        };

        // 老 bug：刚进入表格的瞬时重渲染会让填充柄首次定位扑空（td rect 未就绪），
        // 且焦点不再变化就不会重新 sync → 柄一直不出现。进入格子的瞬间延迟两帧重放一次
        // sync（等布局稳定后柄必现）；showAt/hide 自带拖动护栏，重放幂等
        table.addEventListener('focusin', () => {
                window.requestAnimationFrame(() => window.requestAnimationFrame(syncFillHandle));
        });

        // 点击表格之外（编辑器正文/侧栏/标签页/任何位置）→ 强制清光所有浮在页面上的东西：
        // 选框 + 浮动工具条。仅表格自身与它挂的 UI（工具条/菜单/弹窗/拖动把手/拖影）除外。
        // （旧版"点编辑器之外不打断选区"→ 选框经常残留不消失，用户要求强制清理）
        const flushPendingOnLeave = () => {
                if (!shouldProjectDomIntoGrid(gridStructureDirty) || !el.isConnected) return;
                projectActiveCellNow();
                flushDiagZone();
                if (inputCommitTimer != null) {
                        window.clearTimeout(inputCommitTimer);
                        inputCommitTimer = null;
                }
                inputCommitFirstAt = 0;
                if (!pendingDirty) return;
                const next = serialize(data);
                if (next === lastCommittedSource) {
                        pendingDirty = false;
                        return;
                }
                pendingDirty = false;
                // 不带 keepFocus：用户正在离开表格（如点「阅读视图」按钮），不要把焦点拉回表格
                commit(false);
        };
        let pardonRibbon = false; // 最近一次指针落点在侧栏（2026-11-13：侧边栏赦免，focusout 消费即焚）
        const onOutsidePointer = (e: PointerEvent) => {
                if (!el.isConnected) { // 表格已销毁：自摘防监听器泄漏
                        document.removeEventListener('pointerdown', onOutsidePointer, true);
                        return;
                }
                const t = e.target as Element | null;
                const isRibbon = !!(t && !el.contains(t) && t.closest?.('.workspace-ribbon'));
                pardonRibbon = isRibbon; // 侧栏按钮列赦免（选区保住，后续命令可用）
                const isVtableUi = !!t?.closest?.('.vt-bar, .vt-bottom-bar, .vt-c-strip, .vt-a-strip, .vt-pop-menu, .vt-drag-grip, .vt-ghost, .vt-sort-pill, .vt-edge-bar, .vt-fill-handle, .vt-fill-dots, .vt-fill-menu, .vt-rc-handle, .menu, .modal, .modal-container, .suggestion-container, .prompt');
                const isAnyTable = !!t?.closest?.('.vtable-container');
                const inEditor = !!t?.closest?.('.cm-editor');
                if (!t || el.contains(t)) return;
                // 点击编辑区外外壳（阅读视图切换按钮、标签栏、移动端导航栏、侧栏按钮等）：
                // 在视图切换/容器脱离前先把未落盘编辑写回（对 .cm-editor 内点击正文不干预，对打字全程无影响）
                if (shouldFlushOnOutsidePointer({ inEditor, isVtableUi, isAnyTable })) {
                        flushPendingOnLeave();
                }
                if (isVtableUi || isRibbon) return;
                // 2026-12-15 用户报「换行等操作后退出编辑状态」（多表文稿的成因）：每张表各挂一个本监听——
                // 点的是「别的 Vtable 表格」时，其它表的监听会把模块级「表外点击时刻」刷新，导致 2 秒内
                // 本表写回后的焦点恢复被误判为"用户刚点过表外"而放弃 → 焦点落回页面。
                // 点在任何 Vtable 表格内都不算表外
                if (isAnyTable) return;
                // 登记表外点击时刻（配套模块级 revive 回退链）：表外点击引发的 widget 重建不得抢回焦点
                lastOutsidePointerAt = Date.now();
                clearSelection();
                closeCompactCellMenu();
                toolbar.hide();
        };
        document.addEventListener('pointerdown', onOutsidePointer, true);
        // 连续打字期间延迟了 replaceRange 落盘：若用户未失焦直接最小化/隐藏/关闭页面，强制兜底落盘
        const onVisibilityFlush = () => {
                if (!el.isConnected) {
                        document.removeEventListener('visibilitychange', onVisibilityFlush);
                        window.removeEventListener('pagehide', onPageHideFlush);
                        return;
                }
                if (document.visibilityState === 'hidden') {
                        flushCommit();
                }
        };
        const onPageHideFlush = () => {
                if (!el.isConnected) {
                        document.removeEventListener('visibilitychange', onVisibilityFlush);
                        window.removeEventListener('pagehide', onPageHideFlush);
                        return;
                }
                flushCommit();
        };
        document.addEventListener('visibilitychange', onVisibilityFlush);
        window.addEventListener('pagehide', onPageHideFlush);

        // 任务3：选区模式按 Delete/Backspace → 清空所选内容（capture 抢在编辑器/浏览器之前）。
        // IME（中文输入法）激活时 keydown 常为 key='Process'/keyCode=229（真实键名缺失），
        // 无法在 keydown 识别——补 keyup 兜底通道（keyup 一般带真实键值）；
        // keydown 正常执行过一次的按键，250ms 内的 keyup 跳过，防双触发
        let lastSelDeleteAt = 0;
        // Ctrl/Cmd+Delete：删除纯行/纯列选区的整行/整列（结构删除，6c）。
        // 行列混合（不成整行也不成整列）不生效；无显式选区（焦点单格退化）也不生效
        const onStructDeleteKey = (e: KeyboardEvent) => {
                if (!el.isConnected) {
                        document.removeEventListener('keydown', onStructDeleteKey, true);
                        return;
                }
                if (e.isComposing) return;
                // Mac 系键盘（iPad 妙控键盘同理）没有独立 Delete 键：删除键发的是 Backspace。
                // 有选区时 Cmd+Backspace = 结构删除选区（与 Ctrl+Delete 同语义）；
                // Windows 的 Ctrl+Backspace（删词习惯）不在此接管，保留浏览器默认
                const isDel = e.key === 'Delete' || compatKeyCode(e) === 46;
                const isMacDel = e.key === 'Backspace' && e.metaKey;
                if (!isDel && !isMacDel) return;
                if (!(e.ctrlKey || e.metaKey)) return;
                if (!selRects.length) return;
                // 整行/整列判定用【用户原始框选范围】：合并格扩展会把"框选一列"撑成跨全列
                //（表头常有 colSpan 合并格）→ 误判整行 → 选列删行。无 raw（旧数据/程序化选区）回退主字段
                const rawOf = (rc: SelRect) => ({
                        c1: rc.rawC1 ?? rc.c1, c2: rc.rawC2 ?? rc.c2,
                        r1: rc.rawR1 ?? rc.r1, r2: rc.rawR2 ?? rc.r2,
                });
                const isFullRow = selRects.every(rc => { const w = rawOf(rc); return w.c1 === 0 && w.c2 === colCount(grid) - 1; });
                const isFullCol = selRects.every(rc => { const w = rawOf(rc); return w.r1 === 0 && w.r2 === grid.length - 1; });
                e.preventDefault();
                e.stopPropagation();
                lastSelDeleteAt = Date.now();
                // Ctrl+Delete 是明确的删除意图：无论删除是否执行，选框必须消失
                if (!isFullRow && !isFullCol) {
                        new Notice('仅支持整行或整列选区的删除（Ctrl+Delete）');
                        clearSelection();
                        return;
                }
                if (isFullRow) selOps.delRows();
                else selOps.delCols();
        };
        document.addEventListener('keydown', onStructDeleteKey, true);
        // —— 网格复制粘贴（2026-10-10）：选区 ⇄ markdown 表格（跨表/跨文档互通）——
        // 复制：选区外包矩形 → markdown 表格文本（t 源码直通，| 转义、<br> 归一）。
        // 多矩形（ctrl 点选等）取 unionSelBounds 外包：纵向/横向连续点选由此完整导出，
        // 跳格点选的间隙按原内容写入
        const buildSelMarkdown = (rects: SelRect[]): string => {
                if (!rects.length) return '';
                const b = unionSelBounds(rects);
                const esc = (s: string) => s.replace(/<br\s*\/?>/gi, '<br>').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
                const lines: string[] = [];
                for (let r = b.r1; r <= b.r2; r++) {
                        const cells: string[] = [];
                        for (let c = b.c1; c <= b.c2; c++) {
                                const cd = grid[r]?.[c];
                                cells.push(esc((cd ? cd.t : '').trim()));
                        }
                        lines.push('| ' + cells.join(' | ') + ' |');
                }
                const nCols = b.c2 - b.c1 + 1;
                lines.splice(1, 0, '| ' + Array(nCols).fill('---').join(' | ') + ' |');
                return lines.join('\n');
        };
        // 粘贴：rows 网格从 (r0,c0) 左上角覆盖写入；越界部分吞掉（extend=false），
        // extend=true 时按需补整行整列。合并格占位（非锚点）跳过不写
        const pasteGridRows = (r0: number, c0: number, rows: string[][], extend: boolean): boolean => {
                if (!rows.length) return false;
                flushActiveCell();
                let maxCols = 0;
                for (const row of rows) maxCols = Math.max(maxCols, row.length);
                if (extend) {
                        const needR = r0 + rows.length - grid.length;
                        const needC = c0 + maxCols - colCount(grid);
                        if (needR > 0) { insertRowsBelow(grid, grid.length - 1, needR); noteInsertedRows(data, grid.length - needR, needR, settings.defaultRowHeight); }
                        if (needC > 0) { insertColsRight(grid, colCount(grid) - 1, needC); noteInsertedCols(data, colCount(grid) - needC, needC, settings.defaultColWidth); }
                }
                for (let dr = 0; dr < rows.length; dr++) {
                        for (let dc = 0; dc < rows[dr].length; dc++) {
                                const rr = r0 + dr, cc = c0 + dc;
                                if (rr >= grid.length || cc >= colCount(grid)) continue; // 越界吞掉
                                const cd = grid[rr][cc];
                                if (!visible(cd)) continue;
                                cd.t = rows[dr][dc]!;
                        }
                }
                onCommit(serialize(data));
                return true;
        };
        // Ctrl/Cmd+Alt+V：剪贴板 markdown 表格 → 以最近聚焦格为左上角粘贴，行列不足自动补整行整列。
        // 仅当焦点在本表内时响应（document 级监听，多表共存时避免多表同时粘贴）
        const onGridPasteKey = (e: KeyboardEvent) => {
                if (!el.isConnected) {
                        document.removeEventListener('keydown', onGridPasteKey, true);
                        return;
                }
                if (e.isComposing) return;
                const ae = document.activeElement as HTMLElement | null;
                if (!ae || !el.contains(ae)) return;
                if (!(e.key === 'v' || e.key === 'V' || compatKeyCode(e) === 86)) return;
                if (!(e.ctrlKey || e.metaKey) || !e.altKey) return;
                e.preventDefault();
                e.stopPropagation();
                const tr = focusedR, tc = focusedC;
                navigator.clipboard?.readText?.().then((text) => {
                        if (!table.isConnected) return;
                        const md = parseMarkdownTable(text ?? '');
                        if (!md) return;
                        pasteGridRows(tr, tc, md, true);
                        clearSelection();
                }).catch(() => { });
        };
        document.addEventListener('keydown', onGridPasteKey, true);
        const trySelDelete = () => {
                if (!selRects.length) return;
                lastSelDeleteAt = Date.now();
                selOps.clearContent();
        };
        const isSelDeleteKey = (e: KeyboardEvent) =>
                e.key === 'Delete' || e.key === 'Backspace' || compatKeyCode(e) === 46 || compatKeyCode(e) === 8;
        const onSelKeyDown = (e: KeyboardEvent) => {
                if (!el.isConnected) {
                        document.removeEventListener('keydown', onSelKeyDown, true);
                        document.removeEventListener('keyup', onSelKeyUp, true);
                        return;
                }
                if (e.isComposing) return; // IME 组合中的 keydown 交给 keyup 兜底
                if (!selRects.length) return;
                // 弹层输入区豁免（2026-11-17 题2）：选区保留期间（TA 令）打开命令面板/菜单等
                // 弹层，Backspace/Delete/Ctrl+C 属于弹层输入框，不得被选框监听吞掉
                const kt = e.target as Element | null;
                if (kt && !table.contains(kt)
                        && kt.closest?.('.modal-container, .suggestion-container, .menu, .prompt')) return;
                // 选框态 Cmd/Ctrl+C：复制选区为 markdown 表格（跨表/跨文档可粘回）
                if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
                        && (e.key === 'c' || e.key === 'C' || compatKeyCode(e) === 67)) {
                        e.preventDefault();
                        e.stopPropagation();
                        void navigator.clipboard?.writeText(buildSelMarkdown(selRects));
                        return;
                }
                if (!isSelDeleteKey(e)) return;
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                e.preventDefault();
                e.stopPropagation();
                trySelDelete();
        };
        const onSelKeyUp = (e: KeyboardEvent) => {
                if (!el.isConnected) return;
                if (e.isComposing) return;
                if (!selRects.length) return;
                // 弹层输入区豁免（同 keydown，2026-11-17 题2）：keyup 兜底也不碰弹层按键
                const ku = e.target as Element | null;
                if (ku && !table.contains(ku)
                        && ku.closest?.('.modal-container, .suggestion-container, .menu, .prompt')) return;
                if (!isSelDeleteKey(e)) return;
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                if (Date.now() - lastSelDeleteAt < 250) return; // keydown 已处理过本次按键
                trySelDelete();
        };
        document.addEventListener('keydown', onSelKeyDown, true);
        document.addEventListener('keyup', onSelKeyUp, true);

        // 焦点离开本表格（去向任何地方）→ 立即清选框；仅焦点留在表格自身/其浮层时保留
        table.addEventListener('focusout', (e: FocusEvent) => {
                if (!selRects.length) return;
                // 结构操作重渲染期间的 focusout（元素被摘除）交给恢复逻辑
                // 代码块重渲染撕 DOM 期间的 focusout（表格已脱离文档 / 刚提交 1s 内）不是用户离表：
                // 交给渲染尾部回灌；其余（含 Tab 离表）照常清选区并作废排序回灌请求
                if (pendingFocusRestore
                        || (pendingSelectionRestore
                                && (!table.isConnected || Date.now() - pendingSelectionRestore.at < 1000))) return;
                const related = e.relatedTarget as HTMLElement | null;
                // 强制清理：只有焦点明确落在表格内/表格自身浮层（工具条、菜单、弹窗、侧栏）时才保留选区；
                // 其余一律视为离开表格立即清选框——包括 relatedTarget 为 null（iPad blur 常态，
                // 旧版判为"不知道去哪"而不清 → 选框残留）和焦点去了侧栏/其它应用 UI 的情况。
                // 例外（2026-11-13 TA：侧边栏赦免）：null 且最近指针落点在侧栏（点击 ribbon 按钮
                // 的 div 不获焦 → blur 拿不到去向）→ 保选区；真点表外由 onOutsidePointer 兜底清理
                if (related && (el.contains(related)
                        || related.closest('.vt-bar, .vt-bottom-bar, .vt-c-strip, .vt-a-strip, .vt-pop-menu, .vt-drag-grip, .vt-ghost, .vt-sort-pill, .menu, .modal, .modal-container, .suggestion-container, .workspace-ribbon, .prompt'))) return;
                if (!related && pardonRibbon) {
                        pardonRibbon = false; // 消费即焚：仅本次点击引发的 null blur 赦免
                        return;
                }
                clearSelection();
        });

        const tdFromPoint = (x: number, y: number): HTMLElement | null => {
                const hit = document.elementFromPoint(x, y);
                const td = hit?.closest?.('td');
                return td && table.contains(td) ? (td) : null;
        };

        const detachGesture = () => {
                if (gestureMove) window.removeEventListener('pointermove', gestureMove);
                if (gestureUp) {
                        window.removeEventListener('pointerup', gestureUp);
                        window.removeEventListener('pointercancel', gestureUp);
                }
                gestureMove = null;
                gestureUp = null;
        };

        /** 橡皮筋框选：从 origin 拖到当前格，松手后累积进选区 */
        const startGesture = (originR: number, originC: number) => {
                detachGesture(); // 防御：清掉上一次未正常收尾的残留监听
                selGesture = { originR, originC, liveR: originR, liveC: originC };
                gestureMove = (e: PointerEvent) => {
                        if (!selGesture) return;
                        const td = tdFromPoint(e.clientX, e.clientY);
                        if (td) {
                                const { r, c } = tdCoords(td);
                                if (r !== selGesture.liveR || c !== selGesture.liveC) {
                                        selGesture.liveR = r;
                                        selGesture.liveC = c;
                                        renderSel(normRange(selGesture.originR, selGesture.originC, r, c));
                                }
                        }
                        // 框选期间清掉原生文本选区，避免拖拽中两者互相打架
                        const dom = window.getSelection();
                        if (dom && !dom.isCollapsed) dom.removeAllRanges();
                        e.preventDefault();
                };
                gestureUp = () => {
                        if (selGesture) {
                                const { originR, originC, liveR, liveC } = selGesture;
                                selGesture = null;
                                selRects.push(normRange(originR, originC, liveR, liveC));
                                renderSel();
                        }
                        detachGesture();
                };
                window.addEventListener('pointermove', gestureMove);
                window.addEventListener('pointerup', gestureUp);
                window.addEventListener('pointercancel', gestureUp);
        };

        // 互斥判定：记录本次 pointerdown 之前是否已有格内文字选区，以及点击是否落在文字区域
        let hadTextSelBeforeTap = false;
        const isPointOnCellText = (td: HTMLElement, x: number, y: number): boolean => {
                try {
                        const rects: Array<{ left: number; top: number; right: number; bottom: number }> = [];
                        const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
                        let node: Node | null;
                        while ((node = walker.nextNode())) {
                                if (!node.nodeValue || !node.nodeValue.trim()) continue;
                                const range = document.createRange();
                                range.selectNodeContents(node);
                                for (const r of Array.from(range.getClientRects())) {
                                        if (r.width > 0.5 && r.height > 0.5) rects.push(r);
                                }
                        }
                        for (const el of Array.from(td.querySelectorAll<HTMLElement>('img, input[type="checkbox"]'))) {
                                const r = el.getBoundingClientRect();
                                if (r.width > 0.5 && r.height > 0.5) rects.push(r);
                        }
                        if (!rects.length) return false;
                        return isPointInRects(rects, x, y, 4);
                } catch {
                        return false;
                }
        };
        wrap.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                const dom = window.getSelection();
                hadTextSelBeforeTap = !!(dom && !dom.isCollapsed && dom.rangeCount > 0 && table.contains(dom.getRangeAt(0).startContainer));
        }, true);

        // 1d：快速双击/双触同一格空白处 → 选中该格；双击文字区域或已有文字选区 → 保留文字框选，不进入单元格选中
        wrap.addEventListener('pointerup', (e) => {
                if (e.button !== 0) return;
                if (selGesture) return; // 手势收尾的 up 由 window 监听处理
                const target = (e.target instanceof Element) ? e.target : null;
                const td = target?.closest('td');
                if (!td || !table.contains(td)) return;
                const { r, c } = tdCoords(td);
                if (r < 0 || c < 0) return;
                const now = performance.now();
                if (lastTap
                        && now - lastTap.t < 350
                        && Math.abs(e.clientX - lastTap.x) < 30
                        && Math.abs(e.clientY - lastTap.y) < 30
                        && lastTap.r === r && lastTap.c === c) {
                        lastTap = null;
                        const hitText = isPointOnCellText(td, e.clientX, e.clientY);
                        if (!shouldSelectCellOnDoubleTap({ hitText, hadTextSelectionBeforeTap: hadTextSelBeforeTap })) {
                                // 双击在文字区或已有文字框选：不触发单元格选中态
                                return;
                        }
                        const dom = window.getSelection();
                        if (dom && !dom.isCollapsed) dom.removeAllRanges();
                        selRects.push(normCell(r, c));
                        renderSel();
                        return;
                }
                lastTap = { t: now, x: e.clientX, y: e.clientY, r, c };
        });

        /* ---- 批量操作（浮窗 / 右键菜单共用） ---- */
        const rangeNums = (a: number, b: number): number[] => {
                const out: number[] = [];
                for (let v = a; v <= b; v++) out.push(v);
                return out;
        };
        const selRowCount = (rects: SelRect[]): number => {
                const s = new Set<number>();
                for (const rc of rects) for (let r = rc.r1; r <= rc.r2; r++) s.add(r);
                return s.size;
        };
        const selColCount = (rects: SelRect[]): number => {
                const s = new Set<number>();
                for (const rc of rects) for (let c = rc.c1; c <= rc.c2; c++) s.add(c);
                return s.size;
        };
        const forEachSelectedAnchor = (rects: SelRect[], fn: (r: number, c: number) => void) => {
                for (let r = 0; r < grid.length; r++) {
                        for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
                                if (!visible(grid[r][c])) continue;
                                if (!rects.some(rc => rectContains(rc, r, c))) continue;
                                fn(r, c);
                        }
                }
        };

        /** 任务10：无选区时退化为聚焦单格（命令/快捷键对光标所在格直接生效，不再报错）。
         *  焦点格从 DOM 实时读取（activeElement 的 data 坐标），失效时返回 null */
        const effectiveRects = (): SelRect[] | null => {
                if (selRects.length) return selRects;
                const active = document.activeElement as HTMLElement | null;
                if (!active?.matches('td') || !table.contains(active)) return null;
                const r = parseInt(active.dataset.vtR ?? '-1', 10);
                const c = parseInt(active.dataset.vtC ?? '-1', 10);
                if (r < 0 || c < 0) return null;
                return [{ r1: r, c1: c, r2: r, c2: c }];
        };

        const commitSel = (
                mutate: (rects: SelRect[]) => void,
                restore: boolean,
                restoreFocus?: (rects: SelRect[]) => void,
        ) => {
                const rects = effectiveRects();
                if (!rects) return;
                const isFallback = rects !== selRects; // 单格退化：不为原本无选区的用户凭空画选框
                flushActiveCell();
                const before = serialize(data);
                const snapshot = rects.slice();
                mutate(snapshot);
                const after = serialize(data);
                if (after === before) return; // 无实际变化：保持当前 DOM 与选区，不触发重渲染
                // 选区批量操作（浮窗按钮/右键菜单触发）完成后选框即消失——
                // 不恢复选区（用户要求：一切浮窗按钮操作后选框不残留），光标修正仍执行
                pendingSelectionRestore = null;
                if (restoreFocus && !isFallback) restoreFocus(snapshot);
                else applyFocusRestore(0, 0, false);
                onCommit(after);
                clearSelection();
        };

        /** 选区内容类操作（加粗/对齐/底色/清空…）后的光标落位（2026-11-01 TA）：光标不落
         *  选区前端，而是落到"刚刚操作的选区紧贴着的后方"——选区阅读顺序末格（合并格归一
         *  到锚点格），光标放该格内容末尾 */
        const restoreSelEnd = (rects: SelRect[]) => {
                if (!table.contains(document.activeElement)) {
                        pendingFocusRestore = null; // 焦点本就不在表内：不抢焦点（与 applyFocusRestore 同护栏）
                        return;
                }
                let rMax = -1, cMax = -1;
                for (const rc of rects) {
                        for (let r = rc.r1; r <= rc.r2; r++) {
                                for (let c = rc.c1; c <= rc.c2; c++) {
                                        if (r > rMax || (r === rMax && c > cMax)) { rMax = r; cMax = c; }
                                }
                        }
                }
                const anchor = rMax >= 0 ? anchorIndex.get(`${rMax},${cMax}`) : undefined;
                pendingFocusRestore = anchor
                        ? { r: anchor.r, c: anchor.c, caretAtEnd: true, textOffset: null }
                        : { r: focusedR, c: focusedC, caretAtEnd: false, textOffset: null };
        };

        const selOps: SelOps = {
                get rects() { return selRects; },
                insRowAbove: () => commitSel(rects => {
                        let offset = 0;
                        for (const run of runsFromRects(rects, 'rows')) {
                                const n = run.end - run.start + 1;
                                insertRowsAbove(grid, run.start + offset, n);
                                offset += n;
                        }
                }, false, rects => shiftRestore(
                        runsFromRects(rects, 'rows').map(run => ({ at: run.start, d: run.end - run.start + 1 })),
                        undefined,
                )),
                insRowBelow: () => commitSel(rects => {
                        const runs = runsFromRects(rects, 'rows');
                        for (let i = runs.length - 1; i >= 0; i--) {
                                const run = runs[i];
                                insertRowsBelow(grid, run.end, run.end - run.start + 1);
                        }
                }, false, rects => shiftRestore(
                        runsFromRects(rects, 'rows').map(run => ({ at: run.end + 1, d: run.end - run.start + 1 })),
                        undefined,
                )),
                delRows: () => {
                        if (selRowCount(selRects) >= grid.length) {
                                new Notice('至少需要保留一行');
                                clearSelection(); // 保护拒绝：操作未执行，但选框按删除意图清除
                                return;
                        }
                        commitSel(rects => {
                                deleteRows(grid, runsFromRects(rects, 'rows').flatMap(run => rangeNums(run.start, run.end)));
                        }, false, rects => shiftRestore(
                                runsFromRects(rects, 'rows').map(run => ({ at: run.start, d: -(run.end - run.start + 1) })),
                                undefined,
                                true,
                        ));
                },
                insColLeft: () => commitSel(rects => {
                        let offset = 0;
                        for (const run of runsFromRects(rects, 'cols')) {
                                const n = run.end - run.start + 1;
                                insertColsLeft(grid, run.start + offset, n);
                                offset += n;
                        }
                }, false, rects => shiftRestore(
                        undefined,
                        runsFromRects(rects, 'cols').map(run => ({ at: run.start, d: run.end - run.start + 1 })),
                )),
                insColRight: () => commitSel(rects => {
                        const runs = runsFromRects(rects, 'cols');
                        for (let i = runs.length - 1; i >= 0; i--) {
                                const run = runs[i];
                                insertColsRight(grid, run.end, run.end - run.start + 1);
                        }
                }, false, rects => shiftRestore(
                        undefined,
                        runsFromRects(rects, 'cols').map(run => ({ at: run.end + 1, d: run.end - run.start + 1 })),
                )),
                delCols: () => {
                        if (selColCount(selRects) >= (grid[0]?.length ?? 0)) {
                                new Notice('至少需要保留一列');
                                clearSelection(); // 保护拒绝：操作未执行，但选框按删除意图清除
                                return;
                        }
                        commitSel(rects => {
                                deleteCols(grid, runsFromRects(rects, 'cols').flatMap(run => rangeNums(run.start, run.end)));
                        }, false, rects => shiftRestore(
                                undefined,
                                runsFromRects(rects, 'cols').map(run => ({ at: run.start, d: -(run.end - run.start + 1) })),
                                true,
                        ));
                },
                merge: () => {
                        if (!selRects.length) return;
                        // 6b：多次点选/框选累积的选区先做整体性检查——
                        // 外包框内无空洞（实心矩形）才允许整块合并，否则按用户规则报错
                        if (!isSolidUnion(selRects)) {
                                new Notice('所选区域不是完整矩形，无法合并');
                                return;
                        }
                        const bounds = unionSelBounds(selRects);
                        // 合并后选区结构已变（原格被吞进合并块），恢复选框只会让框贴在
                        // 合并块上"持续不消失"→ 不恢复，合并完成即清空选区
                        commitSel(() => {
                                mergeRange(grid, bounds.r1, bounds.c1, bounds.r2, bounds.c2);
                        }, false, () => applyFocusRestore(bounds.r1 - focusedR, bounds.c1 - focusedC, true));
                        clearSelection();
                },
                split: () => {
                        const targets: Array<[number, number]> = [];
                        forEachSelectedAnchor(selRects, (r, c) => {
                                const cd = grid[r][c];
                                if (cd.rs > 1 || cd.cs > 1) targets.push([r, c]);
                        });
                        if (!targets.length) {
                                new Notice('所选区域没有合并单元格');
                                return;
                        }
                        const wasFocusedAnchor = targets.some(([r, c]) => r === focusedR && c === focusedC);
                        const focusedInside = selRects.some(rc => rectContains(rc, focusedR, focusedC));
                        commitSel(() => {
                                for (const [r, c] of targets) splitCell(grid, r, c);
                        }, true, () => applyFocusRestore(0, 0, focusedInside && !wasFocusedAnchor));
                },
                bold: () => selOps.wrapTag('b'),
                italic: () => selOps.wrapTag('i'),
                // 样式族泛化底座（2026-11-04）：整格对称标签包裹，选区批量
                wrapTag: (tag: string) => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                grid[r][c].t = toggleWrapTag(grid[r][c].t, tag);
                        });
                }, true, restoreSelEnd),
                // 行内代码（markdown 反引号语法族）：整格包裹/解包
                code: () => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                grid[r][c].t = toggleWrapMd(grid[r][c].t, '`');
                        });
                }, true, restoreSelEnd),
                // 剥除选区整格的内联格式标签（span 一并剥除 = 字号一并清除）
                stripFormat: () => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                grid[r][c].t = stripInlineFormat(grid[r][c].t);
                        });
                }, true, restoreSelEnd),
                // 任务1：选区对齐（l/c/r；存进 Cell.a，重渲染后由内联样式生效）
                align: (mode) => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                const cd = grid[r][c];
                                if (mode === 'l') delete cd.a; // 左对齐是默认，字段瘦身
                                else cd.a = mode;
                        });
                }, true, restoreSelEnd),
                // 垂直对齐（t/m/b；存进 Cell.va，重渲染后由内联样式生效；顶对齐=默认，字段瘦身）
                alignV: (mode) => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                const cd = grid[r][c];
                                if (mode === 't') delete cd.va;
                                else cd.va = mode;
                        });
                }, true, restoreSelEnd),
                // 任务2：选区底色（null = 清除）
                setColor: (color) => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                const cd = grid[r][c];
                                if (color) cd.bg = color;
                                else delete cd.bg;
                        });
                }, true, restoreSelEnd),
                // 任务3：清空选区内容（不动行列结构，选区保持）
                clearContent: () => commitSel(rects => {
                        forEachSelectedAnchor(rects, (r, c) => {
                                grid[r][c].t = '';
                        });
                }, true, restoreSelEnd),
                // 任务2：取色弹窗（main.ts 提供弹窗实现）；无选区时对聚焦格取色（任务10）
                pickColor: () => {
                        const rects = effectiveRects();
                        if (!rects) return;
                        const first = rects[0];
                        const cd = grid[first.r1]?.[first.c1];
                        onPickColor(cd?.bg ?? '', (color) => selOps.setColor(color));
                },
        };

        const controller: TableController = {
                moveCell(dr: number, dc: number) {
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
                        refreshHeader(); // 立即重应用（同设置面板改 headerStyle 的即时刷新路径）
                        onCommit(serialize(data));
                        return !data.noHeaderBg;
                },
                addHeaderBg() {
                        if (!data.noHeaderBg) return false; // 本来就有：幂等，不重复添加
                        delete data.noHeaderBg;
                        refreshHeader();
                        onCommit(serialize(data));
                        return true;
                },
                toggleDiag() {
                        // 目标格：选区展开（可见格），无选区=聚焦格
                        const targets: Array<{ r: number; c: number }> = [];
                        if (selRects.length) {
                                for (const rc of selRects) {
                                        for (let r = rc.r1; r <= rc.r2; r++) {
                                                for (let c = rc.c1; c <= rc.c2; c++) {
                                                        if (visible(grid[r][c])) targets.push({ r, c });
                                                }
                                        }
                                }
                        } else if (focusedR >= 0 && focusedC >= 0 && grid[focusedR]?.[focusedC]) {
                                targets.push({ r: focusedR, c: focusedC });
                        }
                        if (!targets.length) return false;
                        const first = grid[targets[0].r][targets[0].c];
                        const turnOn = first.dg === undefined;
                        flushActiveCell();
                        let hit = false;
                        for (const { r, c } of targets) {
                                const cd = grid[r][c];
                                if (turnOn) {
                                        if (isDiag(cd)) continue;
                                        cd.dg = ''; // 光标随后进区1（右上）输入
                                        cd.t = diagPlainText(cd.t); // 存量 HTML → 纯文本（斜分格 t=纯文本语义）
                                        hit = true;
                                } else {
                                        if (!isDiag(cd)) continue;
                                        // 关：两区文本拼回 t（区2 在上、区1 在下，随视觉上下序），不丢内容
                                        const parts = [cd.t, cd.dg!].filter(s => s !== '');
                                        cd.t = parts.length ? parts.map(escapeHtml).join('<br>') : '';
                                        delete cd.dg;
                                        hit = true;
                                }
                        }
                        if (!hit) return false;
                        const f = targets[0];
                        pendingFocusRestore = { r: f.r, c: f.c, caretAtEnd: true };
                        commit();
                        return true;
                },
                async styleCall(pick) {
                        const cur = effTblStyle(data, settings);
                        const opts: Array<{ value: TblStyle; name: string; checked: boolean }> = [
                                { value: 'three', name: t('三线表', 'Three-line table'), checked: cur === 'three' },
                                { value: 'noline', name: t('无格线', 'No grid lines'), checked: cur === 'noline' },
                                { value: 'hline', name: t('全横线', 'Horizontal lines only'), checked: cur === 'hline' },
                        ];
                        const picked = await pick(opts);
                        if (!picked) return;
                        // 点当前生效项 = 显式取消本表样式（'off'：全局即使启用本表也不应用）
                        data.style = cur === picked ? 'off' : picked;
                        applyTableStyle();
                        commit();
                },
                /** 命令「删除表格样式」：只删不加——表格有样式（线风格/隔行/表头底色）→ 全部取消；
                 *  本来就没有 → 原样返回 false（调用方提示"无样式可删"） */
                toggleStyleAll() {
                        const hasAny = !!effTblStyle(data, settings) || effZebra(data, settings)
                                || ((settings.headerStyle ?? 'none') !== 'none' && !data.noHeaderBg);
                        if (!hasAny) return false;
                        // 全部取消：线风格显式关（防全局仍启用）、隔行关、表头底色关
                        if (settings.tblStyleEnabled && settings.tblStyle !== 'none') data.style = 'off';
                        else delete data.style;
                        data.zebra = false;
                        data.noHeaderBg = true;
                        refreshHeader();
                        applyTableStyle();
                        commit();
                        return true;
                },
                distributeCols() {
                        if (data.mode !== 'RC') return false;
                        const cols = grid[0]?.length ?? 0;
                        if (cols < 1) return false;
                        flushActiveCell();
                        if (!data.colWidths) data.colWidths = [];
                        // 按当前实际宽度（或设置的下限）求平均，保持总宽度不变
                        const firstRow = tbody.querySelector('tr');
                        const widths: number[] = [];
                        for (let c = 0; c < cols; c++) {
                                const td = Array.from(firstRow?.querySelectorAll<HTMLTableCellElement>('td') ?? [])
                                        .find(x => parseInt(x.dataset.vtC ?? '-1', 10) === c);
                                widths.push(data.colWidths[c] ?? td?.offsetWidth ?? settings.defaultColWidth);
                        }
                        const avg = Math.max(settings.rcMinColWidth, Math.round(widths.reduce((a, b) => a + b, 0) / cols));
                        for (let c = 0; c < cols; c++) data.colWidths[c] = avg;
                        pendingFocusRestore = { r: focusedR, c: focusedC, caretAtEnd: false };
                        rerenderMode();
                        onCommit(serialize(data));
                        return true;
                },
                distributeRows() {
                        if (data.mode !== 'RC') return false;
                        const rows = grid.length;
                        if (rows < 1) return false;
                        flushActiveCell();
                        if (!data.rowHeights) data.rowHeights = [];
                        // 自然行高取自 DOM（先全量锁定防止浏览器分摊），平均后保持总高不变
                        const trs = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr'));
                        const heights: number[] = [];
                        for (let r = 0; r < rows; r++) heights.push(data.rowHeights[r] ?? trs[r]?.offsetHeight ?? settings.defaultRowHeight);
                        const avg = Math.max(settings.rcMinRowHeight, Math.round(heights.reduce((a, b) => a + b, 0) / rows));
                        for (let r = 0; r < rows; r++) data.rowHeights[r] = avg;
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
                },
        };
        liveControllers.add(controller);

        /* ===== 边缘快捷加行/加列（改版 3：body 级浮层） =====
         *  焦点驱动：光标所在格在最后一行 → 底部加行条；在最后一列 → 右侧加列条。
         *  条挂 document.body（fixed 视口坐标）：Obsidian 代码块容器（.cm-embed-block 等）
         *  自带 overflow 裁剪 / contain 裁剪——el 内 fixed 被桌面容器裁剪（条"从未出现"），
         *  el 内 absolute 被全端裁剪（iPad 也看不见）。body 直挂免疫一切宿主容器样式。
         *  可见期间 rAF 轮询同步位置（wrap 滚动/页面滚动/缩放/布局变化全覆盖）；
         *  宿主 el 被移除或被新渲染替换（uid 变化）时自动清理。 */
        const edgeUid = `u${Math.random().toString(36).slice(2, 10)}`;
        el.dataset.vtEdgeUid = edgeUid;
        const addRowBar = document.body.createDiv({ cls: 'vt-edge-bar vt-edge-row', text: '+' });
        // 问题4：右侧加列条恢复（用户修正：取消的是"按住拖多列"，最简单的一次点击必须保留）
        const addColBar = document.body.createDiv({ cls: 'vt-edge-bar vt-edge-col', text: '+' });
        addRowBar.dataset.vtUid = edgeUid;
        addColBar.dataset.vtUid = edgeUid;

        const hideEdgeBars = () => {
                addRowBar.classList.remove('vt-edge-on');
                addColBar.classList.remove('vt-edge-on');
        };

        /** 问题8：编辑区可视矩形（.cm-scroller）。条是 body 直挂 fixed：任何 body 级定位元素
         *  都绘制在静态工作区外壳之上，只降 z-index 不够——必须按几何把条钳进编辑区矩形，
         *  表格滚到顶/滑出视口时条才不会压到 Obsidian 的标签栏与顶栏。 */
        const editorRect = () => {
                const sc = el.closest<HTMLElement>('.cm-scroller');
                if (sc) {
                        const r = sc.getBoundingClientRect();
                        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
                }
                return { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
        };

        const placeEdgeBars = () => {
                // 视口坐标（fixed 直挂 body，无裁剪）；用户环境无主题/插件 → 无 transform，rect 直读精确
                const wr = wrap.getBoundingClientRect();
                const tr = table.getBoundingClientRect();
                const vh = window.innerHeight;
                const doc = editorRect();
                // 底条：按钮与表格间距=5px（用户定值，电脑/移动端一致）；
                // HS/RC 托条显示时下移让开（托条高+间隙），平时精确 5px；
                // 视口下方空间不足（软键盘顶起等）时吸视口底，保证可点；
                // 问题8：同时吸编辑区底，不越出 .cm-scroller
                const hsH = hsBar.offsetHeight > 0 ? hsBar.offsetHeight + 6 : 0;
                // 问题8：左右边缘也钳进编辑区——表格横向滚出可视区时条不得画到侧栏/标签栏上
                const rowLeft = Math.max(doc.left + 2, Math.min(wr.left, doc.right - 20));
                addRowBar.style.left = `${Math.round(rowLeft)}px`;
                addRowBar.style.top = `${Math.round(Math.max(doc.top + 2, Math.min(wr.bottom + 5 + hsH, vh - 18, doc.bottom - 18)))}px`;
                addRowBar.style.width = `${Math.round(Math.max(18, Math.min(wr.width, doc.right - rowLeft - 2)))}px`;
                // 右条：贴 min(内容右缘, wrap 可视右缘)——普通窄表/滚到最右时贴内容右缘；
                // 末列超宽且未滚到时钉在 wrap 可视右缘（贴着可见边缘"等待"），不随不可见内容浮空；
                // 问题8：高度/顶边钳进编辑区矩形
                const wrapRightVis = wr.left + wrap.clientWidth;
                const colTop = Math.max(doc.top + 2, wr.top);
                addColBar.style.top = `${Math.round(colTop)}px`;
                addColBar.style.left = `${Math.round(Math.max(doc.left + 2, Math.min(tr.right + 2, wrapRightVis + 2, doc.right - 18)))}px`;
                addColBar.style.height = `${Math.round(Math.max(18, Math.min(wr.height - (colTop - wr.top), doc.bottom - colTop - 2)))}px`;
        };

        // rAF 轮询：显隐每帧按焦点实况校准（加固 2026-10-18：事件快照在移动端异步聚焦/
        // 焦点恢复延迟落定时会失真——事件时刻 activeElement 还没进表 → 误判隐藏后无人纠正，
        // 条"有时不出现"。事件驱动调用保留管即时性，轮询管兜底）；
        // 宿主销毁/被新渲染替换时自清理；条被外部摘除时挂回（同转换按钮 chartTick 保活）
        const edgeTick = () => {
                window.requestAnimationFrame(edgeTick);
                if (addRowBar.dataset.vtUid !== (el.dataset.vtEdgeUid ?? '')) {
                        addRowBar.remove();
                        addColBar.remove();
                        return;
                }
                if (!el.isConnected) {
                        addRowBar.remove();
                        addColBar.remove();
                        return;
                }
                // 自愈：宿主存活而条不在 DOM（曾被脱离期清理/外部移除）→ 挂回
                if (!addRowBar.isConnected) document.body.appendChild(addRowBar);
                if (!addColBar.isConnected) document.body.appendChild(addColBar);
                // 实况校准（内部 on 时含位置同步，无需重复 place）
                updateEdgeBars();
        };
        window.requestAnimationFrame(edgeTick);

        /** 焦点变化后刷新两条的显隐与位置（无表内焦点 = 全隐藏） */
        const updateEdgeBars = () => {
                // 问题4：拖拽预览期间加号不隐藏（用户令：隐藏后反而触发不了拖拽状态）；
                // 只有「无表内焦点 / 整表滚出编辑区」才隐藏
                if (!table.contains(document.activeElement)) {
                        hideEdgeBars();
                        return;
                }
                const doc = editorRect();
                const wr0 = wrap.getBoundingClientRect();
                // 问题8：整张表已滚出编辑区（上/下）→ 两条都不画，绝不压到标签栏/顶栏
                if (wr0.bottom < doc.top || wr0.top > doc.bottom) {
                        hideEdgeBars();
                        return;
                }
                const onLastRow = focusedR === grid.length - 1;
                const onLastCol = focusedC === (grid[0]?.length ?? 1) - 1;
                if (onLastRow || onLastCol) placeEdgeBars();
                addRowBar.classList.toggle('vt-edge-on', onLastRow);
                addColBar.classList.toggle('vt-edge-on', onLastCol);
        };

        const addRowAtEnd = () => {
                flushActiveCell();
                insertRowsBelow(grid, grid.length - 1, 1);
                // 问题6：RC 行高数组同步新行默认高度
                noteInsertedRows(data, grid.length - 1, 1, settings.defaultRowHeight);
                applyFocusRestore(0, 0, false);
                onCommit(serialize(data));
        };
        const addColAtEnd = () => {
                flushActiveCell();
                insertColsRight(grid, (grid[0]?.length ?? 1) - 1, 1);
                // 问题6：RC 列宽数组同步新列默认宽度
                noteInsertedCols(data, colCount(grid) - 1, 1, settings.defaultColWidth);
                applyFocusRestore(0, 0, false);
                onCommit(serialize(data));
        };

        /* ===== 浮窗回调接线（focus 处理器 / 选框锚点 / 创建后聚焦 三处同一套） ===== */
        /** 浮窗提交：先消费单格结构操作的聚焦修正，再写回 */
        const toolbarCommit = (s: string) => {
                const shift = toolbar.consumeFocusShift();
                applyFocusRestore(shift?.dr ?? 0, shift?.dc ?? 0, shift?.resetCaret ?? false);
                onCommit(s);
        };
        /** 滑动会话的数据通道（浮窗弹出条用，见 bar.ts applyFontSize）：值进了 grid → 标脏并走逐字输入
         *  同一条节流落盘（停顿 300ms 落盘；一直滑不停，满 1000ms 也落一次）；"立刻落盘"= 同一条通道
         *  不等节流。先标脏：实例已脱离文档时 flushInputCommit 会直接放弃，留给布局变化钩子兜底落盘 */
        const toolbarQueueInput = () => { pendingDirty = true; queueInputCommit(); };
        const toolbarFlushInput = () => { pendingDirty = true; flushInputCommit(true); };
        /** 弹出条因点击工具条自身而关闭后，焦点交还它引用的格子（按钮按下时保存的选区原样放回） */
        const toolbarRefocus = (r: number, c: number, sel: { a: number; b: number } | null) => {
                focusCell(r, c, false, sel ? sel.a : null, sel ? sel.b : null);
        };
        /** 浮窗文本类操作后按新 grid 源码重投聚焦格（防离焦投影回写旧值覆盖——不保存的根因）。
         *  sel（问题2/3）：处理后要保留的文字选区——重投后直接登记为待恢复的光标 / 选区，
         *  不依赖文档选区是否读得回来（焦点在弹出条输入框里时读不到） */
        const toolbarSyncCell = (rr: number, cc: number, sel?: { a: number; b: number } | null) => {
                const td2 = cellMap[rr]?.[cc];
                const cd2 = grid[rr]?.[cc];
                if (!td2 || !cd2 || isDiag(cd2)) return;
                if (isWysiwyg(td2)) resyncCellFromSource(td2, cd2.t);
                else {
                        // 显示态的格（焦点在弹出条上、表格刚重渲染过）：按新源码重投成显示态——
                        // 滑动会话中每一刻的字号照样看得见
                        populateCell(td2, cd2.t, grid, sourcePath, resolveImage, onTodoToggle(rr, cc), handleOpenLink);
                        td2.dataset.vtView = 'view';
                        scheduleMathRender(td2);
                }
                if (!sel) return;
                lastCaretRC = { r: rr, c: cc };
                lastCaretOffset = sel.a;
                lastCaretEnd = sel.b;
                syncTableFocusCaret(rr, cc);
        };
        /** 浮窗挂到某格上（show / 重渲染后的 rebind 同一套参数） */
        const toolbarBind = (td: HTMLElement, r: number, c: number, rebind: boolean) => {
                const args = [td, data, r, c, toolbarCommit, flushActiveCell,
                        () => onConvertToMd(grid), () => onConvertToHtml(grid), selOps, toolbarSyncCell,
                        toolbarQueueInput, toolbarFlushInput, toolbarRefocus, projectActiveCellNow] as const;
                if (rebind) toolbar.rebind(...args);
                else toolbar.show(...args);
        };
        /** 浮窗挂载（2026-10-31：focus 处理器与 pointerdown 自愈共用接线；问题1 起选框锚点也走这里） */
        const showBarForCell = (td: HTMLElement) => {
                const { r, c } = tdCoords(td);
                if (r < 0 || c < 0) return;
                showEditingUi();
                updateEdgeBars();
                syncFillHandle();
                if (Platform.isDesktop) {
                        if (!settings.enableDesktopToolbar) return;
                        toolbar.setBottomBar((settings.desktopToolbarStyle ?? 'floating') === 'bottom');
                } else {
                        if (!settings.enableMobileToolbar) return;
                        toolbar.setBottomBar((settings.mobileToolbarStyle ?? 'floating') === 'bottom');
                }
                toolbarBind(td, r, c, false);
        };
        /** 问题1：选框在场 ⇒ 浮窗在场。浮窗原本只随 td focus 挂载：没聚焦任何格就直接
         *  Ctrl+Shift 框选 / 双击选格，或焦点被挪到命令面板这类"不清选框"的地方时，选框出来了
         *  浮窗却不在——合并 / 加粗 / 对齐这些批量操作全在浮窗上，选了没处点。
         *  按锚点格重挂（已在场则不动）：表内有焦点 → 聚焦格；否则选框左上角的格。 */
        const ensureSelectionBar = () => {
                if (!selRects.length || !table.closest('.cm-editor')) return;
                const ae = document.activeElement;
                let td: HTMLElement | null = null;
                if (ae instanceof HTMLElement && ae.matches('td') && table.contains(ae)) td = ae;
                if (!td) {
                        const rc = selRects[0];
                        td = cellMap[rc?.r1]?.[rc?.c1] ?? null;
                }
                if (!td || toolbar.shownFor(td)) return;
                showBarForCell(td);
        };
        // 任务5：按住加号拖动 → 淡色预览 → 松手批量定型；单击仍只加一行/列。
        // 阈值按"每格 0.75 个表格单位"计算：拖过 0.75*unit 显示第 1 格，每再多 0.75*unit 多显示 1 格。
        const clearExpandPreview = () => {
                wrap.parentElement?.querySelectorAll('.vt-expand-preview').forEach(el => el.remove());
                document.querySelectorAll('.vt-expand-preview').forEach(el => el.remove());
        };
        const showExpandPreview = (count: number) => {
                clearExpandPreview();
                if (count <= 0) return;
                const wr = wrap.getBoundingClientRect();
                const tr = table.getBoundingClientRect();
                const preview = document.body.createDiv({ cls: 'vt-expand-preview vt-expand-row' });
                // 问题8：层级交回 CSS（z-index:1），避免压在 Obsidian 顶条之上；
                // 预览同样是 body 直挂 fixed → 高度按编辑区剩余空间截断，绝不越出 .cm-scroller
                const doc = editorRect();
                const unit = (data.rowHeights?.[data.rowHeights.length - 1] ?? 28);
                const maxH = Math.max(0, doc.bottom - (tr.bottom + 2) - 2);
                preview.style.left = `${Math.round(wr.left)}px`;
                preview.style.top = `${Math.round(Math.min(tr.bottom + 2, doc.bottom - 2))}px`;
                preview.style.width = `${Math.round(Math.min(tr.width, wr.width))}px`;
                preview.style.maxHeight = `${Math.round(maxH)}px`;
                const cols = grid[0]?.length ?? 1;
                for (let i = 0; i < count; i++) {
                        const line = preview.createDiv({ cls: 'vt-expand-preview-line' });
                        line.style.height = `${unit}px`;
                        for (let c = 0; c < cols; c++) line.createDiv({ cls: 'vt-expand-preview-cell' });
                }
        };
        // 按下即执行（pointerdown 统一鼠标/触摸）：iPad 上 touchstart 的默认行为会把焦点从 td 拉走
        // （条非可聚焦 → 离焦 → 条消失 → 点击落空），preventDefault pointerdown 拦不住它，
        // 必须 touchstart 也 preventDefault 才能保住焦点链路。
        addRowBar.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
        addColBar.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
        addColBar.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                // 问题4：列方向只做最简单的一次点击（多列拖拽扩展按用户要求已取消）
                addColAtEnd();
        });
        addRowBar.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                if (!settings.enablePlusDragExpand) {
                        addRowAtEnd();
                        return;
                }
                // 问题4：拖拽态不隐藏加号（用户令：隐藏后反而触发不了拖拽状态）。
                // 只在 pointerup 落定后才按新焦点重算显隐（updateEdgeBars）
                const start = e.clientY;
                const unit = (data.rowHeights?.[data.rowHeights.length - 1] ?? 28);
                let count = 0;
                const move = (ev: PointerEvent) => {
                        const next = Math.max(0, Math.floor((ev.clientY - start) / (unit * 0.75)));
                        if (next !== count) { count = next; showExpandPreview(count); }
                };
                const finish = () => {
                        window.removeEventListener('pointermove', move);
                        window.removeEventListener('pointerup', finish);
                        window.removeEventListener('pointercancel', finish);
                        window.clearTimeout(staleGuard);
                        clearExpandPreview();
                        flushActiveCell();
                        const n = count > 0 ? count : 1;
                        insertRowsBelow(grid, grid.length - 1, n);
                        noteInsertedRows(data, grid.length - n, n, settings.defaultRowHeight);
                        applyFocusRestore(0, 0, false);
                        onCommit(serialize(data));
                        updateEdgeBars(); // 落定后按新焦点重显加号
                };
                // 拖拽中表格被销毁（切阅读模式/编辑）时清掉 body 级预览残影
                const staleGuard = window.setTimeout(() => {
                        if (!el.isConnected) {
                                window.removeEventListener('pointermove', move);
                                window.removeEventListener('pointerup', finish);
                                window.removeEventListener('pointercancel', finish);
                                clearExpandPreview();
                        }
                }, 800);
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', finish);
                window.addEventListener('pointercancel', finish);
        });

        /** 跳出表格：先清选区失焦（同步触发内容提交与编辑 UI 收起），再延迟把编辑器光标移到代码块上方/下方文本行 */
        const exitTable = (td: HTMLElement, direction: -1 | 1) => {
                if (selRects.length) clearSelection();
                td.blur();
                window.setTimeout(() => onExitTable(direction), 0);
        };

        /** 任务6：待办勾选点击写回——切换源文本中的第 idx 个待办标记并提交重渲染 */
        const onTodoToggle = (r: number, c: number) => (idx: number, checked: boolean) => {
                flushActiveCell();
                // 勾选触发整表重建：先让聚焦格干净失焦，否则重建摘除 DOM 后
                // iOS 会把插入符绘制成异常的缩小版（贴在 checkbox 附近）
                const active = document.activeElement;
                if ((active != null && active.instanceOf(HTMLElement)) && table.contains(active)) active.blur();
                const cd = grid[r][c];
                const next = toggleTodoMark(cd.t, idx, checked);
                if (next === cd.t) return;
                cd.t = next;
                onCommit(serialize(data));
        };

        /** 不重建的补偿（见 cleanInstances）：公式格只在整表渲染时求值——就地重算显示态的公式格 */
        const refreshFormulaCells = () => {
                for (let r = 0; r < grid.length; r++) {
                        for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
                                const cd = grid[r]?.[c];
                                const td = cellMap[r]?.[c];
                                // 正在编辑的格（wysiwyg）显示的是公式原文，不碰
                                if (!cd || !td || !visible(cd) || isDiag(cd) || isWysiwyg(td)) continue;
                                if (!/^=[A-Z]+\(/i.test(cd.t)) continue;
                                populateCell(td, cd.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
                        }
                }
        };
        /** 本实例登记到宿主 el 上（见 hostInstances）：下一轮处理器在同一个 el 上跑时据此沿用 / 接管 */
        let handoverOut: string | null = null;
        hostInstances.set(el, {
                clean: null,
                live: () => table.isConnected && el.contains(table),
                refresh: refreshFormulaCells,
                get handedOver() { return handoverOut; },
                takeOver: (incoming: string): string | null => {
                        if (!shouldProjectDomIntoGrid(gridStructureDirty) || !pendingDirty) return null;
                        const mine = serialize(data);
                        if (sameSource(mine, incoming)) return null; // 脏标记只是没清：内容与文件一致
                        // 文件必须还是我上次写回的样子，否则是外部改动（撤销 / 别处编辑）→ 以文件为准
                        if (!sameSource(lastCommittedSource, incoming)) return null;
                        flushDiagZone();
                        const out = serialize(data);
                        pendingDirty = false;
                        // 光标：每敲一键都登记过（projectActiveCellNow），此刻就是最新位置。接管触发的
                        // 重渲染也要把焦点接回原处——没有恢复请求就登记一个，有的（上次写回时的旧光标、
                        // 同一格）换成最新的；创建表格的请求（带 expires）与指向别格的请求不碰
                        const req = pendingFocusRestore;
                        if (lastCaretRC && lastCaretOffset != null && (!req || (req.expires === undefined
                                && req.r === lastCaretRC.r && req.c === lastCaretRC.c))) {
                                pendingFocusRestore = {
                                        r: lastCaretRC.r, c: lastCaretRC.c, caretAtEnd: false,
                                        textOffset: lastCaretOffset, textOffsetEnd: lastCaretEnd,
                                };
                        }
                        handoverOut = out; // 先记后交：提交同步重入处理器时那一轮据此登记 clean
                        commit();
                        return out;
                },
        });
        /** 登记"即将写回的源码写出后 DOM 已与之一致"（见 hostInstances ①）：宿主因它重跑 postProcessor
         *  时不重建本实例。必须在 onCommit 之前调用——宿主的处理器可能在 replaceRange 里同步重入 */
        const markClean = (out: string) => {
                const inst = hostInstances.get(el);
                if (inst) inst.clean = { source: out, at: Date.now() };
        };
        // 按接管代为落盘的源码建的表：那次落盘也会让宿主再跑一次处理器——沿用本实例，别再重建一遍
        if (builtFromHandover) markClean(source);

        // iPad bug3：点表内新格时旧格 blur 的延迟判定先于新格 focus 执行（WebKit 触摸聚焦慢一拍），
        // 会被误判为"离表"→ commit 重建销毁用户正点击的格 → 要点两次才进编辑。
        // 表内 pointerdown 时打时间戳，blur 判定在窗口期内直接豁免，等新格 focus 自然接管
        let lastTablePointerDown = 0;
        /** 最近一次表内 pointerdown 的目标格（D 案豁免：真机 CM 干预会把 activeElement 挪走，
         *  同格点击也走 blur 离表判定 → 浮窗被 hide 且编辑态被摘，focus 不重发无法恢复） */
        let recentPointerTd: HTMLElement | null = null;
        table.addEventListener('pointerdown', () => {
                lastTablePointerDown = Date.now();
        }, true);

        grid.forEach((row, r) => {
                cellMap[r] = [];
                const tr = tbody.createEl('tr');
                // 行内可见格的 DOM 首末位置：合并占位会让某行只剩一个可见格（它同时是 DOM
                // first 与 last），主题的 td:first-child/:last-child 清边框规则会误杀它的内部边框
                const visCols: number[] = [];
                row.forEach((cd, i) => { if (visible(cd)) visCols.push(i); });
                const domFirstCol = visCols.length ? visCols[0] : 0;
                const domLastCol = visCols.length ? visCols[visCols.length - 1] : 0;
                row.forEach((cellData, c) => {
                        if (!visible(cellData)) return;

                        const td = tr.createEl('td');
                        td.contentEditable = 'true';
                        td.dataset.vtR = String(r);
                        td.dataset.vtC = String(c);
                        cellMap[r][c] = td;
                        if (cellData.rs > 1) {
                                td.rowSpan = cellData.rs;
                                // 贴底合并格：DOM 在起始行，CSS 的 tr:last-child 让位规则判不到它，
                                // 其 border-bottom 会与 wrap 外框叠成 2px（"合并到边缘后那部分边缘变厚"）
                                if (r + cellData.rs >= grid.length) td.addClass('vt-edge-bottom');
                        }
                        if (cellData.cs > 1) td.colSpan = cellData.cs;
                        // 贴边格打标：rowspan 占位会让某些行的可见格数量变少，CSS 的
                        // :first-child/:last-child 按 DOM 位置判定会误伤"不贴缘的格"
                        //（其内部竖线被错误让位 → 合并旁出现一段缺失的边框）——按逻辑列跨度判定才准
                        if (c === 0) td.addClass('vt-edge-left');
                        if (c + cellData.cs >= colCount(grid)) td.addClass('vt-edge-right');
                        // DOM 首末但逻辑不贴缘的格：主题的 :first-child/:last-child 规则会清到它的
                        // 内部边框（合并格旁竖线缺失）——prot 类强制内边框，与 edge 让位类互斥
                        if (c === domFirstCol && c > 0) td.addClass('vt-prot-left');
                        if (c === domLastCol && c + cellData.cs < colCount(grid)) td.addClass('vt-prot-right');
                        // 单元格级对齐/底色（任务1/2）
                        if (cellData.a) td.style.textAlign = cellData.a === 'c' ? 'center' : cellData.a === 'r' ? 'right' : 'left';
                        // 垂直对齐（t=顶/m=中/b=底；缺省=顶=CSS 默认不写）。斜分格两区贴角，不适用
                        if (cellData.va && !isDiag(cellData)) {
                                td.style.verticalAlign = cellData.va === 'm' ? 'middle' : cellData.va === 'b' ? 'bottom' : 'top';
                        }
                        if (cellData.bg) {
                                td.style.background = cellData.bg;
                                td.style.color = contrastTextColor(cellData.bg);
                        }

                        if (isDiag(cellData)) {
                                // 斜分格：独立显示结构（对角线+两区+占位），不进 wysiwyg 段系统；
                                // 编辑事件委托绑一次（populate 重建子 DOM 不丢）
                                buildDiagDom(td, cellData.dg!, cellData.t);

                                bindDiagTd(td, {
                                        move: (dr, dc) => moveFocus(dr, dc),
                                        onZoneFocus: (zone) => {
                                                // zone 获焦（点击 zone 直接编辑 / enterDiagZone 程序转移）：
                                                // 登记聚焦状态与编辑 UI（与普通格 td focus 分支同语义）
                                                focusedR = r;
                                                focusedC = c;
                                                activeController = controller;
                                                prepareDiagEdit(td);
                                                td.dataset.vtDiagZone = zone.classList.contains('vt-diag-a') ? 'a' : 'b';
                                                showEditingUi();
                                                updateEdgeBars();
                                                syncFillHandle();
                                                // 不弹工具条：加粗等源码域操作对两区纯文本不适用
                                        },
                                        onExitCell: () => {
                                                // 区2 Enter 出格：写回区内容（focusout 自动）后跳下一行格
                                                moveFocus(1, 0);
                                        },
                                        onZoneLeave: () => {
                                                // 区失焦且目标可能在格外：延迟一拍按焦点实际落点收尾
                                                window.setTimeout(() => {
                                                        if (td.contains(document.activeElement)) return;
                                                        finishDiagEdit();
                                                }, 0);
                                        },
                                });
                        } else {
                                populateCell(td, cellData.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
                        }

                        // 所见即所得：编辑态混合 DOM（默认渲染、光标进块切源码）；斜分格不进段系统
                        const wysiwygCtx: WysiwygCtx = {
                                sourcePath,
                                resolveImage,
                                imgResizeEnabled: settings.enableImgResize,
                                noColorFontWrapper: settings.noColorFontWrapper,
                                onTodoToggle: onTodoToggle(r, c),
                                onOpenLink: handleOpenLink,
                                onMdGridPaste: (r0, c0, rows) => { pasteGridRows(r0, c0, rows, false); clearSelection(); },
                                // 问题1：每个输入字符落盘一次（合帧），不再依赖 blur/layout-change
                                onInput: () => queueInputCommit(),
                                renderPasses: (el) => {
                                        renderInlineCode(el);
                                        renderMarkdown(el);
                                        renderTodos(el, onTodoToggle(r, c));
                                        renderImages(el, sourcePath, resolveImage);
                                        renderWikiLinks(el, handleOpenLink);
                                },
                        };
                        if (!isDiag(cellData)) attachWysiwyg(td, wysiwygCtx);

                        // 1a/1b：Ctrl(Cmd)+Shift+点选/框选；普通单击解除全部选中
                        td.addEventListener('pointerdown', (e) => {
                                // 斜分格：按点击点相对对角线的位置预选区（上=区1右上 / 下=区2左下），
                                // 后续 td focus 事件按此路由 zone
                                if (isDiag(cellData)) {
                                        td.dataset.vtDiagZone = pointInZoneA(td, e.clientX, e.clientY) ? 'a' : 'b';
                                }
                                if (!td.closest('.cm-editor') || e.button !== 0) return;
                                recentPointerTd = td; // D 案豁免标记：本格点击（配合 blur 判定）
                                const resetDown = () => {
                                        window.removeEventListener('pointerup', resetDown);
                                        window.removeEventListener('pointercancel', resetDown);
                                };
                                window.addEventListener('pointerup', resetDown);
                                window.addEventListener('pointercancel', resetDown);
                                if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
                                        e.preventDefault(); // 不进入编辑、不产生文本选区
                                        const { r, c } = tdCoords(td);
                                        startGesture(r, c);
                                        renderSel(normCell(r, c));
                                        return;
                                }
                                const { r, c } = tdCoords(td);
                                if ((Platform.isMobile || Platform.isTablet) && selRects.length) {
                                        // 移动端连续多选：点选区内格子 → 清除全部选中（回到编辑）；
                                        // 点选区外 → 无反应（不清空、不聚焦、不弹键盘），把添加留给双击
                                        if (selRects.some(rc => rectContains(rc, r, c))) clearSelection();
                                        else e.preventDefault();
                                        return;
                                }
                                if (selRects.length) clearSelection();
                                // 浮窗自愈（2026-10-31）：焦点仍在本格但浮窗已丢（任何路径误杀后
                                // 焦点未离格 → 同格再点永远不触发 focus 事件，浮窗成死态）→ 本次
                                // 点击重挂。真机"点两次浮窗消失"的兜底防线
                                if (document.activeElement === td && !toolbar.shownFor(td)) {
                                        showBarFor();
                                }
                        });

                        // 浮窗重挂（2026-10-31）：focus 处理器与 pointerdown 自愈共用接线
                        // （接线本体在 showBarForCell，选框锚点 ensureSelectionBar 同走那里）
                        const showBarFor = () => showBarForCell(td);
                        td.addEventListener('focus', () => {
                                if (!td.closest('.cm-editor')) {
                                        td.blur();
                                        return;
                                }
                                focusedR = r;
                                focusedC = c;
                                activeController = controller;
                                // 模块级焦点登记（配套函数尾部 revive 回退链）：焦点被 CM/内核挪到
                                // 编辑器容器后若发生被动重渲染（场景8），reviveRC 记不到（焦点已不在
                                // el 内），回退用此登记恢复同格
                                lastTableFocus = { host: el, r, c, at: Date.now(), off: null, end: null };
                                // 斜分格：不进 wysiwyg 段系统。状态登记在 zone 的 onZoneFocus 里，
                                // 此处只负责把焦点路由到目标 zone（点空白处/键盘导航进入）
                                if (isDiag(cellData)) {
                                        prepareDiagEdit(td);
                                        enterDiagZone(td);
                                        return;
                                }
                                // iPad bug2：无条件重写 innerHTML 会破坏 WebKit 已放置的 caret（光标缩成小点）。
                                // 仅在渲染态（populateCell 输出）进入编辑时才换回源 html，并主动把光标放到格尾。
                                if (td.dataset.vtView !== 'edit') {
                                        td.dataset.vtView = 'edit';
                                        const src = grid[r][c].t;
                                        enterWysiwyg(td, src, wysiwygCtx);
                                        placeCaretAtSourceOffset(td, src.length);
                                        // 首次点击进入走的不是 focusCell（浏览器原生聚焦→本事件）：
                                        // 这里放好的光标同样会被随后的选区复位冲掉 → 同款下一帧复核
                                        reassertCaretNextFrame(td, () => {
                                                if (td.dataset.vtView !== 'edit') return;
                                                placeCaretAtSourceOffset(td, (grid[r]?.[c]?.t ?? '').length);
                                        });
                                }
                                showBarFor();
                                // 填充柄短时自愈（2026-11-17 题3）：进入编辑态后极短时间先清再补——
                                // 不深究个别场景柄消失的成因，统一强制按当下状态重挂（原有→刷新；
                                // 原无→补上）。拖动中 hide/showAt 自带保护不受影响
                                window.setTimeout(() => {
                                        if (!el.isConnected || document.activeElement !== td) return;
                                        fillHandle?.hide();
                                        syncFillHandle();
                                }, 150);
                        });

                                        // 区编辑收尾：dataset 暂存写回 grid → 重建显示态 → commit 判定
                                        //（与普通格 blur 同语义；zone focusout 出格时延迟一拍调用，
                                        //  用焦点实际落点判定，规避 iPad relatedTarget=null 误判）
                                        const finishDiagEdit = () => {
                                                const cell2 = grid[r]?.[c];
                                                if (!cell2 || !isDiag(cell2)) return;
                                                const aTxt = td.dataset.vtDiagA ?? cell2.dg!;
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
                                                        if (contentChanged) { commit(); pendingDirty = false; }
                                                        return;
                                                }
                                                autoExpandRowHeight(td, data, r, contentChanged);
                                                exitDiagEdit(td, cell2.dg!, cell2.t);
                                                td.dataset.vtView = 'view';
                                                if (table.contains(document.activeElement)) return; // 切格：焦点仍在表内
                                                if (Date.now() - lastTablePointerDown < 400) return; // iPad bug3 同款保护
                                                commit();
                                                const uiClick = document.body.dataset.vtBarClick === '1'
                                                        || document.body.dataset.vtModeClick === '1';
                                                if (!uiClick) {
                                                        toolbar.hide();
                                                        hideEditingUi();
                                                }
                                                updateEdgeBars();
                                        };

                        td.addEventListener('blur', (e) => {
                                // 行列移动/删除已改变 grid 顺序：本实例 td 坐标已过期，跳过投影与二次提交
                                if (!shouldProjectDomIntoGrid(gridStructureDirty)) return;
                                // 问题6：焦点落进本表浮窗的弹出条（颜色输入框 / 字号滑条拿走了焦点）——这是
                                // 在用工具，不是离表。旧路径把它当离表：退出 wysiwyg、hide 浮窗 → closePopups
                                // 把滑条本身销毁，托条一碰就断、根本拖不了。这里只把编辑内容投影进 grid：
                                // 编辑态、浮窗、弹出条都不动；弹出条关闭后由 schedulePopupSettle 按焦点实际落点收尾。
                                // 去向同时看 relatedTarget 与 activeElement（各浏览器 blur 事件内 activeElement
                                // 的更新时机不一致），排在 D 案 500ms 豁免之前——那条分支不排收尾定时器
                                {
                                        const rel = (e).relatedTarget as HTMLElement | null;
                                        const toPopup = !!rel && !!rel.closest('.vt-c-strip, .vt-a-strip');
                                        if (document.body.dataset.vtPopupOpen === '1' && toolbar.cellEl === td
                                                && grid[r]?.[c] && !isDiag(grid[r][c]) && (toPopup || toolbarAnchorCell() === td)) {
                                                const cellNow = grid[r][c];
                                                const htmlS = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
                                                if (cellNow.t !== htmlS) {
                                                        cellNow.t = normalizeCellNewlines(htmlS);
                                                        pendingDirty = true;
                                                }
                                                // 光标 / 选区登记：焦点已不在格内、实时读不到，用按钮按下时的快照
                                                const ss = toolbar.getSavedSel();
                                                lastCaretRC = { r, c };
                                                lastCaretOffset = ss ? ss.a : null;
                                                lastCaretEnd = ss && ss.b > ss.a ? ss.b : null;
                                                syncTableFocusCaret(r, c);
                                                schedulePopupSettle(td, r, c);
                                                return;
                                        }
                                }
                                // D 案（2026-10-18）：点击本格引发的 blur 整体跳过——真机 CM/内核干预会把
                                // activeElement 挪走（同格点击也触发 blur 离表判定），旧路径会投影转渲染态、
                                // hide 浮窗、摘编辑态，且 focus 不重发 → 浮窗"干脆消失不回来"（换格再回才重现）。
                                // 本格点击无离表语义：跳过 UI 收尾，但编辑内容必须投影+落盘——
                                // 用户可能下一步直接点 Obsidian 阅读模式按钮（widget 被摘除，
                                // layout-change 可能先于/晚于摘除派发，漏掉就丢字）
                                if (recentPointerTd === td && Date.now() - lastTablePointerDown < 500) {
                                        const html = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
                                        const cellNow = grid[r]?.[c];
                                        if (cellNow && cellNow.t !== html) {
                                                cellNow.t = normalizeCellNewlines(html);
                                                pendingDirty = true;
                                        }
                                        // 2026-12-20 用户报「快速切格后迅速离开表格，浮在表格上的东西不消失」：
                                        // 本分支为防同格点击被误判成离开而直接返回、不做收尾——用户若在半秒内
                                        // 真的离开了表格（没有新的表内点击），就再没有人收尾。等这次点击满 500ms
                                        // 后复核一次：期间没有新的表内点击、焦点也不在本表 → 重走一遍失焦收尾
                                        window.setTimeout(() => {
                                                if (Date.now() - lastTablePointerDown < 500 || !td.isConnected) return;
                                                if (table.contains(document.activeElement)) return;
                                                td.dispatchEvent(new FocusEvent('blur', { relatedTarget: document.activeElement }));
                                        }, 520 - (Date.now() - lastTablePointerDown) + 30);
                                        return;
                                }
                                // 真离表收尾（CM 挪移走 500ms 豁免分支的 return 不会到这里）：
                                // 清模块级焦点登记，防 Tab/点表外离表后的重渲染把焦点抢回表格
                                if (lastTableFocus?.host === el) lastTableFocus = null;
                                const cell = grid[r]?.[c];
                                if (!cell) return; // 结构操作（删行/列等）重渲染 detach 本格时触发 blur：数据已不在
                                fillHandle?.hide(); // 焦点离开格子：填充柄随选区/焦点状态由 sync 重新校正
                                if (isDiag(cell)) {
                                        // 斜分格收尾只走 zone 的 onZoneLeave（td 在进入 zone 编辑时已 blur 过一次）；
                                        // 这里仅防程序性 blur td 时误走普通格投影
                                        if (!td.contains(document.activeElement)) finishDiagEdit();
                                        return;
                                }
                                // D2（2026-10-31，"点两次浮窗消失"真机第二轮）：焦点落点为劫持形态
                                // （无落点/body/本表之外的编辑器内部）——CM/内核挪移焦点，非用户离表。
                                // 与 D 案 500ms 窗口互补：窗口管点击瞬间的同步挪移，这里管迟到的异步
                                // 挪移（真机存在 >500ms 的挪移，pw 模拟不出）。劫持不是离表：只投影数据
                                // （内容不丢），不 hide 浮窗、不摘编辑态——焦点归位时 focus 处理器自然
                                // 重挂一切；真离表的 UI 收口各有其主：点表外由 onOutsidePointer
                                // （pointerdown capture 层）即时处理，Tab 离表落点必是真实可聚焦元素
                                // （非劫持形态，走下方原路径）。
                                const stealDest = ((e).relatedTarget as HTMLElement | null)
                                        ?? (document.activeElement as HTMLElement | null);
                                if (isStealLikeFocus(stealDest, el)) {
                                        const htmlS = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
                                        if (cell.t !== htmlS) {
                                                cell.t = htmlS;
                                                pendingDirty = true;
                                                autoExpandRowHeight(td, data, r, true);
                                        }
                                        // 表外点击佐证（onOutsidePointer 刚收过 pointerdown）：浮窗/选区
                                        // 已被那一层收走，这里只补侧边把手；纯劫持不动（归位时原样恢复）
                                        // 问题1：选框还在就不能收编辑态——选框的操作全靠浮窗，收了就没处点
                                        if (Date.now() - lastOutsidePointerAt < 400 && !selRects.length) hideEditingUi();
                                        // 劫持后若焦点永不归位：延迟兜底 commit，防编辑滞留内存
                                        window.setTimeout(() => {
                                                // 先无条件落盘：切阅读模式可能已摘除 widget，不能因此丢掉编辑
                                                if (pendingDirty && !table.contains(document.activeElement) && !isImeSinkElement(document.activeElement)) {
                                                        pendingDirty = false;
                                                        commitKeepingSelection();
                                                }
                                                if (!table.isConnected || table.contains(document.activeElement)) return;
                                                // 焦点暂驻内部 imeSink（正在承接输入法合成）：不得退出 wysiwyg 或收掉浮窗
                                                if (isImeSinkElement(document.activeElement)) return;
                                                // 离表自动渲染（2026-11-18 题6 / 2026-11-19 TA：100ms）——
                                                // 劫持分支只投影数据不渲染——焦点最终没归位（用户点表外
                                                // 正文等）时，把该格渲染回显示态，块不停留源码态
                                                if (isWysiwyg(td)) exitWysiwyg(td);
                                                populateCell(td, cell.t, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
                                                td.dataset.vtView = 'view';
                                                scheduleMathRender(td);
                                                // 若确已退出编辑态且无选区/弹出条/焦点恢复在途，同步收起浮窗与编辑态，
                                                // 避免“光标消失、退出编辑态、浮窗残留且按钮还能用”的分裂状态
                                                const uiClick = document.body.dataset.vtBarClick === '1'
                                                        || document.body.dataset.vtModeClick === '1';
                                                const popupOpen = toolbar.popupOpen || document.body.dataset.vtPopupOpen === '1';
                                                if (shouldHideToolbarOnD2Timeout({
                                                        tableConnected: table.isConnected,
                                                        focusInTable: table.contains(document.activeElement),
                                                        focusInImeSink: isImeSinkElement(document.activeElement),
                                                        hasSelection: selRects.length > 0,
                                                        popupOpen,
                                                        uiClick,
                                                        restorePending: !!pendingFocusRestore || focusRestoreArmed || !!pendingImeTransfer,
                                                })) {
                                                        if (toolbar.cellEl === td) toolbar.hide();
                                                        hideEditingUi();
                                                        updateEdgeBars();
                                                }
                                        }, 100);
                                        return;
                                }
                                const html = normalizeCellHtml(stripRcHandles(isWysiwyg(td) ? projectSource(td) : td.innerHTML));
                                if (isWysiwyg(td)) exitWysiwyg(td);
                                const contentChanged = cell.t !== html;

                                if (contentChanged) {
                                        cell.t = html;
                                        pendingDirty = true; // 有未提交编辑：等 layout-change 兜底提交（容器可能只是被隐藏）
                                }
                                // 表格已脱离 DOM（未离焦就切预览/视图切换，宿主摘除时触发 blur）：
                                // 数据已更新进内存 grid，但延迟 commit 会因 isConnected 检查直接放弃，
                                // 本次编辑只存在于即将销毁的实例里 → "切预览刚编辑的内容被删"。
                                // 这里立即提交一次写回文件（contentChanged 才提交，避免重渲染摘格时双写）
                                if (!table.isConnected) {
                                        if (contentChanged || pendingDirty) {
                                                pendingDirty = false;
                                                commit();
                                        }
                                        return;
                                }
                                autoExpandRowHeight(td, data, r, contentChanged);
                                populateCell(td, html, grid, sourcePath, resolveImage, onTodoToggle(r, c), handleOpenLink);
                                td.dataset.vtView = 'view';
                                scheduleMathRender(td);

                                // iPad bug1：WebKit 派发 blur 时 relatedTarget 常为 null（切格被误判成离表），
                                // commit → 整表重渲染会把用户正点击的目标 td 销毁，导致切格要点两次。
                                // 改为延迟一拍，用焦点实际落点判定：仍在表内 = 切格，不 commit 不收 UI。
                                if ((e).relatedTarget) {
                                        // 支持相关目标的浏览器：沿用同步判定，行为不变
                                        const related = (e).relatedTarget as HTMLElement | null;
                                        if (related?.closest('.vt') !== td.closest('.vt')) {
                                                commitKeepingSelection();
                                                const uiClick = document.body.dataset.vtBarClick === '1'
                                                        || document.body.dataset.vtModeClick === '1';
                                                // 问题1：选框在场时浮窗留着——批量操作（合并 / 加粗 / 对齐…）都在浮窗上
                                                if (!uiClick && !selRects.length) {
                                                        toolbar.hide();
                                                        if (!table.contains(document.activeElement)) hideEditingUi();
                                                }
                                                updateEdgeBars();
                                        }
                                } else {
                                        window.setTimeout(() => {
                                                // task1 修复：widget 被换掉也要先落盘已投影的编辑内容。
                                                // 旧实例写回有幂等保护（源码未变则 CM 事务无改动），不会覆盖新内容。
                                                if (pendingDirty && !table.contains(document.activeElement)) {
                                                        pendingDirty = false;
                                                        commitKeepingSelection();
                                                }
                                                if (!table.isConnected) return;
                                                if (table.contains(document.activeElement)) return; // 切格：焦点仍在表内
                                                // iPad bug3：刚点过表内格子（触摸聚焦慢一拍，新格 focus 还在路上）
                                                // → 不 commit 不收 UI，避免重建销毁用户正点击的格（点两次才进编辑）
                                                if (Date.now() - lastTablePointerDown < 400) return;
                                                commitKeepingSelection();
                                                const uiClick = document.body.dataset.vtBarClick === '1'
                                                        || document.body.dataset.vtModeClick === '1';
                                                // 问题1：选框在场时浮窗留着——批量操作（合并 / 加粗 / 对齐…）都在浮窗上
                                                if (!uiClick && !selRects.length) {
                                                        toolbar.hide();
                                                        hideEditingUi();
                                                }
                                                updateEdgeBars();
                                        }, 0);
                                }
                        });

                        td.addEventListener('keydown', (e) => {
                                if (!td.closest('.cm-editor')) return;
                                // 斜分格 zone 内的 Ctrl/Cmd+A 放行：全选区文本（非整格/选框语义）
                                if (isDiag(cellData) && (e.target as HTMLElement)?.matches?.('.vt-diag-zone')) {
                                        if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) return;
                                }
                                // 5a：格内 Ctrl/Cmd+A 全选文本 → 立即转选框模式
                                // （不拦截会被 CM keymap 抢走变成全文档全选）
                                if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
                                        && (e.key === 'a' || e.key === 'A')) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const sel = window.getSelection();
                                        sel?.removeAllRanges();
                                        const range = document.createRange();
                                        range.selectNodeContents(td);
                                        sel?.addRange(range);
                                        return;
                                }
                                // macOS Cmd+Delete：删除光标所在行（复用菜单「－行」同款 deleteRow，至少保留一行）。
                                // 必须在下方 meta/ctrl 通行放行之前拦截；删行后焦点钳到同列、就近存活行。
                                // 仅【无选区】时生效：有选区时 Cmd+Backspace 已被 onStructDeleteKey
                                //（document capture，先于此处）按"结构删除选区"处理——Mac 系键盘的
                                // Delete 键就是 Backspace，不区分会"选列删行"
                                if (e.metaKey && !e.altKey && e.key === 'Backspace' && !selRects.length) {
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
                                // 选区非折叠时的 Delete/Backspace：在格内本地完成删除并拦截事件。
                                // 稳定 bug：Shift+← 选中文本后按 Delete，事件冒泡进宿主编辑器会引发
                                // 焦点/重渲染错乱，光标跳到隔壁格（如 A2 → C2）；本地 execCommand 切断该路径
                                if ((e.key === 'Delete' || e.key === 'Backspace')
                                        && !e.ctrlKey && !e.metaKey && !e.altKey) {
                                        const delSel = window.getSelection();
                                        if (delSel && delSel.rangeCount > 0 && !delSel.isCollapsed) {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                compatExecCommand(document, 'delete');
                                                return;
                                        }
                                }
                                if (e.ctrlKey || e.metaKey || e.altKey) return;

                                if (e.key === 'Tab') {
                                        e.preventDefault();
                                        const dc = e.shiftKey ? -1 : 1;
                                        if (moveFocus(0, dc)) return;
                                        if (dc > 0) moveFocus(1, -focusedC);
                                        return;
                                }

                                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown'
                                        && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                                if (e.shiftKey) {
                                        // shift+← 的段边界粘性端点：跨段进入时端点落 e-1（逐字符语义，
                                        // 2026-10-18 C 案「把符号当字符」），其余仍交浏览器
                                        if (e.key === 'ArrowLeft' && arrowIntoSegTail(true, true)) {
                                                e.preventDefault();
                                                return;
                                        }
                                        return;
                                }

                                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                        const left = e.key === 'ArrowLeft';
                                        const sel = window.getSelection();
                                        const caretInTd = !!sel && sel.rangeCount > 0 && sel.isCollapsed
                                                && !!sel.focusNode && td.contains(sel.focusNode);
                                        // 仅当光标贴着内容首/尾时才跳格；中间位置交给浏览器正常移动文本光标
                                        if (caretInTd) {
                                                // ← 从段后缘（空锚点段）跨入前段：端点落 e-1（逐字符语义，
                                                // 2026-10-18 B 案——原生跨段直落内容尾，跳过语法符）
                                                if (left && arrowIntoSegTail(true, false)) {
                                                        e.preventDefault();
                                                        return;
                                                }
                                                const atEdge = left ? caretAtStart(td) : caretAtEnd(td);
                                                if (!atEdge) return;
                                        }
                                        e.preventDefault();
                                        moveFocus(0, left ? -1 : 1);
                                        return;
                                }

                                // 上下键：光标在内容第一/最后一行时跳格；已处于表格首/末行则跳出表格
                                const up = e.key === 'ArrowUp';
                                const onEdge = up ? caretOnFirstLine(td) : caretOnLastLine(td);
                                if (!onEdge) return; // 中间行：交给浏览器在格内上下移动光标
                                e.preventDefault();
                                // 跳格前捕获当前光标的视口 x：落到目标格后按 x 重定位，
                                // 保持水平位置（12|3 ↑ 456 → 45|6 而非 |456；下跳同理）。
                                // 光标在文本末尾等位置时部分内核返回全零矩形：视为取不到，
                                // 走 moveFocus 的对称默认落点（↑→末尾），不再误判为 x=0 落行首
                                const selB = window.getSelection();
                                let oldX: number | null = null;
                                if (selB && selB.rangeCount > 0 && selB.isCollapsed) {
                                        const cr = selB.getRangeAt(0).getBoundingClientRect();
                                        if (!(cr.left === 0 && cr.top === 0 && cr.width === 0 && cr.height === 0)) {
                                                oldX = cr.left;
                                        }
                                }
                                const moved = up ? moveFocus(-1, 0) : moveFocus(1, 0);
                                if (!moved) exitTable(td, up ? -1 : 1);
                                else if (oldX != null) {
                                        const ntd = cellMap[focusedR]?.[focusedC];
                                        if (ntd) keepCaretXInTd(ntd, oldX);
                                }
                        });

                        td.addEventListener('paste', (e) => {
                                if (isWysiwyg(td)) return; // wysiwyg 自管（源码文本插入）
                                e.preventDefault();
                                const text = e.clipboardData?.getData('text/plain') ?? '';
                                // markdown 表格 → 以本格为左上角网格覆盖粘贴（越界吞掉，不扩表）；
                                // 其余文本走原单格插入
                                const md = parseMarkdownTable(text);
                                if (md) {
                                        const { r, c } = tdCoords(td);
                                        pasteGridRows(r, c, md, false);
                                        clearSelection();
                                        return;
                                }
                                compatExecCommand(document, 'insertText', text);
                        });

                        td.addEventListener('contextmenu', (e) => {
                                if (!td.closest('.cm-editor')) return;
                                e.preventDefault();
                                e.stopPropagation();
                                const { r, c } = tdCoords(td);
                                const inSelection = selRects.some(rc => rectContains(rc, r, c));
                                // 6b：右键点在选区内 → 菜单按选区批量执行；点在选区外 → 清空选区走单格菜单
                                if (selRects.length && !inSelection) clearSelection();
                                // 格内文字选区捕获（样式类命令的选区目标，2026-11-04）：
                                // 使用 projectActiveCellNow() 而非 flushActiveCell()，避免 pendingDirty=true 时
                                // 长按弹菜单瞬间触发整表 replaceRange 重建导致失焦与选区丢失
                                let textSel: { a: number; b: number } | null = null;
                                if (!inSelection && isWysiwyg(td)) {
                                        projectActiveCellNow();
                                        const sr = selectionSourceRange(td);
                                        if (sr && sr.b > sr.a) textSel = { a: sr.a, b: sr.b };
                                }
                                let anchorRect: { left: number; top: number; right: number; bottom: number } | null = null;
                                const domSel = window.getSelection();
                                if (!inSelection && domSel && domSel.rangeCount > 0 && !domSel.isCollapsed && td.contains(domSel.getRangeAt(0).startContainer)) {
                                        const rr = domSel.getRangeAt(0).getBoundingClientRect();
                                        if (rr.width > 0 || rr.height > 0) anchorRect = { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom };
                                }
                                const inPlaceApply = (rr: number, cc: number, nextSrc: string, caret: number, sel?: { a: number; b: number }) => {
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
                                                cellTd.dataset.vtView = 'view';
                                                scheduleMathRender(cellTd);
                                        }
                                        pendingDirty = true;
                                        queueInputCommit();
                                };
                                showCellMenu(e, data, r, c, toolbar, flushActiveCell, (shift?: FocusShift) => {
                                        applyFocusRestore(shift?.dr ?? 0, shift?.dc ?? 0, shift?.resetCaret ?? false);
                                        onCommit(serialize(data));
                                }, setMode, inSelection ? selOps : null, settings, obsidianCommand, textSel, td, onPickColor, {
                                        projectCell: projectActiveCellNow,
                                        applyInPlace: inPlaceApply,
                                        useCompactPopover: Platform.isMobile || Platform.isTablet,
                                        anchorRect,
                                });
                        });
                });
        });

        let suppressAutoMenuUntil = 0;
        // 移动端（手机 + iPad）统一：框选格内文字范围后自动弹出紧凑浮层菜单（置于选区下方，避开 iPadOS 系统编辑条）
        if (Platform.isMobile || Platform.isTablet) {
                let selMenuTimer: number | null = null;
                let lastDismissedSelKey: string | null = null;
                const onMobileSelectionChange = () => {
                        if (!el.isConnected || !table.isConnected) {
                                if (selMenuTimer !== null) window.clearTimeout(selMenuTimer);
                                document.removeEventListener('selectionchange', onMobileSelectionChange);
                                return;
                        }
                        if (Date.now() < suppressAutoMenuUntil) return;
                        if (selMenuTimer !== null) window.clearTimeout(selMenuTimer);
                        selMenuTimer = window.setTimeout(() => {
                                selMenuTimer = null;
                                if (!table.isConnected || Date.now() < suppressAutoMenuUntil) return;
                                const domSel = window.getSelection();
                                if (!domSel || domSel.rangeCount === 0 || domSel.isCollapsed) {
                                        lastDismissedSelKey = null;
                                        if (activeCompactMenu?.autoOpened) closeCompactCellMenu();
                                        return;
                                }
                                // 互斥规则：已有单元格选中态时，严禁触发文字框选菜单，并清掉误选文本范围
                                if (selRects.length > 0) {
                                        if (table.contains(domSel.getRangeAt(0).startContainer)) domSel.removeAllRanges();
                                        if (activeCompactMenu?.autoOpened) closeCompactCellMenu();
                                        return;
                                }
                                const range = domSel.getRangeAt(0);
                                const startEl = range.startContainer.nodeType === 1
                                        ? (range.startContainer as HTMLElement)
                                        : range.startContainer.parentElement;
                                const td = startEl?.closest?.('td');
                                if (!td || !table.contains(td) || !isWysiwyg(td)) return;
                                if (!td.contains(range.endContainer)) return;
                                if (isImeBusyCell(td)) return;
                                const { r, c } = tdCoords(td);
                                if (r < 0 || c < 0 || !grid[r]?.[c] || isDiag(grid[r][c])) return;
                                projectActiveCellNow();
                                const sr = selectionSourceRange(td);
                                if (!sr || sr.b <= sr.a) return;
                                const rangeKey = `${r}:${c}:${sr.a}:${sr.b}`;
                                if (!shouldAutoOpenSelectionMenu({
                                        isMobileOrTablet: true,
                                        isComposing: isImeBusyCell(td),
                                        hasRange: true,
                                        rangeKey,
                                        lastDismissedKey: lastDismissedSelKey,
                                        menuAlreadyOpenForKey: activeCompactMenu?.rangeKey ?? null,
                                })) return;
                                const rr = range.getBoundingClientRect();
                                const tr = td.getBoundingClientRect();
                                const anchorRect = (rr.width > 0 || rr.height > 0)
                                        ? { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom }
                                        : { left: tr.left, top: tr.top, right: tr.right, bottom: tr.bottom };
                                const inPlaceApply = (rr2: number, cc2: number, nextSrc: string, caret: number, sel?: { a: number; b: number }) => {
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
                                showCellMenu(null, data, r, c, toolbar, flushActiveCell, (shift?: FocusShift) => {
                                        applyFocusRestore(shift?.dr ?? 0, shift?.dc ?? 0, shift?.resetCaret ?? false);
                                        onCommit(serialize(data));
                                }, setMode, null, settings, obsidianCommand, { a: sr.a, b: sr.b }, td, onPickColor, {
                                        projectCell: projectActiveCellNow,
                                        applyInPlace: inPlaceApply,
                                        useCompactPopover: true,
                                        anchorRect,
                                        autoOpened: true,
                                        rangeKey,
                                        onDismiss: () => { lastDismissedSelKey = rangeKey; },
                                });
                        }, 320);
                };
                document.addEventListener('selectionchange', onMobileSelectionChange);
        }

        applyModeStyles(wrap, table, data, hsBar);
        bindRcResizeHandles(table, data, false, () => {}, settings.enableRcScale, settings.rcMinColWidth, settings.rcMinRowHeight);
        scheduleMathRender(table);

        // 任务7：表头底色。第一行存在纵向合并（rs>1）→ 底色停用并提示；拆分后恢复再提示
        const refreshHeader = () => {
                const style = settings.headerStyle ?? 'none';
                const suppressed = (grid[0] ?? []).some(cd => cd && visible(cd) && cd.rs > 1);
                if (style !== 'none') {
                        const cur = suppressed ? '1' : '0';
                        if (el.dataset.vtHdrSupp !== undefined && el.dataset.vtHdrSupp !== cur) {
                                new Notice(suppressed
                                        ? '表头行参与了纵向合并，表头底色已暂时停用'
                                        : '纵向合并已拆分，表头底色已恢复');
                        }
                        el.dataset.vtHdrSupp = cur;
                } else {
                        delete el.dataset.vtHdrSupp;
                }
                let bg: string | null = null;
                // noHeaderBg：本表格被命令「添加/删除表头底色」关闭（用户主动，区别于合并的自动抑制）
                if (!suppressed && !data.noHeaderBg) {
                        if (style === 'theme') {
                                // 多级解析：社区主题 --interactive-accent / 默认主题 --accent-color、
                                // --accent-h|s|l HSL 分量 / 探针 computed，全失败才紫色兜底
                                bg = resolveThemeAccent(el) ?? '#7c3aed';
                        } else if (style === 'custom') {
                                bg = (settings.headerColor ?? '').trim() || null;
                        }
                }
                const rowCells = cellMap[0] ?? [];
                for (let c = 0; c < (grid[0]?.length ?? 0); c++) {
                        const td = rowCells[c];
                        if (!td) continue;
                        const cd = grid[0][c];
                        if (bg) {
                                td.style.background = bg;
                                td.style.color = contrastTextColor(bg);
                        } else if (cd.bg) { // 还原单元格自身底色（避免误清）
                                td.style.background = cd.bg;
                                td.style.color = contrastTextColor(cd.bg);
                        } else {
                                td.style.background = ``;
                                td.style.color = ``;
                        }
                }
        };

        // 任务5：外框圆角（设置项拖条，0 = 直角）
        const refreshAppearance = () => {
                const radius = Math.max(0, Math.min(24, Math.round(settings.tableRadius ?? 0)));
                if (radius > 0) {
                        wrap.style.borderRadius = `${radius}px`;
                        wrap.addClass('vt-radius');
                } else {
                        wrap.style.borderRadius = ``;
                        wrap.removeClass('vt-radius');
                }
                refreshHeader();
                applyTableStyle(); // 线风格/隔行随设置变更即时刷新（编辑态自动旁路）
                // 任务3/问题3：RC 最小宽高滑条改动后必须重绑把手——
                // bindRcResizeHandles 把 minWidth/minHeight 捕获在闭包里，不重绑则当前表仍用旧值
                if (data.mode === 'RC') rerenderMode();
        };
        appearanceRegistry.set(el, refreshAppearance);
        refreshAppearance();

        // 排序流程未走完 → 选区回灌。代码块 widget 每次重渲染都换新 el（noReuse），
        // 因此按"排序写回的源码 + 文件路径"匹配；且每次渲染都回灌、不消费请求——
        // CM 连渲多轮时最后一轮也能恢复。请求由 clearSelection（用户清选区/流程完成）作废。
        if (pendingSelectionRestore) {
                const req = pendingSelectionRestore;
                if (req.expires < Date.now()) {
                        pendingSelectionRestore = null;
                } else if (req.path === sourcePath
                        && (req.source === source || normSourceForRestore(req.source) === normSourceForRestore(source))) {
                        const maxR = grid.length - 1;
                        const maxC = (grid[0]?.length ?? 1) - 1;
                        selRects = req.rects
                                .map(rc => normalizeSelRect({
                                        r1: Math.max(0, Math.min(rc.r1, maxR)),
                                        c1: Math.max(0, Math.min(rc.c1, maxC)),
                                        r2: Math.max(0, Math.min(rc.r2, maxR)),
                                        c2: Math.max(0, Math.min(rc.c2, maxC)),
                                }, grid, anchorIndex))
                                .filter(rc => rc.r1 <= rc.r2 && rc.c1 <= rc.c2);
                        // 先按快照恢复整列流程状态（stage），再 renderSel → sync 画下一形态符号
                        sortBar.restoreFlow(selRects);
                        renderSel();
                }
        }

        // ===== 创建后聚焦：向轮询器注册本块执行器 =====
        // 本轮构建的最终 DOM（可能被 CM widget 重建替换）；runner 每次现查 cellMap 的
        // 连接状态与焦点归属，被替换后返回 false 由轮询器继续等待/重试
        const finishInitialFocus = (fr: number, fc: number) => {
                showEditingUi();
                const td = cellMap[fr]?.[fc];
                if (td && ((Platform.isDesktop && settings.enableDesktopToolbar)
                        || ((Platform.isMobile || Platform.isTablet) && settings.enableMobileToolbar))) {
                        const style = Platform.isDesktop ? settings.desktopToolbarStyle : settings.mobileToolbarStyle;
                        toolbar.setBottomBar((style ?? 'floating') === 'bottom');
                        // 接线同 showBarForCell（toolbarCommit / toolbarSyncCell）：缺 syncCell 时
                        // 片段格式化的 resync 会空跑，后续投影把旧 DOM 覆盖回 grid（写入丢 <i>/<b> 的根因）
                        toolbarBind(td, fr, fc, false);
                }
                // bug4：多表重渲染期间滚动高度塌陷会把视图钳到文档顶部，
                // 重渲染稳定后把视图拉回聚焦格（两帧后 + 250ms 兜底）
                const bringBack = () => {
                        if (td && td.isConnected && table.contains(document.activeElement)) {
                                td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }
                };
                window.requestAnimationFrame(bringBack);
                window.setTimeout(bringBack, 250);
        };
        // 构建登记：轮询器从中选"源匹配且请求后构建"的表格（不再用"最新一张"——同源撞车时
        // 下方旧表后渲染会冒领请求，光标跳进别的表格）
        focusRunnerLog.push({
                source,
                buildAt: renderStart,
                runner: (r, c, caretAtEnd, textOffset) => {
                        const td = cellMap[r]?.[c];
                        if (!td || !td.isConnected) return false;
                        if (document.activeElement !== td) {
                                if (!focusCell(r, c, caretAtEnd, textOffset)) return false;
                                if (document.activeElement !== td) return false;
                        }
                        finishInitialFocus(r, c);
                        return true;
                },
        });
        if (focusRunnerLog.length > FOCUS_RUNNER_LOG_MAX) {
                focusRunnerLog.splice(0, focusRunnerLog.length - FOCUS_RUNNER_LOG_MAX);
        }

        // 本轮渲染内已把焦点精确放回（编辑恢复请求同步聚焦成功）：后面的被动恢复不得再碰
        let restoredNow = false;
        if (pendingFocusRestore) {
                const req = pendingFocusRestore;
                // 创建请求带目标源文本：多表文档里其它块重渲染不得偷走（源不匹配 → 留给目标块）
                if (req.expectSource !== undefined && source !== req.expectSource) {
                        // 不消费；但过期后清理，防泄漏
                        if (req.expires !== undefined && Date.now() > req.expires) pendingFocusRestore = null;
                } else if (req.createdAt !== undefined && renderStart < req.createdAt) {
                        // 同源撞车防线：请求发出前就构建好的表格不得消费创建请求——
                        // 新建空表源文本固定，下方已存在的同内容表格（源文本相同）重渲染到此处
                        // 不得冒领（留给新插入的目标块）
                        if (req.expires !== undefined && Date.now() > req.expires) pendingFocusRestore = null;
                } else {
                    pendingFocusRestore = null;
                    const fr = req.r, fc = req.c, caretAtEnd = req.caretAtEnd;
                    const textOffset = req.textOffset ?? null;
                    const textOffsetEnd = req.textOffsetEnd ?? null;
                    const isCreation = req.expires !== undefined;
                    /** 用户已经把焦点放到别处——提交后的重渲染不抢回。逐字落盘有节流：敲完最后一字立刻点表外 /
                     *  Tab 走 / 关掉滑条，随后的提交照样带着恢复请求重渲染，没有这道判定焦点会被拽回表格
                     *  （手机上还会顶出键盘）。判定与 isStealLikeFocus 同一套口径：
                     *  - 游离的旧 td（内核还没把焦点归还 body）不算"别处"——那正是要恢复的空窗
                     *  - 本表内 / 浮窗与弹出条上：不算别处
                     *  - 真实目的地（侧栏、别的输入框、弹窗…）：用户放的焦点，不抢
                     *  - 劫持形态（body / 本表之外的编辑器正文）：刚点过表外 = 用户自己点的，不抢；
                     *    没有点过 = 内核 / CM 挪的（场景8），照旧抢回 */
                    const userMovedFocusAway = (): boolean => {
                            const holder = document.activeElement;
                            if (holder == null || !holder.instanceOf(HTMLElement)) return false;
                            const isSink = isImeSinkElement(holder);
                            return shouldTreatAsUserMovedFocusAway({
                                    holder,
                                    table,
                                    isStealLike: isStealLikeFocus(holder, table),
                                    isImeSink: isSink,
                                    msSinceOutsidePointer: Date.now() - lastOutsidePointerAt,
                            });
                    };
                    /** 焦点还在弹出条上（字号滑条会话中触发了重渲染），且恢复目标就是弹出条引用的那一格：
                     *  焦点不抢回格子——滑条还在手里；浮窗连同弹出条接到同一格的新 td 上即可 */
                    const popupCell = toolbar.cellRC;
                    const holder0 = document.activeElement;
                    const rebindPopup = !isCreation && toolbar.popupOpen && popupCell != null
                            && popupCell.r === fr && popupCell.c === fc
                            && holder0 != null && holder0.instanceOf(HTMLElement)
                            && !!holder0.closest('.vt-c-strip, .vt-a-strip');
                    const rebindNow = (): boolean => {
                            const tdP = cellMap[fr]?.[fc];
                            if (!tdP || !tdP.isConnected) return false;
                            // 先接手浮窗再进编辑态：showEditingUi 会让旧实例退出编辑态，旧实例只收
                            // "还归它管"的浮窗（见 registryEntry.deactivate）——弹出条因此得以延续
                            toolbarBind(tdP, fr, fc, true);
                            showEditingUi();
                            restoredNow = true;
                            disarmFocusRestore();
                            return true;
                    };
                    const tryInitialFocus = (): boolean => {
                        const td = cellMap[fr]?.[fc];
                        if (!td || !td.isConnected) {
                            // 本轮渲染的表格已被替换（创建时 CM 常连渲两轮）：
                            // 未过期则把请求挂回——renderBlock 不再跑时由轮询器兜底（widget 重建不重跑 processor）
                            if (isCreation && req.expires !== undefined && Date.now() < req.expires) {
                                pendingFocusRestore = req;
                            }
                            return false;
                        }
                        if (!isCreation && userMovedFocusAway()) return false;
                        // 正在 imeSink 中进行拼音合成：不强行夺焦（否则打断合成丢开头 1-3 字母），
                        // 登记交接回调，等 compositionend 后原子搬入新格并完成编辑态恢复
                        if (!isCreation && imeSink && imeSinkComposing && imeSink.isConnected) {
                                setPendingImeTransfer((text) => {
                                        if (!td.isConnected) {
                                                disarmFocusRestore();
                                                return;
                                        }
                                        if (focusCell(fr, fc, caretAtEnd, textOffset, textOffsetEnd) || document.activeElement === td) {
                                                const keys = pendingKeys.splice(0, pendingKeys.length);
                                                disarmFocusRestore();
                                                if (keys.length) replayKeys(td, keys);
                                                if (text) {
                                                        if (!insertCommittedText(td, text)) replayKeys(td, [...text]);
                                                }
                                                finishInitialFocus(fr, fc);
                                        } else {
                                                disarmFocusRestore();
                                                const tc = toolbar.cellEl;
                                                if ((!tc || !tc.isConnected || table.contains(tc))
                                                        && !selRects.length && !toolbar.popupOpen
                                                        && document.body.dataset.vtPopupOpen !== '1') {
                                                        toolbar.hide();
                                                        hideEditingUi();
                                                }
                                        }
                                });
                                restoredNow = true;
                                return true;
                        }
                        if (document.activeElement === td || focusCell(fr, fc, caretAtEnd, textOffset, textOffsetEnd)) {
                                        if (document.activeElement === td) {
                                                // 焦点恢复空窗里截留的按键补发（见 installFocusNet）
                                                flushPendingKeys(td);
                                                finishInitialFocus(fr, fc);
                                                return true;
                                        }
                                }
                                if (!isCreation) return false; // 编辑恢复请求：一次不成功即放弃（原行为）
                                // 创建请求：宿主编辑器会反复夺焦（CM 渲染完成后回焦正文），
                                // 有效期内每 150ms 重夺一次；用户主动聚焦别处（非编辑器/非 body）则让位
                                if (req.expires !== undefined && Date.now() < req.expires) {
                                        const holder = document.activeElement;
                                        const yieldsToUser = (holder != null && holder.instanceOf(HTMLElement))
                                                && holder !== document.body
                                                && !isImeSinkElement(holder)
                                                && !holder.closest('.cm-editor');
                                        if (!yieldsToUser) window.setTimeout(tryInitialFocus, 150);
                                }
                                return false;
                        };
                        if (rebindPopup) {
                                // 新格还没挂上（先建后挂）→ 下一帧再接
                                if (!rebindNow()) window.requestAnimationFrame(() => { if (!rebindNow()) disarmFocusRestore(); });
                        } else if (isCreation) {
                                window.requestAnimationFrame(tryInitialFocus);
                        } else if (!(restoredNow = tryInitialFocus())) {
                                // 编辑恢复：先同步聚焦了一次——新 td 此刻已可聚焦的话，焦点在同一个任务里就
                                // 接上，重建期间排队的按键派发时焦点已经就位，没有空窗。
                                // 没成（容器尚未挂载 / 用户已把焦点放到别处）→ 下一帧再试一次；仍不行就放弃并停止截留按键、收起残留浮窗
                                window.requestAnimationFrame(() => {
                                        if (!tryInitialFocus()) {
                                                disarmFocusRestore();
                                                if (!table.contains(document.activeElement)
                                                        && !isImeSinkElement(document.activeElement)
                                                        && !selRects.length
                                                        && !toolbar.popupOpen
                                                        && document.body.dataset.vtPopupOpen !== '1') {
                                                        const tc = toolbar.cellEl;
                                                        if (!tc || !tc.isConnected || table.contains(tc)) toolbar.hide();
                                                        hideEditingUi();
                                                }
                                        }
                                });
                        }
                }
        }

        // 被动重渲染焦点恢复（配套函数开头 reviveRC 记录）：程序性恢复（上方 pending）优先
        // 且互斥（消费后为 null / 未消费说明有更精确目标）；格被删（结构变化重渲染）时静默放弃，
        // 焦点落 body 由原有 blur 收尾链兜底。focusCell → focus 事件 → showEditingUi + toolbar.show，
        // 浮窗与编辑态自然恢复。
        // 回退链（场景8）：焦点先被 CM/内核挪到编辑器容器、重渲染随后发生 → reviveRC 记不到，
        // 用模块级 lastTableFocus（td focus 时登记，真离表已清）恢复同格；表外点击 2s 内不抢
        //（点表外引发的光标离开代码块 widget 重建属用户真离表，不得抢回焦点）
        // 精确恢复已在上面同步完成的，这里不能再调无偏移的 focusCell——它会把光标拨回格首
        if (!pendingFocusRestore && !restoredNow && !imeSinkComposing) {
                const rc = reviveRC
                        ?? (lastTableFocus && lastTableFocus.host === el
                                && Date.now() - lastTableFocus.at < 2000
                                && Date.now() - lastOutsidePointerAt > 2000
                                ? { r: lastTableFocus.r, c: lastTableFocus.c, off: lastTableFocus.off, end: lastTableFocus.end } : null);
                if (rc) {
                        const tdRv = cellMap[rc.r]?.[rc.c];
                        // 带上记下的光标位置（没有就还是落格首）
                        if (tdRv?.isConnected) {
                                focusCell(rc.r, rc.c, false, rc.off, rc.end);
                        }
                }
        }

        // bug4：按锚点还原滚动位置——保持该表格在视口中的相对位置不变。
        // Obsidian 重渲染管线是异步的，塌陷/回弹可能发生在数秒内，所以用长队列多点校验，
        // 每个检查点都从锚点重算目标位置（自适应高度变化），稳定后自然不再触发。
        if (pendingScrollAnchor && pendingScrollAnchor.host === el) {
                const anchor = pendingScrollAnchor;
                pendingScrollAnchor = null;
                const restore = () => {
                        if (!anchor.scroller.isConnected || !el.isConnected || Date.now() > anchor.expires) return;
                        // 触摸滚动静默期（800ms）内绝不写 scrollTop：iOS 上程序写入与惯性滚动
                        // 竞争会永久锁死触摸滚动（本 bug 的头号根因）。该拍放弃，后续检查点接管
                        if (Date.now() - lastTouchScrollAt < 800) return;
                        const nowOffset = el.getBoundingClientRect().top - anchor.scroller.getBoundingClientRect().top;
                        const target = Math.max(0, anchor.scrollTop + (anchor.offsetTop - nowOffset));
                        if (Math.abs(anchor.scroller.scrollTop - target) > 4) {
                                anchor.scroller.scrollTop = target;
                        }
                };
                window.requestAnimationFrame(() => window.requestAnimationFrame(restore));
                for (const t of [100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000]) {
                        window.setTimeout(restore, t);
                }
        }

        // 渲染就绪：两帧后撤掉视觉冻结快照（新内容已上屏，600ms 兜底见 preserveVisualSnapshot）
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => clearVisualSnapshot(el)));
}

/* ===== 光标位置探测（方向键智能跳格用） ===== */

/** 光标（collapsed selection）是否位于 td 内容最开头 */
function caretAtStart(td: HTMLElement): boolean {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
        const cr = sel.getRangeAt(0);
        if (!td.contains(cr.startContainer)) return false;
        const probe = document.createRange();
        probe.selectNodeContents(td);
        probe.setEnd(cr.startContainer, cr.startOffset);
        return probe.toString().length === 0;
}

/** 光标是否位于 td 内容最末尾 */
function caretAtEnd(td: HTMLElement): boolean {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
        const cr = sel.getRangeAt(0);
        if (!td.contains(cr.endContainer)) return false;
        const probe = document.createRange();
        probe.selectNodeContents(td);
        probe.setStart(cr.endContainer, cr.endOffset);
        return probe.toString().length === 0;
}

/** 取光标所在视觉行的 top；无法判定时返回 null */
function caretLineTop(td: HTMLElement): number | null {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !sel.focusNode) return null;
        const node = sel.focusNode;
        const off = sel.focusOffset;

        // 新版 Chromium：collapsed range 自带 caret rect
        const direct = Array.from(sel.getRangeAt(0).getClientRects());
        if (direct.length > 0) return direct[0].top;

        // 兜底：向右/向左临时扩展一个字符，借字符行框定位光标所在行
        const probe = document.createRange();
        try {
                const len = node.nodeType === Node.TEXT_NODE
                        ? (node as Text).length
                        : node.childNodes.length;
                probe.setStart(node, off);
                probe.setEnd(node, Math.min(off + 1, len));
                if (!probe.collapsed) {
                        const rects = Array.from(probe.getClientRects());
                        if (rects.length > 0) return rects[0].top;
                }
                probe.setEnd(node, off);
                probe.setStart(node, Math.max(0, off - 1));
                if (!probe.collapsed) {
                        const rects = Array.from(probe.getClientRects());
                        if (rects.length > 0) return rects[rects.length - 1].top;
                }
        } catch {
                /* 边界越界等异常：视为无法判定 */
        }
        return null;
}

/** td 内容首个（first=true）或最后（first=false）一个视觉行的 top */
function contentLineTop(td: HTMLElement, first: boolean): number | null {
        const range = document.createRange();
        range.selectNodeContents(td);
        const rects = Array.from(range.getClientRects());
        if (rects.length === 0) return null;
        return first
                ? Math.min(...rects.map(r => r.top))
                : Math.max(...rects.map(r => r.top));
}

/** 光标是否在 td 内容的第一视觉行（无法判定时按是处理，保证可跳格） */
function caretOnFirstLine(td: HTMLElement): boolean {
        const top = caretLineTop(td);
        if (top === null) return true;
        const first = contentLineTop(td, true);
        if (first === null) return true;
        return top - first <= 6;
}

/** 光标是否在 td 内容的最后一视觉行 */
function caretOnLastLine(td: HTMLElement): boolean {
        const top = caretLineTop(td);
        if (top === null) return true;
        const last = contentLineTop(td, false);
        if (last === null) return true;
        return last - top <= 6;
}

/** 跨格上下跳转后保持水平光标位置：按视口 x 在目标格内重定位（caretRangeFromPoint，WKWebView/桌面均可）。
 *  x 命中格内容之外的空白时按 x 与格中线的相对位置回退行首/行尾；API 缺失或异常时不动（保留默认落点） */
function keepCaretXInTd(td: HTMLElement, x: number): void {
        const rect = td.getBoundingClientRect();
        const y = rect.top + rect.height / 2;
        const doc = document as Document & {
                caretRangeFromPoint?: (x: number, y: number) => Range | null;
                caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
        };
        let node: Node | null = null;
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
        if (!node) return;
        if (!td.contains(node)) {
                // 命中格内容外（x 超出文本范围/落进邻格）：x 在右半 → 行尾，左半 → 行首
                placeCaretAtTextOffset(td, x > rect.left + rect.width / 2 ? td.textContent?.length ?? 0 : 0);
                return;
        }
        const rng = document.createRange();
        rng.setStart(node, off);
        rng.collapse(true);
        const sel = window.getSelection();
        if (!sel) return;
        sel.removeAllRanges();
        sel.addRange(rng);
}

function normalizeCellHtml(html: string): string {
        // GitHub #3：不去尾部空白。打字途中（空格刚敲下、下一个词还没出来）任何一次落盘重建或
        // 失焦收尾都会把格尾空格吃掉：词粘在一起，且源码变短后重建的光标落点随之后偏。
        // 首部清理只清占位类空白（nbsp / 零宽 / 换行 / 制表）；用户敲的普通空格保留
        //（2026-12-22 用户报「打空格再打 123，刚打完空格还在，不动光标等一会儿首空格被吃」：
        // 提交投影走这里，行首空格被当残骸清掉，与尾空格同理应保留）。「只有空白算空内容」照旧
        const trimmed = html.replace(/^[\u00a0\u200B\uFEFF\t\n\r\f\v]+/, '');
        if (!trimmed.trim()) return '';
        // 全选删除后的残骸（<br>、<div><br></div>、空白/nbsp 任意组合）= 空内容：
        // 保留会让"删除内容"看起来无效（源码留 <br> 垃圾，下次渲染多出空行）
        if (/^(?:(?:<div[^>]*>)?\s*<br\s*\/?>\s*(?:<\/div>)?|(?:&nbsp;|\u00a0|\s))+$/.test(trimmed)) return '';
        return trimmed
                .replace(/^<(div|p)>\s*(<br\s*\/?>)?\s*<\/\1>/i, '')
                .replace(/^(&nbsp;|\u00a0|[\t\n\r\f\v])+/, '')
                // 用户输入的字面 <br>（contenteditable 转义为实体）→ 还原为真换行标签：
                // 渲染换行、导出 markdown 表格均为可渲染的 <br>，而非 &lt;br&gt; 字符
                .replace(/&lt;(br\s*\/?)&gt;/gi, '<$1>');
}

/** 光标在 td 内容中的字符偏移（非折叠选区/不在格内返回 null）—— bug2：结构操作后光标留在原位 */
function caretTextOffsetInTd(td: HTMLElement): number | null {
        if (isWysiwyg(td)) return caretSourceOffset(td);
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return null;
        const range = sel.getRangeAt(0);
        if (!range.collapsed || !td.contains(range.startContainer)) return null;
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

/** 把光标放到 td 内指定字符偏移处（超出则落到末尾） */
function placeCaretAtTextOffset(td: HTMLElement, offset: number) {
        if (isWysiwyg(td)) return placeCaretAtSourceOffset(td, offset);
        const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        let remaining = Math.max(0, offset);
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const len = node.textContent?.length ?? 0;
                if (remaining <= len) {
                        const sel = window.getSelection();
                        sel?.removeAllRanges();
                        const range = document.createRange();
                        try {
                                range.setStart(node, remaining);
                                range.collapse(true);
                                sel?.addRange(range);
                        } catch { /* 文本节点异常时退回末尾 */ break; }
                        return;
                }
                remaining -= len;
        }
        placeCaretFallbackAtEnd(td);
}

function placeCaretFallbackAtEnd(td: HTMLElement) {
        const sel = window.getSelection();
        if (!sel) return;
        const range = document.createRange();
        range.selectNodeContents(td);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
}

/**
 * 按「插入/删除」增量序列平移下标（bug2/批量操作的聚焦坐标修正）。
 * 插入 {at, +n}：下标 >= at 的整体 +n；删除 {at, -n}：下标 == at..at+n-1 的视为被删（返回 -1），> at+n-1 的 -n。
 * deltas 用原始坐标给出，函数内部按文档顺序累积换算。
 */
function shiftIndex(v: number, deltas: Array<{ at: number; d: number }>): number {
        const sorted = deltas.slice().sort((a, b) => a.at - b.at);
        let out = v;
        let cursor = 0;
        for (const { at, d } of sorted) {
                const atNow = at + cursor;
                if (d > 0) {
                        if (out >= atNow) out += d;
                        cursor += d;
                } else {
                        const n = -d;
                        if (out >= atNow && out <= atNow + n - 1) return -1; // 被删除
                        if (out > atNow + n - 1) out -= n;
                        cursor -= n;
                }
        }
        return out;
}

function populateCell(
        td: HTMLTableCellElement,
        raw: string,
        grid: Grid,
        sourcePath: string,
        resolveImage: (linkText: string) => string | null,
        onTodoToggle?: (idx: number, checked: boolean) => void,
        onOpenLink?: (linkText: string) => void,
) {
        // 行内代码先行保护（2026-10-24 用户实锤"` 包不住 html 代码块，光标离开格子就还原"）：
        // parseTrustedHtml(raw) 直通解析会把代码内的 <div> 等变成真元素，反引号被元素边界
        // 打散成两个孤立文本节点 → 后续 renderInlineCode 找不到成对 ` 不再处理 → 永久渲染。
        // 先把 `x` 转成 <code>转义内容</code>（与 mdInlineToHtml 的 protect 同款 escapeHtml），
        // 后续 renderInlineCode 对 code 内文本自动跳过（closest('code')），行为一致
        const protectedRaw = raw.replace(/`([^`\n]+)`/g, (_m: string, c: string) => '<code>' + escapeHtml(c) + '</code>');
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

const MATH_RE = /\$\$([^$]+?)\$\$|\$(\S(?:[^$\n]*?\S)?)\$/g;

function renderMathInNode(root: HTMLElement): boolean {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (!text || !text.includes('$')) continue;
                if (node.parentElement?.closest('code')) continue;
                targets.push(node as Text);
        }

        let found = false;
        for (const textNode of targets) {
                const frag = splitMath(textNode.textContent);
                if (!frag) continue;
                textNode.replaceWith(frag);
                found = true;
        }
        return found;
}

function splitMath(text: string): DocumentFragment | null {
        MATH_RE.lastIndex = 0;
        let match: RegExpExecArray | null;
        let last = 0;
        let matched = false;
        const frag = createFragment();;;

        while ((match = MATH_RE.exec(text))) {
                if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
                const display = match[1] !== undefined;
                const source = (match[1] ?? match[2] ?? '').trim();
                try {
                        frag.appendChild(renderMath(source, display));
                } catch {
                        frag.appendChild(document.createTextNode(match[0]));
                }
                matched = true;
                last = MATH_RE.lastIndex;
        }
        if (!matched) return null;
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        return frag;
}

function renderHtml(root: HTMLElement) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (!text || !text.includes('<')) continue;
                if (node.parentElement?.closest('code')) continue;
                targets.push(node as Text);
        }

        for (const textNode of targets) {
                const text = textNode.textContent;
                if (!/<[a-z][a-z0-9]*\b[^>]*>/i.test(text) && !/<\/[a-z]+>/i.test(text)) continue;
                textNode.replaceWith(...parseTrustedHtml(text).childNodes);
        }
}

function renderMarkdown(root: HTMLElement) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (!text || !/[*_~=`#]/.test(text)) continue;
                if (node.parentElement?.closest('b, i, mark, s, a, code, img, label')) continue;
                targets.push(node as Text);
        }

        for (const textNode of targets) {
                const html = mdInlineToHtml(textNode.textContent);
                if (html === textNode.textContent) continue;
                textNode.replaceWith(...parseTrustedHtml(html).childNodes);
        }
}

function renderInlineCode(root: HTMLElement) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (!text || !text.includes('`')) continue;
                if (node.parentElement?.closest('code')) continue;
                targets.push(node as Text);
        }

        for (const textNode of targets) {
                if (!/`[^`]+`/.test(textNode.textContent)) continue;
                const html = mdInlineToHtml(textNode.textContent);
                if (html === textNode.textContent) continue;
                textNode.replaceWith(...parseTrustedHtml(html).childNodes);
        }
}

const TODO_LINE_RE = /^-\s*\[([ xX])\]\s*(.*)$/;

function renderTodos(root: HTMLElement, onTodoToggle?: (idx: number, checked: boolean) => void) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (!text || !/-\s*\[[ xX]\]/.test(text)) continue;
                if (node.parentElement?.closest('code, label')) continue;
                targets.push(node as Text);
        }

        for (const textNode of targets) {
                const text = textNode.textContent;
                const lines = text.split('\n');
                let hasTodo = false;
                const frag = createFragment();;;

                const buildTaskItem = (m: RegExpMatchArray) => {
                        hasTodo = true;
                        const item = createDiv();
                        item.className = 'vt-task-item';
                        const cb = item.createEl('input');
                        cb.type = 'checkbox';
                        cb.checked = m[1] !== ' ';
                        // 任务7：状态自跟踪——不依赖浏览器对 input 的自动翻转行为
                        //（live preview 下该行为会被编辑器事件处理干扰，导致勾选失效）
                        cb.dataset.vtOn = cb.checked ? '1' : '0';
                        cb.tabIndex = -1;
                        // 对齐用内联样式：input 的 margin 会被 Obsidian 全局规则吃掉（CSS 对抗不稳）；
                        // box-sizing + 显式尺寸锁定绘制盒（防主题框溢出导致偏上），
                        // border/padding 不动——主题自绘 checkbox 靠它们画框，清掉会让未勾选框消失
                        cb.style.margin = `0.225em 0 0`;
                        // font-size 显式继承：<input> 的 UA 默认样式不继承 font-size，1em 会参照浏览器
                        // 默认字号——iPad（新默认大字号）下复选框不随系统字号放大（桌面被 Obsidian
                        // 全局规则归一所以正常）。钉死继承后 1em/0.225em 全部跟随文字字号
                        cb.style.fontSize = `inherit`;
                        cb.style.width = `1em`;
                        cb.style.height = `1em`;
                        cb.style.boxSizing = `border-box`;
                        // iPad 触控：1em 视觉盒太小难点中——外包均匀 5px 热区（负 margin 抵消，视觉位置不变）
                        const hit = createSpan();
                        hit.className = 'vt-cb-hit';
                        hit.style.display = `inline-flex`;
                        hit.style.padding = `5px`;
                        hit.style.margin = `-5px`;
                        hit.style.marginTop = `calc(-5px + 0.1em)`;
                        hit.style.cursor = `pointer`;
                        hit.style.borderRadius = `4px`;
                        hit.addEventListener('mousedown', (e) => e.preventDefault());
                        // 任务6：点框打勾——不聚焦 td（保持渲染态）、不触发选区/清选区手势
                        if (onTodoToggle) {
                                hit.addEventListener('pointerdown', (e) => e.stopPropagation());
                                hit.addEventListener('click', (e) => {
                                        e.preventDefault(); // 完全接管切换：屏蔽浏览器自动翻转（各模式行为不一）
                                        e.stopPropagation();
                                        // 阅读模式（非编辑器上下文）：checkbox 仅做显示，禁止勾选——
                                        // 阅读模式的写回链路不可靠，此前"点了能翻但存不上"的假翻转
                                        // 正是"勾选状态渲染不对"的根源；显示状态一律以源文本为准
                                        if (!root.closest('.cm-editor')) return;
                                        const boxes = Array.from(root.querySelectorAll<HTMLInputElement>('.vt-task-item input[type="checkbox"]'));
                                        const idx = boxes.indexOf(cb);
                                        if (idx < 0) return;
                                        const next = cb.dataset.vtOn !== '1'; // 以自跟踪状态为准
                                        cb.checked = next; // 立即反馈，提交后整体重渲染
                                        cb.dataset.vtOn = next ? '1' : '0';
                                        onTodoToggle(idx, next);
                                });
                        }
                        hit.appendChild(cb);
                        item.appendChild(hit);
                        const span = createSpan();
                        span.textContent = m[2] ?? '';
                        item.appendChild(span);
                        return item;
                };

                // 任务7：两阶段渲染。先规划输出序列再统一构建，解决：
                // (1) 任务块之间的空行 → pre-wrap 下渲染成整行空白，撑大待办间距 → 丢弃；
                // (2) 块级 item 与相邻文本节点的换行叠加（div 自带换行，紧邻 \n 会多出空行）→ 修剪
                type Out = { kind: 'task' | 'text'; s: string; m?: RegExpMatchArray };
                const outs: Out[] = [];
                for (let i = 0; i < lines.length; i++) {
                        const line = lines[i];
                        const m = line.match(TODO_LINE_RE);
                        if (m) {
                                outs.push({ kind: 'task', s: line, m });
                                continue;
                        }
                        if (!line.trim()) {
                                // 空行：下一个非空行是任务行 → 属于任务块分隔空行，丢弃
                                let nx = -1;
                                for (let j = i + 1; j < lines.length; j++) {
                                        if (lines[j].trim()) { nx = j; break; }
                                }
                                if (nx >= 0 && TODO_LINE_RE.test(lines[nx])) continue;
                        }
                        outs.push({ kind: 'text', s: line + (i < lines.length - 1 ? '\n' : '') });
                }
                for (let i = 0; i < outs.length; i++) {
                        if (outs[i].kind !== 'task') continue;
                        const prev = outs[i - 1];
                        if (prev && prev.kind === 'text') prev.s = prev.s.replace(/\n+$/, '');
                        const next = outs[i + 1];
                        if (next && next.kind === 'text') next.s = next.s.replace(/^\n+/, '');
                }
                for (const out of outs) {
                        if (out.kind === 'task') {
                                frag.appendChild(buildTaskItem(out.m!));
                        } else if (out.s) {
                                frag.appendChild(document.createTextNode(out.s));
                        }
                }
                if (!hasTodo) continue;
                // 任务7 v2：serialize 把格内换行存为 <br>（builder escapeCell），渲染结构变成
                // [item, <br>, item]——div 块级自带换行，<br> 再叠一行 = 待办之间多出一整行空白。
                // 删除与待办 item 直接相邻的 <br> 链；普通文本侧的 <br> 是换行语义，保留
                const head = frag.firstChild;
                const tail = frag.lastChild;
                textNode.replaceWith(frag);
                const isItem = (n: Node | null): n is HTMLElement =>
                        !!n && n.nodeName === 'DIV' && (n as HTMLElement).classList.contains('vt-task-item');
                if (isItem(tail)) {
                        let s: ChildNode | null = tail.nextSibling;
                        while (s && s.nodeName === 'BR') { const nx = s.nextSibling; s.remove(); s = nx; }
                }
                if (isItem(head)) {
                        let s: ChildNode | null = head.previousSibling;
                        while (s && s.nodeName === 'BR') { const pv = s.previousSibling; s.remove(); s = pv; }
                }
        }
}

const IMG_RE = /!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g;

function renderImages(root: HTMLElement, sourcePath: string, resolveImage: (linkText: string) => string | null) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (!text || !text.includes('!')) continue;
                if (node.parentElement?.closest('code, img')) continue;
                targets.push(node as Text);
        }

        for (const textNode of targets) {
                IMG_RE.lastIndex = 0;
                const text = textNode.textContent;
                let match: RegExpExecArray | null;
                let last = 0;
                let found = false;
                const frag = createFragment();;;

                while ((match = IMG_RE.exec(text))) {
                        if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));

                        if (isWikiLinkInsideBackticks(text, match.index)) {
                                frag.appendChild(document.createTextNode(match[0]));
                                found = true;
                                last = IMG_RE.lastIndex;
                                continue;
                        }

                        const linkText = match[1].trim();
                        const sizeText = (match[2] ?? '').trim();
                        // ![[x | 50]]：| 后纯数字 = 恒定像素宽（| 前后空格容忍，等比缩放）；
                        // 非数字保持原有 alt 语义；无 | 保持原状。HTML 语法不在此管线，无需支持
                        const sizeNum = /^\d+$/.test(sizeText) ? parseInt(sizeText, 10) : null;
                        const altText = sizeNum === null ? sizeText : '';
                        const src = resolveImage(linkText);

                        if (src) {
                                const img = frag.createEl('img');
                                img.src = src;
                                img.alt = altText || linkText;
                                img.style.maxWidth = `100%`;
                                if (sizeNum !== null) img.style.width = `${sizeNum}px`;
                                frag.appendChild(img);
                        } else {
                                frag.appendChild(document.createTextNode(match[0]));
                        }
                        found = true;
                        last = IMG_RE.lastIndex;
                }
                if (!found) continue;
                if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
                textNode.replaceWith(frag);
        }
}

/** 双链渲染：[[链接]]、[[链接|别名]]、[[链接#标题|别名]] → 可点击跳转的 internal-link。
 *  在 renderImages 之后跑（![[...]] 嵌入已被处理，文本节点里剩下的才是纯双链）；
 *  反引号内的双链跳过（与图片同规则）。数据层不改动，仅渲染层替换——roundtrip 原样保留 */
const WIKILINK_RE = /\[\[([^\]|#^]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;

function renderWikiLinks(root: HTMLElement, onOpenLink?: (linkText: string) => void) {
        if (!onOpenLink) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const targets: Text[] = [];
        let node: Node | null;
        while ((node = walker.nextNode())) {
                const text = node.textContent;
                if (text && text.includes('[[')) targets.push(node as Text);
        }
        for (const textNode of targets) {
                const text = textNode.textContent;
                WIKILINK_RE.lastIndex = 0;
                if (!WIKILINK_RE.test(text)) continue;
                const frag = createFragment();;;
                let last = 0;
                WIKILINK_RE.lastIndex = 0;
                let m: RegExpExecArray | null;
                while ((m = WIKILINK_RE.exec(text))) {
                        // "![[...]]" 图片嵌入（图片解析失败保留原文时不转链接）
                        if (m.index > 0 && text[m.index - 1] === '!') continue;
                        if (isWikiLinkInsideBackticks(text, m.index)) continue;
                        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
                        const linkText = m[1].trim();
                        const display = (m[2]?.trim() || linkText);
                        const a = frag.createEl('a');
                        a.className = 'internal-link';
                        a.href = linkText;
                        a.textContent = display;
                        // 点击即跳转（编辑/阅读模式一致）：
                        // 编辑模式必须抢在 td focus 之前——渲染态 td focus 会把内容重写回源码，
                        // 链接元素被销毁，click 事件派发落空（"一点就显示源码"的根因）；
                        // pointerdown preventDefault 阻止 focus 与文本选择，click 作阅读模式兜底。
                        // 500ms 去重防 pointerdown+click 双触发导致连开两次
                        let jumped = false;
                        const jump = (e: Event) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (jumped) return;
                                jumped = true;
                                window.setTimeout(() => { jumped = false; }, 500);
                                onOpenLink(linkText);
                        };
                        a.addEventListener('pointerdown', jump);
                        a.addEventListener('click', jump);
                        frag.appendChild(a);
                        last = WIKILINK_RE.lastIndex;
                }
                if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
                textNode.replaceWith(frag);
        }
}

/** ===== 右键菜单：动作注册表 + 用户配置驱动 =====
 * 每个动作在"有选区/无选区"两态间自动分流（选区=批量、无选区=作用于菜单位格）；
 * 菜单结构由设置里的 contextMenu 文本决定：一行一项，"---" = 分隔线，
 * "cmd:命令id" = 任意 Obsidian 命令，"id|图标名" 可自定义图标。 */
type MenuCtx = {
        r: number;
        c: number;
        grid: Grid;
        data: VtData;
        apply: (fn: () => void, shift?: FocusShift) => void;
        sel: SelOps | null;
        setMode: (mode: VtMode) => void;
        focusR: () => number;
        focusC: () => number;
        /** 右键格内文字选区（源码域偏移；contextmenu 时捕获，菜单交互期间不失效）。
         *  样式类命令在无选框时的作用目标（用户钉死 2026-11-04：样式针对选区，不做整格兜底） */
        textSel: { a: number; b: number } | null;
        /** 右键格 DOM：片段操作原地重投与光标放置用；右键格离开编辑态（焦点被菜单抢走）时为空跑 */
        td: HTMLElement | null;
        /** 取色弹窗入口（pickColor 单格降级用；renderBlock 的 onPickColor 透传） */
        onPickColor: ((initial: string, cb: (color: string | null) => void) => void) | null;
        /** 片段级源码变换（文字选区目标）：变源码 → 原地重投 → 保留选区或光标落片段尾后 → 延迟落盘（编辑态不重建）。
         *  返回 null 或源码无变化 = 不动作 */
        applyFragment: (fn: (src: string) => { next: string; caret: number; sel?: { a: number; b: number } } | null) => void;
};

type MenuAction = {
        zh: string;
        en: string;
        icon: string;
        checked?: (ctx: MenuCtx) => boolean;
        exec: (ctx: MenuCtx) => void;
};

/** 单元格 html → 纯文本（<br> → 换行，其余标签剥除） */
function cellPlainText(html: string): string {
        return parseTrustedHtml(html.replace(/<br\s*\/?>/gi, '\n')).textContent ?? '';
}

/** markdown 定界符包裹/解包（反引号等）：整体已包裹则解开，空内容不动（与 toggleWrapTag 同语义） */
function toggleWrapMd(src: string, delim: string): string {
        if (src.length >= delim.length * 2 && src.startsWith(delim) && src.endsWith(delim)) {
                return src.slice(delim.length, src.length - delim.length);
        }
        if (!src.trim()) return src;
        return delim + src + delim;
}

/** 内联格式标签剥除（清除格式命令用）：b/i/u/s/em/strong/mark/sub/sup/small/big/del/ins/kbd/font/span，
 *  连同属性剥除（span 被剥 = 字号一并清除）；<br>/<code>/链接/图片等非纯格式结构保留 */
function stripInlineFormat(src: string): string {
        return src.replace(/<\/?(?:b|i|u|s|em|strong|mark|sub|sup|small|big|del|ins|kbd|font|span)\b[^>]*>/gi, '');
}

/** 右键菜单复制/剪切随系统剪贴板附带的「二维源码原文」类型。
 *  剪贴板多类型写入接口规定自定义类型名必须带 web 前缀，否则整次写入被拒；
 *  读回时各家内核大小写不一（web/Web），比较时统一按小写（见 pasteCtxFromClipboard） */
const VTABLE_CELLS_MIME = 'web application/x-vtable-source';

/** 单元格源码 → 给外部软件的「带格式网页文本」：源码里的 HTML 标签原样保留，换行转 <br>
 *  （markdown 类语法不转换，保持原样——它主要服务「HTML 标签格式」的内容） */
function cellHtmlForClipboard(src: string): string {
        return src.replace(/\r?\n/g, '<br>');
}

/** Vtable 自己复制/剪切时随剪贴板附带的二维「源码原文」（JSON，换行、制表符都不怕失真） */
function packVtCells(cells: string[][]): string {
        return JSON.stringify({ v: 1, cells });
}

function unpackVtCells(json: string): string[][] | null {
        try {
                const o = JSON.parse(json) as unknown;
                if (o == null || typeof o !== 'object' || !('cells' in o)) return null;
                const cells = (o as { cells?: unknown }).cells;
                if (!Array.isArray(cells)) return null;
                const out: string[][] = [];
                for (const row of cells) {
                        if (!Array.isArray(row)) return null;
                        const line: string[] = [];
                        for (const cell of row) {
                                if (typeof cell !== 'string') return null;
                                line.push(cell);
                        }
                        out.push(line);
                }
                return out.length ? out : null;
        } catch {
                return null;
        }
}

/** 写入系统剪贴板（所有设备均走真实系统剪贴板，确保与外部应用互通）：
 *  - Android：直接走 navigator.clipboard.writeText(plain)（写入原生 ClipData.newPlainText，
 *    杜绝 ClipboardItem 在 Obsidian Android 里被粘成 [[temp*.plain]]）；失败回退 execCommand('copy')。
 *  - 桌面/iPad：一次写全纯文本 + 带格式网页文本 + Vtable 源码原文，失败回退 writeText。 */
function writeSystemClipboard(plain: string, html: string, vtCells: string): void {
        const clip = navigator.clipboard;
        const legacyCopy = (): boolean => {
                const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                try {
                        const ta = document.body.createEl('textarea');
                        ta.value = plain;
                        ta.setAttribute('readonly', '');
                        ta.setCssProps({ position: 'fixed', opacity: '0', left: '-9999px', top: '0' });
                        ta.focus();
                        ta.select();
                        const ok = compatExecCommand(document, 'copy');
                        ta.remove();
                        if (prevActive && prevActive.isConnected) prevActive.focus();
                        return !!ok;
                } catch {
                        if (prevActive && prevActive.isConnected) prevActive.focus();
                        return false;
                }
        };
        const writePlainOnly = (notifyOnFail: boolean) => {
                const onFail = () => {
                        const ok = legacyCopy();
                        if (!ok && notifyOnFail) {
                                new Notice(t('写入系统剪贴板失败（可能未授权）', 'Failed to write system clipboard'));
                        }
                };
                if (!clip || typeof clip.writeText !== 'function') {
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
        if (resolveClipboardWriteStrategy(Platform.isAndroidApp) === 'text-only') {
                writePlainOnly(true);
                return;
        }
        if (!clip || typeof clip.write !== 'function' || typeof ClipboardItem === 'undefined') {
                writePlainOnly(false);
                return;
        }
        try {
                if (!shouldIncludeCustomClipboardMime(Platform.isAndroidApp)) {
                        writePlainOnly(true);
                        return;
                }
                void clip.write([new ClipboardItem({ 'text/plain': plain, 'text/html': html, [VTABLE_CELLS_MIME]: vtCells })])
                        .catch(() => writePlainOnly(false));
        } catch {
                writePlainOnly(false);
        }
}

/** 复制菜单位置（选区 → 所选各格；单格 → 格内容）到系统剪贴板（全平台互通）。 */
function copyCtxToClipboard(ctx: MenuCtx): void {
        const srcCells: string[][] = [];
        // 2026-12-20 用户要求：右键时格内框选了文字 → 复制/剪切的是这段局部（与样式命令的目标一致），不是整格。
        // 有选框时仍按选框走（选框优先）
        const ts = ctx.textSel;
        if (!(ctx.sel && ctx.sel.rects.length) && ts && ts.b > ts.a) {
                const src = ctx.grid[ctx.r]?.[ctx.c]?.t ?? '';
                const piece = src.slice(Math.max(0, ts.a), Math.min(src.length, ts.b));
                writeSystemClipboard(cellPlainText(piece), '<table><tr><td>' + cellHtmlForClipboard(piece) + '</td></tr></table>', packVtCells([[piece]]));
                return;
        }
        if (ctx.sel && ctx.sel.rects.length) {
                for (const rc of ctx.sel.rects) {
                        for (let r = rc.r1; r <= rc.r2; r++) {
                                const row: string[] = [];
                                for (let c = rc.c1; c <= rc.c2; c++) {
                                        const cd = ctx.grid[r]?.[c];
                                        row.push(cd ? cd.t : '');
                                }
                                srcCells.push(row);
                        }
                }
        } else {
                const cd = ctx.grid[ctx.r]?.[ctx.c];
                srcCells.push([cd ? cd.t : '']);
        }
        const plain = srcCells.map(row => row.map(cellPlainText).join('\t')).join('\n');
        const html = '<table>' + srcCells.map(row => '<tr>' + row.map(src => '<td>' + cellHtmlForClipboard(src) + '</td>').join('') + '</tr>').join('') + '</table>';
        writeSystemClipboard(plain, html, packVtCells(srcCells));
}

/** 清空内容：选区 → 清空所选；单格 → 清空本格（光标保持） */
function clearCtxContent(ctx: MenuCtx): void {
        if (ctx.sel && ctx.sel.rects.length) { ctx.sel.clearContent(); return; }
        // 2026-12-20 用户要求：右键时格内框选了文字 → 剪切只删这段局部（原处其余内容不动）
        const ts = ctx.textSel;
        const cd = ctx.grid[ctx.r]?.[ctx.c];
        if (ts && ts.b > ts.a && cd) {
                const a = Math.max(0, ts.a);
                const b = Math.min(cd.t.length, ts.b);
                ctx.apply(() => { cd.t = cd.t.slice(0, a) + cd.t.slice(b); });
                return;
        }
        ctx.apply(() => { ctx.grid[ctx.r][ctx.c].t = ''; });
}

/** 纯文本 → 单元格 html：转义后换行转 <br>（t 的换行存法=br 标签，与复制端 cellPlainText 对称） */
function plainToCellHtml(text: string): string {
        return escapeHtml(text).replace(/\n/g, '<br>');
}

/** 粘贴：读剪贴板纯文本写入。选区 = TSV 网格（行 \n、格 \t）从选区第一矩形左上角开始铺（与复制对称，
 *  跳过合并占位格/越界）；单格 = 整段写本格。读不到（未授权/空）提示后静默返回。
 *  异步窗口风险：grid 判空防越界；ctx.apply 内部自带提交重渲染 */
/** 粘贴纯文本的既有规则：按行、制表符拆成行列；有选区从选区左上角覆盖，无选区整段放进右键格 */
function applyClipboardText(ctx: MenuCtx, text: string): void {
        const rows = text.replace(/\r/g, '').split('\n').map(l => l.split('\t'));
        if (ctx.sel && ctx.sel.rects.length) {
                const rc = ctx.sel.rects[0];
                ctx.apply(() => {
                        for (let dr = 0; dr < rows.length; dr++) {
                                for (let dc = 0; dc < rows[dr].length; dc++) {
                                        const cd = ctx.grid[rc.r1 + dr]?.[rc.c1 + dc];
                                        if (!cd || !visible(cd)) continue;
                                        cd.t = plainToCellHtml(rows[dr][dc]);
                                }
                        }
                });
                return;
        }
        ctx.apply(() => {
                const cd = ctx.grid[ctx.r]?.[ctx.c];
                if (!cd) return;
                cd.t = plainToCellHtml(text);
        });
}

/** 二维单元格内容覆盖粘贴：有选区从选区左上角起，否则从右键格起；越界吞掉 */
function pasteCtxCells(ctx: MenuCtx, cells: string[][]): void {
        const sel = ctx.sel;
        const r0 = sel && sel.rects.length ? sel.rects[0].r1 : ctx.r;
        const c0 = sel && sel.rects.length ? sel.rects[0].c1 : ctx.c;
        ctx.apply(() => {
                for (let dr = 0; dr < cells.length; dr++) {
                        for (let dc = 0; dc < cells[dr].length; dc++) {
                                const cd = ctx.grid[r0 + dr]?.[c0 + dc];
                                if (!cd || !visible(cd)) continue;
                                cd.t = cells[dr][dc];
                        }
                }
        });
}

/** 带格式网页文本 → 二维单元格内容：表格 → 逐格取内容；行内片段 → 单格。无法识别 → false */
function applyClipboardHtml(ctx: MenuCtx, html: string): boolean {
        if (/<table[\s>]/i.test(html)) {
                const rows: string[][] = [];
                for (const tr of Array.from(parseTrustedHtml(html).querySelectorAll('tr'))) {
                        const row: string[] = [];
                        for (const cellEl of Array.from(tr.querySelectorAll('td, th'))) {
                                const piece = htmlToSourcePiece(cellEl.innerHTML);
                                row.push(piece || (cellEl.textContent ?? ''));
                        }
                        if (row.length) rows.push(row);
                }
                if (!rows.length) return false;
                pasteCtxCells(ctx, rows);
                return true;
        }
        const piece = htmlToSourcePiece(html);
        if (!piece) return false;
        pasteCtxCells(ctx, [[piece]]);
        return true;
}

/** 粘贴菜单：所有平台统一直接读取真实系统剪贴板（与外部应用完全互通）。
 *  - Android：直接调用 navigator.clipboard.readText()（避免 clip.read()/ClipboardItem 失败或空读）；
 *  - 桌面/iPad：优先 clip.read()（Vtable 源码原文 → HTML → 纯文本），不支持或失败时退回 readText()。 */
function pasteCtxFromClipboard(ctx: MenuCtx): void {
        const clip = navigator.clipboard;
        const byText = () => {
                if (!clip || typeof clip.readText !== 'function') {
                        new Notice(t('无法读取剪贴板（当前环境不支持）', 'Cannot read clipboard (unsupported)'));
                        return;
                }
                void clip.readText().then((text) => {
                        if (text) applyClipboardText(ctx, text);
                        else new Notice(t('剪贴板为空', 'Clipboard is empty'));
                }).catch(() => {
                        new Notice(t('无法读取剪贴板（可能未授权）', 'Cannot read clipboard (permission denied)'));
                });
        };
        if (resolveClipboardReadStrategy(Platform.isAndroidApp) === 'text-only'
                || !clip || typeof clip.read !== 'function' || typeof ClipboardItem === 'undefined') {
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
                                        if (cells) { pasteCtxCells(ctx, cells); return; }
                                }
                                if (types.includes('text/html')) {
                                        const html = await (await item.getType('text/html')).text();
                                        if (applyClipboardHtml(ctx, html)) return;
                                }
                        } catch { /* 单项读取失败：试下一项 */ }
                }
                for (const item of items) {
                        try {
                                if (item.types.includes('text/plain')) {
                                        const text = await (await item.getType('text/plain')).text();
                                        if (text) { applyClipboardText(ctx, text); return; }
                                }
                        } catch { /* 试下一项 */ }
                }
                byText();
        }).catch(() => byText());
}

/** 对齐的单格/选区双路：有选区批量（selOps.align→commitSel）；无选区（右键单格，sel=null）
 *  用 ctx.r/c 直接改格并 apply 提交（右键格必为可见格锚点） */
function alignCtx(ctx: MenuCtx, mode: 'l' | 'c' | 'r'): void {
        if (ctx.sel) { ctx.sel.align(mode); return; }
        ctx.apply(() => {
                const cd = ctx.grid[ctx.r]?.[ctx.c];
                if (!cd) return;
                if (mode === 'l') delete cd.a;
                else cd.a = mode;
        });
}

function alignVCtx(ctx: MenuCtx, mode: 't' | 'm' | 'b'): void {
        if (ctx.sel) { ctx.sel.alignV(mode); return; }
        ctx.apply(() => {
                const cd = ctx.grid[ctx.r]?.[ctx.c];
                if (!cd) return;
                if (mode === 't') delete cd.va;
                else cd.va = mode;
        });
}

/** 样式类命令无选区目标时的统一提示（2026-11-04 用户定稿：恒显示，不满足条件弹提示不动作） */
function noticeNoSelTarget(): void {
        new Notice(t('请先选中单元格或单元格内的文字', 'Select some cells or text inside a cell first'));
}

/** 样式类三路分发（2026-11-04 用户定稿：恒显示；目标=用户的选框/文字选区，不做整格兜底）：
 *  选框 → 选区批量（selOps）；格内文字选区 → 片段包裹（原地重投+光标落片段尾后）；
 *  两者皆无 → Notice 提示后不动作 */
function wrapCtx(ctx: MenuCtx, tag: string): void {
        if (ctx.sel && ctx.sel.rects.length) { ctx.sel.wrapTag(tag); return; }
        if (!ctx.textSel) { noticeNoSelTarget(); return; }
        const { a, b } = ctx.textSel;
        ctx.applyFragment((src) => {
                const wrapped = toggleWrapTag(src.slice(a, b), tag);
                const end = a + wrapped.length;
                return { next: src.slice(0, a) + wrapped + src.slice(b), caret: end, sel: { a, b: end } };
        });
}

/** 行内代码三路分发：选框 → 整格反引号包裹；文字选区 → 片段反引号包裹 */
function codeCtx(ctx: MenuCtx): void {
        if (ctx.sel && ctx.sel.rects.length) { ctx.sel.code(); return; }
        if (!ctx.textSel) { noticeNoSelTarget(); return; }
        const { a, b } = ctx.textSel;
        ctx.applyFragment((src) => {
                const wrapped = toggleWrapMd(src.slice(a, b), '`');
                const end = a + wrapped.length;
                return { next: src.slice(0, a) + wrapped + src.slice(b), caret: end, sel: { a, b: end } };
        });
}

/** 清除格式三路分发：选框 → 选区整格剥格式标签；文字选区 → 片段剥格式标签 */
function clearFormatCtx(ctx: MenuCtx): void {
        if (ctx.sel && ctx.sel.rects.length) { ctx.sel.stripFormat(); return; }
        if (!ctx.textSel) { noticeNoSelTarget(); return; }
        const { a, b } = ctx.textSel;
        ctx.applyFragment((src) => {
                const stripped = stripInlineFormat(src.slice(a, b));
                const end = a + stripped.length;
                return { next: src.slice(0, a) + stripped + src.slice(b), caret: end, sel: { a, b: end } };
        });
}

/** 清空所选内容三路分发：选框 → 清格；文字选区 → 删除选中片段 */
function clearContentCtx(ctx: MenuCtx): void {
        if (ctx.sel && ctx.sel.rects.length) { ctx.sel.clearContent(); return; }
        if (!ctx.textSel) { noticeNoSelTarget(); return; }
        const { a, b } = ctx.textSel;
        ctx.applyFragment((src) => {
                if (!src.slice(a, b).trim()) return null; // 只删了空白：保持 DOM 与选区，不触发重渲染
                return { next: src.slice(0, a) + src.slice(b), caret: a };
        });
}

/** 设置底色（对齐系同构，恒可见）：选框 → 选区批量；无选框 → 右键格单格生效 */
function pickColorCtx(ctx: MenuCtx): void {
        if (ctx.sel && ctx.sel.rects.length) { ctx.sel.pickColor(); return; }
        const cd = ctx.grid[ctx.r]?.[ctx.c];
        if (!ctx.onPickColor) return;
        ctx.onPickColor(cd?.bg ?? '', (color) => {
                ctx.apply(() => {
                        const cd2 = ctx.grid[ctx.r]?.[ctx.c];
                        if (!cd2) return;
                        if (color) cd2.bg = color;
                        else delete cd2.bg;
                });
        });
}

/** 删除内容/结构：选区 → 批量；单格 → 本格/本行/本列。光标平移语义与原菜单一致 */
export const VT_MENU_ACTIONS: Record<string, MenuAction> = {
        'vt.copy': { zh: '复制', en: 'Copy', icon: 'copy', exec: (ctx) => copyCtxToClipboard(ctx) },
        'vt.paste': { zh: '粘贴', en: 'Paste', icon: 'clipboard-paste', exec: (ctx) => pasteCtxFromClipboard(ctx) },
        'vt.cut': {
                zh: '剪切', en: 'Cut', icon: 'scissors',
                exec: (ctx) => { copyCtxToClipboard(ctx); clearCtxContent(ctx); },
        },
        'vt.delete': { zh: '删除内容', en: 'Delete content', icon: 'eraser', exec: (ctx) => clearCtxContent(ctx) },
        'vt.clearContent': { zh: '清空所选内容', en: 'Clear selection', icon: 'eraser', exec: (ctx) => clearContentCtx(ctx) },
        'vt.bold': { zh: '加粗', en: 'Bold', icon: 'bold', exec: (ctx) => wrapCtx(ctx, 'b') },
        'vt.italic': { zh: '斜体', en: 'Italic', icon: 'italic', exec: (ctx) => wrapCtx(ctx, 'i') },
        // 样式族扩编（2026-11-04 用户令：markdown/html 多加）：目标=用户选区（选框批量/文字选区片段），
        // 存储与 b/i 同形（HTML 对称标签，均在 wysiwyg HTML_PAIR_TAGS 内）；code 走 markdown 反引号族
        'vt.strike': { zh: '删除线', en: 'Strikethrough', icon: 'strikethrough', exec: (ctx) => wrapCtx(ctx, 's') },
        'vt.highlight': { zh: '高亮', en: 'Highlight', icon: 'highlighter', exec: (ctx) => wrapCtx(ctx, 'mark') },
        'vt.underline': { zh: '下划线', en: 'Underline', icon: 'underline', exec: (ctx) => wrapCtx(ctx, 'u') },
        'vt.subscript': { zh: '下标', en: 'Subscript', icon: 'subscript', exec: (ctx) => wrapCtx(ctx, 'sub') },
        'vt.superscript': { zh: '上标', en: 'Superscript', icon: 'superscript', exec: (ctx) => wrapCtx(ctx, 'sup') },
        'vt.code': { zh: '行内代码', en: 'Inline code', icon: 'code', exec: (ctx) => codeCtx(ctx) },
        'vt.clearFormat': { zh: '清除格式', en: 'Clear formatting', icon: 'remove-formatting', exec: (ctx) => clearFormatCtx(ctx) },
        // 对齐六项：有选区走选区批量；无选区（右键单格，ctx.sel=null）对右键格直接生效
        'vt.alignL': { zh: '居左', en: 'Align left', icon: 'align-left', exec: (ctx) => alignCtx(ctx, 'l') },
        'vt.alignC': { zh: '居中', en: 'Align center', icon: 'align-center', exec: (ctx) => alignCtx(ctx, 'c') },
        'vt.alignR': { zh: '居右', en: 'Align right', icon: 'align-right', exec: (ctx) => alignCtx(ctx, 'r') },
        'vt.alignT': { zh: '顶对齐', en: 'Align top', icon: 'arrow-up-to-line', exec: (ctx) => alignVCtx(ctx, 't') },
        'vt.alignM': { zh: '垂直居中', en: 'Align middle', icon: 'align-vertical-justify-center', exec: (ctx) => alignVCtx(ctx, 'm') },
        'vt.alignB': { zh: '底对齐', en: 'Align bottom', icon: 'arrow-down-to-line', exec: (ctx) => alignVCtx(ctx, 'b') },
        // 底色（恒可见）：选框 → 批量；无选框 → 右键格单格
        'vt.pickColor': { zh: '设置底色…', en: 'Set color…', icon: 'paintbrush', exec: (ctx) => pickColorCtx(ctx) },
        'vt.insRowAbove': {
                zh: '上方插入行', en: 'Insert row above', icon: 'arrow-up',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.insRowAbove(); return; }
                        const fr = ctx.focusR();
                        ctx.apply(() => insertRow(ctx.grid, ctx.r - 1), { dr: fr >= 0 && fr >= ctx.r ? 1 : 0 });
                },
        },
        'vt.insRowBelow': {
                zh: '下方插入行', en: 'Insert row below', icon: 'arrow-down',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.insRowBelow(); return; }
                        const fr = ctx.focusR();
                        ctx.apply(() => insertRow(ctx.grid, ctx.r), { dr: fr >= 0 && fr > ctx.r ? 1 : 0 });
                },
        },
        'vt.delRow': {
                zh: '删除本行', en: 'Delete row', icon: 'trash',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.delRows(); return; }
                        ctx.apply(() => deleteRow(ctx.grid, ctx.r), { dr: -1, resetCaret: true });
                },
        },
        'vt.insColLeft': {
                zh: '左侧插入列', en: 'Insert column left', icon: 'arrow-left',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.insColLeft(); return; }
                        const fc = ctx.focusC();
                        ctx.apply(() => insertCol(ctx.grid, ctx.c - 1), { dc: fc >= 0 && fc >= ctx.c ? 1 : 0 });
                },
        },
        'vt.insColRight': {
                zh: '右侧插入列', en: 'Insert column right', icon: 'arrow-right',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.insColRight(); return; }
                        const fc = ctx.focusC();
                        ctx.apply(() => insertCol(ctx.grid, ctx.c), { dc: fc >= 0 && fc > ctx.c ? 1 : 0 });
                },
        },
        'vt.delCol': {
                zh: '删除本列', en: 'Delete column', icon: 'trash',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.delCols(); return; }
                        ctx.apply(() => deleteCol(ctx.grid, ctx.c), { dc: -1, resetCaret: true });
                },
        },
        'vt.mergeRight': {
                zh: '向右合并', en: 'Merge right', icon: 'arrow-right-to-line',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.merge(); return; }
                        ctx.apply(() => mergeRight(ctx.grid, ctx.r, ctx.c),
                                { dr: ctx.r - ctx.focusR(), dc: ctx.c - ctx.focusC(), resetCaret: true });
                },
        },
        'vt.mergeDown': {
                zh: '向下合并', en: 'Merge down', icon: 'arrow-down-to-line',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.merge(); return; }
                        ctx.apply(() => mergeDown(ctx.grid, ctx.r, ctx.c),
                                { dr: ctx.r - ctx.focusR(), dc: ctx.c - ctx.focusC(), resetCaret: true });
                },
        },
        'vt.split': {
                zh: '拆分单元格', en: 'Split cell', icon: 'split-square-horizontal',
                exec: (ctx) => {
                        if (ctx.sel?.rects.length) { ctx.sel.split(); return; }
                        ctx.apply(() => splitCell(ctx.grid, ctx.r, ctx.c),
                                { dr: ctx.r - ctx.focusR(), dc: ctx.c - ctx.focusC(), resetCaret: true });
                },
        },
        'vt.modeOL': { zh: '切换到 OL 模式', en: 'OL mode', icon: 'list', checked: (ctx) => ctx.data.mode === 'OL', exec: (ctx) => ctx.setMode('OL') },
        'vt.modeHS': { zh: '切换到 HS 模式', en: 'HS mode', icon: 'move-horizontal', checked: (ctx) => ctx.data.mode === 'HS', exec: (ctx) => ctx.setMode('HS') },
        'vt.modeRC': { zh: '切换到 RC 模式', en: 'RC mode', icon: 'table', checked: (ctx) => ctx.data.mode === 'RC', exec: (ctx) => ctx.setMode('RC') },
};

/** 右键菜单默认配置（2026-11-14 用户定稿：格式 → 剪贴板 → 行 → 列 → 对齐，行间分隔）。
 *  语法：一行一项；'---'=分隔线；'id'|'id|icon'=普通项；全角'｜'分隔一行内多个纯图标小项（对齐组） */
export const DEFAULT_CONTEXT_MENU = [
        'vt.bold｜vt.italic｜vt.highlight',
        '---',
        'vt.copy｜vt.paste｜vt.cut｜vt.delete',
        '---',
        'vt.insRowAbove',
        'vt.insRowBelow',
        'vt.delRow',
        '---',
        'vt.insColLeft',
        'vt.insColRight',
        'vt.delCol',
        '---',
        'vt.alignL｜vt.alignC｜vt.alignR',
        'vt.alignT｜vt.alignM｜vt.alignB',
].join('\n');

type MenuItemSpec =
        | { kind: 'sep' }
        | { kind: 'act'; id: string; icon?: string }
        | { kind: 'group'; ids: string[] };

/** 配置文本 → 渲染序列：去空行、合并连续分隔线、去首尾多余分隔线。
 *  含全角'｜'的行 = 纯图标组（一行多个小图标，组内成员用动作自带 icon） */
function parseMenuConfig(src: string): MenuItemSpec[] {
        const out: MenuItemSpec[] = [];
        for (const raw of src.split('\n')) {
                const line = raw.trim();
                if (!line) continue;
                if (line === '---') {
                        if (out.length && out[out.length - 1].kind !== 'sep') out.push({ kind: 'sep' });
                        continue;
                }
                if (line.includes('｜')) {
                        const ids = line.split('｜').map(s => s.trim()).filter(Boolean);
                        if (ids.length) out.push({ kind: 'group', ids });
                        continue;
                }
                const bar = line.indexOf('|');
                out.push(bar >= 0
                        ? { kind: 'act', id: line.slice(0, bar).trim(), icon: line.slice(bar + 1).trim() || undefined }
                        : { kind: 'act', id: line });
        }
        while (out.length && out[out.length - 1].kind === 'sep') out.pop();
        return out;
}

function buildCellMenu(settings: VtSettings, ctx: MenuCtx, obsidianCommand: (cmdId: string) => { name: string; run: () => void } | null): Menu {
        const menu = new Menu();
        // 全部动作恒显示（2026-11-04 用户定稿）：不满足条件的动作点击时由各 exec 弹提示
        for (const spec of parseMenuConfig(settings.contextMenu || DEFAULT_CONTEXT_MENU)) {
                if (spec.kind === 'sep') { menu.addSeparator(); continue; }
                if (spec.kind === 'group') {
                        // 纯图标组（一行多个小图标）
                        const acts = spec.ids.map(id => VT_MENU_ACTIONS[id]).filter(a => !!a);
                        if (!acts.length) continue;
                        menu.addItem((i) => {
                                i.setTitle('');
                                const wrap = (i as unknown as { titleEl: HTMLElement }).titleEl.createSpan({ cls: 'vt-menu-icons' });
                                acts.forEach((act, idx) => {
                                        if (idx > 0) wrap.createSpan({ cls: 'vt-menu-icon-sep' });
                                        const btn = wrap.createSpan({
                                                cls: 'vt-menu-icon' + (act.checked?.(ctx) ? ' is-checked' : ''),
                                                attr: { 'aria-label': t(act.zh, act.en) },
                                        });
                                        setIcon(btn, act.icon || 'circle');
                                        btn.addEventListener('click', (ev) => {
                                                ev.stopPropagation();
                                                menu.close();
                                                act.exec(ctx);
                                        });
                                });
                        });
                        continue;
                }
                if (spec.id.startsWith('cmd:')) {
                        const cmd = obsidianCommand(spec.id.slice(4));
                        if (!cmd) continue; // 命令不存在（被禁用/卸载）：跳过
                        menu.addItem(i => i.setTitle(cmd.name).setIcon(spec.icon || 'lucide-terminal').onClick(() => cmd.run()));
                        continue;
                }
                const act = VT_MENU_ACTIONS[spec.id];
                if (!act) continue; // 未知 id：跳过
                menu.addItem(i => {
                        i.setTitle(t(act.zh, act.en)).setIcon(spec.icon || act.icon);
                        if (act.checked?.(ctx)) i.setChecked(true);
                        i.onClick(() => act.exec(ctx));
                });
        }
        return menu;
}

type ActiveCompactMenu = {
        el: HTMLElement;
        autoOpened: boolean;
        rangeKey: string | null;
        cleanup: () => void;
};
let activeCompactMenu: ActiveCompactMenu | null = null;

function closeCompactCellMenu(notifyDismiss = false) {
        if (!activeCompactMenu) return;
        const cur = activeCompactMenu;
        activeCompactMenu = null;
        cur.cleanup();
        cur.el.remove();
        if (notifyDismiss) {
                cur.el.dispatchEvent(new Event('vt-dismiss'));
        }
}

function showCompactCellMenu(
        settings: VtSettings,
        ctx: MenuCtx,
        obsidianCommand: (cmdId: string) => { name: string; run: () => void } | null,
        anchorRect: { left: number; top: number; right: number; bottom: number },
        opts?: { autoOpened?: boolean; rangeKey?: string | null; onDismiss?: () => void },
) {
        closeCompactCellMenu(false);
        const pop = document.body.createDiv({ cls: 'vt-pop-menu' });
        let lastTouchAt = 0;

        const bindItemPress = (el: HTMLElement, fn: () => void) => {
                const run = () => {
                        document.body.dataset.vtBarClick = '1';
                        window.setTimeout(() => { delete document.body.dataset.vtBarClick; }, 250);
                        // 先在当前手势上下文同步执行动作（确保 Android navigator.clipboard writeText/readText 拥有有效 user activation），再移除菜单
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
                el.addEventListener('touchstart', (ev) => {
                        const pt = ev.touches[0];
                        touchStartX = pt?.clientX ?? 0;
                        touchStartY = pt?.clientY ?? 0;
                        touchMoved = false;
                        document.body.dataset.vtBarClick = '1';
                        window.setTimeout(() => { delete document.body.dataset.vtBarClick; }, 350);
                }, { passive: true });
                el.addEventListener('touchmove', (ev) => {
                        const pt = ev.touches[0];
                        if (!pt) return;
                        if (Math.hypot(pt.clientX - touchStartX, pt.clientY - touchStartY) > 8) touchMoved = true;
                }, { passive: true });
                el.addEventListener('touchend', (ev) => {
                        if (touchMoved) return;
                        ev.preventDefault();
                        ev.stopPropagation();
                        lastTouchAt = Date.now();
                        run();
                }, { passive: false });
                el.addEventListener('mousedown', (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        if (Date.now() - lastTouchAt < 500) return;
                        run();
                });
        };

        for (const spec of parseMenuConfig(settings.contextMenu || DEFAULT_CONTEXT_MENU)) {
                if (spec.kind === 'sep') {
                        pop.createDiv({ cls: 'vt-pop-sep' });
                        continue;
                }
                if (spec.kind === 'group') {
                        const acts = spec.ids.map(id => VT_MENU_ACTIONS[id]).filter(a => !!a);
                        if (!acts.length) continue;
                        const row = pop.createDiv({ cls: 'vt-pop-group' });
                        acts.forEach((act, idx) => {
                                if (idx > 0) row.createSpan({ cls: 'vt-menu-icon-sep' });
                                const btn = row.createSpan({
                                        cls: 'vt-menu-icon vt-pop-icon' + (act.checked?.(ctx) ? ' is-checked' : ''),
                                        attr: { 'aria-label': t(act.zh, act.en) },
                                });
                                setIcon(btn, act.icon || 'circle');
                                bindItemPress(btn, () => act.exec(ctx));
                        });
                        continue;
                }
                if (spec.id.startsWith('cmd:')) {
                        const cmd = obsidianCommand(spec.id.slice(4));
                        if (!cmd) continue;
                        const row = pop.createDiv({ cls: 'vt-pop-item' });
                        const ic = row.createSpan({ cls: 'vt-pop-item-icon' });
                        setIcon(ic, spec.icon || 'lucide-terminal');
                        row.createSpan({ cls: 'vt-pop-item-label', text: cmd.name });
                        bindItemPress(row, () => cmd.run());
                        continue;
                }
                const act = VT_MENU_ACTIONS[spec.id];
                if (!act) continue;
                const row = pop.createDiv({ cls: 'vt-pop-item' + (act.checked?.(ctx) ? ' is-checked' : '') });
                const ic = row.createSpan({ cls: 'vt-pop-item-icon' });
                setIcon(ic, spec.icon || act.icon);
                row.createSpan({ cls: 'vt-pop-item-label', text: t(act.zh, act.en) });
                bindItemPress(row, () => act.exec(ctx));
        }

        const place = () => {
                const maxViewportH = Math.max(120, window.innerHeight - 24);
                const compactPhone = isCompactPhoneScreen({
                        isPhone: Platform.isPhone,
                        isTablet: Platform.isTablet,
                        viewportW: window.innerWidth,
                        viewportH: window.innerHeight,
                });
                if (compactPhone) {
                        // 手机端：只展示前两行（其余上下滑动查看）；按实际 DOM 行高计算，避免被裁半行
                        const rows = Array.from(pop.querySelectorAll<HTMLElement>('.vt-pop-group, .vt-pop-item'));
                        const popRect = pop.getBoundingClientRect();
                        const cs = window.getComputedStyle(pop);
                        const padBottom = parseFloat(cs.paddingBottom) || 4;
                        const maxH = computeFirstRowsMaxHeight({
                                rowBottoms: rows.map(row => row.getBoundingClientRect().bottom),
                                containerTop: popRect.top,
                                padBottom,
                                maxViewportHeight: maxViewportH,
                                count: 2,
                        });
                        pop.style.maxHeight = `${maxH}px`;
                        pop.classList.add('vt-pop-scrollable');
                } else {
                        // 平板/iPad：不缩减行数，仅按视口可用高度封顶，杜绝末行被截断
                        pop.style.maxHeight = `${maxViewportH}px`;
                        pop.classList.remove('vt-pop-scrollable');
                }
                const pos = computePopoverMenuPos({
                        anchorRect,
                        menuW: pop.offsetWidth || 184,
                        menuH: Math.min(pop.offsetHeight || 220, maxViewportH),
                        viewportW: window.innerWidth,
                        viewportH: window.innerHeight,
                        preferBelow: true,
                        margin: 8,
                        gap: 12,
                });
                pop.style.left = `${pos.left}px`;
                pop.style.top = `${pos.top}px`;
        };
        pop.setCssProps({ visibility: 'hidden' });
        void pop.offsetWidth;
        place();
        pop.setCssProps({ visibility: 'visible' });

        const onOutside = (ev: Event) => {
                const target = ev.target as Node | null;
                if (target && pop.contains(target)) return;
                closeCompactCellMenu(false);
                opts?.onDismiss?.();
        };
        const onKey = (ev: KeyboardEvent) => {
                if (ev.key === 'Escape') {
                        closeCompactCellMenu(false);
                        opts?.onDismiss?.();
                }
        };
        const onScrollOrResize = (ev: Event) => {
                // 在紧凑菜单内部上下滑动查看更多菜单项时不得关闭菜单
                if (ev.type === 'scroll' && ev.target instanceof Node && pop.contains(ev.target)) return;
                closeCompactCellMenu(false);
                opts?.onDismiss?.();
        };
        const attachTimer = window.setTimeout(() => {
                document.addEventListener('pointerdown', onOutside, true);
        }, 0);
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', onScrollOrResize);
        document.addEventListener('scroll', onScrollOrResize, true);

        activeCompactMenu = {
                el: pop,
                autoOpened: !!opts?.autoOpened,
                rangeKey: opts?.rangeKey ?? null,
                cleanup: () => {
                        window.clearTimeout(attachTimer);
                        document.removeEventListener('pointerdown', onOutside, true);
                        document.removeEventListener('keydown', onKey, true);
                        window.removeEventListener('resize', onScrollOrResize);
                        document.removeEventListener('scroll', onScrollOrResize, true);
                },
        };
}

function showCellMenu(
        e: MouseEvent | null,
        data: VtData,
        r: number,
        c: number,
        toolbar: Toolbar,
        flushCell: () => void,
        onCommit: (shift?: FocusShift) => void,
        setMode: (mode: VtMode) => void,
        sel: SelOps | null,
        settings: VtSettings,
        obsidianCommand: (cmdId: string) => { name: string; run: () => void } | null,
        /** 右键格内文字选区（contextmenu 时捕获的源码域偏移；无则 null） */
        textSel: { a: number; b: number } | null,
        /** 右键格 DOM（片段操作原地重投用） */
        td: HTMLElement | null,
        /** 取色弹窗入口（pickColor 单格降级） */
        onPickColor: ((initial: string, cb: (color: string | null) => void) => void) | null,
        opts?: {
                projectCell?: () => void;
                applyInPlace?: (r: number, c: number, nextSrc: string, caret: number, sel?: { a: number; b: number }) => void;
                useCompactPopover?: boolean;
                anchorRect?: { left: number; top: number; right: number; bottom: number } | null;
                autoOpened?: boolean;
                rangeKey?: string | null;
                onDismiss?: () => void;
        },
) {
        const grid = data.rows;
        const apply = (fn: () => void, shift?: FocusShift) => {
                flushCell();
                fn();
                // 2026-12-18 用户报右键剪切「原处没删掉，闪一下退出编辑状态，然后迅速补回去了」：
                // 改文本的菜单动作只改了数据，右键格仍在编辑态显示着旧内容 → 随后的落盘/失焦收尾
                // 会把这份旧内容再「收」回数据并写回（补回）。提交前把编辑格的显示同步成新内容
                const ae = document.activeElement;
                if (ae && ae.instanceOf(HTMLElement) && ae.tagName === 'TD' && isWysiwyg(ae)) {
                        const rr = parseInt(ae.dataset.vtR ?? '-1', 10);
                        const cc = parseInt(ae.dataset.vtC ?? '-1', 10);
                        const cd2 = grid[rr]?.[cc];
                        if (cd2 && projectSource(ae) !== cd2.t) resyncCellFromSource(ae, cd2.t);
                }
                onCommit(shift);
        };
        /** 片段级源码变换（文字选区目标）：
         *  编辑态优先走原地重投 + queueInputCommit（不触发整表 replaceRange 重建，避免 Android 退出编辑态且丢格式） */
        const applyFragment = (fn: (src: string) => { next: string; caret: number; sel?: { a: number; b: number } } | null) => {
                const cd = grid[r]?.[c];
                if (!cd || !textSel) return;
                if (opts?.applyInPlace && td && td.isConnected && isWysiwyg(td)) {
                        opts.projectCell?.();
                        const res = fn(cd.t ?? '');
                        if (!res || res.next === cd.t) return;
                        cd.t = res.next;
                        opts.applyInPlace(r, c, res.next, res.caret, res.sel);
                        return;
                }
                const res = fn(cd.t ?? '');
                if (!res || res.next === cd.t) return; // 无实际变化：不触发重渲染
                cd.t = res.next;
                if (opts?.applyInPlace && td && td.isConnected) {
                        opts.applyInPlace(r, c, res.next, res.caret, res.sel);
                        return;
                }
                if (td && isWysiwyg(td)) {
                        resyncCellFromSource(td, res.next);
                        if (res.sel) setRangeAtSourceOffsets(td, res.sel.a, res.sel.b);
                        else placeCaretAtSourceOffset(td, Math.min(res.caret, res.next.length));
                        flushCell(); // 幂等投影 + 捕获光标偏移（applyFocusRestore 消费）
                }
                onCommit();
        };
        const focusR = () => ((document.activeElement != null && document.activeElement.instanceOf(HTMLElement))
                ? parseInt(document.activeElement.dataset.vtR ?? '-1', 10) : -1);
        const focusC = () => ((document.activeElement != null && document.activeElement.instanceOf(HTMLElement))
                ? parseInt(document.activeElement.dataset.vtC ?? '-1', 10) : -1);
        const ctx: MenuCtx = { r, c, grid, data, apply, sel, setMode, focusR, focusC, textSel, td, onPickColor, applyFragment };
        if (opts?.useCompactPopover || !e) {
                const anchor = opts?.anchorRect ?? (e
                        ? { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY }
                        : { left: 24, top: 80, right: 24, bottom: 80 });
                showCompactCellMenu(settings, ctx, obsidianCommand, anchor, {
                        autoOpened: opts?.autoOpened,
                        rangeKey: opts?.rangeKey,
                        onDismiss: opts?.onDismiss,
                });
                return;
        }
        buildCellMenu(settings, ctx, obsidianCommand).showAtMouseEvent(e);
}

function isWikiLinkInsideBackticks(text: string, matchIndex: number): boolean {
        const before = text.slice(0, matchIndex);
        const tickCount = (before.match(/`/g) ?? []).length;
        return tickCount % 2 === 1;
}