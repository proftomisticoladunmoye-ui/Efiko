// EFIKO — Exam Prep. A catalog of real standardized exams (West African + international) and an
// AI practice-question generator. Exam names/subjects are real public exams, not fabricated data.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
import { getToken } from './auth.js';
import { EXAMS, examById } from './examCatalog.js';

// Re-export the shared catalog so existing imports from this module keep working.
export { EXAMS, examById };

// Generate a set of practice MCQs for an exam + subject via the AI (returns quiz items).
export async function generatePractice(examName, subject) {
  const r = await fetch(`${GATEWAY}/exam-prep/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ exam: examName, subject }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || d.detail || `generation failed (${r.status})`);
  return d; // { questions: [{ q/question, options, answer, explanation }], topic }
}
