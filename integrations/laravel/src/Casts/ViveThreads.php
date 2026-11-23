<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Casts;

use Illuminate\Contracts\Database\Eloquent\CastsAttributes;
use Illuminate\Database\Eloquent\Model;
use Viveeditor\Sanitizer\SanitizeException;
use Viveeditor\Sanitizer\Threads;

final class ViveThreads implements CastsAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): array
    {
        if ($value === null) {
            return [];
        }
        try {
            return json_decode(Threads::cleanJson((string) $value), true, 16, JSON_THROW_ON_ERROR);
        } catch (SanitizeException $error) {
            report($error);
            return [];
        }
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if ($value === null) {
            return null;
        }
        $json = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return Threads::cleanJson($json);
    }
}
