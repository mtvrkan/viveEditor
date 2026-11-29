<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Uploads;

final readonly class StoredImage
{
    public function __construct(
        public string $src,
        public int $width,
        public int $height,
    ) {
    }

    public function toArray(): array
    {
        return ['src' => $this->src, 'width' => $this->width, 'height' => $this->height];
    }
}
