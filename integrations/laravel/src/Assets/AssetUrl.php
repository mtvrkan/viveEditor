<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Assets;

use InvalidArgumentException;

final class AssetUrl
{
    public static function base(string $url, string $version): string
    {
        $resolved = str_replace('{version}', $version, $url);
        $parts = preg_match('#^https://[^\s\\\\]+\z#i', $resolved) === 1 ? parse_url($resolved) : false;
        if (
            !is_array($parts)
            || strtolower($parts['scheme'] ?? '') !== 'https'
            || ($parts['host'] ?? '') === ''
            || isset($parts['user'])
            || isset($parts['pass'])
            || isset($parts['query'])
            || isset($parts['fragment'])
            || str_contains($resolved, '?')
            || str_contains($resolved, '#')
        ) {
            throw new InvalidArgumentException('viveeditor.asset_url must be an https:// address with a host and no user name, query or fragment.');
        }
        return rtrim($resolved, '/');
    }
}
