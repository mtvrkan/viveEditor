<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Tests;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Blade;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\ServiceProvider;
use Orchestra\Testbench\Attributes\DefineEnvironment;
use Viveeditor\Laravel\Casts\ViveHtml;
use Viveeditor\Laravel\Casts\ViveThreads;
use Viveeditor\Laravel\Facades\ViveEditor;
use Viveeditor\Laravel\ViveEditorServiceProvider;
use Viveeditor\Sanitizer\SanitizeException;
use Viveeditor\Sanitizer\Threads;

final class Article extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['body' => ViveHtml::class, 'threads' => ViveThreads::class];
    }
}

final class ViveEditorTest extends TestCase
{
    protected function enableUploads($app): void
    {
        $app['config']->set('viveeditor.upload.enabled', true);
        $app['config']->set('viveeditor.upload.types', ['png', 'webp']);
    }

    public function testEditorComponentRendersAnEscapedTextarea(): void
    {
        $html = Blade::render(
            '<x-viveeditor::editor name="body" :value="$value" label="Makale" required id="body" />',
            ['value' => '</textarea><script>alert(1)</script>'],
        );

        $this->assertStringContainsString('name="body"', $html);
        $this->assertStringContainsString('data-editor', $html);
        $this->assertStringContainsString('aria-label="Makale"', $html);
        $this->assertStringContainsString('required="required"', $html);
        $this->assertStringContainsString('&lt;/textarea&gt;&lt;script&gt;', $html);
        $this->assertStringNotContainsString('<script>', $html);
    }

    public function testEditorComponentKeepsEntitiesAsText(): void
    {
        $html = Blade::render('<x-viveeditor::editor name="body" :value="$value" />', ['value' => '<p>a &amp; b</p>']);

        $this->assertStringContainsString('&lt;p&gt;a &amp;amp; b&lt;/p&gt;</textarea>', $html);
    }

    public function testScriptsDirectivePointsAtThePublishedAssets(): void
    {
        $html = Blade::render('@viveeditorScripts');

        $this->assertStringContainsString('href="http://localhost/vendor/viveeditor/viveeditor.css"', $html);
        $this->assertStringContainsString('<script src="http://localhost/vendor/viveeditor/viveeditor.classic.iife.js" defer></script>', $html);
    }

    public function testScriptsDirectiveCopiesTheCspNonce(): void
    {
        Vite::useCspNonce('n0nce"x');

        $html = Blade::render('@viveeditorScripts');

        $this->assertSame(2, substr_count($html, 'nonce="n0nce&quot;x"'));
    }

    public function testViveHtmlDirectiveCleansOnOutput(): void
    {
        $html = Blade::render('<div>@viveHtml($body)</div>', ['body' => '<p onclick="x()">Merhaba</p><script>alert(1)</script>']);

        $this->assertSame('<div><p>Merhaba</p></div>', $html);
    }

    public function testViveHtmlDirectiveTreatsNullAsEmpty(): void
    {
        $html = Blade::render('<div>@viveHtml($body)</div>', ['body' => null]);

        $this->assertSame('<div></div>', $html);
    }

    public function testCastCleansOnSave(): void
    {
        $article = new Article();

        $article->body = '<p>Metin <a href="javascript:alert(1)">bağlantı</a></p><img src="x" onerror="alert(1)">';

        $this->assertSame('<p>Metin <a rel="noopener noreferrer nofollow">bağlantı</a></p>', $article->getAttributes()['body']);
        $this->assertSame($article->getAttributes()['body'], $article->body);
    }

    public function testCastCleansOnReadForRowsSavedWithoutIt(): void
    {
        $article = (new Article())->setRawAttributes(['body' => '<p onclick="alert(1)">Eski</p><script>alert(1)</script>']);

        $body = $article->body;

        $this->assertSame('<p>Eski</p>', $body);
    }

    public function testCastReadsHtmlItCannotCleanAsEmpty(): void
    {
        $article = (new Article())->setRawAttributes(['body' => '<p' . str_repeat(' a=1', 65) . '>x</p>']);

        $body = $article->body;

        $this->assertSame('', $body);
    }

