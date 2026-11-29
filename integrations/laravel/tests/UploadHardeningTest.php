<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Tests;

use Illuminate\Contracts\Filesystem\Cloud;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Foundation\Auth\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use Mockery;
use Orchestra\Testbench\Attributes\DefineEnvironment;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Viveeditor\Laravel\Uploads\UploadConfig;

final class UploadHardeningTest extends TestCase
{
    private const URI = '/viveeditor/upload';

    protected function enableUploads($app): void
    {
        $app['config']->set('app.key', 'base64:' . base64_encode(str_repeat('k', 32)));
        $app['config']->set('viveeditor.upload.enabled', true);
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

    private static function encoded(callable $encode, \GdImage $image): string
    {
        ob_start();
        $encode($image);
        return (string) ob_get_clean();
    }

    private static function png(int $width = 3, int $height = 2): string
    {
        return self::encoded('imagepng', imagecreatetruecolor($width, $height));
    }

    private static function jpegWithExif(string $exif, int $width = 4, int $height = 2): string
    {
        $jpeg = self::encoded('imagejpeg', imagecreatetruecolor($width, $height));
        $segment = "Exif\0\0" . $exif;
        return substr($jpeg, 0, 2) . "\xFF\xE1" . pack('n', strlen($segment) + 2) . $segment . substr($jpeg, 2);
    }

    private static function user(int $id = 7): User
    {
        return (new User())->forceFill(['id' => $id]);
    }

    private function upload(string $name, string $bytes, array $headers = [], int $user = 7)
    {
        return $this->actingAs(self::user($user))->post(
            self::URI,
            ['file' => UploadedFile::fake()->createWithContent($name, $bytes)],
            ['Accept' => 'application/json', ...$headers],
        );
    }

    private static function storedFiles(): array
    {
        return Storage::disk('public')->allFiles();
    }

    #[DefineEnvironment('enableUploads')]
    public function testTurningUploadsOffAfterBootAnswers404(): void
    {
        Storage::fake('public');
        config()->set('viveeditor.upload.enabled', false);

        $response = $this->upload('a.png', self::png());

        $response->assertNotFound()->assertJson(['message' => 'Image uploads are turned off.']);
        $response->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('withAbility')]
    public function testAbilityIsCheckedPerUser(): void
    {
        Storage::fake('public');
        Gate::define('upload-images', fn (User $user): bool => (int) $user->getAuthIdentifier() === 8);

        $this->upload('a.png', self::png(), [], 8)->assertCreated();
        $this->upload('a.png', self::png(), [], 7)->assertForbidden();
        $this->assertCount(1, self::storedFiles());
    }

    public static function foreignSites(): array
    {
        return ['same-site' => ['same-site'], 'none' => ['none']];
    }

    #[DataProvider('foreignSites')]
    #[DefineEnvironment('enableUploads')]
    public function testOnlySameOriginFetchesAreAccepted(string $site): void
    {
        Storage::fake('public');

        $this->upload('a.png', self::png(), ['Sec-Fetch-Site' => $site])->assertForbidden();
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testPixelCountIsLimitedBelowTheWidthAndHeightLimits(): void
    {
        Storage::fake('public');
        $header = 'IHDR' . pack('NN', 5000, 5000) . "\x08\x06\x00\x00\x00";
        $bytes = "\x89PNG\r\n\x1a\n" . pack('N', 13) . $header . pack('N', crc32($header));

        $this->upload('big.png', $bytes)->assertUnprocessable()->assertJson(['code' => 'DIMENSIONS']);
    }

    public function testDefaultPixelLimitFitsATwelveMegapixelPhoto(): void
    {
        $config = UploadConfig::fromArray(config('viveeditor.upload'));

        $this->assertGreaterThanOrEqual(4032 * 3024, $config->maxPixels);
    }

    #[DefineEnvironment('twoPerMinute')]
    public function testRateLimitIsPerUserAndIgnoresForwardedFor(): void
    {
        Storage::fake('public');

        $this->upload('a.png', self::png())->assertCreated();
        $this->upload('a.png', self::png())->assertCreated();
        $this->upload('a.png', self::png(), ['X-Forwarded-For' => '203.0.113.9'])->assertTooManyRequests();
        $this->upload('a.png', self::png(), [], 8)->assertCreated();
    }

    #[DefineEnvironment('enableUploads')]
    public function testExifOrientationSwapsWidthAndHeight(): void
    {
        if (!function_exists('exif_read_data')) {
            $this->markTestSkipped('The exif extension is not loaded.');
        }
        Storage::fake('public');
        $tiff = "II*\0" . pack('V', 8) . pack('v', 1) . pack('vvV', 0x0112, 3, 1) . pack('vv', 6, 0) . pack('V', 0);

        $response = $this->upload('a.jpg', self::jpegWithExif($tiff, 4, 2));

        $response->assertCreated()->assertJson(['width' => 2, 'height' => 4]);
    }

    #[DefineEnvironment('enableUploads')]
    public function testDamagedExifStillStoresTheImage(): void
    {
        Storage::fake('public');

        $response = $this->upload('a.jpg', self::jpegWithExif("MM\0*\xFF\xFF\xFF\xFF\x01\x02"));

        $response->assertCreated()->assertJson(['width' => 4, 'height' => 2]);
        $this->assertCount(1, self::storedFiles());
    }

    public static function storedFormats(): array
    {
        $palette = imagecreate(3, 2);
        imagecolorallocate($palette, 200, 10, 10);
        return [
            'gif' => ['a.gif', self::encoded('imagegif', $palette), '#\.gif$#'],
            'webp' => ['a.webp', self::encoded('imagewebp', imagecreatetruecolor(3, 2)), '#\.webp$#'],
            'palette png' => ['a.png', self::encoded('imagepng', $palette), '#\.png$#'],
        ];
    }

    #[DataProvider('storedFormats')]
    #[DefineEnvironment('enableUploads')]
    public function testEveryAllowedFormatIsStored(string $name, string $bytes, string $pattern): void
    {
        Storage::fake('public');

        $this->upload($name, $bytes)->assertCreated()->assertJson(['width' => 3, 'height' => 2]);
        $this->assertMatchesRegularExpression($pattern, self::storedFiles()[0]);
    }

    #[DefineEnvironment('enableUploads')]
    public function testGifWithAScreenLargerThanItsFrameIsStored(): void
    {
        Storage::fake('public');
        $gif = self::encoded('imagegif', imagecreate(3, 2));
        $bytes = substr($gif, 0, 6) . pack('vv', 5, 4) . substr($gif, 10);

        $response = $this->upload('a.gif', $bytes);

        $response->assertCreated();
        $this->assertCount(1, self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testAnimatedWebpHasItsOwnMessage(): void
    {
        Storage::fake('public');
        $vp8x = 'VP8X' . pack('V', 10) . "\x02\0\0\0" . "\x02\0\0" . "\x01\0\0";
        $anim = 'ANIM' . pack('V', 6) . "\0\0\0\0\0\0";
        $body = 'WEBP' . $vp8x . $anim;
        $bytes = 'RIFF' . pack('V', strlen($body)) . $body;

        $response = $this->upload('a.webp', $bytes);

        $response->assertUnprocessable()->assertJson([
            'code' => 'ANIMATED',
            'message' => 'Animated WebP images cannot be uploaded; please use a still image or a GIF.',
        ]);
    }

    #[DefineEnvironment('enableUploads')]
    public function testUploadOverThePhpLimitIsASizeRefusal(): void
    {
        Storage::fake('public');
        $path = tempnam(sys_get_temp_dir(), 'vive');
        file_put_contents($path, self::png());
        $file = new UploadedFile($path, 'a.png', 'image/png', UPLOAD_ERR_INI_SIZE, true);

        $response = $this->actingAs(self::user())->post(self::URI, ['file' => $file], ['Accept' => 'application/json']);
        @unlink($path);

        $response->assertUnprocessable()->assertJson(['code' => 'SIZE']);
    }

    #[DefineEnvironment('enableUploads')]
    public function testImageThatDoesNotFitInMemoryIsRefused(): void
    {
        Storage::fake('public');
        $previous = (string) ini_get('memory_limit');
        ini_set('memory_limit', intdiv(memory_get_usage() + 12 * 1024 * 1024, 1024) . 'K');
        try {
            $response = $this->upload('a.png', self::png());
        } finally {
            ini_set('memory_limit', $previous);
        }

        $response->assertUnprocessable()->assertJson(['code' => 'DIMENSIONS']);
        $this->assertSame([], self::storedFiles());
    }

    #[DefineEnvironment('enableUploads')]
    public function testDiskWithoutPublicAddressesIsNotWritten(): void
    {
        $disk = Mockery::mock(Filesystem::class);
        $disk->shouldNotReceive('put');
        Storage::set('public', $disk);

        $this->upload('a.png', self::png())->assertStatus(500);
    }

    #[DefineEnvironment('enableUploads')]
    public function testStorageErrorIsReportedWithoutLeakingThePath(): void
    {
        Exceptions::fake();
        $root = '/srv/secret-root/storage/app/public';
        $disk = Mockery::mock(Cloud::class);
        $disk->shouldReceive('put')->andThrow(new RuntimeException("Unable to write {$root}/viveeditor/x.png on disk public"));
        Storage::set('public', $disk);

        $response = $this->upload('a.png', self::png());

        $response->assertStatus(500);
        $body = (string) $response->getContent();
        $this->assertStringNotContainsString('secret-root', $body);
        $this->assertStringNotContainsString('viveeditor/', $body);
        Exceptions::assertReported(RuntimeException::class);
    }

    public static function trailingNewlinePaths(): array
    {
        return ['trailing newline' => ["viveeditor\n"], 'nested trailing newline' => ["a/b\n"]];
    }

    #[DataProvider('trailingNewlinePaths')]
    public function testFolderWithATrailingNewlineIsRefused(string $path): void
    {
        $this->expectException(InvalidArgumentException::class);

        UploadConfig::fromArray([...config('viveeditor.upload'), 'path' => $path]);
    }
}
