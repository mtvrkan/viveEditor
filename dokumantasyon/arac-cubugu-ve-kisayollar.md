# Araç çubuğu ve kısayollar

> Araç çubuğu, yazı tipi, boyut ve satır aralığı, liste stili, sağ tık menüsü, / menüsü, blok menüsü, kelime sayacı ve tüm klavye kısayolları.

URL: https://editor.vivepdf.com/dokumantasyon/arac-cubugu-ve-kisayollar/
Son güncelleme: 2026-11-23

viveEditor'ün arayüzü `@viveeditor/ui` paketinden gelir: metnin altında duran yüzen bir araç çubuğu, metin seçince açılan küçük bir balon, tablo, görsel gibi nesnelerde açılan sağ tık menüsü, `/` ile açılan blok menüsü ve kelime sayacı. Bu sayfa her parçanın ne yaptığını, nasıl kapatılacağını ve klavye kısayollarını anlatır. Tek betikli kurulumda ve çerçeve bileşenlerinde araç çubuğu zaten açıktır; npm paketleriyle kendiniz kuruyorsanız `createUI` çağırırsınız.

## Arayüzü kurmak

```ts
import { createUI } from '@viveeditor/ui'
import '@viveeditor/ui/style.css'

const ui = createUI(editor, { locale: 'tr', theme: 'auto' })
```

`createUI` editörün bulunduğu kapsayıcıya yerleşir ve editör kapatılınca kendini kaldırır. Yalnızca komutu kayıtlı araçları gösterir: tablo eklentisi yoksa tablo düğmesi de yoktur. Arayüz editörle yalnızca komutlar ve sorgular üzerinden konuşur.

