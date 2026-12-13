// EFIKO — deterministic course cover art. Courses are AI-generated and carry no photo, so we
// render a beautiful, unique banner from the course's own title: a brand-palette gradient picked
// by hashing the title, a layered decorative motif for depth, and a subject glyph inferred from
// keywords. No fabricated data — pure, stable decoration. Pass `emoji`/`gradient` to override.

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
  [/math|algebra|calculus|geometry|number|trigonom/i, '➗'],
  [/\bai\b|machine learning|automation|artificial|robot/i, '🤖'],
  [/data (viz|visual)|chart|dashboard/i, '📈'],
  [/bio|genetic|cell|anatomy|ecolog/i, '🧬'],
  [/chem|molecul|reaction|organic/i, '⚗️'],
  [/physics|mechanic|quantum|energy|force/i, '🔭'],
  [/econ|macro|micro|market|finance|account|money|business|entrepreneur|manage|project|leader|strateg/i, '💼'],
  [/psych|behavio|mental|cognit|wellbe/i, '🧠'],
  [/comput|program|coding|software|web dev|python|javascript/i, '💻'],
  [/health|medic|nurs|clinic|disease/i, '🩺'],
  [/law|legal|justice|rights|govern|polit/i, '⚖️'],
  [/history|histor|civiliz|ancient/i, '🏛️'],
  [/language|english|writ|grammar|literat|essay|toefl|ielts/i, '✍️'],
  [/art|design|creativ|music|draw/i, '🎨'],
  [/time management|study skill|productiv|exam|revision|prep|waec|neco|jamb/i, '🎯'],
  [/engineer|build|construct|mechan/i, '🛠️'],
  [/agric|farm|crop|soil/i, '🌱'],
  [/geograph|map|climate|environment/i, '🌍'],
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

// Three decorative layouts, chosen by hash, so covers in a grid feel varied, not cloned.
function Motif({ seed }) {
  const v = seed % 3;
  if (v === 0) return (
    <>
      <circle cx="82" cy="20" r="34" fill="#fff" opacity="0.12" />
      <circle cx="92" cy="74" r="20" fill="#fff" opacity="0.10" />
      <circle cx="14" cy="88" r="26" fill="#000" opacity="0.06" />
    </>
  );
  if (v === 1) return (
    <>
      <circle cx="18" cy="18" r="30" fill="#fff" opacity="0.12" />
      <path d="M0 78 Q 50 58 100 80 L 100 100 L 0 100 Z" fill="#fff" opacity="0.10" />
      <circle cx="80" cy="30" r="8" fill="#fff" opacity="0.16" />
    </>
  );
  return (
    <>
      <g fill="#fff" opacity="0.12">
        {[14, 34, 54, 74, 94].map((x) => [18, 42, 66, 90].map((y) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2.4" />
        )))}
      </g>
      <circle cx="88" cy="14" r="26" fill="#fff" opacity="0.10" />
    </>
  );
}

export default function CourseCover({ title = '', emoji, gradient, badge, className = '' }) {
  const c = coverFor(title);
  const from = gradient?.[0] || c.from;
  const to = gradient?.[1] || c.to;
  const ic = emoji || c.emoji;
  const seed = hash(title);
  const gid = `cc${seed % 100000}`;
  return (
    <div className={`course-cover ${className}`} aria-hidden="true">
      <svg className="course-cover-bg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <rect width="100" height="100" fill={`url(#${gid})`} />
        <Motif seed={seed} />
      </svg>
      <span className="course-cover-ic">{ic}</span>
      {badge && <span className="course-cover-badge">{badge}</span>}
    </div>
  );
}
