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

    public function testCleansJsonAndTreatsBrokenJsonAsNoThreads(): void
    {
        $json = json_encode([self::thread('t1'), ['id' => 'bad id']], JSON_THROW_ON_ERROR);

        $clean = Threads::cleanJson($json);

        self::assertSame(json_encode([self::thread('t1')], JSON_THROW_ON_ERROR), $clean);
        self::assertSame('[]', Threads::cleanJson('{"broken"'));
        self::assertSame('[]', Threads::cleanJson('[{"id":"t1","comments":[{"body":"\ud800"}]}]'));
        self::assertSame('[]', Threads::cleanJson(str_repeat('[', 40) . str_repeat(']', 40)));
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
}
