
/**
 * bar.ts
 * 悬浮格式化工具栏
 * 单元格获得焦点时显示，失焦时隐藏
 * 按钮用 mousedown+preventDefault 保持单元格选区不丢
 */

import {
        VtData, serialize, mergeRight, mergeDown, splitCell,
        insertRow, insertCol, deleteRow, deleteCol,
        noteInsertedRows, noteInsertedCols, toggleWrapTag,
} from './builder';
import { restyleRange, rangeHasFormat, textIndexAt, sourceOffsetAtText } from './inline-style';
import type { InlineFmt } from './inline-style';
import type { SelOps, SelOpKind, FocusShift } from './sel';
import { compatExecCommand } from './compat';
import { t } from './i18n';
import { setIcon } from 'obsidian';
import {
        isWysiwyg, selectionSourceRange, placeCaretAtSourceOffset, caretSourceOffset,
        setRangeAtSourceOffsets,
} from './wysiwyg';

export class Toolbar {
        readonly el: HTMLElement;
        private cell: HTMLElement | null = null;
        private data: VtData | null = null;
        private cellR = 0;
        private cellC = 0;
        private onCommit: ((s: string) => void) | null = null;
        /** 按新 grid 源码重投聚焦格段 DOM（render.ts 提供；浮窗文本类操作后 DOM 与数据闭环用）。
         *  问题2/3：第三个参数给出处理后应保留的文字选区（源码偏移），render 侧直接登记——
         *  焦点在弹出条输入框里时文档选区不保证读得回来，不能只靠 DOM 选区传递 */
        private syncCell: ((r: number, c: number, sel?: { a: number; b: number } | null) => void) | null = null;
        private flushCell: (() => void) | null = null;
        private onConvertToMd: (() => void) | null = null;
        private onConvertToHtml: (() => void) | null = null;
        private selOps: SelOps | null = null;
        /** 问题6：新增行列时写入的 RC 默认尺寸（由渲染上下文提供） */
        private defaultColWidth = 120;
        private defaultRowHeight = 28;
        /** 问题7：工具条按键 mousedown 时抢在焦点转移前保存格内文字选区（源码偏移） */
        private savedTextSel: { a: number; b: number } | null = null;
        /** 问题6：字号滑条拖动期间的基准——首次套用时记下当时的源码、选区（sel=false 为整格）
         *  与折叠光标，之后每个刻度都从同一份基准重算（不在上一次结果上叠加）；
         *  滑动会话结束（点到滑区外 / 切格 / 浮窗收起）即作废 */
        private sizeBase: { src: string; a: number; b: number; sel: boolean; caret: number | null } | null = null;
        /** 滑条最近一次预览的字号 */
        private sizeLast = 0;
        /** 滑动会话的数据通道（render.ts 提供）：queueInput = 这一刻的值已进 grid、安排一次节流落盘
         *  （与逐字输入同一条通道：停顿 300ms 落盘、连滑不停满 1000ms 也落）；flushInput = 立刻落盘
         *  （松手 / 弹出条关闭）。没有这两个通道时滑条只预览不落盘 */
        private queueInput: (() => void) | null = null;
        private flushInput: (() => void) | null = null;
        /** 仅把当前编辑格 DOM 投影进内存 grid（不触发 flushCell 的 replaceRange 整表重建） */
        private projectCell: (() => void) | null = null;
        /** 最近一次由 touchstart 触发按钮动作的时间戳（防止随后合成的 mousedown 二次切换格式） */
        private lastTouchActAt = 0;
        /** 弹出条因点击工具条自身（别的按钮 / 触发按钮）而关闭后，把焦点交还它引用的格子 */
        private refocusCell: ((r: number, c: number, sel: { a: number; b: number } | null) => void) | null = null;
        /** 触发按钮刚把弹出条点关：紧随其后的 mousedown 不得再把它点开（pointerdown 先于 mousedown 收条） */
        private reopenGuard: { kind: 'size' | 'color'; until: number } | null = null;
        /** 所有工具条按钮按下时统一调用：焦点还没离开 td 时保存文字选区 */
        private captureTextSel() {
                this.savedTextSel = null;
                if (this.cell && isWysiwyg(this.cell)) {
                        // 非折叠选区 → 记区间；折叠光标 → 记 a === b 的退化区间（弹出条关闭后光标归位用）
                        const sr = selectionSourceRange(this.cell);
                        if (sr) this.savedTextSel = sr;
                        else {
                                const off = caretSourceOffset(this.cell);
                                if (off != null) this.savedTextSel = { a: off, b: off };
                        }
                }
                document.body.dataset.vtBarClick = '1';
                window.setTimeout(() => { delete document.body.dataset.vtBarClick; }, 250);
        }
        /** 绑定工具条按钮：移动端在 touchstart 就 preventDefault 并同步执行，避免 Android WebView
         *  在合成 mousedown 之前先 blur 单元格/清选区；桌面端仍走 mousedown。 */
        private bindBarBtn(btn: HTMLElement, onPress: () => void, captureSel = true) {
                const run = () => {
                        if (captureSel) this.captureTextSel();
                        else {
                                document.body.dataset.vtBarClick = '1';
                                window.setTimeout(() => { delete document.body.dataset.vtBarClick; }, 250);
                        }
                        onPress();
                };
                btn.addEventListener('touchstart', (e) => {
                        e.preventDefault();
                        this.lastTouchActAt = Date.now();
                        run();
                }, { passive: false });
                btn.addEventListener('mousedown', (e) => {
                        e.preventDefault();
                        if (Date.now() - this.lastTouchActAt < 500) return;
                        run();
                });
        }
        /** 是否可走原地更新通道（只重投本格 DOM + 标记 pendingDirty 延迟落盘，不触发整表重建） */
        private canEditInPlace(): boolean {
                return !!(this.queueInput && this.cell && this.cell.isConnected && isWysiwyg(this.cell));
        }
        /** 浮窗当前引用的格（render.ts 判定"焦点在本表浮窗的弹出条上"时用） */
        get cellEl(): HTMLElement | null {
                return this.cell;
        }
        /** 弹出条（颜色 / 字号）是否有开着的 */
        get popupOpen(): boolean {
                return !!(this.sizeStrip || this.colorStrip);
        }
        /** 浮窗当前引用格的坐标（render.ts 重渲染后判断"弹出条还属于这一格"用） */
        get cellRC(): { r: number; c: number } | null {
                return this.cell ? { r: this.cellR, c: this.cellC } : null;
        }
        /** 按钮按下时保存的格内选区 / 光标（源码偏移）；a === b 表示折叠光标 */
        getSavedSel(): { a: number; b: number } | null {
                return this.savedTextSel;
        }
        /** 单格结构操作待消费的聚焦修正（bug2：光标跟随原格） */
        private focusShift: FocusShift | null = null;
        private animated = false;
        private animatedTimer: number | null = null;
        /** 任务8：底浮条模式（官方风格 + 横滑查看更多） */
        private bottomBar = false;
        /** 任务10：颜色/字号无包裹模式 */
        private noWrapper = true;
        /** 任务10：C/A 弹出条（重建时销毁） */
        private colorStrip: HTMLElement | null = null;
        private sizeStrip: HTMLElement | null = null;
        /** 窗口缩放跟随（2026-10-18：窗口大小/位置改变后浮窗留在旧视口坐标偏离正中间） */
        private onWinResize = () => {
                if (this.el.style.display !== 'none') this.reposition();
        };

