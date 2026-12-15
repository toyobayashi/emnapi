import type {
  SourceFile,
  ExpressionStatement,
  CallExpression,
  Identifier,
  StringLiteral,
  NumericLiteral,
  Expression,
  Node,
  Statement
} from 'typescript/ast'

import type { Program, Checker as TypeChecker, Symbol as TsSymbol } from 'typescript/sync'
import {
  addSyntheticTrailingComment,
  captureSourceLineBreakLayout,
  createTsCompat,
  getTypeChecker,
  getSymbolAtLocation,
  resolveDeclaration,
  setNodeTextRange,
  type NodeFactory,
  type TransformationContext,
  type VisitResult,
  type TransformerFactory
} from '@emnapi/shared/transformer-compat'
import { join, resolve } from 'path'
import { getDefaultBaseOptions, type BaseTransformOptions } from '@emnapi/ts-transform-emscripten-esm-library'

const ts = createTsCompat({ addSyntheticTrailingComment })

function cloneNode<T extends Node> (node: T, anchor: Node, sourceText: string): T {
  const clone = ts.getSynthesizedDeepClone(node)
  const captureLayouts = (original: Node, copied: Node): void => {
    captureSourceLineBreakLayout(original, copied, sourceText)
    const originalChildren: Node[] = []
    const copiedChildren: Node[] = []
    original.forEachChild(child => { originalChildren.push(child) }, nodes => {
      for (const child of nodes) originalChildren.push(child)
    })
    copied.forEachChild(child => { copiedChildren.push(child) }, nodes => {
      for (const child of nodes) copiedChildren.push(child)
    })
    for (let i = 0; i < Math.min(originalChildren.length, copiedChildren.length); i++) {
      captureLayouts(originalChildren[i]!, copiedChildren[i]!)
    }
  }
  const sourceBase = node.pos
  const targetBase = anchor.getStart() + 1
  const rebaseRanges = (current: Node): void => {
    setNodeTextRange(current, targetBase + current.pos - sourceBase, targetBase + current.end - sourceBase)
    current.forEachChild(rebaseRanges, nodes => {
      setNodeTextRange(nodes, targetBase + nodes.pos - sourceBase, targetBase + nodes.end - sourceBase)
      for (const child of nodes) rebaseRanges(child)
    })
  }
  captureLayouts(node, clone)
  rebaseRanges(clone)
  return clone
}

function createSourceFile (context: TransformationContext, fileName: string, sourceText: string, scriptKind: number): SourceFile {
  const parse = context.createSourceFile
  if (typeof parse !== 'function') throw new Error('The TypeScript 7 compiler plugin did not provide a source file parser')
  return parse(fileName, sourceText, { scriptKind })
}

const parsedExpressionsByProgram = new WeakMap<Program, Map<string, Expression>>()

export type CStyleBoolean = 0 | 1

export interface Defines {
  MEMORY64?: CStyleBoolean
}

export type PluginOption = boolean | {
  contextVar?: string
}

export interface TransformOptions extends BaseTransformOptions {
  defines?: Defines
  plugin?: PluginOption
  sharedModuleSpecifier?: string
}

// function isEmscriptenMacro (text: string): boolean {
//   return text.length > 1 && text.charAt(0) === '$' && text.charAt(1) !== '$'
// }

function expandFrom64 (factory: NodeFactory, defines: Record<string, any>, node: ExpressionStatement): Statement {
  const varName = ((node.expression as CallExpression).arguments[0] as StringLiteral).text
  if (defines.MEMORY64) {
    if (!varName) return node
    return factory.createExpressionStatement(factory.createBinaryExpression(
      factory.createIdentifier(varName),
      factory.createToken(ts.SyntaxKind.EqualsToken),
      factory.createCallExpression(
        factory.createIdentifier('Number'),
        undefined,
        [factory.createIdentifier(varName)]
      )
    ))
  }
  return factory.createExpressionStatement(factory.createBinaryExpression(
    factory.createIdentifier(varName),
    factory.createToken(ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken),
    factory.createNumericLiteral('0')
  ))
}

function expandTo64 (factory: NodeFactory, defines: Record<string, any>, node: CallExpression): Expression {
  const varName = (node.arguments[0] as StringLiteral).text
  if (defines.MEMORY64) {
    if (!varName) return node
    return factory.createCallExpression(
      factory.createIdentifier('BigInt'),
      undefined,
      [factory.createIdentifier(varName)]
    )
  }
  return factory.createIdentifier(varName)
}

