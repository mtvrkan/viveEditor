# Tablolar

> Birleşik hücreler, başlık satırı, sürüklenen sütun ve satır boyutları, hücre hizası ve rengi, kenarlıklar, renkli satırlar ve tablo paneli.

URL: https://editor.vivepdf.com/dokumantasyon/tablolar/
Son güncelleme: 2026-11-23

`@viveeditor/ext-table` editöre tablo ekler: hücreleri birleştirme, başlık satırları, sürükleyerek sütun genişliği ayarlama, hücre hizası ve rengi, tablo genişliği, kenarlıklar, renkli satırlar ve hücreler arasında `Tab` ile gezinme. Kaydedilen HTML sütun genişliklerini taşır, böylece tablo her sitede aynı görünür. Bu sayfa eklentiyi kurmayı, tablo panelini, sağ tık menüsünü ve klavye kullanımını anlatır.

## Kurulum

```ts
import { Editor } from '@viveeditor/core'
import { Table } from '@viveeditor/ext-table'
import '@viveeditor/ext-table/style.css'

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [Table],
})

editor.commands.insertTable({ rows: 3, cols: 3, headerRow: true })
```

Tek betikli kurulumda tablo eklentisi zaten yüklüdür.

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `resizable` | `true` | Sütun kenarını sürükleyerek genişlik, satırın alt kenarını sürükleyerek yükseklik ayarlamayı açar. |
| `cellMinWidth` | `48` | Bir sütunun piksel olarak en küçük genişliği. |
| `maxSize` | `20` | `insertTable` ile eklenebilecek en fazla satır ve sütun sayısı. |

## Tablo eklemek

- Araç çubuğundaki tablo düğmesi 6×6'lık bir ızgara açar. Fareyle ya da ok tuşlarıyla boyutu seçip tıklayın veya `Enter` tuşuna basın. Tablo başlık satırıyla eklenir.
- `/` menüsünde "Tablo" girişi başlık satırlı 3×3 bir tablo ekler (`/tablo`).
- Kodla eklemek için `insertTable({ rows, cols, headerRow })` kullanın. Değer verilmezse tablo 3×3 olur ve başlık satırıyla başlar.

Boş bir paragrafta eklenen tablo o paragrafın yerini alır. Tablonun içine ikinci bir tablo eklenemez.

## Tablo paneli

İmleç bir tablonun içindeyken araç çubuğundaki tablo düğmesi ızgara yerine tablo panelini açar. Panelde iki sekme vardır:

| Sekme | Araçlar |
| --- | --- |
| Hücre | Yatay hizalama (Sola, Ortala, Sağa, İki yana), Dikey hizalama (Üst, Orta, Alt), Hücre rengi; Hücreleri birleştir, Hücreyi böl, Satırı seç, Sütunu seç; Üste satır ekle, Alta satır ekle, Sola sütun ekle, Sağa sütun ekle; Satırı sil, Sütunu sil; Başlık satırı, Başlık sütunu |
| Tablo | Genişlik (Otomatik, Tam genişlik), Tablo hizası (Sola, Ortala), Kenarlıklar (Tüm kenarlıklar, Yalnızca satırlar, Kenarlıksız), Satırları renklendir, Kenarlık rengi; Sütunları eşitle, Sütunu genişlet, Sütunu daralt, Satırı yükselt, Satırı alçalt, Satır yüksekliğini sıfırla, Tabloyu seç; Tabloyu sil |

Panel siz çalışırken açık kalır, böylece birkaç şeyi art arda değiştirebilirsiniz; her değişiklik hemen uygulanır ve tek bir geri alma onu geri getirir. O an uygulanamayan araçlar devre dışı görünür. Örneğin tek bir hücre seçiliyken "Hücreleri birleştir" kullanılamaz. "Tabloyu sil" paneli kapatır. Sekmeler arasında `←` ve `→` ile geçilir, panel `Esc` ile kapanır.

## Hücre hizası ve rengi

"Yatay hizalama" hücrenin tüm içeriğini sola, ortaya, sağa ya da iki yana yaslar. "Dikey hizalama" içeriği üste, ortaya ya da alta yerleştirir. Araç çubuğundaki hizalama menüsü hücre içindeki tek tek paragrafları hizalamaya devam eder.

