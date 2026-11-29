<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Uploads;

use finfo;
use GdImage;
use Illuminate\Contracts\Filesystem\Cloud;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

final class ImageStore
{
    private const HEADROOM = 16 * 1024 * 1024;

    public function __construct(private readonly UploadConfig $config)
    {
    }

    public function store(UploadedFile $file): StoredImage
    {
        $path = $file->getRealPath();
        if ($path === false || !is_file($path)) {
            throw new UploadRejected(UploadRejected::DECODE);
        }
        if (filesize($path) > $this->config->maxKb * 1024) {
            throw new UploadRejected(UploadRejected::SIZE);
        }
        [$format, $width, $height] = $this->inspect($file, $path);
        $orientation = $format['type'] === IMAGETYPE_JPEG ? $this->orientation($path) : 1;
        $this->requireMemory($width * $height * 4 * ($orientation === 1 ? 1 : 2));
        $image = $this->decode($format, $path, $width, $height);
        if ($orientation !== 1) {
            $image = $this->orient($image, $orientation);
        }
        $bytes = $this->encode($format, $image);
        $location = $this->config->path . '/' . bin2hex(random_bytes(16)) . '.' . $format['extension'];

        return new StoredImage($this->put($location, $bytes, $format['mime']), imagesx($image), imagesy($image));
    }

    private function inspect(UploadedFile $file, string $path): array
    {
        $info = @getimagesize($path);
        if ($info === false) {
            throw new UploadRejected(UploadRejected::TYPE);
        }
        $format = $this->config->format($info[2]);
        $sniffed = (new finfo(FILEINFO_MIME_TYPE))->file($path);
        $named = $this->config->formatForExtension($file->getClientOriginalExtension());
        if ($format === null || $sniffed !== $format['mime'] || $info['mime'] !== $format['mime'] || $named !== $format) {
            throw new UploadRejected(UploadRejected::TYPE);
        }
        [$width, $height] = $info;
        if (
            $width < 1 || $height < 1
            || $width > $this->config->maxWidth
            || $height > $this->config->maxHeight
            || $width * $height > $this->config->maxPixels
        ) {
            throw new UploadRejected(UploadRejected::DIMENSIONS);
        }
        if ($format['type'] === IMAGETYPE_WEBP && self::isAnimatedWebp($path)) {
            throw new UploadRejected(UploadRejected::ANIMATED);
        }
        return [$format, $width, $height];
    }

    private static function isAnimatedWebp(string $path): bool
    {
        $head = file_get_contents($path, false, null, 0, 21);
        return is_string($head) && strlen($head) === 21 && substr($head, 12, 4) === 'VP8X' && (ord($head[20]) & 0x02) !== 0;
    }

    private function requireMemory(int $bytes): void
    {
        $limit = self::bytes((string) ini_get('memory_limit'));
        if ($limit >= 0 && $bytes + self::HEADROOM > $limit - memory_get_usage()) {
            throw new UploadRejected(UploadRejected::DIMENSIONS);
        }
    }

    private static function bytes(string $value): int
    {
        $value = trim($value);
        $number = (int) $value;
        if ($value === '' || $number < 0) {
            return -1;
        }
        return match (strtolower(substr($value, -1))) {
            'g' => $number * 1024 ** 3,
            'm' => $number * 1024 ** 2,
            'k' => $number * 1024,
            default => $number,
        };
    }

    private function decode(array $format, string $path, int $width, int $height): GdImage
    {
        set_error_handler(static fn (): bool => true);
        try {
            $image = $format['decode']($path);
        } catch (Throwable) {
            $image = false;
        } finally {
            restore_error_handler();
        }
        if (!$image instanceof GdImage || !self::fits($format, $image, $width, $height)) {
            throw new UploadRejected(UploadRejected::DECODE);
        }
        if ($format['type'] !== IMAGETYPE_GIF) {
            imagepalettetotruecolor($image);
            imagealphablending($image, false);
            imagesavealpha($image, true);
        }
        return $image;
    }

    private static function fits(array $format, GdImage $image, int $width, int $height): bool
    {
        if ($format['type'] === IMAGETYPE_GIF) {
            return imagesx($image) >= 1 && imagesy($image) >= 1 && imagesx($image) <= $width && imagesy($image) <= $height;
        }
        return imagesx($image) === $width && imagesy($image) === $height;
    }

    private function orientation(string $path): int
    {
        if (!function_exists('exif_read_data')) {
            return 1;
        }
        set_error_handler(static fn (): bool => true);
        try {
            $exif = exif_read_data($path);
        } catch (Throwable) {
            $exif = false;
        } finally {
            restore_error_handler();
        }
        $orientation = is_array($exif) ? (int) ($exif['Orientation'] ?? 1) : 1;
        return $orientation >= 2 && $orientation <= 8 ? $orientation : 1;
    }

    private function orient(GdImage $image, int $orientation): GdImage
    {
        $turned = match ($orientation) {
            3 => imagerotate($image, 180, 0),
            5, 6 => imagerotate($image, 270, 0),
            7, 8 => imagerotate($image, 90, 0),
            default => $image,
        };
        if (!$turned instanceof GdImage) {
            return $image;
        }
        if (in_array($orientation, [2, 5, 7], true)) {
            imageflip($turned, IMG_FLIP_HORIZONTAL);
        } elseif ($orientation === 4) {
            imageflip($turned, IMG_FLIP_VERTICAL);
        }
        return $turned;
    }

    private function encode(array $format, GdImage $image): string
    {
        $stream = fopen('php://memory', 'w+b');
        if ($stream === false) {
            throw new RuntimeException('The image could not be encoded.');
        }
        try {
            $written = match ($format['type']) {
                IMAGETYPE_JPEG => imagejpeg($image, $stream, $this->config->jpegQuality),
                IMAGETYPE_PNG => imagepng($image, $stream, 9),
                IMAGETYPE_WEBP => imagewebp($image, $stream, 90),
                default => imagegif($image, $stream),
            };
            rewind($stream);
            $bytes = stream_get_contents($stream);
        } finally {
            fclose($stream);
        }
        if (!$written || !is_string($bytes) || $bytes === '') {
            throw new RuntimeException('The image could not be encoded.');
        }
        return $bytes;
    }

    private function put(string $location, string $bytes, string $mime): string
    {
        $disk = Storage::disk($this->config->disk);
        if (!$disk instanceof Cloud) {
            throw new RuntimeException('The upload disk cannot give a public address.');
        }
        if (!$disk->put($location, $bytes, ['visibility' => 'public', 'ContentType' => $mime])) {
            throw new RuntimeException('The image could not be stored.');
        }
        $url = $disk->url($location);
        return preg_match('#^https?://#i', $url) === 1 ? $url : url($url);
    }
}