        constructor() {
                this.el = document.body.createDiv({ cls: 'vt-bar' });
                this.el.style.display = `none`;
                this.buildRows();
                window.addEventListener('resize', this.onWinResize);
                document.addEventListener('pointerdown', this.onOutsidePointerDown, true);
        }

        /** 滑动会话只在"点到滑区之外"时结束（用户令 2026-12-05：无论滑几下都不消失，点到滑条之外
         *  的任何一个位置才收）。弹出条打开期间，文档内任何 pointerdown 只要不在弹出条上就收掉它——
         *  包括再点一次触发按钮、点工具条上的别的按钮、点表格、点表外。收之前把已预览的值落盘。
         *  点的是工具条自身时把焦点交还格子：按钮的 mousedown 紧随其后，它读的格内选区必须已经有效 */
        private onOutsidePointerDown = (e: PointerEvent) => {
                if (!this.sizeStrip && !this.colorStrip) return;
                const t = e.target as Node | null;
                if (!t) return;
                if (this.sizeStrip?.contains(t) || this.colorStrip?.contains(t)) return;
                const inBar = this.el.contains(t);
                const kind = this.sizeStrip ? 'size' : 'color';
                const trig = (t.instanceOf(Element) ? t.closest<HTMLElement>('[data-vt-trigger]') : null);
                if (inBar && trig?.dataset.vtTrigger === kind) this.reopenGuard = { kind, until: Date.now() + 400 };
                const r = this.cellR, c = this.cellC;
                const sel = this.savedTextSel;
                const cellAlive = !!this.cell && this.cell.isConnected;
                // 落盘推迟一拍：此刻还在 pointerdown 的派发里，同步提交会让宿主当场换掉表格 DOM，
                // 轮到表格自己的"表外点击"登记时宿主已不在文档里——它就自摘监听、不登记了，
                // 随后重渲染的焦点恢复会把焦点抢回表格。先让登记跑完
                this.closePopups({ deferFlush: true });
                if (inBar && cellAlive) this.refocusCell?.(r, c, sel);
        };

        /* ===== 构建两行 ===== */

        /** 语言切换/模式切换后重建按钮 */
        rebuild(options?: { bottomBar?: boolean; noWrapper?: boolean }) {
                if (options?.bottomBar !== undefined) this.bottomBar = options.bottomBar;
                if (options?.noWrapper !== undefined) this.noWrapper = options.noWrapper;
                this.closePopups();
                this.el.empty();
                this.el.toggleClass('vt-bottom-bar', this.bottomBar);
                this.el.toggleClass('vt-bar', !this.bottomBar);
                this.buildRows();
        }

        /** 由插件根据设置调用（onload 与设置变更时） */
        setBottomBar(enabled: boolean) {
                if (this.bottomBar === enabled) return;
                this.rebuild({ bottomBar: enabled });
        }

        setNoWrapper(enabled: boolean) {
                if (this.noWrapper === enabled) return;
                this.rebuild({ noWrapper: enabled });
        }

        /** 问题6：新增行列的 RC 默认尺寸（设置面板变更时同步） */
        setDefaultSizes(colWidth: number, rowHeight: number) {
                this.defaultColWidth = colWidth;
                this.defaultRowHeight = rowHeight;
        }

