import type { Node, NodeArray, SourceFile } from 'typescript/ast'
import type { API, CreateSourceFileOptions, Program, Checker, Symbol, Type } from 'typescript/sync'
import { factory, NodeFlags, SyntaxKind, TokenFlags } from 'typescript/ast'
import * as tsAst from 'typescript/ast'

export type NodeFactory = any
export type TransformationContext = {
  factory: NodeFactory
  // TypeScript 7 exposes parsing on API rather than Program; pass the API parser explicitly.
  createSourceFile?: (fileName: string, sourceText: string, options?: CreateSourceFileOptions) => tsAst.SourceFile
}
export type VisitResult<T extends Node | undefined = Node | undefined> = T | readonly Exclude<T, undefined>[] | undefined
export type Visitor = (node: Node) => VisitResult
export type SourceTransformer = (sourceFile: tsAst.SourceFile) => tsAst.SourceFile
export type TransformerFactory = (context: TransformationContext) => (sourceFile: tsAst.SourceFile) => tsAst.SourceFile
export type TransformerTsApi<T extends Record<string, any> = Record<string, never>> = Omit<typeof tsAst, 'visitEachChild' | 'visitNode'> & T & {
  visitEachChild<TNode extends Node> (node: TNode, visitor: Visitor, context?: unknown): TNode
  visitNode (node: Node, visitor: Visitor, test?: unknown): Node | undefined
}

export interface SyntheticComment {
  kind: number
  text: string
  leading: boolean
  hasTrailingNewLine: boolean
  [key: string]: unknown
}

const syntheticCommentsByNode = new WeakMap<Node, SyntheticComment[]>()
type SourceLayoutKind = 'binary' | 'conditional' | 'case' | 'default'
type SourceLayoutGap = { before: string; after: string }
interface SourceLineBreakLayout {
  kind: SourceLayoutKind
  gaps: SourceLayoutGap[]
}

const sourceLineBreakLayoutByNode = new WeakMap<Node, SourceLineBreakLayout>()
const sourceLineBreakLayoutByPath = new Map<string, SourceLineBreakLayout>()

function sourceLineBreakLayoutKey (node: Node): string | undefined {
  if (node.pos < 0 || node.end < node.pos) return undefined
  try {
    const sourceFile = node.getSourceFile() as any
    const sourcePath = sourceFile.path ?? sourceFile.fileName
    return typeof sourcePath === 'string' ? `${sourcePath}:${node.kind}:${node.pos}:${node.end}` : undefined
  } catch {
    return undefined
  }
}

export function getSyntheticComments (node: Node): SyntheticComment[] | undefined {
  return syntheticCommentsByNode.get(node)
}

export function setSyntheticComments (node: Node, comments: SyntheticComment[]): void {
  syntheticCommentsByNode.set(node, comments)
}

function getTokenGap (text: string, base: number, leftEnd: number, right: Node, tokenKind: number): SourceLayoutGap | undefined {
  const start = leftEnd - base
  const end = right.pos - base
  if (start < 0 || end < start || end > text.length) return undefined
  const between = text.slice(start, end)
  const scanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, between)
  if (scanner.scan() !== tokenKind) return undefined
  const rightStart = right.pos - base
  const rightEnd = right.end - base
  const rightText = text.slice(rightStart, rightEnd)
  const rightScanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, rightText)
  rightScanner.scan()
  return {
    before: between.slice(0, scanner.getTokenStart()),
    after: between.slice(scanner.getTokenEnd()) + rightText.slice(0, rightScanner.getTokenStart())
  }
}

function createSourceLineBreakLayout (node: Node, text: string, base: number): SourceLineBreakLayout | undefined {
  if (tsAst.isBinaryExpression(node)) {
    const gap = getTokenGap(text, base, node.left.end, node.right, node.operatorToken.kind)
    return gap && { kind: 'binary', gaps: [gap] }
  }
  if (tsAst.isConditionalExpression(node)) {
    const questionGap = getTokenGap(text, base, node.condition.end, node.whenTrue, node.questionToken.kind)
    const colonGap = getTokenGap(text, base, node.whenTrue.end, node.whenFalse, node.colonToken.kind)
    return questionGap && colonGap && { kind: 'conditional', gaps: [questionGap, colonGap] }
  }
  if (tsAst.isCaseClause(node) && node.statements.length > 0) {
    const colonGap = getTokenGap(text, base, node.expression.end, node.statements[0]!, tsAst.SyntaxKind.ColonToken)
    return colonGap && { kind: 'case', gaps: [colonGap] }
  }
  if (tsAst.isDefaultClause(node) && node.statements.length > 0) {
    const start = node.pos - base
    const end = node.statements[0]!.pos - base
    if (start >= 0 && end >= start && end <= text.length) {
      const between = text.slice(start, end)
      const scanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, between)
      let token = scanner.scan()
      while (token !== tsAst.SyntaxKind.EndOfFile) {
        if (token === tsAst.SyntaxKind.ColonToken) {
          const right = node.statements[0]!
          const rightStart = right.pos - base
          const rightText = text.slice(rightStart, right.end - base)
          const rightScanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, rightText)
          rightScanner.scan()
          return {
            kind: 'default',
            gaps: [{
              before: '',
              after: between.slice(scanner.getTokenEnd()) + rightText.slice(0, rightScanner.getTokenStart())
            }]
          }
        }
        token = scanner.scan()
      }
    }
  }
  return undefined
}

