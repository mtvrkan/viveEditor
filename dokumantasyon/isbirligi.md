# Gerçek zamanlı işbirliği

> Birden çok kişi aynı belgeyi aynı anda düzenler, birbirinin imlecini görür, yorum ve önerileri paylaşır; hepsi kendi işbirliği sunucunuz üzerinden.

URL: https://editor.vivepdf.com/dokumantasyon/isbirligi/
Son güncelleme: 2026-11-29

Birden çok kişi aynı belgeyi aynı anda düzenler. Herkes diğerlerinin imlecini ve adını görür, araç çubuğundaki bir düğme belgede kimlerin olduğunu gösterir, yorumlar ve öneriler yazıldıkça paylaşılır. Geri al ve yinele yalnızca sizin değişikliklerinize dokunur.

İşbirliği üç parçadan oluşur:

- Tarayıcıda **editör**, `@viveeditor/collab` ile. Tek betikli kurulumda bir ek dosya olarak gelir.
- **İşbirliği sunucusu** `@viveeditor/collab-server`: Node 22.12 ya da üstünde, TLS arkasında kendiniz çalıştırdığınız bir WebSocket sunucusu.
- **Sizin uygulamanız**: her kişi ve belge için kısa ömürlü bir token imzalar ve belgeleri iki kanca üzerinden saklar.

## Tek betikli kurulum

Metin kutusunu belgeye ve kendi sitenizdeki bir token adresine bağlayın:

```html
<textarea name="body" data-editor
  data-collab-document="rapor-2026"
  data-collab-token-url="/collab-token"
  data-threads="body-threads">…</textarea>
<input type="hidden" id="body-threads" value="[]">
```

- `data-collab-document` paylaşılan belgenin adıdır. `data-collab-token-url` sayfayla aynı kökende olmalıdır.
- Editör token adresine sayfanın çerezleriyle, `POST` ve `{ "document": "rapor-2026" }` JSON gövdesiyle sorar. `Content-Type: application/json` ve `{ "url": "wss://collab.example.com/collab", "token": "…" }` ile yanıt verin. Editör yalnızca yanıtınızın verdiği `url` adresine bağlanır, sayfadan alınan bir adrese asla; başka bir sunucu söyleyen yenileme reddedilir.
- Kişi belgeyi açamıyorsa `401` ya da `403` ile yanıt verin; editör sormayı bırakır.
- `viveeditor.collab.iife.js` eki yalnızca bu öznitelikleri taşıyan sayfalarda yüklenir ve diğer ekler gibi bir `sha384` parmak iziyle denetlenir.
- `data-threads` varsa yorumlar paneli sunucu üzerinden paylaşılır. Gizli alana yazılmaz; böylece form gönderimi yorumları sunucunun denetimlerini atlayarak değiştiremez.
- Öneriler oturum açmış kişinin adıyla yazılır, otomatik kayıt ve yerel taslak kapalıdır, formu sıfırlamak paylaşılan metnin yerine geçmez.
- Metin kutusundaki yazı belgeyi yalnızca sunucu onu hiç saklamamışsa doldurur; sonrasında sunucudaki kopya geçerlidir.
- Bir öznitelik eksikse, token adresi başka bir köken üzerindeyse, yanıt geçersizse ya da ek yüklenemezse editör salt okunur kalır ve nedenini konsola yazar.

Sunucu, tek betikli editörle aynı şemayı kurmalıdır: `extensions` olarak `viveeditor` paketinden `classicExtensions` verin.

## npm ile

1. Paketleri kurun: `npm install @viveeditor/collab @viveeditor/core @viveeditor/ui`.
2. Sağlayıcıyı ve paylaşılan yorumlar için yorum deposunu editörden önce oluşturun.
3. `Collaboration` eklentisini eklentilere, kişiler düğmesini ve yorumlar panelini eklentilere (plugins) ekleyin.

```ts
import { Collaboration, createCollabProvider, followCollabUser } from '@viveeditor/collab'
import { createSharedThreads } from '@viveeditor/collab/threads'
import { createUI } from '@viveeditor/ui'
import { collabPresence } from '@viveeditor/ui/collab'
import { commentsPanel } from '@viveeditor/ui/review'
import { classicPreset, Editor } from 'viveeditor'
import 'viveeditor/style.css'

const provider = createCollabProvider({
  url: 'wss://collab.example.com/collab',
  document: 'rapor-2026',
  getToken: () => askToken('rapor-2026'),
})
const threads = createSharedThreads(provider)

const editor = await Editor.create(document.querySelector('#editor'), {
  extensions: [...classicPreset('tr'), Collaboration.configure({ provider })],
})
const stopFollowing = followCollabUser(editor, provider)

const ui = createUI(editor, {
  locale: 'tr',
  plugins: [
    collabPresence({ provider }),
    commentsPanel({ threads, user: () => threads.author }),
  ],
})
```

