export { DocxError, type DocxErrorCode } from './errors.js'
export {
  DEFAULT_IMPORT_LIMITS,
  type DocxImport,
  type ImportedComment,
  type ImportedThread,
  type ImportLimits,
  type ImportOptions,
  type ImportWarning,
  type ImportWarningCode,
  importDocx,
} from './read.js'
export {
  DOCX_MIME,
  type ExportComment,
  type ExportLimits,
  type ExportOptions,
  type ExportSource,
  type ExportThread,
  exportDocx,
} from './write.js'