"Hücre rengi" hücreye yedi açık arka plan renginden birini verir; üstü çizili daire rengi kaldırır. Paletin altından renk seçiciyle istediğiniz rengi seçebilir ya da `#1a73e8` gibi bir renk kodu yazabilirsiniz; son kullandığınız renkler de orada listelenir.

Hücre araçlarının hepsi imlecin bulunduğu hücreye ya da seçili hücrelerin tümüne uygulanır. Hücre seçmek için fareyle sürükleyin ya da "Satırı seç" ve "Sütunu seç" seçeneklerini kullanın. Değerler her hücrede stil olarak kaydedilir: `<td style="text-align: center; background-color: #cde8ff; vertical-align: middle">`. Word ve Google Dokümanlar'dan yapıştırılan arka plan renkleri, düz beyaz dışında korunur.

Komutlar `setCellTextAlign('center' | 'right' | 'justify' | null)`, `setCellVerticalAlign('middle' | 'bottom' | null)` ve `setCellBackground(color)`; `null` sırasıyla sola, üste ve renksiz hale döndürür. `editor.query.cellStyle()` imlecin bulunduğu hücre için `{ background, verticalAlign, textAlign }` döndürür.

## Tablo genişliği, hizası ve kenarlıkları

"Tablo" sekmesi tablonun bütününe ait ayarları içerir:

- **Genişlik**: "Otomatik" verdiğiniz sütun genişliklerini korur; "Tam genişlik" tabloyu metin sütunu boyunca uzatır.
- **Tablo hizası**: tablolar varsayılan olarak solda durur; "Ortala" metin sütunundan dar bir tabloyu ortaya alır.
- **Kenarlıklar**: "Tüm kenarlıklar" (varsayılan), "Yalnızca satırlar" (satırlar arasında çizgi var, sütunlar arasında yok) ya da "Kenarlıksız". Kenarlıksız tablo, hücreler görünsün diye editörde kesik çizgili bir kılavuz taşır; bu kılavuz yayın sayfasında çıkmaz.
- **Satırları renklendir**: satırları birer atlayarak gölgeler. Kendi rengi olan hücre rengini korur.
- **Kenarlık rengi**: tablo çizgilerinin rengi; kısa bir paletten ya da herhangi bir renk koduyla verilir. "Varsayılan" stil dosyasındaki renge döner.
- **Sütunları eşitle** bütün sütunlara aynı genişliği verir. En az bir sütunun genişliği verilmişse çalışır.

Tablo bu değerleri data öznitelikleri olarak, kenarlık rengini de bir CSS değişkeni olarak taşır:

```html
<table data-width="full" data-align="center" data-border="rows" data-striped="true" style="--vive-table-border-color: #98a2b3">
```

Editörün stil dosyası bunları zaten çizer. Aynı görünümü kendi sayfalarınızda göstermek için şu kuralları oraya da ekleyin:

```css
table[data-width="full"] { width: 100%; }
table[data-align="center"] { margin-inline: auto; }
td, th { border: 1px solid var(--vive-table-border-color, hsl(220 13% 85%)); }
table[data-border="rows"] :is(td, th) { border-inline-width: 0; }
table[data-border="none"] :is(td, th) { border-width: 0; }
table[data-striped="true"] tr:nth-child(even) > td { background-color: hsl(220 14% 95%); }
```

[Sunucu temizleyicisi](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) bu değerlerin hepsini korur. Kodda `setTableWidth('full' | null)`, `setTableAlign('center' | null)`, `setTableBorder('rows' | 'none' | null)`, `setTableStriped(true | false)` ve `setTableBorderColor(color | null)` kullanın; `editor.query.tableStyle()` `{ width, align, border, striped, borderColor }` döndürür.

## Sağ tık menüsü

