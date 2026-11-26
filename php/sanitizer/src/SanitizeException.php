<?php

declare(strict_types=1);

namespace Viveeditor\Sanitizer;

final class SanitizeException extends \RuntimeException
{
    public const TOO_LARGE = 'TOO_LARGE';
    public const TOO_COMPLEX = 'TOO_COMPLEX';
    public const INVALID_JSON = 'INVALID_JSON';

    public function __construct(public readonly string $reason, string $message)
    {
        parent::__construct($message);
    }
}
