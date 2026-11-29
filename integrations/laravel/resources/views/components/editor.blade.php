@props(['name', 'value' => '', 'label' => null, 'threadsName' => null, 'threads' => [], 'user' => null, 'suggest' => null, 'upload' => null])
@php($viveUpload = $upload === false ? null : app(\Viveeditor\Laravel\ViveEditor::class)->uploadAttributes())
@if ($threadsName !== null)
<input type="hidden" name="{{ $threadsName }}" id="vive-threads-{{ $threadsName }}" value="{{ app(\Viveeditor\Laravel\ViveEditor::class)->threadsJson($threads) }}">
@endif
<textarea name="{{ $name }}" data-editor @if ($label !== null) aria-label="{{ $label }}" @endif @if ($threadsName !== null) data-threads="vive-threads-{{ $threadsName }}" @endif @if (is_array($user) && isset($user['id'], $user['name'])) data-user-id="{{ $user['id'] }}" data-user-name="{{ $user['name'] }}" @endif @if ($suggest === true || $suggest === 'on') data-suggest="on" @elseif ($suggest === 'locked') data-suggest="locked" @endif @if ($viveUpload !== null) data-upload-url="{{ $viveUpload['url'] }}" data-upload-token="{{ $viveUpload['token'] }}" data-upload-types="{{ $viveUpload['types'] }}" @endif {{ $attributes }}>{{ $value }}</textarea>