export function captureSourceLineBreakLayout (sourceNode: Node, copied: Node, sourceText: string): void {
  if (sourceNode.pos < 0 || sourceNode.end < sourceNode.pos) return
  const layout = createSourceLineBreakLayout(sourceNode, sourceText, sourceNode.pos)
  if (layout) {
    sourceLineBreakLayoutByNode.set(sourceNode, layout)
    sourceLineBreakLayoutByNode.set(copied, layout)
    const key = sourceLineBreakLayoutKey(sourceNode)
    if (key) sourceLineBreakLayoutByPath.set(key, layout)
  }
}

export function getSourceLineBreakLayout (node: Node): SourceLineBreakLayout | undefined {
  const layout = sourceLineBreakLayoutByNode.get(node)
  if (layout) return layout
  const key = sourceLineBreakLayoutKey(node)
  return key ? sourceLineBreakLayoutByPath.get(key) : undefined
}

function preserveSourceLineBreakLayout<T> (updated: T, original: Node): T {
  const layout = getSourceLineBreakLayout(original)
  if (!layout) return updated
  const node = Array.isArray(updated) ? updated[0] : updated
  if (node && typeof node === 'object') sourceLineBreakLayoutByNode.set(node as Node, layout)
  return updated
}

/** TypeScript 7.1 exposes node ranges as readonly and does not provide a range setter. */
export function setNodeTextRange<T extends Node | NodeArray<Node>> (node: T, pos: number, end: number): T {
  for (const [key, value] of [['pos', pos], ['end', end]] as const) {
    if (Object.getOwnPropertyDescriptor(node, key)?.writable) {
      ;(node as any)[key] = value
    } else {
      Object.defineProperty(node, key, { value, writable: true, configurable: true })
    }
  }
  return node
}

export function preserveNumericLiteralText (sourceFile: SourceFile): SourceFile {
  const visit = (node: Node): Node => {
    if (tsAst.isNumericLiteral(node) && node.pos >= 0 && node.end >= 0) {
      const rawText = node.getText(sourceFile)
      const scanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, rawText)
      if (scanner.scan() === tsAst.SyntaxKind.FirstLiteralToken &&
          scanner.scan() === tsAst.SyntaxKind.EndOfFile &&
          Number(rawText.replace(/_/g, '')) === Number(node.text) &&
          rawText !== node.text) {
        return preserveNodeMetadata(tsAst.factory.createNumericLiteral(rawText, tsAst.TokenFlags.None), node)
      }
    }
    return preserveNodeMetadata(tsAst.visitEachChild(node, visit), node)
  }
  return tsAst.visitNode(sourceFile, visit) as SourceFile
}

export function normalizeSyntheticRanges (sourceFile: tsAst.SourceFile): void {
  const syntheticPosition = sourceFile.text.length
  const setRange = (node: Node, position: number): void => {
    setNodeTextRange(node, position, position)
    node.forEachChild(child => setRange(child, position), nodes => {
      setNodeTextRange(nodes, position, position)
      for (const child of nodes) setRange(child, position)
    })
  }
  const visit = (node: Node): void => {
    // Keep synthesized address arithmetic together; the RC printer wraps `+` tokens
    // when their ranges are normalized to the end of the source file.
    if (tsAst.isBinaryExpression(node) &&
        node.operatorToken.kind === tsAst.SyntaxKind.PlusToken &&
        node.operatorToken.pos < 0) {
      const position = node.left.end >= 0 ? node.left.end : 0
      setNodeTextRange(node.operatorToken, position, position)
      setRange(node.right, position)
    }
    if (node.pos < 0) {
      setNodeTextRange(node, syntheticPosition, syntheticPosition)
    }
    node.forEachChild(visit, nodes => {
      if (nodes.pos < 0) {
        const sourcePosition = nodes.reduce<number | undefined>((position, child) => (
          child.pos >= 0 ? Math.min(position ?? child.pos, child.pos) : position
        ), undefined)
        const position = sourcePosition ?? syntheticPosition
        setNodeTextRange(nodes, position, syntheticPosition)
      }
      for (const child of nodes) visit(child)
    })
  }
  visit(sourceFile)
}

