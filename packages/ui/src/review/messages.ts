import type { Locale } from '../messages.js'

export interface ReviewMessages {
  comments: string
  addComment: string
  closeComments: string
  openThreads: string
  resolvedThreads: string
  filter: string
  detached: string
  empty: string
  emptyResolved: string
  placeholder: string
  replyPlaceholder: string
  save: string
  cancel: string
  reply: string
  resolve: string
  reopen: string
  edit: string
  remove: string
  more: string
  confirmRemove: string
  goToText: string
  edited: string
  you: string
  fromWord: string
  selectFirst: string
  textChanged: string
  refused: string
  added: string
  replied: string
  resolved: string
  reopened: string
  removed: string
  readOnly: string
  count: string
}

export const REVIEW_MESSAGES: Record<Locale, ReviewMessages> = {
  tr: {
    comments: 'Yorumlar',
    addComment: 'Yorum ekle',
    closeComments: 'Yorumları kapat',
    openThreads: 'Açık',
    resolvedThreads: 'Çözülen',
    filter: 'Yorumları süz',
    detached: 'Metinden ayrılmış yorumlar',
    empty: 'Henüz yorum yok. Bir metin seçip Yorum ekle’ye basın.',
    emptyResolved: 'Çözülen yorum yok.',
    placeholder: 'Yorumunuzu yazın',
    replyPlaceholder: 'Yanıt yazın',
    save: 'Kaydet',
    cancel: 'İptal',
    reply: 'Yanıtla',
    resolve: 'Çöz',
    reopen: 'Yeniden aç',
    edit: 'Düzenle',
    remove: 'Sil',
    more: 'Diğer işlemler',
    confirmRemove: 'Bu yorum dizisi silinsin mi?',
    goToText: 'Metne git',
    edited: 'düzenlendi',
    you: 'Siz',
    fromWord: 'Word dosyasından',
    selectFirst: 'Önce yorum yapılacak metni seçin.',
    textChanged: 'Seçilen metin değişti. Metni yeniden seçip tekrar deneyin.',
    refused: 'Yorum kaydedilemedi.',
    added: 'Yorum eklendi',
    replied: 'Yanıt eklendi',
    resolved: 'Yorum çözüldü',
    reopened: 'Yorum yeniden açıldı',
    removed: 'Yorum silindi',
    readOnly: 'Yorumlar yalnızca okunabilir.',
    count: '{count} açık yorum',
  },
  en: {
    comments: 'Comments',
    addComment: 'Add comment',
    closeComments: 'Close comments',
    openThreads: 'Open',
    resolvedThreads: 'Resolved',
    filter: 'Filter comments',
    detached: 'Comments detached from the text',
    empty: 'No comments yet. Select some text and press Add comment.',
    emptyResolved: 'No resolved comments.',
    placeholder: 'Write a comment',
    replyPlaceholder: 'Write a reply',
    save: 'Save',
    cancel: 'Cancel',
    reply: 'Reply',
    resolve: 'Resolve',
    reopen: 'Reopen',
    edit: 'Edit',
    remove: 'Delete',
    more: 'More actions',
    confirmRemove: 'Delete this comment thread?',
    goToText: 'Go to text',
    edited: 'edited',
    you: 'You',
    fromWord: 'From a Word file',
    selectFirst: 'Select the text to comment on first.',
    textChanged: 'The selected text changed. Select it again and retry.',
    refused: 'The comment could not be saved.',
    added: 'Comment added',
    replied: 'Reply added',
    resolved: 'Comment resolved',
    reopened: 'Comment reopened',
    removed: 'Comment deleted',
    readOnly: 'Comments are read-only.',
    count: '{count} open comments',
  },
}

export const reviewMessages = (
  locale: Locale,
  overrides: Partial<ReviewMessages> = {},
): ReviewMessages => ({ ...REVIEW_MESSAGES[locale], ...overrides })
