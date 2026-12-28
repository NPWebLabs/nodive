const night = matchMedia('(prefers-color-scheme: dark)');
let choice = 'auto';
const paint = () => { document.documentElement.dataset.theme = choice === 'auto' ? (night.matches ? 'dark' : 'light') : choice; };
night.addEventListener('change', paint);
export function setTheme(t) { choice = t; paint(); }
paint();
