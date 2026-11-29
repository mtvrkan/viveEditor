<?php

declare(strict_types=1);

namespace Viveeditor\Laravel\Http;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Throwable;
use Viveeditor\Laravel\Uploads\ImageStore;
use Viveeditor\Laravel\Uploads\UploadConfig;
use Viveeditor\Laravel\Uploads\UploadRejected;

final class UploadController
{
    public function __invoke(Request $request): JsonResponse
    {
        if (!UploadConfig::enabled(config('viveeditor.upload', []))) {
            return $this->answer(['message' => __('viveeditor::validation.upload.disabled')], 404);
        }
        $config = app(UploadConfig::class);
        $user = $request->user();
        if ($user === null) {
            return $this->answer(['message' => __('viveeditor::validation.upload.unauthenticated')], 401);
        }
        if ($config->ability !== null && Gate::forUser($user)->denies($config->ability)) {
            return $this->answer(['message' => __('viveeditor::validation.upload.forbidden')], 403);
        }
        $site = $request->headers->get('Sec-Fetch-Site');
        if ($site !== null && $site !== 'same-origin') {
            return $this->answer(['message' => __('viveeditor::validation.upload.forbidden')], 403);
        }
        $sent = $request->file('file');
        if ($sent instanceof UploadedFile && in_array($sent->getError(), [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) {
            return $this->refuse(UploadRejected::SIZE);
        }
        $validator = Validator::make($request->allFiles(), [
            'file' => [
                'required',
                'file',
                'max:' . $config->maxKb,
                'mimetypes:' . implode(',', $config->mimeTypes()),
                'extensions:' . implode(',', $config->extensions()),
            ],
        ]);
        if ($validator->fails()) {
            $failed = $validator->failed()['file'] ?? [];
            return $this->refuse(isset($failed['Max']) ? UploadRejected::SIZE : UploadRejected::TYPE);
        }
        $file = $request->file('file');
        if (!$file instanceof UploadedFile) {
            return $this->refuse(UploadRejected::TYPE);
        }
        try {
            $image = (new ImageStore($config))->store($file);
        } catch (UploadRejected $rejected) {
            return $this->refuse($rejected->reason);
        } catch (Throwable $error) {
            report($error);
            return $this->answer(['message' => __('viveeditor::validation.upload.failed')], 500);
        }
        return $this->answer($image->toArray(), 201);
    }

    private function refuse(string $code): JsonResponse
    {
        return $this->answer(['message' => __('viveeditor::validation.upload.' . $code), 'code' => $code], 422);
    }

    private function answer(array $body, int $status): JsonResponse
    {
        return new JsonResponse($body, $status, [
            'Cache-Control' => 'no-store',
            'X-Content-Type-Options' => 'nosniff',
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}
