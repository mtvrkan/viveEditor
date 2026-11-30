# Laravel

> viveEditor'ü Laravel'e Blade bileşeni, yerel editör dosyaları, @viveHtml yönergesi ve temiz HTML için ViveHtml cast ile ekleyin.

URL: https://editor.vivepdf.com/dokumantasyon/laravel/
Son güncelleme: 2026-11-29

`viveeditor/laravel`, viveEditor'ü PHP 8.4 ve üzerindeki Laravel 12 ve üzeri sürümlere getirir. Editör için bir Blade bileşeni ekler, editör dosyalarını kendi sitenizden sunar ve HTML'i kaydederken de gösterirken de [PHP temizleyicisiyle](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) temizler.

## Kurulum

1. Paketi ekleyin: `composer require viveeditor/laravel`. Laravel hizmet sağlayıcısını ve `ViveEditor` facade'ını kendisi bulur.
2. Editör dosyalarını `public/vendor/viveeditor` klasörüne yayımlayın: `php artisan vendor:publish --tag=viveeditor-assets`.
3. İsterseniz ayar dosyasını da yayımlayın: `php artisan vendor:publish --tag=viveeditor-config`.

```sh
composer require viveeditor/laravel
php artisan vendor:publish --tag=viveeditor-assets
```

Editör dosyaları kopya olarak yayımlanır. Paketi güncelledikten sonra yeni sürümle eşleşmeleri için onları `--force` ile yeniden yayımlayın. Dosyalar `laravel-assets` etiketiyle de yayımlanır.

## Editörü gösterme

Sayfanın `<head>` bölümüne `@viveeditorScripts` koyun. Bu yönerge stil dosyasını ve editör betiğini kendi `public/vendor/viveeditor` klasörünüzden basar. Ardından bileşeni formunuzun içinde kullanın:

```blade
<head>
  @viveeditorScripts
</head>

<form method="post">
  @csrf
  <label for="body">Makale</label>
  <x-viveeditor::editor name="body" id="body" :value="old('body', $post->body)" required />
  <button type="submit">Kaydet</button>
</form>
```

Bileşen, editörün devraldığı bir `<textarea>` üretir. Form, HTML'i alanın `name` değeriyle gönderir.