type Type = 'i8' | 'u8' | 'i16' | 'u16' | 'i32' | 'u32' | 'i64' | 'u64' | 'float' | 'double' | '*'
const callsWithRemovedDeps = new Set([
  'emnapiImplement',
  'emnapiImplement2',
  'emnapiImplementInternal',
  'emnapiImplementHelper'
])

function getDataViewGetMethod (defines: Record<string, any>, type: Type): string {
  switch (type) {
    case 'i8': return 'getInt8'
    case 'u8': return 'getUint8'
    case 'i16': return 'getInt16'
    case 'u16': return 'getUint16'
    case 'i32': return 'getInt32'
    case 'u32': return 'getUint32'
    case 'i64': return 'getBigInt64'
    case 'u64': return 'getBigUint64'
    case 'float': return 'getFloat32'
    case 'double': return 'getFloat64'
    case '*': return defines.MEMORY64 ? 'getBigUint64' : 'getUint32'
    default: throw new Error(`unknown data type: ${type as string}`)
  }
}

function getDataViewSetMethod (defines: Record<string, any>, type: Type): string {
  switch (type) {
    case 'i8': return 'setInt8'
    case 'u8': return 'setUint8'
    case 'i16': return 'setInt16'
    case 'u16': return 'setUint16'
    case 'i32': return 'setInt32'
    case 'u32': return 'setUint32'
    case 'i64': return 'setBigInt64'
    case 'u64': return 'setBigUint64'
    case 'float': return 'setFloat32'
    case 'double': return 'setFloat64'
    case '*': return defines.MEMORY64 ? 'setBigUint64' : 'setUint32'
    default: throw new Error(`unknown data type: ${type as string}`)
  }
}

function parseExpression (input: string, program: Program, anchor: Node, context: TransformationContext): Expression {
  let expressions = parsedExpressionsByProgram.get(program)
  if (!expressions) {
    expressions = new Map()
    parsedExpressionsByProgram.set(program, expressions)
  }
  let expression = expressions.get(input)
  if (!expression) {
    const sourceFile = createSourceFile(context, '/emnapiExpression.ts', input, ts.ScriptKind.TS)
    expression = (sourceFile.statements[0] as ExpressionStatement).expression
    expressions.set(input, expression)
  }
  return cloneNode(expression, anchor, input)
}

function byteOffsetParameter (factory: NodeFactory, defines: Record<string, any>, param: Expression, checker: TypeChecker, program: Program, context: TransformationContext): NumericLiteral | Expression {
  if (ts.isNumericLiteral(param)) {
    return factory.createNumericLiteral(param.text)
  }
  if (ts.isStringLiteral(param)) {
    return parseExpression(param.text, program, param, context)
  }
  if (ts.isIdentifier(param)) {
    if (param.text === 'POINTER_SIZE') {
      return factory.createNumericLiteral(defines.MEMORY64 ? 8 : 4)
    }
  }
  if (ts.isBinaryExpression(param)) {
    if (param.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = param.left
      const right = param.right
      if (!ts.isStringLiteral(left)) throw new Error('left must be string literal')
      if (!ts.isIdentifier(right)) throw new Error('right must be identifier')
      if (right.text !== 'POINTER_SIZE') throw new Error('right.text !== "POINTER_SIZE"')
      return parseExpression(`${left.text as string}${defines.MEMORY64 ? '8' : '4'}`, program, left, context)
    }
    if (param.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
      const left = param.left
      const right = param.right
      if (!ts.isIdentifier(left)) throw new Error('left must be identifier')
      if (!ts.isNumericLiteral(right)) throw new Error('right must be number literal')
      if (left.text !== 'POINTER_SIZE') throw new Error('left.text !== "POINTER_SIZE"')
      return factory.createNumericLiteral((defines.MEMORY64 ? 8 : 4) * Number(right.text))
    }
    throw new Error('byteOffsetParameter unsupport binary expression')
  }
  if (ts.isPropertyAccessExpression(param) && ts.isIdentifier(param.expression)) {
    const enumValue = checker.getConstantValue(param)
    if (typeof enumValue === 'number') {
      return addSyntheticTrailingComment(
        enumValue < 0
          ? factory.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, factory.createNumericLiteral(-enumValue))
          : factory.createNumericLiteral(enumValue),
        ts.SyntaxKind.MultiLineCommentTrivia,
        ` ${param.expression.text as string}.${param.name.text as string} `,
        false
      )
    } else if (typeof enumValue === 'string') {
      return addSyntheticTrailingComment(
        factory.createStringLiteral(enumValue),
        ts.SyntaxKind.MultiLineCommentTrivia,
        ` ${param.expression.text as string}.${param.name.text as string} `,
        false
      )
    }
  }
  throw new Error('makeGetValue unsupported pos')
}

