<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Uploads;

use RuntimeException;

final class UploadRejected extends RuntimeException
{
    public const TYPE = 'TYPE';
    public const SIZE = 'SIZE';
    public const DIMENSIONS = 'DIMENSIONS';
    public const DECODE = 'DECODE';
    public const ANIMATED = 'ANIMATED';

    public function __construct(public readonly string $reason)
    {
        parent::__construct("The image was refused ({$reason}).");
    }
}
