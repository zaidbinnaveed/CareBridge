// Apply saved preferences before React hydrates the document.
try {
  const theme = localStorage.getItem('cb-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  if (localStorage.getItem('carebridge-motion') === 'paused') {
    document.documentElement.dataset.motion = 'paused';
  }
} catch {
  // CSS follows the system preferences when local storage is unavailable.
}
