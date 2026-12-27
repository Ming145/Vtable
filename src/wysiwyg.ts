
/**
 * wysiwyg.ts — 单元格所见即所得编辑（Typora 式块级源码切换）
 *
 * 模型（经用户确认的需求）：
 *  - 单元格源码解析为有序「段」序列：对称包裹语法 = 块；残缺/跨行 → 普通文本
 *  - 编辑态 DOM：td 下按源码顺序排列 span.vt-seg
 *      · 渲染段（md/void）：显示渲染效果，data-src 存源码原文
 *      · 文本段（text）：永远显示源码（textContent，与源码恒等）
 *  - 光标（任何方式移动，含点击/键盘）进入渲染段 → 整段切源码；离开 → 重新渲染
 *  - 残缺块永远按普通文本处理（不强制渲染回去）
 *  - 输入法 composition 期间冻结一切检测与重建
 *  - 渲染段永不直接编辑（光标进入即切源码）→ 源码投影无需从渲染 HTML 反推
 *  - <br> 与 wysiwyg 分立（用户钉死）：所见即所得只管块，<br> 不算块——
 *      它只是两行之间的行分隔线，块配对绝不越过它；本模块不管理换行，
 *      只负责认出 <br> 并放行为真标签（用户永远看不到 <br> 字面，同旧版本）。
 *      换行的一切管理（normalize/序列化/Enter 默认行为）归旧版本管线，原样不动
 *  - mermaid 不归本模块（归旧版本管线）
 *  - 三反引号跨行代码块（fence）已取消支持（2026-10-24 用户指令）：行内代码 `x`
 *      保持支持；``` 围栏源码一律按普通文本显示
 *
 * 关键不变量：
 *  - 源码态段 DOM = 纯 text node（+ 浏览器异常插入的 <br>，投影时还原）
 *  - 渲染态段源码 = data-src（原文，不可能被编辑污染）
 */

import { normalizeCellNewlines, tagColor } from './builder';
import { parseMarkdownTable } from './paste-grid';
import { parseTrustedHtml } from './html';
import { Platform } from 'obsidian';
import { compatExecCommand, compatKeyCode } from './compat';

export interface WysiwygCtx {
        sourcePath: string;
        resolveImage: (linkText: string) => string | null;
        /** 图片缩放柄开关（设置项）：关闭时嵌入图片不挂 L 形拖柄 */
        imgResizeEnabled?: boolean;
        /** 任务10：颜色/字号标签永不显示包裹、禁止手动编辑包裹 */
        noColorFontWrapper?: boolean;
        onTodoToggle?: (idx: number, checked: boolean) => void;
        onOpenLink?: (linkText: string) => void;
        /** 复用 render.ts 的渲染 pass（renderInlineCode/renderMarkdown/renderImages/renderWikiLinks/renderTodos） */
        renderPasses: (el: HTMLElement, ctx: WysiwygCtx) => void;
        /** markdown 表格网格粘贴（render.ts 闭包提供：以 (r0,c0) 为左上角覆盖写入，越界吞掉）。
         *  点击格激活即 wysiwyg 态，paste 走本模块 capture handler —— md 检测必须在此、
         *  经回调回 render 闭包执行网格写入 */
        onMdGridPaste?: (r0: number, c0: number, rows: string[][]) => void;
        /** 问题1：每打一个字符落盘一次。输入/程序化编辑完成后回调（IME 拼字期间不调，
         *  compositionend 补一次）——render.ts 合帧后 flush + commit(true)，切换视图不丢字 */
        onInput?: () => void;
}

export type SegKind = 'text' | 'md' | 'br' | 'void-img' | 'void-entity';

export interface Seg {
        kind: SegKind;
        raw: string;
        start: number; // 源码区间 [start, end)
        end: number;
        /** md 段：渲染文本 → 源码偏移补偿（源码偏移 ≈ start + prefix + 渲染字符偏移） */
        prefix: number;
        suffix: number;
}

/* ================================================================
 * 一、解析器
 * ================================================================ */

/** 允许所见即所得渲染的 HTML 对称标签（inline 格式类；<br>/<img> 走 void 规则） */
const HTML_PAIR_TAGS = new Set([
        'b', 'i', 'u', 's', 'em', 'strong', 'mark', 'sub', 'sup',
        'small', 'big', 'font', 'span', 'kbd', 'del', 'ins', 'cite', 'q', 'abbr',
]);

/** 任务10：颜色/字号/加粗等格式包裹段识别。
 *  问题7：原判定只看段首且只认颜色/字号——加粗、或颜色与其它 HTML（如 <b>）共存时
 *  漏掉，打字立刻切源码。这里改为段内任意位置出现格式标签都不揭示源码；
 *  其它 HTML 仍在渲染态正常显示（交给 renderSegContent 的 HTML 直通）。 */
function isNoWrapSegEl(el: Element | null): boolean {
        if (!(el instanceof HTMLElement) || !el.classList.contains(SEG_CLS)) return false;
        if (el.dataset.kind !== 'md') return false;
        const raw = el.dataset.src ?? '';
        return /<(?:span\b[^>]*style=["'][^"']*\b(?:color|font-size)\s*[:=]|font\b|small\b|big\b|b\b|strong\b|i\b|em\b|u\b|s\b|mark\b)/i.test(raw);
}
/** text 段推进时停下的「潜在块开头」字符 */
const TRIGGER_RE = /[*`~=$[!<&_#]/;
/** 输入这些字符后必须重建段结构 */
const SYNTAX_INPUT_RE = /[`*_~=$[\]!<&#]/;

/** 问题7：从 contentStart 起找同名标签的配对闭合，返回「段全文长度」（= 闭合标签末尾），找不到返回 -1。
 *  只数同名标签的深度：<span>A<span>B</span>C</span> 在内层闭合处深度仍为 1，
 *  继续走到外层闭合才归零。自闭合 `<tag/>` 不计深度。大小写不敏感（HTML 语义）。 */
function matchPairClose(line: string, contentStart: number, tag: string): number {
        const lower = line.toLowerCase();
        const name = tag.toLowerCase();
        let depth = 1;
        let pos = contentStart;
        while (pos < line.length) {
                const lt = lower.indexOf('<', pos);
                if (lt < 0) return -1;
                if (lower.startsWith(`</${name}>`, lt)) {
                        depth -= 1;
                        const closeEnd = lt + name.length + 3;
                        if (depth === 0) return closeEnd;
                        pos = closeEnd;
                        continue;
                }
                // 同名开标签：<name 后必须紧跟空白/'>'/'/'（避免 <spanx>）且非自闭合
                if (lower.startsWith(`<${name}`, lt)) {
                        const nextCh = lower[lt + name.length + 1] ?? '';
                        if (nextCh === '>' ) {
                                depth += 1;
                                pos = lt + name.length + 2;
                                continue;
                        }
                        if (nextCh === '/' ) {
                                // 自闭合 <name/>
                                const gt = lower.indexOf('>', lt);
                                if (gt < 0) return -1;
                                pos = gt + 1;
                                continue;
                        }
                        if (/\s/.test(nextCh)) {
                                const gt = lower.indexOf('>', lt);
                                if (gt < 0) return -1;
                                if (lower[gt - 1] === '/') { pos = gt + 1; continue; } // <name .../>
                                depth += 1;
                                pos = gt + 1;
                                continue;
                        }
                }
                pos = lt + 1;
        }
        return -1;
}

export function parseSegments(src: string): Seg[] {
        const segs: Seg[] = [];
        let pos = 0;
        let textStart = -1;

        const flushText = (upto: number) => {
                if (textStart >= 0 && upto > textStart) {
                        segs.push({ kind: 'text', raw: src.slice(textStart, upto), start: textStart, end: upto, prefix: 0, suffix: 0 });
                }
                textStart = -1;
        };

        while (pos < src.length) {
                const rest = src.slice(pos);
                // 行内语法的作用域边界：下一个 <br> 之前（换行是行分隔——两行的 ` 不配对、
                // ** 不跨行；三反引号围栏已取消段支持，按普通文本走）
                const brM = /<br\s*\/?>/i.exec(rest);
                const lineRest = brM ? rest.slice(0, brM.index) : rest;
                let m: RegExpExecArray | null;

                // 1) 行分隔线：<br> 不算块、不入段系统（与 wysiwyg 分立，用户钉死）——
                // 认出它、放行为真 br 元素，本模块不管理换行；行内语法（` 配对、** 配对
                // 等）绝不跨行（块不能跨行，跨行就不是块）
                if ((m = /^<br\s*\/?>/i.exec(rest))) { pushVoid('br', m[0]); continue; }
                if ((m = /^<img\b[^>]*\/?>/i.exec(lineRest))) { pushVoid('void-img', m[0]); continue; }
                if ((m = /^&nbsp;/i.exec(lineRest))) { pushVoid('void-entity', m[0]); continue; }
                // markdown 图片 / wiki 嵌入（中间的 alt 不作为文本编辑，整块贴边显示源码）
                if ((m = /^!\[([^\]\n]*)\]\(([^)\s]+)\)/.exec(lineRest))) { pushVoid('void-img', m[0]); continue; }
                if ((m = /^!\[\[([^\]\n]+)\]\]/.exec(lineRest))) { pushVoid('void-img', m[0]); continue; }

                // 2.5) 任务12：# 标签块——# 后到空格闭合，空格不入块；所见即所得普通块
                if ((m = /^#([^\s<#][^\s<]*)/.exec(lineRest))) { pushMd(m[0], 1, 0); continue; }

                // 3) 数学（$ 与 $$，同行；与现有渲染管线一致不跨行）
                if ((m = /^\$\$([^$\n]+?)\$\$/.exec(lineRest))) { pushMd(m[0], 2, 2); continue; }
                if ((m = /^\$(?!\s)([^$\n]*?\S)\$/.exec(lineRest))) { pushMd(m[0], 1, 1); continue; }

                // 4) 强调类（同行；优先级从长到短）
                if ((m = /^\*\*\*(?=\S)([^\n]*?\S)\*\*\*/.exec(lineRest))) { pushMd(m[0], 3, 3); continue; }
                if ((m = /^___(?=\S)([^\n]*?\S)___/.exec(lineRest)) && wordOk(pos, m[0].length)) { pushMd(m[0], 3, 3); continue; }
                if ((m = /^\*\*(?=\S)([^\n]*?\S)\*\*/.exec(lineRest))) { pushMd(m[0], 2, 2); continue; }
                if ((m = /^__(?!_)(?=\S)([^\n]*?\S)__(?!\w)/.exec(lineRest)) && wordOk(pos, m[0].length)) { pushMd(m[0], 2, 2); continue; }
                if ((m = /^\*(?=\S)([^\n]*?\S)\*/.exec(lineRest))) { pushMd(m[0], 1, 1); continue; }
                if ((m = /^_(?=\S)([^\n]*?\S)_(?!\w)/.exec(lineRest)) && wordOk(pos, m[0].length)) { pushMd(m[0], 1, 1); continue; }

                // 5) 高亮 / 删除线 / 行内代码
                if ((m = /^==(?=\S)([^\n]*?\S)==/.exec(lineRest))) { pushMd(m[0], 2, 2); continue; }
                if ((m = /^~~(?=\S)([^\n]*?\S)~~/.exec(lineRest))) { pushMd(m[0], 2, 2); continue; }
                if ((m = /^`([^`\n]+)`/.exec(lineRest))) { pushMd(m[0], 1, 1); continue; }

                // 6) 链接 / wiki
                if ((m = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(lineRest))) { pushMd(m[0], 1, 1); continue; }
                if ((m = /^\[\[([^\]\n]+)\]\]/.exec(lineRest))) { pushMd(m[0], 2, 2); continue; }

                // 7) HTML 对称标签（<b>x</b>、<span style="..">x</span> 等，同行；<br>/<img> 已在上面 void 处理）
                if ((m = /^<([a-zA-Z][a-zA-Z0-9]*)((?:\s[^<>]*)?)>/.exec(lineRest)) && HTML_PAIR_TAGS.has(m[1].toLowerCase())) {
                        const tag = m[1];
                        // 问题7：原来取第一个 </tag> 就当闭合——嵌套同名标签
                        // （<span>A<span>B</span>C</span>）会把内层闭合当成外层结束，段被截断：
                        // 外层剩余 </span> 以字面出现在格内、颜色/字号只罩到内层闭合处。
                        // 改为同名开/闭标签的深度扫描，深度归零处才是本段闭合。
                        const rawLen = matchPairClose(lineRest, m[0].length, tag);
                        if (rawLen > 0) {
                                pushMd(lineRest.slice(0, rawLen), m[0].length, tag.length + 3);
                                continue;
                        }
                }

                // 无匹配：当前字符归 text，推进到下一个潜在开头字符
                if (textStart < 0) textStart = pos;
                const restStr = src.slice(pos + 1);
                const nextIdx = restStr.search(TRIGGER_RE);
                pos = nextIdx >= 0 ? pos + 1 + nextIdx : src.length;
        }
        flushText(src.length);
        return segs;

        function wordOk(start: number, len: number): boolean {
                // 下划线系语法的单词边界约束（与 mdInlineToHtml 保持一致，避免误伤 snake_case）
                const before = start > 0 ? src[start - 1] : '';
                const after = src[start + len] ?? '';
                const isW = (ch: string) => /\w/.test(ch);
                return !isW(before) && !isW(after);
        }

        function pushVoid(kind: SegKind, raw: string) {
                flushText(pos);
                segs.push({ kind, raw, start: pos, end: pos + raw.length, prefix: 0, suffix: 0 });
                pos += raw.length;
        }

        function pushMd(raw: string, prefix: number, suffix: number) {
                flushText(pos);
                segs.push({ kind: 'md', raw, start: pos, end: pos + raw.length, prefix, suffix });
                pos += raw.length;
        }
}

/* ================================================================
 * 二、DOM 构建
 * ================================================================ */

const SEG_CLS = 'vt-seg';

export function isWysiwyg(td: HTMLElement): boolean {
        return td.dataset.vtWysiwyg === '1';
}

/** 连续中文输入时，上一串 compositionend 到下一串 compositionstart 之间的保护窗口（ms）。
 *  在此窗口内延迟节流落盘与宿主被动重建，避免在两串拼音切换瞬间打断 Windows TSF/Android IME 会话 */
export const COMP_END_GRACE_MS = 600;
/** 搜狗等外挂候选窗输入法可能在按键阶段不派发 compositionstart/update，仅派发 keydown(Process/229)。
 *  每次收到 IME 键后维持该保护窗口（ms），每按一键刷新，直到 compositionend / 显式非 IME 键 / 停顿超时。 */
export const IME_PENDING_MS = 1200;
/** 连续打字（含中英文）停顿多久后才允许节流落盘触发 editor.replaceRange（ms）。
 *  期间每个字符仍即时通过 projectActiveCellNow 写入内存 grid；失焦 / 切视图 / 隐藏页面仍立即落盘。 */
export const TYPING_IDLE_MS = 800;

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);

/** 判定 keydown 是否为输入法处理中的按键（覆盖搜狗等不派发 compositionstart 的 Windows TSF 场景） */
export function isImeKeyEvent(e: { key?: string; keyCode?: number; isComposing?: boolean }): boolean {
        if (e.isComposing === true) return true;
        if (e.key === 'Process' || e.key === 'Dead') return true;
        return (compatKeyCode(e as KeyboardEvent) || 0) === 229;
}

/** 问题1：该格是否正处于明确的 compositionstart~compositionend 拼字会话中 */
export function isComposingCell(td: HTMLElement): boolean {
        return tdStates.get(td)?.composing === true;
}

/** 该格是否刚收到 Process/229 等 IME 按键、尚未结束或超时（搜狗外挂候选窗兜底信号） */
export function isImeKeyPending(td: HTMLElement, pendingMs = IME_PENDING_MS): boolean {
        const st = tdStates.get(td);
        if (!st || !st.imePending || st.lastImeKeyAt == null) return false;
        if (Date.now() - st.lastImeKeyAt < pendingMs) return true;
        st.imePending = false;
        st.lastImeKeyAt = undefined;
        return false;
}

/** 该格是否正忙于 IME 输入（明确 composition 中，或刚收到 IME 按键 Process/229） */
export function isImeBusyCell(td: HTMLElement): boolean {
        return isComposingCell(td) || isImeKeyPending(td);
}

/** 该格是否处于 IME 拼字中、IME 按键在途中，或刚结束拼字、尚在连续输入保护窗口内 */
export function isInCompositionGrace(td: HTMLElement, graceMs = COMP_END_GRACE_MS): boolean {
        const st = tdStates.get(td);
        if (!st) return false;
        if (st.composing) return true;
        if (isImeKeyPending(td)) return true;
        return st.lastCompEndAt != null && Date.now() - st.lastCompEndAt < graceMs;
}

/** 进入所见即所得编辑：构建段 DOM（默认全渲染态，text 段恒源码） */
export function enterWysiwyg(td: HTMLElement, src: string, ctx: WysiwygCtx): void {
        td.dataset.vtWysiwyg = '1';
        td.textContent = '';
        for (const seg of parseSegments(src)) {
                td.appendChild(buildSegEl(seg, ctx));
        }
        // 末尾锚点：td 末尾是"孤立的真元素"（br 结尾的空行 / 渲染段结尾的块）时，
        // 补一个空文本段作块外的可锚定落位——没有它：
        //  · br 结尾：末尾 br 后无可编辑锚点，光标放不进去（实测：Enter 加空行离焦再进格，空的换行点不到）
        //  · 渲染段结尾：块后无实体节点，caretRangeFromPoint 把点击/进格的落点投影进
        //    块内文本末尾（实测：**课程** 格点击块后空白，光标落 **课程|** 块内而非块外）
        // 空段投影输出空串，零污染
        const lastChild = td.lastChild;
        const lastIsBr = lastChild != null && lastChild.instanceOf(HTMLBRElement);
        const lastIsRenderSeg = lastChild != null && lastChild.instanceOf(HTMLElement)
                && lastChild.classList.contains(SEG_CLS) && lastChild.dataset.view === 'render';
        if (lastIsBr || lastIsRenderSeg) {
                const tail = createSpan();
                tail.className = SEG_CLS;
                tail.dataset.kind = 'text';
                tail.dataset.view = 'src';
                tail.dataset.src = '';
                tail.dataset.s = String(src.length);
                tail.dataset.e = String(src.length);
                tail.dataset.prefix = '0';
                tail.dataset.suffix = '0';
                // 占位字符：空 span 无法承载 caret（Chromium 规范化回前段——"光标进不去空行"
                // 的真根因），占位符给锚点段一个实体文本位；配合 beforeinput 锚点边界拦截
                //（输入/删除走源码域）消除占位符副作用，投影时过滤不进源码域（\u200B 同滤）
                // 两种占位符分场景（2026-10-23 21:45 用户报"空行末尾也有假空格"）：
                //  · 末行以块结尾（前邻=渲染段）→ \u00A0：v4/v5 已验证的形态（守卫摘除链依赖）
                //  · 末尾空行（前邻=br）→ \u200B 零宽：nbsp 在空行上是"光标前的空格"观感
                //    （点击落 nbsp 后缘，光标与行首隔一空格位）；零宽后光标怎么落都贴行首，
                //    行盒仍由字符度量撑起（空行不塌陷、点击着陆位保留），投影层对锚点段
                //    [\u200B\u00A0] 双过滤，源码零影响
                tail.textContent = lastIsBr ? '\u200B' : '\u00A0';
                td.appendChild(tail);
        }
}

/** 本表是否有格子正处于明确的 compositionstart~end 会话中（严格态） */
export function isStrictComposingWithin(root: HTMLElement): boolean {
        for (const td of root.querySelectorAll('td')) {
                if (isComposingCell(td)) return true;
        }
        return false;
}

/** 本表里是否有格子正处于输入法拼字中（含 IME 按键 Process/229 在途、或刚结束拼字仍在连续输入保护窗口内）。
 *  render 入口据此决定：宿主自己重跑处理器时沿用不重建——重建会摘掉正在拼字的格子、打断合成 */
export function isComposingWithin(root: HTMLElement): boolean {
        for (const td of root.querySelectorAll('td')) {
                if (isInCompositionGrace(td)) return true;
                const st = tdStates.get(td);
                if (st && st.compTimer != null) return true;
        }
        return false;
}

/** 本表里是否有格子正处于连续打字活跃期内（含 IME 拼字/按键在途/刚上屏保护窗/最近 800ms 有键入） */
export function isTypingActiveWithin(root: HTMLElement, idleMs = TYPING_IDLE_MS): boolean {
        const now = Date.now();
        for (const td of root.querySelectorAll('td')) {
                if (isInCompositionGrace(td)) return true;
                const st = tdStates.get(td);
                if (!st) continue;
                if (st.compTimer != null) return true;
                if (st.lastTypingAt != null && now - st.lastTypingAt < idleMs) return true;
        }
        return false;
}

/** 计算本表节流落盘还需等待的剩余毫秒数（保证每次打字停顿后及时落盘，不在打字中途劈入 replaceRange） */
export function getDeferDelayMs(root: HTMLElement, minIdleMs: number): number {
        const now = Date.now();
        let wait = minIdleMs;
        for (const td of root.querySelectorAll('td')) {
                const st = tdStates.get(td);
                if (!st) continue;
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

export function exitWysiwyg(td: HTMLElement): void {
        delete td.dataset.vtWysiwyg;
}

function buildSegEl(seg: Seg, ctx: WysiwygCtx): HTMLElement {
        // 行分隔线：真 <br> 元素，不是段——不带 SEG_CLS/任何 dataset，段系统对它不可见
        //（与 wysiwyg 分立，用户钉死：br 永远显示为真换行，永不出现 <br> 字面）
        // data-vt-br 标记"重放的换行 br"：与浏览器运行时自插的占位 br 区分开
        //（Chromium 删空段后会在空段前插占位 br 保光标，投影时按此标记剔除占位）
        if (seg.kind === 'br') {
                const br = createEl('br');
                br.dataset.vtBr = '1';
                return br;
        }
        // 全部用 span。
        // 不用 div —— Chromium 在"块级元素后缘"打字会把字符插进 div 内部（beforeinput 都不触发），
        // 渲染段投影走 data-src → 字符静默丢失；inline span 后缘输入落在 td 直下，数据安全
        const el = createSpan();
        el.className = SEG_CLS;
        el.dataset.kind = seg.kind;
        el.dataset.src = seg.raw;
        el.dataset.s = String(seg.start);
        el.dataset.e = String(seg.end);
        el.dataset.prefix = String(seg.prefix);
        el.dataset.suffix = String(seg.suffix);
        if (seg.kind === 'text') {
                el.dataset.view = 'src'; // 文本段恒源码
                el.textContent = seg.raw;
        } else {
                renderSegContent(el, seg, ctx);
        }
        return el;
}

/** 渲染段内容（复用离焦渲染管线，保证"与离焦后看到的一样"） */

/** wiki 图拖拽调宽（仅 `![[...]]`；HTML/<img> 与 md 图语法不支持尺寸写回，不挂柄）。
 *  柄=右下角主题色半透明磨砂三角；拖动实时改 img 宽度并把数字同步进 data-src
 *  （flush/离焦时随 projectSource 落回源码）；全程 preventDefault——不动光标/选区。
 *  柄挂在渲染段内部：光标贴近块两边切源码态时随段重建自然消失，离开编辑模式重渲染后亦无 */
function attachImgResize(seg: HTMLElement): void {
        const raw = seg.dataset.src ?? '';
        if (!/^!\[\[[^\]\n]+\]\]$/.test(raw)) return; // 仅 wiki 嵌入
        const img = seg.querySelector('img');
        if (!img) return;
        seg.classList.add('vt-img-seg');
        const grip = createDiv();
        grip.className = 'vt-img-resize';
        grip.setAttribute('aria-hidden', 'true');
        // L 形折角（用户 2026-10-07 定稿形状，21:50 调细）：竖臂在上、横臂在左，圆头细线圆拐角；
        // 浅灰（表格边缘同色）走 CSS currentColor，命中区为更大的圆形（见 styles.css）
        const svg = createSvg('svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('aria-hidden', 'true');
        const path = createSvg('path');
        path.setAttribute('d', 'M17 5 L17 17 L5 17');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '2.75');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
        grip.appendChild(svg);
        seg.appendChild(grip);

        grip.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const startX = e.clientX;
                const startW = img.getBoundingClientRect().width;
                const onMove = (ev: PointerEvent) => {
                        const w = Math.max(24, Math.round(startW + (ev.clientX - startX)));
                        img.style.width = `${w}px`;
                        syncImgSrcWidth(seg, w);
                };
                const onUp = () => {
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                        window.removeEventListener('pointercancel', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
        });
}

/** 把新宽度写回段源码：已有 |数字 → 原格式替换；无 | → 追加 " | w"；| 后是 alt（非数字）→ 追加 |w */
function syncImgSrcWidth(seg: HTMLElement, w: number): void {
        const raw = seg.dataset.src ?? '';
        let next: string;
        if (/\|\s*\d+\s*\]\]$/.test(raw)) next = raw.replace(/\|(\s*)\d+(\s*\]\])$/, `|$1${w}$2`);
        else if (/\|[^\]]*\]\]$/.test(raw)) next = raw.replace(/\]\]$/, `|${w}]]`);
        else next = raw.replace(/\]\]$/, ` | ${w}]]`);
        seg.dataset.src = next;
}

function renderSegContent(el: HTMLElement, seg: Seg, ctx: WysiwygCtx): void {
        el.dataset.view = 'render';
        el.dataset.src = seg.raw;
        switch (seg.kind) {
                case 'void-entity':
                        el.textContent = '\u00A0';
                        break;
                case 'void-img':
                        el.replaceChildren(...parseTrustedHtml(seg.raw).childNodes);
                        ctx.renderPasses(el, ctx);
                        if (ctx.imgResizeEnabled !== false) attachImgResize(el);
                        break;
                default: {
                        // 任务12：# 标签块——普通所见即所得块，内容哈希浅色大圆角胶囊
                        if (seg.kind === 'md' && seg.raw.startsWith('#')) {
                                const content = seg.raw.slice(1);
                                const c = tagColor(content);
                                const pill = el.createSpan({ cls: 'vt-tag-pill', text: content });
                                pill.style.backgroundColor = c.bg;
                                pill.style.color = c.fg;
                                break;
                        }
                        // 行内代码段（反引号包裹）不走 HTML 直通：parseTrustedHtml 会把代码内的
                        // <div> 等标签解析成真元素（2026-10-24 10:29 用户实锤"` 包不住 html 代码
                        // 块，会被渲染"）。代码内容是纯字面文本，直接 code>textContent 渲染——
                        // renderPasses 对 code 内文本节点自动跳过（closest('code')）
                        if (seg.kind === 'md' && seg.raw.length >= 2 && seg.raw.startsWith('`') && seg.raw.endsWith('`')) {
                                el.createEl('code', { cls: 'vt-inline-code', text: seg.raw.slice(1, -1) });
                                break;
                        }
                        // md / text：HTML 直通 + 行内渲染 pass（与 populateCell 行为一致）。
                        // 行内段不含 <br>（换行在解析阶段已按行分隔放行为真 br 元素）
                        el.replaceChildren(...parseTrustedHtml(seg.raw).childNodes);
                        ctx.renderPasses(el, ctx);
                }
        }
}

