<?php

declare(strict_types=1);

namespace Viveeditor\Laravel;

use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Vite;
use Viveeditor\Laravel\Assets\AssetUrl;
use Viveeditor\Laravel\Assets\Integrity;
use Viveeditor\Laravel\Uploads\UploadConfig;
use Viveeditor\Sanitizer\SanitizeException;
use Viveeditor\Sanitizer\Sanitizer;
use Viveeditor\Sanitizer\Suggestions;
use Viveeditor\Sanitizer\Threads;

final class ViveEditor
{
    public const STORAGE_OPTIONS = ['comments' => 'keep', 'suggestions' => 'keep'];

    public function __construct(private readonly array $config, private readonly ?string $manifest = null)
    {
    }

    public function sanitize(?string $html, array $options = []): string
    {
        return Sanitizer::sanitize($html ?? '', [...($this->config['sanitize'] ?? []), ...$options]);
    }

    public function reconcileSuggestions(?string $stored, ?string $incoming, array $user, array $options = []): string
    {
        return Suggestions::reconcile($stored, $incoming, [
            'user' => $user,
            'sanitize' => [...($this->config['sanitize'] ?? []), ...$options],
        ]);
    }

    public function threadsJson(mixed $threads): string
    {
        if (!is_string($threads)) {
            return Threads::toJson(Threads::clean($threads));
        }
        try {
            return Threads::cleanJson($threads);
        } catch (SanitizeException $exception) {
            report($exception);
            return '[]';
        }
    }

    public function scripts(): string
    {
        $path = trim((string) ($this->config['asset_path'] ?? 'vendor/viveeditor'), '/');
        $nonce = Vite::cspNonce();
        $nonceAttribute = $nonce === null ? '' : ' nonce="' . e($nonce) . '"';
        $assetUrl = $this->config['asset_url'] ?? null;
        if (is_string($assetUrl) && $assetUrl !== '') {
            return $this->cdnScripts($assetUrl, $nonceAttribute);
        }
        return '<link rel="stylesheet" href="' . e(asset($path . '/viveeditor.css')) . '"' . $nonceAttribute . '>'
            . '<script src="' . e(asset($path . '/viveeditor.classic.iife.js')) . '" defer' . $nonceAttribute . '></script>';
    }

    public function uploadAttributes(): ?array
    {
        if (!Route::has(UploadConfig::ROUTE)) {
            return null;
        }
        return [
            'url' => route(UploadConfig::ROUTE),
            'token' => csrf_token(),
            'types' => implode(',', app(UploadConfig::class)->mimeTypes()),
        ];
    }

    private function cdnScripts(string $assetUrl, string $nonceAttribute): string
    {
        $integrity = Integrity::load($this->manifest ?? dirname(__DIR__) . '/resources/dist/integrity.json');
        $base = AssetUrl::base($assetUrl, $integrity->version);
        $attributes = fn (string $name): string => ' integrity="' . e($integrity->of($name)) . '" crossorigin="anonymous" referrerpolicy="no-referrer"' . $nonceAttribute;
        return '<link rel="stylesheet" href="' . e($base . '/viveeditor.css') . '"' . $attributes('viveeditor.css') . '>'
            . '<script src="' . e($base . '/viveeditor.classic.iife.js') . '" defer' . $attributes('viveeditor.classic.iife.js') . '></script>';
    }
}
