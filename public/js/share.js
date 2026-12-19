const root = document.getElementById('story');

/** Decode base64url(JSON) from the URL fragment. */
function decode(fragment) {
  const b64 = fragment.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function el(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

try {
  const story = decode(window.location.hash.slice(1));
  root.replaceChildren(el('h1', String(story.title)));
  for (const s of story.sections) {
    const section = document.createElement('section');
    section.append(el('h2', String(s.heading)), el('p', String(s.body)));
    root.append(section);
  }
} catch {
  root.replaceChildren(el('p', 'This share link is missing or invalid.'));
}
