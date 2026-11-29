<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Uploads;

use InvalidArgumentException;

final readonly class UploadConfig
{
    public const ROUTE = 'viveeditor.upload';

    public const LIMITER = 'viveeditor-upload';

    private const PATH = '#^[a-z0-9][a-z0-9_-]*(/[a-z0-9][a-z0-9_-]*)*\z#';

    private const TYPES = [
        'png' => ['type' => IMAGETYPE_PNG, 'mime' => 'image/png', 'extension' => 'png', 'extensions' => ['png'], 'decode' => 'imagecreatefrompng', 'encode' => 'imagepng'],
        'jpeg' => ['type' => IMAGETYPE_JPEG, 'mime' => 'image/jpeg', 'extension' => 'jpg', 'extensions' => ['jpg', 'jpeg'], 'decode' => 'imagecreatefromjpeg', 'encode' => 'imagejpeg'],
        'gif' => ['type' => IMAGETYPE_GIF, 'mime' => 'image/gif', 'extension' => 'gif', 'extensions' => ['gif'], 'decode' => 'imagecreatefromgif', 'encode' => 'imagegif'],
        'webp' => ['type' => IMAGETYPE_WEBP, 'mime' => 'image/webp', 'extension' => 'webp', 'extensions' => ['webp'], 'decode' => 'imagecreatefromwebp', 'encode' => 'imagewebp'],
    ];

    public function __construct(
        public string $uri,
        public array $middleware,
        public ?string $ability,
        public string $disk,
        public string $path,
        public array $types,
        public int $maxKb,
        public int $maxWidth,
        public int $maxHeight,
        public int $maxPixels,
        public int $jpegQuality,
        public int $perMinute,
        public int $perDay,
    ) {
    }

    public static function enabled(array $config): bool
    {
        return filter_var($config['enabled'] ?? false, FILTER_VALIDATE_BOOL);
    }

    public static function fromArray(array $config): self
    {
        $uri = trim(self::text($config, 'uri'), '/');
        if ($uri === '') {
            throw new InvalidArgumentException('viveeditor.upload.uri must not be empty.');
        }
        $middleware = $config['middleware'] ?? [];
        if (!is_array($middleware) || !array_is_list($middleware) || array_filter($middleware, fn ($entry) => !is_string($entry) || $entry === '') !== []) {
            throw new InvalidArgumentException('viveeditor.upload.middleware must be a list of middleware names.');
        }
        $ability = $config['ability'] ?? null;
        if ($ability !== null && (!is_string($ability) || $ability === '')) {
            throw new InvalidArgumentException('viveeditor.upload.ability must be null or an ability name.');
        }
        $path = self::text($config, 'path');
        if (preg_match(self::PATH, $path) !== 1) {
            throw new InvalidArgumentException('viveeditor.upload.path must be a relative folder of lowercase letters, digits, "_" and "-".');
        }
        $types = $config['types'] ?? [];
        if (!is_array($types) || $types === []) {
            throw new InvalidArgumentException('viveeditor.upload.types must list at least one image type.');
        }
        foreach ($types as $type) {
            if (!is_string($type) || !isset(self::TYPES[$type])) {
                throw new InvalidArgumentException('viveeditor.upload.types may only contain png, jpeg, gif and webp.');
            }
        }
        $types = array_values(array_unique($types));
        self::requireGd($types);

        return new self(
            uri: $uri,
            middleware: $middleware,
            ability: $ability,
            disk: self::text($config, 'disk'),
            path: $path,
            types: $types,
            maxKb: self::number($config, 'max_kb', 1, PHP_INT_MAX),
            maxWidth: self::number($config, 'max_width', 1, PHP_INT_MAX),
            maxHeight: self::number($config, 'max_height', 1, PHP_INT_MAX),
            maxPixels: self::number($config, 'max_pixels', 1, PHP_INT_MAX),
            jpegQuality: self::number($config, 'jpeg_quality', 0, 100),
            perMinute: self::number($config, 'per_minute', 1, PHP_INT_MAX),
            perDay: self::number($config, 'per_day', 1, PHP_INT_MAX),
        );
    }

    public function mimeTypes(): array
    {
        return array_map(fn (string $type): string => self::TYPES[$type]['mime'], $this->types);
    }

    public function extensions(): array
    {
        return array_merge(...array_map(fn (string $type): array => self::TYPES[$type]['extensions'], $this->types));
    }

    public function format(int $imageType): ?array
    {
        foreach ($this->types as $type) {
            if (self::TYPES[$type]['type'] === $imageType) {
                return self::TYPES[$type];
            }
        }
        return null;
    }

    public function formatForExtension(string $extension): ?array
    {
        foreach ($this->types as $type) {
            if (in_array(strtolower($extension), self::TYPES[$type]['extensions'], true)) {
                return self::TYPES[$type];
            }
        }
        return null;
    }

    private static function requireGd(array $types): void
    {
        if (!extension_loaded('gd')) {
            throw new InvalidArgumentException('viveEditor image uploads need the PHP gd extension.');
        }
        foreach ($types as $type) {
            if (!function_exists(self::TYPES[$type]['decode']) || !function_exists(self::TYPES[$type]['encode'])) {
                throw new InvalidArgumentException("The PHP gd extension cannot read and write {$type} images.");
            }
        }
    }

    private static function text(array $config, string $key): string
    {
        $value = $config[$key] ?? null;
        if (!is_string($value) || $value === '') {
            throw new InvalidArgumentException("viveeditor.upload.{$key} must be a non-empty string.");
        }
        return $value;
    }

    private static function number(array $config, string $key, int $min, int $max): int
    {
        $value = $config[$key] ?? null;
        if (!is_int($value) || $value < $min || $value > $max) {
            throw new InvalidArgumentException("viveeditor.upload.{$key} must be a whole number from {$min} to {$max}.");
        }
        return $value;
    }
}