export function findPrintedSnippet (code: string, snippet: string, from = 0): number {
  const isWord = (char: string | undefined) => char !== undefined && /[A-Za-z0-9_$]/.test(char)
  let at = code.indexOf(snippet, from)
  while (at !== -1) {
    const before = code[at - 1]
    const after = code[at + snippet.length]
    if (!(isWord(snippet[0]) && isWord(before)) && !(isWord(snippet[snippet.length - 1]) && isWord(after))) return at
    at = code.indexOf(snippet, at + 1)
  }
  return -1
}

export function setOriginalNode<T extends Node> (node: T, original: Node): T {
  return tsAst.setOriginalNode(node, original)
}

export function getOriginalNode (node: Node): Node {
  return tsAst.getOriginalNode(node)
}

export function preserveSourceLineBreaks (
  api: API,
  sourceFile: SourceFile,
  code: string,
  layoutSourceFile: SourceFile = sourceFile
): string {
  type LayoutKind = 'plus' | 'and' | 'multiply' | 'conditional' | 'parsedConditional' | 'case' | 'default'
  type Gap = { before: string; after: string; beforeStart: number; beforeEnd: number; afterStart: number; afterEnd: number }
  type SourceLayout = { signature: string; gaps: Gap[]; node?: Node }

  const fingerprint = (node: Node): string => {
    let value = ''
    if (tsAst.isNumericLiteral(node)) value = String(Number(node.text))
    else if (tsAst.isIdentifier(node) || tsAst.isStringLiteral(node) || tsAst.isPrivateIdentifier(node)) value = node.text
    else if (tsAst.isBigIntLiteral(node)) value = node.text
    const children: string[] = []
    node.forEachChild(child => { children.push(fingerprint(child)) }, nodes => {
      for (const child of nodes) children.push(fingerprint(child))
    })
    return `${node.kind}:${JSON.stringify(value)}(${children.join(',')})`
  }
  const getSourceSnippet = (node: Node, root: SourceFile): string => {
    if (node.pos >= 0 && node.end <= root.text.length) {
      return root.text.slice(node.pos, node.end)
    }
    try {
      return getOriginalNode(node).getFullText()
    } catch {
      return ''
    }
  }
  const getSyntheticCommentText = (node: Node): string => {
    let result = ''
    const visit = (child: Node): void => {
      for (const comment of getSyntheticComments(child) ?? []) result += comment.text
      child.forEachChild(visit)
    }
    visit(node)
    return result
  }
  const isTargetLayoutNode = (node: Node, root: SourceFile): boolean => {
    const signature = fingerprint(node)
    const isTypedArrayCase = (clause: Node): boolean => {
      if (!tsAst.isCaseClause(clause)) return false
      const labelText = getSourceSnippet(clause.expression, root)
      const clauseText = getSourceSnippet(clause, root)
      return labelText.includes('napi_typedarray_type') ||
        getSyntheticCommentText(clause.expression).includes('napi_typedarray_type') ||
        (tsAst.isNumericLiteral(clause.expression) && clauseText.includes('napi_typedarray_type'))
    }
    if (tsAst.isBinaryExpression(node)) {
      return node.operatorToken.kind === tsAst.SyntaxKind.PlusToken || (
        node.operatorToken.kind === tsAst.SyntaxKind.AmpersandAmpersandToken &&
        signature.includes('"tag"') && signature.includes('"typeTag"')
      )
    }
    if (tsAst.isConditionalExpression(node)) {
      return signature.includes('"typedarray_type"') &&
        (getSourceSnippet(node, root).includes('emnapi_memory_view_type.emnapi_buffer') ||
          getSyntheticCommentText(node).includes('emnapi_memory_view_type.emnapi_buffer'))
    }
    if (tsAst.isCaseClause(node)) {
      return isTypedArrayCase(node)
    }
    if (tsAst.isDefaultClause(node)) {
      const caseBlock = node.parent
      const switchStatement = caseBlock?.parent
      return Boolean(
        caseBlock && tsAst.isCaseBlock(caseBlock) &&
        switchStatement && tsAst.isSwitchStatement(switchStatement) &&
        tsAst.isIdentifier(switchStatement.expression) && switchStatement.expression.text === 'type' &&
        caseBlock.clauses.some(isTypedArrayCase)
      )
    }
    return false
  }

  const getGap = (text: string, base: number, leftEnd: number, right: Node, tokenKind: number): Gap | undefined => {
    const start = leftEnd - base
    const end = right.pos - base
    if (start < 0 || end < start || end > text.length) return undefined
    const between = text.slice(start, end)
    const scanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, between)
    if (scanner.scan() !== tokenKind) return undefined
    const rightStart = right.pos - base
    const rightEnd = right.end - base
    const rightText = text.slice(rightStart, rightEnd)
    const rightScanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, rightText)
    rightScanner.scan()
    const tokenStart = scanner.getTokenStart()
    const tokenEnd = scanner.getTokenEnd()
    const rightTriviaEnd = rightStart + rightScanner.getTokenStart()
    return {
      before: between.slice(0, tokenStart),
      after: between.slice(tokenEnd) + rightText.slice(0, rightScanner.getTokenStart()),
      beforeStart: start,
      beforeEnd: start + tokenStart,
      afterStart: start + tokenEnd,
      afterEnd: rightTriviaEnd
    }
  }

  const getDefaultGap = (text: string, base: number, clause: tsAst.DefaultClause): Gap | undefined => {
    if (clause.statements.length === 0) return undefined
    const start = clause.pos - base
    const right = clause.statements[0]!
    const end = right.pos - base
    if (start < 0 || end < start || end > text.length) return undefined
    const between = text.slice(start, end)
    const scanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, between)
    let token = scanner.scan()
    while (token !== tsAst.SyntaxKind.EndOfFile) {
      if (token === tsAst.SyntaxKind.ColonToken) {
        const rightStart = right.pos - base
        const rightText = text.slice(rightStart, right.end - base)
        const rightScanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, rightText)
        rightScanner.scan()
        const colonEnd = scanner.getTokenEnd()
        const rightTriviaEnd = rightStart + rightScanner.getTokenStart()
        return {
          before: '',
          after: between.slice(colonEnd) + rightText.slice(0, rightScanner.getTokenStart()),
          beforeStart: -1,
          beforeEnd: -1,
          afterStart: start + colonEnd,
          afterEnd: rightTriviaEnd
        }
      }
      token = scanner.scan()
    }
    return undefined
  }

  const sourceLayouts = new Map<LayoutKind, SourceLayout[]>([
    ['plus', []], ['and', []], ['multiply', []], ['conditional', []], ['parsedConditional', []], ['case', []], ['default', []]
  ])
  const addSourceLayout = (kind: LayoutKind, node: Node, gaps: SourceLayoutGap[]): void => {
    sourceLayouts.get(kind)!.push({
      signature: fingerprint(node),
      gaps: gaps.map(gap => ({
        ...gap,
        beforeStart: -1,
        beforeEnd: -1,
        afterStart: -1,
        afterEnd: -1
      }))
    })
  }
  const collectSource = (root: SourceFile, includePlus: boolean, includeTargets: boolean): void => {
    const visit = (node: Node): void => {
      const isPlus = tsAst.isBinaryExpression(node) && node.operatorToken.kind === tsAst.SyntaxKind.PlusToken
      const isMultiply = tsAst.isBinaryExpression(node) && node.operatorToken.kind === tsAst.SyntaxKind.AsteriskToken
      const isConditional = tsAst.isConditionalExpression(node)
      const isTarget = isTargetLayoutNode(node, root)
      const captured = getSourceLineBreakLayout(node) ?? getSourceLineBreakLayout(getOriginalNode(node))
      if (isMultiply && includePlus && (captured?.kind === 'binary' || (node.pos >= 0 && node.end <= root.text.length))) {
        const gaps = captured?.kind === 'binary'
          ? captured.gaps
          : [getGap(root.text, 0, node.left.end, node.right, node.operatorToken.kind) ?? { before: ' ', after: ' ', beforeStart: -1, beforeEnd: -1, afterStart: -1, afterEnd: -1 }]
        addSourceLayout('multiply', node, gaps)
        node.forEachChild(visit)
        return
      }
      let fromParsedExpression = false
      if (isConditional && includePlus && captured?.kind === 'conditional') {
        try {
          fromParsedExpression = getOriginalNode(node).getSourceFile().fileName === '/emnapiExpression.ts'
        } catch {}
      }
      const hasConditionalLayout = fromParsedExpression
      if (!(isPlus && includePlus) && !(!isPlus && isTarget && includeTargets) && !(isMultiply && captured?.kind === 'binary') && !hasConditionalLayout) {
        node.forEachChild(visit)
        return
      }
      if (captured) {
        const kind = tsAst.isBinaryExpression(node)
          ? node.operatorToken.kind === tsAst.SyntaxKind.PlusToken
            ? 'plus'
            : node.operatorToken.kind === tsAst.SyntaxKind.AsteriskToken ? 'multiply' : 'and'
          : captured.kind === 'conditional'
            ? fromParsedExpression ? 'parsedConditional' : 'conditional'
            : captured.kind === 'default' ? 'default' : 'case'
        addSourceLayout(kind, node, captured.gaps)
        node.forEachChild(visit)
        return
      }
      const original = node.pos >= 0 && node.end <= root.text.length ? node : getOriginalNode(node)
      let text = root.text
      let base = 0
      if (original.pos < 0 || original.end < original.pos || original.end > text.length) {
        try {
          text = original.getFullText()
          base = original.pos
        } catch {
          text = ''
        }
      }
      const add = (kind: LayoutKind, gaps: Array<Gap | undefined>): void => {
        addSourceLayout(kind, node, gaps.map(gap => gap ?? {
          before: ' ', after: ' ', beforeStart: -1, beforeEnd: -1, afterStart: -1, afterEnd: -1
        }))
      }

      if (tsAst.isBinaryExpression(node)) {
        const expression = tsAst.isBinaryExpression(original) ? original : node
        const kind = expression.operatorToken.kind === tsAst.SyntaxKind.PlusToken ? 'plus' : 'and'
        add(kind, [getGap(text, base, expression.left.end, expression.right, expression.operatorToken.kind)])
      } else if (tsAst.isConditionalExpression(node)) {
        const expression = tsAst.isConditionalExpression(original) ? original : node
        add('conditional', [
          getGap(text, base, expression.condition.end, expression.whenTrue, expression.questionToken.kind),
          getGap(text, base, expression.whenTrue.end, expression.whenFalse, expression.colonToken.kind)
        ])
      } else if (tsAst.isCaseClause(node) && node.statements.length > 0) {
        const clause = tsAst.isCaseClause(original) ? original : node
        if (clause.statements.length > 0) {
          add('case', [getGap(text, base, clause.expression.end, clause.statements[0]!, tsAst.SyntaxKind.ColonToken)])
        }
      } else if (tsAst.isDefaultClause(node) && node.statements.length > 0) {
        const clause = tsAst.isDefaultClause(original) ? original : node
        const layout = createSourceLineBreakLayout(clause, text, base)
        if (layout?.kind === 'default') addSourceLayout('default', node, layout.gaps)
      }
      node.forEachChild(visit)
    }
    visit(root)
  }
  collectSource(sourceFile, true, sourceFile === layoutSourceFile)
  if (sourceFile !== layoutSourceFile) collectSource(layoutSourceFile, false, true)

  const retained = api.createSourceFile(sourceFile.fileName, code, { scriptKind: sourceFile.scriptKind })
  try {
    const outputLayouts = new Map<LayoutKind, SourceLayout[]>([
      ['plus', []], ['and', []], ['multiply', []], ['conditional', []], ['parsedConditional', []], ['case', []], ['default', []]
    ])
    const addOutput = (kind: LayoutKind, node: Node, gaps: Array<Gap | undefined>): void => {
      outputLayouts.get(kind)!.push({
        signature: fingerprint(node),
        node,
        gaps: gaps.map(gap => gap ?? {
          before: ' ', after: ' ', beforeStart: -1, beforeEnd: -1, afterStart: -1, afterEnd: -1
        })
      })
    }
    const collectOutput = (node: Node): void => {
      const isMultiply = tsAst.isBinaryExpression(node) && node.operatorToken.kind === tsAst.SyntaxKind.AsteriskToken
      const isConditional = tsAst.isConditionalExpression(node)
      if (!isMultiply && !isConditional && !isTargetLayoutNode(node, retained.sourceFile)) {
        node.forEachChild(collectOutput)
        return
      }
      if (tsAst.isBinaryExpression(node)) {
        const kind = node.operatorToken.kind === tsAst.SyntaxKind.PlusToken
          ? 'plus'
          : node.operatorToken.kind === tsAst.SyntaxKind.AsteriskToken ? 'multiply' : 'and'
        addOutput(kind, node, [getGap(code, 0, node.left.end, node.right, node.operatorToken.kind)])
      } else if (tsAst.isConditionalExpression(node)) {
        const kind = isTargetLayoutNode(node, retained.sourceFile) ? 'conditional' : 'parsedConditional'
        addOutput(kind, node, [
          getGap(code, 0, node.condition.end, node.whenTrue, node.questionToken.kind),
          getGap(code, 0, node.whenTrue.end, node.whenFalse, node.colonToken.kind)
        ])
      } else if (tsAst.isCaseClause(node) && node.statements.length > 0) {
        addOutput('case', node, [getGap(code, 0, node.expression.end, node.statements[0]!, tsAst.SyntaxKind.ColonToken)])
      } else if (tsAst.isDefaultClause(node) && node.statements.length > 0) {
        addOutput('default', node, [getDefaultGap(code, 0, node)])
      }
      node.forEachChild(collectOutput)
    }
    collectOutput(retained.sourceFile)
    const edits: Array<{ start: number; end: number; text: string }> = []
    const lineIndentAt = (position: number): string => {
      const lineStart = Math.max(code.lastIndexOf('\n', position - 1), code.lastIndexOf('\r', position - 1)) + 1
      return /^[\t ]*/.exec(code.slice(lineStart, position))?.[0] ?? ''
    }
    const continuationIndent = (node: Node, kind: LayoutKind, gapIndex: number, side: 'before' | 'after'): string => {
      if (kind === 'plus' || kind === 'and') {
        return lineIndentAt((node as tsAst.BinaryExpression).left.getStart(retained.sourceFile)) + '    '
      }
      if (kind === 'conditional' || kind === 'parsedConditional') {
        const conditional = node as tsAst.ConditionalExpression
        const questionIndent = lineIndentAt(conditional.questionToken.getStart(retained.sourceFile))
        if (gapIndex === 1 && side === 'before') return questionIndent
        return questionIndent + '    '
      }
      const clause = node as tsAst.CaseClause | tsAst.DefaultClause
      return lineIndentAt(clause.getStart(retained.sourceFile)) + '    '
    }
    for (const kind of ['plus', 'and', 'multiply', 'conditional', 'parsedConditional', 'case', 'default'] as const) {
      const sources = sourceLayouts.get(kind)!
      const outputs = outputLayouts.get(kind)!
      const sourcesBySignature = new Map<string, SourceLayout[]>()
      for (const source of sources) {
        const queue = sourcesBySignature.get(source.signature) ?? []
        queue.push(source)
        sourcesBySignature.set(source.signature, queue)
      }
      const used = new Set<SourceLayout>()
      for (let i = 0; i < outputs.length; i++) {
        const output = outputs[i]!
        let source = sourcesBySignature.get(output.signature)?.shift()
        if (source && used.has(source)) source = undefined
        if (!source && sources.length === outputs.length && !used.has(sources[i]!)) source = sources[i]
        if (!source) continue
        used.add(source)
        const sourceGaps = source.gaps
        const outputGaps = output.gaps
        if (sourceGaps.length !== outputGaps.length) continue
        for (let j = 0; j < sourceGaps.length; j++) {
          const source = sourceGaps[j]!
          const outputGap = outputGaps[j]!
          for (const [sideName, start, end, sourceText, printedText] of [
            ['before', outputGap.beforeStart, outputGap.beforeEnd, source.before, outputGap.before] as const,
            ['after', outputGap.afterStart, outputGap.afterEnd, source.after, outputGap.after] as const
          ]) {
            if (start < 0 || end < start || sourceText === printedText ||
                !/^[\t \r\n]*$/.test(sourceText) || !/^[\t \r\n]*$/.test(printedText)) continue
            const sourceBreaks = sourceText.match(/\r\n|\r|\n/g) ?? []
            const printedHasBreak = /[\r\n]/.test(printedText)
            let replacement: string | undefined
            if (sourceBreaks.length > 0 && !printedHasBreak) {
              const newline = sourceBreaks[0]!
              replacement = newline.repeat(sourceBreaks.length) + continuationIndent(output.node!, kind, j, sideName)
            } else if (sourceBreaks.length === 0 && printedHasBreak) {
              replacement = sourceText
            }
            if (replacement !== undefined) edits.push({ start, end, text: replacement })
          }
        }
      }
    }

    edits.sort((left, right) => right.start - left.start)
    for (const edit of edits) {
      code = `${code.slice(0, edit.start)}${edit.text}${code.slice(edit.end)}`
    }
    return code
  } finally {
    retained.dispose()
  }
}

