import * as decoding from 'lib0/decoding'

const CONTENT = 31
const GC = 0
const SKIP = 10
const HAS_ORIGIN = 128
const HAS_RIGHT_ORIGIN = 64
const HAS_PARENT_SUB = 32
const XML_ELEMENT = 3
const XML_HOOK = 5

function skipId(decoder: decoding.Decoder): void {
  decoding.readVarUint(decoder)
  decoding.readVarUint(decoder)
}

function skipContent(decoder: decoding.Decoder, info: number): void {
  switch (info & CONTENT) {
    case 1:
      decoding.readVarUint(decoder)
      return
    case 2: {
      const length = decoding.readVarUint(decoder)
      for (let index = 0; index < length; index++) decoding.readVarString(decoder)
      return
    }
    case 3:
      decoding.readVarUint8Array(decoder)
      return
    case 4:
    case 5:
      decoding.readVarString(decoder)
      return
    case 6:
      decoding.readVarString(decoder)
      decoding.readVarString(decoder)
      return
    case 7: {
      const kind = decoding.readVarUint(decoder)
      if (kind === XML_ELEMENT || kind === XML_HOOK) decoding.readVarString(decoder)
      return
    }
    case 8: {
      const length = decoding.readVarUint(decoder)
      for (let index = 0; index < length; index++) decoding.readAny(decoder)
      return
    }
    case 9:
      decoding.readVarString(decoder)
      decoding.readAny(decoder)
      return
    default:
      throw new RangeError('Unknown content')
  }
}

function skipStruct(decoder: decoding.Decoder): void {
  const info = decoding.readUint8(decoder)
  const kind = info & CONTENT
  if (kind === GC || kind === SKIP) {
    decoding.readVarUint(decoder)
    return
  }
  if (info & HAS_ORIGIN) skipId(decoder)
  if (info & HAS_RIGHT_ORIGIN) skipId(decoder)
  if ((info & (HAS_ORIGIN | HAS_RIGHT_ORIGIN)) === 0) {
    if (decoding.readVarUint(decoder) === 1) decoding.readVarString(decoder)
    else skipId(decoder)
    if (info & HAS_PARENT_SUB) decoding.readVarString(decoder)
  }
  skipContent(decoder, info)
}

export function countStructs(update: Uint8Array, most: number): number | null {
  try {
    const decoder = decoding.createDecoder(update)
    const groups = decoding.readVarUint(decoder)
    let count = 0
    for (let group = 0; group < groups; group++) {
      const structs = decoding.readVarUint(decoder)
      count += structs
      if (count > most) return count
      skipId(decoder)
      for (let index = 0; index < structs; index++) skipStruct(decoder)
    }
    return count
  } catch {
    return null
  }
}