        private buildRows() {
                if (this.bottomBar) {
                        this.buildBottomBar();
                        return;
                }
                // 第一行：B I A- A+ | 拆 合↓ 合→
                // 字号（2026-11-14 重写）：A- / A+ 与 B / I 走同一条包裹通道，只负责在
                // 选区两侧写入 <small> / <big>，渲染与持久化交给既有 HTML 管线，不做任何
                // 字号计算/内联样式/DOM 直改
                const row1 = this.el.createDiv({ cls: 'vt-bar-row' });
                const fmtDefs: Array<[string, string, string]> = [
                        ['B', t('加粗', 'Bold'), 'b'],
                        ['I', t('斜体', 'Italic'), 'i'],
                ];
                for (const [label, hint, tag] of fmtDefs) {
                        const btn = row1.createEl('button', { cls: 'vt-bar-btn', text: label });
                        btn.title = hint;
                        this.bindBarBtn(btn, () => this.wrap(tag));
                }
                // 任务10：A- → C（颜色）、A+ → A（字号），均带半透明圆角弹出条
                const cBtn = row1.createEl('button', { cls: 'vt-bar-btn vt-bar-color-btn', text: 'C' });
                cBtn.dataset.vtTrigger = 'color'; // 触发按钮身份（弹出条"外点即收"的收尾用；底浮条的同款按钮靠它识别）
                cBtn.title = t('文字颜色', 'Text color');
                this.bindBarBtn(cBtn, () => this.toggleColorStrip(cBtn));
                const aBtn = row1.createEl('button', { cls: 'vt-bar-btn vt-bar-size-btn', text: 'A' });
                aBtn.dataset.vtTrigger = 'size';
                aBtn.title = t('文字大小', 'Text size');
                this.bindBarBtn(aBtn, () => this.toggleSizeStrip(aBtn));
                row1.createSpan({ cls: 'vt-bar-sep' });

                // 拆分按钮
                const splitBtn = row1.createEl('button', { cls: 'vt-bar-btn', text: t('拆', 'SP') });
                splitBtn.title = t('拆分单元格', 'Split cell');
                this.bindBarBtn(splitBtn, () => this.structOp('split', splitCell), false);

                // 有选区时「合↓/合→」都按 6b 整块合并（不分方向）
                const mergeDefs: Array<[string, string, (g: VtData['rows'], r: number, c: number) => void]> = [
                        [t('合↓', 'M↓'), t('向下合并单元格', 'Merge down'), mergeDown],
                        [t('合→', 'M→'), t('向右合并单元格', 'Merge right'), mergeRight],
                ];
                for (const [label, hint, fn] of mergeDefs) {
                        const btn = row1.createEl('button', { cls: 'vt-bar-btn', text: label });
                        btn.title = hint;
                        this.bindBarBtn(btn, () => this.structOp('merge', fn), false);
                }

                // 第二行：＋行 ＋列 －行 －列 MD H5
                const row2 = this.el.createDiv({ cls: 'vt-bar-row' });
                const opDefs: Array<[string, SelOpKind, string, (g: VtData['rows'], r: number, c: number) => void]> = [
                        [t('＋行', '+R'), 'insRowBelow', t('下方插入行', 'Insert row below'), (g, r) => insertRow(g, r)],
                        [t('＋列', '+C'), 'insColRight', t('右侧插入列', 'Insert column right'), (g, _r, c) => insertCol(g, c)],
                        [t('－行', '-R'), 'delRows',     t('删除本行', 'Delete row'),           (g, r) => deleteRow(g, r)],
                        [t('－列', '-C'), 'delCols',     t('删除本列', 'Delete column'),        (g, _r, c) => deleteCol(g, c)],
                ];
                for (const [label, kind, hint, fn] of opDefs) {
                        const btn = row2.createEl('button', { cls: 'vt-bar-btn', text: label });
                        btn.title = hint;
                        this.bindBarBtn(btn, () => this.structOp(kind, fn), false);
                }
                row2.createSpan({ cls: 'vt-bar-sep' });

                const mdBtn = row2.createEl('button', { cls: 'vt-bar-btn', text: 'MD' });
                mdBtn.title = t('转换为 markdown 表格', 'Convert to Markdown table');
                this.bindBarBtn(mdBtn, () => {
                        const convert = this.onConvertToMd;
                        this.hide();
                        if (convert) convert();
                }, false);

                const htmlBtn = row2.createEl('button', { cls: 'vt-bar-btn', text: 'H5' });
                htmlBtn.title = t('转换为 HTML 表格', 'Convert to HTML table');
                this.bindBarBtn(htmlBtn, () => {
                        const convert = this.onConvertToHtml;
                        this.hide();
                        if (convert) convert();
                }, false);
        }