export function sameSymbol (left: Symbol | undefined, right: Symbol | undefined): boolean {
  return Boolean(left && right && left.id === right.id)
}

const symbolCacheByChecker = new WeakMap<Checker, WeakMap<Node, Symbol | undefined>>()
const typeCacheByChecker = new WeakMap<Checker, WeakMap<Node, Type>>()

export function getSymbolAtLocation (checker: Checker, node: Node) {
  const original = getOriginalNode(node)
  let cache = symbolCacheByChecker.get(checker)
  if (!cache) {
    cache = new WeakMap()
    symbolCacheByChecker.set(checker, cache)
  }
  if (cache.has(original)) return cache.get(original)
  const symbol = checker.getSymbolAtLocation(original)
  cache.set(original, symbol)
  return symbol
}

export function getTypeAtLocation (checker: Checker, node: Node) {
  const original = getOriginalNode(node)
  let cache = typeCacheByChecker.get(checker)
  if (!cache) {
    cache = new WeakMap()
    typeCacheByChecker.set(checker, cache)
  }
  if (cache.has(original)) return cache.get(original)!
  const type = checker.getTypeAtLocation(original)
  cache.set(original, type)
  return type
}

export function getConstantValue (checker: Checker, node: Node) {
  return checker.getConstantValue(getOriginalNode(node))
}

