<?php

declare(strict_types=1);

namespace Viveeditor\Laravel;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Blade;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\ServiceProvider;
use Viveeditor\Laravel\Rules\ViveHtml;
use Viveeditor\Laravel\Uploads\UploadConfig;

final class ViveEditorServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__ . '/../config/viveeditor.php', 'viveeditor');
        $this->app->singleton(ViveEditor::class, fn ($app) => new ViveEditor($app['config']->get('viveeditor', [])));
        $this->app->singleton(UploadConfig::class, fn ($app) => UploadConfig::fromArray($app['config']->get('viveeditor.upload', [])));
    }

    public function boot(): void
    {
        $this->loadViewsFrom(__DIR__ . '/../resources/views', 'viveeditor');
        $this->loadTranslationsFrom(__DIR__ . '/../lang', 'viveeditor');
        Blade::directive('viveeditorScripts', fn (): string => '<?php echo app(\\' . ViveEditor::class . '::class)->scripts(); ?>');
        Blade::directive(
            'viveHtml',
            fn (string $expression): string => '<?php echo app(\\' . ViveEditor::class . '::class)->sanitize(' . $expression . '); ?>',
        );
        Validator::extend(ViveHtml::NAME, function (string $attribute, mixed $value, array $parameters, $validator): bool {
            $failure = ViveHtml::fromParameters($parameters)->failure($value);
            if ($failure === null) {
                return true;
            }
            $validator->setCustomMessages([
                $attribute . '.' . ViveHtml::NAME => __('viveeditor::validation.vive_html.' . $failure[0], $failure[1]),
            ]);
            return false;
        });

        RateLimiter::for(UploadConfig::LIMITER, function (Request $request): array {
            if (!UploadConfig::enabled(config('viveeditor.upload', []))) {
                return [Limit::none()];
            }
            $config = $this->app->make(UploadConfig::class);
            $key = $request->user()?->getAuthIdentifier();
            $key = $key === null ? 'ip:' . $request->ip() : 'user:' . $key;
            return [
                Limit::perMinute($config->perMinute)->by('minute:' . $key),
                Limit::perDay($config->perDay)->by('day:' . $key),
            ];
        });

        if (UploadConfig::enabled($this->app['config']->get('viveeditor.upload', []))) {
            $this->app->make(UploadConfig::class);
            if (!$this->app->routesAreCached()) {
                $this->loadRoutesFrom(__DIR__ . '/../routes/upload.php');
            }
        }

        if ($this->app->runningInConsole()) {
            $this->publishes([__DIR__ . '/../config/viveeditor.php' => config_path('viveeditor.php')], 'viveeditor-config');
            $this->publishes([__DIR__ . '/../resources/dist' => public_path('vendor/viveeditor')], ['viveeditor-assets', 'laravel-assets']);
        }
    }
}
