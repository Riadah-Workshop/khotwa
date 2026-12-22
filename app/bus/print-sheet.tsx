'use client';
// The printed things: a card for each child (the QR holds only a signed code, never a name) and the sticker that is fixed behind each bus. The page prints only this
// sheet (app/bus/bus.css hides the rest). Printing is the browser's own: the school prints on paper or to a PDF.
import {useEffect, useState} from 'react';
import QRCode from 'qrcode';
import {Printer} from 'lucide-react';
import {Notice} from '../ui/kx';
import type {Language} from '../../lib/bus-client';

export type PrintItem = {key: string; title: string; subtitle: string; code: string};

export default function PrintSheet({items, kind, school, language}: {items: PrintItem[]; kind: 'cards' | 'stickers'; school: string; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [images, setImages] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all(items.map((item) => QRCode.toDataURL(item.code, {width: 520, margin: 2, errorCorrectionLevel: 'Q'}).then((src) => [item.key, src] as const)))
      .then((entries) => { if (live) { setImages(Object.fromEntries(entries)); setFailed(false); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [items]);

  return <div className="bus-print-area">
    <div className="kx-btn-row no-print">
      <button type="button" className="kx-btn is-solid" disabled={failed || Object.keys(images).length < items.length} onClick={() => window.print()}><Printer size={18}/><span className="kx-btn-text">{t(`طباعة (${items.length})`, `Print (${items.length})`)}</span></button>
    </div>
    {failed && <Notice tone="red" role="alert">{t('تعذر تجهيز رموز QR.', 'The QR codes could not be made.')}</Notice>}
    {kind === 'cards'
      ? <div className="bus-sheet">{items.map((item) => <div key={item.key} className="bus-qr-card">
        <small>{school}</small>
        {images[item.key] ? <img src={images[item.key]} alt={t(`رمز بطاقة ${item.title}`, `Card code of ${item.title}`)}/> : <span aria-hidden="true" style={{inlineSize: 150, blockSize: 150}}/>}
        <strong>{item.title}</strong>
        <small>{item.subtitle}</small>
        <small>{t('بطاقة الحافلة المدرسية', 'School bus card')}</small>
      </div>)}</div>
      : <div className="bus-sheet">{items.map((item) => <div key={item.key} className="bus-sticker">
        <small>{school}</small>
        {images[item.key] ? <img src={images[item.key]} alt={t(`ملصق ${item.title}`, `Sticker of ${item.title}`)}/> : <span aria-hidden="true" style={{inlineSize: 260, blockSize: 260}}/>}
        <strong>{item.title}</strong>
        <small>{item.subtitle}</small>
        <small>{t('بعد التأكد أن الحافلة خالية من الطلاب: امسح هذا الملصق.', 'After checking that the bus is empty of children: scan this sticker.')}</small>
      </div>)}</div>}
  </div>;
}
