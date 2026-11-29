import type { Locale } from '../messages.js'

export interface PresenceMessages {
  people: string
  you: string
  alone: string
  oneOther: string
  others: string
  connecting: string
  connected: string
  offline: string
  offlineDetail: string
  refused: string
  refusedDetail: string
  diverged: string
  divergedDetail: string
  denied: string
  deniedDetail: string
  reset: string
  resetDetail: string
  tooLarge: string
  tooLargeDetail: string
  documentFull: string
  documentFullDetail: string
  retry: string
  readOnly: string
  readOnlyDetail: string
  writable: string
  restored: string
}

const PRESENCE_MESSAGES: Record<Locale, PresenceMessages> = {
  tr: {
    people: 'Bu belgedekiler',
    you: 'siz',
    alone: 'Burada yalnızca siz varsınız',
    oneOther: 'Burada 1 kişi daha var',
    others: 'Burada {count} kişi daha var',
    connecting: 'Bağlanıyor…',
    connected: 'Bağlı',
    offline: 'Çevrimdışı',
    offlineDetail:
      'Bağlantı koptu, yeniden deneniyor. Değişiklikleriniz bağlantı gelince gönderilir.',
    refused: 'Değişiklik reddedildi',
    refusedDetail:
      'Sunucu son değişikliğinizi kabul etmedi ve bağlantıyı kapattı. Ortak sürümle devam etmek için sayfayı yenileyin.',
    diverged: 'Eşitlenemedi — metninizi kopyalayın',
    divergedDetail:
      'Sunucu, bu kopyanın dayandığı değişiklikleri artık bilmiyor ve kabul etmedi. Metniniz yalnızca bu cihazda duruyor: sayfayı yenilemeden önce kopyalayın.',
    denied: 'Erişim yok',
    deniedDetail: 'Bu belgeye artık erişiminiz yok.',
    reset: 'Yenileyin',
    resetDetail: 'Bu belge sunucuda değiştirildi. Sayfayı yenileyin.',
    tooLarge: 'Paylaşılamayacak kadar büyük',
    tooLargeDetail:
      'Son değişikliğiniz ({size}) sunucunun kabul ettiğinden ({limit}) büyük ve yalnızca bu cihazda duruyor. Geri alın ya da bir kısmını silin; sığınca kendiliğinden gönderilir.',
    documentFull: 'Belge dolu',
    documentFullDetail:
      'Belge sunucunun izin verdiği boyuta ulaştı. Son değişikliğiniz yalnızca bu cihazda duruyor. Bir kısmını silip yeniden deneyin.',
    retry: 'Yeniden dene',
    readOnly: 'Salt okunur',
    readOnlyDetail: 'Bu belgeyi okuyabilir ama düzenleyemezsiniz.',
    writable: 'Bu belgeyi yeniden düzenleyebilirsiniz.',
    restored: 'Bağlantı yeniden kuruldu.',
  },
  en: {
    people: 'In this document',
    you: 'you',
    alone: 'Only you are here',
    oneOther: '1 other person here',
    others: '{count} other people here',
    connecting: 'Connecting…',
    connected: 'Connected',
    offline: 'Offline',
    offlineDetail:
      'The connection was lost and is being retried. Your changes are sent once it is back.',
    refused: 'Change refused',
    refusedDetail:
      'The server did not accept your last change and closed the connection. Reload the page to continue with the shared copy.',
    diverged: 'Out of sync — copy your text',
    divergedDetail:
      'The server no longer has the changes this copy is built on and refused them. Your text is kept only on this device: copy it before you reload the page.',
    denied: 'No access',
    deniedDetail: 'You no longer have access to this document.',
    reset: 'Reload',
    resetDetail: 'This document was replaced on the server. Reload the page.',
    tooLarge: 'Too large to share',
    tooLargeDetail:
      'Your last change ({size}) is larger than the server accepts ({limit}) and is kept only on this device. Undo it or remove part of it; it is sent as soon as it fits.',
    documentFull: 'Document is full',
    documentFullDetail:
      'The document has reached the size the server allows. Your last change is kept only on this device. Remove part of it and try again.',
    retry: 'Try again',
    readOnly: 'Read only',
    readOnlyDetail: 'You can read this document but not edit it.',
    writable: 'You can edit this document again.',
    restored: 'Connection restored.',
  },
}

export const presenceMessages = (
  locale: Locale,
  overrides: Partial<PresenceMessages> = {},
): PresenceMessages => ({ ...PRESENCE_MESSAGES[locale], ...overrides })
