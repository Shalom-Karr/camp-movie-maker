const form = document.getElementById('form'), said = document.getElementById('said'), button = form.querySelector('button');
form.onsubmit = async e => {
  e.preventDefault(); button.disabled = true; said.textContent = 'Sending...'; said.className = '';
  try {
    const r = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) }), b = await r.json();
    if (!r.ok) throw new Error(b.error); form.reset(); said.textContent = 'Thank you! It arrived.';
  } catch (x) { said.className = 'bad'; said.textContent = x instanceof TypeError || x instanceof SyntaxError ? 'It could not be sent. Check the internet connection and try again.' : x.message; }
  button.disabled = false;
};
