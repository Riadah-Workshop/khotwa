'use client';
// Reads a QR from the phone's camera (a child's card, or the sticker behind the bus), or from a scanner that types it, or from a box the person types in.
// The camera stays on between reads; while `paused` is true a code that is read is ignored, so the screen can show its answer before the next read.
// It hands the text over as it was read: whether it is a child's card or a sticker is for the server to say (the codes are signed there).
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {Camera, QrCode, Square} from 'lucide-react';
import type {Language} from '../../lib/bus-client';

type Controls = {stop: () => void};

export default function BusScanner({language, onCode, paused, label, hint}: {language: Language; onCode: (code: string) => void; paused: boolean; label?: string; hint?: string}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [text, setText] = useState('');
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  const [cameraError, setCameraError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<Controls | null>(null);
  const wanted = useRef(false);
  const recent = useRef({code: '', time: 0});
  const pausedRef = useRef(paused);
  const emit = useRef(onCode);
  useEffect(() => { pausedRef.current = paused; emit.current = onCode; });

  function stopCamera() {
    wanted.current = false;
    controls.current?.stop();
    controls.current = null;
    const stream = video.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((track) => track.stop());
    if (video.current) video.current.srcObject = null;
    setCamera('off');
  }
  useEffect(() => () => {
    wanted.current = false;
    controls.current?.stop();
    const stream = video.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((track) => track.stop());
  }, []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(t('هذا المتصفح لا يتيح الكاميرا. افتح الصفحة في متصفح يدعمها أو اكتب الرمز.', 'This browser cannot use the camera. Open the page in one that can, or type the code.'));
      return;
    }
    setCameraError('');
    setCamera('starting');
    wanted.current = true;
    try {
      const {BrowserQRCodeReader} = await import('@zxing/browser');
      if (!wanted.current) return;
      const reader = new BrowserQRCodeReader(undefined, {delayBetweenScanAttempts: 150});
      const started = await reader.decodeFromConstraints(
        {audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}}},
        video.current || undefined,
        (result) => {
          if (!result || !wanted.current || pausedRef.current) return;
          const code = result.getText().trim();
          if (!code) return;
          // The camera reads the same card many times a second while it is held up: the first read counts, the rest are the same showing.
          if (recent.current.code === code && Date.now() - recent.current.time < 2500) return;
          recent.current = {code, time: Date.now()};
          emit.current(code);
        },
      );
      if (!wanted.current) started.stop();
      else {
        controls.current = started;
        setCamera('on');
      }
    } catch {
      stopCamera();
      setCameraError(t('تعذر تشغيل الكاميرا. اسمح للمتصفح باستخدامها ثم أعد المحاولة.', 'Could not start the camera. Allow the browser to use it, then try again.'));
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const code = text.trim();
    if (pausedRef.current || !code) return;
    setText('');
    recent.current = {code, time: Date.now()};
    emit.current(code);
  }

  return <div className="bus-scanner">
    <div className="bus-scanner-row">
      {camera === 'off'
        ? <button type="button" className="kx-btn is-solid" onClick={() => { void startCamera(); }}><Camera size={18} aria-hidden="true"/><span className="kx-btn-text">{t('تشغيل الكاميرا', 'Turn the camera on')}</span></button>
        : <button type="button" className="kx-btn" onClick={stopCamera}><Square size={16} aria-hidden="true"/><span className="kx-btn-text">{camera === 'starting' ? t('جارٍ تشغيل الكاميرا…', 'Starting the camera…') : t('إيقاف الكاميرا', 'Turn the camera off')}</span></button>}
      <form className="bus-scanner-box" onSubmit={submit}>
        <label className="kx-field">
          <span>{label || t('أو اكتب الرمز (أو استخدم قارئًا)', 'Or type the code (or use a scanner)')}</span>
          <input className="kx-input" dir="ltr" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" value={text} disabled={paused} onChange={(event) => setText(event.target.value)} placeholder="KB1.…"/>
        </label>
        <button className="kx-btn" disabled={paused || !text.trim()}><QrCode size={18} aria-hidden="true"/><span className="kx-btn-text">{t('إرسال', 'Send')}</span></button>
      </form>
    </div>
    <video ref={video} className="bus-video" playsInline muted hidden={camera === 'off'} aria-label={t('معاينة الكاميرا', 'Camera preview')}/>
    {hint && camera !== 'off' && <p className="bus-meta">{hint}</p>}
    {cameraError && <p role="alert" className="bus-problem">{cameraError}</p>}
  </div>;
}
