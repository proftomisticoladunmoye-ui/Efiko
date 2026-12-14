// Efiko — Lecturer Studio (Stage 12). A lecturer generates a lesson with the AI
// engine, reviews/edits the title + summary, and publishes it to the catalog so
// it reaches students across all channels.
import { useState } from 'react';
import CapsuleView from './CapsuleView.jsx';
import YouTubeEmbed, { youTubeId } from './YouTubeEmbed.jsx';
import Guide from './Guide.jsx';

function applyEdits(draft, title, summary, videoUrl) {
  let blocks = draft.blocks
    .map((b) => (b.type === 'summary' ? { ...b, value: summary } : b))
    .filter((b) => b.type !== 'video');
  // Add an optional YouTube video block so it rides along with the lesson (and the whiteboard).
  if (youTubeId(videoUrl)) blocks = [...blocks, { type: 'video', url: videoUrl.trim(), caption: 'Lesson video' }];
  return { ...draft, meta: { ...draft.meta, topic: title }, blocks };
}

export default function Studio({ onGenerate, onPublish, onOpenPublished, onBack, published, busy, publishing }) {
  const [topic, setTopic] = useState('');
  const [university, setUniversity] = useState('');
  const [course, setCourse] = useState('');
  const [draft, setDraft] = useState(null);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);

  const generate = async (e) => {
    e.preventDefault();
    const t = topic.trim();
    if (!t) return;
    setMsg(null); setErr(null); setDraft(null);
    const capsule = await onGenerate({ topic: t, university: university.trim(), course: course.trim() });
    if (capsule) {
      setDraft(capsule);
      setTitle(capsule.meta.topic);
      setSummary(capsule.blocks.find((b) => b.type === 'summary')?.value || '');
      setVideoUrl(capsule.blocks.find((b) => b.type === 'video')?.url || '');
    } else {
      setErr('Could not generate a draft. Check the connection and try again.');
    }
  };

  const publish = async () => {
    setMsg(null); setErr(null);
    const ok = await onPublish(applyEdits(draft, title.trim() || draft.meta.topic, summary, videoUrl));
    if (ok) { setMsg('✓ Published to the catalog — students can now find it.'); setDraft(null); setTopic(''); setVideoUrl(''); }
    else setErr('Publish failed. Sign in via Institution Admin first (publishing now requires an institution login), and check the gateway.');
  };

  return (
    <div className="studio">
      <button className="back" onClick={onBack}>← Home</button>
      <h2>Lecturer Studio</h2>
      <p className="studio-sub">Create a lesson with AI, review it, then publish it for your students.</p>

      <Guide
        storageKey="lecturerStudio"
        icon="🎬"
        title="How to create a great lesson"
        subtitle="From a topic to a published lesson — in four steps"
        steps={[
          { icon: '📝', title: 'Describe the topic', body: 'Enter a focused topic (e.g. “Standard Deviation”). The tighter the topic, the sharper the lesson. Add a course/university code if it’s for a specific class.' },
          { icon: '✨', title: 'Review the AI draft', body: 'Efiko writes a full lesson — explanation, whiteboard, quiz and summary. Read it through and edit the title and summary so they’re clear and accurate.' },
          { icon: '🎥', title: 'Add a video (optional)', body: 'Paste a YouTube link to play a video alongside the whiteboard — perfect for demos or a lecturer intro. Preview it before you publish.' },
          { icon: '🚀', title: 'Publish to students', body: 'Publish to the catalogue and your students can find and learn it immediately — online or saved for offline.' }
        ]}
        chipsTitle="Every lesson can include"
        chips={[
          { icon: '📄', label: 'Explanation' },
          { icon: '🖼️', label: 'Whiteboard' },
          { icon: '📺', label: 'Video' },
          { icon: '✅', label: 'Practice quiz' },
          { icon: '🎓', label: 'Final test' },
          { icon: '🃏', label: 'Flashcards' }
        ]}
        tips={[
          { good: true, text: 'Keep each lesson to one clear concept — students learn better in small pieces.' },
          { good: true, text: 'Always review the draft: check facts, examples and the quiz answers before publishing.' },
          { good: true, text: 'Add a whiteboard or video for anything hard to grasp from text alone.' },
          { good: false, text: 'Don’t publish a broad, unfocused topic — split it into several lessons instead.' }
        ]}
      />

      <form className="studio-form" onSubmit={generate}>
        <input className="ask-input" placeholder="Topic, e.g. Standard Deviation" value={topic} onChange={(e) => setTopic(e.target.value)} disabled={busy} />
        <div className="studio-row">
          <input className="ask-input" placeholder="University code (optional)" value={university} onChange={(e) => setUniversity(e.target.value)} disabled={busy} />
          <input className="ask-input" placeholder="Course code (optional)" value={course} onChange={(e) => setCourse(e.target.value)} disabled={busy} />
        </div>
        <button className="studio-btn" type="submit" disabled={busy || !topic.trim()}>{busy ? 'Generating…' : 'Generate draft'}</button>
      </form>

      {msg && <p className="studio-msg">{msg}</p>}
      {err && <p className="error">{err}</p>}

      {draft && (
        <div className="studio-draft">
          <h3>Review &amp; edit</h3>
          <label className="studio-field">Title
            <input className="ask-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="studio-field">Summary
            <textarea className="ask-input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <label className="studio-field">YouTube video (optional)
            <input className="ask-input" placeholder="Paste a YouTube link to play alongside the whiteboard" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
          </label>
          {videoUrl && !youTubeId(videoUrl) && <p className="studio-sub">⚠ That doesn’t look like a YouTube link — the video won’t be added.</p>}
          {youTubeId(videoUrl) && (
            <div className="studio-field">
              <span className="studio-sub">Video preview</span>
              <YouTubeEmbed url={videoUrl} />
            </div>
          )}
          <button className="studio-publish" disabled={publishing} onClick={publish}>{publishing ? 'Publishing…' : 'Publish to catalog'}</button>
          <div className="studio-preview">
            <CapsuleView capsule={applyEdits(draft, title, summary, videoUrl)} />
          </div>
        </div>
      )}

      <h3 className="studio-pub-h">Published lessons</h3>
      {published && published.length > 0 ? (
        <div className="studio-pub-list">
          {published.map((p) => (
            <div key={p.capsuleId} className="pub-row">
              <span className="pub-topic">{p.topic} <em>({p.university} {p.course})</em></span>
              <button onClick={() => onOpenPublished(p.capsuleId)}>Open</button>
            </div>
          ))}
        </div>
      ) : (
        <p className="studio-sub">None yet — publish your first lesson above.</p>
      )}
    </div>
  );
}