class Transform {
  ctx: TransformationContext
  defines: Record<string, any>
  readonly typeChecker: TypeChecker
  insertWasmTableImport: boolean
  private readonly emscriptenMacroBySymbol = new WeakMap<TsSymbol, boolean>()
  private heapDataViewUseByNode = new WeakMap<Node, boolean>()

  readonly runtimeModuleSpecifier: string
  readonly parseToolsModuleSpecifier: string
  readonly sharedModuleSpecifier: string
  readonly plugin: PluginOption

  constructor (public program: Program, context: TransformationContext, config?: TransformOptions) {
    const { runtimeModuleSpecifier, parseToolsModuleSpecifier } = getDefaultBaseOptions(config)
    this.runtimeModuleSpecifier = runtimeModuleSpecifier
    this.parseToolsModuleSpecifier = parseToolsModuleSpecifier
    this.sharedModuleSpecifier = config?.sharedModuleSpecifier ?? 'emnapi:shared'
    this.plugin = config?.plugin ?? false

    this.ctx = context
    this.typeChecker = getTypeChecker(program)
    this.defines = config?.defines ?? {}
    this.visitor = this.visitor.bind(this)
    this.insertWasmTableImport = false
  }

  resetSource (): void {
    this.insertWasmTableImport = false
    this.heapDataViewUseByNode = new WeakMap()
  }

  private nodeUsesHeapDataView (node: Node): boolean {
    const cached = this.heapDataViewUseByNode.get(node)
    if (cached !== undefined) return cached
    if (ts.isIdentifier(node) && (node.text === 'HEAP_DATA_VIEW' || node.text === 'GET_HEAP_DATA_VIEW')) {
      this.heapDataViewUseByNode.set(node, true)
      return true
    }
    let usesHeapDataView = false
    node.forEachChild(child => {
      if (this.nodeUsesHeapDataView(child)) {
        usesHeapDataView = true
        return true
      }
      return undefined
    })
    this.heapDataViewUseByNode.set(node, usesHeapDataView)
    return usesHeapDataView
  }

  usesHeapDataView (sourceFile: SourceFile): boolean {
    return this.nodeUsesHeapDataView(sourceFile)
  }

  createLazyEmscriptenRuntimeSymbol (name: string) {
    return this.plugin
      ? this.ctx.factory.createPropertyAccessExpression(
        this.ctx.factory.createIdentifier((this.plugin as any).contextVar || 'emnapiPluginCtx'),
        this.ctx.factory.createIdentifier(name)
      )
      : this.ctx.factory.createIdentifier(name)
  }

  isEmscriptenMacro (node: Node): boolean {
    let identifier: Identifier | undefined
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      identifier = node.expression
    } else if (ts.isIdentifier(node)) {
      const parent = node.parent
      if (parent && !ts.isImportSpecifier(parent) && !ts.isImportClause(parent) && !ts.isImportEqualsDeclaration(parent) && !ts.isImportTypeNode(parent)) {
        identifier = node
      }
    }
    if (!identifier) return false

    const symbol = getSymbolAtLocation(this.typeChecker, identifier)
    if (!symbol) return false
    const cached = this.emscriptenMacroBySymbol.get(symbol)
    if (cached !== undefined) return cached

