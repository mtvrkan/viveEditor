import type { Locale } from './index'

export type ShowcaseCopy = {
  label: string
  window: string
  paste: {
    from: string
    to: string
    raw: string[]
    items: string[]
    levels: number[]
    done: string
  }
  files: { open: string; save: string; doc: string; lines: number; formats: string[] }
  search: { query: string; parts: string[]; count: string; replace: string }
  video: { url: string; title: string; note: string; requests: string }
  tables: { head: string[]; rows: string[][]; merged: string }
  math: { lead: string; tail: string; note: string; people: string[] }
  tidy: { text: string; clear: string; paint: string }
  outline: { heads: string[]; levels: number[]; issues: string[]; count: string }
  draft: {
    title: string
    text: string
    saved: string
    closed: string
    restored: string
    undo: string
  }
}

export const SHOWCASE: Record<Locale, ShowcaseCopy> = {
  tr: {
    label: 'Özellik önizlemesi',
    window: 'makale.html',
    paste: {
      from: 'Word’den gelen',
      to: 'viveEditor’de',
      raw: ['·   Toplantı notları', '·   Bütçe', 'o      Ek ödenek', '·   Takvim'],
      items: ['Toplantı notları', 'Bütçe', 'Ek ödenek', 'Takvim'],
      levels: [0, 0, 1, 0],
      done: 'Temiz liste',
    },
    files: {
      open: 'Aç',
      save: 'Farklı kaydet',
      doc: 'rapor',
      lines: 5,
      formats: ['Word (.docx)', 'Markdown (.md)', 'HTML (.html)', 'Yazdır'],
    },
    search: {
      query: 'İSTANBUL',
      parts: ['Yarın ', 'İstanbul', ' ofisinde toplanıyoruz; ', 'istanbul', ' ekibi de katılacak.'],
      count: '2 sonuç',
      replace: 'Tümünü değiştir',
    },
    video: {
      url: 'youtube.com/watch?v=…',
      title: 'Ürün tanıtımı',
      note: 'Oynat’a basılana kadar hiçbir şey yüklenmez',
      requests: 'Sağlayıcıya 0 istek',
    },
    tables: {
      head: ['Bölüm', 'Durum', 'Teslim'],
      rows: [
        ['Giriş', 'Hazır', 'Pazartesi'],
        ['Röportaj', 'Düzeltmede', 'Salı'],
        ['Kapanış', 'Taslak', 'Salı'],
      ],
      merged: 'Salı',
    },
    math: {
      lead: 'Dairenin alanı ',
      tail: ' ile hesaplanır.',
      note: 'Kaynak: geometri ders notları.',
      people: ['@Editör', '@Yazar', '@Çevirmen'],
    },
    tidy: {
      text: 'Bu paragraf Word’den karışık biçimle geldi.',
      clear: 'Biçimi temizle',
      paint: 'Biçim boyacısı',
    },
    outline: {
      heads: ['Giriş', 'Yöntem', 'Bulgular', 'Sonuç'],
      levels: [1, 2, 4, 2],
      issues: ['Görselde alternatif metin yok', 'Başlık düzeyi atlandı', 'Düşük kontrastlı metin'],
      count: '3 sorun',
    },
    draft: {
      title: 'Haftalık bülten',
      text: 'Bu hafta yeni sürüm çıktı; taslak her duraksamada kaydediliyor.',
      saved: 'Kaydedildi · az önce',
      closed: 'Sekme kapandı',
      restored: 'Taslak geri yüklendi',
      undo: 'Geri al',
    },
  },
  en: {
    label: 'Feature preview',
    window: 'article.html',
    paste: {
      from: 'From Word',
      to: 'In viveEditor',
      raw: ['·   Meeting notes', '·   Budget', 'o      Extra funds', '·   Schedule'],
      items: ['Meeting notes', 'Budget', 'Extra funds', 'Schedule'],
      levels: [0, 0, 1, 0],
      done: 'Clean list',
    },
    files: {
      open: 'Open',
      save: 'Save as',
      doc: 'report',
      lines: 5,
      formats: ['Word (.docx)', 'Markdown (.md)', 'HTML (.html)', 'Print'],
    },
    search: {
      query: 'İSTANBUL',
      parts: [
        'We meet at the ',
        'İstanbul',
        ' office tomorrow; the ',
        'istanbul',
        ' team joins too.',
      ],
      count: '2 results',
      replace: 'Replace all',
    },
    video: {
      url: 'youtube.com/watch?v=…',
      title: 'Product tour',
      note: 'Nothing loads until Play is pressed',
      requests: '0 requests to the provider',
    },
    tables: {
      head: ['Section', 'Status', 'Due'],
      rows: [
        ['Intro', 'Ready', 'Monday'],
        ['Interview', 'Editing', 'Tuesday'],
        ['Closing', 'Draft', 'Tuesday'],
      ],
      merged: 'Tuesday',
    },
    math: {
      lead: 'The area of a circle is ',
      tail: '.',
      note: 'Source: geometry lecture notes.',
      people: ['@Editor', '@Author', '@Translator'],
    },
    tidy: {
      text: 'This paragraph came from Word with mixed formatting.',
      clear: 'Clear formatting',
      paint: 'Format painter',
    },
    outline: {
      heads: ['Introduction', 'Method', 'Findings', 'Conclusion'],
      levels: [1, 2, 4, 2],
      issues: ['Image has no alt text', 'Heading level skipped', 'Low-contrast text'],
      count: '3 issues',
    },
    draft: {
      title: 'Weekly newsletter',
      text: 'A new release shipped this week; the draft saves at every pause.',
      saved: 'Saved · just now',
      closed: 'Tab closed',
      restored: 'Draft restored',
      undo: 'Undo',
    },
  },
}
