<?php

declare(strict_types=1);

namespace Viveeditor\Sanitizer\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Viveeditor\Sanitizer\Suggestions;

final class SuggestionsTest extends TestCase
{
    private const NOW = '2026-11-29T12:00:00.000Z';
    private const USER = ['id' => 'u9', 'name' => 'Can'];

    private static function ins(string $id, string $author, string $name, string $text, string $time = '2026-11-26T10:00:00.000Z'): string
    {
        return "<ins data-vive-change=\"{$id}\" data-author=\"{$author}\" data-name=\"{$name}\" data-time=\"{$time}\">{$text}</ins>";
    }

    private static function reconcile(?string $stored, ?string $incoming): string
    {
        return Suggestions::reconcile($stored, $incoming, ['user' => self::USER, 'now' => self::NOW]);
    }

    public function testKeepsTheStoredAuthorOfAnUnchangedSuggestion(): void
    {
        $stored = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p>';
        $incoming = '<p>a' . self::ins('c1', 'u9', 'Can', 'b', self::NOW) . '</p><p>x</p>';

        $result = self::reconcile($stored, $incoming);

        self::assertSame('<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p><p>x</p>', $result);
    }

    public function testKeepsTheAuthorWhenAnotherParagraphChanges(): void
    {
        $stored = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p><p>other</p>';
        $incoming = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p><p>other text, edited</p>';

        $result = self::reconcile($stored, $incoming);

        self::assertStringContainsString('data-author="u1" data-name="Ada"', $result);
    }

    public function testStampsASuggestionWhoseNeighbouringTextChanged(): void
    {
        $stored = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p>';
        $incoming = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . 'x</p>';

        $result = self::reconcile($stored, $incoming);

        self::assertSame('<p>a' . self::ins('c1', 'u9', 'Can', 'b', self::NOW) . 'x</p>', $result);
    }

    public function testStampsANewSuggestionWithTheSignedInUser(): void
    {
        $incoming = '<p>a' . self::ins('c2', 'u1', 'Ada', 'b') . '</p>';

        $result = self::reconcile('<p>a</p>', $incoming);

        self::assertSame('<p>a' . self::ins('c2', 'u9', 'Can', 'b', self::NOW) . '</p>', $result);
    }

    public function testStampsAStoredIdWhoseTextWasChanged(): void
    {
        $stored = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p>';
        $incoming = '<p>a' . self::ins('c1', 'u1', 'Ada', 'evil') . '</p>';

        $result = self::reconcile($stored, $incoming);

        self::assertSame('<p>a' . self::ins('c1', 'u9', 'Can', 'evil', self::NOW) . '</p>', $result);
    }

    public function testStampsAStoredDeletionTurnedIntoAnInsertion(): void
    {
        $stored = '<p>a<del data-vive-change="c1" data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z">b</del></p>';
        $incoming = '<p>a' . self::ins('c1', 'u1', 'Ada', 'b') . '</p>';

        $result = self::reconcile($stored, $incoming);

        self::assertSame('<p>a' . self::ins('c1', 'u9', 'Can', 'b', self::NOW) . '</p>', $result);
    }

