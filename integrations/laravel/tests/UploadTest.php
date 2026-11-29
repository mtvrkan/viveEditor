<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Tests;

use Illuminate\Contracts\Filesystem\Cloud;
use Illuminate\Foundation\Auth\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use Mockery;
use Orchestra\Testbench\Attributes\DefineEnvironment;
use PHPUnit\Framework\Attributes\DataProvider;
use Viveeditor\Laravel\Uploads\UploadConfig;
use Viveeditor\Laravel\ViveEditorServiceProvider;

final class UploadTest extends TestCase
{
    private const URI = '/viveeditor/upload';

    protected function enableUploads($app): void
    {
        $app['config']->set('app.key', 'base64:' . base64_encode(str_repeat('k', 32)));
        $app['config']->set('viveeditor.upload.enabled', true);
    }

    protected function webOnly($app): void
    {
        $this->enableUploads($app);
        $app['config']->set('viveeditor.upload.middleware', ['web']);
    }

    protected function noMiddleware($app): void
    {
        $this->enableUploads($app);
        $app['config']->set('viveeditor.upload.middleware', []);
    }

    protected function withAbility($app): void
    {
        $this->enableUploads($app);
        $app['config']->set('viveeditor.upload.ability', 'upload-images');
    }

    protected function twoPerMinute($app): void
    {
        $this->enableUploads($app);
        $app['config']->set('viveeditor.upload.per_minute', 2);
    }

    private static function png(int $width = 3, int $height = 2): string
    {
        $image = imagecreatetruecolor($width, $height);
        imagealphablending($image, false);
        imagesavealpha($image, true);
        imagefill($image, 0, 0, imagecolorallocatealpha($image, 10, 20, 30, 60));
        ob_start();
        imagepng($image);
        return (string) ob_get_clean();
    }

    private static function jpeg(): string
    {
        $image = imagecreatetruecolor(4, 4);
        ob_start();
        imagejpeg($image);
        return (string) ob_get_clean();
    }

    private static function user(int $id = 7): User
    {
        return (new User())->forceFill(['id' => $id]);
    }

    private function upload(UploadedFile $file, array $headers = [])
    {
        return $this->actingAs(self::user())->post(self::URI, ['file' => $file], ['Accept' => 'application/json', ...$headers]);
    }

    private static function storedFiles(): array
    {
        return Storage::disk('public')->allFiles();
    }

    public function testRouteIsAbsentByDefault(): void
    {
        $response = $this->actingAs(self::user())->postJson(self::URI);

        $response->assertNotFound();
        $this->assertFalse(Route::has(UploadConfig::ROUTE));
    }