    const declaration = resolveDeclaration(symbol.declarations?.[0], this.program)
    const moduleSpecifier = declaration && ts.isImportSpecifier(declaration)
      ? (declaration.parent.parent.parent as any).moduleSpecifier
      : undefined
    const isEmscriptenMacro = Boolean(moduleSpecifier && ts.isStringLiteral(moduleSpecifier) && moduleSpecifier.text === this.parseToolsModuleSpecifier)
    this.emscriptenMacroBySymbol.set(symbol, isEmscriptenMacro)
    return isEmscriptenMacro
  }

  private normalizeReplacementRanges<T extends Node> (replacement: T, original: Node): T {
    if (replacement === original) return replacement
    const visit = (current: Node): void => {
      if (current.pos === 0) setNodeTextRange(current, -1, -1)
      current.forEachChild(visit, nodes => {
        if (nodes.pos === 0) setNodeTextRange(nodes, -1, -1)
        for (const child of nodes) visit(child)
      })
    }
    visit(replacement)
    return replacement
  }

  visitor (node: Node): VisitResult<Node | undefined> {
    if (ts.isExpressionStatement(node) &&
        ts.isCallExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        this.isEmscriptenMacro(node.expression.expression)
    ) {
      const functionName = node.expression.expression.text
      if (functionName === 'from64' && ts.isStringLiteral(node.expression.arguments[0])) {
        return this.normalizeReplacementRanges(expandFrom64(this.ctx.factory, this.defines, node), node)
      }
      return ts.visitEachChild(node, this.visitor, this.ctx)
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const functionName = node.expression.text
      if (this.isEmscriptenMacro(node.expression)) {
        if (functionName === 'to64' && ts.isStringLiteral(node.arguments[0])) {
          return this.normalizeReplacementRanges(expandTo64(this.ctx.factory, this.defines, node), node)
        }
        if (functionName === 'makeGetValue') {
          return this.normalizeReplacementRanges(this.expandMakeGetValue(node), node)
        }
        if (functionName === 'makeSetValue') {
          return this.normalizeReplacementRanges(this.expandMakeSetValue(node), node)
        }
        // if (functionName === '$makeMalloc') {
        //   return this.expandMakeMalloc(node)
        // }
        if (functionName === 'makeDynCall') {
          return this.normalizeReplacementRanges(this.expandMakeDynCall(node), node)
        }
        if (functionName === 'getHeapViewOrCopy' || functionName === 'getUnsharedTextDecoderView') {
          return this.normalizeReplacementRanges(this.expandGetHeapViewOrCopy(node), node)
        }
      }
      if (callsWithRemovedDeps.has(functionName)) {
        const arr = node.arguments.slice()
        if (arr.length > 3) {
          arr[3] = this.ctx.factory.createIdentifier('undefined')
        }
        return this.normalizeReplacementRanges(this.ctx.factory.updateCallExpression(
          node,
          node.expression,
          node.typeArguments,
          this.ctx.factory.createNodeArray(arr)
        ), node)
      }
      if (functionName === 'emnapiDefineVar') {
        const arr = node.arguments.slice()
        if (arr.length > 2) {
          arr[2] = this.ctx.factory.createIdentifier('undefined')
        }
        if (ts.isStringLiteral(arr[3])) {
          const factory = this.ctx.factory
          const source = createSourceFile(this.ctx, '/emnapiDefineVar_' + (arr[0] as StringLiteral).text + '.js', (arr[3] as StringLiteral).text, ts.ScriptKind.JS)
          arr[3] = factory.createFunctionExpression(
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            undefined,
            factory.createBlock(
              [...source.statements],
              true
            )
          )
        }
        return this.normalizeReplacementRanges(this.ctx.factory.updateCallExpression(
          node,
          node.expression,
          node.typeArguments,
          this.ctx.factory.createNodeArray(arr)
        ), node)
      }
      return ts.visitEachChild(node, this.visitor, this.ctx)
    }
    const parent = node.parent
    if (ts.isIdentifier(node) && (!parent || (!ts.isImportSpecifier(parent) && !ts.isImportClause(parent) && !ts.isImportEqualsDeclaration(parent) && !ts.isImportTypeNode(parent))) && node.text === 'POINTER_SIZE') {
      return this.normalizeReplacementRanges(this.ctx.factory.createNumericLiteral(this.defines.MEMORY64 ? 8 : 4), node)
    }
    return ts.visitEachChild(node, this.visitor, this.ctx)
  }

  expandMakeGetValue (node: CallExpression): Expression {
    const callexp = node
    const argv0 = callexp.arguments[0]
    const argv1 = callexp.arguments[1]
    const argv2 = callexp.arguments[2]
    if (!ts.isStringLiteral(argv0)) return node
    const pointerName = argv0.text
    if (!pointerName) return node
    let type: Type
    if (ts.isStringLiteral(argv2)) {
      type = argv2.text as Type
    } else {
      if (ts.isIdentifier(argv2)) {
        if (argv2.text === 'SIZE_TYPE') {
          type = this.defines.MEMORY64 ? 'u64' : 'u32'
        } else if (argv2.text === 'POINTER_WASM_TYPE') {
          type = this.defines.MEMORY64 ? 'i64' : 'i32'
        } else {
          throw new Error('makeGetValue Invalid type')
        }
      } else {
        throw new Error('makeGetValue Invalid type')
      }
    }

    return this.ctx.factory.createCallExpression(
      this.ctx.factory.createPropertyAccessExpression(
        this.ctx.factory.createCallExpression(
          this.ctx.factory.createIdentifier('GET_HEAP_DATA_VIEW'),
          undefined,
          []
        ),
        this.ctx.factory.createIdentifier(getDataViewGetMethod(this.defines, type))
      ),
      undefined,
      [
        ((ts.isNumericLiteral(argv1) || ts.isStringLiteral(argv1)) && argv1.text === '0')
          ? parseExpression(argv0.text, this.program, argv0, this.ctx)
          : (this.ctx.factory.createBinaryExpression(
              parseExpression(argv0.text, this.program, argv0, this.ctx),
              this.ctx.factory.createToken(ts.SyntaxKind.PlusToken),
              byteOffsetParameter(this.ctx.factory, this.defines, argv1, this.typeChecker, this.program, this.ctx)
            )),
        this.ctx.factory.createTrue()
      ]
    )
  }

  expandMakeSetValue (node: CallExpression): Expression {
    const callexp = node
    const argv0 = callexp.arguments[0]
    const argv1 = callexp.arguments[1]
    const argv2 = callexp.arguments[2]
    const argv3 = callexp.arguments[3]
    if (!ts.isStringLiteral(argv0)) return node
    if (!ts.isStringLiteral(argv2)) return node
    const pointerName = argv0.text
    if (!pointerName) return node
    let type: Type
    if (ts.isStringLiteral(argv3)) {
      type = argv3.text as Type
    } else {
      if (ts.isIdentifier(argv3)) {
        if (argv3.text === 'SIZE_TYPE') {
          type = this.defines.MEMORY64 ? 'u64' : 'u32'
        } else if (argv3.text === 'POINTER_WASM_TYPE') {
          type = this.defines.MEMORY64 ? 'i64' : 'i32'
        } else {
          throw new Error('makeGetValue Invalid type')
        }
      } else {
        throw new Error('makeGetValue Invalid type')
      }
    }

    const methodName = getDataViewSetMethod(this.defines, type)
    return this.ctx.factory.createCallExpression(
      this.ctx.factory.createPropertyAccessExpression(
        this.ctx.factory.createCallExpression(
          this.ctx.factory.createIdentifier('GET_HEAP_DATA_VIEW'),
          undefined,
          []
        ),
        this.ctx.factory.createIdentifier(methodName)
      ),
      undefined,
      [
        ((ts.isNumericLiteral(argv1) || ts.isStringLiteral(argv1)) && argv1.text === '0')
          ? parseExpression(argv0.text, this.program, argv0, this.ctx)
          : (this.ctx.factory.createBinaryExpression(
              parseExpression(argv0.text, this.program, argv0, this.ctx),
              this.ctx.factory.createToken(ts.SyntaxKind.PlusToken),
              byteOffsetParameter(this.ctx.factory, this.defines, argv1, this.typeChecker, this.program, this.ctx)
            )),
        methodName === 'setBigInt64' || methodName === 'setBigUint64'
          ? (this.ctx.factory.createCallExpression(
              this.ctx.factory.createIdentifier('BigInt'),
              undefined,
              [parseExpression(argv2.text, this.program, argv2, this.ctx)]
            ))
          : parseExpression(argv2.text, this.program, argv2, this.ctx),
        this.ctx.factory.createTrue()
      ]
    )
  }

  expandMakeMalloc (node: CallExpression): Expression {
    const callexp = node
    const argv0 = callexp.arguments[0]
    const argv1 = callexp.arguments[1]
    if (!ts.isStringLiteral(argv0)) return node
    if (!ts.isStringLiteral(argv1)) return node
    const pointerName = argv1.text
    if (!pointerName) return node

    return this.ctx.factory.createCallExpression(
      this.ctx.factory.createIdentifier('_malloc'),
      undefined,
      [
        this.ctx.factory.createCallExpression(
          this.ctx.factory.createIdentifier(this.defines.MEMORY64 ? 'BigInt' : 'Number'),
          undefined,
          [parseExpression(argv1.text, this.program, argv1, this.ctx)]
        )
      ]
    )
  }

  expandMakeDynCall (node: CallExpression): Expression {
    const callexp = node
    const argv0 = callexp.arguments[0]
    const argv1 = callexp.arguments[1]
    if (!ts.isStringLiteral(argv0)) return node
    if (!ts.isStringLiteral(argv1)) return node
    const pointerName = argv1.text
    if (!pointerName) return node

    if (!this.insertWasmTableImport) {
      this.insertWasmTableImport = true
    }

    return this.ctx.factory.createParenthesizedExpression(this.ctx.factory.createCallExpression(
      this.ctx.factory.createPropertyAccessExpression(
        this.createLazyEmscriptenRuntimeSymbol('wasmTable'),
        this.ctx.factory.createIdentifier('get')
      ),
      undefined,
      [
        this.defines.MEMORY64
          ? (this.ctx.factory.createCallExpression(
              this.ctx.factory.createIdentifier('Number'),
              undefined,
              [parseExpression(argv1.text, this.program, argv1, this.ctx)]
            ))
          : parseExpression(argv1.text, this.program, argv1, this.ctx)
      ]
    ))
  }

  expandGetHeapViewOrCopy (node: CallExpression): Expression {
    const argv = node.arguments
    if (argv.length !== 3) {
      throw new Error('getHeapViewOrCopy argument length != 3')
    }

    const argv0 = argv[0]
    const argv1 = argv[1]
    const argv2 = argv[2]

    if (!ts.isStringLiteral(argv0) ||
        !ts.isStringLiteral(argv1) ||
        !ts.isStringLiteral(argv2)
    ) {
      throw new Error('getHeapViewOrCopy arguments include non string literal')
    }

    const heap = argv0.text
    const start = argv1.text
    const end = argv2.text

    const factory = this.ctx.factory
    return factory.createConditionalExpression(
      factory.createParenthesizedExpression(factory.createBinaryExpression(
        factory.createParenthesizedExpression(factory.createBinaryExpression(
          factory.createBinaryExpression(
            factory.createTypeOfExpression(factory.createIdentifier('SharedArrayBuffer')),
            factory.createToken(ts.SyntaxKind.EqualsEqualsEqualsToken),
            factory.createStringLiteral('function')
          ),
          factory.createToken(ts.SyntaxKind.AmpersandAmpersandToken),
          factory.createBinaryExpression(
            factory.createPropertyAccessExpression(
              factory.createIdentifier(heap),
              factory.createIdentifier('buffer')
            ),
            factory.createToken(ts.SyntaxKind.InstanceOfKeyword),
            factory.createIdentifier('SharedArrayBuffer')
          )
        )),
        factory.createToken(ts.SyntaxKind.BarBarToken),
        factory.createParenthesizedExpression(factory.createBinaryExpression(
          factory.createCallExpression(
            factory.createPropertyAccessExpression(
              factory.createPropertyAccessExpression(
                factory.createPropertyAccessExpression(
                  factory.createIdentifier('Object'),
                  factory.createIdentifier('prototype')
                ),
                factory.createIdentifier('toString')
              ),
              factory.createIdentifier('call')
            ),
            undefined,
            [factory.createPropertyAccessExpression(
              factory.createIdentifier(heap),
              factory.createIdentifier('buffer')
            )]
          ),
          factory.createToken(ts.SyntaxKind.EqualsEqualsEqualsToken),
          factory.createStringLiteral('[object SharedArrayBuffer]')
        ))
      )),
      factory.createToken(ts.SyntaxKind.QuestionToken),
      factory.createCallExpression(
        factory.createPropertyAccessExpression(
          factory.createIdentifier(heap),
          factory.createIdentifier('slice')
        ),
        undefined,
        [
          factory.createIdentifier(start),
          factory.createIdentifier(end)
        ]
      ),
      factory.createToken(ts.SyntaxKind.ColonToken),
      factory.createCallExpression(
        factory.createPropertyAccessExpression(
          factory.createIdentifier(heap),
          factory.createIdentifier('subarray')
        ),
        undefined,
        [
          factory.createIdentifier(start),
          factory.createIdentifier(end)
        ]
      )
    )
  }
}