/** Copy source ranges only for visitor replacements; factory `update*` functions do this themselves. */
export function preserveTextRange<T> (updated: T, original: Node): T {
  const target: any = updated
  if (!target || target === original) return updated
  if (Array.isArray(target)) {
    if (target.length > 0 && target[0]?.pos < 0 && original.pos >= 0) {
      setNodeTextRange(target[0], original.pos, original.end)
    }
    return updated
  }
  if (target.pos < 0 && original.pos >= 0) {
    setNodeTextRange(target, original.pos, original.end)
  }
  for (const key of ['statements', 'parameters', 'arguments', 'properties', 'elements', 'declarations', 'clauses']) {
    const targetList: any = target[key]
    const sourceList: any = (original as any)[key]
    if (Array.isArray(targetList) && Array.isArray(sourceList) && (targetList as any).pos < 0 && (sourceList as any).pos >= 0) {
      setNodeTextRange(targetList as unknown as NodeArray<Node>, (sourceList as any).pos, (sourceList as any).end)
    }
  }
  return updated
}

export function preserveSyntheticComments<T> (updated: T, original: Node): T {
  const comments = getSyntheticComments(original)
  if (!comments?.length) return updated

  const nodes = Array.isArray(updated) ? updated.slice(0, 1) : [updated]
  for (const node of nodes as any[]) {
    if (!node || node === original) continue
    const existing = getSyntheticComments(node) ?? []
    const additions = comments.filter(comment => !existing.some(item => (
      item.kind === comment.kind &&
      item.leading === comment.leading &&
      item.text === comment.text
    )))
    if (additions.length > 0) {
      setSyntheticComments(node, [...existing, ...additions])
    }
  }
  return updated
}