    public static function forgeries(): array
    {
        $ins = static fn (string $inner): string => '<ins data-vive-change="c1" data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z">' . $inner . '</ins>';
        $break = static fn (string $tag, string $text): string => "<{$tag} data-vive-change=\"c1\" data-vive-break=\"insert\" data-author=\"u1\" data-name=\"Ada\" data-time=\"2026-11-26T10:00:00.000Z\">{$text}</{$tag}>";
        return [
            'a link target changed' => [
                '<p>' . $ins('<a href="https://good.example/">docs</a>') . '</p>',
                '<p>' . $ins('<a href="https://evil.example/">docs</a>') . '</p>',
            ],
            'an image added' => [
                '<p>' . $ins('ok') . '</p>',
                '<p>' . $ins('ok<img src="https://evil.example/x.png" alt="">') . '</p>',
            ],
            'moved to another paragraph' => [
                '<p>Approve A.</p><p>Approve B' . $ins(' not') . '.</p>',
                '<p>Approve A' . $ins(' not') . '.</p><p>Approve B.</p>',
            ],
            'moved to the same place in a paragraph that reads alike' => [
                '<p>Acme Corp invoice #1001 - the board will' . $ins(' not') . ' approve the transfer today.</p><p>Beta Ltd invoice #2002 - the board will approve the transfer today.</p>',
                '<p>Acme Corp invoice #1001 - the board will approve the transfer today.</p><p>Beta Ltd invoice #2002 - the board will' . $ins(' not') . ' approve the transfer today.</p>',
            ],
            'moved inside its paragraph' => [
                '<p>pay' . $ins(' not') . ' and sign</p>',
                '<p>pay and sign' . $ins(' not') . '</p>',
            ],
            'formatting added' => [
                '<p>' . $ins('pay') . '</p>',
                '<p>' . $ins('<strong>pay</strong>') . '</p>',
            ],
            'a paragraph break turned into a heading' => [
                $break('p', 'x'),
                $break('h1', 'totally new'),
            ],
        ];
    }

    #[DataProvider('forgeries')]
    public function testStampsAStoredIdWhoseContentOrPlaceChanged(string $stored, string $incoming): void
    {
        $result = self::reconcile($stored, $incoming);

        self::assertStringContainsString('data-author="u9" data-name="Can"', $result);
        self::assertStringNotContainsString('data-name="Ada"', $result);
    }

    public function testKeepsTheAuthorWhenSomeoneEditsFarAway(): void
    {
        $tail = '<p>' . str_repeat('Lorem ipsum dolor sit amet. ', 4) . '</p>';
        $stored = '<p>Approve B' . self::ins('c1', 'u1', 'Ada', ' not') . '.</p>' . $tail;
        $incoming = '<p>Approve B' . self::ins('c1', 'u1', 'Ada', ' not') . '.</p>' . $tail . '<p>New paragraph.</p>';

        $result = self::reconcile($stored, $incoming);

        self::assertStringContainsString('data-author="u1" data-name="Ada"', $result);
    }

    public function testKeepsAuthorsWhenNothingIsStoredYet(): void
    {
        $result = self::reconcile(null, '<p>plain</p>');

        self::assertSame('<p>plain</p>', $result);
    }

    public function testRemovesScriptsFromTheIncomingHtml(): void
    {
        $result = self::reconcile('', '<p onclick="x()">a</p><script>alert(1)</script>');

        self::assertSame('<p>a</p>', $result);
    }

    public function testKeepsCommentAnchorsForTheStoredDraft(): void
    {
        $incoming = '<p><span data-vive-comment="t1">a</span></p>';

        $result = self::reconcile('', $incoming);

        self::assertSame($incoming, $result);
    }

    public function testAcceptsAnIntegerUserIdAndDefaultsToTheCurrentTime(): void
    {
        $incoming = '<p>' . self::ins('c3', 'u1', 'Ada', 'b') . '</p>';

        $result = Suggestions::reconcile('', $incoming, ['user' => ['id' => 7, 'name' => 'Bora']]);

        self::assertStringContainsString('data-author="7" data-name="Bora"', $result);
        self::assertMatchesRegularExpression('/data-time="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z"/', $result);
    }

    public function testRefusesAMissingUser(): void
    {
        $this->expectException(\InvalidArgumentException::class);

        Suggestions::reconcile('', '', ['user' => ['id' => '', 'name' => 'Ada']]);
    }

    public function testRefusesAnInvalidTime(): void
    {
        $this->expectException(\InvalidArgumentException::class);

        Suggestions::reconcile('', '', ['user' => self::USER, 'now' => 'yesterday']);
    }
}