Bir tabloya sağ tıklayınca "Hücre", "Satır" ve "Sütun" alt menüleri, tablo panelini açan "Tablo özellikleri…" ve "Tabloyu sil" seçeneklerinden oluşan bir menü açılır. Hücre alt menüsünde yatay ve dikey hizalama, birleştirme ve bölme; Satır ve Sütun alt menülerinde ekleme, silme, seçme ve başlık yapma bulunur; Satır menüsünde ayrıca "Satırı yükselt", "Satırı alçalt" ve "Satır yüksekliğini sıfırla", Sütun menüsünde "Sütunları eşitle" vardır. Klavyeden `Shift+F10` ya da menü tuşu aynı menüyü açar. Menünün nasıl çalıştığı [Araç çubuğu ve kısayollar](https://editor.vivepdf.com/dokumantasyon/arac-cubugu-ve-kisayollar/) sayfasında.

## Birleştirilmiş hücreler

Fareyle sürükleyerek birden fazla hücre seçin ve tablo panelinden ya da sağ tık menüsünden "Hücreleri birleştir" seçeneğine basın. Birleşik bir hücreyi eski haline getirmek için içine tıklayıp "Hücreyi böl" seçeneğini kullanın. Birleştirilmiş hücreler Word dosyasına kaydedilirken de korunur.

## Başlık satırı ve sütunu

"Başlık satırı" ilk satırı başlık hücrelerine çevirir ya da geri alır; "Başlık sütunu" aynısını ilk sütun için yapar. Başlık hücreleri HTML'de `th` olarak yazılır, ekran okuyucular bu sayede satır ve sütun başlıklarını duyurur. Kodda `toggleHeaderRow()` ve `toggleHeaderColumn()` komutlarını kullanın.

## Sütun genişlikleri

`resizable` açıkken bir sütunun sağ kenarını sürükleyerek genişliğini değiştirin. Klavyeyle çalışıyorsanız tablo panelindeki "Sütunu genişlet" ve "Sütunu daralt" imlecin bulunduğu sütunu 40 piksel değiştirir. Sütun `cellMinWidth` değerinden daha dar olamaz.

Genişlik verilmiş tablolar kaydedilen HTML'de bir `colgroup` ve sütun başına `width` stili taşır. Tablonun kendisine de toplam genişlik yazılır; bazı sütunların genişliği yoksa ya da tablo tam genişlikteyse bu değer en küçük genişlik olarak kullanılır. Hiç genişlik verilmemiş tablolar stil taşımaz.

## Satır yükseklikleri

`resizable` açıkken bir satırın alt kenarına gelin: yatay bir tutamaç belirir. Satırı yükseltmek ya da alçaltmak için tutamacı sürükleyin, fareyi bırakınca yükseklik kalır; tek bir geri alma onu geri getirir. Tutamaca çift tıklamak satırı otomatik yüksekliğe döndürür. Sütun kenarına yakın yerde sütun tutamacı önceliklidir. Klavyeyle tablo panelinin Tablo sekmesindeki ya da sağ tık menüsünün Satır alt menüsündeki "Satırı yükselt" ve "Satırı alçalt" seçeneklerini kullanın. Bunlar imlecin bulunduğu ya da seçili satırları 16 piksel değiştirir; "Satır yüksekliğini sıfırla" yüksekliği kaldırır.

Yükseklik bir en küçük yüksekliktir: satır içeriğinden kısa olamaz, daha çok yazdıkça uzar. Yükseklikler 24 ile 2000 piksel arasındadır ve satıra stil olarak kaydedilir: `<tr style="height: 48px">`. [Sunucu temizleyicisi](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) bunları korur, Word de "en az" satır yüksekliği olarak kaydeder.

## Dokunmatik ekranlarda

Telefonda ya da tablette bir hücreye dokunun: sağ kenarında ve alt kenarında birer küçük tutamaç belirir. Sütun genişliği için sağdaki tutamacı yana, satır yüksekliği için alttakini yukarı ya da aşağı sürükleyin; parmağınızı kaldırınca boyut kalır, tek bir geri alma onu geri getirir. Birleştirilmiş ya da seçili hücrelerde tutamaçlar dış sağ ve alt kenarda durur. Tutamaçlar yalnızca parmak ya da kalemle dokununca çıkar, fareyle hiç çıkmaz; yazarken, kaydırırken, salt okunur modda ve `resizable` kapalıyken gizlenir. Başka bir yerde kaydırmak sayfayı kaydırır, uzun basmak yine metin seçer. Ekran okuyucular tutamaçları atlar; aynı işlemler klavyeyle tablo panelinde ve sağ tık menüsünde vardır.

## Klavye

- `Tab` sonraki hücreye geçer. Son hücrede yeni bir satır ekler.
- `Shift+Tab` önceki hücreye döner.
- `Esc` ve ardından `Tab` odağı tablodan ve editörden çıkarır.
- `Shift+F10` ya da menü tuşu tablonun sağ tık menüsünü açar.

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `insertTable(options)` | Tablo ekler. |
| `addRowBefore()`, `addRowAfter()` | Satır ekler. |
| `addColumnBefore()`, `addColumnAfter()` | Sütun ekler. |
| `deleteRow()`, `deleteColumn()`, `deleteTable()` | Satırı, sütunu ya da tabloyu siler. |
| `mergeCells()`, `splitCell()` | Hücreleri birleştirir ya da böler. |
| `toggleHeaderRow()`, `toggleHeaderColumn()` | Başlık satırını ya da sütununu açıp kapatır. |
| `resizeColumn(delta)` | İmlecin bulunduğu sütunu piksel olarak genişletir ya da daraltır. |
| `setRowHeight(height)` | İmlecin bulunduğu ya da seçili satırların en küçük yüksekliğini piksel olarak verir; `null` otomatiğe döner. |
| `resizeRow(delta)` | Bu satırları şu anki yüksekliklerinden başlayarak piksel olarak yükseltir ya da alçaltır. |
| `setCellBackground(color)` | Seçili hücrelerin arka plan rengini verir ya da (`null` ile) kaldırır. |
| `setCellVerticalAlign(align)` | Seçili hücrelerin dikey hizasını verir: `'middle'`, `'bottom'` ya da üst için `null`. |
| `setCellTextAlign(align)` | Seçili hücrelerin yatay hizasını verir: `'center'`, `'right'`, `'justify'` ya da sol için `null`. |
| `setTableWidth(width)` | `'full'` tabloyu metin sütunu boyunca uzatır; `null` otomatik genişliğe döner. |
| `setTableAlign(align)` | `'center'` tabloyu ortalar; `null` sola geri alır. |
| `setTableBorder(border)` | `'rows'` ya da `'none'`; `null` tüm kenarlıklara döner. |
| `setTableStriped(striped)` | Renkli satırları açar (`true`) ya da kapatır (`false`). |
| `setTableBorderColor(color)` | Kenarlık rengini verir ya da (`null` ile) kaldırır. |
| `selectRow()`, `selectColumn()`, `selectTable()` | Satırı, sütunu ya da tablonun bütün hücrelerini seçer. |
| `distributeColumns()` | Bütün sütunlara aynı genişliği verir. |

`editor.query.inTable()` imleç bir tablonun içindeyse `true` döner; `cellStyle()` ve `tableStyle()` hücrenin ve tablonun değerlerini, tablo dışında `null` döndürür. `rowHeight()` seçili satırların yüksekliğini, yükseklik yoksa ya da satırlar farklıysa `null` döndürür. Komutları önce denemek için `editor.can.mergeCells()` gibi `can` biçimini kullanın.

Tablolar Markdown ve Word dosyalarına da kaydedilir. Word hücre hizasını ve rengini, satır yüksekliklerini, tablo genişliğini, hizasını, kenarlıklarını, kenarlık rengini ve renkli satırları korur; ayrıntılar [Dosya aç, kaydet, yazdır](https://editor.vivepdf.com/dokumantasyon/dosya-ac-kaydet-yazdir/) sayfasında.

## Sütun genişlikleri yayın sayfasında korunur mu?

Evet. Genişlikler kaydedilen HTML'e colgroup ve stil olarak yazılır, bu yüzden içerik hangi sitede gösterilirse gösterilsin aynı kalır. Sunucu temizleyicisi tablo genişliklerini korur.

## Tablonun içine tablo eklenebilir mi?

Hayır. İmleç bir tablonun içindeyken tablo ekleme komutu çalışmaz; araç çubuğundaki tablo düğmesi o sırada tablo panelini açar.

## Klavyeyle tablodan nasıl çıkarım?

Önce Esc, sonra Tab tuşuna basın. Tab tek başına hücreler arasında gezdiği için bu sıra odağı editörden sonraki öğeye taşır.

## Kenarlıklar ve renkli satırlar sitemde neden farklı görünüyor?

Genişlik, hiza, kenarlık ve renkli satır bilgisi tabloya data öznitelikleri olarak yazılır; bunları editörün stil dosyası çizer. İçeriği gösteren sayfalara "Tablo genişliği, hizası ve kenarlıkları" bölümündeki CSS kurallarını ekleyin.