    public function testCastKeepsCommentAnchorsForEditingButTheDirectiveStripsThem(): void
    {
        $article = new Article();

        $article->body = '<p><span data-vive-comment="c1">not</span></p>';

        $this->assertSame('<p><span data-vive-comment="c1">not</span></p>', $article->body);
        $this->assertSame('<div><p><span>not</span></p></div>', Blade::render('<div>@viveHtml($body)</div>', ['body' => $article->body]));
    }

    public function testCastKeepsPendingSuggestionsButTheDirectivePublishesOnlyApprovedText(): void
    {
        $article = new Article();
        $change = 'data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z"';
        $html = '<p data-vive-break="insert" data-vive-change="c3" ' . $change . '>a<ins data-vive-change="c1" ' . $change . '>yeni</ins><del data-vive-change="c2" ' . $change . '>eski</del></p>';

        $article->body = $html;

        $this->assertSame($html, $article->body);
        $this->assertSame('<div><p>aeski</p></div>', Blade::render('<div>@viveHtml($body)</div>', ['body' => $article->body]));
    }

    public function testThreadsCastStoresOnlyValidThreads(): void
    {
        $article = new Article();
        $thread = [
            'id' => 't1',
            'resolved' => false,
            'comments' => [['id' => 'c1', 'author' => ['id' => 'u1', 'name' => 'Ada'], 'body' => 'Metin', 'created' => '2026-11-23T10:00:00.000Z']],
        ];

        $article->threads = [$thread, ['id' => 'bad id'], 'x'];

        $this->assertSame([$thread], $article->threads);
        $this->assertSame([], (new Article())->setRawAttributes(['threads' => '{broken'])->threads);
        $this->assertSame([], (new Article())->setRawAttributes(['threads' => null])->threads);
    }

    public function testThreadsCastRefusesToSaveBrokenJson(): void
    {
        $article = new Article();

        $this->expectException(SanitizeException::class);

        $article->threads = '{broken';
    }

    public function testReconcileKeepsOtherPeoplesStoredComments(): void
    {
        $stored = [[
            'id' => 't1',
            'resolved' => false,
            'comments' => [['id' => 'c1', 'author' => ['id' => 'u1', 'name' => 'Ada'], 'body' => 'Metin', 'created' => '2026-11-23T10:00:00.000Z']],
        ]];
        $article = (new Article())->setRawAttributes(['threads' => json_encode($stored, JSON_THROW_ON_ERROR)]);

        $article->threads = Threads::reconcile($article->threads, '[]', ['user' => ['id' => 7, 'name' => 'Bora']]);

        $this->assertSame($stored, $article->threads);
    }

    public function testEditorComponentAddsAThreadsFieldAndTheCurrentUser(): void
    {
        $thread = [
            'id' => 't1',
            'resolved' => false,
            'comments' => [['id' => 'c1', 'author' => ['id' => 'u1', 'name' => 'Ada "A"'], 'body' => '</script>', 'created' => '2026-11-23T10:00:00.000Z']],
        ];

        $html = Blade::render(
            '<x-viveeditor::editor name="body" threads-name="threads" :threads="$threads" :user="$user" />',
            ['threads' => [$thread, ['id' => 'bad id']], 'user' => ['id' => 7, 'name' => 'Bora <b>']],
        );

        $this->assertStringContainsString('<input type="hidden" name="threads" id="vive-threads-threads" value="', $html);
        $this->assertStringContainsString('data-threads="vive-threads-threads"', $html);
        $this->assertStringContainsString('data-user-id="7" data-user-name="Bora &lt;b&gt;"', $html);
        $this->assertStringNotContainsString('</script>', $html);
        $this->assertStringNotContainsString('bad id', $html);
        preg_match('/value="([^"]*)"/', $html, $match);
        $this->assertSame([$thread], json_decode(html_entity_decode($match[1]), true));
    }

    public function testEditorComponentLeavesTheThreadsFieldOutByDefault(): void
    {
        $html = Blade::render('<x-viveeditor::editor name="body" :user="$user" />', ['user' => ['id' => 1]]);

        $this->assertStringNotContainsString('data-threads', $html);
        $this->assertStringNotContainsString('data-user-id', $html);
        $this->assertStringNotContainsString('type="hidden"', $html);
    }

