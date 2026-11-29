<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Tests;

use Illuminate\Support\Facades\Blade;
use Illuminate\Support\Facades\Vite;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Viveeditor\Laravel\Assets\Integrity;
use Viveeditor\Laravel\ViveEditor;

final class AssetUrlTest extends TestCase
{
    private const CSS = 'sha384-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    private const JS = 'sha384-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB+/BBB';

    private array $manifests = [];

    protected function tearDown(): void
    {
        foreach ($this->manifests as $path) {
            @unlink($path);
        }
        parent::tearDown();
    }

    private function manifest(mixed $content): string
    {
        $path = tempnam(sys_get_temp_dir(), 'vive');
        file_put_contents($path, is_string($content) ? $content : json_encode($content));
        $this->manifests[] = $path;
        return $path;
    }

    private function useCdn(string $url, ?string $manifest = null): void
    {
        $manifest ??= $this->manifest(['version' => '1.2.3', 'files' => ['viveeditor.css' => self::CSS, 'viveeditor.classic.iife.js' => self::JS]]);
        $this->app->instance(ViveEditor::class, new ViveEditor(['asset_url' => $url], $manifest));
    }

    public function testCdnTagsCarryTheFingerprintAndThePinnedVersion(): void
    {
        $this->useCdn('https://cdn.jsdelivr.net/npm/viveeditor@{version}/dist/');

        $html = Blade::render('@viveeditorScripts');

        $this->assertSame(
            '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/viveeditor@1.2.3/dist/viveeditor.css" integrity="' . self::CSS . '" crossorigin="anonymous" referrerpolicy="no-referrer">'
            . '<script src="https://cdn.jsdelivr.net/npm/viveeditor@1.2.3/dist/viveeditor.classic.iife.js" defer integrity="' . self::JS . '" crossorigin="anonymous" referrerpolicy="no-referrer"></script>',
            $html,
        );
    }

    public function testCdnTagsKeepTheCspNonce(): void
    {
        $this->useCdn('https://cdn.example.com/viveeditor');
        Vite::useCspNonce('n0nce');

        $html = Blade::render('@viveeditorScripts');

        $this->assertSame(2, substr_count($html, 'nonce="n0nce"'));
        $this->assertSame(2, substr_count($html, 'crossorigin="anonymous"'));
    }

    public static function unsafeUrls(): array
    {
        return [
            'http' => ['http://cdn.example.com/viveeditor'],
            'protocol relative' => ['//cdn.example.com/viveeditor'],
            'javascript' => ['javascript:alert(1)'],
            'user info' => ['https://user:secret@cdn.example.com/viveeditor'],
            'query' => ['https://cdn.example.com/viveeditor?x=1'],
            'fragment' => ['https://cdn.example.com/viveeditor#x'],
            'no host' => ['https:///viveeditor'],
            'space' => ['https://cdn.example.com/vive editor'],
            'relative' => ['vendor/viveeditor'],
        ];
    }

    #[DataProvider('unsafeUrls')]
    public function testAssetUrlMustBeHttps(string $url): void
    {
        $this->useCdn($url);

        $this->expectException(InvalidArgumentException::class);

        app(ViveEditor::class)->scripts();
    }

    public function testMissingManifestPrintsNoCdnTags(): void
    {
        $this->useCdn('https://cdn.example.com/viveeditor', sys_get_temp_dir() . '/vive-missing-' . bin2hex(random_bytes(4)) . '.json');

        $this->expectException(RuntimeException::class);

        app(ViveEditor::class)->scripts();
    }

    public static function invalidManifests(): array
    {
        return [
            'broken json' => ['{'],
            'no version' => [['files' => ['viveeditor.css' => self::CSS, 'viveeditor.classic.iife.js' => self::JS]]],
            'sha256 hash' => [['version' => '1.0.0', 'files' => ['viveeditor.css' => 'sha256-' . str_repeat('A', 44), 'viveeditor.classic.iife.js' => self::JS]]],
            'script missing' => [['version' => '1.0.0', 'files' => ['viveeditor.css' => self::CSS]]],
            'quote in hash' => [['version' => '1.0.0', 'files' => ['viveeditor.css' => self::CSS, 'viveeditor.classic.iife.js' => substr(self::JS, 0, -1) . '"']]],
        ];
    }

    #[DataProvider('invalidManifests')]
    public function testInvalidManifestPrintsNoCdnTags(mixed $content): void
    {
        $this->useCdn('https://cdn.example.com/viveeditor', $this->manifest($content));

        $this->expectException(RuntimeException::class);

        app(ViveEditor::class)->scripts();
    }

    public function testBundledManifestMatchesTheBundledFiles(): void
    {
        $dist = dirname(__DIR__) . '/resources/dist';
        if (!is_file($dist . '/integrity.json')) {
            $this->markTestSkipped('Run scripts/build-laravel.mjs to bundle the editor files.');
        }

        $manifest = json_decode((string) file_get_contents($dist . '/integrity.json'), true, 4, JSON_THROW_ON_ERROR);

        $this->assertSame($manifest['version'], Integrity::load($dist . '/integrity.json')->version);
        foreach ($manifest['files'] as $name => $hash) {
            $this->assertSame('sha384-' . base64_encode(hash_file('sha384', $dist . '/' . $name, true)), $hash, $name);
        }
        $this->assertArrayHasKey('viveeditor.collab.iife.js', $manifest['files']);
        $this->assertArrayHasKey('viveeditor.review.iife.js', $manifest['files']);
    }
}