/** 段切源码态（textContent 与源码恒等） */
function setSegSource(el: HTMLElement, raw: string): void {
        el.dataset.view = 'src';
        el.dataset.src = raw;
        el.textContent = raw;
}

/* ================================================================
 * 三、投影（DOM → 源码）
 * ================================================================ */

export function projectSource(td: HTMLElement): string {
        let out = '';
        for (const child of Array.from(td.childNodes)) {
                if (!((child != null && child.instanceOf(HTMLElement))) || !child.classList.contains(SEG_CLS)) {
                        out += looseNodeSource(child); // 防御：浏览器插入的游离节点（含 Enter 产生的 <div>/<br>）
                        continue;
                }
                if (child.dataset.view === 'src') out += srcTextOf(child);
                else out += child.dataset.src ?? child.textContent ?? '';
        }
        return out;
}

/** 光标是否停在末尾锚点边界：最后节点是空锚点段、且光标偏移正好等于它的源码位置 */
function atTailAnchor(td: HTMLElement, off: number): boolean {
        const last = td.lastChild;
        if (!((last != null && last.instanceOf(HTMLElement))) || last.dataset.src !== '' || !last.classList.contains(SEG_CLS)) return false;
        return parseInt(last.dataset.s ?? '-1', 10) === off;
}

/** 游离节点的源码还原：text → 原文；<br> → '<br>'；
 *  块级元素（Enter 默认行为产生的 <div>/<p>）→ 内容 + 前置 '<br>'（换行语义）；
 *  其它 inline 元素 → textContent */
function looseNodeSource(n: Node): string {
        if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? '';
        if ((n != null && n.instanceOf(HTMLBRElement))) return '<br>';
        if ((n != null && n.instanceOf(HTMLElement))) {
                const isBlock = /^(DIV|P|LI|UL|OL|H[1-6])$/i.test(n.tagName);
                const inner = Array.from(n.childNodes).map(looseNodeSource).join('');
                return isBlock ? '<br>' + inner : inner;
        }
        return n.textContent ?? '';
}

/** 源码态段：text node → 原文；<br> → '<br>'；块级元素（Enter 产生）→ '<br>'+内容；其它 → textContent */
function srcTextOf(el: HTMLElement): string {
        // 锚点段（空 data-src）的占位 nbsp 不进源码域；普通段实况原样保留
        const isAnchor = el.dataset.src === '';
        let out = '';
        for (const n of Array.from(el.childNodes)) {
                if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? '';
                else if ((n != null && n.instanceOf(HTMLBRElement))) out += '<br>';
                else if ((n != null && n.instanceOf(HTMLElement)) && /^(DIV|P|LI|UL|OL|H[1-6])$/i.test(n.tagName)) {
                        out += '<br>' + Array.from(n.childNodes).map(looseNodeSource).join('');
                } else out += n.textContent ?? '';
        }
        return isAnchor ? out.replace(/[\u200B\u00A0]/g, '') : out;
}

/* ================================================================
 * 四、光标工具（源码偏移 ↔ DOM 位置）
 * ================================================================ */

function segEls(td: HTMLElement): HTMLElement[] {
        return Array.from(td.children).filter(
                (c): c is HTMLElement => (c != null && c.instanceOf(HTMLElement)) && c.classList.contains(SEG_CLS),
        );
}

interface LocateResult {
        el: HTMLElement | null; // 所在段
        kind: SegKind | null;
        /** 光标相对段的位置：inner（渲染段内文本偏移 innerF）/ 段前缘 / 段后缘 */
        where: 'inner' | 'front' | 'back';
        innerF: number;
}

/** 定位 selection 起点落在哪个段（折叠与非折叠均取 startContainer） */
function locateStart(td: HTMLElement, range: Range): LocateResult {
        const node = range.startContainer;
        const offset = range.startOffset;

        if (node.nodeType === Node.TEXT_NODE) {
                const host = node.parentElement?.closest(`.${SEG_CLS}`);
                if ((host != null && host.instanceOf(HTMLElement)) && td.contains(host)) {
                        const f = textOffsetWithin(host, node, offset);
                        return { el: host, kind: (host.dataset.kind as SegKind) ?? 'text', where: 'inner', innerF: f };
                }
                return { el: null, kind: null, where: 'inner', innerF: 0 };
        }

        if (node === td) {
                const childNodes = Array.from(td.childNodes);
                // offset 处的段 → 前缘；offset-1 处的段 → 后缘。
                // 边界歧义（一段后缘 = 另一段前缘）：渲染段优先 —— 用户站在渲染块边缘时应看到块源码
                const next = (childNodes[offset] != null && childNodes[offset].instanceOf(HTMLElement)) && (childNodes[offset]).classList.contains(SEG_CLS)
                        ? (childNodes[offset]) : null;
                const prev = offset > 0 && (childNodes[offset - 1] != null && childNodes[offset - 1].instanceOf(HTMLElement)) && (childNodes[offset - 1] as HTMLElement).classList.contains(SEG_CLS)
                        ? (childNodes[offset - 1] as HTMLElement) : null;
                const isRenderable = (el: HTMLElement) => el.dataset.view !== 'src' && el.dataset.kind !== 'text';
                if (next && isRenderable(next)) return { el: next, kind: next.dataset.kind as SegKind, where: 'front', innerF: 0 };
                if (prev && isRenderable(prev)) return { el: prev, kind: prev.dataset.kind as SegKind, where: 'back', innerF: 0 };
                if (next) return { el: next, kind: next.dataset.kind as SegKind, where: 'front', innerF: 0 };
                if (prev) return { el: prev, kind: prev.dataset.kind as SegKind, where: 'back', innerF: 0 };
                return { el: null, kind: null, where: 'inner', innerF: 0 };
        }

        // 元素（段本身或段内元素）
        const host = ((node != null && node.instanceOf(HTMLElement)) ? node : node.parentElement)?.closest(`.${SEG_CLS}`);
        if ((host != null && host.instanceOf(HTMLElement)) && td.contains(host)) {
                const elChildren = Array.from(host.childNodes);
                const nextInSeg = elChildren[offset];
                const prevInSeg = offset > 0 ? elChildren[offset - 1] : null;
                // 紧贴 void 渲染元素的边缘
                if (isVoidRenderEl(nextInSeg)) return { el: host, kind: host.dataset.kind as SegKind, where: 'front', innerF: 0 };
                if (isVoidRenderEl(prevInSeg)) return { el: host, kind: host.dataset.kind as SegKind, where: 'back', innerF: 0 };
                if (host.dataset.view === 'src') {
                        const f = srcOffsetWithin(host, node, offset);
                        return { el: host, kind: host.dataset.kind as SegKind, where: 'inner', innerF: f };
                }
                const f = textOffsetWithin(host, node, offset);
                return { el: host, kind: host.dataset.kind as SegKind, where: 'inner', innerF: f };
        }
        return { el: null, kind: null, where: 'inner', innerF: 0 };
}

function isVoidRenderEl(n: Node | undefined): boolean {
        if (!((n != null && n.instanceOf(HTMLElement)))) return false;
        if ((n != null && n.instanceOf(HTMLBRElement))) return true;
        if ((n != null && n.instanceOf(HTMLImageElement))) return true;
        return n.classList.contains(SEG_CLS) && n.dataset.view === 'render' && (n.dataset.kind ?? '').startsWith('void');
}

/** el 内 text node 流偏移（渲染段：渲染文本坐标）。
 *  问题2：target 可以是元素节点——鼠标拖选跨嵌套 span 时，选区端点常落在元素上
 *  （endContainer = 外层 span、offset = 子节点下标）。旧实现对元素端点一律返回
 *  "整段文字长度"，选区终点被算到段尾 → 局部改色变成整段改色。改为：元素端点取
 *  "该位置之前"的文字长度（Range 投影），与文本节点端点同一坐标。 */
function textOffsetWithin(el: HTMLElement, target: Node, offset: number): number {
        if (target.nodeType === Node.TEXT_NODE) {
                let acc = 0;
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                let n: Node | null;
                while ((n = walker.nextNode())) {
                        if (n === target) return acc + offset;
                        acc += n.textContent?.length ?? 0;
                }
                return acc;
        }
        if (target !== el && !el.contains(target)) {
                // 目标在段外（ td 自身等）：按"整段之后"计
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                let acc = 0;
                let n: Node | null;
                while ((n = walker.nextNode())) acc += n.textContent?.length ?? 0;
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
                let n: Node | null;
                while ((n = walker.nextNode())) acc += n.textContent?.length ?? 0;
                return acc;
        }
}

/** 跳过 <...> 标签（属性值引号内的 '>' 不算结束），返回标签之后的位置。
 *  问题7.2：源码偏移映射必须知道标签占多少源码字符，不能按渲染文本 1:1 算。 */
function skipTag(s: string, start: number): number {
        let i = start + 1;
        let quote = '';
        while (i < s.length) {
                const ch = s[i];
                if (quote) {
                        if (ch === quote) quote = '';
                } else if (ch === '"' || ch === "'") {
                        quote = ch;
                } else if (ch === '>') {
                        return i + 1;
                }
                i += 1;
        }
        return s.length;
}

/** 实体 `&nbsp;` 的结束位置（不是实体返回 -1） */
function entityEnd(s: string, start: number): number {
        if (s[start] !== '&') return -1;
        const semi = s.indexOf(';', start);
        if (semi <= start + 1 || semi - start > 12) return -1;
        return semi + 1;
}

/** 渲染文字偏移 → 段内容源码偏移（content 局部，不含段 prefix）。
 *  问题7.2：`<span style="color:#3498db">B3C4<span style="font-size:22px">B251…</span>…`
 *  这类嵌套 HTML 中，渲染文字 1 字在源码内容里可能有十几个标签字符，必须扫描源码：
 *  标签整段计源码、实体计 1 个渲染字、文字 1:1。原实现按文字节点累加（标签算 0），
 *  内层标签之后的偏移全部偏小 → 点字中段光标被放回前文（"闪一下跳到边缘"的根因）。
 *  snapToText（问题2，选区端点专用）：文字数刚到 target 时，端点落在紧随其后的标签【之前】——
 *  `<b>BC</b>` 选到 C 为止，终点在 </b> 之前。默认（光标用）保持旧行为：先越过标签再判断。 */
function renderOffToContentSourceOff(content: string, target: number, snapToText = false): number {
        let render = 0;
        let i = 0;
        while (i < content.length) {
                if (snapToText && render >= target) return i;
                const ch = content[i];
                if (ch === '<') { i = skipTag(content, i); continue; }
                if (ch === '&') {
                        const ee = entityEnd(content, i);
                        if (ee > 0) {
                                if (render >= target) return i;
                                render += 1;
                                i = ee;
                                continue;
                        }
                }
                if (render >= target) return i;
                render += 1;
                i += 1;
        }
        return content.length;
}

/** 段内容源码偏移 → 渲染文字偏移（renderOffToContentSourceOff 的逆）。
 *  源码偏移落在标签/实体内部时，返回该结构之前的渲染位置（光标贴到结构前缘）。 */
