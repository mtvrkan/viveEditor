import { InputRule } from "prosemirror-inputrules";
import { Fragment, MarkSpec, MarkType, Node as Node$1, NodeSpec, NodeType, Schema } from "prosemirror-model";
import { Command, EditorState, Plugin, Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
type AttributeValidator = (value: unknown) => void;
type AttributeCleaner = (value: unknown) => unknown;
interface CleanAttribute {
  validate: AttributeValidator;
  clean: AttributeCleaner;
}
interface DefaultedCleanAttribute extends CleanAttribute {
  default: unknown;
}
export declare function attributeValidator(accepts: (value: unknown) => boolean, what: string): AttributeValidator;
export declare const nullOr: (accepts: (value: unknown) => boolean) => (value: unknown) => boolean;
export declare function exactValidator(clean: AttributeCleaner, what: string): AttributeValidator;
export declare function cleanAttribute(clean: AttributeCleaner, what: string): CleanAttribute;
export declare function cleanAttribute(clean: AttributeCleaner, what: string, fallback: unknown): DefaultedCleanAttribute;
interface JSONMark {
  type: string;
  attrs?: Record<string, unknown>;
}
interface JSONContent {
  type: string;
  schemaVersion?: number;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  marks?: JSONMark[];
  text?: string;
}
type EditorContent = string | JSONContent;
interface EditorSelection {
  from: number;
  to: number;
  empty: boolean;
}
interface EditorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
interface EditorOptions {
  extensions?: readonly Extension[];
  content?: EditorContent;
  editable?: boolean;
  label?: string;
}
interface EditorEventMap {
  change: {
    editor: Editor;
    remote: boolean;
  };
  update: {
    editor: Editor;
  };
  focus: {
    editor: Editor;
    event: FocusEvent;
  };
  blur: {
    editor: Editor;
    event: FocusEvent;
  };
  destroy: {
    editor: Editor;
  };
  error: {
    editor: Editor;
    error: unknown;
  };
}
type EditorCommands = { [Name in CommandName]: (...args: Parameters<CommandRegistry[Name]>) => boolean; };
type EditorQueries = { [Name in QueryName]: (...args: Parameters<QueryRegistry[Name]>) => ReturnType<QueryRegistry[Name]>; };
type ScrollMargin = number | {
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
  readonly left?: number;
};
export declare class Editor {
  readonly schema: Schema;
  readonly commands: EditorCommands;
  readonly can: EditorCommands;
  readonly query: EditorQueries;
  private readonly view;
  private readonly commandFactories;
  private readonly queryFactories;
  private readonly transformers;
  private readonly events;
  private lastDoc;
  private destroyed;
  private loading;
  private editable;
  static create(element: HTMLElement, options?: EditorOptions): Promise<Editor>;
  private constructor();
  get isDestroyed(): boolean;
  get isEditable(): boolean;
  get isEmpty(): boolean;
  get dom(): HTMLElement;
  getText(): string;
  getSelection(): EditorSelection;
  getSelectionRect(): EditorRect | null;
  getTextBeforeCursor(): string;
  getAttributes(name: string): Record<string, unknown>;
  getJSON(): JSONContent;
  isActive(name: string, attrs?: Record<string, unknown>): boolean;
  getHTML(): string;
  setContent(content: EditorContent): void;
  setEditable(editable: boolean): void;
  setScrollMargin(margin: ScrollMargin): void;
  focus(): void;
  on<Name extends keyof EditorEventMap>(name: Name, listener: (payload: EditorEventMap[Name]) => void): () => void;
  off<Name extends keyof EditorEventMap>(name: Name, listener: (payload: EditorEventMap[Name]) => void): void;
  destroy(): void;
  private currentDoc;
  private reportListenerError;
  private createCommandProxy;
  private createQueryProxy;
  private run;
  private dispatch;
  private transform;
  private keepDepth;
  private assertAlive;
}
interface CommandRegistry {
  selectAll: () => Command;
  undo: () => Command;
  redo: () => Command;
  setParagraph: () => Command;
  deleteRange: (from: number, to: number) => Command;
  replaceContent: (content: EditorContent) => Command;
  insertContent: (content: EditorContent) => Command;
  insertText: (text: string) => Command;
  setTextSelection: (from: number, to?: number) => Command;
  selectAt: (target: Node, point?: {
    left: number;
    top: number;
  }) => Command;
}
type CommandName = keyof CommandRegistry;
type CommandFactory = (...args: never[]) => Command;
type CommandFactories = { [Name in CommandName]?: CommandRegistry[Name]; };
interface FoundItem {
  name: string;
  attrs: Record<string, unknown>;
  text: string;
  from: number;
  to: number;
}
interface QueryRegistry {
  selectedText: () => string;
  textBetween: (from: number, to: number) => string;
  findNodes: (names: readonly string[]) => FoundItem[];
  findMarks: (names: readonly string[]) => FoundItem[];
}
type QueryName = keyof QueryRegistry;
type QueryFactory = (state: EditorState, ...args: never[]) => unknown;
type QueryFactories = { [Name in QueryName]?: (state: EditorState, ...args: Parameters<QueryRegistry[Name]>) => ReturnType<QueryRegistry[Name]>; };
interface AttributeSpec {
  default: unknown;
  parse(element: HTMLElement): unknown;
  render(value: unknown): Record<string, string> | null;
  validate?(value: unknown): void;
  clean?(value: unknown): unknown;
}
interface GlobalAttributes {
  types: readonly string[];
  attributes: Record<string, AttributeSpec>;
}
interface ExtensionContext<Options> {
  schema: Schema;
  options: Options;
}
interface ExtensionConfig<Options> {
  name: string;
  priority?: number;
  defaultOptions: Options;
  nodes?(options: Options): Record<string, NodeSpec>;
  marks?(options: Options): Record<string, MarkSpec>;
  attributes?(options: Options): GlobalAttributes[];
  schemaOptions?(options: Options): unknown;
  commands?(context: ExtensionContext<Options>): CommandFactories;
  queries?(context: ExtensionContext<Options>): QueryFactories;
  keymap?(context: ExtensionContext<Options>): Record<string, Command>;
  inputRules?(context: ExtensionContext<Options>): InputRule[];
  plugins?(context: ExtensionContext<Options>): Plugin[];
  replacesHistory?: boolean;
  isRemoteTransaction?(transaction: Transaction): boolean;
  pausesInputRules?(state: EditorState, context: ExtensionContext<Options>): boolean;
  transformTransaction?(transaction: Transaction, state: EditorState, context: ExtensionContext<Options>): Transaction | null | undefined;
}
interface Extension<Options = unknown> {
  readonly name: string;
  readonly priority: number;
  readonly options: Options;
  readonly config: ExtensionConfig<Options>;
  configure(options: Partial<Options>): Extension<Options>;
}
export declare const DEFAULT_PRIORITY = 100;
export declare function defineExtension<Options = Record<string, never>>(config: ExtensionConfig<Options>): Extension<Options>;
export declare const Base: Extension<Record<string, never>>;
export declare function normalizeColor(input: unknown): string | null;
export declare const SCHEMA_VERSION = 1;
export declare function holdsAttrRules(node: Node$1): boolean;
export declare const MAX_CONTENT_DEPTH = 256;
export declare function repairContent(schema: Schema, node: unknown): unknown;
export declare function cleanContent(schema: Schema, content: unknown): JSONContent | null;
export declare const MAX_EDIT_DEPTH = 32;
export declare function limitDepth(command: Command): Command;
export declare function readPendingSelection(view: EditorView): void;
type ViveEditorErrorCode = "INVALID_CONTENT" | "SCHEMA_TOO_NEW" | "DESTROYED" | "DUPLICATE_EXTENSION" | "DUPLICATE_COMMAND" | "DUPLICATE_QUERY" | "SCHEMA_CONFLICT" | "INVALID_SCHEMA" | "MISSING_SCHEMA_ITEM" | "UNKNOWN_COMMAND" | "UNKNOWN_QUERY" | "INVALID_TRANSACTION" | "TOO_DEEP";
export declare class ViveEditorError extends Error {
  readonly code: ViveEditorErrorCode;
  constructor(code: ViveEditorErrorCode, message: string, options?: {
    cause?: unknown;
  });
}
export declare function createSchema(extensions: readonly Extension[]): Schema;
export declare const FINGERPRINT_VERSION = 3;
export declare function schemaFingerprint(schema: Schema): Promise<string>;
export declare function markInputRule(pattern: RegExp, markType: MarkType): InputRule;
export declare function textInputRule(pattern: RegExp, replacement: string): InputRule;
export declare function cleanPastedHtml(html: string): string;
export declare const REMOTE_META = "viveRemote";
export declare function isRemote(transaction: Transaction): boolean;
export declare function getNodeType(schema: Schema, name: string): NodeType;
export declare function getMarkType(schema: Schema, name: string): MarkType;
export declare const ANNOTATION_GROUP = "annotation";
export declare function isAnnotationMark(type: MarkType): boolean;
export declare const DEFAULT_ALLOWED_PROTOCOLS: readonly string[];
export declare function isAllowedUrl(url: string, protocols?: readonly string[]): boolean;
export declare function cleanUrl(value: unknown, protocols?: readonly string[]): string | null;
export type { AttributeCleaner, AttributeSpec, AttributeValidator, CleanAttribute, CommandFactories, CommandFactory, CommandName, CommandRegistry, DefaultedCleanAttribute, EditorCommands, EditorContent, EditorEventMap, EditorOptions, EditorQueries, EditorRect, EditorSelection, Extension, ExtensionConfig, ExtensionContext, FoundItem, GlobalAttributes, JSONContent, JSONMark, QueryFactories, QueryFactory, QueryName, QueryRegistry, ScrollMargin, ViveEditorErrorCode };
