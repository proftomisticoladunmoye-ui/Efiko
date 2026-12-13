// EFIKO — Exam Prep. A catalog of real standardized exams (West African + international) and an
// AI practice-question generator. Exam names/subjects are real public exams, not fabricated data.
const GATEWAY = import.meta.env.VITE_GATEWAY || 'http://localhost:4100';
import { getToken } from './auth.js';

// region groups for display; each exam lists its real subject/section areas.
export const EXAMS = [
  // --- West Africa / Nigeria ---
  { id: 'waec', name: 'WAEC (WASSCE)', region: 'West Africa', emoji: '📝', blurb: 'West African Senior School Certificate Examination.',
    subjects: ['English Language', 'Mathematics', 'Biology', 'Chemistry', 'Physics', 'Economics', 'Government', 'Literature in English', 'Geography', 'Agricultural Science'] },
  { id: 'neco', name: 'NECO', region: 'Nigeria', emoji: '🧾', blurb: 'National Examinations Council senior school exam.',
    subjects: ['English Language', 'Mathematics', 'Biology', 'Chemistry', 'Physics', 'Economics', 'Government', 'Civic Education'] },
  { id: 'jamb', name: 'JAMB (UTME)', region: 'Nigeria', emoji: '🎯', blurb: 'Unified Tertiary Matriculation Examination.',
    subjects: ['Use of English', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Economics', 'Government', 'Literature'] },
  { id: 'postutme', name: 'Post-UTME', region: 'Nigeria', emoji: '🏫', blurb: 'University screening after JAMB.',
    subjects: ['English', 'Mathematics', 'General Knowledge / Aptitude', 'Physics', 'Chemistry', 'Biology'] },
  // --- English proficiency ---
  { id: 'toefl', name: 'TOEFL', region: 'International', emoji: '🗽', blurb: 'Test of English as a Foreign Language.',
    subjects: ['Reading', 'Listening', 'Speaking', 'Writing', 'Grammar & Vocabulary'] },
  { id: 'ielts', name: 'IELTS', region: 'International', emoji: '🌍', blurb: 'International English Language Testing System.',
    subjects: ['Reading', 'Listening', 'Speaking', 'Writing', 'Grammar & Vocabulary'] },
  // --- University admissions (international) ---
  { id: 'sat', name: 'SAT', region: 'International', emoji: '📐', blurb: 'US college admissions test.',
    subjects: ['Reading & Writing', 'Mathematics'] },
  { id: 'gre', name: 'GRE', region: 'International', emoji: '🎓', blurb: 'Graduate Record Examination.',
    subjects: ['Verbal Reasoning', 'Quantitative Reasoning', 'Analytical Writing'] },
  { id: 'gmat', name: 'GMAT', region: 'International', emoji: '📊', blurb: 'Graduate Management Admission Test.',
    subjects: ['Quantitative Reasoning', 'Verbal Reasoning', 'Data Insights'] },
  { id: 'igcse', name: 'IGCSE / GCSE', region: 'International', emoji: '📚', blurb: 'International General Certificate of Secondary Education.',
    subjects: ['English', 'Mathematics', 'Biology', 'Chemistry', 'Physics', 'Business Studies', 'Economics'] },
];

export const examById = (id) => EXAMS.find((e) => e.id === id) || null;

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
