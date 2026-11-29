<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Viveeditor\Laravel\ViveEditor;
use Viveeditor\Sanitizer\Profile;
use Viveeditor\Sanitizer\SanitizeException;

final class ViveHtml implements ValidationRule
{
    public const NAME = 'vive_html';

    private const CONTENT_TAGS = '/<(img|iframe|hr)\b/i';

    private function __construct(
        private readonly ?int $maxBytes = null,
        private readonly bool $notEmpty = false,
        private readonly bool $strict = false,
    ) {
    }

    public static function rule(): self
    {
        return new self();
    }

    public static function fromParameters(array $parameters): self
    {
        return new self(null, in_array('not_empty', $parameters, true), in_array('strict', $parameters, true));
    }

    public function maxBytes(int $bytes): self
    {
        return new self(max(0, $bytes), $this->notEmpty, $this->strict);
    }

    public function notEmpty(): self
    {
        return new self($this->maxBytes, true, $this->strict);
    }

    public function strict(): self
    {
        return new self($this->maxBytes, $this->notEmpty, true);
    }

    public function failure(mixed $value): ?array
    {
        if (!is_string($value)) {
            return ['string', []];
        }
        $max = $this->limit();
        if (strlen($value) > $max) {
            return ['too_large', ['max' => $max]];
        }
        try {
            $clean = app(ViveEditor::class)->sanitize($value, [...ViveEditor::STORAGE_OPTIONS, 'maxBytes' => $max]);
        } catch (SanitizeException) {
            return ['invalid', []];
        }
        if ($this->notEmpty && self::isEmpty($clean)) {
            return ['empty', []];
        }
        if ($this->strict && $clean !== $value) {
            return ['changed', []];
        }
        return null;
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $failure = $this->failure($value);
        if ($failure !== null) {
            $fail('viveeditor::validation.vive_html.' . $failure[0])->translate($failure[1]);
        }
    }

    private function limit(): int
    {
        $sanitizer = config('viveeditor.sanitize.maxBytes');
        $ceiling = is_int($sanitizer) ? $sanitizer : Profile::limit('maxBytes');
        $configured = config('viveeditor.validation.max_bytes');
        return min($this->maxBytes ?? (is_int($configured) ? $configured : $ceiling), $ceiling);
    }

    private static function isEmpty(string $html): bool
    {
        if (preg_match(self::CONTENT_TAGS, $html) === 1) {
            return false;
        }
        $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        return preg_replace('/[\s\x{00A0}\x{200B}]+/u', '', $text) === '';
    }
}
