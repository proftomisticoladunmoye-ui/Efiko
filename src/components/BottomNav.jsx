// EFIKO — mobile bottom navigation. On phones, the most-used destinations sit in a thumb-reach
// bar (the full list still lives behind the ☰ drawer). Hidden on tablet/desktop via CSS.
const ITEMS = [
  { id: 'home', label: 'Home', icon: '🏠' },
  { id: 'learn', label: 'AI Tutor', icon: '✦' },
  { id: 'courses', label: 'Courses', icon: '📚' },
  { id: 'community', label: 'Community', icon: '👥' },
  { id: 'settings', label: 'Settings', icon: '⚙️' }
];

export default function BottomNav({ active, onSelect }) {
  return (
    <nav className="bottomnav" aria-label="Primary">
      {ITEMS.map((n) => (
        <button key={n.id} className={`bn-item${active === n.id ? ' on' : ''}`} aria-current={active === n.id ? 'page' : undefined} onClick={() => onSelect(n.id)}>
          <span className="bn-ico" aria-hidden="true">{n.icon}</span>
          <span className="bn-lbl">{n.label}</span>
        </button>
      ))}
    </nav>
  );
}
