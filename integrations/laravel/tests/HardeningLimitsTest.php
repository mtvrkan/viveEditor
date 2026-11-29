<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Tests;

use Illuminate\Support\Facades\Validator;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Viveeditor\Laravel\Assets\AssetUrl;
use Viveeditor\Laravel\Assets\Integrity;
use Viveeditor\Laravel\Rules\ViveHtml;
use Viveeditor\Sanitizer\Profile;

final class HardeningLimitsTest extends TestCase
{
    private const HASH = 'sha384-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

    private array $manifests = [];

    protected function tearDown(): void
    {
        foreach ($this->manifests as $path) {
            @unlink($path);
        }
        parent::tearDown();
    }

    private function manifest(string $version, string $hash = self::HASH): string
    {
        $path = tempnam(sys_get_temp_dir(), 'vive');
        file_put_contents($path, json_encode(['version' => $version, 'files' => ['viveeditor.css' => $hash, 'viveeditor.classic.iife.js' => self::HASH]]));
        $this->manifests[] = $path;
        return $path;
    }

    public function testValidationLimitCannotExceedTheSanitizerLimit(): void
    {
        $ceiling = Profile::limit('maxBytes');
        config()->set('viveeditor.validation.max_bytes', $ceiling * 2);
        $html = '<p>' . str_repeat('a', $ceiling + 1 - 7) . '</p>';

        $errors = Validator::make(['body' => $html], ['body' => [ViveHtml::rule()]])->errors()->get('body');

        $this->assertSame(["The body field must not be larger than {$ceiling} bytes."], $errors);
    }

    public function testRuleLimitCannotExceedAConfiguredSanitizerLimit(): void
    {
        config()->set('viveeditor.sanitize.maxBytes', 20);

        $errors = Validator::make(['body' => '<p>' . str_repeat('a', 30) . '</p>'], ['body' => [ViveHtml::rule()->maxBytes(1000)]])->errors()->get('body');

        $this->assertSame(['The body field must not be larger than 20 bytes.'], $errors);
    }

    public function testValidManifestStillLoads(): void
    {
        $this->assertSame('1.2.3-beta.1', Integrity::load($this->manifest('1.2.3-beta.1'))->version);
    }

    public static function badManifests(): array
    {
        return [
            'version with trailing newline' => ["1.2.3\n", self::HASH],
            'version with dot dot' => ['1..2', self::HASH],
            'hash with trailing newline' => ['1.2.3', self::HASH . "\n"],
        ];
    }

    #[DataProvider('badManifests')]
    public function testManifestValuesWithATrailingNewlineOrDotDotAreRefused(string $version, string $hash): void
    {
        $path = $this->manifest($version, $hash);

        $this->expectException(RuntimeException::class);

        Integrity::load($path);
    }

    public function testAssetUrlWithATrailingNewlineIsRefused(): void
    {
        $this->expectException(InvalidArgumentException::class);

        AssetUrl::base("https://cdn.example.com/viveeditor\n", '1.2.3');
    }
}