- `getToken` token adresinizden yeni bir token metni döndürür (yukarıdaki `askToken` sizin işlevinizdir). Sağlayıcı onu her oturum açmadan önce ve eski token bitmeden çağırır. Hemen durmak için `denied: true` taşıyan bir hata fırlatın (örneğin `401` ya da `403` sonrasında); art arda beş başarısız çağrıdan sonra sağlayıcı yine durur.
- Adresler `wss://` kullanmalıdır; `ws://` yalnızca `localhost` için kabul edilir.
- `followCollabUser` önerileri oturum açmış kişinin adıyla yazar. Sayfa belgeden çıkarken döndürdüğü işlevi çağırın, sonra `ui.destroy()`, `editor.destroy()`, `threads.destroy()` ve `provider.destroy()`.
- Tam `viveeditor` paketi olmadan, imleçler için `@viveeditor/collab/style.css` dosyasını içe aktarın.
- `Collaboration.configure({ provider, cursors: false })` diğer kişilerin imleçlerini gizler.
- `provider.on('status', ({ status }) => …)` `connecting`, `connected`, `offline`, `too-large`, `refused` (sunucu bir değişikliği kabul etmeyip bağlantıyı kapattı; devam etmek için sayfayı yenileyin), `diverged`, `denied` ve `reset` durumlarını, `provider.on('access', ({ access, moderator }) => …)` izin değişikliklerini bildirir. Kişiler düğmesi ikisini de zaten gösterir.
- `too-large`, son değişikliğin sunucunun kabul ettiğinden büyük olduğunu ya da belgenin dolduğunu bildirir. Değişiklik yalnızca bu cihazda durur; bağlantı açık kalır ve başkalarının değişiklikleri gelmeye devam eder. Yeniden sığınca, örneğin geri alınınca gönderilir; kişiler düğmesi **Yeniden dene** seçeneği sunar ve sayfa kapanmadan önce sorar. Sekme yine de kapanırsa, çevrimdışı kopya açık değilse değişiklik kaybolur.
- `diverged`, sunucunun bağlanır bağlanmaz bu tarayıcının kendi kopyasını reddettiğini bildirir; çoğunlukla sunucu, kopyanın dayandığı değişiklikleri kaybetmiştir (örneğin bir yedek eski epoch ile geri yüklendiğinde). Tarayıcı yeniden bağlanmayı bırakır, kişiler düğmesi yazara metnini kopyalamasını söyler. Bu durumda `provider.localDocument` o kopyayı ProseMirror JSON olarak tutar (diğer bütün durumlarda `null`); uygulama sayfa yenilenmeden önce onu sunabilir, örneğin paylaşılmayan ayrı bir düzenleyicide `editor.setContent(provider.localDocument)` ile ya da indirilecek bir dosya olarak.

### Çevrimdışı kopya

`offline: { userId }` belgenin bir kopyasını tarayıcının IndexedDB'sinde tutar; böylece belge ağ olmadan açılır, çevrimdışı yapılan değişiklikler sonra gönderilir:

```ts
createCollabProvider({ url, document, getToken, offline: { userId: session.userId } })
```

Kopya kişi ve belge başına tutulur; başka biri oturum açtığında, sunucu belgeyi değiştirdiğinde ya da token adresi erişimi reddettiğinde silinir. Diğer belgelerin kopyaları, kişi onları yeniden açana ya da siz `clearAllOfflineData()` çağırana kadar tarayıcıda kalır; bu yüzden ortak bir bilgisayarda biri oturumu kapattığında bu işlevi çağırın.

## React, Vue, Svelte ve Angular

