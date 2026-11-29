<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Assets;

use JsonException;
use RuntimeException;

final readonly class Integrity
{
    public const REQUIRED = ['viveeditor.css', 'viveeditor.classic.iife.js'];

    private const HASH = '/^sha384-[A-Za-z0-9+\/]{64}\z/';

    private const VERSION = '/^(?!.*\.\.)[0-9A-Za-z.+-]{1,64}\z/';

    private function __construct(public string $version, private array $files)
    {
    }

    public static function load(string $path): self
    {
        $json = is_file($path) ? file_get_contents($path) : false;
        if ($json === false) {
            throw new RuntimeException('The viveEditor integrity manifest is missing; CDN tags are not printed.');
        }
        try {
            $manifest = json_decode($json, true, 4, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new RuntimeException('The viveEditor integrity manifest is not valid JSON.');
        }
        $version = is_array($manifest) ? ($manifest['version'] ?? null) : null;
        $files = is_array($manifest) ? ($manifest['files'] ?? null) : null;
        if (!is_string($version) || preg_match(self::VERSION, $version) !== 1 || !is_array($files)) {
            throw new RuntimeException('The viveEditor integrity manifest has no valid version or file list.');
        }
        foreach (self::REQUIRED as $name) {
            if (!is_string($files[$name] ?? null) || preg_match(self::HASH, $files[$name]) !== 1) {
                throw new RuntimeException("The viveEditor integrity manifest has no valid sha384 hash for {$name}.");
            }
        }
        return new self($version, $files);
    }

    public function of(string $name): string
    {
        return $this->files[$name];
    }
}
