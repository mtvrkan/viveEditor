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
  busy: string
  count: string
  review: string
  closeReview: string
  suggestions: string
  closeSuggestions: string
  suggest: string
  suggestingOn: string
  suggestingOff: string
  inserted: string
  deleted: string
  replaced: string
  accept: string
  reject: string
  acceptOne: string
  rejectOne: string
  acceptAll: string
  rejectAll: string
  accepted: string
  rejected: string
  acceptedAll: string
  rejectedAll: string
  emptySuggestions: string
  suggestRefused: string
  suggestionCount: string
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
    busy: 'Çok sayıda yorum gönderiliyor. Biraz bekleyip yeniden deneyin.',
    count: '{count} açık yorum',
    review: 'İnceleme',
    closeReview: 'İnceleme panelini kapat',
    suggestions: 'Öneriler',
    closeSuggestions: 'Önerileri kapat',
    suggest: 'Öneri modu',
    suggestingOn: 'Öneri modu açık',
    suggestingOff: 'Öneri modu kapalı',
    inserted: 'Ekledi: «{inserted}»',
    deleted: 'Sildi: «{deleted}»',
    replaced: 'Değiştirdi: «{deleted}» → «{inserted}»',
    accept: 'Kabul et',
    reject: 'Reddet',
    acceptOne: '{owner} önerisini kabul et',
    rejectOne: '{owner} önerisini reddet',
    acceptAll: 'Tümünü kabul et',
    rejectAll: 'Tümünü reddet',
    accepted: 'Öneri kabul edildi',
    rejected: 'Öneri reddedildi',
    acceptedAll: 'Tüm öneriler kabul edildi',
    rejectedAll: 'Tüm öneriler reddedildi',
    emptySuggestions: 'Bekleyen öneri yok. Öneri modunu açıp metni düzenleyebilirsiniz.',
    suggestRefused:
      'Öneri modunda yalnızca metin değişiklikleri izlenir; biçimlendirme ve yapı değişiklikleri kapalı.',
    suggestionCount: '{count} bekleyen öneri',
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
    busy: 'Too many comments are being sent. Wait a moment and try again.',
    count: '{count} open comments',
    review: 'Review',
    closeReview: 'Close the review panel',
    suggestions: 'Suggestions',
    closeSuggestions: 'Close suggestions',
    suggest: 'Suggest changes',
    suggestingOn: 'Suggestion mode on',
    suggestingOff: 'Suggestion mode off',
    inserted: 'Added: “{inserted}”',
    deleted: 'Deleted: “{deleted}”',
    replaced: 'Replaced: “{deleted}” → “{inserted}”',
    accept: 'Accept',
    reject: 'Reject',
    acceptOne: 'Accept {owner} suggestion',
    rejectOne: 'Reject {owner} suggestion',
    acceptAll: 'Accept all',
    rejectAll: 'Reject all',
    accepted: 'Suggestion accepted',
    rejected: 'Suggestion rejected',
    acceptedAll: 'All suggestions accepted',
    rejectedAll: 'All suggestions rejected',
    emptySuggestions: 'No pending suggestions. Turn on Suggest changes and edit the text.',
    suggestRefused:
      'Suggestion mode only tracks text changes; formatting and structure changes are off.',
    suggestionCount: '{count} pending suggestions',
  },
}

export const reviewMessages = (
  locale: Locale,
  overrides: Partial<ReviewMessages> = {},
): ReviewMessages => ({ ...REVIEW_MESSAGES[locale], ...overrides })
