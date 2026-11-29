<?php

declare(strict_types=1);

namespace Viveeditor\Sanitizer;

final class HtmlTokens
{
    public const SPACE = " \t\n\f\r";

    public static function next(string $html, string $needle, int $from): int
    {
        $found = strpos($html, $needle, $from);
        return $found === false ? strlen($html) : $found;
    }

    public static function scriptEnd(string $html, int $index): ?int
    {
        $state = 'data';
        while (preg_match('~<!--|-->|</script(?=[\t\n\f\r />])|<script(?=[\t\n\f\r />])~i', $html, $match, PREG_OFFSET_CAPTURE, $index) === 1) {
            [$token, $position] = $match[0];
            $token = strtolower($token);
            $index = $position + ($token === '<!--' ? 2 : strlen($token));
            if ($token === '<!--' && $state === 'data') {
                $state = 'escaped';
            } elseif ($token === '-->' && $state !== 'data') {
                $state = 'data';
            } elseif ($token === '</script') {
                if ($state !== 'double') {
                    return $position;
                }
                $state = 'escaped';
            } elseif ($token === '<script' && $state === 'escaped') {
                $state = 'double';
            }
        }
        return null;
    }

    public static function commentEnd(string $html, int $index): int
    {
        if (($html[$index] ?? '') === '>') {
            return $index + 1;
        }
        if (substr($html, $index, 2) === '->') {
            return $index + 2;
        }
        $dash = strpos($html, '-->', $index);
        $bang = strpos($html, '--!>', $index);
        if ($dash === false && $bang === false) {
            return strlen($html);
        }
        if ($bang === false || ($dash !== false && $dash < $bang)) {
            return $dash + 3;
        }
        return $bang + 4;
    }

    public static function afterBogus(string $html, int $index): int
    {
        $close = strpos($html, '>', $index);
        return $close === false ? strlen($html) : $close + 1;
    }

    public static function readTag(string $html, int $index): ?array
    {
        $length = strlen($html);
        $nameLength = strcspn($html, self::SPACE . '/>', $index);
        $name = strtolower(substr($html, $index, $nameLength));
        $index += $nameLength;
        while ($index < $length) {
            $char = $html[$index];
            if (str_contains(self::SPACE, $char) || $char === '/') {
                $index++;
                continue;
            }
            if ($char === '>') {
                return [$name, $index + 1];
            }
            $index += 1 + strcspn($html, self::SPACE . '/>=', $index + 1);
            $index += strspn($html, self::SPACE, $index);
            if (($html[$index] ?? '') !== '=') {
                continue;
            }
            $index++;
            $index += strspn($html, self::SPACE, $index);
            $quote = $html[$index] ?? '';
            if ($quote === '"' || $quote === "'") {
                $close = strpos($html, $quote, $index + 1);
                if ($close === false) {
                    return null;
                }
                $index = $close + 1;
                continue;
            }
            if ($quote === '>') {
                return [$name, $index + 1];
            }
            $index += strcspn($html, self::SPACE . '>', $index);
        }
        return null;
    }

    public static function rawTextEnd(string $html, string $name, int $index): ?int
    {
        return $name === 'script'
            ? self::scriptEnd($html, $index)
            : (preg_match('~</' . $name . '[\t\n\f\r />]~i', $html, $match, PREG_OFFSET_CAPTURE, $index) === 1
                ? $match[0][1]
                : null);
    }
}