export function preserveNodeMetadata<T> (updated: T, original: Node): T {
  preserveTextRange(updated, original)
  preserveSyntheticComments(updated, original)
  preserveSourceLineBreakLayout(updated, original)
  return updated
}

export function createTsCompat<T extends Record<string, any> = Record<string, never>> (
  extensions?: T,
  preserveRange: (updated: any, original: Node) => any = preserveTextRange
): TransformerTsApi<T> {
  const visitorApi = {
    visitEachChild<TNode extends Node> (node: TNode, visitor: Visitor, _context?: unknown): TNode {
      const visitChild = ((child: Node) => preserveRange(visitor(child), child)) as tsAst.Visitor
      return preserveRange(tsAst.visitEachChild(node, visitChild), node) as TNode
    },
    visitNode (node: Node, visitor: Visitor, _test?: unknown): Node | undefined {
      const visitChild = ((child: Node) => preserveRange(visitor(child), child)) as tsAst.Visitor
      return preserveRange(tsAst.visitNode(node, visitChild), node)
    }
  }
  return Object.assign({}, tsAst, visitorApi, extensions) as TransformerTsApi<T>
}

export function visitNodeArray<T extends Node> (
  nodes: NodeArray<T>,
  visitor: (node: T) => VisitResult<T>,
  nodeFactory: any = factory,
  retain: (updated: any, original: Node, index?: number) => any = preserveTextRange
): NodeArray<T> {
  const result: T[] = []
  for (const node of nodes) {
    const visited = visitor(node)
    if (Array.isArray(visited)) {
      for (let index = 0; index < visited.length; index++) result.push(retain(visited[index], node, index) as T)
    } else if (visited) {
      result.push(retain(visited, node, 0) as T)
    }
  }
  return nodeFactory.createNodeArray(result, nodes.pos, nodes.end)
}

