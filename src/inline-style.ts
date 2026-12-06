/**
 * inline-style.ts — 源码域「选区局部格式」引擎（问题2 / 问题3）
 *
 * 单元格源码是「行内 HTML 标签 + markdown 标记」的混排文本。对格内文字选区 [a, b) 做
 * 格式增删必须在源码域完成，且要处理四类情况：
 *  0. 跨过选区边界的 markdown 标记（`**` `*` …）先整体换成等价 HTML——标记靠成对的
 *     星号 / 下划线，在它们中间断开重接会产生连排（`**a *b* c**` 在 b 前断开 → `*******`），
 *     CommonMark 本身就解析不了；HTML 标签分段无歧义；
 *  1. 选区跨界：起点 / 终点落在某个包裹（<span> / <b> …）内部 → 在边界处把该包裹断开
 *     再重接（原块分段），保证 [a, b) 成为一个不被任何包裹跨过的完整区间；
 *  2. 去重：区间内已带同格式的包裹先摘掉（避免嵌套重复）；md 的 `***` 只摘一半时留残标记，
 *     <span> 只摘目标属性、其余属性保留；
 *  3. 收尾：合并相邻同样式的包裹、清掉空包裹，消除分段带来的人工碎片。
 *
 * 偏移全部按源码字符计（标签与 md 标记都占源码位）。
 */

export type InlineFmt =
        | { kind: 'prop'; prop: 'color' | 'font-size' }
        | { kind: 'tag'; tag: 'b' | 'i' };

interface Ctor {
        kind: 'html' | 'md';
        /** html：标签名（小写）；md：标记原文（`**` `*` `***` `__` `_` `___` `~~` `==`） */
        tag: string;
        open: string;
        close: string;
        /** html 标签的 style 值（无则 null） */
        style: string | null;
        /** 起始标签 / 标记在源码中的偏移——同一包裹的身份标识 */
        at: number;
}

type Tok =
        | { t: 'text'; s: number; e: number }
        | { t: 'code'; s: number; e: number }
        | { t: 'void'; s: number; e: number }
        | { t: 'open'; s: number; e: number; c: Ctor }
        | { t: 'close'; s: number; e: number; kind: 'html' | 'md'; tag: string };

const VOID_TAGS = new Set(['br', 'img', 'hr', 'input', 'wbr', 'area', 'base', 'col', 'embed', 'source', 'track']);

const isAlnum = (ch: string | undefined): boolean => !!ch && /[0-9A-Za-z]/.test(ch);
const isSpace = (ch: string | undefined): boolean => !!ch && /\s/.test(ch);

/** `s[i] === '<'`：返回 `>` 之后的偏移（引号内的 `>` 不算），找不到返回 -1 */
function tagEnd(s: string, i: number): number {
        let quote = '';
        for (let j = i + 1; j < s.length; j++) {
                const ch = s[j];
                if (quote) {
                        if (ch === quote) quote = '';
                        continue;
                }
                if (ch === '"' || ch === "'") quote = ch;
                else if (ch === '>') return j + 1;
        }
        return -1;
}

/** 从栈顶往下找同名包裹的下标；找不到返回 -1 */
function findCtor(stack: Ctor[], kind: 'html' | 'md', tag: string): number {
        for (let i = stack.length - 1; i >= 0; i--) {
                const c = stack[i];
                if (c && c.kind === kind && c.tag === tag) return i;
        }
        return -1;
}

/** 闭合 token：弹到对应包裹（含其上未闭合的，容错畸形嵌套） */
function applyClose(stack: Ctor[], kind: 'html' | 'md', tag: string): void {
        const idx = findCtor(stack, kind, tag);
        if (idx >= 0) stack.length = idx;
}

/**
 * 位置 i 处是否为 markdown 定界符，是则返回标记原文。
 * 配对规则：`**` `__` `~~` `==` `***` `___` 简单开合；
 * 单个 `*` / `_` 按两侧字符判断能否开 / 合（避免把 `a * b`、`snake_case` 当斜体）。
 */
