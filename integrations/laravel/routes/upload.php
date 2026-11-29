<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Route;
use Viveeditor\Laravel\Http\UploadController;
use Viveeditor\Laravel\Uploads\UploadConfig;

$viveUpload = app(UploadConfig::class);

Route::post($viveUpload->uri, UploadController::class)
    ->middleware([...$viveUpload->middleware, 'throttle:' . UploadConfig::LIMITER])
    ->name(UploadConfig::ROUTE);