export function getTypeChecker (program: Program): Checker {
  return program.getProject().checker
}

export function resolveDeclaration<T extends Node> (handle: any, program: Program): T | undefined {
  return handle?.resolve(program.getProject()) as T | undefined
}

export function addSyntheticComment<T extends Node> (
  node: T,
  kind: number,
  text: string,
  leading: boolean,
  hasTrailingNewLine = false,
  metadata: Record<string, unknown> = {}
): T {
  const comments: SyntheticComment[] = getSyntheticComments(node) ?? []
  comments.push({ kind, text, leading, hasTrailingNewLine, ...metadata })
  setSyntheticComments(node, comments)
  return node
}

export function addSyntheticTrailingComment<T extends Node> (node: T, kind: number, text: string, hasTrailingNewLine: boolean): T {
  return addSyntheticComment(node, kind, text, false, hasTrailingNewLine)
}

export function createSyntheticCommentStore () {
  function get (node: Node): SyntheticComment[] | undefined {
    return getSyntheticComments(node)
  }

  function set (node: Node, comments: SyntheticComment[]): void {
    setSyntheticComments(node, comments)
  }

  function add<T extends Node> (
    node: T,
    kind: number,
    text: string,
    leading: boolean,
    hasTrailingNewLine = false,
    metadata: Record<string, unknown> = {}
  ): T {
    const comments = get(node) ?? []
    comments.push({ kind, text, leading, hasTrailingNewLine, ...metadata })
    set(node, comments)
    return node
  }

  return {
    get,
    set,
    add,
    addLeading: <T extends Node>(node: T, kind: number, text: string, hasTrailingNewLine = false) => add(node, kind, text, true, hasTrailingNewLine),
    addTrailing: <T extends Node>(node: T, kind: number, text: string, hasTrailingNewLine = false) => add(node, kind, text, false, hasTrailingNewLine)
  }
}

