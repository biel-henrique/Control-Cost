/**
 * Cross-browser MediaRecorder audio helpers & Portuguese error mapping.
 * Pure functions decoupled from React components for deterministic unit testing.
 */

export const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/ogg;codecs=opus',
  'audio/aac',
] as const;

/**
 * Picks the best MediaRecorder audio MIME type supported by the current browser
 * (Chrome/Android prefer audio/webm; Safari/iOS prefer audio/mp4).
 */
export function selectSupportedAudioMimeType(
  isTypeSupported?: (mimeType: string) => boolean
): string {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function'
      ? (t: string) => MediaRecorder.isTypeSupported(t)
      : undefined);

  if (!checker) return '';

  for (const candidate of AUDIO_MIME_CANDIDATES) {
    try {
      if (checker(candidate)) {
        return candidate;
      }
    } catch {
      // Some Safari builds throw on unknown codec strings; continue probing
    }
  }
  return '';
}

/**
 * Normalizes a browser-reported MIME type (e.g. "audio/webm;codecs=opus")
 * into a clean IANA audio MIME type accepted by the Gemini API.
 */
export function normalizeAudioMimeType(rawMimeType: string | undefined | null): string {
  const cleaned = (rawMimeType || '').split(';')[0].trim().toLowerCase();
  if (!cleaned) return 'audio/webm';
  if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a' || cleaned === 'video/mp4') {
    return 'audio/mp4';
  }
  if (cleaned === 'video/webm') {
    return 'audio/webm';
  }
  if (cleaned.startsWith('audio/')) {
    return cleaned;
  }
  return 'audio/webm';
}

/**
 * Formats elapsed recording seconds as MM:SS.
 */
export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Translates browser getUserMedia / MediaRecorder errors into clear pt-BR guidance.
 */
export function mapMicrophoneError(error: unknown): string {
  const err = error as { name?: string; message?: string } | null | undefined;
  const name = err?.name || '';
  const msg = (err?.message || '').toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    msg.includes('permission denied') ||
    msg.includes('not allowed')
  ) {
    return 'Permissão de microfone negada. Clique no ícone de cadeado ou permissões na barra de endereço do navegador, libere o acesso ao microfone e tente novamente.';
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    msg.includes('requested device not found')
  ) {
    return 'Nenhum microfone foi encontrado neste dispositivo. Verifique se há um microfone conectado e tente novamente.';
  }

  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError'
  ) {
    return 'Não foi possível acessar o microfone porque ele está sendo usado por outro aplicativo ou aba. Feche outros apps de áudio e tente novamente.';
  }

  if (name === 'SecurityError') {
    return 'O acesso ao microfone exige uma conexão segura (HTTPS) e permissão habilitada no navegador.';
  }

  if (name === 'NotSupportedError' || msg.includes('mediarecorder')) {
    return 'Seu navegador não oferece suporte à gravação de áudio. Atualize o navegador ou digite seu lançamento no campo de texto.';
  }

  return 'Não foi possível iniciar a gravação de voz. Verifique as permissões de microfone do dispositivo e tente novamente.';
}

/**
 * Converts a recorded audio Blob into a raw Base64 string (without data URL prefix).
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler o áudio gravado.'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Formato de áudio inválido ao converter para Base64.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(blob);
  });
}