| Seçenek | Ne yapar |
| --- | --- |
| `locale` | `'tr'` ya da `'en'`. Verilmezse sayfanın `lang` değerine bakar; `tr` ile başlıyorsa Türkçe, değilse İngilizce olur. |
| `messages` | Etiketlerin bir kısmını kendi metinlerinizle değiştirir. |
| `theme` | `'light'` (varsayılan), `'dark'` ya da `'auto'`. Marka renginiz için `--ve-accent` CSS değişkenini kullanın. |
| `readability` | `'atesman'`, `'flesch'` ya da `false`. Varsayılan dile göre seçilir. |
| `bubble` | `false` seçim balonunu kapatır. |
| `slash` | `false` `/` menüsünü kapatır. |
| `contextMenu` | `'objects'` (varsayılan) tabloya, görsele, bağlantıya, kod bloğuna, videoya ya da formüle sağ tıklayınca editörün menüsünü açar; `'always'` düz metinde de açar; `false` her yerde tarayıcının menüsünü bırakır. Ayrıntılar [Sağ tık menüsü](#sağ-tık-menüsü) bölümünde. |
| `source` | `false` HTML kaynağı düğmesini kaldırır. |
| `files` | Dosya menüsü; `false` gizler. Ayrıntılar [Dosya aç, kaydet, yazdır](https://editor.vivepdf.com/dokumantasyon/dosya-ac-kaydet-yazdir/) sayfasında. |
| `exclude` | Gösterilmeyecek araçların adları, örneğin `['fullscreen', 'shortcuts']`. |
| `autosave` | Kaydedilmemiş metnin taslağını tutar. Ayrıntılar [Otomatik taslak](https://editor.vivepdf.com/dokumantasyon/otomatik-taslak/) sayfasında. |
| `plugins` | Bahsetme, emoji, şablon gibi ek menüler `@viveeditor/ui/extras` paketinden buraya takılır. |
| `onError` | Arayüzde oluşan hataları alır. |

## Yüzen araç çubuğu

Araç çubuğu yazı alanının altında durur ve uzun bir yazıda aşağı kaydırırken ekranın altında kalır. Telefonda ekran klavyesi açılınca onun üstüne çıkar.

Soldan sağa şunlar vardır: blok türü düğmesi; yazı tipi ve yazı boyutu; kalın, italik, altı çizili, üstü çizili, satır içi kod, biçimi temizle ve biçim boyacısı; yazı rengi, vurgu ve yazı biçimi (üst simge, alt simge, büyük/küçük harf); madde işaretli liste, numaralı liste, liste stili, görev listesi, alıntı, tablo, görsel, video ve özel karakter; hizalama ve girinti ile satır aralığı; bağlantı ile bul ve değiştir; geri al, yinele, Dosya ve HTML kaynağı; ana hat, erişilebilirlik denetimi, klavye kısayolları ve tam ekran. En sonda kelime sayacı durur.

Alan 560 pikselden darsa yalnızca kalın, italik, bağlantı, geri al ve yinele yerinde kalır, diğer araçlar "Diğer araçlar" menüsüne geçer. Bunlar da sığmazsa önce bağlantı, sonra yinele, sonra geri al menüye geçer; bağlantı seçim araç kutusunda da vardır. Daha geniş alanlarda sığmayan araçlar belirli bir sırayla bu menüye taşınır, ama geri al, yinele ve Dosya hep araç çubuğunda kalır. Menü yalnızca taşınan araçları kategorilere ayırarak gösterir.

HTML kaynağı düğmesi belgenin HTML'ini düzenlenebilir bir metin alanında açar. Kaynak açıkken diğer araçlar devre dışıdır; kapattığınızda değişiklikler editöre uygulanır.

## Yazı tipi, boyut ve satır aralığı

**Yazı tipi** her yazı tipini kendi görünümüyle gösteren bir liste açar; "Varsayılan yazı tipi" seçimdeki yazı tipini kaldırır. Varsayılan listede sekiz aile vardır: `serif`, `sans-serif`, `monospace`, `Arial, Helvetica, sans-serif`, `Georgia, serif`, `'Times New Roman', Times, serif`, `'Courier New', Courier, monospace` ve `Verdana, Geneva, sans-serif`. Kendi yazı tiplerinizi sunmak için `@viveeditor/ext-format` paketindeki `FontFamily` eklentisine `fontFamilies` verin:

```ts
import { Editor } from '@viveeditor/core'
import { FontFamily, formatExtensions } from '@viveeditor/ext-format'

const fontFamilies = ['Inter, sans-serif', 'Georgia, serif', "'Fira Code', monospace"]

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [
    ...formatExtensions.filter((extension) => extension.name !== 'fontFamily'),
    FontFamily.configure({ fontFamilies }),
  ],
})
```

Her girdi, düz adlardan oluşan ve virgülle ayrılan bir aile listesidir: `Inter, sans-serif` ya da `'Fira Code', monospace` gibi. Başka bir şey içeren girdi editör başlarken `TypeError` fırlatır. Yalnızca listedeki yazı tipleri uygulanır: yapıştırılan ya da yüklenen metin, yazı tipi listedeki bir girdiyle eşleşirse ya da ilk yazı tipi adı bir girdinin ilk adıyla aynıysa yazı tipini korur (Word'den gelen `"Times New Roman", serif`, `'Times New Roman', Times, serif` olur); diğerleri atılır. Sunucu temizleyicisi de aynı kuralı uygular.

> **Sunucuya aynı listeyi verin**
>
> Sunucu temizleyicisi yalnızca kendi `fontFamilies` seçeneğindeki yazı tiplerini tutar; varsayılan olarak aynı sekiz aile tanımlıdır. Editördeki listeyi değiştirirseniz temizleyiciye de birebir aynı listeyi verin, yoksa içerik kaydedilirken yazı tipleri kaybolur. Ayrıntılar [Sunucuda temizleme](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) sayfasında.

Kodda `setFontFamily(family)` listedeki bir girdiyi uygular, `unsetFontFamily()` yazı tipini kaldırır; `editor.query.fontFamily()` imlecin bulunduğu yerdeki girdiyi, `editor.query.fontFamilies()` ise tanımlı listeyi döndürür.

**Yazı boyutu** imlecin bulunduğu yerdeki boyutu punto olarak gösterir. Panelinde 6 ile 96 punto arasında bir boyut yazabileceğiniz bir alan (10,5 gibi yarım puntolar da olur), yaygın boyutlar arasında adım adım ilerleyen − ve + düğmeleri, 8 ile 72 punto arasındaki hazır boyutlar ve boyutu kaldıran "Varsayılan boyut" bulunur. Metindeyken `Ctrl+Shift+.` ve `Ctrl+Shift+,` boyutu bir adım büyütür ya da küçültür; boyutu verilmemiş metin 12 punto sayılır.

Boyutlar punto olarak kaydedilir: `<span style="font-size: 10.5pt">`. Kodda `setFontSize(14)` 6 ile 96 arasında bir sayı alır ve en yakın yarım puntoya yuvarlar; `stepFontSize(1)` ve `stepFontSize(-1)` `FONT_POINT_PRESETS` listesinde (8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48 ve 72) ilerler; `unsetFontSize()` boyutu kaldırır, `editor.query.fontSizePoints()` boyutu sayı olarak ya da `null` döndürür. Eski `'tiny'`, `'small'`, `'big'` ve `'huge'` adımları `setFontSize` ile hâlâ çalışır, bunlarla kaydedilmiş belgeler de olduğu gibi açılır.

**Satır aralığı** seçili paragraf ve başlıkların satır yüksekliğini ayarlar: Tek (1), 1,15, 1,5, Çift (2) ya da aralığı kaldıran Varsayılan. Değer paragrafa ya da başlığa `line-height` olarak yazılır. Yapıştırılan metin bu dört değeri korur; Word'ün %100, %115, %150 ve %200 değerleri 1, 1,15, 1,5 ve 2 olur, diğer satır aralıkları atılır. Kodda `setLineHeight('1' | '1.15' | '1.5' | '2' | null)` kullanın; `editor.query.lineHeight()` imlecin bulunduğu yerdeki değeri döndürür.

Bunlardan istemediklerinizi `exclude: ['fontFamily', 'fontSize', 'lineHeight']` ile kaldırabilirsiniz.

## Liste stili ve bağlantılar

**Liste stili** imleç bir listenin içindeyken bir panel açar. Madde işaretli listede işaretin biçimini seçersiniz: Dolu daire, Boş daire ya da Kare. Numaralı listede numaralandırmayı (1, 2, 3; a, b, c; A, B, C; i, ii, iii; I, II, III) ve 0 ile 99999 arasında bir başlangıç numarasını ayarlarsınız. Listeye uymayan grup devre dışı kalır. Değerler `ul` üzerinde `list-style-type`, `ol` üzerinde `type` ve `start` olarak kaydedilir. Kodda `setBulletStyle('disc' | 'circle' | 'square' | null)`, `setListType('1' | 'a' | 'A' | 'i' | 'I')` ve `setListStart(5)` kullanın; `editor.query.listStyle()` `{ kind: 'bullet', style }` ya da `{ kind: 'ordered', type, start }`, liste dışında `null` döndürür. `exclude: ['listStyle']` düğmeyi kaldırır.

**Bağlantı** panelinde "Yeni sekmede aç" kutusu vardır. İşaretlenen bağlantı `target="_blank"` ile kaydedilir; her bağlantı ayrıca `rel="noopener noreferrer nofollow"` taşır. Kodda `setLink({ href, title, newTab: true })` kullanın; `editor.query.link()` imlecin bulunduğu bağlantı için `{ href, title, newTab }`, bağlantı yoksa `null` döndürür.

## Ana hat, erişilebilirlik denetimi ve tam ekran

**Ana hat** belgedeki başlıkları düzeylerine göre girintili listeler. Birini seçtiğinizde imleç o başlığa gider ve sayfa oraya kayar. Düğme yalnızca başlık eklentisi yüklüyse görünür.

**Erişilebilirlik denetimi** ekran okuyucu kullanan birinin karşılaşacağı sorunları arar ve belgedeki sırasıyla listeler:

- boş bir başlık ya da düzey atlayan bir başlık (Başlık 2'den sonra Başlık 4);
- alt metni olmayan bir görsel ya da başlığı olmayan bir video;
- başlık satırı olmayan bir tablo;
- metni olmayan ya da "buraya tıklayın" gibi belirsiz metinli bir bağlantı;
- arkasındaki zemine göre karşıtlığı 4,5:1'in altında kalan bir yazı rengi: sayfa, tablo hücresinin rengi ya da vurgu. Koyu tema açıkken sayfa koyu zemindir.

Sorunun yanındaki "Göster" onu metinde seçer; alt metni ya da başlığı olmayan görselde ve videoda nesnenin tamamını seçer. "Yeniden denetle" değişikliklerinizden sonra denetimi tekrarlar. Denetim yazara yardım eder, tam bir incelemenin yerini tutmaz.

**Klavye kısayolları** yüklü araçların kısayollarını işletim sisteminize uygun tuşlarla gösterir. Metindeyken `Alt+0` listeyi açar; Mac'te `⌃+⌥+0`.

**Tam ekran** editörü tarayıcı penceresine yayar ve metni okunaklı bir sütunda tutar. Arkadaki sayfa kaymaz. Metindeyken `Esc` ya da düğmeye yeniden basmak tam ekrandan çıkar; açık bir menü ya da panel varsa `Esc` önce onu kapatır.

Bunlardan istemediklerinizi `exclude: ['outline', 'accessibility', 'shortcuts', 'fullscreen']` ile kaldırabilirsiniz. Kodda `editor.query.findNodes(['heading'])` ve `editor.query.findMarks(['link'])` panellerin kullandığı listeleri belgedeki sırasıyla `{ name, attrs, text, from, to }` olarak verir (en çok 2000).

## Seçim balonu

Metin seçince seçimin hemen üstünde küçük bir araç çubuğu açılır. Dokunmatik ekranlarda, parmağınızın altında kalmaması için seçimin altında açılır. İçinde kalın, italik, bağlantı, satır içi kod ve biçimi temizle düğmeleri bulunur; [yapay zeka asistanı](https://editor.vivepdf.com/dokumantasyon/yapay-zeka/) gibi eklentiler kendi düğmelerini buraya ekler. Bir görsel seçiliyken balon açılmaz. `Esc` balonu kapatır, `bubble: false` tamamen kaldırır.

## Sağ tık menüsü

Metindeki bir nesneye sağ tıklayınca o nesneye ait işlemleri içeren bir menü açılır. Editör önce nesneyi seçer, böylece işlemler tıkladığınız şeye uygulanır.

| Nesne | Menü |
| --- | --- |
| Tablo | "Hücre", "Satır" ve "Sütun" alt menüleri, "Tablo özellikleri…" ve "Tabloyu sil"; ayrıntılar [Tablolar](https://editor.vivepdf.com/dokumantasyon/tablolar/) sayfasında |
| Görsel | "Görseli düzenle…", Sola hizala, Ortala, Sağa hizala, "Görsel adresini kopyala", "Görseli sil" |
| Bağlantı | "Bağlantıyı aç" (yeni sekmede), "Bağlantıyı düzenle…", "Bağlantı adresini kopyala", "Bağlantıyı kaldır" |
| Kod bloğu | "Dil" alt menüsü, "Kodu kopyala", "Kod bloğunu sil" |
| Video | "Videoyu düzenle…", "Bağlantıyı kopyala", "Sil" |
| Formül | "Formülü düzenle…", "Sil" |

- Düz metinde tarayıcının kendi menüsü açılır, böylece yazım önerileri kaybolmaz. `contextMenu: 'always'` ile düz metinde de editörün menüsü açılır: Kes, Kopyala, Kalın, İtalik, Bağlantı ve Biçimi temizle.
- `Shift` basılıyken sağ tıklamak her zaman tarayıcının menüsünü gösterir.
- Klavyeden `Shift+F10` ya da menü tuşu, imlecin bulunduğu nesnenin menüsünü açar. `↑` ve `↓` ile gezinilir, `→` alt menüyü açar, `←` kapatır, `Esc` menüyü kapatır.
- Dokunmatik ekranlarda editör uzun basmaya karışmaz, onu tarayıcıya bırakır.
- Salt okunur editörde yalnızca kopyalayan ya da açan seçenekler görünür; tablo ve formülde tarayıcının menüsü açılır.

`contextMenu: false` menüyü kapatır.

## / menüsü

Bir paragrafın başında `/` yazınca blok ekleme menüsü açılır. Ardından yazdığınız harfler listeyi süzer. Arama Türkçe harfleri sadeleştirir, bu yüzden `/baslik` da "Başlık" girişini bulur; İngilizce anahtar kelimeler de çalışır (`/table`, `/video`).

Menüdeki girişler: Başlık 1, 2 ve 3, madde işaretli liste, numaralı liste, görev listesi, alıntı, kod bloğu, tablo (başlık satırlı 3×3), görsel, video ve yatay çizgi. Görsel ve video doğrudan eklenmez, ilgili paneli açar.

`↑` ve `↓` ile gezinin, `Enter` ya da `Tab` ile seçin, `Esc` ile kapatın. Odak hep metinde kalır, ekran okuyucu etkin girişi duyurur. Bahsetme, emoji, formül, dipnot ve şablon eklentileri bu menüye kendi girişlerini ekler.

## Blok menüsü

Araç çubuğunun başındaki düğme imlecin bulunduğu bloğun türünü gösterir: Paragraf, Başlık 2, Alıntı gibi. Açınca paragraf, Başlık 1–3, listeler, alıntı ve kod bloğu arasında geçiş yaparsınız. Paragraf seçmek bloğu sarmalayan listeyi ya da alıntıyı da kaldırır.

## Kelime sayacı ve okunabilirlik

Araç çubuğunun sonundaki sayaç belgedeki kelime sayısını gösterir. [Karakter sınırı](https://editor.vivepdf.com/dokumantasyon/karakter-siniri/) tanımladıysanız onun yerine kullanılan ve kalan karakteri gösterir. Sayaç yazmaya kısa bir ara verdiğinizde güncellenir.

Sayaca tıklayınca "Metin ölçümü" paneli açılır:

- okunabilirlik puanı (0–100) ve zorluk derecesi,
- kelime ve cümle sayısı,
- ortalama cümle uzunluğu,
- okuma süresi (dakikada 200 kelime üzerinden).

Türkçe arayüz Ateşman formülünü, İngilizce arayüz Flesch formülünü kullanır. Başka bir formül için `readability` verin; `false` puanı gizler, istatistikler kalır. Puan en az 10 kelimeden sonra hesaplanır.

| Derece | Ateşman | Flesch |
| --- | --- | --- |
| Çok kolay | 90 ve üstü | 80 ve üstü |
| Kolay | 70–89 | 60–79 |
| Orta | 50–69 | 50–59 |
| Zor | 30–49 | 30–49 |
| Çok zor | 30'un altı | 30'un altı |

Aynı ölçümü kendi kodunuzda kullanmak için `@viveeditor/ui` paketinden `measureText(text, 'atesman')` çağırabilirsiniz.

## Klavye kısayolları

Mac'te `Ctrl` yerine `⌘`, `Alt` yerine `⌥` kullanılır. Araç çubuğundaki ipuçları da kısayolu işletim sisteminize göre gösterir. Bir kısayol, ilgili eklenti yüklüyse çalışır.

| İşlem | Windows ve Linux | Mac |
| --- | --- | --- |
| Kalın | `Ctrl+B` | `⌘+B` |
| İtalik | `Ctrl+I` | `⌘+I` |
| Altı çizili | `Ctrl+U` | `⌘+U` |
| Üstü çizili | `Ctrl+Shift+S` | `⌘+⇧+S` |
| Satır içi kod | `Ctrl+E` | `⌘+E` |
| Vurgu | `Ctrl+Shift+H` | `⌘+⇧+H` |
| Biçimi temizle | `Ctrl+&#92;` | `⌘+&#92;` |
| Düz metin olarak yapıştır | `Ctrl+Shift+V` | `⌘+⇧+V` ya da `⌘+⌥+⇧+V` |
| Başlık 1–6 | `Ctrl+Alt+1` … `6` | `⌘+⌥+1` … `6` |
| Madde işaretli liste | `Ctrl+Shift+8` | `⌘+⇧+8` |
| Numaralı liste | `Ctrl+Shift+7` | `⌘+⇧+7` |
| Görev listesi | `Ctrl+Shift+9` | `⌘+⇧+9` |
| Alıntı | `Ctrl+Shift+B` | `⌘+⇧+B` |
| Kod bloğu | `Ctrl+Alt+C` | `⌘+⌥+C` |
| Sola hizala | `Ctrl+Shift+L` | `⌘+⇧+L` |
| Ortala | `Ctrl+Shift+E` | `⌘+⇧+E` |
| Sağa hizala | `Ctrl+Shift+R` | `⌘+⇧+R` |
| İki yana yasla | `Ctrl+Shift+J` | `⌘+⇧+J` |
| Bağlantı | `Ctrl+K` | `⌘+K` |
| Üst simge | `Ctrl+.` | `⌘+.` |
| Alt simge | `Ctrl+,` | `⌘+,` |
| Yazıyı büyüt (bir sonraki hazır boyut) | `Ctrl+Shift+.` | `⌘+⇧+.` |
| Yazıyı küçült | `Ctrl+Shift+,` | `⌘+⇧+,` |
| Girintiyi artır | `Ctrl+]` | `⌘+]` |
| Girintiyi azalt | `Ctrl+[` | `⌘+[` |
| Büyük/küçük harf değiştir | `Shift+F3` | `⇧+F3` |
| Bul ve değiştir | `Ctrl+F` | `⌘+F` |
| Geri al | `Ctrl+Z` | `⌘+Z` |
| Yinele | `Ctrl+Shift+Z` ya da `Ctrl+Y` | `⌘+⇧+Z` ya da `⌘+Y` |
| Aynı paragrafta yeni satır | `Shift+Enter` | `⇧+Enter` |
| Araç çubuğuna geç | `Alt+F10` | `⌥+F10` |
| Sağ tık menüsünü aç | `Shift+F10` ya da menü tuşu | `⇧+F10` |
| Klavye kısayolları listesi | `Alt+0` | `⌃+⌥+0` |
| Yapay zeka asistanı | `Ctrl+J` | `⌘+J` |

Biçimi temizle; seçimdeki kalın, italik, altı çizili, üstü çizili, satır içi kod, yazı rengi, vurgu, yazı tipi, yazı boyutu, üst ve alt simgeyi kaldırır, seçili paragraf ve başlıkların hizalamasını ve satır aralığını sıfırlar. Bağlantılar ve başlık, liste gibi blok türleri olduğu gibi kalır. Yalnızca imleç varsa, sonra yazdığınız metin düz olur. `@viveeditor/ext-format` paketindeki `ClearFormatting.configure({ keepMarks: ['link', 'code'] })` daha fazla biçimi korur; komutu `editor.commands.clearFormatting()`.

Biçim boyacısı, imlecin bulunduğu ya da seçimin başındaki metnin biçimini kopyalar. Ardından başka bir metni fareyle ya da `Shift` ve ok tuşlarıyla seçin; bıraktığınız anda biçim uygulanır. Hedef metin aynı kalın, italik, altı çizili, üstü çizili, satır içi kod, renk ve vurguyu alır, bağlantılar korunur. Boyacı açıkken imleç kopyalama imlecine döner; `Esc` ya da düğmeye ikinci kez tıklamak boyacıyı kapatır. Kodda komutları `copyFormat()`, `applyFormat()` ve `cancelFormat()`; açık olup olmadığını `editor.query.isPaintingFormat()` söyler.

Düz metin olarak yapıştır, panodaki tüm biçimi atar ve imlecin bulunduğu yerdeki metnin biçimini alır; her satır bir paragraf olur. Yapıştırılan bağlantılar video gömmeye dönüşmez, Markdown da çevrilmez. Safari'de `⌘+⇧+V` kendiliğinden çalışmadığı için editör panoyu kendisi okur ve Safari onay için küçük bir Yapıştır düğmesi gösterir; `⌘+⌥+⇧+V` bu adım olmadan yapıştırır.

Yazı biçimi menüsü üst ya da alt simgeyi ve harf düzenini ayarlar. Yazı boyutunun artık kendi denetimi var (bkz. [Yazı tipi, boyut ve satır aralığı](#yazı-tipi-boyut-ve-satır-aralığı)); bu yüzden menüde boyutlar yer almaz ve `messages` içindeki `fontTiny`, `fontSmall`, `fontNormal`, `fontBig` ve `fontHuge` anahtarları kaldırıldı. Harf değiştirme metnin diline göre çalışır: Türkçe metinde `i` harfi `İ`, `I` harfi `ı` olur. Yalnızca imleç varsa harf değiştirme ve `Shift+F3` imlecin bulunduğu kelimeye uygulanır; kısayola yeniden basmak BÜYÜK HARF, küçük harf ve Her Kelimenin İlk Harfi Büyük arasında döner.

Girinti, paragraf ve başlıkları 2 em adımlarla, en çok sekiz düzey içeri alır; listelerde `Tab` yine listeyi iç içe sokar. Biçimi temizle girintiyi de sıfırlar.

Yazarken düz tırnaklar kıvrık tırnağa, `--` uzun tireye, `...` üç noktaya, `(c)`, `(r)` ve `(tm)` sırasıyla ©, ® ve ™ işaretine, `->` ve `<-` de oka dönüşür. Değişiklikten hemen sonra `Backspace` yazdığınızı geri getirir. Kodun içinde hiçbir şey değişmez. `@viveeditor/ext-format` paketindeki `Typography.configure({ quotes: null })` tırnak değişimini kapatır; `quotes: ['«', '»', '‹', '›']` başka tırnak işaretleri seçer.

Özel karakter paneli noktalama, para birimleri (₺, € …), matematik, oklar, aksanlı harfler, Yunan harfleri ve simgeleri gruplar. Ok tuşları karakterler arasında gezinir, `Enter` seçileni ekler.

Yapay zeka kısayolu yalnızca [yapay zeka asistanı](https://editor.vivepdf.com/dokumantasyon/yapay-zeka/) eklentisi takılıysa çalışır.

Mac'te birçok klavye düzeninde `⌥+0` `º` yazar; bu yüzden kısayol listesi orada `⌃+⌥+0` ile açılır ve `⌥+0` karakterini yazmaya devam eder.

### Gezinme

- Araç çubuğunda `←` ve `→` düğmeler arasında, `Home` ve `End` başa ve sona gider. `Esc` sizi metne geri götürür.
- Listede `Tab` maddeyi içeri alır, `Shift+Tab` dışarı çıkarır.
- Tabloda `Tab` sonraki hücreye geçer, son hücrede yeni satır açar; `Shift+Tab` önceki hücreye döner.
- Kod bloğunda `Tab` girinti ekler, `Shift+Tab` geri alır.
- Tablodan ya da kod bloğundan klavyeyle çıkmak için önce `Esc`, sonra `Tab` tuşuna basın; odak editörden sonraki öğeye geçer.
- Paneller ve menüler `Esc` ile kapanır, odak açıldıkları düğmeye ya da metne döner.
- Tam ekrandayken metinde `Esc` tam ekrandan çıkar.

### Yazarken dönüşenler

Satır başında yazdığınız bazı işaretler bloğa dönüşür:

| Yazın | Sonuç |
| --- | --- |
| `#` ile `######` arası ve boşluk | Başlık 1–6 |
| `-`, `*` ya da `+` ve boşluk | Madde işaretli liste |
| `1.` ve boşluk | Numaralı liste (başka bir sayı o sayıdan başlatır) |
| `[ ]` ve boşluk | Görev listesi (`[x]` işaretli başlar) |
| `>` ve boşluk | Alıntı |
| `` ``` `` ve boşluk | Kod bloğu (dil adıyla da yazılabilir) |
| `---` | Yatay çizgi |

Metin içinde `**kalın**` ya da `__kalın__`, `*italik*` ya da `_italik_`, `~~üstü çizili~~` ve ters tırnak içinde satır içi kod da yazarken biçimlenir.

## Araç çubuğunu tamamen kapatabilir miyim?

Evet. Çerçeve bileşenlerinde ve mountEditor ile ui false verin; npm ile kendiniz kuruyorsanız createUI çağırmayın. Klavye kısayolları eklentilerden geldiği için araç çubuğu olmadan da çalışır.

## Okunabilirlik puanı neden çizgi olarak görünüyor?

Puan en az 10 kelimeden sonra hesaplanır. Daha kısa metinlerde panel "Puan için en az 10 kelime yazın." der; kelime, cümle ve okuma süresi yine gösterilir.

## Bir aracı neden göremiyorum?

Araç çubuğu yalnızca komutu kayıtlı araçları gösterir. Örneğin tablo eklentisi yüklü değilse tablo düğmesi de çıkmaz. Dar alanlarda bazı araçlar Diğer araçlar menüsüne taşınır.

## Düz metne sağ tıklayınca neden tarayıcının menüsü açılıyor?

Tarayıcının yazım önerileri kaybolmasın diye. Editörün kendi menüsü yalnızca tablo, görsel, bağlantı, kod bloğu, video ve formülde açılır. Düz metinde de açılmasını istiyorsanız contextMenu değerini 'always' yapın.