export function createLegacyFactory (baseFactory = factory): any {
  return new Proxy({}, {
    get (_target, property: string) {
      if (property === 'createTrue') {
        return () => baseFactory.createKeywordExpression(SyntaxKind.TrueKeyword)
      }
      if (property === 'createAssignment') {
        return (left: any, right: any) => baseFactory.createBinaryExpression(undefined, left, undefined, baseFactory.createToken(SyntaxKind.EqualsToken), right)
      }
      const method = (baseFactory as any)[property]
      if (typeof method !== 'function') return method
      const call = (args: any[]) => method.apply(baseFactory, args)

      switch (property) {
        case 'createNumericLiteral':
          return (value: string | number, flags?: TokenFlags) => call([String(value), flags ?? TokenFlags.None])
        case 'createStringLiteral':
          return (text: string, singleQuote?: boolean) => call([text, singleQuote ? TokenFlags.SingleQuote : TokenFlags.None])
        case 'createCallExpression':
          return (expression: any, typeArguments: any, args: any) => call([expression, undefined, typeArguments, args, NodeFlags.None])
        case 'updateCallExpression':
          return (node: any, expression: any, typeArguments: any, args: any) => call([node, expression, node.questionDotToken, typeArguments, args])
        case 'createBinaryExpression':
          return (left: any, operator: any, right: any) => call([undefined, left, undefined, typeof operator === 'number' ? baseFactory.createToken(operator) : operator, right])
        case 'createPropertyAccessExpression':
          return (expression: any, name: any) => call([expression, undefined, typeof name === 'string' ? baseFactory.createIdentifier(name) : name, NodeFlags.None])
        case 'createPropertyAssignment':
          return (name: any, initializer: any) => call([undefined, typeof name === 'string' ? baseFactory.createIdentifier(name) : name, undefined, undefined, initializer])
        case 'createNodeArray':
          return (nodes: any) => call([nodes])
        case 'createImportClause':
          return (isTypeOnly: boolean, name: any, namedBindings: any) => call([isTypeOnly ? SyntaxKind.TypeKeyword : undefined, name, namedBindings])
        case 'updateImportClause':
          return (node: any, _isTypeOnly: boolean, name: any, namedBindings: any) => call([node, name, namedBindings])
        case 'updateExportDeclaration':
          return (node: any, modifiers: any, _isTypeOnly: boolean, exportClause: any, moduleSpecifier: any, attributes: any) => call([node, modifiers, exportClause, moduleSpecifier, attributes])
        case 'updateSourceFile':
          return (node: any, statements: any) => call([node, statements, node.endOfFileToken])
        default:
          return (...args: any[]) => call(args)
      }
    }
  })
}
