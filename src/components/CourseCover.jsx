// EFIKO — deterministic course cover art. Courses are AI-generated and carry no photo, so we
// render a beautiful, unique banner from the course's own title: a brand-palette gradient picked
// by hashing the title, plus a subject icon inferred from keywords. No fabricated data — pure
// decoration that is stable per course. Pass an explicit `emoji`/`gradient` to override.

// Brand-forward gradient pairs (green-led, with warm Efiko accents). Index chosen by title hash.
const GRADIENTS = [
  ['#0E7A38', '#22C55E'], // green
  ['#15803D', '#4ADE80'], // emerald
  ['#0F766E', '#2DD4BF'], // teal
  ['#B45309', '#F59E0B'], // amber
  ['#C2410C', '#F97316'], // orange
  ['#7C3AED', '#A78BFA'], // violet (accent only, sparingly)
  ['#1D4ED8', '#60A5FA'], // blue
  ['#BE185D', '#F472B6'], // pink
];

// Keyword → subject icon. First match wins; falls back to a book.
const SUBJECTS = [
  [/stat|regression|probab|spss|data analysis|questionnaire/i, '📊'],
  [/math|algebra|calculus|geometry|number/i, '➗'],
  [/\bai\b|machine learning|automation|artificial|robot/i, '🤖'],
  [/data (viz|visual)|chart|dashboard/i, '📈'],
  [/bio|genetic|cell|anatomy|ecolog/i, '🧬'],
  [/chem|molecul|reaction|organic/i, '⚗️'],
  [/physics|mechanic|quantum|energy|force/i, '🔭'],
  [/econ|macro|micro|market|finance|account|money|business|entrepreneur/i, '💼'],
  [/psych|behavio|mental|cognit|wellbe/i, '🧠'],
  [/comput|program|coding|software|web dev|python|javascript/i, '💻'],
  [/health|medic|nurs|clinic|disease/i, '🩺'],
  [/law|legal|justice|rights|govern|polit/i, '⚖️'],
  [/history|histor|civiliz|ancient/i, '🏛️'],
  [/language|english|writ|grammar|literat|essay/i, '✍️'],
  [/art|design|creativ|music|draw/i, '🎨'],
  [/time management|study skill|productiv|exam|revision|prep/i, '🎯'],
  [/engineer|build|construct|mechan/i, '🛠️'],
  [/agric|farm|crop|soil/i, '🌱'],
];

function hash(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function coverFor(title = '') {
  const [a, b] = GRADIENTS[hash(title) % GRADIENTS.length];
  const subj = SUBJECTS.find(([re]) => re.test(title));
  return { from: a, to: b, emoji: subj ? subj[1] : '📘' };
}

export default function CourseCover({ title = '', emoji, gradient, badge, className = '' }) {
  const c = coverFor(title);
  const from = gradient?.[0] || c.from;
  const to = gradient?.[1] || c.to;
  const ic = emoji || c.emoji;
  return (
    <div className={`course-cover ${className}`} style={{ background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` }} aria-hidden="true">
      <span className="course-cover-ic">{ic}</span>
      {badge && <span className="course-cover-badge">{badge}</span>}
    </div>
  );
}