function mdMarkerAt(s: string, i: number, stack: Ctor[]): string | null {
        const ch = s[i];
        if (ch !== '*' && ch !== '_' && ch !== '~' && ch !== '=') return null;
        const prev = s[i - 1];
        const three = s.slice(i, i + 3);
        if (three === '***' || three === '___') {
                if (findCtor(stack, 'md', three) >= 0) return three;
                return i + 3 < s.length && !isSpace(s[i + 3]) ? three : null;
        }
        const two = s.slice(i, i + 2);
        if (two === '**' || two === '__' || two === '~~' || two === '==') {
                if (findCtor(stack, 'md', two) >= 0) return two;
                return i + 2 < s.length && !isSpace(s[i + 2]) ? two : null;
        }
        if (ch === '~' || ch === '=') return null;
        if (findCtor(stack, 'md', ch) >= 0) return isSpace(prev) ? null : ch; // 已开：前面不是空白就当闭合
        if (ch === '*') return i + 1 < s.length && !isSpace(s[i + 1]) ? ch : null;
        // `_` 不允许词内开
        if (isAlnum(prev) || i + 1 >= s.length || isSpace(s[i + 1])) return null;
        return ch;
}

/** 把整段源码切成 token；各 token 顺序铺满，不重叠不遗漏 */
function tokenize(s: string): Tok[] {
        const toks: Tok[] = [];
        const stack: Ctor[] = [];
        let i = 0;
        let textStart = 0;
        const flushText = (end: number) => {
                if (end > textStart) toks.push({ t: 'text', s: textStart, e: end });
        };
        while (i < s.length) {
                const ch = s[i];
                if (ch === '<' && /^[a-zA-Z/!]/.test(s[i + 1] ?? '')) {
                        const e = tagEnd(s, i);
                        if (e > 0) {
                                flushText(i);
                                const raw = s.slice(i, e);
                                if (s[i + 1] === '/') {
                                        const tag = /^<\/\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(raw)?.[1]?.toLowerCase() ?? '';
                                        toks.push({ t: 'close', s: i, e, kind: 'html', tag });
                                        applyClose(stack, 'html', tag);
                                } else if (s[i + 1] === '!') {
                                        toks.push({ t: 'void', s: i, e }); // 注释 / doctype
                                } else {
                                        const tag = /^<\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(raw)?.[1]?.toLowerCase() ?? '';
                                        if (VOID_TAGS.has(tag) || /\/\s*>$/.test(raw)) {
                                                toks.push({ t: 'void', s: i, e });
                                        } else {
                                                const sm = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(raw);
                                                const style = sm ? (sm[1] ?? sm[2] ?? '') : null;
                                                const c: Ctor = { kind: 'html', tag, open: raw, close: `</${tag}>`, style, at: i };
                                                toks.push({ t: 'open', s: i, e, c });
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
                if (ch === '`') {
                        let k = 0;
                        while (s[i + k] === '`') k++;
                        let j = i + k;
                        let found = -1;
                        while (j < s.length) {
                                if (s[j] === '`') {
                                        let k2 = 0;
                                        while (s[j + k2] === '`') k2++;
                                        if (k2 === k) {
                                                found = j + k;
                                                break;
                                        }
                                        j += k2;
                                } else j++;
                        }
                        if (found > 0) {
                                // 行内代码：整段一个 token，内部不认任何定界
                                flushText(i);
                                toks.push({ t: 'code', s: i, e: found });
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
                        const idx = findCtor(stack, 'md', marker);
                        if (idx >= 0) {
                                toks.push({ t: 'close', s: i, e: i + marker.length, kind: 'md', tag: marker });
                                stack.length = idx;
                        } else {
                                const c: Ctor = { kind: 'md', tag: marker, open: marker, close: marker, style: null, at: i };
                                toks.push({ t: 'open', s: i, e: i + marker.length, c });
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

/** 位置 pos 处仍然打开着的包裹（外 → 内） */
function stackAt(s: string, pos: number): Ctor[] {
        const stack: Ctor[] = [];
        for (const tk of tokenize(s)) {
                if (tk.s >= pos) break;
                if (tk.t === 'open') stack.push(tk.c);
                else if (tk.t === 'close') applyClose(stack, tk.kind, tk.tag);
        }
        return stack;
}

/** markdown 标记 → 等价 HTML */
function mdHtml(tag: string): { open: string; close: string } | null {
        switch (tag) {
                case '**': case '__': return { open: '<b>', close: '</b>' };
                case '*': case '_': return { open: '<i>', close: '</i>' };
                case '***': case '___': return { open: '<b><i>', close: '</i></b>' };
                case '~~': return { open: '<s>', close: '</s>' };
                case '==': return { open: '<mark>', close: '</mark>' };
                default: return null;
        }
}

/** 跨过选区边界（在 a 或 b 处仍打开）的 markdown 包裹 → 整体换成等价 HTML，返回换算后的 (源码, a, b)。
 *  没有此类包裹返回 null。选区端点是文字位置，不会落在被替换的标记里。 */
function convertStraddlingMd(
        src: string, a: number, b: number,
): { out: string; a: number; b: number } | null {
        const wanted = new Set<number>();
        for (const c of [...stackAt(src, a), ...stackAt(src, b)]) {
                if (c.kind === 'md') wanted.add(c.at);
        }
        if (!wanted.size) return null;
        const subs = new Map<number, string>(); // token 起始偏移 → 替换文本
        const stack: Ctor[] = [];
        for (const tk of tokenize(src)) {
                if (tk.t === 'open') stack.push(tk.c);
                else if (tk.t === 'close') {
                        const idx = findCtor(stack, tk.kind, tk.tag);
                        if (idx < 0) continue;
                        const c = stack[idx];
                        if (c.kind === 'md' && wanted.has(c.at)) {
                                const h = mdHtml(c.tag);
                                if (h) {
                                        subs.set(c.at, h.open);
                                        subs.set(tk.s, h.close);
                                }
                        }
                        stack.length = idx;
                }
        }
        if (!subs.size) return null;
        let out = '';
        let delta = 0;
        let pa = a;
        let pb = b;
        let mappedA = false;
        let mappedB = false;
        for (const tk of tokenize(src)) {
                // 不晚于本 token 起点的端点：此前的替换已全部计入 delta
                if (!mappedA && a <= tk.s) {
                        pa = a + delta;
                        mappedA = true;
                }
                if (!mappedB && b <= tk.s) {
                        pb = b + delta;
                        mappedB = true;
                }
                const rep = subs.get(tk.s);
                if (rep !== undefined) {
                        out += rep;
                        delta += rep.length - (tk.e - tk.s);
                } else out += src.slice(tk.s, tk.e);
        }
        if (!mappedA) pa = a + delta;
        if (!mappedB) pb = b + delta;
        return { out, a: pa, b: pb };
}

/** 该包裹是否提供目标格式（HTML 标签或 markdown 标记任一来源） */
function provides(c: Ctor, fmt: InlineFmt): boolean {
        if (fmt.kind === 'tag') {
                if (c.kind === 'html') return fmt.tag === 'b' ? c.tag === 'b' || c.tag === 'strong' : c.tag === 'i' || c.tag === 'em';
                return fmt.tag === 'b' ? c.tag === '**' || c.tag === '__' || c.tag === '***' || c.tag === '___'
                        : c.tag === '*' || c.tag === '_' || c.tag === '***' || c.tag === '___';
        }
        return c.kind === 'html' && c.tag === 'span' && !!c.style && new RegExp(`(?:^|;)\\s*${fmt.prop}\\s*:`).test(c.style);
}

/** 摘掉目标格式后，这个包裹的起 / 止该改写成什么（null＝整个去掉） */
function residual(c: Ctor, fmt: InlineFmt): { open: string; close: string } | null {
        if (c.kind === 'md') {
                // `***x***` 只摘粗体 → 留 `*x*`；只摘斜体 → 留 `**x**`
                if (fmt.kind === 'tag' && c.tag.length === 3) {
                        const rest = fmt.tag === 'b' ? c.tag.slice(2) : c.tag.slice(0, 2);
                        return { open: rest, close: rest };
                }
                return null;
        }
        if (fmt.kind !== 'prop' || c.tag !== 'span' || !c.style) return null;
        const kept = c.style
                .split(';')
                .map(d => d.trim())
                .filter(d => d && (d.split(':')[0] ?? '').trim().toLowerCase() !== fmt.prop);
        if (!kept.length) return null;
        return { open: `<span style="${kept.join('; ')}">`, close: '</span>' };
}

/** 区间内容（自身配平）内：摘掉所有带目标格式的包裹，其余原样保留 */
function unwrapTarget(content: string, fmt: InlineFmt): string {
        let out = '';
        const stack: { c: Ctor; drop: boolean }[] = [];
        for (const tk of tokenize(content)) {
                if (tk.t === 'open') {
                        const hit = provides(tk.c, fmt);
                        stack.push({ c: tk.c, drop: hit });
                        if (hit) {
                                const r = residual(tk.c, fmt);
                                if (r) out += r.open;
                        } else out += tk.c.open;
                } else if (tk.t === 'close') {
                        const top = stack.pop();
                        if (top && top.drop) {
                                const r = residual(top.c, fmt);
                                if (r) out += r.close;
                        } else out += content.slice(tk.s, tk.e);
                } else {
                        out += content.slice(tk.s, tk.e);
                }
        }
        return out;
}

/**
 * 收尾：相邻同样式包裹合并（去掉中间的 close+open）、空包裹删除。
 * marks 是若干源码偏移（包裹区间两端 + 内部文字两端），随删除同步平移。
 * 每轮只做一处改动后重扫，最多 60 轮。
 */
function tidy(s: string, marks: number[]): { out: string; marks: number[] } {
        let out = s;
        let pts = marks.slice();
        for (let pass = 0; pass < 60; pass++) {
                const toks = tokenize(out);
                const stack: Ctor[] = [];
                let cut: [number, number] | null = null;
                for (let i = 0; i < toks.length && !cut; i++) {
                        const tk = toks[i];
                        if (tk.t === 'open') {
                                const nx = toks[i + 1];
                                if (nx && nx.t === 'close' && nx.kind === tk.c.kind && nx.tag === tk.c.tag && nx.s === tk.e) {
                                        cut = [tk.s, nx.e]; // 空包裹
                                } else stack.push(tk.c);
                        } else if (tk.t === 'close') {
                                const top = stack.pop();
                                const nx = toks[i + 1];
                                if (top && nx && nx.t === 'open' && nx.s === tk.e && nx.c.kind === top.kind
                                        && nx.c.tag === top.tag && nx.c.open === top.open) {
                                        cut = [tk.s, nx.e]; // 相邻同样式 → 去掉中间的 close+open
                                }
                        }
                }
                if (!cut) break;
                const d1 = cut[0];
                const d2 = cut[1];
                const map = (p: number) => (p <= d1 ? p : p >= d2 ? p - (d2 - d1) : d1);
                pts = pts.map(map);
                out = out.slice(0, d1) + out.slice(d2);
        }
        return { out, marks: pts };
}

/** 源码偏移 → 它之前的"文字单位数"：标签 / md 标记不计，文字与实体按字面字符计，换行 / 图片各计 1 */
export function textIndexAt(src: string, off: number): number {
        let n = 0;
        for (const tk of tokenize(src)) {
                if (tk.s >= off) break;
                if (tk.t === 'text' || tk.t === 'code') n += Math.min(tk.e, off) - tk.s;
                else if (tk.t === 'void') n += 1;
        }
        return n;
}

/** textIndexAt 的逆：第 n 个文字单位之后对应的源码偏移。
 *  行内格式的增删不改文字——先用 textIndexAt 记下光标的文字序号，再用本函数换算到新源码，
 *  光标就不会因为包裹标签的增删而错位 */
export function sourceOffsetAtText(src: string, n: number): number {
        let acc = 0;
        for (const tk of tokenize(src)) {
                if (tk.t === 'text' || tk.t === 'code') {
                        const len = tk.e - tk.s;
                        if (acc + len >= n) return tk.s + (n - acc);
                        acc += len;
                } else if (tk.t === 'void') {
                        if (acc + 1 >= n) return tk.e;
                        acc += 1;
                }
        }
        return src.length;
}

/**
 * 选区 [a, b) 内的每一个文字是否都已带该格式（HTML 标签或 markdown 标记任一来源）。
 * 区间内没有文字（只有图片 / 换行 / 行内代码）时返回 false。
 */
export function rangeHasFormat(s: string, a: number, b: number, fmt: InlineFmt): boolean {
        if (!(a >= 0 && b > a && b <= s.length)) return false;
        const stack: Ctor[] = [];
        let sawText = false;
        for (const tk of tokenize(s)) {
                if (tk.s >= b) break;
                if (tk.t === 'open') {
                        stack.push(tk.c);
                        continue;
                }
                if (tk.t === 'close') {
                        applyClose(stack, tk.kind, tk.tag);
                        continue;
                }
                if (tk.t !== 'text') continue; // 换行 / 图片 / 行内代码不参与
                const lo = Math.max(a, tk.s);
                const hi = Math.min(b, tk.e);
                if (hi <= lo || !s.slice(lo, hi).trim()) continue;
                if (!stack.some(c => provides(c, fmt))) return false;
                sawText = true;
        }
        return sawText;
}

/**
 * 对源码 src 的文字选区 [a, b) 加 / 去一种行内格式。
 * 返回：
 *  - out：新源码
 *  - range：处理后的区间在新源码中的位置（加：新包裹整体；去：摘掉包裹后的文字区间）
 *  - inner：区间内部文字的位置（不含包裹标签）——用于应用后把文字选区原样留在那里，
 *    用户可以接着对同一段文字叠加 / 切换其它格式
 * 参数非法返回 null。
 */
export function restyleRange(
        src0: string,
        a0: number,
        b0: number,
        fmt: InlineFmt,
        mode: 'add' | 'remove',
        value = '',
): { out: string; range: { a: number; b: number }; inner: { a: number; b: number } } | null {
        if (!(a0 >= 0 && b0 > a0 && b0 <= src0.length)) return null;
        // 0) 跨界的 markdown 包裹先转 HTML（见文件头）
        const conv = convertStraddlingMd(src0, a0, b0);
        const src = conv ? conv.out : src0;
        const a = conv ? conv.a : a0;
        const b = conv ? conv.b : b0;
        const stackA = stackAt(src, a);
        const stackB = stackAt(src, b);
        // 1) 边界分段：先 b 后 a（a 在 b 之前，偏移不受 b 处插入影响）
        const closesB = [...stackB].reverse().map(c => c.close).join('');
        const opensB = stackB.map(c => c.open).join('');
        let out = src.slice(0, b) + closesB + opensB + src.slice(b);
        const closesA = [...stackA].reverse().map(c => c.close).join('');
        const opensA = stackA.map(c => c.open).join('');
        out = out.slice(0, a) + closesA + opensA + out.slice(a);
        const rs = a + closesA.length;
        const re = b + closesA.length + opensA.length + closesB.length;
        // 2) 区间内容 = 重接的开标签 + 原文 + 断开的闭标签；摘掉其中带目标格式的包裹
        const content = unwrapTarget(out.slice(rs, re), fmt);
        // 3) 两端都跨过选区、且与目标格式无关的包裹：只包核心，再按原次序套回去
        let common = 0;
        while (common < stackA.length && common < stackB.length
                && stackA[common]!.kind === stackB[common]!.kind && stackA[common]!.at === stackB[common]!.at) common++;
        const kept = stackA.slice(0, common).filter(c => !provides(c, fmt));
        const kOpens = kept.map(c => c.open).join('');
        const kCloses = [...kept].reverse().map(c => c.close).join('');
        let core = content;
        if (kOpens && content.startsWith(kOpens) && content.endsWith(kCloses)) {
                core = content.slice(kOpens.length, content.length - kCloses.length);
        }
        // 4) 加：包裹核心；去：什么都不包
        const wrapOpen = fmt.kind === 'prop' ? `<span style="${fmt.prop}: ${value}">` : `<${fmt.tag}>`;
        const wrapClose = fmt.kind === 'prop' ? '</span>' : `</${fmt.tag}>`;
        const head = kOpens + (mode === 'add' ? wrapOpen : '');
        const tail = (mode === 'add' ? wrapClose : '') + kCloses;
        const newRange = head + core + tail;
        out = out.slice(0, rs) + newRange + out.slice(re);
        // 5) 合并 / 清空，并平移各标记点
        const t = tidy(out, [rs, rs + head.length, rs + head.length + core.length, rs + newRange.length]);
        const m = t.marks;
        const ra = m[0] ?? rs;
        const rb = m[3] ?? ra;
        const innerA = Math.max(ra, Math.min(m[1] ?? ra, rb));
        const innerB = Math.max(innerA, Math.min(m[2] ?? innerA, rb));
        return { out: t.out, range: { a: ra, b: rb }, inner: { a: innerA, b: innerB } };
}
