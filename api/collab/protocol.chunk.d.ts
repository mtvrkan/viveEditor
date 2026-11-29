import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
declare const PROTOCOL_VERSION = 1;
interface MessageTypes {
  readonly sync: 0;
  readonly awareness: 1;
  readonly auth: 2;
  readonly reauth: 3;
  readonly access: 4;
  readonly threads: 5;
  readonly error: 6;
  readonly seed: 7;
}
interface CloseCodes {
  readonly badMessage: 4400;
  readonly unauthorized: 4401;
  readonly forbidden: 4403;
  readonly timeout: 4408;
  readonly schemaMismatch: 4409;
  readonly tooLarge: 4413;
  readonly invalidUpdate: 4422;
  readonly tooMany: 4429;
}
declare const MESSAGE: MessageTypes;
type MessageType = MessageTypes[keyof MessageTypes];
declare const CLOSE: CloseCodes;
declare const RETRY_CLOSE_CODES: ReadonlySet<number>;
declare const MESSAGE_TOO_BIG = 1009;
interface CloseReasons {
  readonly update: "update";
  readonly document: "document";
}
declare const CLOSE_REASON: CloseReasons;
interface ErrorCodes {
  readonly readOnly: "read-only";
}
declare const ERROR: ErrorCodes;
type CollabAccess = "read" | "write";
interface CollabUser {
  id: string;
  name: string;
  color: string;
}
interface AuthRequest {
  protocol: number;
  token: string;
  document: string;
  fingerprint: string;
}
interface ServerLimits {
  message: number;
  documentSize: number;
}
interface AuthResult {
  access: CollabAccess;
  user: CollabUser;
  seed: boolean;
  epoch: string;
  expiresAt: number;
  moderator?: boolean;
  limits?: ServerLimits;
}
type ThreadRejectReason = "read-only" | "disabled" | "invalid" | "exists" | "missing" | "forbidden" | "full" | "busy";
type ServerThreadsMessage = {
  type: "threads";
  threads: unknown;
} | {
  type: "action";
  action: unknown;
  opId?: string;
} | {
  type: "reject";
  opId: string;
  reason: ThreadRejectReason;
};
interface ClientThreadsMessage {
  opId: string;
  action: unknown;
}
declare const DOCUMENT_NAME: RegExp;
declare const FINGERPRINT: RegExp;
declare const COLOR: RegExp;
declare function encodeMessage(type: MessageType, write: (encoder: encoding.Encoder) => void): Uint8Array<ArrayBuffer>;
declare function encodeJson(type: MessageType, value: unknown): Uint8Array<ArrayBuffer>;
declare function encodeAuth(request: AuthRequest): Uint8Array<ArrayBuffer>;
declare function decodeAuth(decoder: decoding.Decoder): AuthRequest;
declare function readJson(decoder: decoding.Decoder): unknown;
declare function isCollabUser(value: unknown): value is CollabUser;
declare function isThreadsMessage(value: unknown): value is ServerThreadsMessage;
declare function isAuthResult(value: unknown): value is AuthResult;
export { isThreadsMessage as A, ThreadRejectReason as C, encodeMessage as D, encodeJson as E, isAuthResult as O, ServerThreadsMessage as S, encodeAuth as T, MessageType as _, COLOR as a, RETRY_CLOSE_CODES as b, CloseReasons as c, DOCUMENT_NAME as d, ERROR as f, MESSAGE_TOO_BIG as g, MESSAGE as h, CLOSE_REASON as i, readJson as j, isCollabUser as k, CollabAccess as l, FINGERPRINT as m, AuthResult as n, ClientThreadsMessage as o, ErrorCodes as p, CLOSE as r, CloseCodes as s, AuthRequest as t, CollabUser as u, MessageTypes as v, decodeAuth as w, ServerLimits as x, PROTOCOL_VERSION as y };
