import { useRef, useState, type FormEvent } from 'react';
import { uploadData } from 'aws-amplify/storage';
import { client } from '../client';
import { BundleQrCode } from '../components/BundleQrCode';
import { HYDERABAD_AREAS, findAreaPreset } from '../lib/matching';
import type { BlanketRunDataState, ShelterNeed } from '../lib/useBlanketRunData';

type ItemType = 'BLANKET' | 'JACKET';

interface CoordinatorProps {
  data: BlanketRunDataState;
}

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionResultEventEvent) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
}

type SpeechRecognitionResultEventEvent = SpeechRecognitionResultEventLike;

async function fileToCompressedBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxWidth = 640;
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.78);
}

export default function Coordinator({ data }: CoordinatorProps) {
  const { points, bundles, shelters, needs, deliveries, refresh } = data;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needDrafts, setNeedDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Controlled bundle form state so Amazon Bedrock AI photo intake can pre-fill it
  const [bundleItemType, setBundleItemType] = useState<ItemType>('BLANKET');
  const [bundleSize, setBundleSize] = useState('');
  const [bundleQuantity, setBundleQuantity] = useState('');
  const [aiNote, setAiNote] = useState('');

  // Controlled shelter need form state so Amazon Transcribe voice intake can pre-fill it
  const [needItemType, setNeedItemType] = useState<ItemType>('BLANKET');
  const [needQuantity, setNeedQuantity] = useState('');
  const [voiceLang, setVoiceLang] = useState<'te-IN' | 'hi-IN' | 'en-IN'>('te-IN');
  const [voiceStatus, setVoiceStatus] = useState('');
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  async function save(action: () => Promise<{ errors?: { message: string }[] }>) {
    setError('');
    setNotice('');
    const result = await action();
    if (result.errors?.length) {
      setError(result.errors.map((e) => e.message).join(', '));
      return false;
    }
    await refresh();
    return true;
  }

  async function addPoint(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const area = String(f.get('area')).trim();
    const preset = findAreaPreset(area);
    const ok = await save(() =>
      client.models.CollectionPoint.create({
        name: String(f.get('name')).trim(),
        area,
        latitude: preset?.latitude,
        longitude: preset?.longitude,
      }),
    );
    if (ok) {
      form.reset();
      setNotice('Collection point added.');
    }
  }

  async function addBundle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const ok = await save(() =>
      client.models.Bundle.create({
        collectionPointId: String(f.get('collectionPointId')),
        itemType: bundleItemType,
        size: bundleSize.trim() || undefined,
        quantity: Number(bundleQuantity),
        status: 'AVAILABLE',
        version: 1,
      }),
    );
    if (ok) {
      setBundleSize('');
      setBundleQuantity('');
      setAiNote('');
      setNotice('Bundle added to live stock with QR code.');
    }
  }

  async function addShelter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const area = String(f.get('area')).trim();
    const preset = findAreaPreset(area);
    const ok = await save(() =>
      client.models.Shelter.create({
        name: String(f.get('name')).trim(),
        area,
        latitude: preset?.latitude,
        longitude: preset?.longitude,
      }),
    );
    if (ok) {
      form.reset();
      setNotice('Shelter added.');
    }
  }

  async function addNeed(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const ok = await save(() =>
      client.models.ShelterNeed.create({
        shelterId: String(f.get('shelterId')),
        itemType: needItemType,
        quantityNeeded: Number(needQuantity),
        quantityFulfilled: 0,
      }),
    );
    if (ok) {
      setNeedQuantity('');
      setVoiceStatus('');
      setNotice('Shelter need published.');
    }
  }

  async function handlePhotoEstimate(file: File | undefined) {
    if (!file) return;
    setError('');
    setAiNote('Analyzing donation pile photo with Amazon Bedrock…');
    try {
      const dataUrl = await fileToCompressedBase64(file);
      const res = await client.mutations.analyzeBundlePhoto({
        imageBase64: dataUrl,
        mimeType: 'image/jpeg',
      });
      if (res.errors?.length) {
        setError(res.errors.map((e) => e.message).join(', '));
        setAiNote('');
        return;
      }
      if (res.data) {
        setBundleItemType(res.data.itemType === 'JACKET' ? 'JACKET' : 'BLANKET');
        setBundleQuantity(String(res.data.estimatedQuantity));
        if (res.data.sizeSuggestion) setBundleSize(res.data.sizeSuggestion);
        setAiNote(
          `${res.data.usedBedrock ? 'Amazon Bedrock estimate:' : 'Fallback:'} ${res.data.confidenceNote}`,
        );
      }
    } catch (err) {
      setAiNote('');
      setError(err instanceof Error ? err.message : 'Photo analysis failed');
    }
  }

  async function handleAudioBlob(blob: Blob, ext: string) {
    setVoiceStatus('Uploading voice note to S3 & running Amazon Transcribe…');
    try {
      const key = `voice-requests/${Date.now()}.${ext}`;
      await uploadData({ path: key, data: blob, options: { contentType: blob.type || `audio/${ext}` } }).result;
      const res = await client.mutations.transcribeShelterVoice({
        s3Key: key,
        languageCode: voiceLang,
      });
      if (res.errors?.length) {
        setError(res.errors.map((e) => e.message).join(', '));
        setVoiceStatus('');
        return;
      }
      if (res.data) {
        if (res.data.itemType) {
          setNeedItemType(res.data.itemType === 'JACKET' ? 'JACKET' : 'BLANKET');
        }
        if (res.data.quantityNeeded) {
          setNeedQuantity(String(res.data.quantityNeeded));
        }
        setVoiceStatus(
          res.data.ok
            ? `Transcript: "${res.data.transcript}" — ${res.data.message}`
            : res.data.message,
        );
      }
    } catch (err) {
      setVoiceStatus('');
      setError(err instanceof Error ? err.message : 'Voice transcription failed');
    }
  }

  async function toggleVoiceRecord() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const ext = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('ogg') ? 'ogg' : 'webm';
        void handleAudioBlob(blob, ext);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setVoiceStatus('Listening… speak shelter request in Telugu, Hindi, or English, then click Stop.');
    } catch {
      setError('Microphone permission unavailable — you can upload an audio file or use live speech.');
    }
  }

  function handleLiveBrowserSpeech() {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Browser SpeechRecognition is unavailable here. Use Record Audio (Amazon Transcribe) instead.');
      return;
    }
    const rec = new Ctor();
    rec.lang = voiceLang;
    rec.interimResults = false;
    setVoiceStatus(`Listening (${voiceLang})…`);
    rec.onresult = async (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript ?? '';
      if (!spoken) return;
      const res = await client.mutations.transcribeShelterVoice({
        languageCode: voiceLang,
        transcriptText: spoken,
      });
      if (res.data) {
        if (res.data.itemType) {
          setNeedItemType(res.data.itemType === 'JACKET' ? 'JACKET' : 'BLANKET');
        }
        if (res.data.quantityNeeded) {
          setNeedQuantity(String(res.data.quantityNeeded));
        }
        setVoiceStatus(`Heard: "${spoken}" — ${res.data.message}`);
      }
    };
    rec.onerror = () => setVoiceStatus('Could not capture speech. Try again or upload audio.');
    rec.start();
  }

  async function updateNeedQuantity(need: ShelterNeed, nextNeeded: number) {
    const safeNeeded = Math.max(need.quantityFulfilled, Math.max(0, Math.round(nextNeeded)));
    setBusyId(need.id);
    const ok = await save(() =>
      client.models.ShelterNeed.update({
        id: need.id,
        quantityNeeded: safeNeeded,
      }),
    );

    if (ok && safeNeeded < need.quantityNeeded) {
      const affectedCount = deliveries.filter(
        (d) =>
          d.shelterId === need.shelterId &&
          (d.status === 'CLAIMED' || d.status === 'PICKED_UP'),
      ).length;

      // Broadcast WhatsApp-style Amazon SNS + live WebSocket mid-route alert
      await client.mutations
        .notifyMidRouteChange({
          shelterId: need.shelterId,
          shelterName: shelterName(need.shelterId),
          itemType: need.itemType,
          newQuantityNeeded: safeNeeded,
          affectedVolunteerCount: affectedCount,
        })
        .catch(() => undefined);
    }

    setBusyId(null);
    if (ok) {
      setNeedDrafts((prev) => {
        const copy = { ...prev };
        delete copy[need.id];
        return copy;
      });
      setNotice(
        `Updated ${shelterName(need.shelterId)} (${need.itemType.toLowerCase()}) need to ${safeNeeded}. Live & SNS subscribers notified.`,
      );
    }
  }

  async function sweepExpired() {
    setError('');
    setNotice('');
    setBusyId('sweep');
    try {
      const res = await client.mutations.releaseExpiredClaims();
      if (res.errors?.length) {
        setError(res.errors.map((e) => e.message).join(', '));
      } else if (res.data) {
        setNotice(res.data.message);
        await refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function resetDemoData() {
    setError('');
    setNotice('');
    setBusyId('reset-demo');
    try {
      const res = await client.mutations.bootstrapDemo({ reset: true });
      if (res.errors?.length) {
        setError(res.errors.map((e) => e.message).join(', '));
      } else if (res.data) {
        setNotice(res.data.message);
        await refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  const pointName = (id: string) => points.find((p) => p.id === id)?.name ?? 'Unknown point';
  const shelterName = (id: string) => shelters.find((s) => s.id === id)?.name ?? 'Unknown shelter';

  return (
    <>
      <datalist id="hyderabad-areas">
        {HYDERABAD_AREAS.map((a) => (
          <option key={a.area} value={a.area} />
        ))}
      </datalist>

      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner success">{notice}</div>}

      <div className="card">
        <div className="card-head">
          <div>
            <h2>Coordinator Console</h2>
            <p className="muted" style={{ margin: '2px 0 0' }}>
              Lowering a shelter need alerts mid-route volunteers live in-app and via Amazon SNS (SMS/Email).
            </p>
          </div>
          <div className="inline-actions">
            <button
              type="button"
              className="ghost sm"
              onClick={() => void resetDemoData()}
              disabled={busyId === 'reset-demo'}
            >
              {busyId === 'reset-demo' ? 'Resetting…' : 'Reset Hyderabad Sample Data'}
            </button>
            <button
              type="button"
              className="ghost sm"
              onClick={sweepExpired}
              disabled={busyId === 'sweep'}
            >
              {busyId === 'sweep' ? 'Sweeping…' : 'Sweep expired claims (30m)'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid">
        <section className="card">
          <h2>Collection points</h2>
          <form onSubmit={addPoint}>
            <input name="name" placeholder="Name, e.g. Ameerpet Community Hall" required />
            <input
              name="area"
              list="hyderabad-areas"
              placeholder="Area, e.g. Ameerpet"
              required
            />
            <button type="submit">Add collection point</button>
          </form>
          <ul className="list">
            {points.map((p) => (
              <li key={p.id}>
                <strong>{p.name}</strong>
                <span className="muted">{p.area}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Bundles (AI Photo Intake + QR)</h2>
          <div className="ai-panel">
            <strong style={{ fontSize: '0.88rem' }}>
              Photo intake with Amazon Bedrock
            </strong>
            <input
              type="file"
              accept="image/*"
              aria-label="Upload donation pile photo for AI count"
              onChange={(e) => void handlePhotoEstimate(e.target.files?.[0])}
            />
            {aiNote && <div className="muted">{aiNote}</div>}
          </div>

          <form onSubmit={addBundle}>
            <select name="collectionPointId" required defaultValue="">
              <option value="" disabled>
                Collection point
              </option>
              {points.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.area})
                </option>
              ))}
            </select>
            <select
              name="itemType"
              value={bundleItemType}
              onChange={(e) => setBundleItemType(e.target.value as ItemType)}
              required
            >
              <option value="BLANKET">Blankets</option>
              <option value="JACKET">Jackets</option>
            </select>
            <input
              name="size"
              value={bundleSize}
              onChange={(e) => setBundleSize(e.target.value)}
              placeholder="Size (optional), e.g. Adult M"
            />
            <input
              name="quantity"
              type="number"
              min="1"
              value={bundleQuantity}
              onChange={(e) => setBundleQuantity(e.target.value)}
              placeholder="Quantity"
              required
            />
            <button type="submit" disabled={points.length === 0}>
              Add bundle
            </button>
          </form>

          <ul className="list">
            {bundles.map((b) => (
              <li key={b.id} style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>
                    {b.quantity} × {b.itemType?.toLowerCase()}
                    {b.size ? ` (${b.size})` : ''}
                  </strong>{' '}
                  <span className="muted">{pointName(b.collectionPointId)}</span>
                </div>
                <div className="inline-actions">
                  <BundleQrCode bundleId={b.id} label={pointName(b.collectionPointId)} />
                  <span className={`tag ${b.status}`}>{b.status}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Shelters</h2>
          <form onSubmit={addShelter}>
            <input name="name" placeholder="Name, e.g. Night Shelter Begumpet" required />
            <input
              name="area"
              list="hyderabad-areas"
              placeholder="Area, e.g. Begumpet"
              required
            />
            <button type="submit">Add shelter</button>
          </form>
          <ul className="list">
            {shelters.map((s) => (
              <li key={s.id}>
                <strong>{s.name}</strong>
                <span className="muted">{s.area}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Shelter needs (Voice + Live Edit)</h2>
          <div className="ai-panel">
            <strong style={{ fontSize: '0.88rem' }}>
              Voice request (Telugu / Hindi — Amazon Transcribe)
            </strong>
            <div className="inline-actions">
              <select
                aria-label="Voice language"
                value={voiceLang}
                onChange={(e) => setVoiceLang(e.target.value as 'te-IN' | 'hi-IN' | 'en-IN')}
                style={{ width: 'auto' }}
              >
                <option value="te-IN">తెలుగు (Telugu)</option>
                <option value="hi-IN">हिन्दी (Hindi)</option>
                <option value="en-IN">English (India)</option>
              </select>
              <button
                type="button"
                className={recording ? 'warn sm' : 'ghost sm'}
                onClick={() => void toggleVoiceRecord()}
              >
                {recording ? 'Stop & Transcribe' : 'Record Audio'}
              </button>
              <button
                type="button"
                className="ghost sm"
                onClick={handleLiveBrowserSpeech}
              >
                Quick Dictate
              </button>
            </div>
            <input
              type="file"
              accept="audio/*"
              aria-label="Upload shelter voice audio"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  const ext = file.name.split('.').pop() || 'mp3';
                  void handleAudioBlob(file, ext);
                }
              }}
            />
            {voiceStatus && <div className="muted">{voiceStatus}</div>}
          </div>

          <form onSubmit={addNeed}>
            <select name="shelterId" required defaultValue="">
              <option value="" disabled>
                Shelter
              </option>
              {shelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.area})
                </option>
              ))}
            </select>
            <select
              name="itemType"
              value={needItemType}
              onChange={(e) => setNeedItemType(e.target.value as ItemType)}
              required
            >
              <option value="BLANKET">Blankets</option>
              <option value="JACKET">Jackets</option>
            </select>
            <input
              name="quantityNeeded"
              type="number"
              min="1"
              value={needQuantity}
              onChange={(e) => setNeedQuantity(e.target.value)}
              placeholder="Quantity needed"
              required
            />
            <button type="submit" disabled={shelters.length === 0}>
              Add need
            </button>
          </form>

          <ul className="list">
            {needs.map((n) => {
              const pct =
                n.quantityNeeded > 0
                  ? Math.min(100, Math.round((n.quantityFulfilled / n.quantityNeeded) * 100))
                  : 100;
              const draftVal = needDrafts[n.id] ?? String(n.quantityNeeded);

              return (
                <li key={n.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>
                        {n.quantityFulfilled}/{n.quantityNeeded} {n.itemType?.toLowerCase()}s
                      </strong>{' '}
                      <span className="muted">· {shelterName(n.shelterId)}</span>
                    </div>

                    <div className="need-editor">
                      <button
                        type="button"
                        className="ghost sm"
                        disabled={busyId === n.id || n.quantityNeeded <= n.quantityFulfilled}
                        onClick={() => updateNeedQuantity(n, n.quantityNeeded - 5)}
                      >
                        -5
                      </button>
                      <button
                        type="button"
                        className="ghost sm"
                        disabled={busyId === n.id}
                        onClick={() => updateNeedQuantity(n, n.quantityNeeded + 5)}
                      >
                        +5
                      </button>
                      <input
                        type="number"
                        min={n.quantityFulfilled}
                        aria-label={`Quantity needed for ${shelterName(n.shelterId)}`}
                        value={draftVal}
                        onChange={(e) =>
                          setNeedDrafts((prev) => ({ ...prev, [n.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="sm"
                        disabled={busyId === n.id}
                        onClick={() => updateNeedQuantity(n, Number(draftVal))}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
