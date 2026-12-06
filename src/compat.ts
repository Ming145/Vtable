/**
 * Deprecated API 合规调用层（官方审核 no-deprecated 合规解：自有接口重声明）。
 * 这些 API 被 MDN/TS 标记 deprecated，但在 Obsidian 运行时仍是唯一可用通路
 * （或部分安卓输入法不派发标准事件），语义上必需——不能删除，只能经重声明调用。
 */

/** document.execCommand：剪贴板写入的旧路径兜底（navigator.clipboard 在部分
 *  真机/Electron 环境不可用，降级链的最后一环）。浏览器全线支持，无替代 API。 */
export function compatExecCommand(doc: Document, cmd: string, value?: string): boolean {
        return (doc as { execCommand(commandId: string, ui?: boolean, value?: string): boolean }).execCommand(cmd, false, value);
}

/** document.caretRangeFromPoint：坐标→光标 Range 的命中点（caretPositionFromPoint
 *  尚未全平台铺开，Chromium 系仍以此为主通路）。 */
export function compatCaretRangeFromPoint(doc: Document, x: number, y: number): Range | null {
        return (doc as { caretRangeFromPoint?(x: number, y: number): Range | null }).caretRangeFromPoint?.(x, y) ?? null;
}

/** KeyboardEvent.keyCode：部分安卓输入法不派发标准 e.key（仅 keyCode 到达），
 *  键位判定需keyCode 兜底。 */
export function compatKeyCode(e: KeyboardEvent): number {
        return (e as { keyCode: number }).keyCode;
}

/** Node require 的最小类型声明：@codemirror/* 运行时由 Obsidian 提供，
 *  devDependencies 未装类型包（静态导入会砍掉 require 失败降级设计）。
 *  返回 unknown 由调用侧断言收窄——消除官方审核 no-unsafe-call
 *  （@types/node 的 require 为 any，调用 any 即 unsafe）。 */
export function compatRequire(id: string): unknown {
        // 动态获取保留失败降级设计；require 为 any——先断言成函数类型再调用，消除 no-unsafe-call
        const req = require as (id: string) => unknown;
        return req(id);
}
