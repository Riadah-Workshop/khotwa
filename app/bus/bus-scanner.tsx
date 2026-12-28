'use client';
// Reads a code from the phone's camera (a child's bus card or school barcode, or the sticker behind the bus), or from a scanner that types it (Bluetooth or USB),
// or from a box the person types in. Two ways to read, chosen on the phone and remembered there: «camera» and «external reader».
// The camera stays on between reads; while `paused` is true a code that is read is ignored, so the screen can show its answer before the next read.
// It hands the text over as it was read: whether it is a child's card or a sticker is for the server to say (the codes are signed there).
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {Bluetooth, Camera, QrCode, Square} from 'lucide-react';
import type {Language} from '../../lib/bus-client';

type Controls = {stop: () => void};
type Way = 'camera' | 'external';
const WAY_KEY = 'khotwa:bus-reader';

export default function BusScanner({language, onCode, paused, label, hint}: {language: Language; onCode: (code: string) => void; paused: boolean; label?: string; hint?: string}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [text, setText] = useState('');
  const [way, setWay] = useState<Way>('camera');
  const box = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  const [cameraError, setCameraError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<Controls | null>(null);
  const wanted = useRef(false);
  const recent = useRef({code: '', time: 0});
  const pausedRef = useRef(paused);
  const emit = useRef(onCode);
  useEffect(() => { pausedRef.current = paused; emit.current = onCode; });
  useEffect(() => {
    // The way chosen last time on this phone is read after the first paint; the state is set from a callback, not inside the effect body.
    let live = true;
    void Promise.resolve().then(() => {
      try { if (live && localStorage.getItem(WAY_KEY) === 'external') setWay('external'); } catch { /* storage blocked: the camera */ }
    });
    return () => { live = false; };
  }, []);
  // A reader that types needs the box to have the focus all the time: after each read, and again when the screen lets the next one in.
  useEffect(() => { if (way === 'external' && !paused) box.current?.focus(); }, [way, paused, text]);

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
      // QR (the bus card, the sticker) and the linear barcodes (the child's school barcode, Code 128) are all read by the same camera.
      const {BrowserMultiFormatReader} = await import('@zxing/browser');
      if (!wanted.current) return;
      const reader = new BrowserMultiFormatReader(undefined, {delayBetweenScanAttempts: 150});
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

  function choose(next: Way) {
    if (next === way) return;
    if (next === 'external') stopCamera();
    setWay(next);
    try { localStorage.setItem(WAY_KEY, next); } catch { /* the choice lasts until reload */ }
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
    <div className="bus-seg" role="group" aria-label={t('طريقة القراءة', 'How to read')}>
      <button type="button" className="kx-btn" aria-pressed={way === 'camera'} onClick={() => choose('camera')}><Camera size={16} aria-hidden="true"/><span className="kx-btn-text">{t('كاميرا الجوال', 'Phone camera')}</span></button>
      <button type="button" className="kx-btn" aria-pressed={way === 'external'} onClick={() => choose('external')}><Bluetooth size={16} aria-hidden="true"/><span className="kx-btn-text">{t('قارئ خارجي (بلوتوث/USB)', 'External reader (Bluetooth/USB)')}</span></button>
    </div>
    <div className="bus-scanner-row">
      {way === 'camera' && (camera === 'off'
        ? <button type="button" className="kx-btn is-solid" onClick={() => { void startCamera(); }}><Camera size={18} aria-hidden="true"/><span className="kx-btn-text">{t('تشغيل الكاميرا', 'Turn the camera on')}</span></button>
        : <button type="button" className="kx-btn" onClick={stopCamera}><Square size={16} aria-hidden="true"/><span className="kx-btn-text">{camera === 'starting' ? t('جارٍ تشغيل الكاميرا…', 'Starting the camera…') : t('إيقاف الكاميرا', 'Turn the camera off')}</span></button>)}
      <form className="bus-scanner-box" onSubmit={submit}>
        <label className="kx-field">
          <span>{way === 'external' ? t('وجّه القارئ إلى البطاقة (يُرسل الرمز عند ضغط Enter)', 'Point the reader at the card (the code is sent on Enter)') : label || t('أو اكتب الرمز (أو استخدم قارئًا)', 'Or type the code (or use a scanner)')}</span>
          <input ref={box} className="kx-input" dir="ltr" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" inputMode={way === 'external' ? 'none' : undefined} value={text} disabled={paused} onChange={(event) => setText(event.target.value)} placeholder="KB1.… / 0000000000000000"/>
        </label>
        <button className="kx-btn" disabled={paused || !text.trim()}><QrCode size={18} aria-hidden="true"/><span className="kx-btn-text">{t('إرسال', 'Send')}</span></button>
      </form>
    </div>
    <video ref={video} className="bus-video" playsInline muted hidden={camera === 'off'} aria-label={t('معاينة الكاميرا', 'Camera preview')}/>
    {hint && camera !== 'off' && way === 'camera' && <p className="bus-meta">{hint}</p>}
    {way === 'external' && <p className="bus-meta">{t('اقرن القارئ بالجوال (بلوتوث) أو وصّله، واضبطه على إرسال Enter بعد الرمز. يبقى المؤشر في الخانة بين كل قراءة وأخرى، ولا تظهر لوحة المفاتيح.', 'Pair the reader with the phone (Bluetooth) or plug it in, and set it to send Enter after the code. The cursor stays in the box between reads and the on-screen keyboard stays away.')}</p>}
    {cameraError && <p role="alert" className="bus-problem">{cameraError}</p>}
  </div>;
}