function getImportsOfModule (src: SourceFile): string[] {
  const collection = new Set<string>()
  for (let i = 0; i < src.statements.length; ++i) {
    const s = src.statements[i]
    if (ts.isImportDeclaration(s)) {
      if (s.importClause && !(s.importClause as any).isTypeOnly) {
        if (s.importClause.name) {
          collection.add(s.importClause.name.text)
        }
        if (s.importClause.namedBindings) {
          if (ts.isNamedImports(s.importClause.namedBindings)) {
            s.importClause.namedBindings.elements.filter(e => !e.isTypeOnly).forEach(sp => {
              collection.add(sp.name.text)
            })
          } else if (ts.isNamespaceImport(s.importClause.namedBindings)) {
            collection.add(s.importClause.namedBindings.name.text)
          }
        }
      }
    } else if (ts.isImportEqualsDeclaration(s)) {
      collection.add(s.name.text)
    }
  }
  return [...collection]
}

function createTransformerFactory (program: Program, config: TransformOptions): TransformerFactory {
  // const defineKeys = Object.keys(defines)
  // const typeChecker = program.getTypeChecker()
  return (context: TransformationContext) => {
    const transform = new Transform(program, context, config)

    return (src: SourceFile) => {
      if (src.isDeclarationFile) return src
      const factory = context.factory
      transform.resetSource()
      // expand emscripten macros
      const transformedSrc = ts.visitEachChild(src, transform.visitor, context) as SourceFile

      const newStatements = transformedSrc.statements.filter(s => {
        return !(ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && (s.moduleSpecifier.text === transform.parseToolsModuleSpecifier))
      })

      const injectedSrc = factory.updateSourceFile(transformedSrc, newStatements)

      const doNotInsertImport = join(import.meta.dirname, '../../emnapi/src/core/init.ts')

      if (process.platform === 'win32') {
        const resolvedFileName = resolve(src.fileName)
        if (resolvedFileName === doNotInsertImport) {
          return injectedSrc
        }
      } else {
        if (src.fileName === doNotInsertImport) {
          return injectedSrc
        }
      }

      let resultSrc = injectedSrc
      let importNames: string[] | null = null
      if (transform.usesHeapDataView(transformedSrc) && !transform.plugin) {
        const hasSharedGetterImport = resultSrc.statements.some((s: Node) => {
          return ts.isImportDeclaration(s) &&
            ts.isStringLiteral(s.moduleSpecifier) &&
            s.moduleSpecifier.text === transform.sharedModuleSpecifier &&
            s.importClause?.namedBindings !== undefined &&
            ts.isNamedImports(s.importClause.namedBindings) &&
            s.importClause.namedBindings.elements.some(e => e.name.text === 'GET_HEAP_DATA_VIEW')
        })
        if (!hasSharedGetterImport) {
          resultSrc = factory.updateSourceFile(resultSrc, [
            factory.createImportDeclaration(undefined,
              factory.createImportClause(false, undefined,
                factory.createNamedImports([
                  factory.createImportSpecifier(false, undefined, factory.createIdentifier('GET_HEAP_DATA_VIEW'))
                ])
              ),
              factory.createStringLiteral(transform.sharedModuleSpecifier),
              undefined
            ),
            ...resultSrc.statements
          ])
        }
      }
      if (transform.insertWasmTableImport && !config.plugin) {
        importNames = getImportsOfModule(resultSrc)
        if (!importNames.includes('wasmTable')) {
          resultSrc = factory.updateSourceFile(resultSrc, [
            factory.createImportDeclaration(undefined,
              factory.createImportClause(false, undefined,
                factory.createNamedImports([
                  factory.createImportSpecifier(false, undefined, factory.createIdentifier('wasmTable'))
                ])
              ),
              factory.createStringLiteral(transform.runtimeModuleSpecifier),
              undefined
            ),
            ...resultSrc.statements
          ])
        }
      }

      return resultSrc
    }
  }
}

export { createTransformerFactory }
