<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Tests;

use Illuminate\Support\Facades\Validator;
use Viveeditor\Laravel\Rules\ViveHtml;

final class ViveHtmlRuleTest extends TestCase
{
    private static function errors(mixed $value, array $rules): array
    {
        return Validator::make(['body' => $value], ['body' => $rules])->errors()->get('body');
    }

    public function testCleanEditorHtmlPasses(): void
    {
        $errors = self::errors('<p>Merhaba <strong>dünya</strong></p>', [ViveHtml::rule()]);

        $this->assertSame([], $errors);
    }

    public function testHtmlOverTheByteLimitFailsBeforeCleaning(): void
    {
        $errors = self::errors('<p>' . str_repeat('a', 100) . '</p>', [ViveHtml::rule()->maxBytes(10)]);

        $this->assertSame(['The body field must not be larger than 10 bytes.'], $errors);
    }

    public function testConfiguredByteLimitIsUsed(): void
    {
        config()->set('viveeditor.validation.max_bytes', 5);

        $errors = self::errors('<p>abcdef</p>', [ViveHtml::rule()]);

        $this->assertSame(['The body field must not be larger than 5 bytes.'], $errors);
    }

    public function testHtmlTooComplexToCleanFailsWithAMessage(): void
    {
        $errors = self::errors('<p' . str_repeat(' a=1', 65) . '>x</p>', [ViveHtml::rule()]);

        $this->assertSame(['The body field is too complex to be saved.'], $errors);
    }

    public function testValueThatIsNotTextFails(): void
    {
        $errors = self::errors(['<p>x</p>'], [ViveHtml::rule()]);

        $this->assertSame(['The body field must be editor HTML.'], $errors);
    }

    public function testNullPassesWhenNullable(): void
    {
        $errors = self::errors(null, ['nullable', ViveHtml::rule()->notEmpty()]);

        $this->assertSame([], $errors);
    }

    public function testNotEmptyRejectsAnEmptyParagraph(): void
    {
        $empty = self::errors('<p> &nbsp;<br></p>', [ViveHtml::rule()->notEmpty()]);
        $image = self::errors('<img src="https://example.com/a.png" alt="">', [ViveHtml::rule()->notEmpty()]);

        $this->assertSame(['The body field must not be empty.'], $empty);
        $this->assertSame([], $image);
    }

    public function testStringAliasWorksWithoutEchoingTheInput(): void
    {
        $value = '<p' . str_repeat(' a=1', 65) . '>secret-input</p>';

        $errors = self::errors($value, ['vive_html']);
        $empty = self::errors('<p></p>', ['vive_html:not_empty']);
        $changed = self::errors('<p onclick="x()">a</p>', ['vive_html:strict']);

        $this->assertSame(['The body field is too complex to be saved.'], $errors);
        $this->assertStringNotContainsString('secret-input', implode(' ', $errors));
        $this->assertSame(['The body field must not be empty.'], $empty);
        $this->assertSame(['The body field contains content that is not allowed.'], $changed);
        $this->assertSame([], self::errors('<p onclick="x()">a</p>', ['vive_html']));
    }

    public function testStrictKeepsCommentAnchorsAndPendingSuggestions(): void
    {
        $change = 'data-vive-change="c1" data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z"';
        $html = '<p><span data-vive-comment="c1">not</span><ins ' . $change . '>yeni</ins></p>';

        $errors = self::errors($html, [ViveHtml::rule()->strict()]);
        $unsafe = self::errors('<p><a href="javascript:alert(1)">x</a></p>', [ViveHtml::rule()->strict()]);

        $this->assertSame([], $errors);
        $this->assertSame(['The body field contains content that is not allowed.'], $unsafe);
    }

    public function testMessagesAreTranslated(): void
    {
        $this->app->setLocale('tr');

        $errors = self::errors('<p></p>', [ViveHtml::rule()->notEmpty()]);

        $this->assertSame(['body alanı boş bırakılamaz.'], $errors);
    }
}