Çerçeve bileşenleri aynı eklentileri ve eklenti listesini alır. `extensions` ve `ui` değerlerini editör açılırken bir kez okurlar; bu yüzden sağlayıcıyı önce oluşturun ve belge değişince yeni bir bileşen başlatın (React'te örneğin `key={documentId}` ile). `value`, `v-model`, `bind:value` ve form değerleri paylaşılan metnin yerine asla geçmez; yalnızca yeni bir belgenin başlangıç değeri kullanılır. Bkz. [Çerçeveler](https://editor.vivepdf.com/dokumantasyon/cerceveler/#ger%C3%A7ek-zamanl%C4%B1-i%C5%9Fbirli%C4%9Fi).

## Sunucu

```sh
npm install @viveeditor/collab-server viveeditor
```

```js
import { createServer } from 'node:http'
import { createCollabServer } from '@viveeditor/collab-server'
import { classicExtensions } from 'viveeditor'

const collab = createCollabServer({
  origins: ['https://app.example.com'],
  extensions: classicExtensions,
  async authenticate({ token, document }) {
    const session = await verifyToken(token, document)
    if (!session) return null
    return {
      access: session.canWrite ? 'write' : 'read',
      user: { id: session.userId, name: session.name, color: '#1d4ed8' },
      expiresAt: session.expiresAt,
      moderator: session.isModerator,
    }
  },
  load: (document) => database.loadDocument(document),
  store: (document, stored) => database.saveDocument(document, stored),
  loadThreads: (document) => database.loadThreads(document),
  storeThreads: (document, threads) => database.saveThreads(document, threads),
})

const server = createServer()
server.on('upgrade', (request, socket, head) => collab.handleUpgrade(request, socket, head))
server.listen(1234, '127.0.0.1')
```

- `extensions` editörün kullandığı liste olmalıdır. Farklı şemalı bir tarayıcı reddedilir.
- `origins` bağlanabilecek sayfa kökenlerini listeler; tam eşleşme aranır.
- `authenticate` tokenı denetler ve bir izin döndürür, reddetmek için `null`. İzin `expiresAt` anında, en fazla bir saat sonra biter; tarayıcı onu yeni bir tokenla yeniler. Yenilenen token izni hiçbir zaman yükseltmez, moderatörlük de vermez.
- `load` `{ state, epoch, owners }` ya da yeni bir belge için `null` döndürür; `store` aynı biçimi alır, olduğu gibi saklayın. Değişiklikler son düzenlemeden iki saniye sonra, yazma sürerken en fazla 30 saniyede bir, son kişi çıkınca ve `close()` çağrılınca saklanır.
- Bir yedeği geri yüklerken onunla birlikte yeni bir `epoch` döndürün. Belgeyi açık tutan tarayıcılar yerel kopyalarını bırakır ve geri yüklenen belgeyi temiz biçimde yükler; eski epoch ile, yedekte olmayan değişiklikleri tutan bir tarayıcı `diverged` durumunda kalır.
- `loadThreads` ve `storeThreads` yorumları paylaşır. Bunlar olmadan yorumlar paneli paylaşılan belgede kayıt yapamaz.
- Her belge için tek süreç çalıştırın. Aynı belgeye bakan iki süreç kendi ayrı kopyalarını tutar.
- Tarayıcıların `wss://` ile bağlanması için sunucuyu bir TLS vekil sunucusunun arkasına koyun. Vekil arkasında `address` verin ki adres başına sınırlar gerçek istemciyi görsün.
- Değişikliklerin iş parçacıklarında denetlenmesi için `workers: { module: new URL('./schema.js', import.meta.url) }` verin; böylece büyük bir değişiklik diğer belgeleri bekletmez. Modül `extensions` ile aynı listeyi dışa aktarır (`export const extensions = [...]`). Bir iş parçacığı durursa belgelerine bağlı tarayıcılar yeniden bağlanır ve belgeler depodan yeniden yüklenir. Her iş parçacığı en fazla `memory` megabayt bellek kullanabilir (varsayılan 4096); belleği biten iş parçacığı tüm süreci değil yalnızca kendini durdurur.

Depoda imzalı tokenlar, erişim iptali ve bellekte saklama içeren çalıştırılabilir bir örnek sunucu var: [`packages/collab-server/example`](https://github.com/mtvrkan/viveeditor/tree/main/packages/collab-server/example). Tüm ayarlar README dosyasında.

## Tokenlar

Uygulamanız tokenları kendi adresinden verir:

- Her kişi ve belge için en fazla beş dakika geçerli, belgeyi, kişiyi ve işbirliği sunucusunu (hedef kitle) adlandıran ve sabit sürede karşılaştırılan bir token imzalayın.
- Belgeye, izne ve moderatörlüğe sunucuda, oturum açmış kişi için kendi izin kayıtlarınızdan karar verin. Bunları asla istekten almayın.
- Yalnızca kendi sayfalarınızdan gelen `POST` isteklerini kabul edin: `Origin` ya da `Sec-Fetch-Site: same-origin` denetleyin veya bir CSRF tokenı isteyin, oturum çerezlerinde `SameSite=Lax` ya da `Strict` kullanın. CORS başlığı göndermeyin, `Content-Type` değeri `application/json` olmayan isteği reddedin.
- `Cache-Control: private, no-store` ve `X-Content-Type-Options: nosniff` ile yanıt verin, asla yönlendirmeyin.

## Kim ne yapabilir

- **Yazarlar** metni düzenler, öneri ekler ve yorum yazar.
- **Okurlar** metni, imleçleri ve yorumları görür ama hiçbir şeyi değiştiremez. Sunucu değişikliklerini reddeder, editör onlar için salt okunur kalır. Araç çubuklarında yalnızca kişiler düğmesi, yorumlar aracı ve kelime sayacı kalır.
- **Moderatörler** (izinde `moderator: true`) başkalarının yorumlarını da değiştirip silebilir. Diğer herkes yalnızca kendi yorumunu değiştirir.
- `collab.setAccess({ document, userId }, 'read' | 'write', { moderator })` izni hemen değiştirir; o kişinin tüm belgeleri için `document`, bir belgedeki herkes için `userId` alanını boş bırakın. `collab.revoke({ document, userId })` eşleşen bağlantıları kapatır. Kişinin tokenlarını kendi sisteminizde de kabul etmeyi bırakın, yoksa yeniden oturum açabilir.
- `canResolve` bir yorum konuşmasını kimin çözebileceğine ya da yeniden açabileceğine karar verir. Varsayılan olarak her yazar yapabilir.

Sunucu her yorumu, tarayıcı ne gönderirse göndersin, oturum açmış kişinin adıyla ve kendi saatiyle yazar. Bir öneri oturum açmış kişinin adını taşımalıdır; zamanı yazarın cihazından gelir ve sunucu saatinin en fazla on dakika ilerisinde olabilir (`clockSkew`). Daha eski zamanlar korunur, çünkü çevrimdışı yapılan değişiklikler sonradan gelir. `user.id` için uygulamanız dışında anlam taşımayan kimlikler kullanın, asla e-posta adresi değil: belgedeki herkes bunları yorum ve önerilerle birlikte alır.

## Sunucunun denetledikleri

- Bir yazarın gönderdiği her değişiklik uygulanmadan önce editör şemasına göre denetlenir: yalnızca şemanın tanıdığı öğeler, öznitelikler ve biçimler, doğrulayıcılarından geçen değerler, şemanın izin verdiği yerde içerik, yeni öğelerin içinde şemanın istediği sırada alt öğeler, öğesinden kaldırılamayan varsayılansız öznitelikler, sınırlı derinlik ve boyut. Derinlik sınırı varsayılan olarak 32 düzeydir; editör de yazarken aynı sınırı korur (belgenin en üstünde 15 liste düzeyi), bu yüzden girinti yapan bir yazarın bağlantısı kesilmez. `limits.depth` değerini düşürürseniz yazarlar bu sınıra ulaşabilir. Geçemeyen değişiklik uygulanmaz ve yazarın bağlantısı kesilir. Belgenin tamamı her saklamadan önce şemanın içerik kurallarına göre denetlenir; kurallara uymayan belge yine saklanır ve `onEvent` ile bildirilir.
- Bir öneri yazarın kendi adını taşımalıdır. Başkasının önerisi yalnızca taşınabilir, yeniden yazılamaz ve başka türde bir öneriye dönüştürülemez; içine yazılan metin yazan kişinin kendi metni olarak kaydedilir. Taşınan metnin sırası her paragrafın içinde denetlenir: başkasının önerisinden taşınan metin birkaç paragrafa dağılıp paragraflar arasında başka bir sırayla gelebilir, onun değiştirdiği bir paragraf da her biri onun değişikliğini taşıyan birkaç paragrafa bölünmüş olarak gelebilir. Başkasının önerisinin silinmesini geri almak, onun metnini onun adıyla yeni metin olarak geri getirir; bu yüzden sunucu bu değişikliği, sahte bir öneri gibi reddeder. Metni öneri sahibine geri getirtin ya da silmeyi reddedin.
- Bir imleç kimliği onunla ilk yazan kişiye aittir; başka biri o kimlikle yazamaz ve imleç gösteremez. Bu kayıt belgeyle birlikte saklanır, belge yeniden yüklendiğinde de geçerlidir.
- Bağlantıların, mesajların, imleç güncellemelerinin, yorumların, kişi başına açık belge sayısının (5), belge boyutunun ve bir belgedeki öğe sayısının sınırları vardır. Her birinin `DEFAULT_LIMITS` içinde bir varsayılanı vardır ve `limits` ile değiştirilebilir.
- Tek bir değişiklik bütün bir belge kadar büyük olabilir (varsayılan 10 MB); böylece büyük bir Word dosyası tek seferde açılabilir ya da yapıştırılabilir. Vekil sunucunuz bu boyuttaki WebSocket mesajlarını geçirmelidir.
- Açık bir belge sunucu belleğinde saklanan boyutunun altı ila dokuz katı yer tutar. `rooms` ve `documentSize` değerlerini makinenize göre düşürün; rakamlar sunucu paketinin README dosyasında.
- Her kişi dakikada en fazla 40 MB belge durumu isteyebilir (`outgoingBytes`).
- Şema denetimi öğe, biçim ve öznitelik adlarını ve `configure()` seçeneklerinden belgenin neleri tutabileceğini değiştirenleri ve her özniteliğin doğrulayıcı adını karşılaştırır; doğrulayıcı işlevlerin kendisini karşılaştırmaz. Doğrulayıcısı seçeneklere bağlı olan özel bir eklenti, bu seçenekleri `schemaOptions` ile döndürmelidir. Sunucuya editörle tam olarak aynı eklentileri ve seçenekleri verin.
- `onEvent` günlükleriniz için oturum açma, ret, kapanma ve hata olaylarını alır; tokenlar ve belge içeriği olmadan.

## Kaydetme ve yayımlama

İşbirliği sunucusu paylaşılan kopyayı `store` ile saklar; editör bir sonraki açılışta bu kopyayı açar. Kendi sayfalarınız için HTML'i işbirliği olmadan nasıl kaydediyorsanız öyle kaydedin: tek betikli form güncel HTML'i yine metin kutusunun adıyla gönderir, npm ile `editor.getHTML()` gönderirsiniz. Kişinin belgeyi kaydedebileceğini sunucunuzda denetleyin ve yayımlamadan önce HTML'i [sunucu temizleyicisiyle](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) temizleyin. Varsayılanları yorum işaretlerini ve bekleyen önerileri kaldırır.

Dosya menüsü Word ve Markdown dosyalarını yine kaydeder ve açar. Paylaşılan belgede dosya açmak önce sorar, çünkü içeriği imlecin olduğu yere herkes için eklenir.

## İlgili sayfalar

- [Yorumlar](https://editor.vivepdf.com/dokumantasyon/yorumlar/)
- [Değişiklik izleme](https://editor.vivepdf.com/dokumantasyon/degisiklik-izleme/)
- [Çerçeveler](https://editor.vivepdf.com/dokumantasyon/cerceveler/)
- [Güvenlik ve CSP](https://editor.vivepdf.com/dokumantasyon/guvenlik-ve-csp/)

## Ücretli bir hizmete ya da başka birinin sunucusuna ihtiyacım var mı?

Hayır. `@viveeditor/collab-server`, kendi sunucunuzda çalıştırdığınız bir Node paketidir. Belgeler, yorumlar ve adlar o sunucuda ve sizin veritabanınızda kalır.

## İşbirliği sunucusu olmadan editör çalışmaya devam eder mi?

Evet. İşbirliği isteğe bağlıdır; o olmadan editör normal bir form alanı gibi çalışır. Paylaşılan bir editör sunucuya ulaşamazsa salt okunur bekler ve kendiliğinden yeniden bağlanır.

## Kimin yazabileceğine kim karar verir?

Sizin uygulamanız. Her kişi ve belge için kısa ömürlü bir token imzalar; sunucu okuma ya da yazma iznini bu tokendan verir. Okurların editörü komutlarla bile değiştirilemez.

## Bağlantı kopunca yazmaya devam edilebilir mi?

Yazarlar çevrimdışıyken düzenlemeye devam eder; değişiklikleri bağlantı gelince gönderilir. Çevrimdışı kopyayı açmadıysanız sekme ondan önce kapanırsa bu değişiklikler kaybolur.