    #[DefineEnvironment('enableUploads')]
    public function testSignedOutPeopleGet401AndNothingIsWritten(): void
    {
        Storage::fake('public');

        $response = $this->postJson(self::URI, ['file' => UploadedFile::fake()->createWithContent('a.png', self::png())]);

        $response->assertUnauthorized();
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('webOnly')]
    public function testControllerRefusesGuestsWithoutTheAuthMiddleware(): void
    {
        Storage::fake('public');

        $response = $this->postJson(self::URI, ['file' => UploadedFile::fake()->createWithContent('a.png', self::png())]);

        $response->assertUnauthorized();
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testRouteUsesTheWebGroupAndTheThrottle(): void
    {
        $middleware = Route::getRoutes()->getByName(UploadConfig::ROUTE)->middleware();

        $this->assertSame(['web', 'auth', 'throttle:viveeditor-upload'], $middleware);
    }

    #[DefineEnvironment('noMiddleware')]
    public function testThrottleStaysWhenTheMiddlewareListIsEmpty(): void
    {
        $middleware = Route::getRoutes()->getByName(UploadConfig::ROUTE)->middleware();

        $this->assertSame(['throttle:viveeditor-upload'], $middleware);
    }

    #[DefineEnvironment('withAbility')]
    public function testAbilityCanDenyUploads(): void
    {
        Storage::fake('public');
        Gate::define('upload-images', fn (): bool => false);

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.png', self::png()));

        $response->assertForbidden();
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testCrossSiteRequestsAreRefused(): void
    {
        Storage::fake('public');

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.png', self::png()), ['Sec-Fetch-Site' => 'cross-site']);

        $response->assertForbidden();
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testPngIsStoredUnderARandomNameWithAnAbsoluteAddress(): void
    {
        Storage::fake('public');

        $response = $this->upload(UploadedFile::fake()->createWithContent('photo.png', self::png()), ['Sec-Fetch-Site' => 'same-origin']);

        $response->assertCreated()->assertJson(['width' => 3, 'height' => 2]);
        $files = self::storedFiles();
        $this->assertCount(1, $files);
        $this->assertMatchesRegularExpression('#^viveeditor/[a-f0-9]{32}\.png$#', $files[0]);
        $this->assertSame(url(Storage::disk('public')->url($files[0])), $response->json('src'));
        $this->assertStringStartsWith('http://localhost/', $response->json('src'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $response->assertHeader('X-Content-Type-Options', 'nosniff');
    }

    #[DefineEnvironment('enableUploads')]
    public function testClientFileNameIsIgnored(): void
    {
        Storage::fake('public');

        $this->upload(UploadedFile::fake()->createWithContent('../../evil.php.png', self::png()))->assertCreated();

        $files = self::storedFiles();
        $this->assertMatchesRegularExpression('#^viveeditor/[a-f0-9]{32}\.png$#', $files[0]);
    }

    #[DefineEnvironment('enableUploads')]
    public function testSvgIsRefused(): void
    {
        Storage::fake('public');
        $svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.svg', $svg));

        $response->assertUnprocessable()->assertJson(['code' => 'TYPE']);
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testHtmlNamedAsPngIsRefused(): void
    {
        Storage::fake('public');
        $file = UploadedFile::fake()->createWithContent('a.png', '<html><script>alert(1)</script></html>')->mimeType('image/png');

        $response = $this->upload($file);

        $response->assertUnprocessable()->assertJson(['code' => 'TYPE']);
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testPngBytesWithAnotherExtensionAreRefused(): void
    {
        Storage::fake('public');

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.exe', self::png()));

        $response->assertUnprocessable()->assertJson(['code' => 'TYPE']);
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testPolyglotTailIsNotStored(): void
    {
        Storage::fake('public');
        $bytes = self::png() . '<script>alert(1)</script><?php echo 1; ?>';

        $this->upload(UploadedFile::fake()->createWithContent('a.png', $bytes))->assertCreated();

        $stored = Storage::disk('public')->get(self::storedFiles()[0]);
        $this->assertStringNotContainsString('<script>', $stored);
        $this->assertStringNotContainsString('<?php', $stored);
        $this->assertNotSame($bytes, $stored);
    }

    #[DefineEnvironment('enableUploads')]
    public function testJpegMetadataIsRemoved(): void
    {
        Storage::fake('public');
        $tiff = "II*\0\x08\0\0\0\0\0\0\0\0\0";
        $exif = "Exif\0\0" . $tiff . 'GPS-SECRET';
        $jpeg = self::jpeg();
        $bytes = substr($jpeg, 0, 2) . "\xFF\xE1" . pack('n', strlen($exif) + 2) . $exif . substr($jpeg, 2);

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.jpg', $bytes));

        $response->assertCreated();
        $files = self::storedFiles();
        $this->assertMatchesRegularExpression('#\.jpg$#', $files[0]);
        $stored = Storage::disk('public')->get($files[0]);
        $this->assertStringNotContainsString("Exif\0\0", $stored);
        $this->assertStringNotContainsString('GPS-SECRET', $stored);
    }

    #[DefineEnvironment('enableUploads')]
    public function testHugeDimensionsAreRefusedBeforeDecoding(): void
    {
        Storage::fake('public');
        $header = 'IHDR' . pack('NN', 50000, 50000) . "\x08\x06\x00\x00\x00";
        $bytes = "\x89PNG\r\n\x1a\n" . pack('N', 13) . $header . pack('N', crc32($header));

        $response = $this->upload(UploadedFile::fake()->createWithContent('bomb.png', $bytes));

        $response->assertUnprocessable()->assertJson(['code' => 'DIMENSIONS']);
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testTruncatedImageIsRefused(): void
    {
        Storage::fake('public');

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.png', substr(self::png(40, 40), 0, 60)));

        $response->assertUnprocessable()->assertJson(['code' => 'DECODE']);
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testOversizedFileIsRefused(): void
    {
        Storage::fake('public');

        $response = $this->upload(UploadedFile::fake()->create('a.png', 6000, 'image/png'));

        $response->assertUnprocessable()->assertJson(['code' => 'SIZE']);
    }

    #[DefineEnvironment('enableUploads')]
    public function testRefusalMessageIsTranslated(): void
    {
        Storage::fake('public');
        $this->app->setLocale('tr');

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.svg', '<svg/>'));

        $response->assertJson(['message' => 'Yalnızca PNG, JPEG, GIF ve WebP görseller yüklenebilir.']);
    }

    #[DefineEnvironment('twoPerMinute')]
    public function testUploadsAreRateLimited(): void
    {
        Storage::fake('public');

        $this->upload(UploadedFile::fake()->createWithContent('a.png', self::png()))->assertCreated();
        $this->upload(UploadedFile::fake()->createWithContent('a.png', self::png()))->assertCreated();
        $third = $this->upload(UploadedFile::fake()->createWithContent('a.png', self::png()));

        $third->assertTooManyRequests();
        $third->assertHeader('Retry-After');
        $this->assertCount(2, self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testStorageFailureAnswers500WithoutThePath(): void
    {
        $disk = Mockery::mock(Cloud::class);
        $disk->shouldReceive('put')->andReturn(false);
        Storage::set('public', $disk);

        $response = $this->upload(UploadedFile::fake()->createWithContent('a.png', self::png()));

        $response->assertStatus(500);
        $this->assertStringNotContainsString('viveeditor/', (string) $response->getContent());
        $this->assertStringNotContainsString('.png', (string) $response->getContent());
    }

    public static function badConfig(): array
    {
        return [
            'parent folder' => ['path', '../x'],
            'absolute folder' => ['path', '/abs'],
            'backslash' => ['path', 'a\\b'],
            'upper case' => ['path', 'Images'],
            'svg type' => ['types', ['png', 'svg']],
            'unknown type' => ['types', ['bmp']],
            'no types' => ['types', []],
            'zero size' => ['max_kb', 0],
            'quality above 100' => ['jpeg_quality', 101],
            'empty ability' => ['ability', ''],
        ];
    }

    #[DataProvider('badConfig')]
    public function testInvalidConfigThrows(string $key, mixed $value): void
    {
        $config = [...config('viveeditor.upload'), $key => $value];

        $this->expectException(InvalidArgumentException::class);

        UploadConfig::fromArray($config);
    }

    public function testInvalidConfigStopsTheBoot(): void
    {
        config()->set('viveeditor.upload.enabled', true);
        config()->set('viveeditor.upload.path', '../x');
        $this->app->forgetInstance(UploadConfig::class);

        $this->expectException(InvalidArgumentException::class);

        (new ViveEditorServiceProvider($this->app))->boot();
    }

    public function testConfigCanOnlyNarrowTheTypes(): void
    {
        $config = UploadConfig::fromArray([...config('viveeditor.upload'), 'types' => ['jpeg']]);

        $types = $config->mimeTypes();

        $this->assertSame(['image/jpeg'], $types);
        $this->assertSame(['jpg', 'jpeg'], $config->extensions());
    }
}
