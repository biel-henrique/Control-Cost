import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRecordingDuration,
  mapMicrophoneError,
  normalizeAudioMimeType,
  selectSupportedAudioMimeType,
} from './voice';

test('selectSupportedAudioMimeType chooses webm opus on Chrome/Android and mp4 on Safari/iOS', () => {
  const chromeMime = selectSupportedAudioMimeType((t) => t.startsWith('audio/webm'));
  assert.equal(chromeMime, 'audio/webm;codecs=opus');

  const safariMime = selectSupportedAudioMimeType((t) => t === 'audio/mp4');
  assert.equal(safariMime, 'audio/mp4');

  const fallbackMime = selectSupportedAudioMimeType(() => false);
  assert.equal(fallbackMime, '');
});

test('normalizeAudioMimeType strips codec parameters and maps aliases cleanly', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType(''), 'audio/webm');
});

test('formatRecordingDuration formats seconds as MM:SS safely', () => {
  assert.equal(formatRecordingDuration(0), '00:00');
  assert.equal(formatRecordingDuration(7), '00:07');
  assert.equal(formatRecordingDuration(65), '01:05');
  assert.equal(formatRecordingDuration(-5), '00:00');
});

test('mapMicrophoneError returns clear pt-BR messages for permission and hardware errors', () => {
  const denied = mapMicrophoneError({ name: 'NotAllowedError', message: 'Permission denied' });
  assert.match(denied, /Permissão de microfone negada/i);

  const notFound = mapMicrophoneError({ name: 'NotFoundError' });
  assert.match(notFound, /Nenhum microfone/i);

  const busy = mapMicrophoneError({ name: 'NotReadableError' });
  assert.match(busy, /sendo usado por outro aplicativo/i);

  const security = mapMicrophoneError({ name: 'SecurityError' });
  assert.match(security, /HTTPS/i);

  const unsupported = mapMicrophoneError({ name: 'NotSupportedError' });
  assert.match(unsupported, /não oferece suporte/i);
});
