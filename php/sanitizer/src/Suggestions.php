<?php

declare(strict_types=1);

namespace Viveeditor\Sanitizer;

use Dom\Element;
use Dom\HTMLDocument;
use Dom\Node;
use Dom\Text;

final class Suggestions
{
    private const ATTRIBUTES = ['data-author', 'data-name', 'data-time'];
    private const CONTEXT = 16;
    private const BLOCKS = [
        'p' => true, 'h1' => true, 'h2' => true, 'h3' => true, 'h4' => true, 'h5' => true, 'h6' => true,
        'li' => true, 'blockquote' => true, 'pre' => true, 'td' => true, 'th' => true, 'tr' => true,
        'figcaption' => true, 'figure' => true, 'ul' => true, 'ol' => true, 'table' => true, 'div' => true,
        'hr' => true,
    ];

    public static function reconcile(?string $stored, ?string $incoming, array $options): string
    {
        $user = $options['user'] ?? null;
        $id = is_array($user) ? $user['id'] ?? null : null;
        $id = is_int($id) ? (string) $id : $id;
        $name = is_array($user) ? $user['name'] ?? null : null;
        if (!is_string($id) || !Values::isAuthorId($id) || !is_string($name) || !Values::isAuthorName($name)) {
            throw new \InvalidArgumentException('Suggestions::reconcile needs a user with a valid id and name.');
        }
        $now = $options['now'] ?? (new \DateTimeImmutable('now', new \DateTimeZone('UTC')))->format('Y-m-d\\TH:i:s.v\\Z');
        if (!is_string($now) || !Values::isChangeTime($now)) {
            throw new \InvalidArgumentException('Suggestions::reconcile needs `now` as an ISO UTC time.');
        }
        $sanitize = [...($options['sanitize'] ?? []), 'comments' => 'keep', 'suggestions' => 'keep'];
        $document = HTMLDocument::createEmpty();

        $known = [];
        $before = [];
        foreach (self::signed($document, Sanitizer::sanitize($stored ?? '', $sanitize)) as [$element, $signature]) {
            $change = $element->getAttribute('data-vive-change');
            $known[$change] ??= array_map(
                static fn (string $attribute): string => (string) $element->getAttribute($attribute),
                self::ATTRIBUTES,
            );
            $before[$change] = ($before[$change] ?? '') . $signature;
        }
        $body = $document->createElement('body');
        $body->innerHTML = Sanitizer::sanitize($incoming ?? '', $sanitize);
        $changes = self::spans($body);
        $after = [];
        foreach ($changes as [$element, $signature]) {
            $change = $element->getAttribute('data-vive-change');
            $after[$change] = ($after[$change] ?? '') . $signature;
        }
        foreach ($changes as [$element]) {
            $change = $element->getAttribute('data-vive-change');
            $kept = isset($known[$change]) && $before[$change] === $after[$change];
            $values = $kept ? $known[$change] : [$id, $name, $now];
            foreach (self::ATTRIBUTES as $index => $attribute) {
                $element->setAttribute($attribute, $values[$index]);
            }
        }
        return $body->innerHTML;
    }

    private static function signed(HTMLDocument $document, string $html): array
    {
        $body = $document->createElement('body');
        $body->innerHTML = $html;
        return self::spans($body);
    }

    private static function spans(Element $body): array
    {
        $text = '';
        $spans = [];
        $blocks = [];
        self::walk($body, $text, $spans, $blocks, null);
        $hashes = [];
        $signed = [];
        foreach ($spans as [$element, $start, $end, $block]) {
            if (isset(self::BLOCKS[strtolower($element->localName)]) || $block === null) {
                $place = substr($text, max(0, $start - self::CONTEXT), min($start, self::CONTEXT))
                    . "\0" . substr($text, $end, self::CONTEXT);
            } else {
                [$from, $to] = $blocks[$block];
                $place = $hashes[$block] ??= hash('sha256', substr($text, $from, $to - $from));
            }
            $part = self::shape($element) . "\0" . $place;
            $signed[] = [$element, strlen($part) . ':' . $part . ';'];
        }
        return $signed;
    }

    private static function walk(Node $node, string &$text, array &$spans, array &$blocks, ?int $block): void
    {
        for ($child = $node->firstChild; $child !== null; $child = $child->nextSibling) {
            if ($child instanceof Text) {
                $text .= $child->data;
            } elseif ($child instanceof Element) {
                $start = strlen($text);
                $isBlock = isset(self::BLOCKS[strtolower($child->localName)]);
                $inner = $block;
                if ($isBlock) {
                    $inner = count($blocks);
                    $blocks[] = [$start, $start];
                }
                self::walk($child, $text, $spans, $blocks, $inner);
                if ($isBlock) {
                    $blocks[$inner][1] = strlen($text);
                }
                if ($child->hasAttribute('data-vive-change')) {
                    $spans[] = [$child, $start, strlen($text), $block];
                }
                if ($isBlock) {
                    $text .= "\n";
                }
            }
        }
    }

    private static function shape(Element $element): string
    {
        $attributes = [];
        foreach ($element->attributes as $attribute) {
            if (!in_array($attribute->name, self::ATTRIBUTES, true)) {
                $attributes[] = strlen($attribute->name) . ':' . $attribute->name . '=' . $attribute->value;
            }
        }
        sort($attributes);
        $copy = $element->cloneNode(true);
        foreach ($copy->querySelectorAll('[data-vive-change]') as $nested) {
            $nested->replaceWith($copy->ownerDocument->createElement('vive-nested'));
        }
        return strtolower($element->localName) . "\0" . implode("\0", $attributes) . "\0" . $copy->innerHTML;
    }
}