function contentSourceOffToRenderOff(content: string, src: number): number {
        let render = 0;
        let i = 0;
        while (i < content.length && i < src) {
                const ch = content[i];
                if (ch === '<') {
                        const next = skipTag(content, i);
                        if (next > src) return render; // 偏移落在标签内部 → 标签前缘
                        i = next;
                        continue;
                }
                if (ch === '&') {
                        const ee = entityEnd(content, i);
                        if (ee > 0) {
                                if (ee > src) return render; // 偏移落在实体内 → 实体前缘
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

/** 渲染段内「渲染文字偏移」→ 段源码内容偏移（含段 prefix 补偿）。 */
function segContentSourceOffset(host: HTMLElement, node: Node, offset: number, snapToText = false): number {
        const raw = host.dataset.src ?? '';
        const prefix = segPrefix(host);
        const suffix = segSuffix(host);
        const content = raw.slice(prefix, Math.max(prefix, raw.length - suffix));
        const target = textOffsetWithin(host, node, offset);
        // 行内代码段：内容里的 < > & 是字面文本，不按标签/实体扫描
        if (raw.startsWith('`')) return prefix + Math.min(target, content.length);
        return prefix + renderOffToContentSourceOff(content, target, snapToText);
}

/** 渲染段内源码偏移 → 渲染 DOM 落点（问题7.2 逆映射）。
 *  local = 段内源码偏移（含 prefix）；返回渲染文字流中的 text node + offset。 */
function renderSegDomPos(el: HTMLElement, local: number): { node: Node; offset: number } | null {
        const raw = el.dataset.src ?? '';
        const prefix = segPrefix(el);
        const content = raw.slice(prefix, Math.max(prefix, raw.length - segSuffix(el)));
        const contentOff = Math.max(0, Math.min(local - prefix, content.length));
        // 行内代码段：内容按字面文本计（不跳标签）
        const renderOff = raw.startsWith('`')
                ? contentOff
                : contentSourceOffToRenderOff(content, contentOff);
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let acc = 0;
        let last: Text | null = null;
        let n: Node | null;
        while ((n = walker.nextNode())) {
                const t = n as Text;
                const len = t.length;
                if (acc + len >= renderOff) return { node: t, offset: Math.max(0, Math.min(renderOff - acc, len)) };
                acc += len;
                last = t;
        }
        return last ? { node: last, offset: last.length } : null;
}

/** 源码态段内 DOM 位置 → 段内源码偏移（<br> 计 4 字符） */
function srcOffsetWithin(el: HTMLElement, target: Node, offset: number): number {
        let acc = 0;
        for (const n of Array.from(el.childNodes)) {
                if (n === target) {
                        if (n.nodeType === Node.TEXT_NODE) return acc + offset;
                        if ((n != null && n.instanceOf(HTMLBRElement))) return acc + (offset > 0 ? 4 : 0);
                        return acc + Math.min(offset, n.textContent?.length ?? 0);
                }
                if (n.nodeType === Node.TEXT_NODE) acc += n.textContent?.length ?? 0;
                else if ((n != null && n.instanceOf(HTMLBRElement))) acc += 4;
                else acc += n.textContent?.length ?? 0;
        }
        return acc;
}

/** 末尾锚点段内（可能仍残留 \u200B / \u00A0 占位符）的源码偏移：
 *  忽略占位符；若 iPadOS/WebKit 输入法直接把中文写入空锚点段，则精确返回光标前的真实字符数。 */
function anchorSourceOffsetWithin(el: HTMLElement, target: Node, offset: number): number {
        const stripPlaceholder = (s: string) => s.replace(/[\u200B\u00A0]/g, '');
        if (target === el) {
                let accSelf = 0;
                const kids = Array.from(el.childNodes);
                for (let i = 0; i < Math.min(offset, kids.length); i++) {
                        const n = kids[i];
                        if (n.nodeType === Node.TEXT_NODE) accSelf += stripPlaceholder(n.textContent ?? '').length;
                        else if (n.instanceOf(HTMLBRElement)) accSelf += 4;
                        else accSelf += stripPlaceholder(looseNodeSource(n)).length;
                }
                return accSelf;
        }
        let acc = 0;
        for (const n of Array.from(el.childNodes)) {
                if (n === target) {
                        if (n.nodeType === Node.TEXT_NODE) {
                                return acc + stripPlaceholder((n.textContent ?? '').slice(0, offset)).length;
                        }
                        if (n.instanceOf(HTMLBRElement)) return acc + (offset > 0 ? 4 : 0);
                        const inner = Array.from(n.childNodes).slice(0, offset).map(looseNodeSource).join('');
                        return acc + stripPlaceholder(inner).length;
                }
                if (n.nodeType === Node.TEXT_NODE) acc += stripPlaceholder(n.textContent ?? '').length;
                else if (n.instanceOf(HTMLBRElement)) acc += 4;
                else acc += stripPlaceholder(looseNodeSource(n)).length;
        }
        return acc;
}

/** 修正 iPadOS/WebKit 在 compositionend 时把选区复位到拼字起点（如换行后的行首）的异常光标：
 *  仅当当前与历史光标仍停在 <= startCaret 且提交文本确实完整出现在 startCaret 处时推进到词尾。 */
export function resolveCompositionEndCaret(opts: {
        startCaret: number | undefined;
        currentCaret: number | null;
        lastCaret: number;
        committed: string;
        fullSource: string;
}): number {
        const best = opts.currentCaret ?? opts.lastCaret;
        const { startCaret, committed, fullSource } = opts;
        if (startCaret != null && committed.length > 0 && best <= startCaret
                && fullSource.slice(startCaret, startCaret + committed.length) === committed) {
                return startCaret + committed.length;
        }
        return best;
}

/** td 直下游离位置（childNodes 第 idx 项之前）的源码偏移：段按 data-e 累进、游离 text 按长度累加。
 *  换行 <br> 计 4 字符（源码 '<br>' 的长度——换行的底层储存，光标映射必须计入）。
 *  接管段边缘输入时用——不能走 caretSourceOffset 的段映射（back 会映射到闭标记前，逆序插入） */
function looseOffsetAt(td: HTMLElement, idx: number): number {
        let acc = 0;
        const childNodes = Array.from(td.childNodes);
        for (let i = 0; i < childNodes.length; i++) {
                if (i === idx) break;
                const n = childNodes[i];
                if ((n != null && n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS)) acc = parseInt(n.dataset.e ?? '0', 10);
                else if ((n != null && n.instanceOf(HTMLBRElement))) acc += 4;
                else acc += n.textContent?.length ?? 0;
        }
        return acc;
}

/** 折叠光标 → 源码偏移（非 wysiwyg / 不在 td 内返回 null） */
export function caretSourceOffset(td: HTMLElement): number | null {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return null;
        const range = sel.getRangeAt(0);
        if (!range.collapsed || !td.contains(range.startContainer)) return null;
        // td 直属游离 text node 内部（浏览器在行边界临时插入的文本）：前累计 + 文本内偏移。
        // 不能走下面的游离子分支——那里的 startOffset 是 td 子节点索引，text 内偏移会完全错位
        if (range.startContainer.nodeType === Node.TEXT_NODE && range.startContainer.parentElement === td) {
                const tn = range.startContainer;
                let acc0 = 0;
                for (const n of Array.from(td.childNodes)) {
                        if (n === tn) { acc0 += range.startOffset; break; }
                        if ((n != null && n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS)) acc0 = parseInt(n.dataset.e ?? '0', 10);
                        else if ((n != null && n.instanceOf(HTMLBRElement))) acc0 += 4;
                        else acc0 += n.textContent?.length ?? 0;
                }
                return acc0;
        }
        const loc = locateStart(td, range);
        if (!loc.el) {
                // 光标在 td 直下游离位置：按相邻段精确算源码偏移
                //（不能粗略返回 totalLen——游离点可能在任意两段之间，粗值会把光标"吸"到格尾）
                const childNodes = Array.from(td.childNodes);
                const idx = range.startOffset;
                let acc = 0;
                for (let i = 0; i < childNodes.length; i++) {
                        const n = childNodes[i];
                        if (i === idx) break; // 光标在本节点之前 → acc 即偏移
                        if ((n != null && n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS)) acc = parseInt(n.dataset.e ?? '0', 10);
                        else if ((n != null && n.instanceOf(HTMLBRElement))) acc += 4; // 换行 <br> = 源码 4 字符
                        else acc += n.textContent?.length ?? 0; // 段间游离 text（浏览器临时插入物）
                }
                return acc;
        }
        const s = parseInt(loc.el.dataset.s ?? '0', 10);
        if (loc.el.dataset.view === 'src') {
                // src 态段：DOM 即最新源码（用户可能已改动，data-e 是上次重建的旧边界），
                // 偏移按 DOM 现算【不做 e-s clamp】——否则新输入被旧边界截断（光标错一位连环跳）
                // 末尾锚点段（空占位段）读数恒为段起点 s：nbsp 前缘/后缘的 caret 都代表"源码末尾"，
                // 锚点边界拦截（输入/删除走源码域）依赖这个稳定读数
                if (loc.el.dataset.src === '' && loc.el.classList.contains(SEG_CLS)) {
                        // 锚点仍为空（仅有占位符）→ 恒返段起点 s，保持锚点边界拦截稳定；
                        // 若输入法（如 iPadOS WebKit）把正文直接写进了空锚点段 → 按剥离占位符后的真实偏移计算，
                        // 防止 rebuild 后光标飞到该行最开头
                        const real = srcTextOf(loc.el);
                        if (!real) return s;
                        if (loc.where === 'front') return s;
                        if (loc.where === 'back') return s + (range.startContainer === td ? real.length : loc.innerF);
                        return s + anchorSourceOffsetWithin(loc.el, range.startContainer, range.startOffset);
                }
                if (loc.where === 'front') return s;
                if (loc.where === 'back') return s + (range.startContainer === td ? srcTextOf(loc.el).length : loc.innerF);
                return s + loc.innerF;
        }
        // 渲染段：prefix 补偿映射。
        // back（贴渲染段后缘游离位）：源码偏移 = looseOffsetAt（段后可能有换行 <br>/游离 text，
        // 统一按 td 直属节点累加——与打字接管的插入算法同一定义，杜绝"两套算法两个答案"）
        const raw = loc.el.dataset.src ?? '';
        if (loc.where === 'back') {
                const idx = Array.from(td.childNodes).indexOf(loc.el) + 1;
                return looseOffsetAt(td, idx);
        }
        if (loc.where === 'front') return s + segPrefix(loc.el);
        const prefix = segPrefix(loc.el);
        const contentLen = Math.max(0, raw.length - prefix - segSuffix(loc.el));
        // 问题7.2：段源码含 HTML 标签（颜色/字号/加粗嵌套）时，渲染文字偏移 ≠ 源码偏移。
        // 直接 prefix+渲染偏移 会算出偏小的位置，重建后光标被放回错误处
        //（"点击块内先到正确位置、随后跳到段边缘"的根因之一）。按文本节点序列映射回源码。
        // 行内代码段例外：反引号内是字面文本，< 不是标签（segContentSourceOffset 内部已分流）
        if (raw.includes('<') && loc.where === 'inner') {
                return s + segContentSourceOffset(loc.el, range.startContainer, range.startOffset);
        }
        return s + prefix + Math.min(loc.innerF, contentLen);
}

/** 段的标记补偿（渲染文本↔源码偏移）：dataset 存解析器精确值 */
function segPrefix(el: HTMLElement): number { return parseInt(el.dataset.prefix ?? '0', 10) || 0; }
function segSuffix(el: HTMLElement): number { return parseInt(el.dataset.suffix ?? '0', 10) || 0; }

function totalLen(td: HTMLElement): number {
        const segs = segEls(td);
        return segs.length ? parseInt(segs[segs.length - 1].dataset.e ?? '0', 10) : 0;
}

/** 非折叠选区 → 源码区间 [a, b)（浮窗局部格式 / 复制剪切用）。
 *  问题2：两端都"贴文字"——端点紧跟在文字后面时不越过紧随的标签（见 renderOffToContentSourceOff），
 *  否则 `<b>BC</b>` 选 BC 的终点落到 </b> 之后，局部改色时分段位置就不对了 */
export function selectionSourceRange(td: HTMLElement): { a: number; b: number } | null {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return null;
        const range = sel.getRangeAt(0);
        if (range.collapsed || !td.contains(range.startContainer) || !td.contains(range.endContainer)) return null;
        const a = rangeOffset(td, range.startContainer, range.startOffset, true);
        const b = rangeOffset(td, range.endContainer, range.endOffset, true);
        if (a == null || b == null) return null;
        return { a: Math.min(a, b), b: Math.max(a, b) };
}

function rangeOffset(td: HTMLElement, node: Node, offset: number, snapToText = false): number | null {
        const tmp = document.createRange();
        try { tmp.selectNodeContents(td); } catch { return null; }
        try {
                tmp.setEnd(node, offset);
                tmp.collapse(false);
        } catch { return null; }
        // 用投影法：把 td 内容按「源码」投影到临时容器再量长度——开销大；
        // 改用段级累加：定位 node 所在段 + 段内偏移 + data-s
        const host = (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node != null && node.instanceOf(HTMLElement)) ? node : node.parentElement)?.closest(`.${SEG_CLS}`);
        if ((host != null && host.instanceOf(HTMLElement)) && td.contains(host)) {
                const s = parseInt(host.dataset.s ?? '0', 10);
                if (host.dataset.view === 'src') return s + srcOffsetWithin(host, node, offset);
                if (host.dataset.kind === 'md' && (host.dataset.src ?? '').includes('<')) {
                        return s + segContentSourceOffset(host, node, offset, snapToText);
                }
                const f = textOffsetWithin(host, node, offset);
                const raw = host.dataset.src ?? '';
                const prefix = segPrefix(host);
                const contentLen = Math.max(0, raw.length - prefix - segSuffix(host));
                return s + prefix + Math.min(f, contentLen);
        }
        // td 直属游离 text node（如空格子刚输入纯中文且暂未包裹 .vt-seg）：按前序节点累加 + 文本内偏移
        if (node.nodeType === Node.TEXT_NODE && node.parentElement === td) {
                const idx = Array.from(td.childNodes).indexOf(node as ChildNode);
                if (idx >= 0) return looseOffsetAt(td, idx) + offset;
        }
        // 选区端点落在格直下换行 br 上（2026-10-24 用户真机实锤，pw scen-cb S2）：跨行拖选
        // 时 Chromium 常把边界设为 br 元素本身——此前直接 return null → selectionSourceRange
        // 失败 → Ctrl+B 不加粗（仅拦截）。br 在投影中占 4 字符，边界由下一分段的 s 反推
        if ((node != null && node.instanceOf(HTMLBRElement)) && node.parentElement === td) {
                const childNodes = Array.from(td.childNodes);
                const idx = childNodes.indexOf(node);
                let nextSeg: HTMLElement | null = null;
                for (let i = idx + 1; i < childNodes.length; i++) {
                        const n = childNodes[i];
                        if ((n != null && n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS)) { nextSeg = n; break; }
                }
                if (offset >= 1) return nextSeg ? parseInt(nextSeg.dataset.s ?? '0', 10) : totalLen(td);
                return nextSeg ? Math.max(0, parseInt(nextSeg.dataset.s ?? '0', 10) - 4) : Math.max(0, totalLen(td) - 4);
        }
        if (node === td) {
                const childNodes = Array.from(td.childNodes);
                const next = childNodes[offset];
                if ((next != null && next.instanceOf(HTMLElement)) && next.classList.contains(SEG_CLS)) return parseInt(next.dataset.s ?? '0', 10);
                const prev = offset > 0 ? childNodes[offset - 1] : null;
                if ((prev != null && prev.instanceOf(HTMLElement)) && prev.classList.contains(SEG_CLS)) return parseInt(prev.dataset.e ?? '0', 10);
                return offset <= 0 ? 0 : totalLen(td);
        }
        return null;
}

/** 源码偏移 → 折叠光标 */
/** 末行以块结尾的结构判定：td 末尾是空锚点段（空 data-src 文本段）且其前邻是渲染段
 *  （块）→ 返回 [锚点, 块]。结构判定（兄弟节点链），不读光标前后文本——锚点占位 nbsp
 *  在锚点段【内部】，块是锚点的 previousSibling，永远不被空格遮挡（用户坑3）。
 *  末尾 <br>（空行）的锚点不算：空行的 nbsp 是该行唯一可落光标位，永不摘。
 *  中间行以块结尾时其块后根本没有锚点段（锚点只在 td 末尾构造）→ 结构上不可能误伤（用户坑1） */
function tailAnchorAfterRender(td: HTMLElement): { anchor: HTMLElement; block: HTMLElement } | null {
        const last = td.lastChild;
        if (!((last != null && last.instanceOf(HTMLElement))) || !last.classList.contains(SEG_CLS) || last.dataset.src !== '') return null;
        const prev = last.previousSibling;
        if (!((prev != null && prev.instanceOf(HTMLElement))) || !prev.classList.contains(SEG_CLS)
                || prev.dataset.view !== 'render' || prev.dataset.kind === 'text') return null;
        return { anchor: last, block: prev };
}

/** 行尾块假空格吞噬·第一防线（程序性落位）：光标落在"以块结尾"的末行行尾（源码末尾）
 *  → 摘掉锚点占位 nbsp（等效按一次 Backspace，用户令 2026-10-23，明示不查根因）。
 *  假空格=末尾锚点段的 nbsp 占位：投影过滤、永不入源码，但视觉可见。
 *  走真实 Backspace 链路无效——重建时锚点原样复活 nbsp → 不派事件直接摘除（投影本就
 *  过滤它，源码零变化；空锚点 span 留在 DOM 无副作用，下次重建按需再生）。
 *  光标照常停块后缘（渲染段 setStartAfter 的 td 游离位——该位打字/Enter/删除均走
 *  10-08/09 接管路径，安全）。 */
function swallowFakeSpaceAtBlockEnd(td: HTMLElement, off: number): void {
        const t = tailAnchorAfterRender(td);
        if (!t || parseInt(t.anchor.dataset.s ?? '-1', 10) !== off) return; // 只在落位=源码末尾时摘
        t.anchor.textContent = '';
}

/** 行尾块假空格吞噬·第二防线（原生落位，2026-10-23 用户坑2：删后再点会复活）：
 *  任何重建都会按需重建锚点 nbsp，之后【原生】落位（点击块后空白/End 键）把光标放进
 *  nbsp（=光标到假空格之后），不经过 placeCaretAtSourceOffset → 第一防线够不着。
 *  光标宿主确为锚点内纯 nbsp 文本时：摘空格 + 光标归位块后缘（与进格落位同一位）。
 *  锚点内有 IME 组字等非纯 nbsp 内容时不动（组字路径自有处理）。 */
function normalizeTailAnchorCaret(td: HTMLElement): boolean {
        const t = tailAnchorAfterRender(td);
        if (!t || t.anchor.textContent !== '\u00A0') return false;
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return false;
        const r = sel.getRangeAt(0);
        if (r.startContainer.nodeType !== Node.TEXT_NODE || r.startContainer.parentElement !== t.anchor) return false;
        t.anchor.textContent = '';
        placeCaretAtSourceOffset(td, parseInt(t.anchor.dataset.s ?? '-1', 10));
        return true;
}

export function placeCaretAtSourceOffset(td: HTMLElement, off: number): void {
        const segs = segEls(td);
        const sel = window.getSelection();
        if (!sel) return;
        // 已脱离文档的格不碰文档选区：游离 td 上的延迟任务（排队的重建等）若在这里 removeAllRanges，
        // 会把焦点已经落好的新格的光标清空（下一字敲到格首）。还没挂载的表同理——不抢别处的选区
        if (!td.isConnected) return;
        swallowFakeSpaceAtBlockEnd(td, off); // 行尾块假空格吞噬（用户令 2026-10-23）
        const range = document.createRange();

        if (!segs.length) {
                range.selectNodeContents(td);
                range.collapse(false);
                sel.removeAllRanges();
                sel.addRange(range);
                return;
        }

        // 换行 <br> 边界预扫描：br 不是段（段循环看不到它），off 落在 br 边缘/区间内、
        // 或落在首个段之前的空隙时，直接按 td 直属节点放置——
        // Enter 插入换行后光标落新行首（br 后缘）；行尾光标落 br 前缘（=上一节点后缘）
        {
                const nodes = Array.from(td.childNodes);
                let acc = 0;
                for (const n of nodes) {
                        if ((n != null && n.instanceOf(HTMLBRElement))) {
                                const brS = acc;
                                const brE = acc + 4;
                                if (off <= brE) {
                                        try {
                                                if (off <= brS) { range.setStartBefore(n); }
                                                else { range.setStartAfter(n); } // br 区间内/后缘 → 行首语义
                                                range.collapse(true);
                                                sel.removeAllRanges();
                                                sel.addRange(range);
                                                return;
                                        } catch { /* fallthrough */ }
                                }
                                acc = brE;
                                continue;
                        }
                        if ((n != null && n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS)) {
                                const e2 = parseInt(n.dataset.e ?? '0', 10);
                                const s2 = parseInt(n.dataset.s ?? '0', 10);
                                if (off < s2 && off <= acc) {
                                        // off 落在段前空隙（前一 br 后缘已由上面处理；此处兜底）
                                        try {
                                                range.setStart(n);
                                                range.collapse(true);
                                                sel.removeAllRanges();
                                                sel.addRange(range);
                                                return;
                                        } catch { /* fallthrough */ }
                                }
                                if (off > acc && off < e2) break; // 段内部 → 交给段循环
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
                                } catch { /* fallthrough */ }
                        }
                        acc += len;
                }
        }

        for (const el of segs) {
                const s = parseInt(el.dataset.s ?? '0', 10);
                const e = parseInt(el.dataset.e ?? '0', 10);
                if (off < s || (off === s && false)) continue;
                if (off <= e || el === segs[segs.length - 1]) {
                        const local = Math.max(0, Math.min(off - s, e - s));
                        if (el.dataset.view === 'src') {
                                const pos = srcDomPos(el, local);
                                if (pos) {
                                        try {
                                                range.setStart(pos.node, pos.offset);
                                                range.collapse(true);
                                                sel.removeAllRanges();
                                                sel.addRange(range);
                                                return;
                                        } catch { /* fallthrough */ }
                                }
                        }
                        // 渲染段 / void：落在段边界（off==s → 段前；否则段后）
                        try {
                                // 问题7.2：无包裹格式段（颜色/字号/加粗）永远保持渲染态，光标必须
                                // 落进段内文字里——不能铆到段前后缘，否则"点中间 → 闪一下跳边缘"。
                                // 用源码偏移逆映射到渲染文字流里的 text node。
                                if (local > 0 && local < e - s && (el.dataset.src ?? '').includes('<')) {
                                        const pos = renderSegDomPos(el, local);
                                        if (pos) {
                                                range.setStart(pos.node, pos.offset);
                                                range.collapse(true);
                                                sel.removeAllRanges();
                                                sel.addRange(range);
                                                return;
                                        }
                                }
                                if (local <= 0) { range.setStartBefore(el); }
                                else { range.setStartAfter(el); }
                                range.collapse(true);
                                sel.removeAllRanges();
                                sel.addRange(range);
                                return;
                        } catch { /* fallthrough */ }
                }
        }
        range.selectNodeContents(td);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
}

/** 源码态段内偏移 → (text node, offset) */
function srcDomPos(el: HTMLElement, local: number): { node: Node; offset: number } | null {
        let acc = 0;
        for (const n of Array.from(el.childNodes)) {
                const len = n.nodeType === Node.TEXT_NODE ? (n.textContent?.length ?? 0) : (n != null && n.instanceOf(HTMLBRElement)) ? 4 : (n.textContent?.length ?? 0);
                if (acc + len >= local) {
                        if (n.nodeType === Node.TEXT_NODE) return { node: n, offset: local - acc };
                        return { node: n, offset: 0 };
                }
                acc += len;
        }
        const last = el.lastChild;
        return last ? { node: last, offset: last.textContent?.length ?? 0 } : null;
}

/** 源码偏移 → 非折叠选区（选区恢复用） */
export function setRangeAtSourceOffsets(td: HTMLElement, a: number, b: number): void {
        if (!td.isConnected) return; // 同 placeCaretAtSourceOffset：游离格不碰文档选区
        placeCaretAtSourceOffset(td, a);
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const anchor = sel.getRangeAt(0).cloneRange();
        // focus 端：重新定位到 b
        const segs = segEls(td);
        void segs;
        const focusRange = document.createRange();
        // 简化：用 placeCaret 逻辑定位 b —— 复用内部函数
        placeCaretInto(focusRange, td, b);
        try {
                const r = document.createRange();
                r.setStart(anchor.startContainer, anchor.startOffset);
                const fr = document.createRange();
                placeCaretInto(fr, td, b);
                r.setEnd(fr.startContainer, fr.startOffset);
                sel.removeAllRanges();
                sel.addRange(r);
        } catch { /* 保持折叠 */ }
}

function placeCaretInto(range: Range, td: HTMLElement, off: number): void {
        const segs = segEls(td);
        if (!segs.length) { range.selectNodeContents(td); range.collapse(false); return; }
        for (const el of segs) {
                const s = parseInt(el.dataset.s ?? '0', 10);
                const e = parseInt(el.dataset.e ?? '0', 10);
                if (off <= e || el === segs[segs.length - 1]) {
                        const local = Math.max(0, Math.min(off - s, e - s));
                        if (el.dataset.view === 'src') {
                                const pos = srcDomPos(el, local);
                                if (pos) { range.setStart(pos.node, pos.offset); range.collapse(true); return; }
                        }
                        // 问题7.2：渲染段内部偏移 → 逆映射进渲染文字（与 placeCaretAtSourceOffset 同规则）
                        if (el.dataset.view === 'render' && local > 0 && local < e - s && (el.dataset.src ?? '').includes('<')) {
                                const pos = renderSegDomPos(el, local);
                                if (pos) { range.setStart(pos.node, pos.offset); range.collapse(true); return; }
                        }
                        if (local <= 0) range.setStartBefore(el);
                        else range.setStartAfter(el);
                        range.collapse(true);
                        return;
                }
        }
        range.selectNodeContents(td);
        range.collapse(false);
}

/* ================================================================
 * 五、事件与状态机
 * ================================================================ */

interface TdState {
        ctx: WysiwygCtx;
        composing: boolean;
        suppress: boolean; // 程序化放置光标时抑制 selectionchange 自触发
        editing: boolean;  // 重入保护：rebuild/programEdit 同步流程中防连锁事件再入
        lastSrcSeg: HTMLElement | null; // 上次光标所在的源码态段（离开时渲染）
        lastCaret: number; // 最近一次已知光标源码偏移
        undoStack: { src: string; caret: number }[]; // Ctrl+Alt+Z 撤销快照（rebuild 改前源码+光标）
        undoing?: boolean; // undo 恢复自身的 rebuild 不压栈（防污染栈序变相 redo）
        /** 双删外层代码包裹（2026-10-24 TA 例证+13:16 重述）：源码形态=【` + 文字块】且
         *  后无 `（`紧贴块开头）——此形态删 ` 后块恢复渲染，真机光标前进 x+1（x=块单侧
         *  包裹字符数：$=1、**=2、<b>=3；· 同算；图片不触发）。与"先删尾"序列无关
         *  （删尾只是形成该形态的常见手段）。unwrapShift=左移量 x+1（删 ` 的 keydown 定格） */
        unwrapShift?: number;
        /** 上次光标监测结果：抢救误插字符时用它判定"用户本意插入点"
         *  （贴渲染段后缘打字 → 字符应在块外 e；不能按误插位置 innerF 算） */
        lastLoc: { el: HTMLElement; where: 'inner' | 'front' | 'back'; innerF: number } | null;
        /** composing 超时兜底定时器（安卓 IME compositionend 丢失自愈） */
        compTimer?: ReturnType<typeof setTimeout> | null;
        /** 最近一次 compositionend 的时刻（连续打字保护窗口判定用） */
        lastCompEndAt?: number;
        /** 最近一次收到 Process/229 等 IME 按键（搜狗等不派发 compositionstart 的输入法兜底） */
        imePending?: boolean;
        lastImeKeyAt?: number;
        /** 最近一次在本格内键入/输入事件的时刻（连续打字期间推迟 replaceRange 落盘） */
        lastTypingAt?: number;
        /** 本轮 compositionstart 时刻的光标源码偏移（iPadOS/WebKit compositionend 复位行首兜底） */
        compStartCaret?: number;
        /** 本格是否已有 scheduleRebuild 定时器排队（由模块级改为按格独立，避免多格互吞重建） */
        rebuildQueued?: boolean;
        /** 已有待执行但因 IME 活跃而被延后的重建定时器 */
        deferredRebuildTimer?: ReturnType<typeof setTimeout> | null;
        /** scheduleRebuild 排队时的光标快照：浏览器会在事件与定时器之间重置选区
         *  （实测 compEnd 后选区被重置回上次位置），执行时的"实时光标"不可信 */
        queuedCaret: number;
        /** 删除前快照：keydown Backspace/Delete 时记录"光标所在行是否有字"。
         *  beforeinput 派发时 DOM 已是删后状态（Chromium 实测），“删前行有字”只能在这里拿 */
        delHasText?: boolean;
        /** 删除前快照：光标行只有空白字符（空格等）但并非真空行——空格删光同属"删光一行内容"，
         *  内核同样补尾占位 <br> 出假行；但 segHasText 把空白行判"无字"，不补这个状态就不置折叠位 */
        delHadBlankOnly?: boolean;
        /** 贴邻揭示过、等待走远恢复的段（2026-11-08 hug 走远恢复机制）：
         *  光标不再贴邻时 expireHugged 触发 rebuild 把它们渲染回去（图片 L 拖柄
         *  只挂渲染态段——滞留源码态 = 拖柄消失的根因） */
        hugged: Set<HTMLElement>;
}

const tdStates = new WeakMap<HTMLElement, TdState>();
let selectionHookInstalled = false;

/** 当前焦点所在的活动格（命令入口用）：activeElement 是 vtable 编辑态 td 才返回 */
export function activeWysiwygTd(): HTMLElement | null {
        const ae = document.activeElement;
        if (!((ae != null && ae.instanceOf(HTMLElement)))) return null;
        if (ae.tagName !== 'TD' || !isWysiwyg(ae)) return null;
        return ae;
}

/** 格内撤销（2026-11-05 用户令：撤销的自动快捷键去掉，改为用户可自由配置快捷键的
 *  命令——默认不占键，Obsidian 设置 → 快捷键里自行绑定；2026-11-06 用户令：加粗命令
 *  删除，加粗走浮窗/右键菜单按钮）：
 *  弹撤销栈顶快照整体恢复（栈=rebuild 前的 (源码, 光标)，每键一步）
 *  返回 false = 焦点不在活动格/选区跨出本格/无状态 → 调用方弹 Notice */
export function execCellCommand(td: HTMLElement): boolean {
        if (!isWysiwyg(td)) return false;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return false;
        const range = sel.getRangeAt(0);
        const startEl = range.startContainer.nodeType === Node.TEXT_NODE
                ? range.startContainer.parentElement
                : ((range.startContainer != null && range.startContainer.instanceOf(Element)) ? range.startContainer : null);
        if (!startEl) return false;
        if (!td.contains(range.startContainer) || !td.contains(range.endContainer)) return false; // 选区跨出本格 → 不动
        const st = tdStates.get(td);
        if (!st || st.editing) return false;
        // 栈空：先看有没有落盘重建前转存来的撤销栈（2026-12-16「撤销命令无效」），仍空则静默返回
        //（不放行宿主撤销——格子内语义独立，防误撤编辑器文档）
        const snap = st.undoStack.pop() ?? adoptStashedUndo(td, st);
        if (!snap) return true;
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

/** 源码指纹（不追求强哈希，只用于「是不是同一张表」的认领核对） */
export function hashSource(s: string): string {
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) {
                h ^= s.charCodeAt(i);
                h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(36);
}

/** 落盘重建前的撤销栈转存（2026-12-16 用户报「撤销命令无效」）：逐字落盘会让编辑器给本表换新容器，
 *  挂在 td 状态上的撤销栈随之丢失——打字停顿一下（落盘）后再撤销就没有任何反应。
 *  提交前由 render.ts 调用：按「写回后的源码指纹 + 行列」转存，新格执行撤销时认领接回（见 adoptStashedUndo） */
let stashedUndo: { key: string; r: number; c: number; stack: { src: string; caret: number }[]; at: number } | null = null;

export function stashUndoForRebuild(td: HTMLElement, key: string, r: number, c: number): void {
        const st = tdStates.get(td);
        if (!st || !st.undoStack.length) return;
        stashedUndo = { key, r, c, stack: st.undoStack.slice(), at: Date.now() };
}

/** 撤销执行时认领转存的撤销栈（此刻 td 已挂到表上，可按表源码指纹核对身份）；
 *  认领后并入本格的撤销栈，返回原栈顶快照；对不上（别的表/别的格/已过期）→ 不认，返回 undefined */
function adoptStashedUndo(td: HTMLElement, st: TdState): { src: string; caret: number } | undefined {
        const s = stashedUndo;
        if (!s) return undefined;
        if (Date.now() - s.at > 300000) { stashedUndo = null; return undefined; }
        if (td.dataset.vtR !== String(s.r) || td.dataset.vtC !== String(s.c)) return undefined;
        if (td.closest('table')?.dataset.vtSrcKey !== s.key) return undefined;
        st.undoStack.push(...s.stack);
        stashedUndo = null;
        return st.undoStack.pop();
}

/** 问题1：每打一个字符落盘一次。输入/程序化编辑完成后通知宿主（render.ts 合帧落盘）。
 *  IME 拼字期间不通知（commit 会重写 DOM、摧毁拼字会话），compositionend 后的 rebuild 补一次。 */
function notifyInput(td: HTMLElement, st: TdState): void {
        if (st.composing) return;
        if (!isWysiwyg(td)) return;
        st.ctx.onInput?.();
}

/** td 创建时绑定（幂等）；事件在 vtWysiwyg=1 时才生效 */
export function attachWysiwyg(td: HTMLElement, ctx: WysiwygCtx): void {
        if (tdStates.has(td)) return;
        const st: TdState = { ctx, composing: false, suppress: false, editing: false, lastSrcSeg: null, lastCaret: 0, lastLoc: null, undoStack: [], queuedCaret: 0, hugged: new Set() };
        tdStates.set(td, st);

        // 捕获阶段追踪 IME 按键（Process/229）与连续打字活跃时刻：
        // 搜狗等外挂候选窗输入法可能在打字途中不派发 compositionstart/update，但每次击键都会派发
        // keydown(Process/229)。放在 capture 层可先于 st.editing/preventDefault/stopPropagation 记录信号。
        td.addEventListener('keydown', (e) => {
                if (!isWysiwyg(td)) return;
                const now = Date.now();
                const imeEvt = isImeKeyEvent(e);
                if (imeEvt) {
                        st.imePending = true;
                        st.lastImeKeyAt = now;
                        st.lastTypingAt = now;
                        return;
                }
                if (MODIFIER_KEYS.has(e.key)) return;
                st.imePending = false;
                st.lastImeKeyAt = undefined;
                if ((e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)
                        || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter') {
                        st.lastTypingAt = now;
                }
        }, true);

        const armCompTimer = () => {
                if (st.compTimer) window.clearTimeout(st.compTimer);
                st.compTimer = window.setTimeout(() => { st.composing = false; st.compTimer = null; }, 3000);
        };

        td.addEventListener('compositionstart', () => {
                st.composing = true;
                st.lastTypingAt = Date.now();
                st.compStartCaret = caretSourceOffset(td) ?? st.lastCaret;
                // 兜底：部分安卓 IME 中断时不派发 compositionend（拼字会话已死但标志卡 true），
                // 长时间无 composition 更新即静默复位（不重建，等下一次输入自然触发）
                armCompTimer();
        });
        td.addEventListener('compositionupdate', () => {
                st.composing = true;
                st.lastTypingAt = Date.now();
                armCompTimer();
        });
        td.addEventListener('compositionend', (e) => {
                const now = Date.now();
                const compStartCaret = st.compStartCaret;
                st.compStartCaret = undefined;
                st.composing = false;
                st.imePending = false;
                st.lastImeKeyAt = undefined;
                st.lastCompEndAt = now;
                st.lastTypingAt = now;
                if (st.compTimer) { window.clearTimeout(st.compTimer); st.compTimer = null; }
                const committed = (e).data ?? '';
                // Win 桌面版 Obsidian 智能标点：中文冒号提交后被宿主擅自替换为英文":"，
                // 光标被弄到冒号【前面】（win 100%，移动端无此转换）。内容是宿主的功能不纠正，
                // 只修光标：提交"："后多拍检查，若光标停在某个':'之前则拨回其后。
                // 触发条件是【提交"："】——宿主的替换发生在 compEnd 之后，此刻 DOM 可能还是"："；
                // 若宿主没转换（移动端）→ 光标前一字符是"："不是':' → 自然不拨。
                // 三拍 60/300/800ms：宿主替换时机不可知，多保险；每次拨正前确认 activeElement
                // 仍是 td（用户已点走则不碰）且没有正在进行的 IME 会话或待处理按键
                if (committed === '：') {
                        const fixColonCaret = () => {
                                if (!isWysiwyg(td) || st.composing || isImeKeyPending(td)) return;
                                if (document.activeElement !== td) return;
                                const off = caretSourceOffset(td);
                                if (off == null) return;
                                const src = projectSource(td);
                                // 光标恰好停在某个':'之前（宿主转换把光标丢在冒号前）→ 拨到冒号后
                                if (src[off] === ':') {
                                        placeSuppressed(td, st, off + 1);
                                }
                        };
                        window.setTimeout(fixColonCaret, 60);
                        window.setTimeout(fixColonCaret, 300);
                        window.setTimeout(fixColonCaret, 800);
                }
                // 连续中文输入保护：普通文本提交且段结构未变时，就地更新段偏移而不清空 DOM / 重置选区
                // （防止 Windows TSF 搜狗/微软拼音在下一串拼音刚起头时被 removeAllRanges 打断，丢开头 1-3 个字母）
                const inPlace = trySyncPlainTextInPlace(td, committed);
                const offNow = caretSourceOffset(td);
                const resolvedCaret = resolveCompositionEndCaret({
                        startCaret: compStartCaret,
                        currentCaret: offNow,
                        lastCaret: st.lastCaret,
                        committed,
                        fullSource: projectSource(td),
                });
                st.lastCaret = resolvedCaret;
                if (inPlace) {
                        if (offNow != null && resolvedCaret > offNow) {
                                placeSuppressed(td, st, resolvedCaret);
                        }
                } else {
                        scheduleRebuild(td, st, false); // compEnd 派发过程会重置选区，快照不可信
                }
                // 问题1：拼字结束通知宿主（render.ts 在连续输入保护窗口内只投影进内存、延迟落盘）
                notifyInput(td, st);
        });
        /** composing 卡死自愈：安卓 IME 中断（切键盘/联想面板点击）时 compositionend 不派发，
         *  composing 标志永远为 true → 所有检测永久冻结 → 输入的 **加粗** 永不渲染。
         *  实锤信号：composing=true 且 event.isComposing !== true，却收到了明确的【非拼字类】input，
         *  说明 composition 实际已结束 —— 复位标志并补一次重建 */
        const healStuckComposing = (ie: InputEvent): boolean => {
                if (!st.composing) return false;
                if (ie.isComposing === true) return false;
                const it = ie.inputType ?? '';
                if (!it || /composition/i.test(it)) return false;
                if (!EXPLICIT_NON_COMPOSITION_INPUT_TYPES.has(it)) return false;
                st.composing = false;
                if (st.compTimer) { window.clearTimeout(st.compTimer); st.compTimer = null; }
                scheduleRebuild(td, st);
                return true;
        };

        // 删除前快照：keydown 是唯一早于 DOM 变更的时序点（beforeinput 派发时 Chromium
        // 已执行删除，读不到"删前"状态）——记录光标所在行是否有字，供假行折叠置位判定
        td.addEventListener('keydown', (e) => {
                if (!isWysiwyg(td) || st.editing) return;
                // 焦点恢复空窗：本格已被重渲染摘除、但内核还没把焦点归还 body——按键仍派发到这个
                // 游离 td 上（事件不经 document，render 的 document 级截留网看不到），不拦就凭空丢失
                if (!td.isConnected && detachedKeySink.push(e)) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                }
                // 撤销快照（2026-10-24 Ctrl+Alt+Z）：keydown 是一切编辑的"改前"时点，每键压一次
                // ——rebuild 会把连打合帧（三键一次 rebuild，压到终态）、programEdit 路径不经
                // rebuild，两者都不能当压栈点；keydown 天然逐键。undo 自身键被捕获层拦截到不了
                // 这里；undo 自身恢复（undoing 置位）跳过；无变化去重；上限 50
                if (!st.undoing && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter')) {
                        const srcU = projectSource(td);
                        const top = st.undoStack[st.undoStack.length - 1];
                        if (!top || top.src !== srcU) {
                                st.undoStack.push({ src: srcU, caret: st.lastCaret });
                                if (st.undoStack.length > 50) st.undoStack.shift();
                        }
                }
                // 撤销快捷键已改命令（2026-11-05 用户令）：不再自动占键，
                // 用户在 Obsidian 设置 → 快捷键里给 vt-undo 自绑——见 execCellCommand
                if (e.key === 'Backspace' || e.key === 'Delete') {
                        const off = caretSourceOffset(td) ?? st.lastCaret;
                        const srcK = projectSource(td);
                        st.delHasText = segHasText(srcK, off);
                        // 空格行（行内有空白字符但无正文，真空行不算）：删光空格同样触发内核补尾占位出假行
                        st.delHadBlankOnly = segIsBlankOnly(srcK, off);
                        // 前进 x+1 逆向修复（2026-10-24 TA 13:16 重述）：源码形态=【` + 文字块】
                        // 且后无 `（` 紧贴块开头）——删这个 ` 后块恢复渲染、光标前进 x+1。识别：
                        // 光标贴 ` 后（off=1）+ 源码除开头外无第二个 `（"后无 `"，完整代码 `X`
                        // 有尾不触发——其删头后块未恢复渲染，本无前进）+ 内层是对称包裹文字块
                        // （md：`*_~=$·；HTML 对称标签 x=开标签长度）且非图片。定格左移 x+1，
                        // 由该次删除的 rebuild 执行
                        if (e.key === 'Backspace' && off === 1 && srcK[0] === '`' && srcK.indexOf('`', 1) === -1) {
                                const inner = srcK.slice(1);
                                if (inner[0] !== '!' && inner.length > 1) {
                                        let x = 0;
                                        const mMd = /^([`*_~=$·]{1,4})(.+)\1$/.exec(inner);
                                        if (mMd) x = mMd[1].length;
                                        else {
                                                const mTag = /^<([a-zA-Z][a-zA-Z0-9]*)>(.+)<\/\1\s*>$/.exec(inner);
                                                if (mTag && HTML_PAIR_TAGS.has(mTag[1].toLowerCase())) x = mTag[1].length + 2; // 开标签 <tag> 全长
                                        }
                                        if (x > 0) st.unwrapShift = x + 1;
                                }
                        }
                }
        });

        td.addEventListener('beforeinput', (e) => {
                if (!isWysiwyg(td)) return;
                const ie = e;
                st.lastTypingAt = Date.now();
                // 补漏：漏收 compositionstart 或 compTimer 超时后，只要事件自身声明正在合成即重新置位，
                // 绝不在拼字途中走 programEdit / rebuild
                if (!st.composing && (ie.isComposing === true || ie.inputType === 'insertCompositionText')) {
                        st.composing = true;
                        if (st.compStartCaret == null) st.compStartCaret = caretSourceOffset(td) ?? st.lastCaret;
                        armCompTimer();
                        return;
                }
                if (st.composing) {
                        healStuckComposing(ie);
                        if (st.composing) return;
                }
                // 双删外层代码包裹·清理（2026-10-24）：unwrapShift 是 armed 态（删 ` 的
                // keydown 已定格，等这次删除的 rebuild 执行）——本分支不清；
                // 序列形态判定全部在 keydown 每键现算，无残留状态需清
                // 渲染段后缘游离位 Enter 前置接管（2026-10-23 21:18 用户真机实锤，pw 复现）：
                // 假空格守卫摘掉锚点 nbsp 后，进格光标从"锚点 nbsp 内"变为"段后游离位"——
                // 块级段后缘游离位上的 Enter，Chromium 默认行为怪异：块前连补
                // 占位 br + 选区塞进块内文本（pw 实测：[br][br][段被切源码、源码中段被插
                // '<br>' 字面（数据污染）]）。必须在默认行为之前拦：preventDefault + 代插真
                // <br>（与 10-08 接管同语义，只是提前到 beforeinput）。inline 段（md）此位
                // Enter 默认行为虽正常，统一接管保证行为一致。仅限"后缘"（v4 摘 nbsp 造成的
                // 新形态）；前缘游离位形态历史版本一直在、无报障，不动
                if (ie.inputType === 'insertParagraph') {
                        const sel0 = window.getSelection();
                        if (sel0 && sel0.rangeCount) {
                                const loc0 = locateStart(td, sel0.getRangeAt(0));
                                if (loc0.el && loc0.el.dataset.view === 'render' && loc0.where === 'back') {
                                        e.preventDefault();
                                        programEdit(td, st, parseInt(loc0.el.dataset.e ?? '0', 10), parseInt(loc0.el.dataset.e ?? '0', 10), '<br>');
                                        return;
                                }
                                // 末尾锚点占位上的 Enter 前置接管（2026-10-24 10:29 用户真机实锤，pw
                                // scen-enter2 复现）：换行后"点一下末尾"，光标停在锚点零宽占位上——
                                // Chromium 默认 Enter 在占位处一次产两个 br（pw 实测投影 abc<br><br>
                                // → abc<br><br><br><br>，净多两行），input 收编全收。接管代插一个真
                                // <br>（+1 行，与键盘直接 Enter 的收编结果归一），光标=新行行首。
                                // 限定零宽占位（\u200B=空行形态）：块尾 nbsp 着陆位（v4 维护态）的
                                // Enter 既有链正常，不拦（run15 ③ 回归锚）
                                const r0 = sel0.getRangeAt(0);
                                if (r0.collapsed && r0.startContainer.nodeType === Node.TEXT_NODE
                                        && r0.startContainer.textContent === '\u200B') {
                                        const hostP = r0.startContainer.parentElement;
                                        if (hostP != null && hostP.instanceOf(HTMLElement) && td.contains(hostP)
                                                && hostP.classList.contains(SEG_CLS) && hostP.dataset.src === '' && hostP === td.lastChild) {
                                                const offP = caretSourceOffset(td);
                                                if (offP != null) {
                                                        e.preventDefault();
                                                        programEdit(td, st, offP, offP, '<br>');
                                                        return;
                                                }
                                        }
                                }
                        }
                }
                // 空行锚点占位上的 Backspace 前置拦截（2026-10-23 21:56 用户真机实锤，pw 复现）：
                // 零宽占位是真实文本字符，Chromium 默认删除先删掉它 → 锚点段变空 → 内核补占位
                // br 保光标（删空段插占位 br，10-02 实锤行为）→ 格直下 br 被投影记录为真换行
                // （pw 实测：投影 '**bold**<br>' → '**bold**<br><br>'，净效果=凭空多一行，第二
                // 次 Backspace 才删掉）。拦在默认行为之前：preventDefault 保住占位符本体，
                // 改走源码域删末尾 <br>（空行消失，语义与"锚点前缘游离位 Backspace"一致）。
                // 限定空行形态（前邻=br）：块尾锚点（前邻=渲染段）的光标落位已被
                // normalizeTailAnchorCaret 归位消化，且其后缘 Backspace 走 10-09 块缘语义，不拦
                if (ie.inputType === 'deleteContentBackward') {
                        const selB = window.getSelection();
                        if (selB && selB.rangeCount) {
                                const rB = selB.getRangeAt(0);
                                if (rB.startContainer.nodeType === Node.TEXT_NODE && rB.collapsed) {
                                        const hostB = rB.startContainer.parentElement;
                                        if (hostB != null && hostB.instanceOf(HTMLElement) && td.contains(hostB)
                                                && hostB.classList.contains(SEG_CLS) && hostB.dataset.src === '' && hostB === td.lastChild
                                                && hostB.previousSibling != null && hostB.previousSibling.instanceOf(HTMLBRElement)) {
                                                const sB = parseInt(hostB.dataset.s ?? '-1', 10);
                                                if (sB >= 4) {
                                                        e.preventDefault();
                                                        programEdit(td, st, sB - 4, sB, '');
                                                        return;
                                                }
                                        }
                                }
                        }
                }
                if (ie.inputType === 'insertText' && ie.data) {
                        // 安卓 IME 变体：软键盘 Enter 可能以 insertText '\n' 走（不经 insertParagraph），
                        // 字面换行符进 DOM 后各端渲染行数不一致（桌面不加行、WebView 加行 → "换行后高出一块"）。
                        // 一律拦截改走源码插入，\n 归一为 <br>（换行唯一真身），光标由 programEdit 按插入长度推进
                        // 末尾锚点边界：锚点段是空 span，Chromium 的 caret 规范化永远跳过空元素
                        //（打字/删除都会落到前段末尾——"空行上输入无效"的根因）。
                        // 光标在源码末尾且最后是锚点段时，输入一律拦截走源码域，DOM 规范化不再碍事
                        const offTail = caretSourceOffset(td);
                        if (offTail != null && atTailAnchor(td, offTail)) {
                                e.preventDefault();
                                programEdit(td, st, offTail, offTail, ie.data.replace(/\r?\n/g, '<br>'));
                                return;
                        }
                        if (ie.data.includes('\n')) {
                                e.preventDefault();
                                const offNL = caretSourceOffset(td) ?? st.lastCaret;
                                if (offNL >= 0) programEdit(td, st, offNL, offNL, ie.data.replace(/\r?\n/g, '<br>'));
                                return;
                        }
                        const sel = window.getSelection();
                        if (sel && sel.rangeCount) {
                                const range0 = sel.getRangeAt(0);
                                // 光标宿主是渲染段（贴块级段后缘打字时 Chromium 会把字符插进渲染 DOM 内部，
                                // 投影走 data-src → 字符丢失）→ 接管：按源码偏移插入
                                const loc = locateStart(td, range0);
                                if (st.ctx.noColorFontWrapper && loc.el && isNoWrapSegEl(loc.el) && loc.where === 'inner') {
                                        // 任务10 边界4：块尾输入——空格跳出块、非空格留在块内
                                        e.preventDefault();
                                        const s = parseInt(loc.el.dataset.s ?? '0', 10);
                                        const eS = parseInt(loc.el.dataset.e ?? '0', 10);
                                        const contentLen = eS - s - segPrefix(loc.el) - segSuffix(loc.el);
                                        if (loc.innerF >= contentLen && /^\s$/.test(ie.data)) {
                                                programEdit(td, st, eS, eS, ie.data);
                                        } else {
                                                // 问题7：嵌套 HTML（颜色+加粗共存）下渲染文字偏移≠源码偏移
                                                const inner = segContentSourceOffset(loc.el, range0.startContainer, range0.startOffset);
                                                const off = s + Math.min(inner, eS - parseInt(loc.el.dataset.suffix ?? '0', 10));
                                                programEdit(td, st, off, off, ie.data);
                                        }
                                        return;
                                }
                                if (loc.el && loc.el.dataset.view === 'render' && loc.kind !== 'text') {
                                        e.preventDefault();
                                        const s = parseInt(loc.el.dataset.s ?? '0', 10);
                                        let off: number;
                                        if (loc.where === 'front' || loc.where === 'back') {
                                                // 段边缘：插入点=光标所在游离位置的源码偏移（含段旁已追加的游离内容末尾）——
                                                // 固定用段 s/e 会让连续输入的字符全部挤到块边缘（逆序落前头）
                                                const idx = range0.startContainer === td ? range0.startOffset
                                                        : Array.from(td.childNodes).indexOf(loc.el) + 1;
                                                off = looseOffsetAt(td, idx);
                                        } else {
                                                const ee = parseInt(loc.el.dataset.e ?? '0', 10);
                                                const pl = segPrefix(loc.el);
                                                off = s + pl + Math.min(loc.innerF, Math.max(0, ee - s - pl - segSuffix(loc.el)));
                                        }
                                        programEdit(td, st, off, off, ie.data);
                                }
                        }
                } else if (ie.inputType === 'insertFromDrop') {
                        e.preventDefault();
                        const text = ie.dataTransfer?.getData('text/plain') ?? '';
                        if (text) programEdit(td, st, null, null, text);
                } else if (ie.inputType === 'deleteContentBackward' || ie.inputType === 'deleteContentForward') {
                        // 块缘删除接管（2026-10-09 用户报：**123**1 删掉 1 后光标在块后缘，Backspace
                        // 应继续删块源码末字符（**123**→**123*），实测 Chromium 哑火（DOM 零产物）/
                        // 真机删渲染字符被投影恢复（闪回）。语义=把块缘光标视为源码流的延续：
                        // 后缘 Backspace 删段源码最后一字、前缘 Delete 删第一字 → 残缺结构
                        // 重建后自然显示源码态（与"块内末尾删除"表现一致）。
                        // 渲染段限定：text 段（view=src）后缘 Chromium 能正常删文本，不接管
                        if (window.getSelection()?.rangeCount) {
                                const locD = locateStart(td, window.getSelection()!.getRangeAt(0));
                                if (st.ctx.noColorFontWrapper && locD.el && isNoWrapSegEl(locD.el)) {
                                        const sD = parseInt(locD.el.dataset.s ?? '0', 10);
                                        const eD = parseInt(locD.el.dataset.e ?? '0', 10);
                                        const plD = segPrefix(locD.el);
                                        const slD = segSuffix(locD.el);
                                        const contentLen = eD - sD - plD - slD;
                                        const rangeD = window.getSelection()!.getRangeAt(0);
                                        // 选区覆盖整块文字：删光内容 → 包裹同时消失
                                        if (!rangeD.collapsed && locD.where === 'inner') {
                                                const rr = selectionSourceRange(td);
                                                const from = rr ? Math.max(rr.a, sD + plD) : sD + plD;
                                                const to = rr ? Math.min(rr.b, eD - slD) : eD - slD;
                                                if (from < to) {
                                                        e.preventDefault();
                                                        programEdit(td, st, from, to, '');
                                                        return;
                                                }
                                        }
                                        if (locD.where === 'inner') {
                                                e.preventDefault();
                                                // 问题7：渲染文字偏移→源码内容偏移（颜色+加粗等嵌套 HTML）
                                                const inner = segContentSourceOffset(locD.el, rangeD.startContainer, rangeD.startOffset);
                                                const innerOff = sD + Math.min(inner, eD - slD);
                                                if (ie.inputType === 'deleteContentBackward') {
                                                        if (locD.innerF <= 1 && contentLen > 0) {
                                                                // 块内首字符删空：整块消失
                                                                programEdit(td, st, sD, eD, '');
                                                        } else {
                                                                programEdit(td, st, Math.max(sD + plD, innerOff - 1), innerOff, '');
                                                        }
                                                } else {
                                                        if (locD.innerF >= contentLen - 1 && contentLen > 0) {
                                                                programEdit(td, st, sD, eD, '');
                                                        } else {
                                                                programEdit(td, st, innerOff, Math.min(eD - slD, innerOff + 1), '');
                                                        }
                                                }
                                                return;
                                        }
                                        if (locD.where === 'front' && ie.inputType === 'deleteContentBackward' && sD > 0) {
                                                // 任务10 边界5：块开头删 = 删块前文本，不动包裹
                                                e.preventDefault();
                                                programEdit(td, st, sD - 1, sD, '');
                                                return;
                                        }
                                }
                                if (locD.el && locD.el.dataset.view === 'render' && locD.kind !== 'text') {
                                        const sD = parseInt(locD.el.dataset.s ?? '0', 10);
                                        const eD = parseInt(locD.el.dataset.e ?? '0', 10);
                                        if (ie.inputType === 'deleteContentBackward' && locD.where === 'back' && eD > sD) {
                                                e.preventDefault();
                                                programEdit(td, st, eD - 1, eD, '');
                                                return;
                                        }
                                        if (ie.inputType === 'deleteContentForward' && locD.where === 'front' && eD > sD) {
                                                e.preventDefault();
                                                programEdit(td, st, sD, sD + 1, '');
                                                return;
                                        }
                                }
                        }
                }
                // deleteContentBackward/Forward（其余形态）：不拦截，浏览器默认删除（含跨段合并/删换行），
                // input 里统一重建
        });

        td.addEventListener('input', (e) => {
                if (!isWysiwyg(td)) return;
                const ie = e as InputEvent;
                st.lastTypingAt = Date.now();
                if (!st.composing && (ie.isComposing === true || ie.inputType === 'insertCompositionText')) {
                        st.composing = true;
                        if (st.compStartCaret == null) st.compStartCaret = st.lastCaret;
                        armCompTimer();
                        if ((ie.inputType ?? '').startsWith('delete')) pendingCollapse = 'del';
                        const offNow = caretSourceOffset(td);
                        if (offNow != null) st.lastCaret = offNow;
                        return;
                }
                if (st.composing) {
                        healStuckComposing(ie);
                        if (st.composing) {
                                // IME 拼字中的删除（删拼音/删字）也产假行——此路径无 keydown 快照
                                //（e.key='Process'），硬置位，由 compEnd 后 rebuild 的折叠判定兜底
                                if ((ie.inputType ?? '').startsWith('delete')) pendingCollapse = 'del';
                                // 拼字中光标仍持续跟踪（compEnd 后浏览器可能重置选区，
                                // lastCaret 是 rebuild 光标恢复的可靠底稿）
                                const offNow = caretSourceOffset(td);
                                if (offNow != null) st.lastCaret = offNow;
                                return;
                        }
                }
                if (ie.inputType === 'insertText' && ie.data) {
                        // 抢救：光标宿主在渲染段内 → Chromium 把字符直接插进了渲染 DOM
                        //（此路径不触发 beforeinput，无法预防）→ 从 DOM 摘出刚插的字符，改走源码插入。
                        // 渲染段投影走 data-src，不抢救则字符静默丢失
                        const sel = window.getSelection();
                        if (sel && sel.rangeCount) {
                                const r = sel.getRangeAt(0);
                                const hostEl = r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer.parentElement : r.startContainer as HTMLElement;
                                const hostSeg = hostEl?.closest?.(`.${SEG_CLS}`) as HTMLElement | null;
                                if (hostSeg && hostSeg.dataset.view === 'render' && hostSeg.dataset.kind !== 'text' && td.contains(hostSeg)) {
                                        const len = ie.data.length;
                                        // 摘出误插字符：优先 Range 删除；offset 不足时用 textContent 手术（通用兜底）；
                                        // 插进元素结构内摘不出 → 用 data-src 重渲染整段清除误插（防"源码+DOM 双份"的疯狂重复）
                                        if (r.startContainer.nodeType === Node.TEXT_NODE && r.startOffset >= len) {
                                                const del = document.createRange();
                                                del.setStart(r.startContainer, r.startOffset - len);
                                                del.setEnd(r.startContainer, r.startOffset);
                                                del.deleteContents();
                                        } else if (r.startContainer.nodeType === Node.TEXT_NODE) {
                                                const t = r.startContainer as Text;
                                                t.textContent = (t.textContent?.slice(0, r.startOffset) ?? '') + (t.textContent?.slice(r.startOffset + len) ?? '');
                                        } else {
                                                renderSegContent(hostSeg, {
                                                        kind: hostSeg.dataset.kind as SegKind,
                                                        raw: hostSeg.dataset.src ?? '',
                                                        start: parseInt(hostSeg.dataset.s ?? '0', 10),
                                                        end: parseInt(hostSeg.dataset.e ?? '0', 10),
                                                        prefix: segPrefix(hostSeg),
                                                        suffix: segSuffix(hostSeg),
                                                }, st.ctx);
                                        }
                                        const s = parseInt(hostSeg.dataset.s ?? '0', 10);
                                        const ee = parseInt(hostSeg.dataset.e ?? '0', 10);
                                        // 插入点用【打字前】的光标语义（lastLoc）：贴段边缘打字 → 字符在光标
                                        // 游离位置（含段旁已追加内容末尾）；误插位置是 Chromium 行为产物
                                        const pre = st.lastLoc && st.lastLoc.el === hostSeg ? st.lastLoc.where : 'inner';
                                        let off: number;
                                        if (pre === 'front' || pre === 'back') {
                                                const idx = r.startContainer === td ? r.startOffset
                                                        : Array.from(td.childNodes).indexOf(hostSeg) + 1;
                                                off = looseOffsetAt(td, idx);
                                        } else {
                                                const pl = segPrefix(hostSeg);
                                                const innerF = st.lastLoc && st.lastLoc.el === hostSeg ? st.lastLoc.innerF : 0;
                                                off = s + pl + Math.min(innerF, Math.max(0, ee - s - pl - segSuffix(hostSeg)));
                                        }
                                        programEdit(td, st, off, off, ie.data);
                                        return;
                                }
                        }
                        // 兜底：漏网的字面换行（beforeinput 拦截前的直插、IME 私有路径）→ 重建归一
                        if (ie.data.includes('\n')) { scheduleRebuild(td, st); return; }
                        if (SYNTAX_INPUT_RE.test(ie.data)) {
                                // 语法字符 → 结构可能变化。先就地投影一次（内容与光标即刻进 grid / 登记），重建排到下一拍：
                                // 这一拍之隔里宿主若恰好重渲染，未落盘编辑的接管 / 光标恢复拿到的就是最新状态，不会差一个字
                                notifyInput(td, st);
                                scheduleRebuild(td, st);
                                return;
                        }
                        // 普通字符：段内容区内打字不动结构；但若落在段外（td 直下裸文本）
                        // 或段边界（块标记之后/之前），块的"完整且光标不在内"状态已变 → 重建
                        //（否则前一个刚输入完的块保持源码不渲染——用户要求瞬时渲染）
                        const off = caretSourceOffset(td);
                        if (off == null) {
                                if (!trySyncPlainTextInPlace(td, ie.data)) scheduleRebuild(td, st);
                                notifyInput(td, st);
                                return;
                        }
                        const seg = segAtOffset(td, off);
                        if (!seg) {
                                // 光标越过了段的旧边界（段尾刚打进来一个字，data-e 还没更新）：
                                // 先尝试纯文本原地同步偏移（避免搜狗等以 insertText 提交时整格清空重建打断下一串）
                                if (!trySyncPlainTextInPlace(td, ie.data)) scheduleRebuild(td, st);
                                notifyInput(td, st);
                                return;
                        }
                        const s = parseInt(seg.dataset.s ?? '0', 10);
                        const e2 = parseInt(seg.dataset.e ?? '0', 10);
                        if (off <= s || off >= e2) {
                                if (!trySyncPlainTextInPlace(td, ie.data)) scheduleRebuild(td, st);
                        }
                        // 光标在段内容区内（s < off < e）：DOM 即最新源码，投影无损失，无需重建
                        // 问题1：无论是否重建都通知宿主落盘（每打一个字符存一次）
                        notifyInput(td, st);
                        return;
                }
                if (ie.inputType === 'historyUndo' || ie.inputType === 'historyRedo') {
                        scheduleRebuild(td, st);
                        return;
                }
                // deleteContent*：浏览器默认删除可能跨段合并/删掉换行元素（结构变化）→ 统一重建
                if (ie.inputType === 'deleteContentBackward' || ie.inputType === 'deleteContentForward' || ie.inputType === 'deleteByCut') {
                        // 末尾锚点边界：caret 在源码末尾且最后是空锚点段 → Backspace 语义=删掉
                        // 前面的换行 <br>（空行真正消失）。Chromium 的规范化会让默认删除落到
                        // 前段末尾删掉正文，必须拦截走源码域（programEdit 路径，不经 rebuild）
                        if (ie.inputType === 'deleteContentBackward') {
                                const offBk = caretSourceOffset(td);
                                if (offBk != null && offBk >= 4 && atTailAnchor(td, offBk)) {
                                        e.preventDefault();
                                        programEdit(td, st, offBk - 4, offBk, '');
                                        return;
                                }
                        }
                        // 假行折叠置位：正常 Backspace/Delete 走 keydown 快照（删前行有字才置）；
                        // 空格行（删前行只有空白）同属"删光一行内容"，一并置位——rebuild 折叠判定
                        // 仍以"删后光标行无字"为准，不会误吞。剪切片/拖拽删除无 keydown 快照，硬置位。
                        // 真空行（删前行完全无字符）不置位，避免误吞合法空行
                        if (st.delHasText || st.delHadBlankOnly || ie.inputType === 'deleteByCut' || ie.inputType === 'deleteByDrag') {
                                pendingCollapse = 'del';
                                st.delHasText = false;
                                st.delHadBlankOnly = false;
                        }
                        // 跨行删除折回识别（2026-10-09 用户报：块+换行，次行行首 Backspace 删换行，
                        // 光标应落块后缘，实际落块内源码 *123|*）：删 br 后 Chromium 把光标折进前一
                        // 渲染段内贴末，此刻实时快照已是段内源码域 → settle 按 caretAt 段内判定
                        // "块内编辑" → 误切源码留存。识别"渲染段内贴末"的删除后瞬态 → 快照拨回
                        // 段尾 e（=被删 br 的源码位置）→ 重建后光标落段后缘（back），符合删除语义。
                        // "块内删字符"不命中：块内编辑时段早已切源码（view=src）；渲染段内无静止
                        // 贴末态（任何 rebuild 后段内贴末都会被切源码），命中即本次跨行删除折回
                        if (ie.inputType === 'deleteContentBackward') {
                                const selBk = window.getSelection();
                                if (selBk && selBk.rangeCount) {
                                        const locBk = locateStart(td, selBk.getRangeAt(0));
                                        if (locBk.el && locBk.el.dataset.view === 'render'
                                                && locBk.where === 'inner' && locBk.innerF > 0
                                                && locBk.innerF >= (locBk.el.textContent ?? '').replace(/\n/g, '').length) {
                                                scheduleRebuild(td, st, false, parseInt(locBk.el.dataset.e ?? '0', 10));
                                                return;
                                        }
                                }
                        }
                        scheduleRebuild(td, st);
                        return;
                }
                // insertParagraph/insertLineBreak（Enter，浏览器默认）：产生的 <div>/<br> 元素
                // 由投影的块级感知还原为源码 <br>，需要重建。
                // 光标：Enter 在源码光标处插入 '<br>'（4 字符）→ 新光标=off+4（新行首）。
                // 必须此刻立刻读 lastCaret（浏览器在 input 与定时器之间会重置选区，
                // rebuild 时实时快照已被污染 → 光标不跟下去/跳一下弹回来）
                if (ie.inputType === 'insertParagraph' || ie.inputType === 'insertLineBreak') {
                        const off = st.lastCaret;
                        // 贴渲染段边缘接管（2026-10-08 三段攻坚终修，Playwright 实锤）：
                        // 渲染段（元素包裹的 inline）边缘/段内贴边的 Enter，Chromium 默认行为【哑火】
                        // ——事件链完整派发且未阻止，DOM 零新增产物；且 Enter 的字面 \n 在 beforeinput
                        // 派发【前】就被预插进段内（投影按 data-src 还原时会全部丢失）→ 只能接管：
                        // preventDefault + 代插 <br>（语义=浏览器本应产出的换行），光标落新行首。
                        // 段内中间不接管（进格即切源码，走正常分割路径）
                        {
                                const sel0 = window.getSelection();
                                if (sel0 && sel0.rangeCount) {
                                        const loc0 = locateStart(td, sel0.getRangeAt(0));
                                        // 文字段恒 view=src（模型不变量），view==='render' 即渲染块
                                        if (loc0.el && loc0.el.dataset.view === 'render') {
                                                // len 剔除 \n：Chromium 在 beforeinput 派发【前】就往段内预插了字面 \n
                                                //（实测 tc='123\n\n'），不剔除会误判非贴边而漏接管
                                                const len = (loc0.el.textContent ?? '').replace(/\n/g, '').length;
                                                const edgeEnd = loc0.where === 'back' || (loc0.where === 'inner' && loc0.innerF > 0 && loc0.innerF >= len);
                                                const edgeStart = loc0.where === 'front' || (loc0.where === 'inner' && loc0.innerF <= 0);
                                                if (edgeEnd || edgeStart) {
                                                        const sAt = parseInt(loc0.el.dataset.s ?? '0', 10);
                                                        const eAt = parseInt(loc0.el.dataset.e ?? '0', 10);
                                                        const at = edgeEnd ? eAt : sAt;
                                                        e.preventDefault();
                                                        programEdit(td, st, at, at, '<br>');
                                                        return;
                                                }
                                        }
                                }
                        }
                        // Chromium 哑火变体（2026-10-12 用户真机实锤，Playwright 定位）：光标紧贴行末渲染块后缘
                        // 按 Enter，Chromium 静默哑火并把选区重置到块后的尾锚点段（nbsp）内 —— 此时
                        // locateStart 读到的是 src 段（view=src），上面的接管判定（只认 view=render）漏掉，
                        // 换行静默丢失（真机表象="跳一下又回去"，rebuild 后原样弹回）。
                        // 锚点段是"块后有内容哨兵"的占位：它紧跟渲染段时，其内 Enter 的语义 = 块后缘换行 → 同样接管。
                        // （不破坏末尾空行连加：连续加行后锚点段的前一个节点是 <br> 而非渲染段，不满足条件）
                        {
                                const lastN = td.lastChild;
                                if (lastN != null && lastN.instanceOf(HTMLElement)
                                        && lastN.classList.contains(SEG_CLS) && lastN.dataset.view === 'src' && lastN.dataset.src === '') {
                                        const prevN = lastN.previousSibling;
                                        if (prevN != null && prevN.instanceOf(HTMLElement)
                                                && prevN.classList.contains(SEG_CLS) && prevN.dataset.view === 'render') {
                                                const eAt = parseInt(prevN.dataset.e ?? '0', 10);
                                                e.preventDefault();
                                                programEdit(td, st, eAt, eAt, '<br>');
                                                return;
                                        }
                                }
                        }
                        // Enter 折叠仅 HS（横向拉长）模式：文字段尾 Enter 会连产"换行+占位"双 br（假行）→ 置位；
                        // OL/RC 模式 Enter 正常不折叠（用户实测）。
                        // 锚点段上的 Enter 是空行连加的合法路径（不产生占位）→ 不置位，否则末尾空行无法连续添加
                        const tbl = td.closest('table');
                        const isHS = !!(tbl && tbl.classList.contains('vt-mode-hs'));
                        if (isHS && !(off >= 0 && atTailAnchor(td, off))) pendingCollapse = 'enter';
                        scheduleRebuild(td, st, false, off >= 0 ? off + 4 : undefined);
                        return;
                }
        });

        td.addEventListener('copy', (e) => handleCopyCut(td, st, e, 'copy'));
        td.addEventListener('cut', (e) => handleCopyCut(td, st, e, 'cut'));
        td.addEventListener('paste', (e) => {
                if (!isWysiwyg(td) || st.composing) return;
                e.preventDefault();
                const cd = e.clipboardData;
                const text = cd?.getData('text/plain') ?? '';
                // markdown 表格 → 网格覆盖粘贴（本格=左上角，越界吞掉；网格写入归 render.ts 闭包）
                const mdRows = ctx.onMdGridPaste ? parseMarkdownTable(text) : null;
                if (mdRows) {
                        const r0 = parseInt(td.dataset.vtR ?? '-1', 10);
                        const c0 = parseInt(td.dataset.vtC ?? '-1', 10);
                        if (r0 >= 0 && c0 >= 0) {
                                ctx.onMdGridPaste(r0, c0, mdRows);
                                return;
                        }
                }
                // 2026-12-16：带格式的文字（本插件格内复制/剪切来的，或从别的软件复制的富文本）
                // → 转成单元格源码片段，加粗等格式保留。图片/内部链接/待办等渲染后会变形的内容
                // 改按「源码原文」还原；没有可用标签时仍按纯文本插入
                const vtSrc = cd?.getData(VTABLE_SRC_MIME) ?? '';
                const htmlPiece = htmlToSourcePiece(cd?.getData('text/html') ?? '');
                const distorted = /<(img|input|a)[\s>]/i.test(htmlPiece);
                const piece = distorted ? (vtSrc || htmlPiece) : (htmlPiece || vtSrc);
                if (piece) {
                        programEdit(td, st, null, null, piece);
                        return;
                }
                if (text) programEdit(td, st, null, null, text);
        }, true); // capture：先于 render.ts 的既有 paste handler

        if (!selectionHookInstalled) {
                selectionHookInstalled = true;
                document.addEventListener('selectionchange', () => {
                        const active = document.activeElement;
                        if (!active || !active.matches?.('td')) return;
                        const s = tdStates.get(active);
                        if (s) onSelectionChange(active as HTMLElement, s);
                });
        }
}

function segAtOffset(td: HTMLElement, off: number): HTMLElement | null {
        const segs = segEls(td);
        for (const el of segs) {
                const s = parseInt(el.dataset.s ?? '0', 10);
                const e = parseInt(el.dataset.e ?? '0', 10);
                if (off >= s && off <= e) return el;
        }
        return null;
}

/** 检测主流程：光标进入渲染段 → 切源码；离开源码段 → 重新渲染 */
function onSelectionChange(td: HTMLElement, st: TdState): void {
        if (!isWysiwyg(td) || st.composing || st.suppress) return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (!td.contains(range.startContainer) || !td.contains(range.endContainer)) return;

        const off = caretSourceOffset(td);
        if (off != null) st.lastCaret = off;
        // 搜狗等外挂输入法可能未派发 compositionstart，但刚收到 Process/229 按键：
        // 此处只更新 lastCaret，不得改动锚点 DOM、触发 hug/离开段 rebuild 或调 removeAllRanges。
        if (isImeKeyPending(td)) return;
        // 重入保护：rebuild/programEdit 重写 DOM 会引发连锁 selectionchange，
        // 同步流程中本函数不得再入（placeSuppressed 的 suppress 只覆盖异步窗口）
        if (st.editing) return;

        // 假空格第二防线（原生落位）：光标被点击/End 键放进尾锚点 nbsp → 摘空格+归位块后缘，
        // 提前返回（off/lastCaret 已更新；归位引发的下一轮 selectionchange 按新位置正常处理）
        if (range.collapsed && normalizeTailAnchorCaret(td)) return;

        // 着陆位维护（10-09 修复保全）：光标不在末行块尾时补回锚点 nbsp——空 span 没有
        // 可点击着陆位，块后空白区的原生点击会投影进块内（"**课程** 格点击块后空白，光标
        // 落块内而非块外"，10-09 实锤，锚点 nbsp 正是当时的修复）。补回=光标不在末尾时的
        // 既有形态（假空格只在光标落位末尾时摘除——用户令的字面范围）；投影本就过滤
        // nbsp，补回零源码影响。末尾 <br>（空行）锚点无"前邻渲染块"结构，本就不进此分支
        {
                const t = tailAnchorAfterRender(td);
                if (t && t.anchor.textContent === '' && off != null && off !== parseInt(t.anchor.dataset.s ?? '-1', 10)) {
                        t.anchor.textContent = '\u00A0';
                }
        }

        if (!range.collapsed) {
                st.lastLoc = { el: (range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer as HTMLElement)?.closest(`.${SEG_CLS}`) as HTMLElement ?? null, where: 'inner', innerF: 0 };
                // 选区：覆盖到的渲染段切源码（复制前可见源码），保持选区
                revealSegmentsInRange(td, st, range);
                return;
        }

        const loc = locateStart(td, range);
        const cur = loc.el;
        // 贴邻段（2026-11-05 用户令）：结构判定，与 view 无关
        const adj = caretNeighborSegs(td, range);

        // hug 走远恢复（2026-11-08）：曾贴邻揭示的段已不再贴邻 → rebuild 渲染回去
        //（图片 L 拖柄等随渲染态回来的东西一并恢复；这里 rebuild 后 hug 段全部还原，
        //  光标由 rebuild 重放，新落点贴邻的段由下方常规路径重新揭示）
        if (expireHugged(td, st, adj, off)) {
                return;
        }

        // 离开上次源码段 → 全格重建（该段渲染，其余跟随最新源码）。
        // 仅【换段】算离开：段边界（s/e）是合法停留位置（rebuild 光标重放的常态），
        // 贴邻也不算离开（紧贴=停留语义，贴块自动源码的配套）——边界/贴邻不判定离开，
        // 否则 rebuild 重写 DOM 引发的选区重置会触发连环重建（光标乱跳）。
        // 块的瞬时渲染由 input 的语法字符重建达成，不依赖此判定
        if (st.lastSrcSeg && st.lastSrcSeg.isConnected && st.lastSrcSeg.dataset.view === 'src') {
                if (st.lastSrcSeg !== cur && !adj.includes(st.lastSrcSeg)) {
                        st.lastSrcSeg = null;
                        rebuild(td, st, off ?? st.lastCaret);
                        // rebuild 已重放光标：按新落点做贴邻揭示（同一任务内完成，无中间帧）
                        const sel2 = window.getSelection();
                        if (sel2 && sel2.rangeCount) hugReveal(td, st, caretNeighborSegs(td, sel2.getRangeAt(0)));
                        return;
                }
                if (st.lastSrcSeg === cur) {
                        // 光标仍在该段（含边界）：保持源码态；段边缘贴邻的渲染段也揭示
                        hugReveal(td, st, adj);
                        return;
                }
                // 贴邻上次源码段但光标在别的段：保持其源码态，继续统一揭示
        }
        // 游离光标（td 直下/塌缩态）：浏览器临时状态，不做段归属判定——贴邻揭示仍适用
        if (!cur) {
                hugReveal(td, st, adj);
                return;
        }
        st.lastSrcSeg = cur.dataset.view === 'src' ? cur : null;

        // 进入渲染段 → 切源码（判定见 shouldReveal）；未进入但贴邻 → 贴邻揭示（不动光标）
        if (shouldReveal(loc, st.ctx)) {
                revealSeg(td, st, cur, loc);
        } else {
                hugReveal(td, st, adj);
        }
        // 记录光标监测结果：抢救误插字符时按此判定"用户本意插入点"
        st.lastLoc = cur ? { el: cur, where: loc.where, innerF: loc.innerF } : null;
}

/** 是否把渲染段切为源码（光标【进入】段的路径，含 caret 移动/重放）：
 *  - 光标在段 DOM 内部（inner，如点在粗体字/公式图上）→ 进块，切源码（revealSeg，光标映射入段）
 *  - void 图片/实体没有内部，贴边即进（需求三）
 *  - 非渲染段/文本段不在此列；光标贴段外侧边缘（front/back）的【不进块】揭示走
 *    hugReveal（2026-11-05 用户令：贴块自动源码——只切状态不动光标） */
function shouldReveal(loc: LocateResult, ctx?: WysiwygCtx): boolean {
        if (!loc.el || loc.kind === 'text') return false;
        if (ctx?.noColorFontWrapper && isNoWrapSegEl(loc.el)) return false;
        if (loc.el.dataset.view === 'src') return false;
        if (loc.kind === 'void-img' || loc.kind === 'void-entity') return true;
        return loc.where === 'inner';
}

/** 光标结构贴邻的段（2026-11-05 贴块自动源码）：与 view 无关，返回左右紧邻的段。
 *  贴邻 = 折叠光标正好停在段边缘：td 子节点间隙的前后段 / 段内文本首尾的前后邻段 /
 *  td 直属游离文本首尾的两侧段。段中间不算（紧贴≠靠近） */
function caretNeighborSegs(td: HTMLElement, range: Range): HTMLElement[] {
        if (!range.collapsed) return [];
        const node = range.startContainer;
        const off = range.startOffset;
        const res: HTMLElement[] = [];
        const isSegEl = (n: Node | null): n is HTMLElement =>
                n != null && (n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS);
        const push = (n: Node | null) => { if (isSegEl(n) && !res.includes(n)) res.push(n); };
        if (node === td) {
                const kids = td.childNodes;
                push(off > 0 ? kids[off - 1] : null);
                push(kids[off] ?? null);
                return res;
        }
        // 段内（文本节点/段元素边界）：首尾位置才贴邻邻段
        const host = (node.nodeType === Node.TEXT_NODE ? node.parentElement : ((node != null && node.instanceOf(HTMLElement)) ? node : node.parentElement))?.closest(`.${SEG_CLS}`) ?? null;
        if (host && (host != null && host.instanceOf(HTMLElement)) && td.contains(host)) {
                const atStart = off <= 0;
                const atEnd = node.nodeType === Node.TEXT_NODE
                        ? off >= (node.textContent?.length ?? 0)
                        : off >= host.childNodes.length;
                if (atStart) push(host.previousSibling);
                if (atEnd) push(host.nextSibling);
                return res;
        }
        // td 直属游离文本（浏览器临时插入）：首尾贴邻其两侧段
        if (node.nodeType === Node.TEXT_NODE && node.parentElement === td) {
                if (off <= 0) push(node.previousSibling);
                if (off >= (node.textContent?.length ?? 0)) push(node.nextSibling);
        }
        return res;
}

/** 贴邻揭示（2026-11-05 用户令：光标紧贴块但还没有进入 → 块自动变源码态，适用所有类型）：
 *  只切段状态（render→src），光标不动、lastSrcSeg 不改。切过的段登记进 st.hugged——
 *  光标走远（不再贴邻）时由 expireHugged 触发 rebuild 把段渲染回去（2026-11-08 修复：
 *  原以为"既有 rebuild 会恢复"，实际 hug 段不设 lastSrcSeg，走远后无恢复路径 →
 *  图片段滞留源码态、L 形拖柄消失的根因） */
function hugReveal(td: HTMLElement, st: TdState, segs: HTMLElement[]): void {
        for (const el of segs) {
                if (el.dataset.view === 'render' && el.dataset.kind !== 'text'
                        && !(st.ctx.noColorFontWrapper && isNoWrapSegEl(el))) {
                        setSegSource(el, el.dataset.src ?? '');
                        st.hugged.add(el);
                }
        }
}

/** hug 走远恢复（2026-11-08）：曾贴邻揭示的段不再被光标贴邻 → rebuild 全格
 *  （渲染态恢复，图片拖柄等随渲染回来的东西一并回来）。返回 true = 已 rebuild
 *  （调用方就此返回，光标由 rebuild 重放） */
function expireHugged(td: HTMLElement, st: TdState, adj: HTMLElement[], off: number | null): boolean {
        if (!st.hugged.size) return false;
        let expired = false;
        for (const el of st.hugged) {
                if (!el.isConnected) continue;           // 段已随重建消亡
                if (adj.includes(el)) continue;          // 仍贴邻：保持源码
                if (el === st.lastSrcSeg) continue;      // 正在编辑的段：交给既有离开判定
                if (el.dataset.view === 'src') expired = true;
        }
        if (!expired) return false;
        st.hugged.clear();
        rebuild(td, st, off ?? st.lastCaret);
        return true;
}

/** 渲染段 → 源码态，并把光标映射到源码对应位置 */
function revealSeg(td: HTMLElement, st: TdState, el: HTMLElement, loc: LocateResult): void {
        const raw = el.dataset.src ?? '';
        const s = parseInt(el.dataset.s ?? '0', 10);
        const e = parseInt(el.dataset.e ?? '0', 10);
        let target: number;
        if (loc.where === 'front') target = s + segPrefix(el);
        else if (loc.where === 'back') target = e - segSuffix(el);
        else {
                const prefix = segPrefix(el);
                const contentLen = Math.max(0, raw.length - prefix - segSuffix(el));
                // 问题7.2：嵌套 HTML 段（非无包裹格式段）的渲染文字偏移 ≠ 源码偏移，
                // 切源码时同样需要标签补偿；否则光标落点比点击位置靠前。
                // 行内代码段（反引号包裹）内容按字面文本计，不跳标签。
                const inner = raw.includes('<') && !raw.startsWith('`')
                        ? renderOffToContentSourceOff(raw.slice(prefix, Math.max(prefix, raw.length - segSuffix(el))), loc.innerF)
                        : loc.innerF;
                // 端点语义：点内容最右端 → 真正的末尾（越过闭标记，如 *这是斜体|* 之外的 *|）；
                // 点内容最左端 → 真正的开头（前标记之前）。中间位置保持 prefix 补偿映射
                if (loc.innerF <= 0) target = s + prefix;
                else if (loc.innerF >= contentLen) target = e;
                else target = s + prefix + inner;
        }
        setSegSource(el, raw);
        st.lastSrcSeg = el;
        placeSuppressed(td, st, target);
}

/** 非折叠选区覆盖的渲染段 → 源码态，恢复选区 */
function revealSegmentsInRange(td: HTMLElement, st: TdState, range: Range): void {
        const a = rangeOffset(td, range.startContainer, range.startOffset);
        const b = rangeOffset(td, range.endContainer, range.endOffset);
        if (a == null || b == null) return;
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        let touched = false;
        for (const el of segEls(td)) {
                const s = parseInt(el.dataset.s ?? '0', 10);
                const e = parseInt(el.dataset.e ?? '0', 10);
                if (e <= lo || s >= hi) continue; // 不相交
                const kind = el.dataset.kind as SegKind;
                if (el.dataset.view !== 'src' && kind !== 'text'
                        && !(st.ctx.noColorFontWrapper && isNoWrapSegEl(el))) {
                        setSegSource(el, el.dataset.src ?? '');
                        touched = true;
                }
        }
        if (touched) {
                st.suppress = true;
                setRangeAtSourceOffsets(td, lo, hi);
                window.setTimeout(() => { st.suppress = false; }, 0);
        }
}

function placeSuppressed(td: HTMLElement, st: TdState, off: number): void {
        st.suppress = true;
        placeCaretAtSourceOffset(td, off);
        st.lastCaret = off;
        const sel = window.getSelection();
        if (sel && sel.rangeCount) {
                const loc = locateStart(td, sel.getRangeAt(0));
                st.lastLoc = loc.el ? { el: loc.el, where: loc.where, innerF: loc.innerF } : null;
        }
        window.setTimeout(() => { st.suppress = false; }, 0);
}

/** 浮窗改 grid 后按新源码重投该格段 DOM（2026-10-18 浮窗保存修复）。
 *  重投后 DOM 与数据闭环（防离焦投影回写旧值覆盖 grid 新值）；焦点在 td 自身，
 *  替换子节点不 blur；旧 TdState 的 lastSrcSeg 有 isConnected 防护自动失效。 */
export function resyncCellFromSource(td: HTMLElement, src: string): void {
        const st = tdStates.get(td);
        if (!st) return;
        enterWysiwyg(td, src, st.ctx);
        placeCaretAtSourceOffset(td, src.length);
}

/** ←/shift+← 从段后缘（空锚点段）跨入前段：端点落「前段源码全文末字符前」（e-1，逐字符语义）。
 *  2026-10-18 C 案：原生跨段把语法符当整体跳过，用户语义是"把符号当字符"。渲染态前段先切
 *  源码。extend=true 只动焦点端（保留 anchor）。（→ 侧对称场景未报，暂不接管。） */
export function arrowIntoSegTail(left: boolean, extend: boolean): boolean {
        if (!left) return false;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return false;
        if (extend ? sel.isCollapsed : !sel.isCollapsed) return false;
        const fNode = sel.focusNode;
        if (!fNode) return false;
        const fEl = (fNode.nodeType === 1 ? fNode : fNode.parentElement) as Element | null;
        if (!fEl) return false;
        const td = fEl.closest('td');
        if (!td) return false;
        const st = tdStates.get(td);
        if (!st || st.composing || st.suppress) return false;
        let prevSeg: HTMLElement | null = null;
        const inSeg = fEl.closest(`.${SEG_CLS}`);
        if (inSeg instanceof HTMLElement) {
                if ((inSeg.dataset.src ?? '') !== '') return false; // 非空段内：段内逐字符交原生
                prevSeg = inSeg.previousElementSibling;
        } else if (fNode === td) {
                let n: Node | null = sel.focusOffset > 0 ? td.childNodes[sel.focusOffset - 1] : null;
                while (n && !(n.nodeType === 1 && (n as Element).classList.contains(SEG_CLS))) n = n.previousSibling;
                prevSeg = n as HTMLElement | null;
        } else if (fNode.nodeType === 3 && fNode.parentElement === td) {
                let n: Node | null = sel.focusOffset === 0 ? (fNode as Text).previousSibling : null;
                while (n && !(n.nodeType === 1 && (n as Element).classList.contains(SEG_CLS))) n = n.previousSibling;
                prevSeg = n as HTMLElement | null;
        } else { return false; }
        while (prevSeg && !prevSeg.classList.contains(SEG_CLS)) prevSeg = prevSeg.previousElementSibling as HTMLElement | null;
        if (!prevSeg) return false;
        const prev = prevSeg;
        const raw = prev.dataset.src ?? '';
        if (!raw) return false;
        if (prev.dataset.view === 'render') setSegSource(prev, raw);
        const textNode = prev.firstChild;
        if (!textNode || textNode.nodeType !== 3) return false;
        const len = (textNode as Text).length;
        if (len < 1) return false;
        const target = len - 1;
        try {
                if (extend) {
                        if (!sel.anchorNode) return false;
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
        window.setTimeout(() => { st.suppress = false; }, 0);
        return true;
}

/** 明确表示 composition 已结束的非拼字 inputType 白名单（供 healStuckComposing 保守自愈用，
 *  避免空串 / 未知或 IME 变体 inputType 在拼字途中误清 composing 并触发重建） */
const EXPLICIT_NON_COMPOSITION_INPUT_TYPES = new Set([
        'insertText',
        'deleteContentBackward',
        'deleteContentForward',
        'deleteByCut',
        'deleteByDrag',
        'insertParagraph',
        'insertLineBreak',
        'insertFromPaste',
        'historyUndo',
        'historyRedo',
]);

/** 判断本次 compositionend 的纯文本提交是否可以原地同步段元数据，避免清空 td DOM / 重置选区。
 *  仅在无待折叠假行、无换行/语法字符、且现有 DOM 结构与重解析结果严格一致时返回 true。 */
export function canSyncPlainTextInPlace(
        committedData: string,
        fullSrc: string,
        hasPendingCollapse: boolean,
): boolean {
        if (hasPendingCollapse) return false;
        if (/[\r\n]/.test(committedData) || SYNTAX_INPUT_RE.test(committedData)) return false;
        if (/[\r\n]/.test(fullSrc)) return false;
        return true;
}

/** 返回 null 表示已成功原地同步；否则返回跳过原地同步的具体原因（供诊断日志定位） */
function trySyncPlainTextInPlaceReason(td: HTMLElement, committedData: string): string | null {
        const src = projectSource(td);
        if (pendingCollapse != null) return 'pendingCollapse';
        if (/[\r\n]/.test(committedData)) return 'committedNL';
        if (SYNTAX_INPUT_RE.test(committedData)) return 'committedSyntax';
        if (/[\r\n]/.test(src)) return 'srcNL';
        if (!canSyncPlainTextInPlace(committedData, src, false)) return 'cannotSync';
        // 空格子刚打入纯文本：保留单一裸 Text 节点，不打断连续中文输入
        if (td.childNodes.length === 1 && td.firstChild?.nodeType === Node.TEXT_NODE) {
                if (SYNTAX_INPUT_RE.test(src)) return 'bareTextSyntax';
                if (/<br/i.test(src)) return 'bareTextBr';
                return null;
        }
        // 允许规范的 .vt-seg 与重放换行 br[data-vt-br="1"] 子节点序列（含可选末尾空锚点段），
        // 多行单元格连续打中文同样不清空 DOM、不重置选区；含游离节点时仍走 rebuild。
        const segNodes: HTMLElement[] = [];
        let tailAnchor: HTMLElement | null = null;
        for (const n of Array.from(td.childNodes)) {
                if (!n || !n.instanceOf(HTMLElement)) return `nonEl:${n?.nodeType}`;
                if (n.instanceOf(HTMLBRElement) && n.dataset.vtBr === '1') {
                        segNodes.push(n);
                        continue;
                }
                if (!n.classList.contains(SEG_CLS)) return `nonSeg:${n.tagName}`;
                if (n.dataset.src === '' && n.dataset.kind === 'text' && n === td.lastChild) {
                        tailAnchor = n;
                } else {
                        segNodes.push(n);
                }
        }
        const parsed = parseSegments(src);
        if (parsed.length !== segNodes.length) return `segCount:${parsed.length}!=${segNodes.length}`;
        for (let i = 0; i < parsed.length; i++) {
                const seg = parsed[i];
                const el = segNodes[i];
                if (seg.kind === 'br') {
                        if (!el.instanceOf(HTMLBRElement) || el.dataset.vtBr !== '1') return `brMismatch:${i}`;
                        continue;
                }
                if ((el.dataset.kind ?? '') !== seg.kind) return `kindMismatch:${i}:${el.dataset.kind}!=${seg.kind}`;
                if (seg.kind !== 'text' && (el.dataset.src ?? '') !== seg.raw) return `srcMismatch:${i}`;
                if (seg.kind === 'text' && el.dataset.view !== 'src') return `viewMismatch:${i}`;
        }
        for (let i = 0; i < parsed.length; i++) {
                const seg = parsed[i];
                if (seg.kind === 'br') continue;
                const el = segNodes[i];
                el.dataset.s = String(seg.start);
                el.dataset.e = String(seg.end);
                if (seg.kind === 'text') el.dataset.src = seg.raw;
        }
        if (tailAnchor) {
                tailAnchor.dataset.s = String(src.length);
                tailAnchor.dataset.e = String(src.length);
        }
        return null;
}

/** 尝试在 compositionend / plain insertText 后原地同步 .vt-seg 偏移元数据（不清空 td、不动 Selection）；
 *  返回 true = 已处理可跳过 rebuild；false = 需走常规 scheduleRebuild。 */
function trySyncPlainTextInPlace(td: HTMLElement, committedData: string): boolean {
        return trySyncPlainTextInPlaceReason(td, committedData) === null;
}
// 假行折叠（全平台）：内核在"删光一行文字"后会补尾占位 <br>，多出一条假行。
// 'del'：仅"文字删完一整行"（删前光标行有字、现在没字）才清占位（keydown 快照判定）。
// 'enter'：仅 HS（横向拉长）模式——用户实测 HS 下 Enter 出假行，OL/RC 两模式正常不折叠；
//          锚点段 Enter 不置位（空行连加合法，见 beforeinput 的 insertParagraph 分支）
let pendingCollapse: null | 'enter' | 'del' = null;

/** 光标偏移所在段（按 <br> 切分）是否含正文——判定"这一行（之前/现在）有没有字" */
export function segHasText(t: string, off: number): boolean {
        const parts = t.split(/<br>/i);
        let acc = 0;
        for (let i = 0; i < parts.length; i++) {
                const segEnd = acc + parts[i].length;
                if (off <= segEnd) return /[^\s\u00A0]/i.test(parts[i]);
                acc = segEnd + 4;
        }
        return /[^\s\u00A0]/i.test(parts[parts.length - 1]);
}

/** 光标偏移所在段是否"只有空白字符"（空格等，用户可输入的占位内容）。
 *  与 segHasText 的差别：segHasText 把纯空白行判"无字"（锚点 nbsp 占位也排除），
 *  本函数把"空格行"识别出来——空格删光与正文删光同样触发内核补尾占位（假行），
 *  但真空行（nbsp 占位/完全空）不算，避免误吞合法空行 */
export function segIsBlankOnly(t: string, off: number): boolean {
        const parts = t.split(/<br>/i);
        let acc = 0;
        const check = (line: string): boolean => {
                const withoutNbsp = line.replace(/\u00A0/g, ''); // 锚点占位 nbsp 不算用户输入的空白
                return withoutNbsp.length > 0 && !/[^\s]/.test(withoutNbsp);
        };
        for (let i = 0; i < parts.length; i++) {
                const segEnd = acc + parts[i].length;
                if (off <= segEnd) return check(parts[i]);
                acc = segEnd + 4;
        }
        return check(parts[parts.length - 1]);
}

/** 删光折叠：删除后光标所在行无字（该行刚被删光）→ 清掉内核补的尾占位。
 *  - td 已无正文、只剩换行残留 → 全清（空格子态）
 *  - 末行删光后内核补占位（尾连续 ≥2 个 <br>）→ 删掉最靠后的一个（连同分隔空格）
 *  其余删除（普通删字/删空行/光标行仍有字）一律原样返回。 */
export function collapseDelLight(t: string, caretOff: number): string {
        if (segHasText(t, caretOff)) return t;
        if (!/[^\s\u00A0]/i.test(t.replace(/<br>/gi, ''))) return '';
        if (!/(<br>[\s\u00A0]*){2,}$/i.test(t)) return t;
        return t.replace(/[\s\u00A0]*<br>$/i, '');
}

/** Enter 折叠（仅 HS 模式）：文字段尾 Enter 后内核连产"换行+占位"双 <br>（假行）——
 *  删掉最靠后的一个（连同分隔空格）。需删除后仍有正文（rest 有字）——防吞刻意多空行
 *  （锚点段上的 Enter 不置位，空行连加自由） */
function collapseEnterTail(t: string): string {
        if (!/(<br>[\s\u00A0]*){2,}$/i.test(t)) return t;
        const rest = t.replace(/[\s\u00A0]*<br>$/i, '');
        if (!rest || !/[^\s\u00A0]/i.test(rest.replace(/<br>/gi, ''))) return t;
        return rest;
}

/** 输入/undo 后重建：投影源码 → 重解析 → 重建 → 恢复光标。
 *  光标恢复用【实时光标】（setTimeout 执行时 DOM 已含新字符、光标停在插入文本末尾），
 *  绝不用 lastCaret（输入前旧位置）——否则光标会被"搬回"新字符之前（用户明确禁止光标移动） */
/** rebuild/programEdit 共用：删除/输入后的光标稳定态判定。
 *  块内留存：事件时刻快照偏移（caretAt）落在渲染段范围内（"在块内删/改的"）→ 强制该段
 *  切源码、光标映射进段内——否则 placeCaret 对渲染段只能落段旁（front/back），表现为
 *  "在块内删改任何东西→光标跳出块到块后"。void 段贴边即进的旧规则只救 void，
 *  救不了有内部的块 */
function settleCaretAfterEdit(td: HTMLElement, st: TdState, caretAt: number | null): void {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return;
        const loc = locateStart(td, sel.getRangeAt(0));
        // 问题7：无包裹模式下，颜色/字号/加粗等格式段打字后必须保持渲染态。
        // 原来的块内留存逻辑在下面的 setSegSource 会把段切源码——这是"点进去不出源码、
        // 一改字就出源码"的根因；必须在任何揭示逻辑之前拦截。
        if (st.ctx.noColorFontWrapper && loc.el && isNoWrapSegEl(loc.el)) {
                st.lastSrcSeg = null;
                return;
        }
        if (loc.el && loc.el.dataset.view === 'render' && loc.kind !== 'text' && caretAt != null) {
                const s2 = parseInt(loc.el.dataset.s ?? '0', 10);
                const e2 = parseInt(loc.el.dataset.e ?? '0', 10);
                if (caretAt > s2 && caretAt < e2) {
                        // 块内留存：caretAt 本身就是全 td 源码偏移——切源码后直接放回该偏移。
                        // 不能走 revealSeg 的 innerF 映射：它期望"渲染内容偏移"，会把源码偏移
                        // 再补一次 prefix（如 ** 标记），光标每字累积前窜、攒到越段尾即跳出块外
                        setSegSource(loc.el, loc.el.dataset.src ?? '');
                        st.lastSrcSeg = loc.el;
                        placeSuppressed(td, st, caretAt);
                        return;
                }
        }
        if (st.ctx.noColorFontWrapper && loc.el && isNoWrapSegEl(loc.el)) {
                // 任务10：颜色/字号块永远保持渲染态（块内留存也不揭示包裹）
                st.lastSrcSeg = null;
        } else if (shouldReveal(loc, st.ctx)) {
                revealSeg(td, st, loc.el!, loc);
        } else {
                st.lastSrcSeg = loc.el && loc.el.dataset.view === 'src' ? loc.el : null;
                // 贴邻揭示（2026-11-05）：编辑后光标停在块边缘 → 紧邻的渲染段切源码
                // （rebuild 全渲染后同任务补揭示，避免打字时块闪一帧渲染态）
                hugReveal(td, st, caretNeighborSegs(td, sel.getRangeAt(0)));
        }
}

function scheduleDeferredRebuild(td: HTMLElement, st: TdState): void {
        if (st.deferredRebuildTimer) window.clearTimeout(st.deferredRebuildTimer);
        const remaining = st.imePending && st.lastImeKeyAt != null
                ? Math.max(120, IME_PENDING_MS - (Date.now() - st.lastImeKeyAt))
                : 120;
        st.deferredRebuildTimer = window.setTimeout(() => {
                st.deferredRebuildTimer = null;
                if (!isWysiwyg(td) || !td.isConnected) return;
                if (st.composing || isImeKeyPending(td)) {
                        scheduleDeferredRebuild(td, st);
                        return;
                }
                rebuild(td, st, caretSourceOffset(td) ?? st.queuedCaret);
                notifyInput(td, st);
        }, remaining);
}

function scheduleRebuild(td: HTMLElement, st: TdState, trustSnapshot = true, caretOverride?: number): void {
        // 光标快照必须在【事件时刻】定格——此刻选区刚被输入更新、尚未被浏览器重置。
        // 实测：compEnd 之后到定时器执行之间，浏览器会把选区重置回上次位置，
        // 执行时读"实时光标"拿到的是污染值 → rebuild 光标错位（乱跳主犯）。
        // compEnd 源更特殊：重置发生在其派发过程中，快照本身就不可信 → 用 lastCaret
        //（input 拼字冻结分支持续跟踪，是 compEnd 前最后的正确值）
        const snap = caretOverride ?? (trustSnapshot ? (caretSourceOffset(td) ?? st.lastCaret) : st.lastCaret);
        if (st.rebuildQueued) {
                // 已有重建排队时【不能裸丢】后续快照：同时按多键/快速连打时，多个输入事件
                // 挤在同一帧，只有首字符的快照幸存 → rebuild 用旧快照恢复光标（滞后 1~N 位）
                // → 后续字符被浏览器原生插入到滞后点 → 字符乱序（"新打的字跑到光标前"）。
                // 修复：快照仍按事件时刻更新，rebuild 恒用最后一次输入的位置
                st.queuedCaret = snap;
                return;
        }
        st.rebuildQueued = true;
        st.queuedCaret = snap;
        window.setTimeout(() => {
                st.rebuildQueued = false;
                // 格已被重渲染摘除：没有可重建的东西，更不能再去动文档选区（新格的光标刚放好）
                if (!isWysiwyg(td) || !td.isConnected) {
                        return;
                }
                // 安卓/Windows IME 连续输入：compositionend 排队的重建执行时下一个 composition 可能已开始，
                // 或搜狗等外挂输入法已收到 Process/229 按键（尚未派发 compositionstart）——
                // 此时重写 DOM 会摧毁拼字会话（吞开头 1-3 字母/固化首字母），延后到停顿后再重建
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
                // 问题1：重建完成（字符已进段源码）后通知宿主落盘——语法字符/删除/Enter 等
                // 走重建路径的输入同样"每打一个字符存一次"
                notifyInput(td, st);
        }, 0);
}

/** 块尾换行兜底（2026-10-08 块尾 Enter 攻坚的首修层，机理后经 Playwright 修正）：
 *  桌面 Chromium 的块尾 Enter 形态（选区折回段内+段内预插字面 \n）已由 insertParagraph
 *  的贴边接管路径处理，本函数在该路径上不再触发。保留作安卓 WebView 等未实测内核的
 *  兜底：若变体内核把字面 \n 落在 td 尾（渲染段之后的游离文本），normalizeCellNewlines
 *  的占位规则会按"尾 \n 紧跟正文 → n 个吃 1 个"误吃换行——此处按 td 实况（尾部跳过
 *  空白游离节点后最后一段是渲染段）把尾 \n 等量升级 <br> 再进归一。文字段尾 div 路径、
 *  锚点段 afterBr 分支的判定与结果均不受影响。
 *  仅编辑态重建（wysiwyg）调用；builder 的存盘归一不动（旧版本换行管线铁律） */
export function promoteTailNewlines(td: HTMLElement, src: string): string {
        if (!/\n$/.test(src)) return src;
        const kids = Array.from(td.childNodes);
        for (let i = kids.length - 1; i >= 0; i--) {
                const n = kids[i];
                // 尾部空白游离节点（Chromium 刚插的字面 \n 还在 DOM 里）：跳过往前找
                if (n.nodeType === Node.TEXT_NODE && !(n.textContent ?? '').trim()) continue;
                // 唯一相关的形态：块（渲染段）是内容末尾；文字段/锚点段（view=src）不在此列
                return (n != null && n.instanceOf(HTMLElement)) && n.classList.contains(SEG_CLS) && n.dataset.view === 'render'
                        ? src.replace(/\n+$/, m => '<br>'.repeat(m.length))
                        : src;
        }
        return src;
}



function rebuild(td: HTMLElement, st: TdState, caretOff: number): void {
        if (st.editing) return;
        st.editing = true;
        try {
                // 换行归一：Chromium 在段边界敲 Enter 会产字面换行符（不是 <br>），
                // 各端对尾随换行符的渲染行数不一致（桌面不加行、安卓加一行——“换行后高出一块”）。
                // 持久化语义里换行只有 <br> 一种真身，重建前就地归一，编辑态与存盘永远同域
                let src = normalizeCellNewlines(promoteTailNewlines(td, projectSource(td)));
                // 假行折叠（全平台）：仅"文字删完一整行"（删前光标行有字、现在无字）时清尾占位——
                // 置位见 deleteContentBackward 分支；普通删字/删空行/Enter 一律不动
                if (pendingCollapse) {
                        const mode = pendingCollapse;
                        pendingCollapse = null;
                        if (mode === 'del') src = collapseDelLight(src, caretOff);
                        else src = collapseEnterTail(src);
                }
                enterWysiwyg(td, src, st.ctx);
                // hug 走远恢复配套（2026-11-08）：DOM 已重建，旧段引用全部失效，
                // hug 登记清零（新落点的贴邻揭示由 settle/selectionchange 按需重新登记）
                st.hugged.clear();
                placeSuppressed(td, st, Math.max(0, Math.min(caretOff, src.length)));
                // 光标落在渲染段内部 → 立即切源码（稳定态：光标所在段为源码）；
                // 贴段外边缘不切（settleCaretAfterEdit 统一判定，光标无感原则）；
                // 快照落在渲染段内 → 块内留存（切源码映射进段），杜绝"块内删改→光标跳出"
                // settle 判定实参必须=刚放置的光标位（caretOff）：scheduleRebuild 链内两者
                // 同值行为不变；direct rebuild（点击离开源码段，caretOff=点击处）若用残留的
                // queuedCaret（上次块内编辑的快照）判定，会把光标拉回块内并切源码——表现为
                // "块内按过一次删除后，光标永远无法点到块外（点一下弹回）"（2026-10-14 用户真机实锤）
                settleCaretAfterEdit(td, st, caretOff);
                // 双删外层代码包裹·左移执行（2026-10-24 TA 例证）：删头`的 armed 已定格
                // unwrapShift=x+1（x=内层块单侧包裹数）→ 本次 rebuild（删头删除引发的）落盘
                // 后光标左移 x+1。pw 实测 caretOff=前进位（$ABC$→2、**bold**→3，与 TA 例证
                // 数值一致），左移 x+1 后归 0=删头原位
                if (st.unwrapShift != null) {
                        const sh = st.unwrapShift;
                        st.unwrapShift = undefined;
                        placeSuppressed(td, st, Math.max(0, Math.min(caretOff - sh, src.length)));
                }
        } finally {
                st.editing = false;
        }
}

/** 程序化编辑：投影 → 改源码 → 重建 → 光标落插入/删除点 */
function programEdit(td: HTMLElement, st: TdState, delFrom: number | null, delTo: number | null, insert: string): void {
        if (st.editing) return;
        // 撤销快照（2026-10-24 Ctrl+Alt+Z）：programEdit 独立编辑路径（加粗/接管链/源码域），
        // 无对应 keydown（快捷键在捕获层被拦）——必须自压栈；每次调用=一步，天然不合帧；
        // undo 自身（undoing）跳过；与 keydown 压栈靠 src 去重
        if (!st.undoing) {
                const curSrc = projectSource(td);
                const top = st.undoStack[st.undoStack.length - 1];
                if (!top || top.src !== curSrc) {
                        st.undoStack.push({ src: curSrc, caret: st.lastCaret });
                        if (st.undoStack.length > 50) st.undoStack.shift();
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
                                if (rng) { a = rng.a; b = rng.b; }
                        }
                }
                let next: string;
                let caret: number;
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
                // 光标所在段稳定态（settleCaretAfterEdit 统一判定：块内留存+贴边不切）
                settleCaretAfterEdit(td, st, caret);
        } finally {
                st.editing = false;
        }
        // 问题1：程序化编辑（粘贴/接管/undo 恢复等）同样立即通知落盘
        notifyInput(td, st);
}

/** 焦点恢复空窗的按键截留口（render.ts 加载时接上；默认不截留）。
 *  场景：本格已被重渲染摘除，但内核尚未把焦点归还 body（Chromium 的焦点修正延迟到下一次渲染时机）
 *  ——此时按键仍派发到这个游离 td 上（事件路径不含 document，document 级截留网看不到），会直接丢失。
 *  返回 true = 已截留（调用方须 preventDefault + stopPropagation） */
export const detachedKeySink: { push: (e: KeyboardEvent) => boolean } = { push: () => false };

/** 焦点恢复空窗的按键补发（render.installFocusNet 截留的键，焦点回到格子后逐个补上）。
 *  走 programEdit（投影 → 改源码 → 重建 → 光标落位）：不依赖 beforeinput 接管链的快照时序，
 *  每键独立成步；任一环失效（格已不是编辑态 / 选区不在格内）即停，不硬补。 */
/** 把 imeSink 承接到的整段中文/上屏文本一次性原子插入活动格（避免逐字多次 rebuild 与撤销栈碎片） */
export function insertCommittedText(td: HTMLElement, text: string): boolean {
        if (!text) return false;
        const st = tdStates.get(td);
        if (!st || !isWysiwyg(td) || st.editing || st.composing) return false;
        programEdit(td, st, null, null, text);
        return true;
}

export function replayKeys(td: HTMLElement, keys: string[]): void {
        const st = tdStates.get(td);
        if (!st || !isWysiwyg(td)) return;
        for (const key of keys) {
                if (!isWysiwyg(td) || st.editing || st.composing) break;
                if (key.length === 1) {
                        programEdit(td, st, null, null, key);
                        continue;
                }
                const sel = window.getSelection();
                const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
                if (!r || !td.contains(r.startContainer)) break;
                if (!r.collapsed) {
                        const rr = selectionSourceRange(td);
                        if (rr) programEdit(td, st, rr.a, rr.b, '');
                        continue;
                }
                if (key === 'Enter') {
                        const off = caretSourceOffset(td);
                        if (off != null) programEdit(td, st, off, off, '<br>');
                        continue;
                }
                if (key !== 'Backspace' && key !== 'Delete') continue;
                // 退格/删除：按内核原生路径走（文字节点里就地删 1 字 + input 事件 → 走既有的
                // 删除/折叠/贴邻揭示逻辑）；光标不在文字节点里（段边界等）则不补，保持原行为
                if (r.startContainer.nodeType !== Node.TEXT_NODE) continue;
                const t = r.startContainer as Text;
                const at = r.startOffset;
                if (key === 'Backspace' ? at <= 0 : at >= t.length) continue;
                const cut = key === 'Backspace' ? at - 1 : at;
                t.deleteData(cut, 1);
                const nr = document.createRange();
                nr.setStart(t, cut);
                nr.collapse(true);
                sel!.removeAllRanges();
                sel!.addRange(nr);
                const inputType = key === 'Backspace' ? 'deleteContentBackward' : 'deleteContentForward';
                td.dispatchEvent(typeof InputEvent === 'function'
                        ? new InputEvent('input', { inputType, bubbles: true })
                        : Object.assign(new Event('input', { bubbles: true }), { inputType }));
        }
}

/** Vtable 格内复制/剪切时随剪贴板附带的「源码原文」类型（粘贴时用于图片/内部链接等会变形的内容，见 paste 处理） */
export const VTABLE_SRC_MIME = 'application/x-vtable-source';

/** 选区对应的带格式网页文本（仅作宿主不允许借浏览器复制时的兜底）：克隆选区内容，
 *  只保留结构标签与链接/图片地址，剥掉本插件的内部属性（class、data-*、style、contenteditable…） */
function selectedHtml(range: Range): string {
        const box = createDiv();
        box.appendChild(range.cloneContents());
        for (const el of Array.from(box.querySelectorAll('*'))) {
                for (const attr of Array.from(el.attributes)) {
                        const keep = (el.tagName === 'A' && attr.name === 'href')
                                || (el.tagName === 'IMG' && (attr.name === 'src' || attr.name === 'alt'));
                        if (!keep) el.removeAttribute(attr.name);
                }
        }
        return box.innerHTML;
}

/** 剪贴板里的网页文本 → 单元格源码片段（2026-12-16：粘贴保留加粗等格式）。
 *  解析即剥除脚本类活动元素（parseTrustedHtml），再剥掉样式类属性与内部标记
 *  （class/id/style/事件/data-*…，只留链接地址与图片地址/替代文字）、注释、零宽占位；
 *  块级容器压平成「内容 + 换行」，没有任何属性的空壳 span 拆掉。
 *  不含任何标签（纯文字套壳）或含表格 → 返回空串，按纯文本走原路径（表格粘贴另有专门逻辑） */
export function htmlToSourcePiece(html: string): string {
        if (!html || !/<[a-z][^>]*>/i.test(html) || /<table[\s>]/i.test(html)) return '';
        const body = parseTrustedHtml(html);
        body.querySelectorAll('style, link, meta, title').forEach((n) => n.remove());
        const stripComments = (node: Node): void => {
                for (const child of Array.from(node.childNodes)) {
                        if (child.nodeType === Node.COMMENT_NODE) child.remove();
                        else stripComments(child);
                }
        };
        stripComments(body);
        for (const el of Array.from(body.querySelectorAll('*'))) {
                for (const attr of Array.from(el.attributes)) {
                        const keep = (el.tagName === 'A' && attr.name === 'href')
                                || (el.tagName === 'IMG' && (attr.name === 'src' || attr.name === 'alt'));
                        if (!keep) el.removeAttribute(attr.name);
                }
        }
        for (let round = 0; round < 8; round++) {
                const blocks = Array.from(body.querySelectorAll('div, p, ul, ol, li, h1, h2, h3, h4, h5, h6, blockquote, pre'));
                if (!blocks.length) break;
                for (const el of blocks) el.replaceWith(...Array.from(el.childNodes), createEl('br'));
        }
        for (const el of Array.from(body.querySelectorAll('span'))) {
                if (!el.attributes.length) el.replaceWith(...Array.from(el.childNodes));
        }
        return body.innerHTML.replace(/[\u200B\uFEFF]/g, '').trim();
}

/** 复制/剪切（2026-12-16 重做：用户报「复制带格式的文字粘出来是纯文本」「剪贴板里是整段」，并要求接系统复制粘贴）。
 *  过去本插件自己往剪贴板写「源码形态的纯文本」——格式全丢；盖住整个格式段时连标签一起进了剪贴板。
 *  现在剪贴板交给浏览器原生生成（纯文本 + 带格式网页文本，局部选区也会正确包上外层格式标签）。
 *  不冒泡（宿主与编辑器自己还有复制监听，会另写一份纯文本把格式盖掉），但不阻止默认行为。 */
function handleCopyCut(td: HTMLElement, st: TdState, e: ClipboardEvent, type: 'copy' | 'cut'): void {
        if (!isWysiwyg(td) || st.composing) return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (range.collapsed || !td.contains(range.startContainer)) return;
        e.stopPropagation();
        const rng = selectionSourceRange(td);
        if (!rng) return;
        if (type === 'copy') {
                // 另附「源码原文」类型：图片、内部链接、待办等渲染后会变形的内容，
                // 粘贴到别的格时按它原样还原（见 paste 处理）；其余文本与带格式网页文本由浏览器原生写入。
                // Android WebView 下自定义 MIME 容易被序列化为临时文件流（Obsidian 粘成 [[temp*.plain]]），跳过之
                if (!Platform.isAndroidApp) {
                        try { e.clipboardData?.setData(VTABLE_SRC_MIME, projectSource(td).slice(rng.a, rng.b)); } catch { /* 宿主不支持自定义类型：忽略 */ }
                }
                return;
        }
        // 剪切：删除仍由本插件在源码层完成（浏览器原生剪切会直接删渲染内容，绕开源码造成标签错位）；
        // 剪贴板同样交浏览器原生生成——此刻选区还在，借一次复制（不落盘），之后再删
        e.preventDefault();
        let copied = false;
        try { copied = compatExecCommand(document, 'copy'); } catch { copied = false; }
        if (!copied) {
                // 宿主不允许借浏览器复制时兜底：自己写显示文字（尽力带格式）
                const cd = e.clipboardData;
                const html = selectedHtml(range);
                try { cd?.setData('text/plain', sel.toString() || projectSource(td).slice(rng.a, rng.b)); } catch { /* 忽略 */ }
                if (html) { try { cd?.setData('text/html', html); } catch { /* 忽略 */ } }
        }
        programEdit(td, st, rng.a, rng.b, '');
}
