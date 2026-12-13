// EFIKO — YouTube video housing. A responsive 16:9 player for lessons, usable alongside the
// whiteboard. Accepts any common YouTube URL form and uses the privacy-enhanced nocookie host.
// Renders nothing for an empty/invalid URL (so it's safe to always mount with an optional field).

// Extract the 11-char video id from watch?v=, youtu.be/, /embed/, /shorts/, or a bare id.
export function youTubeId(url = '') {
  const s = String(url).trim();
  if (!s) return null;
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

export default function YouTubeEmbed({ url, title = 'Lesson video' }) {
  const id = youTubeId(url);
  if (!id) return null;
  return (
    <div className="yt-housing">
      <div className="yt-frame">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`}
          title={title}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    </div>
  );
}