| Öznitelik | Anlamı |
| --- | --- |
| `name` | Zorunlu. Form alanının adı. |
| `value` | Başlangıç HTML'i. Sizin için kaçışlanır. |
| `label` | İsteğe bağlı. Görünür bir `<label>` yoksa alanın `aria-label` değeri olur. |
| `threads-name` | İsteğe bağlı. [Yorum](https://editor.vivepdf.com/dokumantasyon/yorumlar/) konuşmalarını tutan bu adla gizli bir alan ekler ve yorum panelini açar. |
| `threads` | Başlangıçtaki konuşmalar; dizi ya da JSON. Sizin için temizlenir. |
| `user` | Yazan kişi için `['id' => …, 'name' => …]`. Verilmezse yorum paneli salt okunurdur. |
| `suggest` | `true` ya da `'locked'`, editörü `user` için [öneri modunda](https://editor.vivepdf.com/dokumantasyon/degisiklik-izleme/) açar. `'locked'` modu açık tutar, kabul ve reddet düğmelerini gizler. |
| `upload` | `false` bu editörde [görsel yüklemeyi](#görsel-yükleme) kapatır; varsayılan olarak ayar dosyasını izler. |

`id`, `required` ya da Dosya menüsünü gizleyen `data-files="false"` gibi diğer öznitelikler textarea'ya aktarılır.

Bileşen tek betikli sürümü kullanır; bu yüzden yalnızca npm ile gelen ekler (bahsetme, emoji, formül, dipnot, şablonlar ve yapay zekâ yardımı) onda yoktur.

## Saklanan HTML'i gösterme

Saklanan HTML'i `@viveHtml(...)` ile basın. Basarken temizler; böylece temizlemeyi eklemeden önce yazılmış ya da formlarınızın dışında yazılmış kayıtlar da güvende kalır.

```blade
<article>@viveHtml($post->body)</article>
```

> **Kaçışsız çıktı kullanmayın**
>
> Editör HTML'ini hiçbir zaman `{!! !!}` ile basmayın; bu yol temizlemeyi atlar.

## Kaydederken temizleme

`ViveHtml` cast'ı kaydederken temizler, okurken yeniden temizler. Böylece cast'tan önce ya da ham sorgularla yazılmış kayıtlar da temiz gelir.

```php
use Illuminate\Database\Eloquent\Model;
use Viveeditor\Laravel\Casts\ViveHtml;

class Post extends Model
{
    protected function casts(): array
    {
        return ['body' => ViveHtml::class];
    }
}
```

Cast'ın okurken temizleyemediği bir kayıt (çok büyük ya da çok karmaşık) boş metin olarak okunur ve hata, istisna işleyicinize gider. Kaydederken ise hata fırlatılır.

`ViveHtml`, düzenlerken kaybolmasınlar diye yorum işaretlerini ve bekleyen önerileri tutar; `@viveHtml` HTML'i gösterirken yorum işaretlerini kaldırır ve yalnızca onaylanmış metni gösterir. Konuşmaları kendi sütunlarında, yalnızca geçerli konuşmaları tutan `ViveThreads` cast'ıyla saklayın:

```php
use Viveeditor\Laravel\Casts\ViveThreads;

return ['body' => ViveHtml::class, 'threads' => ViveThreads::class];
```

```blade
<x-viveeditor::editor name="body" :value="old('body', $post->body)"
  threads-name="threads" :threads="old('threads', $post->threads)"
  :user="['id' => auth()->id(), 'name' => auth()->user()->name]" />
```

Cast konuşmaların biçimini denetler, kimin yazdığını denetlemez; gönderilen JSON bozuksa `SanitizeException` fırlatır. Herkesin yalnızca kendi yorumunu değiştirebilmesi için kaydetmeden önce gönderilen konuşmaları saklananlarla birleştirin. Kurallar için [Yorumlar](https://editor.vivepdf.com/dokumantasyon/yorumlar/) sayfasına bakın:

```php
use Viveeditor\Sanitizer\Threads;

$post->threads = Threads::reconcile($post->threads, $request->input('threads', '[]'), [
    'user' => ['id' => $request->user()->id, 'name' => $request->user()->name],
    'moderator' => $request->user()->can('moderate', $post),
]);
```

`ViveHtml`, bekleyen her önerinin yazarını da tarayıcının gönderdiği gibi saklar. Yeni bir önerinin onu kaydeden kişiyi taşıdığından emin olmak için gönderilen HTML'i kaydetmeden önce saklanan HTML ile birleştirin. Kimliği, içeriği (metin, biçim, bağlantılar, görseller) ve içinde bulunduğu paragraf saklanan öneriyle aynı olan öneri saklanan yazarını ve zamanını korur; başka yere taşınan ya da paragrafı düzenlenen öneri dahil diğer her öneri giriş yapmış kullanıcıyı ve şu anki zamanı alır:

```php
$post->body = ViveEditor::reconcileSuggestions($post->body, $request->input('body'), [
    'id' => $request->user()->id,
    'name' => $request->user()->name,
]);
```

Başka bir yerde temizlemek için facade'ı kullanın. İkinci bağımsız değişken, o çağrı için ayar dosyasındaki seçenekleri ezer:

```php
use Viveeditor\Laravel\Facades\ViveEditor;

$clean = ViveEditor::sanitize($request->input('body'));
$withEmbeds = ViveEditor::sanitize($html, ['embeds' => true]);
```

`ViveEditor::sanitize()` ve `@viveHtml`, çok büyük ya da çok karmaşık HTML için `Viveeditor\Sanitizer\SanitizeException` fırlatır. Sınırlar için [Sunucuda temizleme](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/) sayfasına bakın.

## Gerçek zamanlı işbirliği

Bileşen `data-collab-document` ve `data-collab-token-url` özniteliklerini textarea'ya aktarır; böylece bir Blade formu [paylaşılan bir belge](https://editor.vivepdf.com/dokumantasyon/isbirligi/) açabilir. İşbirliği sunucusunun kendisi Node paketi `@viveeditor/collab-server`'dır; onu Laravel uygulamanızın yanında, TLS arkasında çalıştırın.

```blade
<x-viveeditor::editor name="body" :value="$post->body"
  threads-name="threads" :user="['id' => $user->public_id, 'name' => $user->name]"
  data-collab-document="post-{{ $post->id }}"
  data-collab-token-url="{{ url('/collab-token') }}" />
```

- Token adresini `auth` ara katmanının arkasındaki bir Laravel rotasından verin. Belgeye, izne ve moderatörlüğe `$request->user()` için kendi politikalarınızla karar verin; kişi belgeyi açamıyorsa `401` ya da `403` döndürün.
- Editör JSON gövdeli bir `POST` isteğini oturum çerezinizle gönderir ama CSRF tokenı göndermez; bu yüzden Laravel `419` döndürür. `bootstrap/app.php` içinde `$middleware->validateCsrfTokens(except: ['collab-token'])` ile yalnızca bu rotayı CSRF denetiminin dışında bırakın; rotada da `Sec-Fetch-Site` değerinin `same-origin`, `Content-Type` değerinin `application/json` olduğunu denetleyin.
- Tokenı sunucunuzun `authenticate` kancasının denetlediği yöntemle imzalayın ve `Cache-Control: private, no-store` ile yanıt verin. Kurallar [işbirliği sayfasında](https://editor.vivepdf.com/dokumantasyon/isbirligi/#tokenlar).
- Paylaşılan belgede gizli yorum alanı yazılmaz ve formu sıfırlamak paylaşılan metnin yerine geçmez. Gönderilen HTML'i eskisi gibi `ViveHtml` ile kaydedin; işbirliği sunucusu kendi kopyasını `store` ile tutar.

## Görsel yükleme

Yükleme varsayılan olarak kapalıdır. `VIVEEDITOR_UPLOAD=true` ile açın, ardından `public` diski için `php artisan storage:link` çalıştırın. Paket `viveeditor.upload` adlı bir `POST viveeditor/upload` rotası ekler; her editör bileşeni bu adresi, CSRF tokenınızı ve izin verilen türleri alır. Tek bir editörde kapatmak için `:upload="false"` kullanın.

Rota giriş yapmış bir kullanıcı ister: ara katmanlardan `auth`'u çıkarsanız bile denetleyici kullanıcı yoksa `401` döndürür; misafirler yükleyemez. Oturum ve CSRF denetimi için `web` grubunu korur, `Sec-Fetch-Site` değeri `same-origin` olmayan isteği reddeder ve `throttle:viveeditor-upload` sınırı her zaman açıktır (kullanıcı başına, kullanıcı yoksa IP başına). `ability` ayarlıysa `Gate::denies` `403` döndürür.

Her görsel PHP'nin `gd` eklentisiyle denetlenir ve yeniden çizilir (yükleme için gerekir; `exif` isteğe bağlıdır ve JPEG fotoğrafları önce düzeltir):

- Yalnızca PNG, JPEG, GIF ve WebP kabul edilir; `types` bu listeyi yalnızca daraltabilir, `svg` ya da bilinmeyen bir tür uygulamayı açılışta durdurur. Dosya içeriği, görsel başlığı ve dosya uzantısı aynı türü göstermelidir.
- Genişlik, yükseklik ve piksel sayısı görsel açılmadan önce başlıktan denetlenir; açılınca dev bir görsele dönüşen küçük dosya reddedilir.
- Saklanan dosya her zaman `viveeditor/3f9c…e1.png` gibi rastgele adlı, yeniden çizilmiş görseldir. Tarayıcının gönderdiği hiçbir şey olduğu gibi yazılmaz; gizli betikler ve üst veriler (EXIF, GPS) kaldırılır. GIF animasyonlarının yalnızca ilk karesi kalır.
- Yanıt mutlak adresli `{ src, width, height }`'tir; `Cache-Control: no-store` ve `nosniff` taşır. Reddedilen yükleme `422` ile bir `code` (`TYPE`, `SIZE`, `DIMENSIONS`, `DECODE`) ve çevrilmiş bir ileti döndürür.

| Anahtar | Varsayılan | Anlamı |
| --- | --- | --- |
| `enabled` | `env('VIVEEDITOR_UPLOAD', false)` | Rotayı ekler. |
| `uri` | `'viveeditor/upload'` | Rota adresi. |
| `middleware` | `['web', 'auth']` | Rota ara katmanları; hız sınırı her zaman eklenir. |
| `ability` | `null` | Kullanıcının sahip olması gereken Gate yetkisi. |
| `disk` | `env('VIVEEDITOR_UPLOAD_DISK', 'public')` | Dosya sistemi diski. |
| `path` | `'viveeditor'` | Diskteki klasör: küçük harf, rakam, `_` ve `-`. |
| `types` | `['png', 'jpeg', 'gif', 'webp']` | İzin verilen türler. |
| `max_kb` | `5120` | KB cinsinden en büyük dosya. |
| `max_width`, `max_height` | `6000` | Piksel cinsinden en büyük boyut. |
| `max_pixels` | `12_600_000` | En büyük genişlik × yükseklik. |
| `jpeg_quality` | `85` | JPEG kalitesi, 0–100. |
| `per_minute`, `per_day` | `20`, `200` | Kişi başına yükleme sayısı. |

- Editör yalnızca mutlak `https` görsel adreslerini kabul eder (`http` adresi yükseltilir); bu yüzden yerel makinede `APP_URL=http://…` ile yüklenen görseller bozuk görünür. Yerelde `https` ya da bir S3 diski kullanın.
- Yüklemeleri çerezsiz ayrı bir alan adından ya da S3 ile bir CDN'den sunun. Kendi alan adınızda kalacaklarsa o klasör için `nosniff` ve bir sandbox politikası gönderin, örneğin nginx'te:

```nginx
location /storage/viveeditor/ {
    add_header X-Content-Type-Options "nosniff" always;
    add_header Content-Security-Policy "default-src 'none'; sandbox" always;
}
```

- Yükleme alan adına sayfanızın CSP `img-src` yönergesinde izin verin.
- PHP'nin `upload_max_filesize` ve `post_max_size` değerleri en az `max_kb` olmalı, `memory_limit` açılmış bir görseli taşıyabilmelidir: piksel başına yaklaşık 4 bayt, yani 12 MP bir telefon fotoğrafı (4032 × 3024) için yaklaşık 64 MB daha. Görsel açılmadan önce kalan boş belleğe sığmayacaksa (dik çevrilmesi gereken JPEG için iki katı) yükleme `DIMENSIONS` ile reddedilir. Varsayılan `max_pixels` 12 MP fotoğraflara yeter; editör daha büyük JPEG, PNG ve WebP fotoğrafları yüklemeden önce 12,5 milyon piksele küçültür (`downscale`), böylece 24 MP ve 48 MP telefon fotoğrafları da sığar. Editörden gelmeyen yüklemeler için yine daha büyük `max_pixels` ve `memory_limit` gerekir. Hareketli WebP görseller kendi iletisiyle reddedilir; hareketli GIF'lerin ilk karesi saklanır.
- Görseli metinden silmek dosyasını silmez. Gerekirse kullanılmayan dosyaları kendi işinizle temizleyin.
- Önbelleğe alınmış rotalarla `uri` ya da `middleware` değiştirdikten sonra `php artisan route:cache` komutunu yeniden çalıştırın. `enabled` kapatıldığında önbelleğe alınmış rotalarla da hemen etkili olur: adres `404` döner.

## Dosyaları CDN'den yükleme

Stil dosyasını ve betiği kendi siteniz yerine bir CDN'den yüklemek için `VIVEEDITOR_ASSET_URL` ayarlayın. `{version}`, paketin derlendiği sürümle değiştirilir; böylece adres her zaman parmak izleriyle eşleşir:

```dotenv
VIVEEDITOR_ASSET_URL=https://cdn.jsdelivr.net/npm/viveeditor@{version}/dist
```

Etiketler `integrity` (paketin kendi `integrity.json` dosyasındaki sha384; çalışırken hiçbir yerden indirilmez), `crossorigin="anonymous"`, `referrerpolicy="no-referrer"` ve CSP nonce'ınızı alır. Adres `https` olmalı, bir sunucu adı taşımalı, kullanıcı adı, sorgu ya da parça içermemelidir; yanlış adres ya da eksik dosya, parmak izi olmayan etiket basmak yerine hata fırlatır. Değişen bir etiket yerine sürümü sabitleyin, CDN'e `script-src` ve `style-src` içinde izin verin ve CDN'in ziyaretçilerinizin IP adreslerini gördüğünü unutmayın; bu KVKK ya da GDPR açısından önemli olabilir. Parmak izleri bu paketin `resources/dist` dosyalarını tanımlar; bu yüzden CDN dosyaları o sürümün yayımlanmış npm paketiyle aynı derlemeden gelmelidir; başka bir derleme bütünlük denetiminden geçemez ve editör yüklenmez.

## Doğrulama

`vive_html` kuralı gönderilen alanı kaydetmeden önce denetler; böylece cast'ın temizleyemediği HTML sunucu hatası yerine `422` döndürür:

```php
use Viveeditor\Laravel\Rules\ViveHtml;

$request->validate([
    'body' => ['required', ViveHtml::rule()->notEmpty()],
    'summary' => ['nullable', 'vive_html'],
]);
```

Kural metin olmayan değerleri, temizlemeden önce `maxBytes()` sınırını (varsayılan `validation.max_bytes` ya da temizleyici sınırı) aşan değerleri (`maxBytes()` ve `validation.max_bytes` temizleyici sınırını, `sanitize.maxBytes`, yalnızca daraltabilir, asla büyütemez) ve cast'ın seçenekleriyle temizlenemeyecek kadar karmaşık HTML'i reddeder. `notEmpty()` (`vive_html:not_empty`) metni ya da görseli olmayan alanı reddeder; kural örtük değildir, boş ya da gönderilmemiş alan için çalışmaz: `required` kuralını da ekleyin. `strict()` (`vive_html:strict`) temizlemenin değiştireceği HTML'i de reddeder; tarayıcılar ve editörler zararsız farklılıklar yazdığı için varsayılan olarak kapalıdır. İletiler gönderilen değeri asla tekrarlamaz; İngilizce ve Türkçe gelir.

## Ayarlar

`config/viveeditor.php`, dosya klasörünü, isteğe bağlı CDN adresini, `@viveHtml`, cast ve facade'ın kullandığı temizleyici seçeneklerini, yukarıdaki yükleme ayarlarını ve doğrulama sınırını tutar:

```php
return [

    'asset_path' => env('VIVEEDITOR_ASSET_PATH', 'vendor/viveeditor'),

    'asset_url' => env('VIVEEDITOR_ASSET_URL'),

    'sanitize' => [
        'embeds' => false,
        'allowBase64' => false,
        'allowRelativeImages' => false,
        'fontFamilies' => null,
    ],

    'upload' => [
        'enabled' => env('VIVEEDITOR_UPLOAD', false),
        'uri' => 'viveeditor/upload',
        'middleware' => ['web', 'auth'],
        'ability' => null,
        'disk' => env('VIVEEDITOR_UPLOAD_DISK', 'public'),
        'path' => 'viveeditor',
        'types' => ['png', 'jpeg', 'gif', 'webp'],
        'max_kb' => 5120,
        'max_width' => 6000,
        'max_height' => 6000,
        'max_pixels' => 12_600_000,
        'jpeg_quality' => 85,
        'per_minute' => 20,
        'per_day' => 200,
    ],

    'validation' => [
        'max_bytes' => null,
    ],

];
```

Editörde video yerleştirmeyi açtıysanız burada `embeds` değerini `true` yapın; yoksa HTML temizlenirken yerleştirmeler kaldırılır. Editöre kendi yazı tipi listenizi verdiyseniz aynı listeyi `fontFamilies` içine yazın; `null` varsayılan listeyi kullanır.

## İçerik Güvenliği Politikası (CSP)

`Vite::useCspNonce()` kullandığınızda `@viveeditorScripts`'in bastığı etiketler nonce alır. Editör bu nonce'ı ilk kullanımda yüklediği ek betiklere (Word ve Markdown çeviricileri ile paneller) de aktarır; bu betikler aynı klasördedir. `script-src` yönergeniz bu klasöre izin vermelidir. Nonce'ı ayarlamak için [Laravel'in Vite belgelerine](https://laravel.com/docs/vite), politikanın geri kalanı için [Güvenlik ve CSP](https://editor.vivepdf.com/dokumantasyon/guvenlik-ve-csp/) sayfasına bakın.

## Dil

Editör dilini `<html lang="...">` değerinden alır. Bunu düzen dosyanızda uygulamanın diline göre ayarlayın:

```blade
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
```

## İlgili sayfalar

- [Sunucuda temizleme](https://editor.vivepdf.com/dokumantasyon/sunucuda-temizleme/)
- [Güvenlik ve CSP](https://editor.vivepdf.com/dokumantasyon/guvenlik-ve-csp/)
- [Kurulum](https://editor.vivepdf.com/dokumantasyon/kurulum/)

## Laravel paketi bir CDN'den bir şey yüklüyor mu?

Varsayılan olarak hayır. Editör dosyaları kendi public/vendor/viveeditor klasörünüze yayımlanır ve oradan sunulur. asset_url ayarlarsanız etiketler CDN'inizi gösterir ve paketteki sha384 parmak izlerini taşır; değiştirilmiş bir dosya çalışmaz.

## Saklanan HTML'i kaçışsız Blade çıktısıyla basabilir miyim?

Hayır. Saklanan HTML'i, basarken temizleyen @viveHtml ile gösterin; böylece eski kayıtlar ve formlarınızın dışında yazılmış kayıtlar da güvende kalır.