    public function testEditorComponentStartsSuggestionMode(): void
    {
        $user = ['id' => 7, 'name' => 'Bora'];

        $locked = Blade::render('<x-viveeditor::editor name="body" :user="$user" suggest="locked" />', ['user' => $user]);
        $on = Blade::render('<x-viveeditor::editor name="body" :user="$user" :suggest="true" />', ['user' => $user]);

        $this->assertStringContainsString('data-suggest="locked"', $locked);
        $this->assertStringContainsString('data-suggest="on"', $on);
    }

    public function testEditorComponentLeavesSuggestionModeOffByDefault(): void
    {
        $html = Blade::render('<x-viveeditor::editor name="body" :user="$user" />', ['user' => ['id' => 7, 'name' => 'Bora']]);

        $this->assertStringNotContainsString('data-suggest', $html);
    }

    public function testCastKeepsNull(): void
    {
        $article = new Article();

        $article->body = null;

        $this->assertNull($article->getAttributes()['body']);
    }

    public function testFacadeUsesConfiguredOptionsAndPerCallOverrides(): void
    {
        $embed = '<div class="vive-embed" data-embed="youtube" data-id="dQw4w9WgXcQ"></div>';

        config()->set('viveeditor.sanitize.embeds', true);

        $with = ViveEditor::sanitize($embed);
        $without = ViveEditor::sanitize($embed, ['embeds' => false]);

        $this->assertSame('', $without);
        $this->assertStringContainsString('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"', $with);
    }

    public function testFacadeReconcilesSuggestionsWithTheSignedInUser(): void
    {
        $stored = '<p>a<ins data-vive-change="c1" data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z">b</ins></p>';
        $incoming = '<p>a<ins data-vive-change="c1" data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z">b</ins></p>'
            . '<p><ins data-vive-change="c2" data-author="u1" data-name="Ada" data-time="2026-11-26T10:00:00.000Z">c</ins></p>';

        $result = ViveEditor::reconcileSuggestions($stored, $incoming, ['id' => 9, 'name' => 'Can']);

        $this->assertStringContainsString('data-vive-change="c1" data-author="u1" data-name="Ada"', $result);
        $this->assertStringContainsString('data-vive-change="c2" data-author="9" data-name="Can"', $result);
    }

    public function testFacadeThrowsWhenTheHtmlIsTooLarge(): void
    {
        $this->expectException(SanitizeException::class);

        ViveEditor::sanitize(str_repeat('a', 100), ['maxBytes' => 10]);
    }

    public function testConfigAndAssetsArePublishable(): void
    {
        $config = ServiceProvider::pathsToPublish(ViveEditorServiceProvider::class, 'viveeditor-config');

        $assets = ServiceProvider::pathsToPublish(ViveEditorServiceProvider::class, 'viveeditor-assets');

        $this->assertSame([config_path('viveeditor.php')], array_values($config));
        $this->assertFileExists(array_key_first($config));
        $this->assertSame([public_path('vendor/viveeditor')], array_values($assets));
    }

    #[DefineEnvironment('enableUploads')]
    public function testEditorComponentAddsTheUploadAddressWhenUploadsAreOn(): void
    {
        $html = Blade::render('<x-viveeditor::editor name="body" />');

        $this->assertStringContainsString('data-upload-url="http://localhost/viveeditor/upload"', $html);
        $this->assertStringContainsString('data-upload-token="' . csrf_token() . '"', $html);
        $this->assertStringContainsString('data-upload-types="image/png,image/webp"', $html);
    }

    #[DefineEnvironment('enableUploads')]
    public function testEditorComponentLeavesUploadsOutWhenAskedTo(): void
    {
        $html = Blade::render('<x-viveeditor::editor name="body" :upload="false" />');

        $this->assertStringNotContainsString('data-upload', $html);
    }

    public function testEditorComponentLeavesUploadsOutWhenTheyAreOff(): void
    {
        $html = Blade::render('<x-viveeditor::editor name="body" :upload="true" />');

        $this->assertStringNotContainsString('data-upload', $html);
    }
}
