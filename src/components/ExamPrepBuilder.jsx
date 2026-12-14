// EFIKO — Exam Prep Builder (Phase 2). A creator authors an exam-prep pack three ways:
// AI generation, manual entry, or Excel/CSV upload. Price it, then publish to the marketplace
// (priced) and a public page. Mirrors the Course Builder patterns.
import { useEffect, useRef, useState } from 'react';
import Guide from './Guide.jsx';
import CourseCover from './CourseCover.jsx';
import {
  listMyPreps, getBuilderPrep, savePrep, generateQuestions, addQuestions, setQuestions,
  uploadCsv, publishPrep, deletePrep, TEMPLATE_URL, CURRENCIES
} from '../examPrepBuilder.js';

const SYMBOL = { NGN: '₦', USD: '$', GHS: '₵', KES: 'KSh', ZAR: 'R', UGX: 'USh', TZS: 'TSh', RWF: 'FRw', XOF: 'CFA', EGP: 'E£', EUR: '€', GBP: '£' };
const money = (n, c) => `${SYMBOL[c] || ''}${Number(n || 0).toLocaleString()}`;

export default function ExamPrepBuilder({ onBack }) {
  const [preps, setPreps] = useState(null);
  const [editing, setEditing] = useState(null);

  useEffect(() => { listMyPreps().then(setPreps); }, []);
  const refresh = async () => setPreps(await listMyPreps());
  const open = async (id) => { try { setEditing(await getBuilderPrep(id)); } catch { /* ignore */ } };

  if (editing) return <PrepEditor prep={editing} onBack={async () => { setEditing(null); await refresh(); }} />;

  return (
    <div className="studio course-builder">
      <button className="back" onClick={onBack}>← Teach</button>
      <h2>Exam Prep Builder</h2>
      <p className="studio-sub">Create your own exam-prep pack — by AI, by hand, or from an Excel/CSV upload — set a price, and publish.</p>

      <Guide
        storageKey="examPrepBuilder"
        icon="📝"
        title="How to build an exam-prep pack"
        subtitle="Three ways to add questions → price → publish"
        steps={[
          { icon: '🧱', title: 'Describe the pack', body: 'Name it, say which exam/subject it targets, and (optionally) add notes so the AI knows your scope.' },
          { icon: '✨', title: 'Add questions your way', body: 'Generate exam-style questions with AI, type them in by hand, or download the Excel/CSV template, fill it, and upload — mix all three.' },
          { icon: '💰', title: 'Set a price', body: 'Charge what you like (or leave it free). Priced packs sell in the marketplace; buyers unlock all the questions.' },
          { icon: '🚀', title: 'Publish', body: 'Your pack gets its own page and appears in Exam Prep. You can keep editing and republish anytime.' }
        ]}
      />

      <button className="studio-btn cb-new" onClick={() => setEditing({ _new: true })}>+ New exam prep</button>

      <h3 className="studio-pub-h">Your exam-prep packs</h3>
      {preps === null ? <p className="studio-sub">Loading…</p>
        : preps.length === 0 ? <p className="studio-sub">None yet — create your first pack above.</p>
          : (
            <div className="cb-grid">
              {preps.map((p) => (
                <button key={p.id} className="cb-card" onClick={() => open(p.id)}>
                  <CourseCover title={p.title} badge={p.exam || 'Exam Prep'} className="cb-card-cover" />
                  <div className="cb-card-body">
                    <strong>{p.title}</strong>
                    <span className="cb-card-meta">{p.exam ? `${p.exam}${p.subject ? ' · ' + p.subject : ''} · ` : ''}{p.questionCount} question{p.questionCount === 1 ? '' : 's'}</span>
                    <span className="cb-card-foot">
                      <span className="cb-price">{p.price > 0 ? money(p.price, p.currency) : 'Free'}</span>
                      <span className={`cb-badge ${p.published ? 'is-live' : 'is-draft'}`}>{p.published ? 'Published' : 'Draft'}</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
    </div>
  );
}

function PrepEditor({ prep, onBack }) {
  const isNew = !!prep._new;
  const [form, setForm] = useState({
    title: prep.title || '', exam: prep.exam || '', subject: prep.subject || '',
    description: prep.description || '', difficulty: prep.difficulty || 'core',
    price: prep.price || 0, currency: prep.currency || 'NGN'
  });
  const [id, setId] = useState(prep.id || null);
  const [questions, setQ] = useState(prep.questions || []);
  const [published, setPublished] = useState(!!prep.published);
  const [genCount, setGenCount] = useState(10);
  const [manual, setManual] = useState({ q: '', a: '', b: '', c: '', d: '', correct: 0 });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const fileRef = useRef(null);

  const note = (m) => { setMsg(m); setErr(null); };
  const fail = (e) => { setErr(e.message || String(e)); setMsg(null); };

  const ensureSaved = async () => { const s = await savePrep({ ...(id ? { id } : {}), ...form }); setId(s.id); return s.id; };

  const save = async () => {
    if (!form.title.trim()) return fail(new Error('A title is required.'));
    setBusy('save'); try { await ensureSaved(); note('✓ Saved.'); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doGenerate = async () => {
    setBusy('gen'); try { const pid = await ensureSaved(); const p = await generateQuestions(pid, { count: genCount, difficulty: form.difficulty }); setQ(p.questions || []); note(`✓ Added AI questions — ${p.questions.length} in the bank.`); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doManualAdd = async () => {
    const options = [manual.a, manual.b, manual.c, manual.d].map((s) => s.trim()).filter(Boolean);
    if (!manual.q.trim() || options.length < 2) return fail(new Error('Enter a question and at least two options.'));
    setBusy('manual'); try { const pid = await ensureSaved(); const p = await addQuestions(pid, [{ q: manual.q.trim(), options, answer: Number(manual.correct) || 0 }]); setQ(p.questions || []); setManual({ q: '', a: '', b: '', c: '', d: '', correct: 0 }); note('✓ Question added.'); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doUpload = async (file) => {
    if (!file) return;
    setBusy('upload');
    try {
      const csv = await file.text();
      const pid = await ensureSaved();
      const { prep: p, added } = await uploadCsv(pid, csv);
      setQ(p.questions || []); note(`✓ Imported ${added} question${added === 1 ? '' : 's'} from the file.`);
    } catch (e) { fail(e); } finally { setBusy(''); if (fileRef.current) fileRef.current.value = ''; }
  };
  const removeQ = async (i) => {
    setBusy('edit'); try { const pid = await ensureSaved(); const next = questions.filter((_, x) => x !== i); const p = await setQuestions(pid, next); setQ(p.questions || []); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doPublish = async () => {
    setBusy('publish'); try { const pid = await ensureSaved(); const p = await publishPrep(pid); setPublished(!!p.published); note('✓ Published.' + (form.price > 0 ? ' It’s listed in the marketplace.' : '')); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const doDelete = async () => {
    if (!id) return onBack();
    if (!window.confirm('Delete this exam-prep pack?')) return;
    setBusy('delete'); try { await deletePrep(id); onBack(); } catch (e) { fail(e); } finally { setBusy(''); }
  };

  return (
    <div className="studio course-builder">
      <button className="back" onClick={onBack}>← My exam prep</button>
      <h2>{isNew ? 'New exam prep' : form.title || 'Exam prep'}</h2>
      {published && <span className="cb-badge is-live">Published</span>}
      {msg && <p className="studio-msg">{msg}</p>}
      {err && <p className="error">{err}</p>}

      {/* 1 — details */}
      <section className="cb-section">
        <h3 className="cb-h">1. Pack details</h3>
        <input className="ask-input" placeholder="Title, e.g. JAMB Physics Intensive" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
        <div className="studio-row">
          <input className="ask-input" placeholder="Exam (optional), e.g. JAMB" value={form.exam} onChange={(e) => setForm((f) => ({ ...f, exam: e.target.value }))} />
          <input className="ask-input" placeholder="Subject (optional), e.g. Physics" value={form.subject} onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))} />
        </div>
        <textarea className="ask-input cb-textarea" placeholder="Notes / scope — helps the AI target the right topics." value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} rows={2} />
        <div className="cb-price-row">
          <label>Price<input className="ask-input" type="number" min="0" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} /></label>
          <label>Currency<select className="ask-input" value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <span className="cb-price-hint">{Number(form.price) > 0 ? `${money(form.price, form.currency)} — sold in the marketplace` : 'Free'}</span>
        </div>
        <button className="ghost" disabled={busy === 'save'} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save details'}</button>
      </section>

      {/* 2 — questions: three methods */}
      <section className="cb-section">
        <h3 className="cb-h">2. Questions <span className="cb-count">{questions.length}</span></h3>

        <div className="ep-methods">
          <div className="ep-method">
            <h4>✨ Generate with AI</h4>
            <div className="cb-ft-row">
              <label>How many<input className="ask-input" type="number" min="3" max="30" value={genCount} onChange={(e) => setGenCount(Number(e.target.value))} /></label>
              <label>Difficulty<select className="ask-input" value={form.difficulty} onChange={(e) => setForm((f) => ({ ...f, difficulty: e.target.value }))}><option value="intro">Intro</option><option value="core">Core</option><option value="stretch">Stretch</option></select></label>
              <button className="studio-btn" disabled={busy === 'gen'} onClick={doGenerate}>{busy === 'gen' ? 'Generating…' : 'Generate'}</button>
            </div>
          </div>

          <div className="ep-method">
            <h4>📄 Upload Excel / CSV</h4>
            <p className="studio-sub">Download the template, fill it in Excel or Google Sheets, then upload it.</p>
            <div className="ep-upload-row">
              <a className="ghost ep-dl" href={TEMPLATE_URL} download>⬇ Download template</a>
              <input ref={fileRef} type="file" accept=".csv,text/csv" disabled={busy === 'upload'} onChange={(e) => doUpload(e.target.files?.[0])} />
            </div>
          </div>

          <div className="ep-method">
            <h4>✍️ Add one by hand</h4>
            <input className="ask-input" placeholder="Question" value={manual.q} onChange={(e) => setManual((m) => ({ ...m, q: e.target.value }))} />
            <div className="ep-opts">
              {['a', 'b', 'c', 'd'].map((k, i) => (
                <label key={k} className={`ep-opt ${Number(manual.correct) === i ? 'is-correct' : ''}`}>
                  <input type="radio" name="correct" checked={Number(manual.correct) === i} onChange={() => setManual((m) => ({ ...m, correct: i }))} />
                  <input className="ask-input" placeholder={`Option ${k.toUpperCase()}`} value={manual[k]} onChange={(e) => setManual((m) => ({ ...m, [k]: e.target.value }))} />
                </label>
              ))}
            </div>
            <p className="cb-hint">Select the radio next to the correct option.</p>
            <button className="studio-btn" disabled={busy === 'manual'} onClick={doManualAdd}>{busy === 'manual' ? 'Adding…' : '+ Add question'}</button>
          </div>
        </div>

        {questions.length > 0 && (
          <div className="ep-bank">
            <h4 className="cb-h">Question bank</h4>
            <ol className="ep-bank-list">
              {questions.map((q, i) => (
                <li key={i}>
                  <span className="ep-bank-q">{q.q}</span>
                  <span className="ep-bank-a">✓ {q.options[q.answer]}</span>
                  <button className="ep-bank-del" disabled={busy === 'edit'} onClick={() => removeQ(i)} aria-label="Remove question">✕</button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      {/* 3 — publish */}
      <section className="cb-section cb-publish">
        <h3 className="cb-h">3. Publish</h3>
        <ul className="cb-checklist">
          <li className={form.title.trim() ? 'ok' : ''}>{form.title.trim() ? '✓' : '○'} Title</li>
          <li className={questions.length ? 'ok' : ''}>{questions.length ? '✓' : '○'} At least one question</li>
        </ul>
        <div className="cb-actions">
          <button className="alwe-next" disabled={busy === 'publish' || !questions.length} onClick={doPublish}>{busy === 'publish' ? 'Publishing…' : published ? 'Update & republish' : 'Publish'}</button>
          <button className="cb-delete" disabled={busy === 'delete'} onClick={doDelete}>Delete</button>
        </div>
      </section>
    </div>
  );
}
