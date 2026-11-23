<?php

declare(strict_types=1);

namespace Viveeditor\Sanitizer;

final class Threads
{
    public const MAX_THREADS = 1000;
    public const MAX_COMMENTS = 200;
    public const MAX_AUTHOR_ID = 128;
    public const MAX_AUTHOR_NAME = 100;
    public const MAX_BODY = 5000;
    public const MAX_JSON_BYTES = 2000000;
    private const MAX_JSON_DEPTH = 16;
    private const TIME = '/\A(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{3})?Z\z/D';
    private const BLANK = '/\A[\t\n\r \x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]*\z/uD';
    private const CONTROL = '/[\x00-\x08\x0B-\x1F\x7F]/';

    public static function clean(mixed $value): array
    {
        if (!is_array($value) || !array_is_list($value)) {
            return [];
        }
        $seen = [];
        $threads = [];
        foreach ($value as $item) {
            if (count($threads) === self::MAX_THREADS) {
                break;
            }
            $thread = self::cleanThread($item);
            if ($thread === null || isset($seen[$thread['id']])) {
                continue;
            }
            $seen[$thread['id']] = true;
            $threads[] = $thread;
        }
        return $threads;
    }

    public static function cleanJson(string $json, int $maxBytes = self::MAX_JSON_BYTES): string
    {
        if (strlen($json) > $maxBytes) {
            throw new SanitizeException(SanitizeException::TOO_LARGE, "Threads JSON is larger than {$maxBytes} bytes.");
        }
        try {
            $value = json_decode($json, true, self::MAX_JSON_DEPTH, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            $value = [];
        }
        return json_encode(self::clean($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    private static function isRecord(mixed $value): bool
    {
        return is_array($value) && ($value === [] || !array_is_list($value));
    }

    private static function cleanThread(mixed $value): ?array
    {
        if (!self::isRecord($value) || !self::isId($value['id'] ?? null) || !is_array($value['comments'] ?? null) || !array_is_list($value['comments'])) {
            return null;
        }
        $seen = [];
        $comments = [];
        foreach ($value['comments'] as $item) {
            if (count($comments) === self::MAX_COMMENTS) {
                break;
            }
            $comment = self::cleanComment($item);
            if ($comment === null || isset($seen[$comment['id']])) {
                continue;
            }
            $seen[$comment['id']] = true;
            $comments[] = $comment;
        }
        if ($comments === []) {
            return null;
        }
        return ['id' => $value['id'], 'resolved' => ($value['resolved'] ?? null) === true, 'comments' => $comments];
    }

    private static function cleanComment(mixed $value): ?array
    {
        if (!self::isRecord($value) || !self::isId($value['id'] ?? null)) {
            return null;
        }
        $author = self::cleanAuthor($value['author'] ?? null);
        $body = self::cleanText($value['body'] ?? null, self::MAX_BODY, true);
        $created = self::cleanTime($value['created'] ?? null);
        if ($author === null || $body === null || $created === null) {
            return null;
        }
        $comment = ['id' => $value['id'], 'author' => $author, 'body' => $body, 'created' => $created];
        if (array_key_exists('edited', $value)) {
            $edited = self::cleanTime($value['edited']);
            if ($edited === null) {
                return null;
            }
            $comment['edited'] = $edited;
        }
        return $comment;
    }

    private static function cleanAuthor(mixed $value): ?array
    {
        if (!self::isRecord($value)) {
            return null;
        }
        $id = self::cleanText($value['id'] ?? null, self::MAX_AUTHOR_ID, false);
        $name = self::cleanText($value['name'] ?? null, self::MAX_AUTHOR_NAME, false);
        return $id === null || $name === null ? null : ['id' => $id, 'name' => $name];
    }

    private static function isId(mixed $value): bool
    {
        return is_string($value) && Values::isCommentId($value);
    }

    private static function cleanText(mixed $value, int $limit, bool $multiline): ?string
    {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
            return null;
        }
        $text = $multiline ? (string) preg_replace('/\r\n?/', "\n", $value) : $value;
        if (preg_match(self::BLANK, $text) === 1 || mb_strlen($text, 'UTF-8') > $limit || preg_match(self::CONTROL, $text) === 1) {
            return null;
        }
        if (!$multiline && str_contains($text, "\n")) {
            return null;
        }
        return $text;
    }

    private static function cleanTime(mixed $value): ?string
    {
        if (!is_string($value) || preg_match(self::TIME, $value, $match) !== 1) {
            return null;
        }
        [, $year, $month, $day, $hour, $minute, $second] = array_map('intval', $match);
        $valid = checkdate($month, $day, $year) && $hour <= 23 && $minute <= 59 && $second <= 59;
        return $valid ? $value : null;
    }
}
