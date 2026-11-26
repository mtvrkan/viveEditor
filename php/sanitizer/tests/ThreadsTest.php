<?php

declare(strict_types=1);

namespace Viveeditor\Sanitizer\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Viveeditor\Sanitizer\SanitizeException;
use Viveeditor\Sanitizer\Threads;

final class ThreadsTest extends TestCase
{
    private const FIXTURE = __DIR__ . '/../../../tests/fixtures/threads/cases.json';
    private const RECONCILE_FIXTURE = __DIR__ . '/../../../tests/fixtures/threads/reconcile.json';

    public static function cases(): array
    {
        $cases = json_decode((string) file_get_contents(self::FIXTURE), true, 64, JSON_THROW_ON_ERROR);
        $result = [];
        foreach ($cases as $case) {
            $result[$case['name']] = [$case['input'], $case['expected']];
        }
        return $result;
    }

    private static function thread(string $id): array
    {
        return [
            'id' => $id,
            'resolved' => false,
            'comments' => [['id' => 'c1', 'author' => ['id' => 'u1', 'name' => 'Ada'], 'body' => 'Metin', 'created' => '2026-11-23T10:00:00.000Z']],
        ];
    }

    #[DataProvider('cases')]
    public function testMatchesTheNodeValidator(mixed $input, array $expected): void
    {
        $clean = Threads::clean($input);

        self::assertSame($expected, $clean);
    }

    public function testStopsAtTheThreadLimit(): void
    {
        $threads = array_map(fn (int $index): array => self::thread("t{$index}"), range(1, Threads::MAX_THREADS + 5));

        $clean = Threads::clean($threads);

        self::assertCount(Threads::MAX_THREADS, $clean);
    }

    public function testCleansJson(): void
    {
        $json = json_encode([self::thread('t1'), ['id' => 'bad id']], JSON_THROW_ON_ERROR);

        $clean = Threads::cleanJson($json);

        self::assertSame(json_encode([self::thread('t1')], JSON_THROW_ON_ERROR), $clean);
    }

    public static function brokenJson(): array
    {
        return [
            'syntax error' => ['{"broken"', SanitizeException::INVALID_JSON],
            'lone surrogate' => ['[{"id":"t1","comments":[{"body":"\ud800"}]}]', SanitizeException::INVALID_JSON],
            'too deep' => [str_repeat('[', 40) . str_repeat(']', 40), SanitizeException::TOO_COMPLEX],
        ];
    }

    #[DataProvider('brokenJson')]
    public function testThrowsForBrokenJsonInsteadOfDroppingTheThreads(string $json, string $reason): void
    {
        try {
            Threads::cleanJson($json);
            self::fail('cleanJson accepted broken JSON.');
        } catch (SanitizeException $error) {
            self::assertSame($reason, $error->reason);
        }
    }

    public static function reconcileCases(): array
    {
        $cases = json_decode((string) file_get_contents(self::RECONCILE_FIXTURE), true, 64, JSON_THROW_ON_ERROR);
        $result = [];
        foreach ($cases as $case) {
            $result[$case['name']] = [$case['stored'], $case['incoming'], $case['options'], $case['expected']];
        }
        return $result;
    }

    #[DataProvider('reconcileCases')]
    public function testReconcileMatchesTheNodeFixture(array $stored, array $incoming, array $options, array $expected): void
    {
        $result = Threads::reconcile($stored, $incoming, $options);

        self::assertSame($expected, $result);
    }

    public function testReconcileAcceptsJsonAndAnIntegerUserId(): void
    {
        $stored = json_encode([self::thread('t1')], JSON_THROW_ON_ERROR);

        $result = Threads::reconcile($stored, '[]', ['user' => ['id' => 7, 'name' => 'Bora']]);

        self::assertSame([self::thread('t1')], $result);
    }

    public function testReconcileStampsNewCommentsWithTheCurrentUtcTime(): void
    {
        $incoming = [self::thread('t1')];

        $result = Threads::reconcile([], $incoming, ['user' => ['id' => 'u9', 'name' => 'Can']]);

        self::assertSame(['id' => 'u9', 'name' => 'Can'], $result[0]['comments'][0]['author']);
        self::assertMatchesRegularExpression('/\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\z/', $result[0]['comments'][0]['created']);
    }

    public function testReconcileRefusesAMissingUser(): void
    {
        $this->expectException(\InvalidArgumentException::class);

        Threads::reconcile([], [], ['user' => ['id' => '', 'name' => 'Ada']]);
    }

    public function testReconcileRefusesBrokenIncomingJson(): void
    {
        $this->expectException(SanitizeException::class);

        Threads::reconcile([], '{"broken"', ['user' => ['id' => 'u1', 'name' => 'Ada']]);
    }

    public function testRefusesOversizedJson(): void
    {
        $this->expectException(SanitizeException::class);

        Threads::cleanJson(str_repeat(' ', 101) . '[]', 100);
    }

    public function testRejectsInvalidUtf8(): void
    {
        $thread = self::thread('t1');
        $thread['comments'][0]['body'] = "a\xC3";

        $clean = Threads::clean([$thread]);

        self::assertSame([], $clean);
    }

    public function testEscapesMarkupCharactersInJson(): void
    {
        $json = '[{"id":"t1","resolved":false,"comments":[{"id":"c1","author":{"id":"u1","name":"Ada & \'B\'"},"body":"</script><b>\\"x\\"</b>","created":"2026-11-23T10:00:00.000Z"}]}]';

        $clean = Threads::cleanJson($json);

        self::assertDoesNotMatchRegularExpression('/[<>&\']/', $clean);
        self::assertSame(json_decode($json, true), json_decode($clean, true));
    }
}
