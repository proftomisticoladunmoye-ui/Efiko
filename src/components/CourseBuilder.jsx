// EFIKO — Course Builder (Phase 1). A creator/lecturer assembles a multi-lesson course:
// details + price → add AI-authored lessons → generate a course-level final test → publish.
// The course publishes to the catalogue and, when priced, to the marketplace (linked by
// courseId). Per-lesson final tests are unchanged; this adds ONE final test for the whole
// course that gates the certificate.
import { useEffect, useState } from 'react';
import Guide from './Guide.jsx';
import CourseCover from './CourseCover.jsx';
import { listMyCourses, getBuilderCourse, saveCourse, addLesson, generateFinalTest, publishCourse, deleteCourse, CURRENCIES } from '../courseBuilder.js';

const SYMBOL = { NGN: '₦', USD: '$', GHS: '₵', KES: 'KSh', ZAR: 'R', UGX: 'USh', TZS: 'TSh', RWF: 'FRw', XOF: 'CFA', EGP: 'E£', EUR: '€', GBP: '£' };
const money = (n, c) => `${SYMBOL[c] || ''}${Number(n || 0).toLocaleString()}`;

export default function CourseBuilder({ onBack }) {
  const [courses, setCourses] = useState(null); // null = loading
  const [editing, setEditing] = useState(null); // course def being edited, or null for the list

  useEffect(() => { listMyCourses().then(setCourses); }, []);

  const refreshList = async () => setCourses(await listMyCourses());
  const openCourse = async (id) => { try { setEditing(await getBuilderCourse(id)); } catch { /* ignore */ } };

  if (editing) {
    return <CourseEditor course={editing} onChange={setEditing} onBack={async () => { setEditing(null); await refreshList(); }} />;
  }

  return (
    <div className="studio course-builder">
      <button className="back" onClick={onBack}>← Teach</button>
      <h2>Course Builder</h2>
      <p className="studio-sub">Build a full course from several lessons, add one final test, set a price, and publish.</p>

      <Guide
        storageKey="courseBuilder"
        icon="🏗️"
        title="How to build a course"
        subtitle="Lessons → final test → price → publish"
        steps={[
          { icon: '🧱', title: 'Create the course', body: 'Give it a clear title and a short description. You can set a price now or later — leave it 0 to make it free.' },
          { icon: '📚', title: 'Add lessons', body: 'Add as many lessons as you need. Each is authored for you from a topic and gets its own practice quiz and lesson final test.' },
          { icon: '🎓', title: 'Add the course final test', body: 'Generate one final test that covers the whole course. Learners must pass it (70%) to earn the certificate.' },
          { icon: '🚀', title: 'Set price & publish', body: 'Priced courses appear in the marketplace; free ones in the catalogue. Publish when you’re happy — you can keep editing after.' }
        ]}
      />

      <button className="studio-btn cb-new" onClick={() => setEditing({ _new: true, title: '', description: '', price: 0, currency: 'NGN', lessons: [], finalTest: [] })}>+ New course</button>

      <h3 className="studio-pub-h">Your courses</h3>
      {courses === null ? (
        <p className="studio-sub">Loading…</p>
      ) : courses.length === 0 ? (
        <p className="studio-sub">No courses yet — create your first one above.</p>
      ) : (
        <div className="cb-grid">
          {courses.map((c) => (
            <button key={c.courseId} className="cb-card" onClick={() => openCourse(c.courseId)}>
              <CourseCover title={c.title} className="cb-card-cover" />
              <div className="cb-card-body">
                <strong>{c.title}</strong>
                <span className="cb-card-meta">{c.lessonCount} lesson{c.lessonCount === 1 ? '' : 's'} · {c.finalTest?.length ? `final test ✓` : 'no final test'}</span>
                <span className="cb-card-foot">
                  <span className="cb-price">{c.price > 0 ? money(c.price, c.currency) : 'Free'}</span>
                  <span className={`cb-badge ${c.published ? 'is-live' : 'is-draft'}`}>{c.published ? 'Published' : 'Draft'}</span>
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CourseEditor({ course, onChange, onBack }) {
  const isNew = !!course._new;
  const [form, setForm] = useState({ title: course.title || '', description: course.description || '', price: course.price || 0, currency: course.currency || 'NGN' });
  const [courseId, setCourseId] = useState(course.courseId || null);
  const [lessons, setLessons] = useState(course.lessons || []);
  const [finalTest, setFinalTest] = useState(course.finalTest || []);
  const [published, setPublished] = useState(!!course.published);
  const [topic, setTopic] = useState('');
  const [ftCount, setFtCount] = useState(8);
  const [ftDiff, setFtDiff] = useState('core');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);

  const note = (m) => { setMsg(m); setErr(null); };
  const fail = (e) => { setErr(e.message || String(e)); setMsg(null); };

  const ensureSaved = async () => {
    const saved = await saveCourse({ ...(courseId ? { courseId } : {}), ...form });
    setCourseId(saved.courseId);
    return saved.courseId;
  };

  const save = async () => {
    if (!form.title.trim()) return fail(new Error('A course title is required.'));
    setBusy('save'); setErr(null);
    try { await ensureSaved(); note('✓ Saved.'); } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const doAddLesson = async () => {
    if (!topic.trim()) return;
    setBusy('lesson'); setErr(null);
    try {
      const id = await ensureSaved();
      const l = await addLesson(id, topic.trim());
      setLessons((ls) => [...ls, { kind: 'capsule', id: l.capsuleId, title: l.topic }]);
      setTopic(''); note(`✓ Added “${l.topic}”.`);
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const doGenerateFinal = async () => {
    setBusy('final'); setErr(null);
    try {
      const id = await ensureSaved();
      const updated = await generateFinalTest(id, { count: ftCount, difficulty: ftDiff });
      setFinalTest(updated.finalTest || []);
      note(`✓ Final test ready — ${updated.finalTest.length} questions.`);
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const doPublish = async () => {
    setBusy('publish'); setErr(null);
    try {
      const id = await ensureSaved();
      const updated = await publishCourse(id);
      setPublished(!!updated.published);
      note('✓ Published — learners can find it now.' + (form.price > 0 ? ' It’s listed in the marketplace.' : ''));
    } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const doDelete = async () => {
    if (!courseId) return onBack();
    if (!window.confirm('Delete this course? Lessons already published stay in the catalogue.')) return;
    setBusy('delete');
    try { await deleteCourse(courseId); onBack(); } catch (e) { fail(e); } finally { setBusy(''); }
  };

  const canPublish = lessons.length > 0;

  return (
    <div className="studio course-builder">
      <button className="back" onClick={onBack}>← My courses</button>
      <h2>{isNew ? 'New course' : form.title || 'Course'}</h2>
      {published && <span className="cb-badge is-live">Published</span>}

      {msg && <p className="studio-msg">{msg}</p>}
      {err && <p className="error">{err}</p>}

      {/* 1 — details */}
      <section className="cb-section">
        <h3 className="cb-h">1. Course details</h3>
        <input className="ask-input" placeholder="Course title, e.g. Introduction to Economics" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
        <textarea className="ask-input cb-textarea" placeholder="Short description — what will learners be able to do after this course?" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} rows={3} />
        <div className="cb-price-row">
          <label>Price
            <input className="ask-input" type="number" min="0" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} />
          </label>
          <label>Currency
            <select className="ask-input" value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <span className="cb-price-hint">{Number(form.price) > 0 ? `${money(form.price, form.currency)} — sold in the marketplace` : 'Free — listed in the catalogue'}</span>
        </div>
        <button className="ghost" disabled={busy === 'save'} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save details'}</button>
      </section>

      {/* 2 — lessons */}
      <section className="cb-section">
        <h3 className="cb-h">2. Lessons <span className="cb-count">{lessons.length}</span></h3>
        {lessons.length > 0 ? (
          <ol className="cb-lessons">
            {lessons.map((l, i) => <li key={l.id || i}><span className="cb-lesson-ic">📄</span> {l.title}</li>)}
          </ol>
        ) : <p className="studio-sub">No lessons yet. Add your first below.</p>}
        <div className="studio-row cb-add-row">
          <input className="ask-input" placeholder="Lesson topic, e.g. Supply and Demand" value={topic} onChange={(e) => setTopic(e.target.value)} disabled={busy === 'lesson'} onKeyDown={(e) => e.key === 'Enter' && doAddLesson()} />
          <button className="studio-btn" disabled={busy === 'lesson' || !topic.trim()} onClick={doAddLesson}>{busy === 'lesson' ? 'Authoring…' : '+ Add lesson'}</button>
        </div>
      </section>

      {/* 3 — course final test */}
      <section className="cb-section">
        <h3 className="cb-h">3. Course final test {finalTest.length > 0 && <span className="cb-count">{finalTest.length} Q</span>}</h3>
        <p className="studio-sub">One test covering the whole course. Learners must score 70% to earn the certificate. (Each lesson also keeps its own quiz.)</p>
        <div className="cb-ft-row">
          <label>Questions
            <input className="ask-input" type="number" min="3" max="20" value={ftCount} onChange={(e) => setFtCount(Number(e.target.value))} />
          </label>
          <label>Difficulty
            <select className="ask-input" value={ftDiff} onChange={(e) => setFtDiff(e.target.value)}>
              <option value="intro">Intro</option>
              <option value="core">Core</option>
              <option value="stretch">Stretch</option>
            </select>
          </label>
          <button className="studio-btn" disabled={busy === 'final' || lessons.length === 0} onClick={doGenerateFinal}>
            {busy === 'final' ? 'Generating…' : finalTest.length ? 'Regenerate with AI' : 'Generate with AI'}
          </button>
        </div>
        {lessons.length === 0 && <p className="cb-hint">Add at least one lesson first.</p>}
        {finalTest.length > 0 && <p className="cb-ft-ok">✓ {finalTest.length}-question final test is set.</p>}
      </section>

      {/* 4 — publish */}
      <section className="cb-section cb-publish">
        <h3 className="cb-h">4. Publish</h3>
        <ul className="cb-checklist">
          <li className={form.title.trim() ? 'ok' : ''}>{form.title.trim() ? '✓' : '○'} Title</li>
          <li className={lessons.length ? 'ok' : ''}>{lessons.length ? '✓' : '○'} At least one lesson</li>
          <li className={finalTest.length ? 'ok' : 'warn'}>{finalTest.length ? '✓' : '△'} Course final test {finalTest.length ? '' : '(recommended)'}</li>
        </ul>
        <div className="cb-actions">
          <button className="alwe-next" disabled={busy === 'publish' || !canPublish} onClick={doPublish}>{busy === 'publish' ? 'Publishing…' : published ? 'Update & republish' : 'Publish course'}</button>
          <button className="cb-delete" disabled={busy === 'delete'} onClick={doDelete}>Delete</button>
        </div>
      </section>
    </div>
  );
}
