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

export function getSyntheticComments (node: Node): SyntheticComment[] | undefined {
  return syntheticCommentsByNode.get(node)
}

export function setSyntheticComments (node: Node, comments: SyntheticComment[]): void {
  syntheticCommentsByNode.set(node, comments)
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
    return tsAst.visitEachChild(node, visit)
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
        const position = nodes.some(child => child.pos >= 0) ? 0 : syntheticPosition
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

export function preserveBinaryPlusLineBreaks (api: API, sourceFile: SourceFile, code: string): string {
  const getGaps = (node: tsAst.BinaryExpression, text: string, base: number) => {
    const start = node.left.end - base
    const end = node.right.pos - base
    if (start < 0 || end < start || end > text.length) return undefined
    const between = text.slice(start, end)
    const scanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, between)
    if (scanner.scan() !== tsAst.SyntaxKind.PlusToken) return undefined
    const rightStart = node.right.pos - base
    const rightEnd = node.right.end - base
    const rightText = text.slice(rightStart, rightEnd)
    const rightScanner = tsAst.createScanner(true, tsAst.LanguageVariant.Standard, rightText)
    rightScanner.scan()
    const plusStart = scanner.getTokenStart()
    const plusEnd = scanner.getTokenEnd()
    const rightTriviaEnd = rightStart + rightScanner.getTokenStart()
    return {
      before: between.slice(0, plusStart),
      after: between.slice(plusEnd) + rightText.slice(0, rightScanner.getTokenStart()),
      beforeStart: start,
      beforeEnd: start + plusStart,
      afterStart: start + plusEnd,
      afterEnd: rightTriviaEnd
    }
  }
  const sourceGaps: Array<{ before: string; after: string }> = []
  const collectSource = (node: Node): void => {
    if (tsAst.isBinaryExpression(node) && node.operatorToken.kind === tsAst.SyntaxKind.PlusToken) {
      let gaps = node.pos >= 0 && node.end <= sourceFile.text.length
        ? getGaps(node, sourceFile.text, 0)
        : undefined
      if (!gaps) {
        const original = getOriginalNode(node)
        if (tsAst.isBinaryExpression(original) && original.pos >= 0 && original.end >= original.pos) {
          try {
            const originalSource = original.getFullText()
            gaps = getGaps(original, originalSource, original.pos)
          } catch {
            gaps = undefined
          }
        }
      }
      sourceGaps.push(gaps ?? { before: ' ', after: ' ' })
    }
    node.forEachChild(collectSource)
  }
  collectSource(sourceFile)

  const retained = api.createSourceFile(sourceFile.fileName, code, { scriptKind: sourceFile.scriptKind })
  try {
    const outputExpressions: Node[] = []
    const collectOutput = (node: Node): void => {
      if (tsAst.isBinaryExpression(node) && node.operatorToken.kind === tsAst.SyntaxKind.PlusToken) {
        outputExpressions.push(node)
      }
      node.forEachChild(collectOutput)
    }
    collectOutput(retained.sourceFile)
    if (outputExpressions.length !== sourceGaps.length) return code

    const edits: Array<{ start: number; end: number; text: string }> = []
    for (let i = 0; i < outputExpressions.length; i++) {
      const node = outputExpressions[i] as tsAst.BinaryExpression
      const desired = sourceGaps[i]!
      const output = getGaps(node, code, 0)
      if (!output) continue
      const sides = [
        { start: output.beforeStart, end: output.beforeEnd, source: desired.before, printed: output.before },
        { start: output.afterStart, end: output.afterEnd, source: desired.after, printed: output.after }
      ]
      for (const side of sides) {
        if (side.source !== side.printed && /^[\t \r\n]*$/.test(side.source) && /^[\t \r\n]*$/.test(side.printed)) {
          edits.push({ start: side.start, end: side.end, text: side.source })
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
  return preserveSyntheticComments(updated, original)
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
