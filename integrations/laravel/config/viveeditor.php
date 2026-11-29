<?php

return [

    'asset_path' => env('VIVEEDITOR_ASSET_PATH', 'vendor/viveeditor'),

    'asset_url' => env('VIVEEDITOR_ASSET_URL'),

    'sanitize' => [
        'embeds' => false,
        'allowBase64' => false,
        'allowRelativeImages' => false,
        'fontFamilies' => null,
    ],

    'upload' => [
        'enabled' => env('VIVEEDITOR_UPLOAD', false),
        'uri' => 'viveeditor/upload',
        'middleware' => ['web', 'auth'],
        'ability' => null,
        'disk' => env('VIVEEDITOR_UPLOAD_DISK', 'public'),
        'path' => 'viveeditor',
        'types' => ['png', 'jpeg', 'gif', 'webp'],
        'max_kb' => 5120,
        'max_width' => 6000,
        'max_height' => 6000,
        'max_pixels' => 12_600_000,
        'jpeg_quality' => 85,
        'per_minute' => 20,
        'per_day' => 200,
    ],

    'validation' => [
        'max_bytes' => null,
    ],

];