        /* ===== 任务10：C（颜色）/ A（字号）弹出条 ===== */
        private closePopups(options?: { deferFlush?: boolean }) {
                // 滑动会话结束（点到滑区外 / 切格 / 浮窗收起）：每一刻的值都已进 grid 并排了节流落盘，
                // 这里把最后一次立刻落盘，不留半截。引用格已脱离 DOM（表格被重建 / 切视图）时不提交：
                // 那是最旧实例的数据，由 render 侧的布局变化钩子兜底落盘。
                // deferFlush（表外点击的 pointerdown 派发中）：落盘推迟一拍，理由见 onOutsidePointerDown
                if (this.sizeBase && this.data && this.cell?.isConnected) {
                        const flush = this.flushInput;
                        if (options?.deferFlush) window.setTimeout(() => flush?.(), 0);
                        else flush?.();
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
        private markPopupOpen() {
                document.body.dataset.vtPopupOpen = '1';
        }

        /** 弹出条定位：按钮上方居中，固定定位防代码块容器裁剪 */
        private placeStrip(strip: HTMLElement, anchor: HTMLElement) {
                const r = anchor.getBoundingClientRect();
                strip.style.left = `${Math.round(r.left + r.width / 2 - strip.offsetWidth / 2)}px`;
                strip.style.top = `${Math.round(r.top - strip.offsetHeight - 8)}px`;
        }

        private toggleColorStrip(anchor: HTMLElement) {
                if (this.colorStrip) { this.closePopups(); return; }
                if (this.reopenGuard?.kind === 'color' && Date.now() < this.reopenGuard.until) return; // 刚被触发按钮点关
                this.closePopups();
                this.markPopupOpen();
                const strip = document.body.createDiv({ cls: 'vt-c-strip' });
                this.colorStrip = strip;
                const presets = ['#e74c3c', '#3498db', '#2ecc71'];
                for (const color of presets) {
                        const sw = strip.createDiv({ cls: 'vt-c-swatch' });
                        sw.style.background = color;
                        sw.title = color;
                        sw.addEventListener('touchstart', (e) => {
                                e.preventDefault();
                                this.applyTextColor(color);
                                this.closePopups();
                        }, { passive: false });
                        sw.addEventListener('mousedown', (e) => {
                                e.preventDefault();
                                this.applyTextColor(color);
                                this.closePopups();
                        });
                }
                const input = strip.createEl('input', { cls: 'vt-c-input' });
                input.type = 'text';
                input.placeholder = '#Rrggbb';
                const dot = strip.createDiv({ cls: 'vt-c-dot' });
                dot.title = t('应用颜色', 'Apply color');
                dot.addEventListener('touchstart', (e) => {
                        e.preventDefault();
                        const v = input.value.trim();
                        if (v && CSS.supports('color', v)) this.applyTextColor(v);
                        this.closePopups();
                }, { passive: false });
                dot.addEventListener('mousedown', (e) => {
                        e.preventDefault();
                        const v = input.value.trim();
                        if (v && CSS.supports('color', v)) this.applyTextColor(v);
                        this.closePopups();
                });
                input.addEventListener('keydown', (e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                                const v = input.value.trim();
                                if (v && CSS.supports('color', v)) this.applyTextColor(v);
                                this.closePopups();
                        }
                });
                // 只吞掉非输入控件的 mousedown（色块/圆点点击不走默认焦点）；
                // 输入框与滑条必须保留默认行为，否则无法点击输入和拖动滑块
                strip.addEventListener('mousedown', (e) => {
                        if ((e.target as HTMLElement)?.closest?.('input')) return;
                        e.preventDefault();
                });
                this.placeStrip(strip, anchor);
                window.requestAnimationFrame(() => strip.addClass('vt-strip-in'));
                input.focus();
        }

        private toggleSizeStrip(anchor: HTMLElement) {
                if (this.sizeStrip) { this.closePopups(); return; }
                if (this.reopenGuard?.kind === 'size' && Date.now() < this.reopenGuard.until) return; // 刚被触发按钮点关
                this.closePopups();
                this.markPopupOpen();
                const strip = document.body.createDiv({ cls: 'vt-a-strip' });
                this.sizeStrip = strip;
                const current = this.currentFontSize();
                const slider = strip.createEl('input', { cls: 'vt-a-slider' });
                slider.type = 'range';
                slider.min = '10';
                slider.max = '32';
                slider.step = '1';
                slider.value = `${current}`;
                const label = strip.createSpan({ cls: 'vt-a-label', text: `${current}px` });
                // 滑动会话（用户令 2026-12-05）：每一刻都改数据并渲染——值进 grid、本格按新字号重投、
                // 走逐字输入同一条节流落盘通道（停顿 300ms 落盘；一直滑不停，满 1000ms 也落一次）。
                // 松手（change）不收滑条：无论滑几下它都在，点到滑区之外才消失（见 onOutsidePointerDown）；
                // 松手只是把最后的值立刻落盘
                slider.addEventListener('input', () => {
                        label.textContent = `${slider.value}px`;
                        this.applyFontSize(parseInt(slider.value, 10), false);
                });
                slider.addEventListener('change', () => {
                        label.textContent = `${slider.value}px`;
                        this.applyFontSize(parseInt(slider.value, 10), true);
                });
                // 只吞掉非输入控件的 mousedown（色块/圆点点击不走默认焦点）；
                // 输入框与滑条必须保留默认行为，否则无法点击输入和拖动滑块
                strip.addEventListener('mousedown', (e) => {
                        if ((e.target as HTMLElement)?.closest?.('input')) return;
                        e.preventDefault();
                });
                this.placeStrip(strip, anchor);
                window.requestAnimationFrame(() => strip.addClass('vt-strip-in'));
        }

        /** 当前字号（从 td 计算样式或源码 <big>/<small> 栈推得），供滑条反映状态 */
        private currentFontSize(): number {
                const td = this.cell;
                if (!td) return 14;
                const size = parseFloat(window.getComputedStyle(td).fontSize);
                return Number.isFinite(size) ? Math.max(10, Math.min(32, Math.round(size))) : 14;
        }

        /** 应用文字颜色：仅覆盖原有 <span style="color:..."> 包裹，不动其它样式块 */
        private applyTextColor(color: string) {
                if (this.canEditInPlace()) {
                        this.projectCell?.();
                        if (this.applyInline('color', color, 'preview')) this.queueInput?.();
                        return;
                }
                this.applyInline('color', color);
        }

        /** 应用字号：每个刻度都从首次记下的原始基准（源码 + 选区）重算，不在上一次结果上叠加。
         *  final=false（拖动中）→ 改数据 + 渲染本格 + 安排节流落盘；final=true（松手）→ 同上并立刻落盘 */
        private applyFontSize(size: number, final: boolean) {
                const ok = this.applyInline('font-size', `${size}px`, 'preview', true);
                if (!ok) return;
                this.sizeLast = size;
                if (final) this.flushInput?.();
                else this.queueInput?.();
        }

        /** 当前生效的格内文字选区（源码偏移）：优先 DOM 实时选区，其次按钮按下时保存的快照。
         *  折叠光标的快照 a === b，由 selectionOrWhole 判为"无选区"。 */
        private currentTextSel(): { a: number; b: number } | null {
                const td = this.cell;
                if (!td || !isWysiwyg(td)) return this.savedTextSel;
                return selectionSourceRange(td) ?? this.savedTextSel;
        }

        /** 本次操作的范围：有格内文字选区 → 选区（sel 非空）；否则 → 整格 [0, len)（sel 为 null）。
         *  base 给出时（滑条拖动中）沿用它的范围。 */
        private selectionOrWhole(
                cd: { t: string },
                base: { a: number; b: number; sel: boolean } | null,
        ): { a: number; b: number; sel: { a: number; b: number } | null } {
                if (base) return { a: base.a, b: base.b, sel: base.sel ? { a: base.a, b: base.b } : null };
                const sr = this.currentTextSel();
                if (sr && sr.b > sr.a && sr.a >= 0 && sr.b <= cd.t.length) return { a: sr.a, b: sr.b, sel: sr };
                return { a: 0, b: cd.t.length, sel: null };
        }

        /** restyleRange 的结果落地：写 grid → 重投本格 → 把文字选区 / 折叠光标放回原处。
         *  选区留在原文字上（不折叠到末尾）：用户可以接着对同一段叠加 / 切换其它格式；
         *  提交引起的整表重渲染之后，由 render.ts 的 pendingFocusRestore 按同样的偏移把选区恢复回来。
         *  整格操作时光标按"文字序号"映射（caretOff 是 src 里的源码偏移）——包裹标签的增删
         *  不改文字，直接沿用旧源码偏移会落进标签里（光标跳格首）。 */
        private settleRestyle(
                res: { out: string; inner: { a: number; b: number } },
                sel: { a: number; b: number } | null,
                caretOff: number | null,
                src: string,
        ): void {
                if (!this.data) return;
                const cd = this.data.rows[this.cellR]?.[this.cellC];
                if (!cd) return;
                cd.t = res.out;
                // 重投（DOM 与 grid 闭环）；有文字选区 → 把处理后的选区交给 render 侧登记
                const keep: { a: number; b: number } | null = sel ? { a: res.inner.a, b: res.inner.b } : null;
                this.syncCell?.(this.cellR, this.cellC, keep);
                if (keep) this.savedTextSel = keep; // 焦点在弹出条输入框时，后续操作以它为选区
                const td = this.cell;
                if (!td || !isWysiwyg(td)) return;
                if (keep) setRangeAtSourceOffsets(td, keep.a, keep.b);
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
        private applyInline(
                prop: 'color' | 'font-size',
                value: string,
                mode: 'commit' | 'preview' = 'commit',
                fromBase = false,
        ): boolean {
                if (!this.data || !this.onCommit) return false;
                if (mode === 'commit') this.flushCell?.();
                const td = this.cell;
                const cd = this.data.rows[this.cellR]?.[this.cellC];
                if (!cd) return false;
                const base = fromBase ? this.sizeBase : null;
                const { a, b, sel } = this.selectionOrWhole(cd, base);
                // 整格套用：记下折叠光标在"当时源码"里的偏移，落地时按文字序号映射到新源码
                const src = base ? base.src : cd.t;
                const caretOff = (!sel && td && isWysiwyg(td)) ? (base ? base.caret : caretSourceOffset(td)) : null;
                if (mode === 'preview' && !base) {
                        this.sizeBase = { src, a, b, sel: !!sel, caret: caretOff };
                }
                const res = restyleRange(src, a, b, { kind: 'prop', prop }, 'add', value);
                if (!res) return false;
                this.settleRestyle(res, sel, caretOff, src);
                if (mode !== 'commit') return true;
                this.sizeBase = null;
                this.sizeLast = 0;
                this.flushCell?.(); // 登记光标 / 选区偏移，提交后重渲染据此恢复
                this.onCommit(serialize(this.data));
                return true;
        }

        /** 任务8：底部工具栏（贴近 Obsidian 官方底栏：单行图标、可横滑、外缘形状同浮窗） */
        private buildBottomBar() {
                type Action = { icon?: string; label: string; hint: string; run: () => void; trigger?: 'color' | 'size' };
                const fmt = (tag: string, icon: string, hint: string): Action => ({
                        icon, label: tag, hint, run: () => this.wrap(tag),
                });
                const acts: Action[] = [
                        fmt('b', 'bold', t('加粗', 'Bold')),
                        fmt('i', 'italic', t('斜体', 'Italic')),
                        { icon: 'palette', label: 'C', hint: t('文字颜色', 'Text color'), trigger: 'color', run: () => this.toggleColorStrip(this.el.querySelector('.vt-bar-color-btn') ?? this.el) },
                        { icon: 'type', label: 'A', hint: t('文字大小', 'Text size'), trigger: 'size', run: () => this.toggleSizeStrip(this.el.querySelector('.vt-bar-size-btn') ?? this.el) },
                        { label: t('拆', 'SP'), hint: t('拆分单元格', 'Split cell'), run: () => this.structOp('split', splitCell) },
                        { label: t('合↓', 'M↓'), hint: t('向下合并单元格', 'Merge down'), run: () => this.structOp('merge', mergeDown) },
                        { label: t('合→', 'M→'), hint: t('向右合并单元格', 'Merge right'), run: () => this.structOp('merge', mergeRight) },
                        { label: t('＋行', '+R'), hint: t('下方插入行', 'Insert row below'), run: () => this.structOp('insRowBelow', (g, r) => insertRow(g, r)) },
                        { label: t('＋列', '+C'), hint: t('右侧插入列', 'Insert column right'), run: () => this.structOp('insColRight', (g, _r, c) => insertCol(g, c)) },
                        { label: t('－行', '-R'), hint: t('删除本行', 'Delete row'), run: () => this.structOp('delRows', (g, r) => deleteRow(g, r)) },
                        { label: t('－列', '-C'), hint: t('删除本列', 'Delete column'), run: () => this.structOp('delCols', (g, _r, c) => deleteCol(g, c)) },
                        {
                                icon: 'table', label: 'MD', hint: t('转换为 markdown 表格', 'Convert to Markdown table'),
                                run: () => { const convert = this.onConvertToMd; document.body.dataset.vtBarClick = '1'; this.hide(); if (convert) convert(); window.setTimeout(() => { delete document.body.dataset.vtBarClick; }, 200); },
                        },
                        {
                                icon: 'code', label: 'H5', hint: t('转换为 HTML 表格', 'Convert to HTML table'),
                                run: () => { const convert = this.onConvertToHtml; document.body.dataset.vtBarClick = '1'; this.hide(); if (convert) convert(); window.setTimeout(() => { delete document.body.dataset.vtBarClick; }, 200); },
                        },
                ];
                for (const act of acts) {
                        const btn = this.el.createEl('button', { cls: 'vt-bar-btn vt-bottom-btn', text: act.icon ? '' : act.label });
                        btn.title = act.hint;
                        if (act.trigger) btn.dataset.vtTrigger = act.trigger;
                        if (act.icon) setIcon(btn, act.icon);
                        this.bindBarBtn(btn, () => act.run());
                }
        }

        /** 执行结构操作：有选区 → 按选区批量执行；无选区 → 单格（原有行为 + 光标位置保持）。
         *  kind = null：纯单格文本类操作（字号族），选区路径已由调用方自行处理 */
        private structOp(kind: SelOpKind | null, fn: (g: VtData['rows'], r: number, c: number) => void) {
                if (kind && this.selActive()) {
                        this.selOps![kind]();
                        return;
                }
                if (!this.data || !this.onCommit) return;
                this.flushCell?.();
                const g = this.data.rows;
                const commit = this.onCommit;
                const r = this.cellR;
                const c = this.cellC;
                // 各操作的聚焦格位移（表格按钮都相对聚焦格操作）
                const shifts: Partial<Record<SelOpKind, FocusShift>> = {
                        insRowBelow: { dr: 0 },                       // 行插在聚焦行下方 → 聚焦行不动
                        insColRight: { dc: 0 },                       // 列插在聚焦列右侧 → 聚焦列不动
                        delRows: { dr: -1, resetCaret: true },        // 聚焦行被删 → 落到上一行
                        delCols: { dc: -1, resetCaret: true },        // 聚焦列被删 → 落到左一列
                        merge: { resetCaret: true },                  // 合并后内容变化 → 光标落格首
                };
                this.focusShift = (kind ? shifts[kind] : undefined) ?? null;
                // 问题6：新增行/列时同步 RC 尺寸数组，新行/列取设置里的默认宽高
                if (kind === 'insRowBelow') noteInsertedRows(this.data, r + 1, 1, this.defaultRowHeight);
                if (kind === 'insColRight') noteInsertedCols(this.data, c + 1, 1, this.defaultColWidth);
                fn(g, r, c);
                // 文本类操作只改 grid 不动 td——离焦投影把旧 DOM 写回会覆盖 grid 新值
                // （加粗/斜体不保存的根因），立即按新源码重投聚焦格，DOM 与数据闭环
                this.syncCell?.(r, c);
                commit(serialize(this.data));
                this.focusShift = null; // commit 闭包已消费；异常路径兜底清空
        }

        /** 提交闭包消费聚焦修正（一次性） */
        consumeFocusShift(): FocusShift | null {
                const s = this.focusShift;
                this.focusShift = null;
                return s;
        }

        /** bug1：浮窗引用的单元格已脱离 DOM（重渲染/切标签页）时立即隐藏，防止幽灵浮窗 */
        hideIfStale() {
                if (this.cell && !this.cell.isConnected) this.hide();
        }

        /** 浮窗当前是否正为该格显示（pointerdown 自愈判定用：焦点在格但浮窗已丢的场景） */
        shownFor(cell: HTMLElement | null): boolean {
                return this.cell === cell && this.el.style.display !== 'none';
        }

        /** 富文本格式：有选区 → 逐格整块包裹；B / I → 按格内文字选区（无选区 = 整格）做切换；
         *  其它 tag 走原有整格包裹通道。
         *  单格不再走 execCommand：其 DOM 修改会被 wysiwyg 源码投影丢弃（加粗/斜体不保存），
         *  改与选区批量同语义直接改 grid 源码，经 commit 重渲染后持久化。
         *  字号复用本通道：tag = 'small' / 'big'，只写包裹标签，不涉及字号数值与内联样式 */
        private wrap(tag: string) {
                if (this.selActive()) {
                        this.selOps!.wrapTag(tag);
                        return;
                }
                if (tag === 'b' || tag === 'i') {
                        this.toggleTag(tag);
                        return;
                }
                // 格内文字选区（2026-10-31）：只处理选中片段，不整格。DOM 域包标签必丢
                // （text 段投影只认文本、render 段投影走 dataset.src 快照），必须在源码域
                // 拼接后经 syncCell 重投 + commit 持久化——与整格 structOp 同构
                const td = this.cell;
                if (td && isWysiwyg(td) && this.data) {
                        const inPlace = this.canEditInPlace();
                        if (inPlace) this.projectCell?.();
                        else this.flushCell?.(); // 非原地路径先收未投影输入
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
                                                // 原地更新 + 标记脏值延迟落盘：避免触发整表 replaceRange 重建导致 Android 退出编辑态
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
                        if (cd) cd.t = toggleWrapTag(cd.t, tag);
                });
        }

        /** 问题3：B / I 是切换键。范围内（格内文字选区；没选文字 = 整格）每个字都已带该格式
         *  （`<b>` / `<strong>` 或 `**` / `__`；斜体同理）→ 再点一下取消；否则加上。
         *  取消时跨界包裹在选区边界处分段：`<b>bold</b>` 选 ol → `<b>b</b>ol<b>d</b>`。
         *  处理后文字选区原样保留，再点一次同一个键就是反向切换。 */
        private toggleTag(tag: 'b' | 'i') {
                if (!this.data) return;
                const inPlace = this.canEditInPlace();
                // 关键修复：editing 态下调用 flushCell() 会在 pendingDirty 为真时直接触发整表重建，
                // 导致 Android 点 B/I 时立刻跳出编辑态且丢失格式；改走 projectCell + 原地重投 + queueInput。
                if (inPlace) this.projectCell?.();
                else this.flushCell?.();
                const td = this.cell;
                const cd = this.data.rows[this.cellR]?.[this.cellC];
                if (!cd) return;
                const { a, b, sel } = this.selectionOrWhole(cd, null);
                if (b <= a) return;
                const fmt: InlineFmt = { kind: 'tag', tag };
                const mode = rangeHasFormat(cd.t, a, b, fmt) ? 'remove' : 'add';
                const res = restyleRange(cd.t, a, b, fmt, mode);
                if (!res || res.out === cd.t) return;
                const caretOff = (!sel && td && isWysiwyg(td)) ? caretSourceOffset(td) : null;
                this.settleRestyle(res, sel, caretOff, cd.t);
                if (inPlace) {
                        this.queueInput?.();
                        return;
                }
                this.flushCell?.(); // 幂等投影 + 登记选区 / 光标偏移
                this.onCommit?.(serialize(this.data));
        }

        private selActive(): boolean {
                return !!this.selOps && this.selOps.rects.length > 0;
        }

        /* ===== 显示/隐藏/定位 ===== */

        show(
                cell: HTMLElement,
                data: VtData,
                r: number,
                c: number,
                onCommit: (s: string) => void,
                flushCell: () => void,
                onConvertToMd: () => void,
                onConvertToHtml: () => void,
                selOps: SelOps | null = null,
                syncCell: (r: number, c: number, sel?: { a: number; b: number } | null) => void = () => {},
                queueInput: (() => void) | null = null,
                flushInput: (() => void) | null = null,
                refocusCell: ((r: number, c: number, sel: { a: number; b: number } | null) => void) | null = null,
                projectCell: (() => void) | null = null,
        ) {
                // 弹出条只属于打开它的那一格：引用格换了（切格 / 选框换锚点格）就收掉，不让它套到别的格上
                if (this.cell !== cell) this.closePopups();
                this.attach(cell, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell);
                // 问题7：换格/重新聚焦时清掉上次工具条点击保存的选区，避免误套到新格
                this.savedTextSel = null;
                this.present();
        }

        /** 重渲染后把浮窗接到同一格的新 td 上。焦点还在弹出条上（字号滑条会话中触发了重渲染）时不能
         *  走 show：show 会因"引用格换了"收掉弹出条、清掉保存的选区，正在滑的会话就断了。这里原样
         *  保留弹出条 / 保存的选区 / 拖动基准，只把引用格与回调换成新实例的；弹出条已不在时等同 show */
        rebind(
                cell: HTMLElement,
                data: VtData,
                r: number,
                c: number,
                onCommit: (s: string) => void,
                flushCell: () => void,
                onConvertToMd: () => void,
                onConvertToHtml: () => void,
                selOps: SelOps | null = null,
                syncCell: (r: number, c: number, sel?: { a: number; b: number } | null) => void = () => {},
                queueInput: (() => void) | null = null,
                flushInput: (() => void) | null = null,
                refocusCell: ((r: number, c: number, sel: { a: number; b: number } | null) => void) | null = null,
                projectCell: (() => void) | null = null,
        ) {
                const keep = this.popupOpen && this.cellR === r && this.cellC === c;
                if (!keep) {
                        this.show(cell, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell);
                        return;
                }
                this.attach(cell, data, r, c, onCommit, flushCell, onConvertToMd, onConvertToHtml, selOps, syncCell, queueInput, flushInput, refocusCell, projectCell);
                if (this.el.style.display === 'none') this.present();
                else this.scheduleRepositionRetries();
        }

        /** 把浮窗接到某一格上（引用 + 回调），不碰显示状态、弹出条与保存的选区 */
        private attach(
                cell: HTMLElement,
                data: VtData,
                r: number,
                c: number,
                onCommit: (s: string) => void,
                flushCell: () => void,
                onConvertToMd: () => void,
                onConvertToHtml: () => void,
                selOps: SelOps | null,
                syncCell: (r: number, c: number, sel?: { a: number; b: number } | null) => void,
                queueInput: (() => void) | null,
                flushInput: (() => void) | null,
                refocusCell: ((r: number, c: number, sel: { a: number; b: number } | null) => void) | null,
                projectCell: (() => void) | null,
        ) {
                this.cell = cell;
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
        private present() {
                // 如果 hide() 的延时重置尚未触发，取消它（说明仍在表格内切换）
                if (this.animatedTimer !== null) {
                        window.clearTimeout(this.animatedTimer);
                        this.animatedTimer = null;
                }

                const animate = !this.animated;
                if (!this.prepareVisible(animate)) return;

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
        private prepareVisible(animate: boolean): boolean {
                this.el.style.transition = `none`;
                this.el.style.visibility = `hidden`;
                this.el.style.display = `flex`;
                this.el.style.transform = animate ? 'scale(0.8) translateY(6px)' : 'scale(1) translateY(0)';
                this.el.style.opacity = animate ? '0.7' : '1';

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
        private scheduleRepositionRetries() {
                window.requestAnimationFrame(() => this.reposition());
                window.setTimeout(() => this.reposition(), 0);
                window.setTimeout(() => this.reposition(), 120);
        }

        hide() {
                this.closePopups();
                this.el.style.transform = ``;
                this.el.style.opacity = ``;
                this.el.setCssProps({ display: 'none' });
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

                // 延时重置动画标记：若短时间内再次 show（表格内切单元格），取消此计时器
                if (this.animatedTimer !== null) window.clearTimeout(this.animatedTimer);
                this.animatedTimer = window.setTimeout(() => {
                        this.animated = false;
                        this.animatedTimer = null;
                }, 400);
        }

        private reposition(): boolean {
                const scroller = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .cm-scroller');
                if (!scroller) return false;
                const sRect = scroller.getBoundingClientRect();
                if (sRect.width <= 0 || sRect.height <= 0) return false;

                let w = this.el.offsetWidth || 280;

                // 移动端直接用 scroller 居中（无 gutter，更稳定）
                // 桌面端用 cm-content 排除行号区域
                const isMobile = document.body.classList.contains('is-mobile') || document.body.classList.contains('is-tablet');
                const hRef = isMobile
                        ? scroller
                        : (scroller.querySelector('.cm-content') as HTMLElement) ?? scroller;
                const hRect = hRef.getBoundingClientRect();
                const refRect = hRect.width > 50 ? hRect : sRect;

                // 底浮条：宽度按内容收缩（按钮居中、右侧不留白），超出可用宽度时封顶并横滑
                const avail = Math.max(160, refRect.width - 16);
                // 问题4：底浮条必须先清掉上一次写入的固定宽度再量自然宽度——offsetWidth 读回的
                // 就是上次写进去的值，编辑区曾变窄（分栏 / 布局过渡期）时量到的小值会一直留着，
                // 左右明明有空也被压成一条。清掉再量 = 每次都按当前内容宽度来
                if (this.bottomBar) {
                        this.el.setCssProps({ width: '' });
                        w = this.el.offsetWidth || 280;
                }
                const barW = this.bottomBar ? Math.min(avail, w) : w;
                const left = Math.max(8, Math.min(
                        refRect.left + (refRect.width - barW) / 2,
                        window.innerWidth - barW - 8,
                ));
                this.el.style.position = `fixed`;
                this.el.style.left = `${left}px`;
                this.el.style.width = this.bottomBar ? `${Math.round(barW)}px` : '';
                if (this.bottomBar) {
                        // 任务8：底浮条贴在编辑区底部（外轮廓与浮窗同款），横向溢出可滑动
                        this.el.style.top = `${Math.max(sRect.top, sRect.bottom - this.el.offsetHeight - 12)}px`;
                } else {
                        // bug13：顶缘钳制——表格滚到视口顶部时浮窗不得压在 Obsidian 顶部条之上
                        const topBar = document.querySelector<HTMLElement>('.top-bar, .titlebar, .app-toolbar');
                        const minTop = topBar ? topBar.getBoundingClientRect().bottom + 4 : 8;
                        this.el.style.top = `${Math.max(minTop, sRect.top + sRect.height * 0.8)}px`;
                }
                // 降到 Obsidian 菜单层，避免盖过顶栏/弹出层
                this.el.style.zIndex = `var(--layer-menu, 65)`;
                return true;
        }

        /* ===== 文本格式化 ===== */

        private exec(cmd: string, value?: string) {
                compatExecCommand(document, cmd, value);
        }

        destroy() {
                if (this.animatedTimer !== null) window.clearTimeout(this.animatedTimer);
                window.removeEventListener('resize', this.onWinResize);
                document.removeEventListener('pointerdown', this.onOutsidePointerDown, true);
                this.el.remove();
        }
}
